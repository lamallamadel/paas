#!/usr/bin/env python3
"""Object storage for tests, with the rights of the cluster's key: it accepts new files, and nothing else."""
import hashlib
import base64
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(sys.argv[1]).resolve()


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, headers=()):
        self.send_response(code)
        for key, value in headers:
            self.send_header(key, value)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_PUT(self):
        url = urlsplit(self.path)
        target = (ROOT / unquote(url.path).lstrip("/")).resolve()
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        # A locked bucket requires this checksum, and creating a bucket has no file name.
        sent = self.headers.get("Content-MD5")
        if url.path.strip("/").count("/") < 1 or not target.is_relative_to(ROOT) or target.exists() or not sent:
            return self.reply(403)
        digest = hashlib.md5(body)
        if base64.b64encode(digest.digest()).decode() != sent:
            return self.reply(400)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
        self.reply(200, [("ETag", f'"{digest.hexdigest()}"')])

    def refuse(self):
        self.reply(403)

    do_GET = do_HEAD = do_POST = do_DELETE = refuse


ThreadingHTTPServer(("0.0.0.0", int(sys.argv[2])), Handler).serve_forever()
