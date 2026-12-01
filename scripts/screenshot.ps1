<#
  Screenshot a built page with headless Microsoft Edge, on desktop and phone widths.

  Usage:  powershell -File scripts/screenshot.ps1 [-Page index.html] [-Out <folder>]
  Run `npm run build` first. Phone width is rendered inside a 390px iframe,
  because headless Edge will not shrink its window below ~500px.
  Note: the home hero is 100vh tall and sections fade in on scroll, so
  below-the-fold content will not appear in a plain screenshot.
#>
param(
  [string]$Page = 'index.html',
  [string]$Out = (Join-Path $env:TEMP 'nda-shots')
)

$dist = (Resolve-Path (Join-Path $PSScriptRoot '..\dist')).Path.Replace('\', '/')
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
        Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found' }
New-Item -ItemType Directory -Force $Out | Out-Null

$name = [IO.Path]::GetFileNameWithoutExtension($Page)
$url = "file:///$dist/$Page"
$common = '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=5000'

Start-Process -Wait -FilePath $edge -ArgumentList ($common + '--window-size=1366,800', "--screenshot=$Out\$name-desktop.png", $url)

$wrap = Join-Path $Out "$name-phone.html"
"<!doctype html><body style='margin:0;background:#333'><iframe src='$url' style='width:390px;height:844px;border:0;display:block'></iframe>" |
  Out-File -Encoding utf8 $wrap
Start-Process -Wait -FilePath $edge -ArgumentList ($common + '--window-size=800,860', "--screenshot=$Out\$name-phone.png", "file:///$($wrap.Replace('\','/'))")

Write-Output "$Out\$name-desktop.png"
Write-Output "$Out\$name-phone.png"
