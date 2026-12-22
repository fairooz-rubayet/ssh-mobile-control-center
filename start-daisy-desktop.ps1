<#
start-daisy-desktop.ps1
Generic SSH/VNC desktop launcher (USB/Wi-Fi transport) for Linux mobile devices.

Defaults preserve the original Xiaomi Mi A2 Lite (daisy, postmarketOS) USB workflow.
Reads optional config.json / connection.json from the project root.

No passwords are printed. No secrets are stored by this script.
#>
$ErrorActionPreference = 'Stop'
$Base = $PSScriptRoot
function Fail($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Info($msg) { Write-Host "[*] $msg" -ForegroundColor Cyan }

function Read-JsonFile($path) {
  if (!(Test-Path $path)) { return $null }
  try { return Get-Content -Raw $path | ConvertFrom-Json } catch { return $null }
}

$cfg = Read-JsonFile (Join-Path $Base 'config.json')
if (-not $cfg) { $cfg = Read-JsonFile (Join-Path $Base 'connection.json') }
if (-not $cfg) { $cfg = [pscustomobject]@{} }

$transport = if ($cfg.device -and $cfg.device.transport) { [string]$cfg.device.transport } elseif ($cfg.mode) { [string]$cfg.mode } else { 'usb-wsl' }
if ($transport -eq 'usb') { $transport = 'usb-wsl' }
$sshHost = if ($cfg.ssh -and $cfg.ssh.host) { [string]$cfg.ssh.host } elseif ($cfg.phoneIp) { [string]$cfg.phoneIp } else { '172.16.42.1' }
$sshPort = if ($cfg.ssh -and $cfg.ssh.port) { [int]$cfg.ssh.port } else { 22 }
$sshUser = if ($cfg.ssh -and $cfg.ssh.user) { [string]$cfg.ssh.user } else { 'user' }
$hostIp = if ($cfg.usb -and $cfg.usb.network -and $cfg.usb.network.hostIp) { [string]$cfg.usb.network.hostIp } elseif ($cfg.hostIp) { [string]$cfg.hostIp } else { '172.16.42.2' }
$localPort = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.localPort) { [int]$cfg.remoteDesktop.localPort } else { 5901 }
$remotePort = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.remotePort) { [int]$cfg.remoteDesktop.remotePort } else { 5901 }
$remoteHost = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.remoteHost) { [string]$cfg.remoteDesktop.remoteHost } else { '127.0.0.1' }
$usbipd = if ($cfg.usb -and $cfg.usb.usbipdPath) { [string]$cfg.usb.usbipdPath } else { 'C:\Program Files\usbipd-win\usbipd.exe' }
$expectedVidPid = if ($cfg.usb -and $cfg.usb.expectedVidPid) { [string]$cfg.usb.expectedVidPid } else { '18d1:d001' }
$fastbootVidPid = if ($cfg.usb -and $cfg.usb.fastbootVidPid) { [string]$cfg.usb.fastbootVidPid } else { '18d1:d00d' }
$passwordFile = if ($cfg.ssh -and $cfg.ssh.passwordFile) { [string]$cfg.ssh.passwordFile } else { Join-Path $Base '.device-password.txt' }
if (-not [System.IO.Path]::IsPathRooted($passwordFile)) { $passwordFile = Join-Path $Base $passwordFile }
$askpass = Join-Path $Base 'scripts\_askpass.cmd'
if (!(Test-Path $askpass)) { $askpass = Join-Path $Base '_daisy_askpass.cmd' }

if ($transport -ne 'usb-wsl') {
  Fail "Configured transport is '$transport' (not usb-wsl). Use start-daisy-desktop-wifi.ps1 for Wi-Fi/direct transports, or set device.transport to 'usb-wsl' in config.json."
}

if (-not (Test-Path $usbipd)) { Fail "usbipd-win not found at $usbipd. Install usbipd-win or set usb.usbipdPath in config.json." }

# 1) Find device
$list = & $usbipd list 2>&1 | Out-String
$busid = $null; $state = $null
foreach ($line in ($list -split "`n")) {
  if ($line -match "^\s*(\d+-\d+)\s+$([regex]::Escape($expectedVidPid))\s+.*?\s+(Shared|Attached|Not shared)\s*$") { $busid=$Matches[1]; $state=$Matches[2]; break }
  if ($line -match "^\s*(\d+-\d+)\s+$([regex]::Escape($fastbootVidPid))\s+.*?\s+(Shared|Attached|Not shared)\s*$") { Fail "Device is in fastboot mode ($fastbootVidPid), not a booted Linux/SSH environment." }
}
if (-not $busid) { Fail "USB device ($expectedVidPid) not found. Connect the device (booted, USB networking enabled)." }
Info "Found device at busid $busid ($state)"

