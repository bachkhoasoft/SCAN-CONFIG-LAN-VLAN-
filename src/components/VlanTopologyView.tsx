import React, { useState } from 'react';
import {
  Network,
  Terminal,
  Plus,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Layers,
} from 'lucide-react';
import type { LanDevice, SwitchParseResult, VlanConfig } from '../types/network.ts';
import { SAMPLE_CISCO_CONFIG, SAMPLE_MIKROTIK_CONFIG } from '../data/labNetworkData.ts';

interface VlanTopologyViewProps {
  vlans: VlanConfig[];
  devices: LanDevice[];
  onFilterDevicesByVlan: (vlanId: number) => void;
  onAddManualVlan: (vlan: VlanConfig) => void;
  onApplySwitchParse: (result: SwitchParseResult) => void;
}

const VLAN_MODE_VN: Record<VlanConfig['mode'], string> = {
  tagged: '802.1Q Tagged',
  untagged: 'Untagged / Native',
  management: 'Management VLAN',
  trunk: 'Trunk / Multi-VLAN',
};

export function VlanTopologyView({
  vlans,
  devices,
  onFilterDevicesByVlan,
  onAddManualVlan,
  onApplySwitchParse,
}: VlanTopologyViewProps) {
  const [vendor, setVendor] = useState<'auto' | 'cisco' | 'mikrotik' | 'hp-aruba' | 'linux'>('auto');
  const [rawConfig, setRawConfig] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseResult, setParseResult] = useState<SwitchParseResult | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  // Manual VLAN form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newVlanId, setNewVlanId] = useState('50');
  const [newVlanName, setNewVlanName] = useState('');
  const [newSubnet, setNewSubnet] = useState('10.10.50.0/24');
  const [newGateway, setNewGateway] = useState('10.10.50.1');
  const [newDesc, setNewDesc] = useState('');
  const [newMode, setNewMode] = useState<VlanConfig['mode']>('tagged');

  const handleParseConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawConfig.trim()) return;
    setIsParsing(true);
    setAppliedNotice(null);

    try {
      const res = await fetch('/api/parse/switch-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vendor, rawText: rawConfig }),
      });
      const data = (await res.json()) as SwitchParseResult;
      setParseResult(data);
    } finally {
      setIsParsing(false);
    }
  };

  const handleCommitParsed = () => {
    if (!parseResult || parseResult.vlans.length === 0) return;
    onApplySwitchParse(parseResult);
    setAppliedNotice(
      `Đã đồng bộ ${parseResult.vlans.length} VLAN và ${parseResult.macBindings.length} ánh xạ MAC–Cổng Switch vào hệ thống.`
    );
  };

  const handleCreateManualVlan = (e: React.FormEvent) => {
    e.preventDefault();
    const id = Number(newVlanId);
    if (!Number.isInteger(id) || id < 1 || id > 4094) return;
    onAddManualVlan({
      vlanId: id,
      name: newVlanName.trim() || `VLAN_${id}`,
      description: newDesc.trim() || `Phân đoạn mạng VLAN ${id}`,
      subnet: newSubnet.trim() || 'Chưa khai báo',
      gateway: newGateway.trim() || '—',
      mode: newMode,
      status: 'active',
      mtu: 1500,
      switchName: 'Core-Switch',
      accessPorts: [],
      trunkPorts: [],
      source: 'manual',
    });
    setNewVlanName('');
    setNewDesc('');
    setShowAddForm(false);
  };

  const sortedVlans = [...vlans].sort((a, b) => a.vlanId - b.vlanId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Cấu hình phân đoạn VLAN & Sơ đồ Switch
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Quản lý cấu hình 802.1Q VLAN, dải địa chỉ Subnet/Gateway, cổng Access/Trunk và phân tích trực tiếp cấu hình từ Switch Cisco, MikroTik, HP/Aruba hoặc Linux.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Khai báo VLAN thủ công
        </button>
      </div>

      {/* Optional Add Manual VLAN Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateManualVlan}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Thêm định nghĩa VLAN mới
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                VLAN ID (1–4094)
              </label>
              <input
                type="number"
                min={1}
                max={4094}
                required
                value={newVlanId}
                onChange={(e) => setNewVlanId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Tên VLAN
              </label>
              <input
                type="text"
                required
                value={newVlanName}
                onChange={(e) => setNewVlanName(e.target.value)}
                placeholder="VLAN50_VoIP"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Subnet CIDR
              </label>
              <input
                type="text"
                value={newSubnet}
                onChange={(e) => setNewSubnet(e.target.value)}
                placeholder="10.10.50.0/24"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Gateway SVI
              </label>
              <input
                type="text"
                value={newGateway}
                onChange={(e) => setNewGateway(e.target.value)}
                placeholder="10.10.50.1"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Chế độ
              </label>
              <select
                value={newMode}
                onChange={(e) => setNewMode(e.target.value as VlanConfig['mode'])}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="tagged">802.1Q Tagged</option>
                <option value="untagged">Untagged / Native</option>
                <option value="trunk">Trunk / Multi-VLAN</option>
                <option value="management">Management VLAN</option>
              </select>
            </div>
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mô tả mục đích phân đoạn (VD: Hệ thống điện thoại IP và tổng đài)..."
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
              >
                Lưu VLAN
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Visual VLAN Segmentation Map (Architectural Grid) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Bản đồ phân đoạn VLAN ({sortedVlans.length} VLAN)
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Nhấn vào một VLAN để lọc danh sách máy tính thuộc phân đoạn đó
          </span>
        </div>

        {sortedVlans.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Chưa có cấu hình VLAN nào. Hãy dán cấu hình Switch bên dưới hoặc quét máy chủ cục bộ.
          </p>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {sortedVlans.map((vlan) => {
              const memberDevices = devices.filter((d) => d.vlanId === vlan.vlanId);
              const onlineCount = memberDevices.filter((d) => d.status === 'online').length;
              return (
                <div
                  key={`${vlan.vlanId}-${vlan.subnet}`}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/50 p-4 transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-blue-800"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                        VLAN {vlan.vlanId}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {VLAN_MODE_VN[vlan.mode]} · MTU {vlan.mtu}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                      {vlan.name}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {vlan.description}
                    </p>

                    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200/80 pt-3 font-mono text-xs tabular-nums dark:border-slate-800">
                      <div>
                        <dt className="font-sans text-slate-500 dark:text-slate-400">Subnet</dt>
                        <dd className="mt-0.5 text-slate-900 dark:text-slate-100">{vlan.subnet}</dd>
                      </div>
                      <div>
                        <dt className="font-sans text-slate-500 dark:text-slate-400">Gateway SVI</dt>
                        <dd className="mt-0.5 text-slate-900 dark:text-slate-100">{vlan.gateway}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="font-sans text-slate-500 dark:text-slate-400">
                          Cổng Switch ({vlan.switchName || 'Switch'})
                        </dt>
                        <dd className="mt-0.5 truncate text-slate-700 dark:text-slate-300">
                          {vlan.accessPorts.length > 0
                            ? `Access: ${vlan.accessPorts.slice(0, 4).join(', ')}${
                                vlan.accessPorts.length > 4 ? ` (+${vlan.accessPorts.length - 4})` : ''
                              }`
                            : 'Access: —'}
                          {vlan.trunkPorts.length > 0
                            ? ` · Trunk: ${vlan.trunkPorts.slice(0, 3).join(', ')}`
                            : ''}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-200/80 pt-3 dark:border-slate-800">
                    <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {memberDevices.length} thiết bị ({onlineCount} trực tuyến)
                    </span>
                    <button
                      type="button"
                      onClick={() => onFilterDevicesByVlan(vlan.vlanId)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 transition-colors hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap"
                    >
                      Xem máy tính
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Switch & Linux VLAN Config Parser */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Trình phân tích cấu hình Switch & 802.1Q VLAN
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Dán kết quả từ Cisco IOS (<code className="font-mono">show vlan brief</code>,{' '}
              <code className="font-mono">show running-config</code>,{' '}
              <code className="font-mono">show mac address-table</code>), MikroTik RouterOS, HP/Aruba hoặc Linux (<code className="font-mono">ip -d link</code>) để tự động trích xuất VLAN và ánh xạ MAC vào cổng Switch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setVendor('cisco');
                setRawConfig(SAMPLE_CISCO_CONFIG);
                setParseResult(null);
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Chèn mẫu Cisco IOS
            </button>
            <button
              type="button"
              onClick={() => {
                setVendor('mikrotik');
                setRawConfig(SAMPLE_MIKROTIK_CONFIG);
                setParseResult(null);
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Chèn mẫu MikroTik
            </button>
          </div>
        </div>

        <form onSubmit={handleParseConfig} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Định dạng thiết bị:
            </label>
            <select
              value={vendor}
              onChange={(e) =>
                setVendor(e.target.value as 'auto' | 'cisco' | 'mikrotik' | 'hp-aruba' | 'linux')
              }
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="auto">Tự động nhận diện</option>
              <option value="cisco">Cisco IOS / IOS-XE / Catalyst</option>
              <option value="mikrotik">MikroTik RouterOS</option>
              <option value="hp-aruba">HP ProCurve / Aruba</option>
              <option value="linux">Linux (ip -d link / /proc/net/vlan/config)</option>
            </select>
          </div>

          <textarea
            rows={8}
            value={rawConfig}
            onChange={(e) => setRawConfig(e.target.value)}
            placeholder="Dán nội dung cấu hình VLAN từ Switch hoặc lệnh ip -d link tại đây..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />

          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Phân tích thuần văn bản trên máy chủ — không lưu mật khẩu hay thực thi lệnh.
            </span>
            <button
              type="submit"
              disabled={isParsing || !rawConfig.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Network className="h-3.5 w-3.5" />
              {isParsing ? 'Đang phân tích...' : 'Phân tích cấu hình VLAN'}
            </button>
          </div>
        </form>

        {/* Parse Preview Result */}
        {parseResult && (
          <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800">
            {parseResult.warnings.length > 0 && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{parseResult.warnings.join(' ')}</span>
              </div>
            )}

            {parseResult.vlans.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Trích xuất được{' '}
                    <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                      {parseResult.vlans.length} VLAN
                    </span>
                    {' · '}
                    <span className="font-mono tabular-nums">{parseResult.portMappings.length}</span> cổng
                    {' · '}
                    <span className="font-mono tabular-nums">{parseResult.macBindings.length}</span> ánh xạ MAC
                    <span className="ml-2 text-xs text-slate-500">
                      (Định dạng: {parseResult.vendor.toUpperCase()})
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCommitParsed}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Áp dụng vào bảng VLAN & Ánh xạ thiết bị
                  </button>
                </div>

                {appliedNotice && (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {appliedNotice}
                  </p>
                )}

                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                        <th className="px-3 py-2 font-medium">VLAN ID</th>
                        <th className="px-3 py-2 font-medium">Tên VLAN</th>
                        <th className="px-3 py-2 font-medium">Subnet / Gateway</th>
                        <th className="px-3 py-2 font-medium">Cổng Access</th>
                        <th className="px-3 py-2 font-medium">Cổng Trunk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {parseResult.vlans.map((v) => (
                        <tr key={v.vlanId}>
                          <td className="px-3 py-2 font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                            {v.vlanId}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                            {v.name}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {v.subnet} {v.gateway !== '—' ? `(${v.gateway})` : ''}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                            {v.accessPorts.length > 0 ? v.accessPorts.join(', ') : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                            {v.trunkPorts.length > 0 ? v.trunkPorts.join(', ') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
