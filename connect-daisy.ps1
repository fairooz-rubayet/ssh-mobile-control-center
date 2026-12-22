# connect-device.ps1 - connect to a Linux mobile device via USB networking through WSL (generic, Daisy defaults)
# Usage: powershell -ExecutionPolicy Bypass -File .\connect-daisy.ps1
$ErrorActionPreference = 'Stop'
$Base = $PSScriptRoot
function Read-JsonFile($path) { if (!(Test-Path $path)) { return $null } try { return Get-Content -Raw $path | ConvertFrom-Json } catch { return $null } }
$cfg = Read-JsonFile (Join-Path $Base 'config.json')
if (-not $cfg) { $cfg = Read-JsonFile (Join-Path $Base 'connection.json') }
if (-not $cfg) { $cfg = [pscustomobject]@{} }
$usbipd = if ($cfg.usb -and $cfg.usb.usbipdPath) { [string]$cfg.usb.usbipdPath } else { 'C:\Program Files\usbipd-win\usbipd.exe' }
$expectedVidPid = if ($cfg.usb -and $cfg.usb.expectedVidPid) { [string]$cfg.usb.expectedVidPid } else { '18d1:d001' }
$sshHost = if ($cfg.ssh -and $cfg.ssh.host) { [string]$cfg.ssh.host } elseif ($cfg.phoneIp) { [string]$cfg.phoneIp } else { '172.16.42.1' }
$sshUser = if ($cfg.ssh -and $cfg.ssh.user) { [string]$cfg.ssh.user } else { 'user' }
$sshPort = if ($cfg.ssh -and $cfg.ssh.port) { [int]$cfg.ssh.port } else { 22 }
$hostIp = if ($cfg.usb -and $cfg.usb.network -and $cfg.usb.network.hostIp) { [string]$cfg.usb.network.hostIp } elseif ($cfg.hostIp) { [string]$cfg.hostIp } else { '172.16.42.2' }

# ensure WSL running
$null = wsl -u root -e echo ok 2>&1
# find device
$out = & $usbipd list 2>&1 | Out-String
if ($out -match "(?m)^(\d+-\d+)\s+$([regex]::Escape($expectedVidPid))\s+.*?\s+(Shared|Attached|Not shared)\s*$") {
  $busid=$Matches[1]; $state=$Matches[2]
  if ($state -eq 'Not shared') {
    Write-Host "Device found ($busid) but not shared. Run as Admin: usbipd bind --busid $busid"
    exit 1
  }
  if ($state -ne 'Attached') {
    & $usbipd attach --wsl --busid $busid | Out-Host
    Start-Sleep -Seconds 3
  }
} else {
  Write-Host "USB device ($expectedVidPid) not found. Is it connected and booted?"
  exit 1
}
# configure USB network inside WSL and SSH
wsl -u root -e bash -c "IF=`$(ip -o link show | awk -F': ' '/enx|usb/{print `$2; exit}'); if [ -n \"`$IF\" ]; then ip link set `$IF up 2>/dev/null; ip addr replace $hostIp/24 dev `$IF 2>/dev/null; fi; exec ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p $sshPort $sshUser@$sshHost"
