<#
  Screenshot built pages through a local server that mirrors GitHub Pages (/NDA/ base).

  Usage:
    powershell -File scripts/screenshot.ps1 [-Page index.html] [-Out <folder>] [-Full]
  -Full  renders the whole page in "shot mode" (?shot=1): animations off, full-screen
         sections capped to 900px, in a 1366x<Height> window (default 7000), then splits it into parts.
  Run `npm run build` first. Phone width is rendered inside a 390px iframe because
  headless Edge will not shrink its window below ~500px. WebGL uses SwiftShader.
#>
param(
  [string]$Page = 'index.html',
  [string]$Out = (Join-Path $env:TEMP 'nda-shots'),
  [switch]$Full,
  [int]$Height = 7000,
  [int]$Port = 4599
)

$dist = (Resolve-Path (Join-Path $PSScriptRoot '..\dist')).Path
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
        Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found' }
New-Item -ItemType Directory -Force $Out | Out-Null

# Serve <tmp>/nda-serve/NDA -> dist
$root = Join-Path $env:TEMP "nda-serve-$Port"
New-Item -ItemType Directory -Force $root | Out-Null
$link = Join-Path $root 'NDA'
if (Test-Path $link) { (Get-Item $link).Delete() }
New-Item -ItemType Junction -Path $link -Target $dist | Out-Null
$server = Start-Process -PassThru -WindowStyle Hidden -FilePath python -ArgumentList '-m', 'http.server', $Port, '--bind', '127.0.0.1', '--directory', $root
Start-Sleep -Milliseconds 900

try {
  $name = [IO.Path]::GetFileNameWithoutExtension($Page)
  $url = "http://127.0.0.1:$Port/NDA/$Page"
  $common = '--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
            '--hide-scrollbars', '--virtual-time-budget=7000'

  if ($Full) {
    $sep = if ($url.Contains('?')) { '&' } else { '?' }
    $png = "$Out\$name-full.png"
    # No SwiftShader here: very tall windows render blank with it. WebGL is checked in the normal mode.
    Start-Process -Wait -FilePath $edge -ArgumentList ('--headless=new', '--disable-gpu', '--hide-scrollbars', '--virtual-time-budget=7000', "--window-size=1366,$Height", "--screenshot=$png", "$url${sep}shot=1")
    python -c "
from PIL import Image
im=Image.open(r'$png'); w,h=im.size
g=im.convert('L').resize((40,h))
end=max([y for y in range(h) if max(g.getpixel((x,y)) for x in range(40))>30] or [h])
n=max(1,-(-end//2200))
for i in range(n):
    part=im.crop((0,i*2200,w,min(end,(i+1)*2200)))
    part.resize((900,int(part.size[1]*900/w))).save(r'$Out\$name-full-%d.png'%i)
    print(r'$Out\$name-full-%d.png'%i)
"
  } else {
    Start-Process -Wait -FilePath $edge -ArgumentList ($common + '--window-size=1366,800', "--screenshot=$Out\$name-desktop.png", $url)
    $wrap = Join-Path $root "phone-$name.html"
    "<!doctype html><body style='margin:0;background:#333'><iframe src='$url' style='width:390px;height:844px;border:0;display:block'></iframe>" |
      Out-File -Encoding utf8 $wrap
    Start-Process -Wait -FilePath $edge -ArgumentList ($common + '--window-size=800,860', "--screenshot=$Out\$name-phone.png", "http://127.0.0.1:$Port/phone-$name.html")
    Write-Output "$Out\$name-desktop.png"
    Write-Output "$Out\$name-phone.png"
  }
}
finally {
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}
