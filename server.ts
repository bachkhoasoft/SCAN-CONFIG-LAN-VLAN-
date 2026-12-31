import 'dotenv/config';
import express from 'express';
import os from 'node:os';
import net from 'node:net';
import dns from 'node:dns/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  DeviceType,
  DiskSpec,
  LanDevice,
  LocalScanResult,
  NetworkAdapter,
  OsFamily,
  SubnetScanResult,
  VlanConfig,
  VlanPortMode,
} from './src/types/network.ts';
import {
  computeNetworkAddress,
  lookupMacVendor,
  normalizeMac,
  parseSwitchVlanConfig,
} from './src/utils/networkParsers.ts';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const INGEST_TOKEN = crypto.randomBytes(16).toString('hex');
const ingestedDevices = new Map<string, LanDevice>();
const MAX_INGESTED_DEVICES = 300;

async function runSafeCommand(cmd: string, args: string[], timeoutMs = 2500): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch {
    return null;
  }
}

function ipToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function intToIp(num: number): string {
  return `${(num >>> 24) & 255}.${(num >>> 16) & 255}.${(num >>> 8) & 255}.${num & 255}`;
}

function isPrivateRfc1918(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function validatePrivateCidr(
  cidr: string
): { ok: true; networkInt: number; prefix: number; hostIps: string[] } | { ok: false; error: string } {
  const trimmed = cidr.trim();
  const match = trimmed.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
  if (!match) {
    return { ok: false, error: 'Định dạng CIDR không hợp lệ (ví dụ: 192.168.1.0/24).' };
  }
  const ip = match[1];
  const prefix = Number(match[2]);
  if (!isPrivateRfc1918(ip)) {
    return {
      ok: false,
      error:
        'Chỉ cho phép quét dải IP mạng nội bộ LAN (RFC 1918: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16).',
    };
  }
  if (!Number.isInteger(prefix) || prefix < 24 || prefix > 30) {
    return {
      ok: false,
      error: 'Giới hạn dải quét từ /24 đến /30 (tối đa 254 thiết bị mỗi lượt quét).',
    };
  }

  const ipInt = ipToInt(ip);
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  const networkInt = (ipInt & mask) >>> 0;
  const broadcastInt = (networkInt | (~mask >>> 0)) >>> 0;

  const hostIps: string[] = [];
  for (let addr = networkInt + 1; addr < broadcastInt; addr += 1) {
    const candidate = intToIp(addr);
    if (isPrivateRfc1918(candidate)) {
      hostIps.push(candidate);
    }
  }

  return { ok: true, networkInt, prefix, hostIps };
}

function probeTcpPort(ip: string, port: number, timeoutMs: number): Promise<{ open: boolean; ms: number }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;

    const finish = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ open, ms: Date.now() - start });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, ip);
  });
}

function inferDeviceFromPorts(ports: number[]): { osFamily: OsFamily; deviceType: DeviceType; osVersion: string } {
  const has = (p: number) => ports.includes(p);
  if (has(3389) || has(5985) || has(135) || has(445)) {
    const isServer = has(5985) && (has(80) || has(443) || has(1433) || has(53));
    return {
      osFamily: 'Windows',
      deviceType: isServer ? 'server' : 'workstation',
      osVersion: isServer ? 'Windows Server (phát hiện qua cổng WinRM/SMB)' : 'Windows (phát hiện qua RDP/SMB)',
    };
  }
  if (has(9100)) {
    return {
      osFamily: 'Other',
      deviceType: 'printer',
      osVersion: 'Thiết bị in mạng (JetDirect 9100)',
    };
  }
  if (has(161) || (has(23) && has(80))) {
    return {
      osFamily: 'Network OS',
      deviceType: 'switch',
      osVersion: 'Thiết bị mạng / Switch (SNMP/Web)',
    };
  }
  if (has(22)) {
    return {
      osFamily: 'Linux',
      deviceType: has(80) || has(443) || has(5432) || has(3306) ? 'server' : 'workstation',
      osVersion: 'Linux / Unix (SSH 22)',
    };
  }
  if (has(80) || has(443)) {
    return {
      osFamily: 'Other',
      deviceType: 'unknown',
      osVersion: 'Dịch vụ Web HTTP/HTTPS',
    };
  }
  return {
    osFamily: 'Other',
    deviceType: 'unknown',
    osVersion: 'Chưa xác định (cần chạy Script thu thập)',
  };
}

