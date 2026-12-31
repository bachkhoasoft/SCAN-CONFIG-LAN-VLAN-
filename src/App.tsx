import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Monitor,
  Radar,
  Network,
  TerminalSquare,
  Moon,
  Sun,
  Menu,
  X,
} from 'lucide-react';
import type {
  LanDevice,
  LocalScanResult,
  SwitchParseResult,
  VlanConfig,
} from './types/network.ts';
import { LAB_DEVICES, LAB_VLANS } from './data/labNetworkData.ts';
import { exportDevicesToCsv, exportFullReportJson } from './utils/collectorScripts.ts';
import { normalizeMac } from './utils/networkParsers.ts';
import { InventoryView } from './components/InventoryView.tsx';
import { LiveScannerView } from './components/LiveScannerView.tsx';
import { VlanTopologyView } from './components/VlanTopologyView.tsx';
import { CollectorAgentView } from './components/CollectorAgentView.tsx';
import { DeviceDetailDrawer } from './components/DeviceDetailDrawer.tsx';

type NavTab = 'inventory' | 'scanner' | 'vlans' | 'collector';

const STORAGE_DEVICES_KEY = 'netaudit_custom_devices_v1';
const STORAGE_VLANS_KEY = 'netaudit_custom_vlans_v1';
const STORAGE_OVERRIDES_KEY = 'netaudit_device_overrides_v1';
const STORAGE_THEME_KEY = 'netaudit_theme_v1';

type DeviceOverride = {
  department?: string;
  assetTag?: string;
  notes?: string;
  vlanId?: number;
  vlanName?: string;
  switchLink?: LanDevice['switchLink'];
};

