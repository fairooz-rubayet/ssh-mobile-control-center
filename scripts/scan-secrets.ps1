<# 
Simple pre-publish secret scan for SSH Mobile Control Center.
This is a safety aid, not a guarantee.
#>
param(
  [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
)
$ErrorActionPreference = 'Continue'
Write-Host "Scanning: $Root" -ForegroundColor Cyan

$excludeDirs = @('node_modules', '.git', 'dist', 'build', '_publish_prep', 'screenshots', 'google-usb-driver')
$patterns = @(
  'BEGIN OPENSSH PRIVATE KEY',
  'BEGIN RSA PRIVATE KEY',
  'BEGIN PRIVATE KEY',
  'AKIA[0-9A-Z]{16}',
  'ghp_[A-Za-z0-9]{20,}',
  'xox[baprs]-',
  'password\s*[:=]\s*["''][^"'']+["'']',
  'api[_-]?key\s*[:=]\s*["''][^"'']+["'']',
  'token\s*[:=]\s*["''][^"'']+["'']',
  'C:\\Users\\Sam',
  '/mnt/c/Users/Sam'
)

$files = Get-ChildItem -Path $Root -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object {
  $p = $_.FullName
  foreach ($d in $excludeDirs) { if ($p -match "\\$d\\") { return $false } }
  if ($_.Name -eq 'scan-secrets.ps1') { return $false } # self-match avoidance; review this script manually
  return $true
}

$hits = @()
foreach ($f in $files) {
  # skip obvious binaries/images
  if ($f.Extension -match '^\.(png|jpg|jpeg|gif|bmp|ico|exe|dll|img|xz|zip|7z|pdf)$') { continue }
  $text = $null
  try { $text = Get-Content -Raw -LiteralPath $f.FullName -ErrorAction Stop } catch { continue }
  foreach ($pat in $patterns) {
    if ($text -match $pat) {
      $hits += [pscustomobject]@{ File = $f.FullName.Replace($Root + '\\',''); Pattern = $pat }
    }
  }
}

if ($hits.Count -eq 0) {
  Write-Host "No obvious secret/path patterns found." -ForegroundColor Green
  exit 0
}

Write-Host "POTENTIAL HITS (review manually):" -ForegroundColor Yellow
$hits | Sort-Object File,Pattern -Unique | Format-Table -AutoSize
exit 2
