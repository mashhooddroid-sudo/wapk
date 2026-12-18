# Shows the site on this computer only, at http://localhost:8321. Nothing is uploaded.
#   .\serve.ps1        start (keep the window open; Ctrl+C stops it)
# /about and the other pages work without .html, as they do on the live site.
$server = @'
import http.server, os
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.webp': 'image/webp', '.svg': 'image/svg+xml'}
    def translate_path(self, path):
        found = super().translate_path(path)
        return found if os.path.exists(found) or not os.path.exists(found + '.html') else found + '.html'
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *args): pass
print('WeatherPK is running at http://localhost:8321  (Ctrl+C to stop)', flush=True)
http.server.ThreadingHTTPServer(('127.0.0.1', 8321), Handler).serve_forever()
'@
Set-Location $PSScriptRoot
$script = Join-Path $env:TEMP 'weatherpk-serve.py'
Set-Content $script $server -Encoding ascii
python $script