interface LinuxLinkEntry {
  ifname: string;
  link?: string;
  mtu?: number;
  operstate?: string;
  address?: string;
  linkinfo?: {
    info_kind?: string;
    info_data?: {
      id?: number;
      protocol?: string;
    };
  };
}

interface LinuxRouteEntry {
  dst?: string;
  gateway?: string;
  dev?: string;
}

interface LinuxNeighEntry {
  dst?: string;
  dev?: string;
  lladdr?: string;
  state?: string[];
}

async function readLinuxNetworkMeta() {
  const [linkRaw, routeRaw, neighRaw, dfRaw] = await Promise.all([
    runSafeCommand('ip', ['-j', '-d', 'link']),
    runSafeCommand('ip', ['-j', 'route']),
    runSafeCommand('ip', ['-j', 'neigh']),
    runSafeCommand('df', ['-kP']),
  ]);

  let links: LinuxLinkEntry[] = [];
  let routes: LinuxRouteEntry[] = [];
  let neighbors: LinuxNeighEntry[] = [];
  const disks: DiskSpec[] = [];

  try {
    if (linkRaw) links = JSON.parse(linkRaw) as LinuxLinkEntry[];
  } catch {
    links = [];
  }
  try {
    if (routeRaw) routes = JSON.parse(routeRaw) as LinuxRouteEntry[];
  } catch {
    routes = [];
  }
  try {
    if (neighRaw) neighbors = JSON.parse(neighRaw) as LinuxNeighEntry[];
  } catch {
    neighbors = [];
  }

  if (dfRaw) {
    const seen = new Set<string>();
    const lines = dfRaw.split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 6) {
        const fsName = cols[0];
        const totalKb = Number(cols[1]);
        const mount = cols[5];
        if (
          !Number.isNaN(totalKb) &&
          totalKb > 1024 * 500 &&
          !fsName.startsWith('tmpfs') &&
          !fsName.startsWith('devtmpfs') &&
          !seen.has(mount)
        ) {
          seen.add(mount);
          disks.push({
            name: fsName,
            sizeGb: Math.max(1, Math.round(totalKb / (1024 * 1024))),
            type: fsName.includes('nvme') ? 'NVMe SSD' : 'Volume / SSD',
            mount,
          });
        }
      }
    }
  }

  return { links, routes, neighbors, disks };
}

