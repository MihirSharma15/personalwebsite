"""Exercise the real connector offline. Never contact the remote catalog."""
from email.message import Message
from pathlib import Path
import base64
import io
import json
import runpy
import sys
import urllib.error
import urllib.request as web


class Response(io.BytesIO):
    status = code = 200
    msg = "OK"

    def info(self):
        return self.headers

    def __init__(self, body, content_type):
        super().__init__(body)
        self.headers = Message()
        self.headers["Content-Type"] = content_type
        self.headers["Content-Length"] = str(len(body))


class Offline(web.HTTPSHandler):
    def https_open(self, req):
        assert req.host == "z-lib.sk"
        assert not req.has_header("Cookie") and not req.has_header("Authorization")
        path = req.selector
        calls.append(path)
        if path.startswith("/s/"):
            assert path == "/s/Atomic%20Habits%20James%20Clear?page=1"
            if fixture["mode"] == "wall":
                raise urllib.error.HTTPError(req.full_url, 307, "", {"Location": req.full_url}, io.BytesIO(b"DiamWall"))
            if fixture["mode"] == "verify":
                raise urllib.error.HTTPError(req.full_url, 503, "", {}, io.BytesIO(b"Checking your browser"))
            if fixture["mode"] == "search-quota":
                raise urllib.error.HTTPError(req.full_url, 429, "", {}, io.BytesIO())
            if fixture["mode"] == "denied":
                raise urllib.error.HTTPError(req.full_url, 403, "", {}, io.BytesIO(b"Forbidden"))
            if fixture["mode"] == "challenge":
                if len(calls) == 1:
                    raise urllib.error.HTTPError(req.full_url, 307, "", {"Location": req.full_url}, io.BytesIO())
                raise urllib.error.HTTPError(req.full_url, 503, "", {}, io.BytesIO(b"Checking your browser"))
            return Response(fixture["page"].encode(), "text/html")
        assert request.get("listing") is not True, "Metadata lookup attempted a file request"
        assert path == "/dl/42"
        if fixture["mode"] == "quota":
            raise urllib.error.HTTPError(req.full_url, 429, "", {}, io.BytesIO())
        if fixture["mode"] == "redirect":
            raise urllib.error.HTTPError(req.full_url, 307, "", {"Location": req.full_url}, io.BytesIO())
        return Response(base64.b64decode(fixture["book"]), "application/epub+zip")


fixture = json.loads(sys.stdin.buffer.readline())
request = json.load(sys.stdin.buffer)
calls = []
build = web.build_opener
web.build_opener = lambda *handlers: build(web.ProxyHandler({}), Offline(), *handlers)
helper = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts" / "localshelf.py"))
status = helper["main"](request, sys.stdout.buffer)
if fixture.get("listing"):
    assert request.get("listing") is True
    assert calls == ["/s/Atomic%20Habits%20James%20Clear?page=1"], calls
else:
    assert len(calls) == (1 if fixture["mode"] == "missing" else 2), calls
sys.exit(status)
