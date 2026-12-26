# Lock shared by every Chrome profile on this PC, so they don't alert or buy the same lead twice.
# Chrome starts one copy per profile (native messaging) and keeps it running; all copies share one folder.
# claim: creates the file <key>; Windows lets exactly one process create it, so exactly one profile gets ok=true.
# count: how many files start with <key> (e.g. today's purchases from all profiles).
# name: this computer's name, for the log sheet (Chrome doesn't tell extensions).
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'BuyLeadWatcher-lock\claims'
[void][IO.Directory]::CreateDirectory($dir)
$old = (Get-Date).AddDays(-3)
Get-ChildItem $dir -File | Where-Object { $_.LastWriteTime -lt $old } | Remove-Item -ErrorAction SilentlyContinue

$in = [Console]::OpenStandardInput()
$out = [Console]::OpenStandardOutput()
function Read-Bytes([int]$n) {
  $buf = New-Object byte[] $n
  $got = 0
  while ($got -lt $n) {
    $r = $in.Read($buf, $got, $n - $got)
    if ($r -le 0) { exit 0 } # Chrome closed the connection
    $got += $r
  }
  , $buf
}

while ($true) {
  $len = [BitConverter]::ToInt32((Read-Bytes 4), 0)
  $m = [Text.Encoding]::UTF8.GetString((Read-Bytes $len)) | ConvertFrom-Json
  $r = @{ id = $m.id; ok = $false; n = 0 }
  if ($m.key -notmatch '^[A-Za-z0-9_.-]{1,120}$') { $r.err = 'bad key' }
  else {
    $path = Join-Path $dir $m.key
    try {
      if ($m.op -eq 'claim') { [IO.File]::Open($path, 'CreateNew').Dispose(); $r.ok = $true }
      elseif ($m.op -eq 'name') { $r.ok = $true; $r.name = $env:COMPUTERNAME }
      elseif ($m.op -eq 'count') { $r.ok = $true; $r.n = @(Get-ChildItem $dir -Filter "$($m.key)*" -File).Count }
      else { $r.err = 'bad op' }
    } catch {
      if (-not ($m.op -eq 'claim' -and (Test-Path $path))) { $r.err = "$_" } # file exists = taken, not an error
    }
  }
  $bytes = [Text.Encoding]::UTF8.GetBytes(($r | ConvertTo-Json -Compress))
  $out.Write([BitConverter]::GetBytes($bytes.Length), 0, 4)
  $out.Write($bytes, 0, $bytes.Length)
  $out.Flush()
}