# 2) Share/attach
if ($state -eq 'Not shared') {
  Info "Device not shared. Requesting admin bind (UAC prompt)..."
  Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile','-Command',"& '$usbipd' bind --busid $busid" | Out-Null
  $list = & $usbipd list 2>&1 | Out-String
  if ($list -notmatch "$busid\s+$([regex]::Escape($expectedVidPid))\s+.*(Shared|Attached)") { Fail "Bind failed. Run as Admin: $usbipd bind --busid $busid" }
  $state = 'Shared'
}
$null = wsl -u root -e echo ok 2>&1
if ($state -ne 'Attached') {
  Info "Attaching to WSL..."
  & $usbipd attach --wsl --busid $busid | Out-Host
  Start-Sleep -Seconds 3
}

# 3) Configure WSL USB network
Info "Configuring WSL USB network..."
$wslBase = "/mnt/" + ($Base.Substring(0,1).ToLower()) + "/" + ($Base.Substring(3).Replace('\','/'))
$netScript = "$wslBase/scripts/_launcher_net.sh"
if (!(Test-Path (Join-Path $Base 'scripts\_launcher_net.sh'))) { $netScript = "$wslBase/_launcher_net.sh" }
wsl -u root -e bash -lc "HOST_IP='$hostIp' $netScript" | Out-Host

# 4) Wait for SSH
Info "Checking SSH to $sshHost..."
$ok = $false
for ($i=0; $i -lt 20; $i++) {
  $ping = wsl -u root -e bash -lc "timeout 6 bash -lc 'cat < /dev/null > /dev/tcp/$sshHost/$sshPort' 2>/dev/null && echo PING_OK || echo PING_NO" 2>&1 | Out-String
  if ($ping -match 'PING_OK') { $ok = $true; break }
  Start-Sleep -Seconds 2
}
if (-not $ok) { Fail "SSH not reachable at ${sshHost}:$sshPort. Is the device booted and USB networking up?" }
Info "SSH reachable."

# 5) Start tunnel
Info "Starting SSH tunnel localhost:$localPort -> ${sshHost}:${remoteHost}:$remotePort ..."
$existing = $false
try { $existing = (Test-NetConnection -ComputerName 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue -InformationLevel Quiet) } catch {}
if (-not $existing) {
  if (!(Test-Path $passwordFile)) {
    Fail "Password file not found: $passwordFile. Configure ssh.passwordFile or use key/agent auth in the Control Center."
  }
  $env:SSH_ASKPASS = $askpass
  $env:SSH_ASKPASS_REQUIRE = 'force'
  $env:DISPLAY = '1'
  $sshExe = 'C:\Windows\System32\OpenSSH\ssh.exe'
  if (!(Test-Path $sshExe)) { $sshExe = 'ssh.exe' }
  Start-Process -WindowStyle Hidden -FilePath $sshExe -ArgumentList @(
    '-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=NUL',
    '-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no',
    '-o','ExitOnForwardFailure=yes','-N','-L',"127.0.0.1:${localPort}:${remoteHost}:$remotePort",
    '-p',"$sshPort","$sshUser@$sshHost"
  ) | Out-Null
  Start-Sleep -Seconds 5
}
$tcp = $false
try { $tcp = (Test-NetConnection -ComputerName 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue -InformationLevel Quiet) } catch {}
if (-not $tcp) { Fail "Tunnel did not come up on localhost:$localPort. Check device SSH/VNC service." }
Info "Tunnel is up on localhost:$localPort"

# 6) Launch VNC viewer
$viewers = @(
  "$env:ProgramFiles\TigerVNC\vncviewer.exe",
  "$env:ProgramFiles(x86)\TigerVNC\vncviewer.exe",
  "$env:LOCALAPPDATA\TigerVNC\vncviewer.exe",
  "$env:ProgramFiles\RealVNC\VNC Viewer\vncviewer.exe",
  "$env:ProgramFiles(x86)\RealVNC\VNC Viewer\vncviewer.exe"
)
$viewer = $viewers | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($viewer) {
  Info "Launching VNC viewer: $viewer"
  Start-Process $viewer -ArgumentList "localhost:$localPort"
} else {
  Write-Host "No VNC viewer found. Install TigerVNC/RealVNC, then connect to localhost:$localPort" -ForegroundColor Yellow
}
Info "Ready. Close VNC viewer when done (tunnel stays in background until ssh exits)."
