# Publishes the WeatherPK website. The same files go to two Cloudflare accounts:
#
#   mashhood2717    Worker "weatherpk"       weatherpk.com (this account owns the domain)
#   mashhood.droid  Pages project "wapk"     wapk.pages.dev (the Android app loads its map from here)
#
#   .\deploy.ps1 -Preview     test copy at https://test.wapk.pages.dev, the live sites are untouched
#   .\deploy.ps1              both live sites
#
# First time only (other projects on this PC keep their own sign-in):
#   npx wrangler@4 auth create weatherpk        (sign in as mashhood2717)
#   npx wrangler@4 auth create weatherpk-app    (sign in as mashhood.droid)
# Only the files listed here are uploaded. Add new site files to the list.
param([switch]$Preview, [switch]$BuildOnly)

$appAccount = 'e35f62e834050b6f12e9103657ebcb53'
$domainAccount = '6c8e757f437498dc32b4a9d311b92af7'
$files = @(
  'index.html', 'about.html', 'privacy.html', 'terms.html', '404.html',
  'styles.css', 'radar.css', 'pages.css',
  'app.js', 'home.js', 'sky.js', 'terrain.js', 'terrain.json', 'terrain.webp', 'icons.js', 'forecast.js', 'globe.js', 'radar.js', 'views.js', 'weather-logic.js',
  'health.js', 'outlook.js', 'ads.js', 'urdu.js', 'pointforecast.js', 'imdradar.js', 'borders.json',
  'logo.png', 'elevation.bin', 'station-area.json', 'wapk-logo.png', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'og-image.png',
  'site.webmanifest', 'robots.txt', 'ads.txt', 'sitemap.xml', '_headers'
)

$dist = Join-Path $env:TEMP 'weatherpk-dist'
if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory $dist | Out-Null
# Pages still being tried out go only to the test address (-Preview), never to weatherpk.com.
$previewOnly = @('3d.html', 'map3d.js', 'map3d.css')
if ($Preview) { $files += $previewOnly }
foreach ($file in $files) { Copy-Item (Join-Path $PSScriptRoot $file) $dist -ErrorAction Stop }
# City pages (/weather/lahore …), the city list and the full sitemap are written from pipeline/cities.json.
& node (Join-Path $PSScriptRoot 'pipeline\city-pages.mjs') $dist
if ($LASTEXITCODE -ne 0) { throw 'Could not write the city pages.' }
Write-Host "$($files.Count) files ready in $dist"
if ($BuildOnly) { exit 0 }

$env:WRANGLER_HIDE_BANNER = 'true'

function Test-SignIn($SignIn, $Account, $Email) {
  $env:CLOUDFLARE_ACCOUNT_ID = $Account
  & npx --yes wrangler@4 pages project list --profile $SignIn | Out-Null
  if ($LASTEXITCODE -eq 0) { return }
  Write-Host "Not signed in to $Email. Run this, sign in with that Google account, then try again:" -ForegroundColor Yellow
  Write-Host "  npx wrangler@4 auth create $SignIn"
  exit 1
}

# Check every sign-in first, so the two sites are never left on different versions.
Test-SignIn 'weatherpk-app' $appAccount 'mashhood.droid'
if (-not $Preview) { Test-SignIn 'weatherpk' $domainAccount 'mashhood2717' }

# npx re-reads its arguments as text, so pass plain variables to it, never expressions.
$config = Join-Path $PSScriptRoot 'weatherpk.wrangler.jsonc'
$branch = if ($Preview) { 'test' } else { 'main' }
$env:CLOUDFLARE_ACCOUNT_ID = $appAccount
& npx --yes wrangler@4 pages deploy $dist --project-name wapk --branch $branch --commit-dirty=true --profile weatherpk-app
if ($LASTEXITCODE -ne 0) { exit 1 }

if (-not $Preview) {
  $env:CLOUDFLARE_ACCOUNT_ID = $domainAccount
  & npx --yes wrangler@4 deploy -c $config --assets $dist --profile weatherpk
  if ($LASTEXITCODE -ne 0) { exit 1 }
}