async function scanLocalHostAndLan(): Promise<LocalScanResult> {
  const scannedAt = new Date().toISOString();
  const cpus = os.cpus();
  const totalRamGb = Math.max(1, Math.round((os.totalmem() / 1024 ** 3) * 10) / 10);
  const ifaceMap = os.networkInterfaces();
  const { links, routes, neighbors, disks } = await readLinuxNetworkMeta();

  const defaultRoute = routes.find((r) => r.dst === 'default' && r.gateway);
  const defaultGateway = defaultRoute?.gateway;

  const linkByName = new Map<string, LinuxLinkEntry>();
  for (const l of links) {
    linkByName.set(l.ifname, l);
  }

  const adapters: NetworkAdapter[] = [];
  const detectedVlans: VlanConfig[] = [];
  const detectedSubnets = new Set<string>();
  const vlanByIface = new Map<string, { vlanId: number; parent: string }>();

  // Extract real 802.1Q VLAN sub-interfaces from Linux ip -d link
  for (const link of links) {
    if (link.linkinfo?.info_kind === 'vlan' && typeof link.linkinfo.info_data?.id === 'number') {
      const vlanId = link.linkinfo.info_data.id;
      const parent = link.link || 'eth0';
      vlanByIface.set(link.ifname, { vlanId, parent });
    }
  }

  for (const [name, entries] of Object.entries(ifaceMap)) {
    if (!entries) continue;
    const ipv4 = entries.find((e) => e.family === 'IPv4' && !e.internal);
    if (!ipv4) continue;

    const cidrStr = ipv4.cidr || `${ipv4.address}/24`;
    const prefix = Number(cidrStr.split('/')[1]) || 24;
    const subnet = `${computeNetworkAddress(ipv4.address, prefix)}/${prefix}`;
    if (isPrivateRfc1918(ipv4.address)) {
      detectedSubnets.add(subnet);
    }

    const linkInfo = linkByName.get(name);
    const vlanMeta = vlanByIface.get(name);
    const vlanId = vlanMeta ? vlanMeta.vlanId : 1;
    const vlanMode: VlanPortMode = vlanMeta ? 'trunk' : 'untagged';

    adapters.push({
      name,
      ip: ipv4.address,
      cidr: cidrStr,
      mac: normalizeMac(ipv4.mac || linkInfo?.address || '00:00:00:00:00:00'),
      mtu: linkInfo?.mtu ?? 1500,
      vlanId,
      vlanName: vlanMeta ? `VLAN ${vlanId} (${name})` : 'Native / Untagged (VLAN 1)',
      vlanMode,
      gateway: defaultRoute?.dev === name ? defaultGateway : undefined,
      linkState: linkInfo?.operstate?.toLowerCase() === 'down' ? 'down' : 'up',
    });

    if (!detectedVlans.some((v) => v.vlanId === vlanId && v.subnet === subnet)) {
      detectedVlans.push({
        vlanId,
        name: vlanMeta ? `VLAN_${vlanId}_${name}` : `LAN_Native_${name}`,
        description: vlanMeta
          ? `Giao diện 802.1Q phát hiện thực tế trên ${vlanMeta.parent}`
          : `Mạng LAN cục bộ trên giao diện ${name}`,
        subnet,
        gateway: defaultRoute?.dev === name && defaultGateway ? defaultGateway : '—',
        mode: vlanMeta ? 'tagged' : 'untagged',
        status: 'active',
        mtu: linkInfo?.mtu ?? 1500,
        switchName: os.hostname(),
        accessPorts: vlanMeta ? [] : [name],
        trunkPorts: vlanMeta ? [vlanMeta.parent] : [],
        source: 'local-host',
      });
    }
  }

  const primaryAdapter = adapters[0];
  const primaryIp = primaryAdapter?.ip || '127.0.0.1';
  const primaryMac = primaryAdapter?.mac || '00:00:00:00:00:00';
  const primarySubnet = primaryAdapter?.cidr
    ? `${computeNetworkAddress(primaryIp, Number(primaryAdapter.cidr.split('/')[1]) || 24)}/${
        Number(primaryAdapter.cidr.split('/')[1]) || 24
      }`
    : '127.0.0.0/8';

  const platformType = os.type();
  const osFamily: OsFamily =
    platformType === 'Windows_NT'
      ? 'Windows'
      : platformType === 'Darwin'
      ? 'macOS'
      : 'Linux';

  const hostDevice: LanDevice = {
    id: `local-${os.hostname()}-${primaryIp}`,
    hostname: os.hostname(),
    ip: primaryIp,
    mac: primaryMac,
    vendor: lookupMacVendor(primaryMac),
    deviceType: 'server',
    osFamily,
    osVersion: `${os.type()} ${os.release()} (${os.arch()})`,
    status: 'online',
    responseMs: 0,
    vlanId: primaryAdapter?.vlanId ?? 1,
    vlanName: primaryAdapter?.vlanName ?? 'Native / Untagged (VLAN 1)',
    vlanMode: primaryAdapter?.vlanMode ?? 'untagged',
    subnet: primarySubnet,
    gateway: defaultGateway,
    openPorts: [PORT],
    hardware: {
      cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
      cpuCores: cpus.length || 1,
      cpuThreads: cpus.length || 1,
      ramTotalGb: totalRamGb,
      ramDetail: `${totalRamGb} GB RAM`,
      disks: disks.length > 0 ? disks : [{ name: 'Root Volume', sizeGb: 64, type: 'Disk', mount: '/' }],
      manufacturer: 'Máy chủ đang chạy ứng dụng',
      model: `${os.platform()} / ${os.arch()}`,
    },
    adapters,
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
    department: 'Máy chủ quét LAN cục bộ',
    source: 'local-host',
    lastSeen: scannedAt,
  };

  // Convert live ARP neighbor table into LanDevice entries
  const arpNeighbors: LanDevice[] = [];
  for (const n of neighbors) {
    if (!n.dst || !n.lladdr || !net.isIPv4(n.dst)) continue;
    if (n.dst === primaryIp) continue;
    const states = n.state || [];
    if (states.includes('FAILED')) continue;
    const mac = normalizeMac(n.lladdr);
    const ifaceAdapter = adapters.find((a) => a.name === n.dev);
    const vlanId = ifaceAdapter?.vlanId ?? 1;
    const isGw = n.dst === defaultGateway;

    arpNeighbors.push({
      id: `arp-${n.dst}`,
      hostname: isGw ? `Gateway (${n.dst})` : `Host-${n.dst.replace(/\./g, '-')}`,
      ip: n.dst,
      mac,
      vendor: lookupMacVendor(mac),
      deviceType: isGw ? 'router' : 'unknown',
      osFamily: isGw ? 'Network OS' : 'Other',
      osVersion: isGw ? 'Default Gateway / Router (ARP)' : 'Thiết bị phát hiện từ bảng ARP cục bộ',
      status: states.includes('REACHABLE') || states.includes('STALE') || states.includes('DELAY') ? 'online' : 'offline',
      vlanId,
      vlanName: ifaceAdapter?.vlanName ?? `VLAN ${vlanId}`,
      vlanMode: ifaceAdapter?.vlanMode ?? 'untagged',
      subnet: primarySubnet,
      gateway: defaultGateway,
      openPorts: [],
      hardware: {
        cpuModel: 'Chưa thu thập (chỉ có dữ liệu ARP L2)',
        cpuCores: 0,
        ramTotalGb: 0,
        disks: [],
      },
      adapters: [
        {
          name: n.dev || 'eth0',
          ip: n.dst,
          mac,
          vlanId,
          vlanMode: ifaceAdapter?.vlanMode ?? 'untagged',
          linkState: 'up',
        },
      ],
      source: 'local-host',
      lastSeen: scannedAt,
    });
  }

  return {
    hostDevice,
    arpNeighbors,
    detectedVlans,
    detectedSubnets: Array.from(detectedSubnets),
    platform: `${os.platform()} ${os.release()}`,
    scannedAt,
    ingestToken: INGEST_TOKEN,
  };
}

