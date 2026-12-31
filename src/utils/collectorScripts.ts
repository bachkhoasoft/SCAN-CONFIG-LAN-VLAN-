import type { LanDevice, VlanConfig } from '../types/network.ts';

export function buildWindowsPowerShellScript(apiBaseUrl: string, ingestToken: string): string {
  const endpoint = `${apiBaseUrl.replace(/\/$/, '')}/api/ingest`;
  return `#Requires -Version 5.1
<#
.SYNOPSIS
  NetAudit LAN & VLAN — Script thu thập cấu hình phần cứng máy tính Windows & thông tin 802.1Q VLAN.
.DESCRIPTION
  Thu thập CPU, RAM, Ổ cứng, GPU, Serial BIOS, Hệ điều hành, Card mạng (IP/MAC/Gateway/DNS/802.1Q VLAN ID)
  và hỗ trợ quét 1 máy cục bộ hoặc quét nhiều máy trong mạng LAN qua WinRM/CIM.
.EXAMPLE
  .\\scan-lan-vlan.ps1 -PushToServer
  .\\scan-lan-vlan.ps1 -ComputerNames @("PC-KT01","PC-KT02","SRV-APP01") -OutputFile "lan-audit.json"
#>

param(
  [string[]]$ComputerNames = @($env:COMPUTERNAME),
  [string]$EndpointUrl = "${endpoint}",
  [string]$IngestToken = "${ingestToken}",
  [string]$OutputFile = "netaudit-lan-vlan.json",
  [switch]$PushToServer
)

function Collect-HostInventory {
  param([string]$Target)

  $isLocal = ($Target -eq $env:COMPUTERNAME -or $Target -eq "localhost" -or $Target -eq "127.0.0.1")
  $cimParams = if ($isLocal) { @{} } else { @{ ComputerName = $Target } }

  try {
    $cs   = Get-CimInstance Win32_ComputerSystem @cimParams -ErrorAction Stop
    $os   = Get-CimInstance Win32_OperatingSystem @cimParams
    $cpu  = Get-CimInstance Win32_Processor @cimParams | Select-Object -First 1
    $bios = Get-CimInstance Win32_BIOS @cimParams
    $gpu  = Get-CimInstance Win32_VideoController @cimParams | Select-Object -First 1
    $disks = Get-CimInstance Win32_DiskDrive @cimParams | ForEach-Object {
      @{
        name   = $_.Model
        sizeGb = [math]::Round($_.Size / 1GB)
        type   = if ($_.MediaType -match "SSD|Solid" -or $_.Model -match "NVMe|SSD") { "SSD / NVMe" } else { "HDD" }
      }
    }

    $ramModules = Get-CimInstance Win32_PhysicalMemory @cimParams
    $ramSpeed = ($ramModules | Select-Object -First 1).Speed
    $ramTotalGb = [math]::Round($cs.TotalPhysicalMemory / 1GB, 1)

    $adapters = @()
    $primaryIp = ""
    $primaryMac = ""
    $primaryVlanId = 1
    $primaryGw = ""
    $primarySubnet = ""

    $netAdapters = if ($isLocal) {
      Get-NetAdapter | Where-Object { $_.Status -eq "Up" }
    } else {
      Get-CimInstance Win32_NetworkAdapterConfiguration @cimParams | Where-Object { $_.IPEnabled -eq $true }
    }

    if ($isLocal) {
      foreach ($nic in $netAdapters) {
        $ipCfg = Get-NetIPConfiguration -InterfaceIndex $nic.ifIndex -ErrorAction SilentlyContinue
        $ipv4 = $ipCfg.IPv4Address | Select-Object -First 1
        if (-not $ipv4) { continue }

        # Đọc 802.1Q VLAN ID từ thuộc tính nâng cao của card mạng Windows
        $vlanProp = Get-NetAdapterAdvancedProperty -Name $nic.Name -RegistryKeyword "VlanID" -ErrorAction SilentlyContinue
        $vlanId = 1
        if ($vlanProp -and $vlanProp.DisplayValue -match "^\\d+$") {
          $parsed = [int]$vlanProp.DisplayValue
          if ($parsed -ge 1 -and $parsed -le 4094) { $vlanId = $parsed }
        }

        $gw = ($ipCfg.IPv4DefaultGateway | Select-Object -First 1).NextHop
        $mac = ($nic.MacAddress -replace "-", ":").ToUpper()
        $cidr = "$($ipv4.IPAddress)/$($ipv4.PrefixLength)"

        if (-not $primaryIp) {
          $primaryIp = $ipv4.IPAddress
          $primaryMac = $mac
          $primaryVlanId = $vlanId
          $primaryGw = $gw
          $primarySubnet = $cidr
        }

        $adapters += @{
          name      = $nic.Name
          ip        = $ipv4.IPAddress
          cidr      = $cidr
          mac       = $mac
          speedMbps = [math]::Round($nic.LinkSpeed.Split(" ")[0] * $(if ($nic.LinkSpeed -match "Gbps") { 1000 } else { 1 }))
          vlanId    = $vlanId
          vlanName  = if ($vlanId -eq 1) { "Native VLAN 1" } else { "VLAN $vlanId" }
          vlanMode  = if ($vlanId -eq 1) { "untagged" } else { "access" }
          gateway   = $gw
          linkState = "up"
        }
      }
    } else {
      foreach ($cfg in $netAdapters) {
        $ip = ($cfg.IPAddress | Where-Object { $_ -match "^\\d+\\.\\d+\\.\\d+\\.\\d+$" } | Select-Object -First 1)
        if (-not $ip) { continue }
        $mac = ($cfg.MACAddress -replace "-", ":").ToUpper()
        $gw = ($cfg.DefaultIPGateway | Select-Object -First 1)
        if (-not $primaryIp) {
          $primaryIp = $ip; $primaryMac = $mac; $primaryGw = $gw; $primarySubnet = "$ip/24"
        }
        $adapters += @{
          name = $cfg.Description; ip = $ip; mac = $mac; vlanId = 1; vlanMode = "untagged"; gateway = $gw; linkState = "up"
        }
      }
    }

    if (-not $primaryIp) { return $null }

    $uptimeHours = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1)

    return @{
      hostname     = $cs.Name
      ip           = $primaryIp
      mac          = $primaryMac
      deviceType   = if ($os.ProductType -eq 1) { "workstation" } else { "server" }
      osFamily     = "Windows"
      osVersion    = "$($os.Caption) ($($os.Version))"
      status       = "online"
      vlanId       = $primaryVlanId
      vlanName     = if ($primaryVlanId -eq 1) { "Native VLAN 1" } else { "VLAN $primaryVlanId" }
      vlanMode     = if ($primaryVlanId -eq 1) { "untagged" } else { "access" }
      subnet       = $primarySubnet
      gateway      = $primaryGw
      loggedInUser = $cs.UserName
      uptimeHours  = $uptimeHours
      hardware     = @{
        cpuModel     = $cpu.Name.Trim()
        cpuCores     = [int]$cpu.NumberOfCores
        cpuThreads   = [int]$cpu.NumberOfLogicalProcessors
        ramTotalGb   = $ramTotalGb
        ramDetail    = "$ramTotalGb GB ($($ramModules.Count) thanh @ $ramSpeed MHz)"
        disks        = @($disks)
        gpu          = if ($gpu) { $gpu.Name } else { "" }
        manufacturer = $cs.Manufacturer
        model        = $cs.Model
        serialNumber = $bios.SerialNumber
        biosVersion  = $bios.SMBIOSBIOSVersion
      }
      adapters     = @($adapters)
    }
  } catch {
    Write-Warning "Không thể truy vấn máy $Target : $($_.Exception.Message)"
    return $null
  }
}

$results = @()
foreach ($target in $ComputerNames) {
  Write-Host "Đang quét cấu hình máy $target..."
  $item = Collect-HostInventory -Target $target
  if ($item) { $results += $item }
}

$jsonBody = @{ devices = $results } | ConvertTo-Json -Depth 8
$jsonBody | Out-File -FilePath $OutputFile -Encoding utf8
Write-Host "Đã xuất $($results.Count) máy tính ra tệp $OutputFile"

if ($PushToServer -and $results.Count -gt 0) {
  try {
    $resp = Invoke-RestMethod -Uri $EndpointUrl -Method Post -ContentType "application/json; charset=utf-8" -Headers @{ "X-Ingest-Token" = $IngestToken } -Body $jsonBody
    Write-Host "Đã đồng bộ thành công $($resp.accepted) thiết bị lên NetAudit LAN & VLAN."
  } catch {
    Write-Error "Lỗi gửi dữ liệu lên server: $($_.Exception.Message)"
  }
}
`;
}

