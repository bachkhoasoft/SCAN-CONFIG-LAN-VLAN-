import React, { useState, useEffect } from 'react';
import { X, Server, Monitor, Network, Cpu, HardDrive, Save, ShieldCheck } from 'lucide-react';
import type { LanDevice } from '../types/network.ts';

interface DeviceDetailDrawerProps {
  device: LanDevice | null;
  onClose: () => void;
  onUpdateMeta: (
    deviceId: string,
    patch: { department?: string; assetTag?: string; notes?: string; vlanId?: number; vlanName?: string }
  ) => void;
}

const SOURCE_LABELS: Record<LanDevice['source'], string> = {
  'local-host': 'Quét máy cục bộ',
  'subnet-scan': 'Quét dải IP LAN',
  'agent-ingest': 'Script thu thập Agent',
  'switch-import': 'Đồng bộ bảng Switch',
  'lab-sample': 'Dữ liệu Lab mẫu',
};

const VLAN_MODE_LABELS: Record<LanDevice['vlanMode'], string> = {
  access: 'Access (Untagged Port)',
  trunk: 'Trunk (802.1Q Tagged)',
  hybrid: 'Hybrid (Tagged + Native)',
  untagged: 'Untagged / Native',
};

export function DeviceDetailDrawer({ device, onClose, onUpdateMeta }: DeviceDetailDrawerProps) {
  const [department, setDepartment] = useState('');
  const [assetTag, setAssetTag] = useState('');
  const [notes, setNotes] = useState('');
  const [vlanIdInput, setVlanIdInput] = useState('1');
  const [vlanNameInput, setVlanNameInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!device) return;
    setDepartment(device.department || '');
    setAssetTag(device.assetTag || '');
    setNotes(device.notes || '');
    setVlanIdInput(String(device.vlanId));
    setVlanNameInput(device.vlanName || '');
    setSavedNotice(false);
  }, [device]);

  if (!device) return null;

  const totalDiskGb = device.hardware.disks.reduce((acc, d) => acc + (d.sizeGb || 0), 0);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedVlan = Number(vlanIdInput);
    const validVlan =
      Number.isInteger(parsedVlan) && parsedVlan >= 1 && parsedVlan <= 4094
        ? parsedVlan
        : device.vlanId;
    onUpdateMeta(device.id, {
      department: department.trim() || undefined,
      assetTag: assetTag.trim() || undefined,
      notes: notes.trim() || undefined,
      vlanId: validVlan,
      vlanName: vlanNameInput.trim() || `VLAN ${validVlan}`,
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Chi tiết thiết bị ${device.hostname}`}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{SOURCE_LABELS[device.source]}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">VLAN {device.vlanId}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  device.status === 'online'
                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                    : 'font-medium text-rose-700 dark:text-rose-400'
                }
              >
                {device.status === 'online' ? 'Đang trực tuyến' : 'Ngoại tuyến'}
              </span>
            </div>
            <h2 className="mt-1 truncate text-xl font-semibold text-slate-900 dark:text-slate-100">
              {device.hostname}
            </h2>
            <p className="mt-0.5 font-mono text-sm tabular-nums text-slate-600 dark:text-slate-400">
              {device.ip} / {device.mac} · {device.vendor}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Đóng bảng chi tiết"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          {/* Section 1: Hardware Specs */}
          <section>
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Cpu className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3>Cấu hình phần cứng & Hệ điều hành</h3>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-slate-200 pt-3 text-sm sm:grid-cols-2 dark:border-slate-800">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Bộ xử lý (CPU)</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {device.hardware.cpuModel || 'Chưa thu thập'}
                </dd>
                {device.hardware.cpuCores > 0 && (
                  <dd className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {device.hardware.cpuCores} nhân
                    {device.hardware.cpuThreads ? ` / ${device.hardware.cpuThreads} luồng` : ''}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Bộ nhớ (RAM)</dt>
                <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {device.hardware.ramTotalGb > 0 ? `${device.hardware.ramTotalGb} GB` : 'Chưa thu thập'}
                </dd>
                {device.hardware.ramDetail && (
                  <dd className="text-xs text-slate-500 dark:text-slate-400">
                    {device.hardware.ramDetail}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Hệ điều hành</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {device.osVersion}
                </dd>
                {typeof device.uptimeHours === 'number' && device.uptimeHours > 0 && (
                  <dd className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Thời gian hoạt động: {device.uptimeHours} giờ
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Đồ họa (GPU) / Phần cứng</dt>
                <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                  {device.hardware.gpu || device.hardware.model || 'Không có thông tin GPU'}
                </dd>
                {(device.hardware.manufacturer || device.hardware.serialNumber) && (
                  <dd className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {[device.hardware.manufacturer, device.hardware.serialNumber]
                      .filter(Boolean)
                      .join(' · S/N: ')}
                  </dd>
                )}
              </div>
              {device.loggedInUser && (
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Người dùng đăng nhập</dt>
                  <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                    {device.loggedInUser}
                  </dd>
                </div>
              )}
              {device.hardware.biosVersion && (
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Phiên bản BIOS / Firmware</dt>
                  <dd className="mt-0.5 font-mono text-sm tabular-nums text-slate-900 dark:text-slate-100">
                    {device.hardware.biosVersion}
                  </dd>
                </div>
              )}
            </dl>

            {/* Storage Disks */}
            {device.hardware.disks.length > 0 && (
              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5 font-medium">
                    <HardDrive className="h-3.5 w-3.5" />
                    Lưu trữ ({device.hardware.disks.length} ổ đĩa)
                  </span>
                  <span className="font-mono tabular-nums">Tổng {totalDiskGb} GB</span>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg dark:divide-slate-800 dark:border-slate-800">
                  {device.hardware.disks.map((disk, idx) => (
                    <div
                      key={`${disk.name}-${idx}`}
                      className="flex items-center justify-between px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {disk.name}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">{disk.type}</span>
                        {disk.mount && (
                          <>
                            <span className="mx-1.5 text-slate-400">·</span>
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {disk.mount}
                            </span>
                          </>
                        )}
                      </div>
                      <span className="shrink-0 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {disk.sizeGb} GB
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Network & 802.1Q VLAN Configuration */}
          <section className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Network className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h3>Cấu hình mạng LAN & Phân đoạn VLAN 802.1Q</h3>
            </div>

            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">VLAN chính & Chế độ cổng</dt>
                <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  VLAN {device.vlanId} — {device.vlanName}
                </dd>
                <dd className="text-xs text-slate-500 dark:text-slate-400">
                  {VLAN_MODE_LABELS[device.vlanMode]}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 dark:text-slate-400">Subnet & Gateway</dt>
                <dd className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {device.subnet}
                </dd>
                <dd className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  Gateway: {device.gateway || 'Chưa xác định'}
                </dd>
              </div>

              {device.allowedVlans && device.allowedVlans.length > 0 && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">
                    Danh sách VLAN cho phép (Trunk Allowed VLANs)
                  </dt>
                  <dd className="mt-0.5 font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                    {device.allowedVlans.map((id) => `VLAN ${id}`).join(' · ')}
                  </dd>
                </div>
              )}

              {device.switchLink && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">
                    Kết nối cổng Switch ({device.switchLink.protocol || 'LLDP'})
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-slate-900 dark:text-slate-100">
                    {device.switchLink.switchName} / Cổng {device.switchLink.switchPort}
                    {device.switchLink.switchIp ? ` (${device.switchLink.switchIp})` : ''}
                  </dd>
                </div>
              )}
            </dl>

            {/* NIC List */}
            {device.adapters.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Giao diện card mạng ({device.adapters.length})
                </p>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {device.adapters.map((nic, idx) => (
                    <div key={`${nic.name}-${idx}`} className="px-3 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {nic.name}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          VLAN {nic.vlanId ?? device.vlanId} · {nic.vlanMode || device.vlanMode}
                          {nic.mtu ? ` · MTU ${nic.mtu}` : ''}
                          {nic.speedMbps ? ` · ${nic.speedMbps} Mbps` : ''}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>IP: {nic.cidr || nic.ip}</span>
                        <span>MAC: {nic.mac}</span>
                        {nic.dnsServers && nic.dnsServers.length > 0 && (
                          <span>DNS: {nic.dnsServers.join(', ')}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Open TCP Ports */}
            <div className="mt-4">
              <p className="mb-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Cổng dịch vụ đang mở (TCP)
              </p>
              <p className="font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                {device.openPorts.length > 0
                  ? device.openPorts.join(' · ')
                  : 'Chưa phát hiện cổng mở hoặc chưa chạy quét cổng'}
              </p>
            </div>
          </section>

          {/* Section 3: Editable IT Asset Metadata & VLAN Override */}
          <section className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {device.deviceType === 'server' ? (
                <Server className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              ) : (
                <Monitor className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              )}
              <h3>Ghi chú kiểm kê & Phân loại VLAN</h3>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Mã tài sản (Asset Tag)
                  </label>
                  <input
                    type="text"
                    value={assetTag}
                    onChange={(e) => setAssetTag(e.target.value)}
                    placeholder="VD: IT-WS-014"
                    maxLength={40}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Phòng ban / Vị trí
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="VD: Phòng Kỹ thuật tầng 3"
                    maxLength={80}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Gán VLAN ID (1–4094)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={4094}
                    value={vlanIdInput}
                    onChange={(e) => setVlanIdInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Tên VLAN
                  </label>
                  <input
                    type="text"
                    value={vlanNameInput}
                    onChange={(e) => setVlanNameInput(e.target.value)}
                    maxLength={80}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Ghi chú kỹ thuật
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={300}
                  placeholder="Ghi chú bảo trì, quyền truy cập VLAN hoặc thông tin nâng cấp..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="text-xs text-emerald-700 dark:text-emerald-400">
                  {savedNotice && (
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Đã lưu cập nhật tài sản cục bộ
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
                >
                  <Save className="h-4 w-4" />
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
