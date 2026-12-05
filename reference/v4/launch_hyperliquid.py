"""Local-only public market data bridge. Python 3, standard library only."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
import json, webbrowser

HTML = Path(__file__).with_name('hyperliquid_roi_v4.html')
API = 'https://api.hyperliquid.xyz/info'

class Handler(BaseHTTPRequestHandler):
    def send_bytes(self, status, data, content_type):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.path.split('?')[0] != '/':
            return self.send_error(404)
        self.send_bytes(200, HTML.read_bytes(), 'text/html; charset=utf-8')
    def do_POST(self):
        if self.path != '/api/market':
            return self.send_error(404)
        if self.headers.get('Origin') != f'http://127.0.0.1:{self.server.server_port}':
            return self.send_error(403)
        # No client-supplied API requests or personal information forwarded.
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 256 or json.loads(self.rfile.read(size)) != {'type':'metaAndAssetCtxs'}:
                return self.send_error(400)
            req = Request(API, data=b'{"type":"metaAndAssetCtxs"}', headers={'Content-Type':'application/json','User-Agent':'Hyperliquid-public-roi/4'}, method='POST')
            with urlopen(req, timeout=7) as r:
                data = r.read(8_000_001)
                if len(data)>8_000_000: raise ValueError('response too large')
                self.send_bytes(200, data, 'application/json')
        except (ValueError, HTTPError, URLError, TimeoutError, OSError) as e:
            self.send_bytes(502, str(e).encode('utf-8'), 'text/plain; charset=utf-8')

if __name__ == '__main__':
    if not HTML.is_file(): raise SystemExit('Keep hyperliquid_roi_v4.html in the same folder.')
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        url = f'http://127.0.0.1:{server.server_port}/?local=1'
        print('Open:', url, '\nStop: Ctrl+C', flush=True)
        webbrowser.open(url)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