function mergeDevicesByIp(lists: LanDevice[][]): LanDevice[] {
  const byKey = new Map<string, LanDevice>();
  for (const list of lists) {
    for (const dev of list) {
      const key = `${dev.ip}::${dev.source === 'lab-sample' ? 'lab' : 'real'}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, dev);
      } else {
        // Prefer entries with richer hardware details
        const existingScore =
          (existing.hardware.cpuCores > 0 ? 2 : 0) +
          (existing.mac !== '00:00:00:00:00:00' ? 1 : 0) +
          (existing.switchLink ? 1 : 0);
        const nextScore =
          (dev.hardware.cpuCores > 0 ? 2 : 0) +
          (dev.mac !== '00:00:00:00:00:00' ? 1 : 0) +
          (dev.switchLink ? 1 : 0);
        byKey.set(key, nextScore >= existingScore ? { ...existing, ...dev } : existing);
      }
    }
  }
  return Array.from(byKey.values());
}

function mergeVlansById(lists: VlanConfig[][]): VlanConfig[] {
  const byId = new Map<number, VlanConfig>();
  for (const list of lists) {
    for (const v of list) {
      const existing = byId.get(v.vlanId);
      if (!existing) {
        byId.set(v.vlanId, {
          ...v,
          accessPorts: [...v.accessPorts],
          trunkPorts: [...v.trunkPorts],
        });
      } else {
        byId.set(v.vlanId, {
          ...existing,
          name: existing.name.startsWith('VLAN_') && !v.name.startsWith('VLAN_') ? v.name : existing.name,
          subnet: existing.subnet === 'Chưa khai báo' ? v.subnet : existing.subnet,
          gateway: existing.gateway === '—' ? v.gateway : existing.gateway,
          accessPorts: Array.from(new Set([...existing.accessPorts, ...v.accessPorts])),
          trunkPorts: Array.from(new Set([...existing.trunkPorts, ...v.trunkPorts])),
        });
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.vlanId - b.vlanId);
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'inventory', label: 'Máy tính LAN', icon: Monitor },
  { id: 'scanner', label: 'Quét mạng LAN', icon: Radar },
  { id: 'vlans', label: 'Cấu hình VLAN', icon: Network },
  { id: 'collector', label: 'Script thu thập', icon: TerminalSquare },
];

const TAB_BREADCRUMBS: Record<NavTab, string> = {
  inventory: 'Danh mục máy tính & Cấu hình',
  scanner: 'Quét trực tiếp LAN / Subnet',
  vlans: 'Phân đoạn VLAN & Cấu hình Switch',
  collector: 'Script thu thập & Nhập xuất',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('inventory');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [localScan, setLocalScan] = useState<LocalScanResult | null>(null);
  const [isScanningLocal, setIsScanningLocal] = useState(true);
  const [includeLabData, setIncludeLabData] = useState(true);
  const [selectedVlanFilter, setSelectedVlanFilter] = useState<number | 'all'>('all');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  const [customDevices, setCustomDevices] = useState<LanDevice[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_DEVICES_KEY);
      return raw ? (JSON.parse(raw) as LanDevice[]) : [];
    } catch {
      return [];
    }
  });

  const [customVlans, setCustomVlans] = useState<VlanConfig[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_VLANS_KEY);
      return raw ? (JSON.parse(raw) as VlanConfig[]) : [];
    } catch {
      return [];
    }
  });

  const [deviceOverrides, setDeviceOverrides] = useState<Record<string, DeviceOverride>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_OVERRIDES_KEY);
      return raw ? (JSON.parse(raw) as Record<string, DeviceOverride>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DEVICES_KEY, JSON.stringify(customDevices));
    } catch {
      // Ignore storage failures
    }
  }, [customDevices]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VLANS_KEY, JSON.stringify(customVlans));
    } catch {
      // Ignore storage failures
    }
  }, [customVlans]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OVERRIDES_KEY, JSON.stringify(deviceOverrides));
    } catch {
      // Ignore storage failures
    }
  }, [deviceOverrides]);

  const runLocalScan = useCallback(async () => {
    setIsScanningLocal(true);
    try {
      const res = await fetch('/api/scan/local');
      if (res.ok) {
        const data = (await res.json()) as LocalScanResult;
        setLocalScan(data);
      }
    } catch {
      // Keep previous local scan if offline
    } finally {
      setIsScanningLocal(false);
    }
  }, []);

  useEffect(() => {
    runLocalScan();
  }, [runLocalScan]);

  // Combine real local host, ARP neighbors, scanned/ingested devices, and optional lab dataset
  const allDevices = useMemo(() => {
    const localList = localScan ? [localScan.hostDevice, ...localScan.arpNeighbors] : [];
    const labList = includeLabData ? LAB_DEVICES : [];
    const merged = mergeDevicesByIp([labList, localList, customDevices]);
    return merged.map((dev) => {
      const ov = deviceOverrides[dev.id];
      if (!ov) return dev;
      return {
        ...dev,
        department: ov.department ?? dev.department,
        assetTag: ov.assetTag ?? dev.assetTag,
        notes: ov.notes ?? dev.notes,
        vlanId: ov.vlanId ?? dev.vlanId,
        vlanName: ov.vlanName ?? dev.vlanName,
        switchLink: ov.switchLink ?? dev.switchLink,
      };
    });
  }, [localScan, includeLabData, customDevices, deviceOverrides]);

  const allVlans = useMemo(() => {
    const localVlans = localScan?.detectedVlans || [];
    const labVlans = includeLabData ? LAB_VLANS : [];
    return mergeVlansById([labVlans, localVlans, customVlans]);
  }, [localScan, includeLabData, customVlans]);

  const selectedDevice = useMemo(
    () => allDevices.find((d) => d.id === selectedDeviceId) || null,
    [allDevices, selectedDeviceId]
  );

  const handleUpdateDeviceMeta = (
    deviceId: string,
    patch: { department?: string; assetTag?: string; notes?: string; vlanId?: number; vlanName?: string }
  ) => {
    setDeviceOverrides((prev) => ({
      ...prev,
      [deviceId]: {
        ...(prev[deviceId] || {}),
        ...patch,
      },
    }));
  };

  const handleMergeScannedDevices = (
    newDevices: LanDevice[],
    vlanMeta?: { vlanId: number; vlanName: string; cidr: string }
  ) => {
    setCustomDevices((prev) => mergeDevicesByIp([prev, newDevices]));
    if (vlanMeta) {
      setCustomVlans((prev) =>
        mergeVlansById([
          prev,
          [
            {
              vlanId: vlanMeta.vlanId,
              name: vlanMeta.vlanName,
              description: `Phân đoạn phát hiện khi quét dải ${vlanMeta.cidr}`,
              subnet: vlanMeta.cidr,
              gateway: '—',
              mode: vlanMeta.vlanId === 1 ? 'untagged' : 'tagged',
              status: 'active',
              mtu: 1500,
              accessPorts: [],
              trunkPorts: [],
              source: 'local-host',
            },
          ],
        ])
      );
    }
  };

  const handleApplySwitchParse = (result: SwitchParseResult) => {
    if (result.vlans.length > 0) {
      setCustomVlans((prev) => mergeVlansById([prev, result.vlans]));
    }
    if (result.macBindings.length > 0) {
      const macMap = new Map<string, { vlanId: number; switchPort: string; switchName: string }>();
      for (const b of result.macBindings) {
        const matchedVlan = result.vlans.find((v) => v.vlanId === b.vlanId);
        macMap.set(normalizeMac(b.mac), {
          vlanId: b.vlanId,
          switchPort: b.switchPort,
          switchName: matchedVlan?.switchName || 'Core-Switch',
        });
      }

      setDeviceOverrides((prev) => {
        const next = { ...prev };
        for (const dev of allDevices) {
          const hit = macMap.get(normalizeMac(dev.mac));
          if (hit) {
            const vlanObj = result.vlans.find((v) => v.vlanId === hit.vlanId);
            next[dev.id] = {
              ...(next[dev.id] || {}),
              vlanId: hit.vlanId,
              vlanName: vlanObj?.name || `VLAN ${hit.vlanId}`,
              switchLink: {
                switchName: hit.switchName,
                switchPort: hit.switchPort,
                protocol: 'Switch Table',
              },
            };
          }
        }
        return next;
      });
    }
  };

  const handleSyncIngested = async (): Promise<number> => {
    const res = await fetch('/api/ingest/devices');
    if (!res.ok) return 0;
    const data = (await res.json()) as { count: number; devices: LanDevice[] };
    if (data.devices.length > 0) {
      setCustomDevices((prev) => mergeDevicesByIp([prev, data.devices]));
    }
    return data.devices.length;
  };

  const handleImportJsonPayload = (importedDevices: LanDevice[], importedVlans?: VlanConfig[]) => {
    const normalized: LanDevice[] = importedDevices.map((d, idx) => ({
      ...d,
      id: d.id || `import-${d.ip}-${idx}`,
      hostname: d.hostname || `Host-${d.ip.replace(/\./g, '-')}`,
      mac: normalizeMac(d.mac || '00:00:00:00:00:00'),
      vendor: d.vendor || 'Không xác định',
      deviceType: d.deviceType || 'workstation',
      osFamily: d.osFamily || 'Other',
      osVersion: d.osVersion || 'Không rõ',
      status: d.status === 'offline' ? 'offline' : 'online',
      vlanId: Number(d.vlanId) || 1,
      vlanName: d.vlanName || `VLAN ${Number(d.vlanId) || 1}`,
      vlanMode: d.vlanMode || 'access',
      subnet: d.subnet || `${d.ip}/24`,
      openPorts: Array.isArray(d.openPorts) ? d.openPorts : [],
      hardware: d.hardware || { cpuModel: 'Không rõ', cpuCores: 0, ramTotalGb: 0, disks: [] },
      adapters: Array.isArray(d.adapters) ? d.adapters : [],
      source: 'agent-ingest',
      lastSeen: d.lastSeen || new Date().toISOString(),
    }));
    setCustomDevices((prev) => mergeDevicesByIp([prev, normalized]));
    if (importedVlans && importedVlans.length > 0) {
      setCustomVlans((prev) => mergeVlansById([prev, importedVlans]));
    }
    return normalized.length;
  };

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const csv = exportDevicesToCsv(allDevices);
    triggerDownload(csv, `netaudit-lan-vlan-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  };

  const handleExportJson = () => {
    const json = exportFullReportJson(allDevices, allVlans);
    triggerDownload(json, `netaudit-lan-vlan-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
  };

  const handleSelectNav = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Left Sidebar (248px) */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-[60px] items-center border-b border-slate-200 px-5 dark:border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            NetAudit LAN & VLAN
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Điều hướng chính">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quiet Local Scope Summary in Sidebar Footer */}
        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div className="flex items-center justify-between">
            <span>Tổng thiết bị</span>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {allDevices.length}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span>Phân đoạn VLAN</span>
            <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
              {allVlans.length}
            </span>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <span>{isDark ? 'Chế độ sáng' : 'Chế độ tối'}</span>
              {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-950/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-[60px] items-center justify-between border-b border-slate-200 px-5 dark:border-slate-800">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                NetAudit LAN & VLAN
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
                aria-label="Đóng menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
                      active
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
              aria-label="Mở menu điều hướng"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">NetAudit LAN</span>
              <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {TAB_BREADCRUMBS[activeTab]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Chuyển chế độ sáng tối"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('scanner')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              Quét mạng LAN
            </button>
          </div>
        </header>

        {/* Active Viewport Content */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {activeTab === 'inventory' && (
            <InventoryView
              devices={allDevices}
              vlans={allVlans}
              selectedVlanFilter={selectedVlanFilter}
              onSelectVlanFilter={setSelectedVlanFilter}
              onSelectDevice={(dev) => setSelectedDeviceId(dev.id)}
              onExportCsv={handleExportCsv}
              onLoadLabData={() => setIncludeLabData(true)}
              onClearLabData={() => {
                setIncludeLabData(false);
                setSelectedVlanFilter('all');
              }}
              hasLabData={includeLabData}
              isScanningLocal={isScanningLocal}
              onRescanLocal={runLocalScan}
              onNavigateScanner={() => setActiveTab('scanner')}
            />
          )}

          {activeTab === 'scanner' && (
            <LiveScannerView
              localScan={localScan}
              isScanningLocal={isScanningLocal}
              onRescanLocal={runLocalScan}
              onMergeScannedDevices={handleMergeScannedDevices}
              onSelectDevice={(dev) => setSelectedDeviceId(dev.id)}
              onNavigateCollector={() => setActiveTab('collector')}
            />
          )}

          {activeTab === 'vlans' && (
            <VlanTopologyView
              vlans={allVlans}
              devices={allDevices}
              onFilterDevicesByVlan={(vlanId) => {
                setSelectedVlanFilter(vlanId);
                setActiveTab('inventory');
              }}
              onAddManualVlan={(vlan) =>
                setCustomVlans((prev) => mergeVlansById([prev, [vlan]]))
              }
              onApplySwitchParse={handleApplySwitchParse}
            />
          )}

          {activeTab === 'collector' && (
            <CollectorAgentView
              ingestToken={localScan?.ingestToken || ''}
              onSyncIngested={handleSyncIngested}
              onImportJsonPayload={handleImportJsonPayload}
              onExportCsv={handleExportCsv}
              onExportJson={handleExportJson}
              deviceCount={allDevices.length}
            />
          )}
        </main>
      </div>

      {/* Hardware & VLAN Detail Drawer */}
      <DeviceDetailDrawer
        device={selectedDevice}
        onClose={() => setSelectedDeviceId(null)}
        onUpdateMeta={handleUpdateDeviceMeta}
      />
    </div>
  );
}
