import React, { useMemo, useState } from 'react';
import {
  Search,
  Download,
  ArrowUpDown,
  ChevronRight,
  Database,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type { LanDevice, OsFamily, VlanConfig } from '../types/network.ts';

interface InventoryViewProps {
  devices: LanDevice[];
  vlans: VlanConfig[];
  selectedVlanFilter: number | 'all';
  onSelectVlanFilter: (vlanId: number | 'all') => void;
  onSelectDevice: (device: LanDevice) => void;
  onExportCsv: () => void;
  onLoadLabData: () => void;
  onClearLabData: () => void;
  hasLabData: boolean;
  isScanningLocal: boolean;
  onRescanLocal: () => void;
  onNavigateScanner: () => void;
}

type SortKey = 'hostname' | 'ip' | 'vlanId' | 'ram' | 'status';

const DEVICE_TYPE_VN: Record<LanDevice['deviceType'], string> = {
  workstation: 'Máy trạm',
  server: 'Máy chủ',
  switch: 'Switch',
  router: 'Router / GW',
  vm: 'Máy ảo VM',
  printer: 'Máy in mạng',
  unknown: 'Thiết bị LAN',
};

function ipSortValue(ip: string): number {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return 0;
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

export function InventoryView({
  devices,
  vlans,
  selectedVlanFilter,
  onSelectVlanFilter,
  onSelectDevice,
  onExportCsv,
  onLoadLabData,
  onClearLabData,
  hasLabData,
  isScanningLocal,
  onRescanLocal,
  onNavigateScanner,
}: InventoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [osFilter, setOsFilter] = useState<OsFamily | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('vlanId');
  const [sortAsc, setSortAsc] = useState(true);

  const availableVlanIds = useMemo(() => {
    const ids = new Set<number>();
    vlans.forEach((v) => ids.add(v.vlanId));
    devices.forEach((d) => ids.add(d.vlanId));
    return Array.from(ids).sort((a, b) => a - b);
  }, [devices, vlans]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices
      .filter((d) => {
        if (selectedVlanFilter !== 'all' && d.vlanId !== selectedVlanFilter) return false;
        if (osFilter !== 'all' && d.osFamily !== osFilter) return false;
        if (statusFilter !== 'all' && d.status !== statusFilter) return false;
        if (!q) return true;
        const haystack = [
          d.hostname,
          d.ip,
          d.mac,
          d.vendor,
          d.vlanName,
          `vlan ${d.vlanId}`,
          d.hardware.cpuModel,
          d.osVersion,
          d.department || '',
          d.assetTag || '',
          d.loggedInUser || '',
          d.switchLink?.switchName || '',
          d.switchLink?.switchPort || '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortKey === 'hostname') cmp = a.hostname.localeCompare(b.hostname);
        else if (sortKey === 'ip') cmp = ipSortValue(a.ip) - ipSortValue(b.ip);
        else if (sortKey === 'vlanId') cmp = a.vlanId - b.vlanId || ipSortValue(a.ip) - ipSortValue(b.ip);
        else if (sortKey === 'ram') cmp = a.hardware.ramTotalGb - b.hardware.ramTotalGb;
        else if (sortKey === 'status') cmp = a.status.localeCompare(b.status);
        return sortAsc ? cmp : -cmp;
      });
  }, [devices, selectedVlanFilter, osFilter, statusFilter, searchQuery, sortKey, sortAsc]);

  const metrics = useMemo(() => {
    const online = devices.filter((d) => d.status === 'online').length;
    const totalCores = devices.reduce((sum, d) => sum + (d.hardware.cpuCores || 0), 0);
    const totalRam = Math.round(devices.reduce((sum, d) => sum + (d.hardware.ramTotalGb || 0), 0));
    const trunkCount = devices.filter((d) => d.vlanMode === 'trunk' || d.vlanMode === 'hybrid').length;
    return { online, totalCores, totalRam, trunkCount };
  }, [devices]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Secondary Lab / Export Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Danh mục máy tính mạng LAN & Cấu hình VLAN
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Tổng hợp cấu hình phần cứng (CPU, RAM, ổ đĩa, hệ điều hành) cùng thông số phân đoạn VLAN 802.1Q và cổng Switch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!hasLabData ? (
            <button
              type="button"
              onClick={onLoadLabData}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Database className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              Nạp bộ dữ liệu mẫu doanh nghiệp (5 VLAN)
            </button>
          ) : (
            <button
              type="button"
              onClick={onClearLabData}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5 text-slate-500" />
              Ẩn dữ liệu Lab mẫu
            </button>
          )}

          <button
            type="button"
            onClick={onRescanLocal}
            disabled={isScanningLocal}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanningLocal ? 'animate-spin' : ''}`} />
            Quét lại máy cục bộ
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={devices.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất CSV
          </button>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip (Single Elevation, Hairline Dividers) */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng máy tính & thiết bị
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {devices.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
              {metrics.online} trực tuyến
            </span>
            <span className="mx-1.5">·</span>
            <span className="tabular-nums">{devices.length - metrics.online} ngoại tuyến</span>
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Phân đoạn VLAN phát hiện
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {availableVlanIds.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.trunkCount} thiết bị cấu hình Trunk/Hybrid
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng năng lực CPU
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.totalCores} <span className="text-sm font-normal text-slate-500">nhân</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Từ các máy có dữ liệu phần cứng
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tổng bộ nhớ RAM kiểm kê
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {metrics.totalRam} <span className="text-sm font-normal text-slate-500">GB</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {filteredDevices.length} thiết bị khớp bộ lọc hiện tại
          </p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="space-y-3">
        {/* Interactive Segmented VLAN Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => onSelectVlanFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedVlanFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            Tất cả VLAN ({devices.length})
          </button>
          {availableVlanIds.map((vid) => {
            const count = devices.filter((d) => d.vlanId === vid).length;
            const vlanObj = vlans.find((v) => v.vlanId === vid);
            return (
              <button
                key={vid}
                type="button"
                onClick={() => onSelectVlanFilter(vid)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                  selectedVlanFilter === vid
                    ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                VLAN {vid}
                {vlanObj ? ` · ${vlanObj.name.replace(/^VLAN\d+_/i, '')}` : ''} ({count})
              </button>
            );
          })}
        </div>

        {/* Search + OS + Status Controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên máy, IP, MAC, CPU, VLAN, cổng Switch hoặc người dùng..."
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Lọc theo hệ điều hành"
              value={osFilter}
              onChange={(e) => setOsFilter(e.target.value as OsFamily | 'all')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Mọi hệ điều hành</option>
              <option value="Windows">Windows</option>
              <option value="Linux">Linux</option>
              <option value="macOS">macOS</option>
              <option value="Network OS">Network OS (Switch/Router)</option>
              <option value="Other">Khác</option>
            </select>

            <select
              aria-label="Lọc theo trạng thái"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'online' | 'offline')}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="online">Đang trực tuyến</option>
              <option value="offline">Ngoại tuyến</option>
            </select>
          </div>
        </div>
      </div>

      {/* High-Density Data Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {isScanningLocal && devices.length === 0 ? (
          <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center justify-between py-3">
                <div className="h-4 w-44 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-4 w-32 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-4 w-24 rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-4 w-48 rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-base font-medium text-slate-900 dark:text-slate-100">
              Không tìm thấy máy tính phù hợp với bộ lọc hiện tại
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Thử xóa từ khóa tìm kiếm, quét một dải IP LAN mới hoặc nạp bộ dữ liệu mẫu doanh nghiệp để kiểm tra.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onNavigateScanner}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                Mở trình quét mạng LAN
              </button>
              {!hasLabData && (
                <button
                  type="button"
                  onClick={onLoadLabData}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  Nạp dữ liệu mẫu 5 VLAN
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('hostname')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                    >
                      Máy tính / Thiết bị
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('ip')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                    >
                      Địa chỉ IP & MAC
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('vlanId')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                    >
                      Cấu hình VLAN
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('ram')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                    >
                      Cấu hình phần cứng
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">Hệ điều hành & Switch Port</th>
                  <th className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                    >
                      Trạng thái
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredDevices.map((device) => {
                  const totalDisk = device.hardware.disks.reduce((s, dk) => s + (dk.sizeGb || 0), 0);
                  return (
                    <tr
                      key={device.id}
                      onClick={() => onSelectDevice(device)}
                      className="cursor-pointer transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {device.hostname}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {DEVICE_TYPE_VN[device.deviceType]}
                          {device.department ? ` · ${device.department}` : ''}
                          {device.assetTag ? ` · ${device.assetTag}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top font-mono text-xs tabular-nums">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {device.ip}
                        </div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                          {device.mac}
                        </div>
                        <div className="mt-0.5 font-sans text-slate-400 dark:text-slate-500">
                          {device.vendor}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-xs font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                          VLAN {device.vlanId}
                          <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                            ({device.vlanMode})
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                          {device.vlanName}
                        </div>
                        <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                          {device.subnet}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-xs">
                        <div className="max-w-[260px] truncate font-medium text-slate-800 dark:text-slate-200">
                          {device.hardware.cpuModel}
                        </div>
                        <div className="mt-0.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {device.hardware.cpuCores > 0
                            ? `${device.hardware.cpuCores} nhân`
                            : 'CPU —'}
                          {' · '}
                          {device.hardware.ramTotalGb > 0
                            ? `${device.hardware.ramTotalGb} GB RAM`
                            : 'RAM —'}
                          {totalDisk > 0 ? ` · ${totalDisk} GB Disk` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top text-xs">
                        <div className="max-w-[220px] truncate text-slate-800 dark:text-slate-200">
                          {device.osVersion}
                        </div>
                        <div className="mt-0.5 font-mono text-slate-500 dark:text-slate-400">
                          {device.switchLink
                            ? `${device.switchLink.switchName} / ${device.switchLink.switchPort}`
                            : device.openPorts.length > 0
                            ? `Cổng mở: ${device.openPorts.slice(0, 5).join(', ')}`
                            : 'Chưa có LLDP Switch'}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`text-xs font-medium ${
                              device.status === 'online'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {device.status === 'online' ? 'Trực tuyến' : 'Ngoại tuyến'}
                          </span>
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        </div>
                        {typeof device.responseMs === 'number' && device.status === 'online' && (
                          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-400">
                            {device.responseMs} ms
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
