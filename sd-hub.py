#!/usr/bin/env python3
"""Daisy SD Hub - simple file browser/download/upload for the SD card.
Binds to localhost by default. Access via SSH tunnel."""
import os, sys, html, urllib.parse, posixpath
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.environ.get('SD_ROOT', '/mnt/sdcard')
BIND = os.environ.get('BIND', '127.0.0.1')
PORT = int(os.environ.get('PORT', '8787'))

def safe_path(url_path):
    path = urllib.parse.urlsplit(url_path).path
    path = urllib.parse.unquote(path)
    parts = [p for p in posixpath.normpath(path).split('/') if p and p not in ('.', '..')]
    full = os.path.join(ROOT, *parts)
    real = os.path.realpath(full)
    root_real = os.path.realpath(ROOT)
    if not (real == root_real or real.startswith(root_real + os.sep)):
        return None
    return full

class Handler(BaseHTTPRequestHandler):
    server_version = 'DaisySDHub/1.0'

    def _send(self, code, body, ctype='text/html; charset=utf-8'):
        b = body if isinstance(body, bytes) else body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(b)

    def do_HEAD(self):
        self.do_GET(head_only=True)

    def do_GET(self, head_only=False):
        full = safe_path(self.path)
        if not full:
            return self._send(403, 'Forbidden')
        if os.path.isdir(full):
            return self.list_dir(full)
        if os.path.isfile(full):
            try:
                size = os.path.getsize(full)
                name = os.path.basename(full)
                self.send_response(200)
                self.send_header('Content-Type', 'application/octet-stream')
                self.send_header('Content-Length', str(size))
                self.send_header('Content-Disposition', f'attachment; filename="{name}"')
                self.end_headers()
                if head_only or self.command == 'HEAD':
                    return
                with open(full, 'rb') as f:
                    while True:
                        chunk = f.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except Exception as e:
                self._send(500, f'Error: {e}')
            return
        self._send(404, 'Not found')

    def do_POST(self):
        # Upload only when ?name= is provided (raw body). Reject other POSTs.
        qs = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        name = (qs.get('name') or [None])[0]
        if not name:
            return self._send(404, 'Not found')
        full = safe_path(self.path)
        if not full:
            return self._send(403, 'Forbidden')
        if not os.path.isdir(full):
            full = os.path.dirname(full)
        name = os.path.basename(name)
        if not name or name in ('.', '..'):
            return self._send(400, 'Bad name')
        length = int(self.headers.get('Content-Length', 0))
        dest = os.path.join(full, name)
        try:
            with open(dest, 'wb') as f:
                remaining = length
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    f.write(chunk)
                    remaining -= len(chunk)
            self._send(200, f'Uploaded {html.escape(name)} ({length} bytes). <a href="{html.escape(urllib.parse.urlsplit(self.path).path)}">Back</a>')
        except Exception as e:
            self._send(500, f'Upload error: {e}')

    def list_dir(self, path):
        try:
            entries = os.listdir(path)
        except OSError as e:
            return self._send(500, str(e))
        entries.sort(key=lambda a: a.lower())
        rel = os.path.relpath(path, ROOT).replace('\\', '/')
        if rel == '.':
            rel = ''
        display = '/' + rel
        rows = []
        if rel:
            parent = '/' + posixpath.dirname(rel)
            rows.append(f'<tr><td><a href="{html.escape(parent)}">.. (up)</a></td><td>-</td><td></td></tr>')
        for name in entries:
            full = os.path.join(path, name)
            isdir = os.path.isdir(full)
            href = '/' + posixpath.join(rel, name)
            if isdir:
                href += '/'
            size = '-' if isdir else str(os.path.getsize(full))
            link = urllib.parse.quote(href, safe='/:@')
            dl = '' if isdir else f'<a href="{html.escape(link)}" download>download</a>'
            rows.append(f'<tr><td><a href="{html.escape(link)}">{html.escape(name + ("/" if isdir else ""))}</a></td><td>{html.escape(size)}</td><td>{dl}</td></tr>')
        page = f'''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Daisy SD Hub - {html.escape(display)}</title>
<style>body{{font-family:system-ui,Segoe UI,Arial;margin:24px;background:#0f141a;color:#e6edf3}}a{{color:#7dcfff}}table{{width:100%;border-collapse:collapse}}td,th{{padding:8px;border-bottom:1px solid #263241;text-align:left}}.card{{background:#151b22;padding:16px;border-radius:10px;margin-bottom:16px}}input,button{{padding:8px;border-radius:6px;border:1px solid #334;color:#e6edf3;background:#1b2430}}code{{background:#1b2430;padding:2px 6px;border-radius:4px}}</style></head>
<body><div class="card"><h2>📁 Daisy SD Hub</h2><p>SD card: <code>{html.escape(display)}</code> (root: <code>{html.escape(ROOT)}</code>)</p>
<p>Upload: <input type="file" id="f"> <button onclick="up()">Upload</button> <span id="s"></span></p>
<script>
async function up(){{ const f=document.getElementById('f').files[0]; if(!f) return; document.getElementById('s').textContent='Uploading...';
 const r=await fetch(location.pathname+'?name='+encodeURIComponent(f.name), {{method:'POST', body:f}});
 document.getElementById('s').textContent= r.ok ? 'Done' : 'Error'; if(r.ok) location.reload(); }}
</script></div>
<div class="card"><table><tr><th>Name</th><th>Size (bytes)</th><th></th></tr>{''.join(rows)}</table></div>
<p style="color:#8b9bb0">Daisy SD Hub • localhost-only • served from phone SD card</p>
</body></html>'''
        self._send(200, page)

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

if __name__ == '__main__':
    os.makedirs(ROOT, exist_ok=True)
    os.chdir(ROOT)
    print(f'Serving {ROOT} on http://{BIND}:{PORT}')
    ThreadingHTTPServer((BIND, PORT), Handler).serve_forever()
