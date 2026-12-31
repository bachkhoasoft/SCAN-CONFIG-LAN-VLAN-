import type { SwitchParseResult, VlanConfig, VlanPortMode } from '../types/network.ts';

const OUI_PREFIX_MAP: Record<string, string> = {
  '00:50:56': 'VMware, Inc.',
  '00:0C:29': 'VMware, Inc.',
  '00:15:5D': 'Microsoft Hyper-V',
  '08:00:27': 'Oracle VirtualBox',
  '52:54:00': 'QEMU / KVM',
  '02:42:AC': 'Docker Virtual NIC',
  'D4:BE:D9': 'Dell Inc.',
  'F8:B1:56': 'Dell Inc.',
  '3C:D9:2B': 'Hewlett Packard Enterprise',
  '94:57:A5': 'Hewlett Packard',
  '10:7B:44': 'ASUSTek Computer',
  '70:85:C2': 'ASRock Incorporation',
  '8C:89:A5': 'Micro-Star INTL (MSI)',
  'B4:2E:99': 'GIGA-BYTE Technology',
  '98:FA:9B': 'Lenovo',
  'C8:5B:76': 'Lenovo',
  '3C:22:FB': 'Apple, Inc.',
  'A4:83:E7': 'Apple, Inc.',
  '00:1A:A0': 'Dell Inc.',
  '00:1B:21': 'Intel Corporate',
  '68:05:CA': 'Intel Corporate',
  'A0:36:9F': 'Intel Corporate',
  '00:E0:4C': 'Realtek Semiconductor',
  '00:1C:42': 'Parallels',
  '00:09:0F': 'Fortinet, Inc.',
  '00:1D:AA': 'DrayTek Corp.',
  '48:8F:5A': 'MikroTik',
  'D4:01:C3': 'MikroTik',
  'C4:AD:34': 'MikroTik',
  '00:1E:F7': 'Cisco Systems',
  'F4:CF:E2': 'Cisco Systems',
  '70:DB:98': 'Cisco Systems',
  'B0:5A:DA': 'HP / Aruba Networks',
  '80:2A:A8': 'Ubiquiti Inc.',
  '74:83:C2': 'Ubiquiti Inc.',
  'E8:9F:80': 'TP-Link Systems',
  '50:C7:BF': 'TP-Link Systems',
  '30:B5:C2': 'TP-Link Systems',
  '00:24:D7': 'Intel Corporate',
  'DC:A6:32': 'Raspberry Pi Foundation',
  'B8:27:EB': 'Raspberry Pi Foundation',
  '00:17:C8': 'Kyocera Printer',
  '30:CD:A7': 'Canon Inc.',
};

export function lookupMacVendor(mac: string): string {
  if (!mac) return 'Không xác định';
  const normalized = mac.trim().toUpperCase().replace(/-/g, ':');
  const prefix = normalized.slice(0, 8);
  if (OUI_PREFIX_MAP[prefix]) {
    return OUI_PREFIX_MAP[prefix];
  }
  const firstOctet = parseInt(prefix.slice(0, 2), 16);
  if (!Number.isNaN(firstOctet) && (firstOctet & 0x02) !== 0) {
    return 'Giao diện ảo / Local MAC';
  }
  return 'Không xác định';
}

export function normalizeMac(raw: string): string {
  const cleaned = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (cleaned.length !== 12) return raw.trim().toUpperCase() || '00:00:00:00:00:00';
  return cleaned.match(/.{1,2}/g)?.join(':') ?? raw.toUpperCase();
}

