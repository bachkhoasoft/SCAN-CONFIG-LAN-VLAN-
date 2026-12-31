import React, { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  Upload,
  RefreshCw,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import type { LanDevice, VlanConfig } from '../types/network.ts';
import {
  buildLinuxBashScript,
  buildWindowsPowerShellScript,
} from '../utils/collectorScripts.ts';

interface CollectorAgentViewProps {
  ingestToken: string;
  onSyncIngested: () => Promise<number>;
  onImportJsonPayload: (devices: LanDevice[], vlans?: VlanConfig[]) => number;
  onExportCsv: () => void;
  onExportJson: () => void;
  deviceCount: number;
}

export function CollectorAgentView({
  ingestToken,
  onSyncIngested,
  onImportJsonPayload,
  onExportCsv,
  onExportJson,
  deviceCount,
}: CollectorAgentViewProps) {
  const [platformTab, setPlatformTab] = useState<'windows' | 'linux'>('windows');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const scriptText = useMemo(() => {
    const token = ingestToken || 'SESSION_TOKEN_PENDING';
    return platformTab === 'windows'
      ? buildWindowsPowerShellScript(originUrl, token)
      : buildLinuxBashScript(originUrl, token);
  }, [platformTab, originUrl, ingestToken]);

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownloadScript = () => {
    const filename = platformTab === 'windows' ? 'scan-lan-vlan.ps1' : 'scan-lan-vlan.sh';
    const blob = new Blob([scriptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePullIngested = async () => {
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const count = await onSyncIngested();
      setSyncMessage(
        count > 0
          ? `Đã đồng bộ thành công ${count} máy tính gửi từ Script Agent.`
          : 'Chưa có máy tính mới nào gửi dữ liệu về /api/ingest trong phiên hiện tại.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;

      let rawDevices: unknown[] = [];
      let rawVlans: VlanConfig[] | undefined;

      if (Array.isArray(parsed)) {
        rawDevices = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as { devices?: unknown[]; vlans?: VlanConfig[] };
        if (Array.isArray(obj.devices)) rawDevices = obj.devices;
        else if ('ip' in obj) rawDevices = [obj];
        if (Array.isArray(obj.vlans)) rawVlans = obj.vlans;
      }

      const validDevices = rawDevices.filter(
        (item): item is LanDevice =>
          Boolean(item && typeof item === 'object' && typeof (item as { ip?: unknown }).ip === 'string')
      );

      if (validDevices.length === 0) {
        throw new Error('Không tìm thấy danh sách thiết bị hợp lệ (thiếu trường ip) trong tệp JSON.');
      }

      const added = onImportJsonPayload(validDevices, rawVlans);
      setImportSuccess(
        `Đã nhập thành công ${added} máy tính${rawVlans?.length ? ` và ${rawVlans.length} cấu hình VLAN` : ''} từ tệp ${file.name}.`
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Tệp JSON không đúng định dạng.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Script thu thập phần cứng LAN & Nhập / Xuất dữ liệu
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Chạy trực tiếp trên máy trạm hoặc máy chủ trong mạng LAN thật để thu thập đầy đủ CPU, RAM, ổ đĩa, Serial BIOS, thẻ 802.1Q VLAN và cổng Switch LLDP, sau đó đẩy thẳng về ứng dụng hoặc nhập bằng tệp JSON.
        </p>
      </div>

      {/* Top Row: Session Ingest Endpoint & Import/Export */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Session Ingest API Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Điểm tiếp nhận dữ liệu trực tiếp (/api/ingest)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Script chạy trên mạng nội bộ có thể gửi JSON trực tiếp bằng khóa phiên bên dưới.
              </p>
            </div>
            <KeyRound className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
          </div>

          <dl className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Endpoint POST</dt>
              <dd className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 font-mono text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                <span className="truncate">{originUrl}/api/ingest</span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(`${originUrl}/api/ingest`, 'endpoint')}
                  className="shrink-0 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                  aria-label="Sao chép URL endpoint"
                >
                  {copiedKey === 'endpoint' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </dd>
            </div>

            <div>
              <dt className="text-slate-500 dark:text-slate-400">Header X-Ingest-Token (Phiên hiện tại)</dt>
              <dd className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 font-mono text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                <span className="truncate">{ingestToken || 'Đang khởi tạo...'}</span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(ingestToken, 'token')}
                  className="shrink-0 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                  aria-label="Sao chép token phiên"
                >
                  {copiedKey === 'token' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </dd>
            </div>
          </dl>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {syncMessage || 'Nhấn đồng bộ sau khi chạy script với cờ -PushToServer / --push.'}
            </span>
            <button
              type="button"
              onClick={handlePullIngested}
              disabled={isSyncing}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Đồng bộ máy từ Agent
            </button>
          </div>
        </section>

        {/* File Import & Report Export */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Nhập tệp JSON kiểm kê & Xuất báo cáo
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Hỗ trợ môi trường mạng nội bộ tách biệt (air-gapped): chạy script xuất tệp <code className="font-mono">.json</code> rồi tải lên tại đây.
            </p>

            <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-950/60">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
                id="json-import-input"
              />
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    Tải lên tệp kết quả từ scan-lan-vlan.ps1 / .sh
                  </p>
                  <p className="mt-0.5">Chấp nhận định dạng JSON danh sách thiết bị & cấu hình VLAN.</p>
                </div>
                <label
                  htmlFor="json-import-input"
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Chọn tệp JSON
                </label>
              </div>
            </div>

            {importError && (
              <div className="mt-3 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{importError}</span>
              </div>
            )}
            {importSuccess && (
              <p className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {importSuccess}
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Hiện có {deviceCount} máy tính sẵn sàng xuất báo cáo
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportCsv}
                disabled={deviceCount === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Xuất Excel CSV
              </button>
              <button
                type="button"
                onClick={onExportJson}
                disabled={deviceCount === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <FileJson className="h-3.5 w-3.5" />
                Xuất báo cáo JSON
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Collector Script Viewer */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setPlatformTab('windows')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                platformTab === 'windows'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Windows PowerShell (WMI / CIM + 802.1Q)
            </button>
            <button
              type="button"
              onClick={() => setPlatformTab('linux')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                platformTab === 'linux'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Linux / Server Bash (ip -d link + LLDP)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyToClipboard(scriptText, 'script')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {copiedKey === 'script' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedKey === 'script' ? 'Đã sao chép' : 'Sao chép mã'}
            </button>
            <button
              type="button"
              onClick={handleDownloadScript}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Tải {platformTab === 'windows' ? 'scan-lan-vlan.ps1' : 'scan-lan-vlan.sh'}
            </button>
          </div>
        </div>

        <pre className="mt-4 max-h-[420px] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200 dark:border-slate-800">
          <code>{scriptText}</code>
        </pre>
      </section>
    </div>
  );
}