export function buildLinuxBashScript(apiBaseUrl: string, ingestToken: string): string {
  const endpoint = `${apiBaseUrl.replace(/\/$/, '')}/api/ingest`;
  return `#!/usr/bin/env bash
# NetAudit LAN & VLAN — Script thu thập cấu hình phần cứng Linux & 802.1Q VLAN + LLDP Switch Port
# Sử dụng: chmod +x scan-lan-vlan.sh && sudo ./scan-lan-vlan.sh --push

set -euo pipefail

ENDPOINT="${endpoint}"
TOKEN="${ingestToken}"
OUT_FILE="netaudit-linux-host.json"
PUSH_MODE="\${1:-}"

HOSTNAME_VAL="$(hostname)"
OS_VER="$(grep -m1 '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"' || uname -sr)"
CPU_MODEL="$(awk -F: '/model name/{print $2; exit}' /proc/cpuinfo | xargs || echo 'Unknown CPU')"
CPU_CORES="$(nproc 2>/dev/null || echo 1)"
RAM_GB="$(awk '/MemTotal/{printf "%.1f", $2/1048576}' /proc/meminfo)"
UPTIME_HRS="$(awk '{printf "%.1f", $1/3600}' /proc/uptime)"
SERIAL_NUM="$(cat /sys/class/dmi/id/product_serial 2>/dev/null || echo 'N/A')"
VENDOR_HW="$(cat /sys/class/dmi/id/sys_vendor 2>/dev/null || echo 'Linux Host')"
MODEL_HW="$(cat /sys/class/dmi/id/product_name 2>/dev/null || echo 'Server')"

# Lấy giao diện mạng mặc định & 802.1Q VLAN
DEF_IFACE="$(ip route show default 2>/dev/null | awk '/default/{print $5; exit}' || true)"
DEF_GW="$(ip route show default 2>/dev/null | awk '/default/{print $3; exit}' || true)"
PRIMARY_IP="$(ip -4 -o addr show dev "\${DEF_IFACE:-eth0}" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1 || hostname -I | awk '{print $1}')"
PRIMARY_CIDR="$(ip -4 -o addr show dev "\${DEF_IFACE:-eth0}" 2>/dev/null | awk '{print $4}' | head -n1 || echo "\${PRIMARY_IP}/24")"
PRIMARY_MAC="$(cat "/sys/class/net/\${DEF_IFACE:-eth0}/address" 2>/dev/null | tr '[:lower:]' '[:upper:]' || echo '00:00:00:00:00:00')"

# Phát hiện 802.1Q VLAN ID từ ip -d link hoặc /proc/net/vlan/config
VLAN_ID="$(ip -d link show dev "\${DEF_IFACE:-eth0}" 2>/dev/null | awk '/vlan protocol/{for(i=1;i<=NF;i++) if($i=="id") print $(i+1)}' | head -n1 || true)"
if [ -z "\${VLAN_ID}" ] && [ -f /proc/net/vlan/config ]; then
  VLAN_ID="$(awk -F'|' -v dev="\${DEF_IFACE}" '$1 ~ dev {gsub(/ /,"",$2); print $2; exit}' /proc/net/vlan/config || true)"
fi
VLAN_ID="\${VLAN_ID:-1}"
VLAN_MODE="untagged"
[ "\${VLAN_ID}" != "1" ] && VLAN_MODE="trunk"

# Phát hiện Switch & Port qua lldpctl (nếu máy cài lldpd)
SW_NAME=""
SW_PORT=""
if command -v lldpctl >/dev/null 2>&1; then
  SW_NAME="$(lldpctl 2>/dev/null | awk -F: '/SysName/{print $2; exit}' | xargs || true)"
  SW_PORT="$(lldpctl 2>/dev/null | awk -F: '/PortID/{print $2; exit}' | xargs || true)"
fi

DISK_GB="$(df -BG --total 2>/dev/null | awk '/^total/{gsub(/G/,"",$2); print $2}' || echo 0)"

cat > "\${OUT_FILE}" <<EOF
{
  "devices": [
    {
      "hostname": "\${HOSTNAME_VAL}",
      "ip": "\${PRIMARY_IP}",
      "mac": "\${PRIMARY_MAC}",
      "deviceType": "server",
      "osFamily": "Linux",
      "osVersion": "\${OS_VER}",
      "status": "online",
      "vlanId": \${VLAN_ID},
      "vlanName": "VLAN \${VLAN_ID}",
      "vlanMode": "\${VLAN_MODE}",
      "subnet": "\${PRIMARY_CIDR}",
      "gateway": "\${DEF_GW}",
      "uptimeHours": \${UPTIME_HRS},
      "hardware": {
        "cpuModel": "\${CPU_MODEL}",
        "cpuCores": \${CPU_CORES},
        "ramTotalGb": \${RAM_GB},
        "disks": [{ "name": "Storage Total", "sizeGb": \${DISK_GB}, "type": "Volume" }],
        "manufacturer": "\${VENDOR_HW}",
        "model": "\${MODEL_HW}",
        "serialNumber": "\${SERIAL_NUM}"
      },
      "adapters": [
        {
          "name": "\${DEF_IFACE:-eth0}",
          "ip": "\${PRIMARY_IP}",
          "cidr": "\${PRIMARY_CIDR}",
          "mac": "\${PRIMARY_MAC}",
          "vlanId": \${VLAN_ID},
          "vlanMode": "\${VLAN_MODE}",
          "gateway": "\${DEF_GW}",
          "linkState": "up"
        }
      ]$( [ -n "\${SW_NAME}" ] && printf ',\\n      "switchLink": { "switchName": "%s", "switchPort": "%s", "protocol": "LLDP" }' "\${SW_NAME}" "\${SW_PORT:-eth0}" )
    }
  ]
}
EOF

echo "Đã xuất cấu hình máy & VLAN ra tệp: \${OUT_FILE}"

if [ "\${PUSH_MODE}" = "--push" ]; then
  curl -fsSL -X POST "\${ENDPOINT}" \\
    -H "Content-Type: application/json" \\
    -H "X-Ingest-Token: \${TOKEN}" \\
    -d @"\${OUT_FILE}"
  echo ""
  echo "Đã đồng bộ thành công lên NetAudit LAN & VLAN."
fi
`;
}