function sanitizeString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function sanitizeNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeIngestedDevice(raw: unknown): LanDevice | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const ip = sanitizeString(obj.ip, 45);
  if (!net.isIPv4(ip)) return null;

  const hostname = sanitizeString(obj.hostname, 120, `Host-${ip.replace(/\./g, '-')}`);
  const mac = normalizeMac(sanitizeString(obj.mac, 32, '00:00:00:00:00:00'));
  const vlanId = Math.round(sanitizeNumber(obj.vlanId, 1, 4094, 1));
  const vlanName = sanitizeString(obj.vlanName, 80, vlanId === 1 ? 'Native VLAN 1' : `VLAN ${vlanId}`);
  const rawMode = sanitizeString(obj.vlanMode, 16, 'access') as VlanPortMode;
  const vlanMode: VlanPortMode = ['access', 'trunk', 'hybrid', 'untagged'].includes(rawMode)
    ? rawMode
    : 'access';

  const hwRaw = (obj.hardware && typeof obj.hardware === 'object'
    ? obj.hardware
    : {}) as Record<string, unknown>;

  const rawDisks = Array.isArray(hwRaw.disks) ? hwRaw.disks.slice(0, 16) : [];
  const disks: DiskSpec[] = rawDisks
    .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
    .map((d) => ({
      name: sanitizeString(d.name, 64, 'Disk'),
      sizeGb: Math.round(sanitizeNumber(d.sizeGb, 0, 100000, 0)),
      type: sanitizeString(d.type, 32, 'SSD'),
      mount: sanitizeString(d.mount, 64) || undefined,
    }));

  const rawAdapters = Array.isArray(obj.adapters) ? obj.adapters.slice(0, 16) : [];
  const adapters: NetworkAdapter[] = rawAdapters
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => ({
      name: sanitizeString(a.name, 64, 'Ethernet'),
      ip: sanitizeString(a.ip, 45, ip),
      cidr: sanitizeString(a.cidr, 48) || undefined,
      mac: normalizeMac(sanitizeString(a.mac, 32, mac)),
      speedMbps: a.speedMbps ? Math.round(sanitizeNumber(a.speedMbps, 1, 400000, 1000)) : undefined,
      mtu: a.mtu ? Math.round(sanitizeNumber(a.mtu, 576, 9216, 1500)) : 1500,
      vlanId: a.vlanId ? Math.round(sanitizeNumber(a.vlanId, 1, 4094, vlanId)) : vlanId,
      vlanName: sanitizeString(a.vlanName, 80) || vlanName,
      vlanMode: ['access', 'trunk', 'hybrid', 'untagged'].includes(String(a.vlanMode))
        ? (String(a.vlanMode) as VlanPortMode)
        : vlanMode,
      gateway: sanitizeString(a.gateway, 45) || undefined,
      linkState: a.linkState === 'down' ? 'down' : 'up',
    }));

  const rawOsFamily = sanitizeString(obj.osFamily, 32, 'Windows') as OsFamily;
  const osFamily: OsFamily = ['Windows', 'Linux', 'macOS', 'Network OS', 'Other'].includes(rawOsFamily)
    ? rawOsFamily
    : 'Other';

  const rawDeviceType = sanitizeString(obj.deviceType, 32, 'workstation') as DeviceType;
  const deviceType: DeviceType = [
    'workstation',
    'server',
    'switch',
    'router',
    'vm',
    'printer',
    'unknown',
  ].includes(rawDeviceType)
    ? rawDeviceType
    : 'workstation';

  const openPorts = Array.isArray(obj.openPorts)
    ? obj.openPorts
        .map((p) => Number(p))
        .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535)
        .slice(0, 32)
    : [];

  const switchRaw =
    obj.switchLink && typeof obj.switchLink === 'object'
      ? (obj.switchLink as Record<string, unknown>)
      : null;

  return {
    id: `agent-${ip}-${mac}`,
    hostname,
    ip,
    mac,
    vendor: sanitizeString(obj.vendor, 80) || lookupMacVendor(mac),
    deviceType,
    osFamily,
    osVersion: sanitizeString(obj.osVersion, 120, osFamily),
    status: obj.status === 'offline' ? 'offline' : 'online',
    vlanId,
    vlanName,
    vlanMode,
    allowedVlans: Array.isArray(obj.allowedVlans)
      ? obj.allowedVlans
          .map(Number)
          .filter((v) => Number.isInteger(v) && v >= 1 && v <= 4094)
          .slice(0, 64)
      : undefined,
    subnet: sanitizeString(obj.subnet, 48, `${computeNetworkAddress(ip, 24)}/24`),
    gateway: sanitizeString(obj.gateway, 45) || undefined,
    openPorts,
    hardware: {
      cpuModel: sanitizeString(hwRaw.cpuModel, 140, 'Không rõ CPU'),
      cpuCores: Math.round(sanitizeNumber(hwRaw.cpuCores, 0, 512, 0)),
      cpuThreads: hwRaw.cpuThreads ? Math.round(sanitizeNumber(hwRaw.cpuThreads, 0, 1024, 0)) : undefined,
      ramTotalGb: Math.round(sanitizeNumber(hwRaw.ramTotalGb, 0, 16384, 0) * 10) / 10,
      ramDetail: sanitizeString(hwRaw.ramDetail, 120) || undefined,
      disks,
      gpu: sanitizeString(hwRaw.gpu, 120) || undefined,
      manufacturer: sanitizeString(hwRaw.manufacturer, 80) || undefined,
      model: sanitizeString(hwRaw.model, 100) || undefined,
      serialNumber: sanitizeString(hwRaw.serialNumber, 80) || undefined,
      biosVersion: sanitizeString(hwRaw.biosVersion, 80) || undefined,
    },
    adapters:
      adapters.length > 0
        ? adapters
        : [{ name: 'Primary NIC', ip, mac, vlanId, vlanName, vlanMode, linkState: 'up' }],
    switchLink: switchRaw
      ? {
          switchName: sanitizeString(switchRaw.switchName, 80, 'Switch'),
          switchPort: sanitizeString(switchRaw.switchPort, 40, 'Gi0/1'),
          switchIp: sanitizeString(switchRaw.switchIp, 45) || undefined,
          protocol: 'LLDP',
        }
      : undefined,
    loggedInUser: sanitizeString(obj.loggedInUser, 80) || undefined,
    department: sanitizeString(obj.department, 80) || undefined,
    assetTag: sanitizeString(obj.assetTag, 40) || undefined,
    notes: sanitizeString(obj.notes, 300) || undefined,
    uptimeHours: obj.uptimeHours ? sanitizeNumber(obj.uptimeHours, 0, 100000, 0) : undefined,
    source: 'agent-ingest',
    lastSeen: new Date().toISOString(),
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/scan/local', async (_req, res) => {
    try {
      const result = await scanLocalHostAndLan();
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Không thể quét giao diện cục bộ.',
      });
    }
  });

  app.post('/api/scan/subnet', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const cidr = typeof body.cidr === 'string' ? body.cidr : '';
      const validated = validatePrivateCidr(cidr);
      if (!validated.ok) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const defaultPorts = [22, 80, 135, 443, 445, 3389, 5985];
      const requestedPorts = Array.isArray(body.ports)
        ? body.ports
            .map((p) => Number(p))
            .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535)
            .slice(0, 10)
        : defaultPorts;
      const ports = requestedPorts.length > 0 ? requestedPorts : defaultPorts;
      const timeoutMs = Math.round(sanitizeNumber(body.timeoutMs, 100, 1500, 320));
      const vlanId = Math.round(sanitizeNumber(body.vlanId, 1, 4094, 1));
      const vlanName = sanitizeString(body.vlanName, 80, vlanId === 1 ? 'Native VLAN 1' : `VLAN ${vlanId}`);

      const started = Date.now();
      const { hostIps, prefix, networkInt } = validated;
      const normalizedCidr = `${intToIp(networkInt)}/${prefix}`;
      const discovered: LanDevice[] = [];
      const scannedAt = new Date().toISOString();

      // Concurrency-limited TCP sweep across private LAN CIDR
      const CONCURRENCY = 28;
      let cursor = 0;

      const worker = async () => {
        while (cursor < hostIps.length) {
          const idx = cursor;
          cursor += 1;
          const ip = hostIps[idx];

          const probeResults = await Promise.all(
            ports.map(async (port) => ({ port, ...(await probeTcpPort(ip, port, timeoutMs)) }))
          );
          const openHits = probeResults.filter((r) => r.open);
          if (openHits.length === 0) continue;

          const openPorts = openHits.map((h) => h.port);
          const minMs = Math.min(...openHits.map((h) => h.ms));

          let hostname = `Host-${ip.replace(/\./g, '-')}`;
          try {
            const names = await Promise.race([
              dns.reverse(ip),
              new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error('timeout')), 350)),
            ]);
            if (names && names[0]) hostname = names[0];
          } catch {
            // Fallback to IP-derived hostname
          }

          const inferred = inferDeviceFromPorts(openPorts);
          discovered.push({
            id: `scan-${ip}`,
            hostname,
            ip,
            mac: '00:00:00:00:00:00',
            vendor: 'Đang chờ bảng ARP',
            deviceType: inferred.deviceType,
            osFamily: inferred.osFamily,
            osVersion: inferred.osVersion,
            status: 'online',
            responseMs: minMs,
            vlanId,
            vlanName,
            vlanMode: vlanId === 1 ? 'untagged' : 'access',
            subnet: normalizedCidr,
            openPorts,
            hardware: {
              cpuModel: 'Chưa thu thập (quét qua cổng TCP)',
              cpuCores: 0,
              ramTotalGb: 0,
              disks: [],
            },
            adapters: [
              {
                name: 'LAN Interface',
                ip,
                mac: '00:00:00:00:00:00',
                vlanId,
                vlanName,
                vlanMode: vlanId === 1 ? 'untagged' : 'access',
                linkState: 'up',
              },
            ],
            source: 'subnet-scan',
            lastSeen: scannedAt,
          });
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, hostIps.length) }, () => worker()));

      // Enrich discovered hosts with live ARP MAC addresses if on same L2 subnet
      const { neighbors } = await readLinuxNetworkMeta();
      const macByIp = new Map<string, string>();
      for (const n of neighbors) {
        if (n.dst && n.lladdr) {
          macByIp.set(n.dst, normalizeMac(n.lladdr));
        }
      }

      for (const dev of discovered) {
        const arpMac = macByIp.get(dev.ip);
        if (arpMac) {
          dev.mac = arpMac;
          dev.vendor = lookupMacVendor(arpMac);
          if (dev.adapters[0]) dev.adapters[0].mac = arpMac;
        }
      }

      discovered.sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));

      const response: SubnetScanResult = {
        cidr: normalizedCidr,
        scannedHosts: hostIps.length,
        aliveCount: discovered.length,
        durationMs: Date.now() - started,
        devices: discovered,
        scannedAt,
      };
      res.json(response);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Lỗi trong quá trình quét dải IP.',
      });
    }
  });

  app.post('/api/parse/switch-config', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawText = typeof body.rawText === 'string' ? body.rawText.slice(0, 200_000) : '';
      const vendorRaw = typeof body.vendor === 'string' ? body.vendor : 'auto';
      const vendor = ['auto', 'cisco', 'mikrotik', 'hp-aruba', 'linux'].includes(vendorRaw)
        ? (vendorRaw as 'auto' | 'cisco' | 'mikrotik' | 'hp-aruba' | 'linux')
        : 'auto';

      const parsed = parseSwitchVlanConfig(rawText, vendor);
      res.json(parsed);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Không thể phân tích cấu hình Switch.',
      });
    }
  });

  app.post('/api/ingest', (req, res) => {
    const tokenHeader = req.header('X-Ingest-Token') || '';
    const tokenBuf = Buffer.from(tokenHeader);
    const expectedBuf = Buffer.from(INGEST_TOKEN);
    if (
      tokenBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      res.status(401).json({
        error: 'Thiếu hoặc sai mã X-Ingest-Token của phiên làm việc hiện tại.',
      });
      return;
    }

    const payload = req.body;
    const rawItems = Array.isArray(payload)
      ? payload.slice(0, 100)
      : payload && typeof payload === 'object' && Array.isArray((payload as { devices?: unknown[] }).devices)
      ? ((payload as { devices: unknown[] }).devices).slice(0, 100)
      : [payload];

    const accepted: LanDevice[] = [];
    for (const item of rawItems) {
      const clean = sanitizeIngestedDevice(item);
      if (clean) {
        if (ingestedDevices.size >= MAX_INGESTED_DEVICES && !ingestedDevices.has(clean.id)) {
          const oldestKey = ingestedDevices.keys().next().value;
          if (oldestKey) ingestedDevices.delete(oldestKey);
        }
        ingestedDevices.set(clean.id, clean);
        accepted.push(clean);
      }
    }

    if (accepted.length === 0) {
      res.status(400).json({ error: 'Dữ liệu thiết bị không hợp lệ (cần tối thiểu trường ip IPv4).' });
      return;
    }

    res.json({ accepted: accepted.length, devices: accepted });
  });

  app.get('/api/ingest/devices', (_req, res) => {
    res.json({
      count: ingestedDevices.size,
      devices: Array.from(ingestedDevices.values()),
    });
  });

  // Mount Vite middleware in dev or serve static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NetAudit LAN & VLAN server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