export function parseVlanRangeList(expr: string): number[] {
  const ids = new Set<number>();
  const parts = expr.split(/[,\s]+/).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 1 &&
        end <= 4094 &&
        end >= start &&
        end - start <= 128
      ) {
        for (let i = start; i <= end; i += 1) {
          ids.add(i);
        }
      }
    } else {
      const num = Number(part);
      if (Number.isInteger(num) && num >= 1 && num <= 4094) {
        ids.add(num);
      }
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function parseSwitchVlanConfig(
  rawText: string,
  vendorHint: 'auto' | 'cisco' | 'mikrotik' | 'hp-aruba' | 'linux' = 'auto'
): SwitchParseResult {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const warnings: string[] = [];
  const vlanMap = new Map<number, VlanConfig>();
  const portMappings: SwitchParseResult['portMappings'] = [];
  const macBindings: SwitchParseResult['macBindings'] = [];

  if (!text) {
    return {
      vendor: vendorHint,
      vlans: [],
      portMappings: [],
      macBindings: [],
      warnings: ['Nội dung cấu hình trống.'],
    };
  }

  let detectedVendor: string = vendorHint;
  if (vendorHint === 'auto') {
    if (/\/interface\s+(vlan|bridge)/i.test(text) || /vlan-ids=/i.test(text)) {
      detectedVendor = 'mikrotik';
    } else if (/vlan\s+id\s+\d+|link\/ether|@eth|@ens|@eno|@enp/i.test(text) || /VLAN Dev name/i.test(text)) {
      detectedVendor = 'linux';
    } else if (/untagged\s+\d+|tagged\s+\d+/i.test(text) && /vlan\s+\d+/i.test(text)) {
      detectedVendor = 'hp-aruba';
    } else {
      detectedVendor = 'cisco';
    }
  }

  const upsertVlan = (vlanId: number, patch: Partial<VlanConfig>) => {
    if (!Number.isInteger(vlanId) || vlanId < 1 || vlanId > 4094) return;
    const existing = vlanMap.get(vlanId);
    if (!existing) {
      vlanMap.set(vlanId, {
        vlanId,
        name: patch.name || `VLAN_${vlanId}`,
        description: patch.description || `Phân đoạn VLAN ${vlanId}`,
        subnet: patch.subnet || 'Chưa khai báo',
        gateway: patch.gateway || '—',
        mode: patch.mode || (vlanId === 1 ? 'untagged' : 'tagged'),
        status: patch.status || 'active',
        mtu: patch.mtu || 1500,
        switchName: patch.switchName || 'Core-Switch',
        accessPorts: patch.accessPorts ? [...new Set(patch.accessPorts)] : [],
        trunkPorts: patch.trunkPorts ? [...new Set(patch.trunkPorts)] : [],
        source: 'switch-import',
      });
    } else {
      if (patch.name && existing.name.startsWith('VLAN_')) existing.name = patch.name;
      if (patch.description && existing.description.startsWith('Phân đoạn VLAN')) {
        existing.description = patch.description;
      }
      if (patch.subnet && existing.subnet === 'Chưa khai báo') existing.subnet = patch.subnet;
      if (patch.gateway && existing.gateway === '—') existing.gateway = patch.gateway;
      if (patch.status) existing.status = patch.status;
      if (patch.mtu) existing.mtu = patch.mtu;
      if (patch.switchName) existing.switchName = patch.switchName;
      if (patch.accessPorts) {
        existing.accessPorts = Array.from(new Set([...existing.accessPorts, ...patch.accessPorts]));
      }
      if (patch.trunkPorts) {
        existing.trunkPorts = Array.from(new Set([...existing.trunkPorts, ...patch.trunkPorts]));
      }
    }
  };

  const lines = text.split('\n');
  let switchHostname = 'Core-Switch';

  for (const line of lines) {
    const hostMatch = line.match(/^\s*hostname\s+([A-Za-z0-9._-]+)/i);
    if (hostMatch) {
      switchHostname = hostMatch[1];
    }
    const mtHostMatch = line.match(/name=([A-Za-z0-9._-]+)/i);
    if (line.includes('/system identity') && mtHostMatch) {
      switchHostname = mtHostMatch[1];
    }
  }

  if (detectedVendor === 'cisco') {
    // 1. Parse `show vlan brief` lines: "10   IT_Admin   active   Gi0/1, Gi0/2"
    let lastBriefVlan: number | null = null;
    for (const rawLine of lines) {
      const briefMatch = rawLine.match(
        /^\s*(\d{1,4})\s+([A-Za-z0-9._-]+)\s+(active|suspended|act\/unsup)\s*(.*)$/i
      );
      if (briefMatch) {
        const id = Number(briefMatch[1]);
        const name = briefMatch[2];
        const status = briefMatch[3].toLowerCase().startsWith('act') ? 'active' : 'suspended';
        const ports = briefMatch[4]
          .split(',')
          .map((p) => p.trim())
          .filter((p) => /^[A-Za-z]+\d/.test(p));
        upsertVlan(id, {
          name,
          status,
          switchName: switchHostname,
          accessPorts: ports,
        });
        for (const port of ports) {
          portMappings.push({ switchPort: port, mode: 'access', vlanId: id });
        }
        lastBriefVlan = id;
        continue;
      }

      // Continuation ports line in show vlan brief
      if (lastBriefVlan !== null && /^\s{20,}[A-Za-z]+\d/.test(rawLine)) {
        const contPorts = rawLine
          .split(',')
          .map((p) => p.trim())
          .filter((p) => /^[A-Za-z]+\d/.test(p));
        if (contPorts.length > 0) {
          upsertVlan(lastBriefVlan, { accessPorts: contPorts });
          for (const port of contPorts) {
            portMappings.push({ switchPort: port, mode: 'access', vlanId: lastBriefVlan });
          }
          continue;
        }
      } else if (!rawLine.trim()) {
        lastBriefVlan = null;
      }

      // Parse `show mac address-table`: "10   0050.56ab.1234   DYNAMIC   Gi0/1"
      const macMatch = rawLine.match(
        /^\s*(\d{1,4})\s+([0-9a-fA-F]{4}\.[0-9a-fA-F]{4}\.[0-9a-fA-F]{4}|(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2})\s+\w+\s+(\S+)/
      );
      if (macMatch) {
        const vlanId = Number(macMatch[1]);
        const mac = normalizeMac(macMatch[2]);
        const switchPort = macMatch[3];
        macBindings.push({ vlanId, mac, switchPort });
        upsertVlan(vlanId, { switchName: switchHostname });
      }
    }

    // 2. Parse `show running-config` blocks (`vlan 20`, `interface Vlan20`, `interface GigabitEthernet0/1`)
    let currentBlockType: 'none' | 'vlan' | 'svi' | 'iface' = 'none';
    let currentVlanId = 0;
    let currentIface = '';
    let currentIfaceDesc = '';
    let currentIfaceMode: VlanPortMode = 'access';
    let currentAccessVlan = 1;
    let currentAllowedVlans: number[] = [];

    const flushInterface = () => {
      if (currentBlockType !== 'iface' || !currentIface) return;
      if (currentIfaceMode === 'trunk') {
        const targets = currentAllowedVlans.length > 0 ? currentAllowedVlans : [currentAccessVlan];
        for (const vId of targets) {
          upsertVlan(vId, { switchName: switchHostname, trunkPorts: [currentIface] });
        }
        portMappings.push({
          switchPort: currentIface,
          mode: 'trunk',
          vlanId: currentAccessVlan,
          allowedVlans: targets,
          description: currentIfaceDesc || undefined,
        });
      } else if (currentAccessVlan > 0) {
        upsertVlan(currentAccessVlan, {
          switchName: switchHostname,
          accessPorts: [currentIface],
        });
        portMappings.push({
          switchPort: currentIface,
          mode: 'access',
          vlanId: currentAccessVlan,
          description: currentIfaceDesc || undefined,
        });
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line === '!') {
        flushInterface();
        currentBlockType = 'none';
        currentIface = '';
        currentIfaceDesc = '';
        currentIfaceMode = 'access';
        currentAccessVlan = 1;
        currentAllowedVlans = [];
        continue;
      }

      const vlanDecl = line.match(/^vlan\s+(\d{1,4})$/i);
      if (vlanDecl) {
        flushInterface();
        currentBlockType = 'vlan';
        currentVlanId = Number(vlanDecl[1]);
        upsertVlan(currentVlanId, { switchName: switchHostname });
        continue;
      }

      const sviDecl = line.match(/^interface\s+Vlan\s*(\d{1,4})$/i);
      if (sviDecl) {
        flushInterface();
        currentBlockType = 'svi';
        currentVlanId = Number(sviDecl[1]);
        upsertVlan(currentVlanId, { switchName: switchHostname });
        continue;
      }

      const ifaceDecl = line.match(
        /^interface\s+((?:GigabitEthernet|FastEthernet|TenGigabitEthernet|Ethernet|Gi|Fa|Te|Eth|Port-channel|Po)\S+)$/i
      );
      if (ifaceDecl) {
        flushInterface();
        currentBlockType = 'iface';
        currentIface = ifaceDecl[1];
        currentIfaceDesc = '';
        currentIfaceMode = 'access';
        currentAccessVlan = 1;
        currentAllowedVlans = [];
        continue;
      }

      if (currentBlockType === 'vlan') {
        const nameMatch = line.match(/^name\s+(.+)$/i);
        if (nameMatch) {
          upsertVlan(currentVlanId, { name: nameMatch[1].trim() });
        }
      } else if (currentBlockType === 'svi') {
        const descMatch = line.match(/^description\s+(.+)$/i);
        if (descMatch) {
          upsertVlan(currentVlanId, { description: descMatch[1].trim() });
        }
        const ipMatch = line.match(/^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/i);
        if (ipMatch) {
          const gw = ipMatch[1];
          const maskBits = netmaskToPrefix(ipMatch[2]);
          const networkAddr = computeNetworkAddress(gw, maskBits);
          upsertVlan(currentVlanId, {
            gateway: gw,
            subnet: `${networkAddr}/${maskBits}`,
          });
        }
      } else if (currentBlockType === 'iface') {
        const descMatch = line.match(/^description\s+(.+)$/i);
        if (descMatch) currentIfaceDesc = descMatch[1].trim();
        if (/^switchport\s+mode\s+trunk/i.test(line)) {
          currentIfaceMode = 'trunk';
        }
        const accMatch = line.match(/^switchport\s+access\s+vlan\s+(\d{1,4})/i);
        if (accMatch) {
          currentAccessVlan = Number(accMatch[1]);
        }
        const nativeMatch = line.match(/^switchport\s+trunk\s+native\s+vlan\s+(\d{1,4})/i);
        if (nativeMatch) {
          currentAccessVlan = Number(nativeMatch[1]);
        }
        const allowedMatch = line.match(/^switchport\s+trunk\s+allowed\s+vlan\s+(?:add\s+)?(.+)$/i);
        if (allowedMatch) {
          currentIfaceMode = 'trunk';
          currentAllowedVlans = Array.from(
            new Set([...currentAllowedVlans, ...parseVlanRangeList(allowedMatch[1])])
          );
        }
      }
    }
    flushInterface();
  } else if (detectedVendor === 'mikrotik') {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      // /interface vlan add interface=bridge1 name=vlan10-it vlan-id=10
      const vlanIdMatch = line.match(/vlan-id=(\d{1,4})/i);
      if (vlanIdMatch) {
        const id = Number(vlanIdMatch[1]);
        const nameMatch = line.match(/name="?([^"\s]+)"?/i);
        const ifaceMatch = line.match(/interface="?([^"\s]+)"?/i);
        const commentMatch = line.match(/comment="([^"]+)"/i);
        upsertVlan(id, {
          name: nameMatch ? nameMatch[1] : `vlan${id}`,
          description: commentMatch ? commentMatch[1] : `MikroTik VLAN ${id}`,
          switchName: switchHostname,
          trunkPorts: ifaceMatch ? [ifaceMatch[1]] : [],
        });
      }

      // /interface bridge vlan add bridge=bridge1 tagged=ether1,sfp1 untagged=ether2,ether3 vlan-ids=10
      const bridgeVlansMatch = line.match(/vlan-ids=([0-9,-]+)/i);
      if (bridgeVlansMatch) {
        const ids = parseVlanRangeList(bridgeVlansMatch[1]);
        const taggedMatch = line.match(/tagged=([^\s]+)/i);
        const untaggedMatch = line.match(/untagged=([^\s]+)/i);
        const taggedPorts = taggedMatch ? taggedMatch[1].split(',').filter(Boolean) : [];
        const untaggedPorts = untaggedMatch ? untaggedMatch[1].split(',').filter(Boolean) : [];
        for (const id of ids) {
          upsertVlan(id, {
            switchName: switchHostname,
            trunkPorts: taggedPorts,
            accessPorts: untaggedPorts,
          });
        }
        for (const p of untaggedPorts) {
          portMappings.push({ switchPort: p, mode: 'access', vlanId: ids[0] ?? 1 });
        }
        for (const p of taggedPorts) {
          portMappings.push({ switchPort: p, mode: 'trunk', vlanId: ids[0] ?? 1, allowedVlans: ids });
        }
      }

      // /ip address add address=192.168.10.1/24 interface=vlan10-it
      const ipMatch = line.match(/address=(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})\s+.*interface="?([^"\s]+)"?/i);
      if (ipMatch) {
        const gw = ipMatch[1];
        const prefix = Number(ipMatch[2]);
        const ifaceName = ipMatch[3];
        const networkAddr = computeNetworkAddress(gw, prefix);
        for (const vlan of vlanMap.values()) {
          if (vlan.name.toLowerCase() === ifaceName.toLowerCase()) {
            vlan.gateway = gw;
            vlan.subnet = `${networkAddr}/${prefix}`;
          }
        }
      }
    }
  } else if (detectedVendor === 'hp-aruba') {
    let activeVlan = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const vMatch = line.match(/^vlan\s+(\d{1,4})$/i);
      if (vMatch) {
        activeVlan = Number(vMatch[1]);
        upsertVlan(activeVlan, { switchName: switchHostname });
        continue;
      }
      if (activeVlan > 0) {
        const nameMatch = line.match(/^name\s+"?([^"]+)"?$/i);
        if (nameMatch) upsertVlan(activeVlan, { name: nameMatch[1].trim() });
        const untaggedMatch = line.match(/^untagged\s+(.+)$/i);
        if (untaggedMatch) {
          const ports = untaggedMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
          upsertVlan(activeVlan, { accessPorts: ports });
          for (const p of ports) {
            portMappings.push({ switchPort: p, mode: 'access', vlanId: activeVlan });
          }
        }
        const taggedMatch = line.match(/^tagged\s+(.+)$/i);
        if (taggedMatch) {
          const ports = taggedMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
          upsertVlan(activeVlan, { trunkPorts: ports });
          for (const p of ports) {
            portMappings.push({ switchPort: p, mode: 'trunk', vlanId: activeVlan, allowedVlans: [activeVlan] });
          }
        }
        const ipMatch = line.match(/^ip\s+address\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)/i);
        if (ipMatch) {
          const prefix = netmaskToPrefix(ipMatch[2]);
          const netAddr = computeNetworkAddress(ipMatch[1], prefix);
          upsertVlan(activeVlan, { gateway: ipMatch[1], subnet: `${netAddr}/${prefix}` });
        }
      }
    }
  } else if (detectedVendor === 'linux') {
    // Parse `/proc/net/vlan/config` or `ip -d link`
    let lastLinuxIface = '';
    for (const rawLine of lines) {
      const procMatch = rawLine.match(/^([A-Za-z0-9._-]+)\s*\|\s*(\d{1,4})\s*\|\s*([A-Za-z0-9._-]+)/);
      if (procMatch) {
        const devName = procMatch[1];
        const id = Number(procMatch[2]);
        const parentDev = procMatch[3];
        upsertVlan(id, {
          name: devName,
          description: `Linux 802.1Q sub-interface trên ${parentDev}`,
          switchName: 'Linux Host',
          trunkPorts: [parentDev],
          accessPorts: [devName],
        });
        portMappings.push({ switchPort: devName, mode: 'trunk', vlanId: id, allowedVlans: [id] });
        continue;
      }

      const ipLinkHeader = rawLine.match(/^\d+:\s+([A-Za-z0-9._-]+)@([A-Za-z0-9._-]+):/);
      if (ipLinkHeader) {
        lastLinuxIface = ipLinkHeader[1];
      }
      const vlanIdLine = rawLine.match(/vlan\s+protocol\s+802\.1[QqAa][Dd]?\s+id\s+(\d{1,4})/);
      if (vlanIdLine) {
        const id = Number(vlanIdLine[1]);
        upsertVlan(id, {
          name: lastLinuxIface || `vlan${id}`,
          description: `Linux 802.1Q interface (${lastLinuxIface || `vlan${id}`})`,
          switchName: 'Linux Host',
          trunkPorts: lastLinuxIface ? [lastLinuxIface] : [],
        });
      }
    }
  }

  const vlans = Array.from(vlanMap.values()).sort((a, b) => a.vlanId - b.vlanId);
  if (vlans.length === 0) {
    warnings.push(
      'Không tìm thấy định nghĩa VLAN chuẩn trong văn bản đầu vào. Hãy kiểm tra lại định dạng lệnh (Cisco, MikroTik, HP/Aruba hoặc Linux ip -d link).'
    );
  }

  return {
    vendor: detectedVendor,
    vlans,
    portMappings,
    macBindings,
    warnings,
  };
}

export function netmaskToPrefix(netmask: string): number {
  const octets = netmask.split('.').map(Number);
  if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return 24;
  return octets.reduce((sum, octet) => {
    let bits = 0;
    let n = octet;
    while (n > 0) {
      bits += n & 1;
      n >>= 1;
    }
    return sum + bits;
  }, 0);
}

export function computeNetworkAddress(ip: string, prefix: number): string {
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return ip;
  const ipInt =
    ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const net = (ipInt & mask) >>> 0;
  return `${(net >>> 24) & 255}.${(net >>> 16) & 255}.${(net >>> 8) & 255}.${net & 255}`;
}

export function inferSubnetFromIp(ip: string, prefix = 24): string {
  return `${computeNetworkAddress(ip, prefix)}/${prefix}`;
}
