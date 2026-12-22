$ErrorActionPreference = "Continue"
$Base = $PSScriptRoot
$cfgPath = Join-Path $Base "config.json"
if (!(Test-Path $cfgPath)) { $cfgPath = Join-Path $Base "connection.json" }
$sshHost = "172.16.42.1"
$sshUser = "user"
$sshPort = 22
if (Test-Path $cfgPath) {
  try {
    $cfg = Get-Content -Raw $cfgPath | ConvertFrom-Json
    if ($cfg.ssh -and $cfg.ssh.host) { $sshHost = [string]$cfg.ssh.host }
    elseif ($cfg.phoneIp) { $sshHost = [string]$cfg.phoneIp }
    if ($cfg.ssh -and $cfg.ssh.user) { $sshUser = [string]$cfg.ssh.user }
    if ($cfg.ssh -and $cfg.ssh.port) { $sshPort = [int]$cfg.ssh.port }
  } catch {}
}
if ($env:SMCC_SSH_HOST) { $sshHost = $env:SMCC_SSH_HOST }
if ($env:DAISY_PHONE_IP) { $sshHost = $env:DAISY_PHONE_IP }

Write-Host "SD Hub" -ForegroundColor Cyan
Write-Host "Target: $sshHost" -ForegroundColor DarkGray

$askpass = Join-Path $Base "scripts\_askpass.cmd"
if (!(Test-Path $askpass)) { $askpass = Join-Path $Base "_daisy_askpass.cmd" }
if (!(Test-Path $askpass)) { Write-Host "Missing askpass helper (scripts/_askpass.cmd). Configure SSH key auth or create a local askpass helper." -ForegroundColor Red; exit 1 }
$env:SSH_ASKPASS = $askpass
$env:SSH_ASKPASS_REQUIRE = "force"
$env:DISPLAY = "1"

# Ensure SSH reachable
Write-Host "Checking SSH..." -ForegroundColor Yellow
$sshExe = 'C:\Windows\System32\OpenSSH\ssh.exe'
if (!(Test-Path $sshExe)) { $sshExe = 'ssh.exe' }
$out = & $sshExe -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o PreferredAuthentications=password -o PubkeyAuthentication=no -o ConnectTimeout=8 -p $sshPort "$sshUser@$sshHost" "echo PING_OK" 2>$null
if ($out -notmatch "PING_OK") {
  Write-Host "Cannot reach device at $sshHost over SSH. Update config.json ssh.host/phoneIp." -ForegroundColor Red
  exit 1
}
Write-Host "SSH OK." -ForegroundColor Green

# Tunnel localhost:8787 -> device 127.0.0.1:8787
$portUp = $false
try { $portUp = (Test-NetConnection -ComputerName 127.0.0.1 -Port 8787 -WarningAction SilentlyContinue -InformationLevel Quiet) } catch {}
if ($portUp) {
  Write-Host "Local port 8787 already listening (reusing existing tunnel)." -ForegroundColor DarkYellow
} else {
  Write-Host "Starting SD Hub tunnel..." -ForegroundColor Yellow
  Start-Process -WindowStyle Hidden -FilePath $sshExe -ArgumentList @('-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile=NUL','-o','PreferredAuthentications=password','-o','PubkeyAuthentication=no','-o','ExitOnForwardFailure=yes','-N','-L','127.0.0.1:8787:127.0.0.1:8787','-p',"$sshPort","$sshUser@$sshHost")
  for ($i=0; $i -lt 10; $i++) {
    Start-Sleep -Seconds 2
    try { if (Test-NetConnection -ComputerName 127.0.0.1 -Port 8787 -WarningAction SilentlyContinue -InformationLevel Quiet) { $portUp = $true; break } } catch {}
  }
  if (-not $portUp) { Write-Host "SD Hub tunnel did not come up on localhost:8787" -ForegroundColor Red; exit 1 }
  Write-Host "Tunnel up." -ForegroundColor Green
}

Start-Process "http://127.0.0.1:8787/"
Write-Host "Opened SD Hub in browser: http://127.0.0.1:8787/" -ForegroundColor Cyan