export function exportDevicesToCsv(devices: LanDevice[]): string {
  const headers = [
    'Hostname',
    'IP',
    'MAC',
    'Vendor',
    'DeviceType',
    'Status',
    'VLAN_ID',
    'VLAN_Name',
    'VLAN_Mode',
    'Subnet',
    'Gateway',
    'Switch',
    'SwitchPort',
    'OS',
    'CPU',
    'Cores',
    'RAM_GB',
    'Disk_Total_GB',
    'GPU',
    'Serial',
    'Department',
    'AssetTag',
    'OpenPorts',
    'Source',
    'LastSeen',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = devices.map((d) => {
    const totalDisk = d.hardware.disks.reduce((sum, dk) => sum + (dk.sizeGb || 0), 0);
    return [
      d.hostname,
      d.ip,
      d.mac,
      d.vendor,
      d.deviceType,
      d.status,
      d.vlanId,
      d.vlanName,
      d.vlanMode,
      d.subnet,
      d.gateway || '',
      d.switchLink?.switchName || '',
      d.switchLink?.switchPort || '',
      d.osVersion,
      d.hardware.cpuModel,
      d.hardware.cpuCores,
      d.hardware.ramTotalGb,
      totalDisk,
      d.hardware.gpu || '',
      d.hardware.serialNumber || '',
      d.department || '',
      d.assetTag || '',
      d.openPorts.join(';'),
      d.source,
      d.lastSeen,
    ]
      .map(escapeCsv)
      .join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function exportFullReportJson(devices: LanDevice[], vlans: VlanConfig[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      summary: {
        totalDevices: devices.length,
        onlineDevices: devices.filter((d) => d.status === 'online').length,
        totalVlans: vlans.length,
      },
      vlans,
      devices,
    },
    null,
    2
  );
}
