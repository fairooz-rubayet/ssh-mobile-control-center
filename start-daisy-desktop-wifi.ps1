<#
start-daisy-desktop-wifi.ps1
Generic Wi-Fi/direct SSH + VNC tunnel launcher.

Defaults preserve original Daisy Wi-Fi workflow but reads config.json/connection.json.
No passwords are printed.
#>
$ErrorActionPreference = "Stop"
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

$sshHost = if ($cfg.ssh -and $cfg.ssh.host) { [string]$cfg.ssh.host } elseif ($cfg.phoneIp) { [string]$cfg.phoneIp } else { $null }
if (-not $sshHost) {
  $legacy = Join-Path $Base 'wifi-ip.txt'
  if (Test-Path $legacy) { $sshHost = (Get-Content -Raw $legacy).Trim() }
}
if (-not $sshHost) { Fail "No SSH host configured. Set ssh.host/phoneIp in config.json (or create a local wifi-ip.txt for legacy Wi-Fi mode)." }

$sshPort = if ($cfg.ssh -and $cfg.ssh.port) { [int]$cfg.ssh.port } else { 22 }
$sshUser = if ($cfg.ssh -and $cfg.ssh.user) { [string]$cfg.ssh.user } else { 'user' }
$localPort = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.localPort) { [int]$cfg.remoteDesktop.localPort } else { 5901 }
$remotePort = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.remotePort) { [int]$cfg.remoteDesktop.remotePort } else { 5901 }
$remoteHost = if ($cfg.remoteDesktop -and $cfg.remoteDesktop.remoteHost) { [string]$cfg.remoteDesktop.remoteHost } else { '127.0.0.1' }
$passwordFile = if ($cfg.ssh -and $cfg.ssh.passwordFile) { [string]$cfg.ssh.passwordFile } else { Join-Path $Base '.device-password.txt' }
if (-not [System.IO.Path]::IsPathRooted($passwordFile)) { $passwordFile = Join-Path $Base $passwordFile }
$askpass = Join-Path $Base 'scripts\_askpass.cmd'
if (!(Test-Path $askpass)) { $askpass = Join-Path $Base '_daisy_askpass.cmd' }

Write-Host "SSH Mobile Control Center - Wi-Fi/direct desktop" -ForegroundColor Cyan
Write-Host "Target: $sshHost" -ForegroundColor DarkGray

if (!(Test-Path $passwordFile)) { Fail "Password file not found: $passwordFile. Configure ssh.passwordFile or use the Control Center with key/agent auth." }

$env:SSH_ASKPASS = $askpass
$env:SSH_ASKPASS_REQUIRE = "force"
$env:DISPLAY = "1"

$sshExe = "C:\Windows\System32\OpenSSH\ssh.exe"
if (!(Test-Path $sshExe)) { $sshExe = 'ssh.exe' }

Write-Host "Checking SSH..." -ForegroundColor Yellow
$ok = $false
for ($i=0; $i -lt 10; $i++) {
  $out = & $sshExe -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o PreferredAuthentications=password -o PubkeyAuthentication=no -o ConnectTimeout=6 -p $sshPort "$sshUser@$sshHost" "echo PING_OK" 2>$null
  if ($out -match "PING_OK") { $ok = $true; break }
  Start-Sleep -Seconds 2
}
if (-not $ok) {
  Fail "Cannot reach device over SSH at $sshHost. Make sure the device is reachable and the host/IP is current in config.json."
}
Write-Host "SSH reachable." -ForegroundColor Green

$portUp = $false
try { $portUp = (Test-NetConnection -ComputerName 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue -InformationLevel Quiet) } catch {}
if ($portUp) {
  Write-Host "Local port $localPort already listening (existing tunnel) - reusing it." -ForegroundColor DarkYellow
} else {
  Write-Host "Starting VNC tunnel..." -ForegroundColor Yellow
  Start-Process -WindowStyle Hidden -FilePath $sshExe -ArgumentList @('-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=NUL','-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no','-o','ExitOnForwardFailure=yes','-N','-L',"127.0.0.1:${localPort}:${remoteHost}:$remotePort",'-p',"$sshPort","$sshUser@$sshHost")
  for ($i=0; $i -lt 10; $i++) {
    Start-Sleep -Seconds 2
    try { if (Test-NetConnection -ComputerName 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue -InformationLevel Quiet) { $portUp = $true; break } } catch {}
  }
  if (-not $portUp) { Fail "VNC tunnel did not come up on localhost:$localPort" }
  Write-Host "Tunnel up." -ForegroundColor Green
}

$vnc = "C:\Program Files\TigerVNC\vncviewer64.exe"
if (Test-Path $vnc) {
  Start-Process $vnc -ArgumentList @("localhost:$localPort")
  Write-Host "Opened TigerVNC viewer." -ForegroundColor Green
} else {
  Start-Process "vnc://127.0.0.1:$localPort"
  Write-Host "Opened default VNC handler." -ForegroundColor Green
}

Write-Host "Done. Remote desktop is available (if VNC is running on the device)." -ForegroundColor Cyan
