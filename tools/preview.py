"""Serve the static build with explicit local cache headers."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

root = Path(__file__).resolve().parent.parent

class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if urlsplit(path).path == '/oven-preview.html':
            return str(root / '.preview/oven.html')
        return super().translate_path(path)

    def end_headers(self):
        path = urlsplit(self.path).path
        cache = 'public, max-age=31536000, immutable' if path.startswith('/assets/') else 'no-cache'
        self.send_header('Cache-Control', cache)
        super().end_headers()

parser = argparse.ArgumentParser()
parser.add_argument('--port', type=int, default=8765)
arguments = parser.parse_args()
directory = root / 'dist'
with ThreadingHTTPServer(('127.0.0.1', arguments.port), partial(Handler, directory=str(directory))) as server:
    print(f'http://127.0.0.1:{arguments.port}/', flush=True)
    server.serve_forever()
