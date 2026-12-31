export type DeviceType =
  | 'workstation'
  | 'server'
  | 'switch'
  | 'router'
  | 'vm'
  | 'printer'
  | 'unknown';

export type OsFamily = 'Windows' | 'Linux' | 'macOS' | 'Network OS' | 'Other';

export type VlanPortMode = 'access' | 'trunk' | 'hybrid' | 'untagged';

export type DataSource =
  | 'local-host'
  | 'subnet-scan'
  | 'agent-ingest'
  | 'switch-import'
  | 'lab-sample';

export interface DiskSpec {
  name: string;
  sizeGb: number;
  type: string;
  mount?: string;
}

export interface NetworkAdapter {
  name: string;
  ip: string;
  cidr?: string;
  mac: string;
  speedMbps?: number;
  mtu?: number;
  vlanId?: number;
  vlanName?: string;
  vlanMode?: VlanPortMode;
  nativeVlan?: number;
  allowedVlans?: number[];
  gateway?: string;
  dnsServers?: string[];
  linkState?: 'up' | 'down';
}

export interface HardwareSpecs {
  cpuModel: string;
  cpuCores: number;
  cpuThreads?: number;
  ramTotalGb: number;
  ramDetail?: string;
  disks: DiskSpec[];
  gpu?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  biosVersion?: string;
}

export interface SwitchLinkInfo {
  switchName: string;
  switchPort: string;
  switchIp?: string;
  protocol?: 'LLDP' | 'CDP' | 'Switch Table' | 'Manual';
}

export interface LanDevice {
  id: string;
  hostname: string;
  ip: string;
  mac: string;
  vendor: string;
  deviceType: DeviceType;
  osFamily: OsFamily;
  osVersion: string;
  status: 'online' | 'offline';
  responseMs?: number;
  vlanId: number;
  vlanName: string;
  vlanMode: VlanPortMode;
  allowedVlans?: number[];
  subnet: string;
  gateway?: string;
  openPorts: number[];
  hardware: HardwareSpecs;
  adapters: NetworkAdapter[];
  switchLink?: SwitchLinkInfo;
  loggedInUser?: string;
  department?: string;
  assetTag?: string;
  notes?: string;
  uptimeHours?: number;
  source: DataSource;
  lastSeen: string;
}

export interface VlanConfig {
  vlanId: number;
  name: string;
  description: string;
  subnet: string;
  gateway: string;
  dhcpRange?: string;
  mode: 'tagged' | 'untagged' | 'management' | 'trunk';
  status: 'active' | 'suspended';
  mtu: number;
  switchName?: string;
  accessPorts: string[];
  trunkPorts: string[];
  source: 'local-host' | 'switch-import' | 'agent-ingest' | 'lab-sample' | 'manual';
}

export interface LocalScanResult {
  hostDevice: LanDevice;
  arpNeighbors: LanDevice[];
  detectedVlans: VlanConfig[];
  detectedSubnets: string[];
  platform: string;
  scannedAt: string;
  ingestToken: string;
}

export interface SubnetScanResult {
  cidr: string;
  scannedHosts: number;
  aliveCount: number;
  durationMs: number;
  devices: LanDevice[];
  scannedAt: string;
}

export interface SwitchParseResult {
  vendor: string;
  vlans: VlanConfig[];
  portMappings: Array<{
    switchPort: string;
    mode: VlanPortMode;
    vlanId: number;
    allowedVlans?: number[];
    description?: string;
  }>;
  macBindings: Array<{
    vlanId: number;
    mac: string;
    switchPort: string;
  }>;
  warnings: string[];
}
