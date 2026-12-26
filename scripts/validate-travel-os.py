#!/usr/bin/env python3
"""Validate release assets without accessing Supabase or private trip data."""
import hashlib
import pathlib
import subprocess
import sys
import time
import urllib.request
from html.parser import HTMLParser
from urllib.parse import urljoin

root = pathlib.Path(sys.argv[1])
required = {"404.html","app.css","app.js","apple-touch-icon.png","auth.js","config.js","data.js","favicon-32.png","favicon.ico","icon-192.png","icon-512.png","icon.svg","index.html","local-db.js","manifest.json","public.css","public.html","public.js","readiness.js","service-worker.js","share.html","sync-engine.js"}
found = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}
assert found == required, f"Asset list mismatch: missing={required-found}, extra={found-required}"
for f in root.glob("*.js"):
    subprocess.run(["node","--check",str(f)],check=True)
class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside=False
        self.parts=[]
    def handle_starttag(self, tag, attrs):
        if tag=="script" and not dict(attrs).get("src") and dict(attrs).get("type","text/javascript") in ("text/javascript","module","application/javascript"):
            self.inside=True
    def handle_endtag(self, tag):
        if tag=="script":
            self.inside=False
    def handle_data(self, data):
        if self.inside:self.parts.append(data)
for f in root.glob("*.html"):
    parser=InlineScripts()
    parser.feed(f.read_text())
    for part in parser.parts:
        subprocess.run(["node","--check"],input=part,text=True,check=True)
app=(root/"app.js").read_text()
html=(root/"index.html").read_text()
if "APP_VERSION='1.6.26'" in app or "APP_VERSION='1.6.27'" in app or "APP_VERSION='1.6.28'" in app:
    assert 'data-expense-tab="pending"' in html
    assert 'id="expensePendingPanel"' in html
    assert "'needs_review':'confirmed'" in app
    assert "請先確認已付款" in app
subprocess.run(["node", str(pathlib.Path(__file__).with_name("test-readiness.cjs")), str(root)], check=True)
subprocess.run(["node", str(pathlib.Path(__file__).with_name("test-sms.cjs")), str(root)], check=True)
subprocess.run(["node", str(pathlib.Path(__file__).with_name("test-tickets.cjs")), str(root)], check=True)
assert "prepSmsOpen()" in html and "mailSmsImportBtn" in app
if len(sys.argv)>2:
    base=sys.argv[2]
    for rel in sorted(required):
        local=(root/rel).read_bytes()
        for attempt in range(5):
            try:
                req=urllib.request.Request(urljoin(base,rel)+"?release-check="+hashlib.sha256(local).hexdigest()[:16],headers={"Cache-Control":"no-cache","User-Agent":"TravelOS-release-verify"})
                with urllib.request.urlopen(req,timeout=30) as response:
                    remote=response.read()
                if remote!=local:raise ValueError(f"Asset hash mismatch {rel}")
                break
            except Exception:
                if attempt==4:raise
                time.sleep(4)
        print(f"Verified {rel}")
print(f"Validated {len(required)} website assets")

