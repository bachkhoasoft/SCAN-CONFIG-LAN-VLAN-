import React, { useState, useEffect } from 'react';
import { Radar, RefreshCw, Play, CheckCircle2, AlertCircle, Cpu, Network } from 'lucide-react';
import type { LanDevice, LocalScanResult, SubnetScanResult } from '../types/network.ts';

interface LiveScannerViewProps {
  localScan: LocalScanResult | null;
  isScanningLocal: boolean;
  onRescanLocal: () => void;
  onMergeScannedDevices: (devices: LanDevice[], vlanMeta?: { vlanId: number; vlanName: string; cidr: string }) => void;
  onSelectDevice: (device: LanDevice) => void;
  onNavigateCollector: () => void;
}

const PORT_PRESETS = [
  { port: 22, label: '22 · SSH (Linux/Switch)' },
  { port: 80, label: '80 · HTTP' },
  { port: 135, label: '135 · WMI/RPC' },
  { port: 443, label: '443 · HTTPS' },
  { port: 445, label: '445 · SMB (Windows)' },
  { port: 3389, label: '3389 · RDP' },
  { port: 5985, label: '5985 · WinRM' },
  { port: 161, label: '161 · SNMP' },
  { port: 9100, label: '9100 · Máy in' },
];

export function LiveScannerView({
  localScan,
  isScanningLocal,
  onRescanLocal,
  onMergeScannedDevices,
  onSelectDevice,
  onNavigateCollector,
}: LiveScannerViewProps) {
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [vlanId, setVlanId] = useState('1');
  const [vlanName, setVlanName] = useState('Native VLAN 1');
  const [timeoutMs, setTimeoutMs] = useState(300);
  const [selectedPorts, setSelectedPorts] = useState<number[]>([22, 80, 135, 443, 445, 3389, 5985]);
  const [isSweeping, setIsSweeping] = useState(false);
  const [sweepError, setSweepError] = useState<string | null>(null);
  const [lastSweep, setLastSweep] = useState<SubnetScanResult | null>(null);

  useEffect(() => {
    if (localScan?.detectedSubnets && localScan.detectedSubnets.length > 0) {
      const detected = localScan.detectedSubnets[0];
      const prefix = Number(detected.split('/')[1]) || 24;
      const baseIp = detected.split('/')[0];
      // Cap prefix at /24 for subnet sweep default
      if (prefix < 24) {
        const octets = baseIp.split('.');
        if (octets.length === 4) {
          setCidr(`${octets[0]}.${octets[1]}.${octets[2]}.0/24`);
        }
      } else {
        setCidr(detected);
      }
    }
  }, [localScan]);

  const togglePort = (port: number) => {
    setSelectedPorts((prev) => {
      if (prev.includes(port)) {
        return prev.length > 1 ? prev.filter((p) => p !== port) : prev;
      }
      if (prev.length >= 10) return prev;
      return [...prev, port].sort((a, b) => a - b);
    });
  };

  const handleRunSubnetSweep = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSweeping(true);
    setSweepError(null);

    try {
      const res = await fetch('/api/scan/subnet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cidr: cidr.trim(),
          ports: selectedPorts,
          timeoutMs,
          vlanId: Number(vlanId) || 1,
          vlanName: vlanName.trim() || `VLAN ${Number(vlanId) || 1}`,
        }),
      });
      const data = (await res.json()) as SubnetScanResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Quét dải IP không thành công.');
      }
      setLastSweep(data);
      if (data.devices.length > 0) {
        onMergeScannedDevices(data.devices, {
          vlanId: Number(vlanId) || 1,
          vlanName: vlanName.trim() || `VLAN ${Number(vlanId) || 1}`,
          cidr: data.cidr,
        });
      }
    } catch (err) {
      setSweepError(err instanceof Error ? err.message : 'Lỗi kết nối đến máy chủ quét.');
    } finally {
      setIsSweeping(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Quét trực tiếp mạng LAN & Giao diện VLAN
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Kiểm tra cấu hình phần cứng, card mạng, 802.1Q VLAN cục bộ và thực thi quét cổng TCP + bảng ARP trên dải IP nội bộ RFC 1918.
        </p>
      </div>

      {/* 2-Column Balanced Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Local Host Hardware, NICs, 802.1Q VLANs & ARP */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Máy chủ đang thực thi quét (Local Host)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Đọc trực tiếp phần cứng OS, giao diện mạng, bảng định tuyến, ARP và VLAN 802.1Q.
              </p>
            </div>
            <button
              type="button"
              onClick={onRescanLocal}
              disabled={isScanningLocal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanningLocal ? 'animate-spin' : ''}`} />
              Quét lại
            </button>
          </div>

          {localScan ? (
            <div className="mt-5 space-y-5">
              {/* Host Summary */}
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Cpu className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Phần cứng máy chủ quét</span>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Hostname</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {localScan.hostDevice.hostname}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Hệ điều hành</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {localScan.platform}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500 dark:text-slate-400">CPU & Bộ nhớ</dt>
                    <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                      {localScan.hostDevice.hardware.cpuModel}
                    </dd>
                    <dd className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {localScan.hostDevice.hardware.cpuCores} nhân · {localScan.hostDevice.hardware.ramTotalGb} GB RAM
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Network Interfaces & VLANs */}
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-2">
                    <Network className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    Card mạng & 802.1Q VLAN ({localScan.hostDevice.adapters.length})
                  </span>
                  <span className="font-mono tabular-nums">
                    ARP lân cận: {localScan.arpNeighbors.length}
                  </span>
                </div>

                <div className="mt-2.5 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {localScan.hostDevice.adapters.map((nic) => (
                    <div key={`${nic.name}-${nic.ip}`} className="px-3 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {nic.name}
                        </span>
                        <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                          VLAN {nic.vlanId ?? 1} · {nic.vlanMode || 'untagged'}
                        </span>
                      </div>
                      <div className="mt-1 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {nic.cidr || nic.ip} · {nic.mac}
                        {nic.gateway ? ` · GW ${nic.gateway}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Guidance Note */}
              <div className="rounded-lg bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                <p className="font-medium text-slate-800 dark:text-slate-200">
                  Thu thập cấu hình phần cứng đầy đủ trên mạng công ty
                </p>
                <p className="mt-1">
                  Quét TCP/ARP xác định máy trực tuyến, tên DNS, MAC và cổng mở. Để lấy trọn bộ CPU, RAM, Serial BIOS và thẻ VLAN 802.1Q của từng máy Windows/Linux trong mạng LAN thật, hãy chạy script thu thập tại mục{' '}
                  <button
                    type="button"
                    onClick={onNavigateCollector}
                    className="font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
                  >
                    Script thu thập LAN
                  </button>
                  .
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-6 text-sm text-slate-500 dark:text-slate-400">
              Đang thu thập thông tin máy chủ cục bộ...
            </div>
          )}
        </section>

        {/* Right: Private RFC 1918 Subnet Scanner */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Quét dải địa chỉ IP mạng LAN (Subnet Sweep)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Hỗ trợ các dải mạng nội bộ RFC 1918 từ /24 đến /30 (tối đa 254 IP mỗi lượt), tự động phân giải DNS ngược và nhận diện dịch vụ.
              </p>
            </div>
            <Radar className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
          </div>

          <form onSubmit={handleRunSubnetSweep} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Dải mạng LAN (CIDR)
                </label>
                <input
                  type="text"
                  value={cidr}
                  onChange={(e) => setCidr(e.target.value)}
                  placeholder="192.168.1.0/24"
                  required
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                  {(localScan?.detectedSubnets || []).slice(0, 2).map((sub) => {
                    const normalized = Number(sub.split('/')[1]) < 24
                      ? `${sub.split('/')[0].split('.').slice(0, 3).join('.')}.0/24`
                      : sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setCidr(normalized)}
                        className="font-mono text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                      >
                        Dùng mạng cục bộ ({normalized})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setCidr('192.168.1.0/24')}
                    className="font-mono text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    192.168.1.0/24
                  </button>
                  <button
                    type="button"
                    onClick={() => setCidr('10.10.10.0/24')}
                    className="font-mono text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    10.10.10.0/24
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Thời gian chờ (ms)
                </label>
                <select
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value={180}>180 ms (LAN nhanh)</option>
                  <option value={300}>300 ms (Tiêu chuẩn)</option>
                  <option value={600}>600 ms (Qua VPN/VLAN)</option>
                  <option value={1000}>1000 ms (Độ trễ cao)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Gắn VLAN ID cho dải mạng này
                </label>
                <input
                  type="number"
                  min={1}
                  max={4094}
                  value={vlanId}
                  onChange={(e) => setVlanId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Tên phân đoạn VLAN
                </label>
                <input
                  type="text"
                  value={vlanName}
                  onChange={(e) => setVlanName(e.target.value)}
                  maxLength={80}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                Cổng TCP dò tìm thiết bị & hệ điều hành ({selectedPorts.length}/10)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PORT_PRESETS.map((item) => {
                  const active = selectedPorts.includes(item.port);
                  return (
                    <button
                      key={item.port}
                      type="button"
                      onClick={() => togglePort(item.port)}
                      className={`rounded-md border px-2.5 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {sweepError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{sweepError}</span>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Kết quả tìm thấy sẽ tự động hợp nhất vào bảng kiểm kê.
              </span>
              <button
                type="submit"
                disabled={isSweeping}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isSweeping ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {isSweeping ? 'Đang quét dải IP...' : 'Bắt đầu quét dải IP'}
              </button>
            </div>
          </form>

          {/* Sweep Result Summary */}
          {lastSweep && (
            <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Kết quả quét {lastSweep.cidr}</span>
                </div>
                <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {lastSweep.aliveCount}/{lastSweep.scannedHosts} máy phản hồi · {lastSweep.durationMs} ms
                </div>
              </div>

              {lastSweep.devices.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Không có thiết bị nào phản hồi trên các cổng TCP đã chọn trong dải {lastSweep.cidr}. Nếu mạng LAN của bạn nằm sau firewall hoặc khác phân đoạn mạng với máy chủ hiện tại, hãy chạy Script thu thập LAN trực tiếp trong mạng nội bộ.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {lastSweep.devices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => onSelectDevice(dev)}
                      className="flex w-full items-center justify-between gap-4 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                          {dev.ip}
                        </span>
                        <span className="mx-2 text-slate-300 dark:text-slate-700">|</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {dev.hostname}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          {dev.osVersion}
                        </span>
                      </div>
                      <div className="shrink-0 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Cổng: {dev.openPorts.join(', ')} · {dev.responseMs} ms
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
