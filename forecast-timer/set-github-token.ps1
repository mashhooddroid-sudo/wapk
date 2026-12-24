# Stores the forecast timer's GitHub token as a secret on the Cloudflare Worker, without showing it anywhere.
# Run: powershell -ExecutionPolicy Bypass -File forecast-timer\set-github-token.ps1
Add-Type -AssemblyName Microsoft.VisualBasic
$token = [Microsoft.VisualBasic.Interaction]::InputBox('Paste the GitHub token you just created (it starts with github_pat_), then press OK.', 'WeatherPK forecast timer', '')
$token = $token.Trim()
if (-not $token.StartsWith('github_pat_')) {
  [Microsoft.VisualBasic.Interaction]::MsgBox('That does not look like a GitHub token (it should start with github_pat_). Nothing was saved.', 'OKOnly,Exclamation', 'WeatherPK forecast timer') | Out-Null
  exit 1
}
# A quick check that the token can see the build before saving it.
$check = try { Invoke-RestMethod -Uri 'https://api.github.com/repos/mashhooddroid-sudo/wapk/actions/workflows/forecast-data.yml' -Headers @{ Authorization = "Bearer $token"; 'User-Agent' = 'wapk-forecast-timer' } } catch { $null }
if (-not $check) {
  [Microsoft.VisualBasic.Interaction]::MsgBox('GitHub did not accept this token for the wapk repository. Check that you picked the wapk repository and gave Actions "Read and write". Nothing was saved.', 'OKOnly,Exclamation', 'WeatherPK forecast timer') | Out-Null
  exit 1
}
$config = Join-Path $PSScriptRoot 'wrangler.jsonc'
# Plain UTF-8 without a byte-order mark: Windows PowerShell otherwise puts an invisible character in front of the token.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
$token | npx --yes wrangler@4 secret put GITHUB_TOKEN -c $config --profile weatherpk-app
$saved = $LASTEXITCODE -eq 0
Remove-Variable token
[Microsoft.VisualBasic.Interaction]::MsgBox($(if ($saved) { 'Saved. The forecast timer is ready.' } else { 'Saving failed. Tell Claude.' }), 'OKOnly', 'WeatherPK forecast timer') | Out-Null
if (-not $saved) { exit 1 }
