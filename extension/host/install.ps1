# Registers the profile lock helper (blw-lock.ps1) with Chrome for this Windows user. No admin needed.
# Run by BuyLeadWatcher-Setup.bat; by hand: powershell -ExecutionPolicy Bypass -File install.ps1 "<extension folder>"
param([Parameter(Mandatory = $true)][string]$ExtDir)
$ErrorActionPreference = 'Stop'
$home_ = Join-Path $env:LOCALAPPDATA 'BuyLeadWatcher-lock'
[void][IO.Directory]::CreateDirectory($home_)
# Kept outside the extension folder, so updating the extension never touches a running helper.
Copy-Item (Join-Path $PSScriptRoot 'blw-lock.ps1') $home_ -Force -ErrorAction SilentlyContinue
$bat = Join-Path $home_ 'blw-lock.bat'
[IO.File]::WriteAllText($bat, "@powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"%~dp0blw-lock.ps1`"`r`n")

# Chrome's ID for an unpacked extension: SHA-256 of the folder path (UTF-16, drive letter upper-case), hex 0-f written as a-p.
function IdFor([string]$p) {
  $p = (Resolve-Path $p).ProviderPath.TrimEnd('\')
  $p = $p.Substring(0, 1).ToUpper() + $p.Substring(1)
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::Unicode.GetBytes($p))
  -join ($h[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}
$ids = @(IdFor $ExtDir)
# Plus the IDs Chrome actually gave BuyLead Watcher in each profile, wherever it was loaded from.
Get-ChildItem "$env:LOCALAPPDATA\Google\Chrome\User Data\*\*Preferences" -File -ErrorAction SilentlyContinue | ForEach-Object {
  try { $s = (Get-Content $_.FullName -Raw | ConvertFrom-Json).extensions.settings } catch { return }
  if (-not $s) { return }
  foreach ($e in $s.PSObject.Properties) {
    $mf = if ($e.Value.path) { Join-Path $e.Value.path 'manifest.json' }
    if ($mf -and (Test-Path $mf) -and (Get-Content $mf -Raw) -match '"name":\s*"BuyLead Watcher"') { $ids += $e.Name }
  }
}
$ids = @($ids | Sort-Object -Unique)

$manifest = Join-Path $home_ 'com.blw.lock.json'
$json = @{
  name = 'com.blw.lock'
  description = 'BuyLead Watcher lock shared by Chrome profiles'
  path = $bat
  type = 'stdio'
  allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
} | ConvertTo-Json
[IO.File]::WriteAllText($manifest, $json)
& reg.exe add 'HKCU\Software\Google\Chrome\NativeMessagingHosts\com.blw.lock' /ve /t REG_SZ /d $manifest /f | Out-Null
if ($LASTEXITCODE) { throw 'could not register the helper with Chrome' }
"Profile lock helper installed for extension ID(s): $($ids -join ', ')"
