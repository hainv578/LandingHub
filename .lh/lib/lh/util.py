"""Small helpers shared by every module (stdlib only)."""
import hashlib
import json
import os
import re
import secrets
import ssl
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path, PurePosixPath

USER_AGENT = "LandingHub/1.0 (+local tool)"
VN_TZ = timezone(timedelta(hours=7))


def new_id(prefix: str = "", n: int = 6) -> str:
    alphabet = "abcdefghijkmnpqrstuvwxyz23456789"
    return prefix + "".join(secrets.choice(alphabet) for _ in range(n))


def now_iso() -> str:
    return datetime.now(VN_TZ).isoformat(timespec="seconds")


def ts_compact() -> str:
    return datetime.now(VN_TZ).strftime("%Y%m%d-%H%M%S") + "-%03d" % (int(time.time() * 1000) % 1000)


def read_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(path, data) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def slugify(text: str, default: str = "file") -> str:
    text = unicodedata.normalize("NFD", text or "")
    text = text.replace("đ", "d").replace("Đ", "D")
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = re.sub(r"[^A-Za-z0-9._-]+", "-", text).strip("-._").lower()
    return text[:80] or default


def sniff_ext(data: bytes) -> str:
    """Guess a file extension from magic bytes ('' if unknown)."""
    head = data[:64]
    if head.startswith(b"\x89PNG"):
        return ".png"
    if head.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if head.startswith(b"GIF8"):
        return ".gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return ".webp"
    if head[4:8] == b"ftyp":
        return ".avif" if head[8:12] in (b"avif", b"avis") else ".mp4"
    if head.startswith(b"\x1aE\xdf\xa3"):
        return ".webm"
    if head.startswith(b"wOF2"):
        return ".woff2"
    if head.startswith(b"wOFF"):
        return ".woff"
    if head.startswith(b"\x00\x00\x01\x00"):
        return ".ico"
    low = head.lstrip().lower()
    if low.startswith(b"<svg") or (low.startswith(b"<?xml") and b"<svg" in data[:2048].lower()):
        return ".svg"
    return ""


def safe_filename(name: str, data: bytes = None, default: str = "file") -> str:
    """Slugified file name that always keeps (or gains) a sensible extension."""
    name = name or default
    stem, dot, ext = name.rpartition(".")
    if not dot or not re.fullmatch(r"[A-Za-z0-9]{1,5}", ext):
        stem, ext = name, ""
    ext = ext.lower()
    sniffed = sniff_ext(data) if data is not None else ""
    if sniffed and (not ext or ext in ("bin", "php", "aspx", "download")):
        ext = sniffed[1:]
    if not ext:
        ext = "bin"
    return "%s.%s" % (slugify(stem, default)[:60], ext)


def safe_relpath(rel: str) -> str:
    """Normalise a user supplied relative path; raise ValueError on traversal (ZIP Slip)."""
    rel = (rel or "").replace("\\", "/")
    p = PurePosixPath(rel)
    if p.is_absolute() or re.match(r"^[A-Za-z]:", rel):
        raise ValueError("absolute path not allowed: %r" % rel)
    parts = [x for x in p.parts if x not in ("", ".")]
    if any(x == ".." for x in parts):
        raise ValueError("path traversal not allowed: %r" % rel)
    if not parts:
        raise ValueError("empty path")
    return "/".join(parts)


def safe_join(root: Path, rel: str) -> Path:
    rel = safe_relpath(rel)
    root = Path(root).resolve()
    target = (root / rel).resolve()
    if root != target and root not in target.parents:
        raise ValueError("path escapes root: %r" % rel)
    return target


def sha1_bytes(data: bytes) -> str:
    return hashlib.sha1(data).hexdigest()


def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _ssl_context():
    ctx = ssl.create_default_context()
    return ctx


def http_request(url, *, method="GET", data=None, headers=None, timeout=30, json_body=None):
    """Return (status, headers_dict, body_bytes). Never raises for HTTP status codes."""
    hdrs = {"User-Agent": USER_AGENT}
    if headers:
        hdrs.update(headers)
    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except urllib.error.HTTPError as e:
        try:
            body = e.read()
        except Exception:
            body = b""
        return e.code, dict(e.headers.items()) if e.headers else {}, body


def download(url: str, timeout=30, max_bytes=50 * 1024 * 1024):
    """Download a URL; return (bytes, content_type) or raise."""
    if url.startswith("//"):
        url = "https:" + url
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_context()) as resp:
        data = resp.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("file too large")
        return data, resp.headers.get("Content-Type", "")


EXT_BY_CTYPE = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
    "image/svg+xml": ".svg", "image/x-icon": ".ico", "image/vnd.microsoft.icon": ".ico",
    "video/mp4": ".mp4", "video/webm": ".webm", "font/woff2": ".woff2", "font/woff": ".woff",
    "text/css": ".css", "application/javascript": ".js", "text/javascript": ".js",
}

LADI_HOST_RE = re.compile(r"(ladicdn\.com|ladipage\.(com|net|vn|me)|ldpform\.(com|net)|ldpdemo\.com|ldp\.page|ladisales|ladiflow|ladichat|ladi\.(sale|me))", re.I)


def is_ladi_url(url: str) -> bool:
    return bool(LADI_HOST_RE.search(url or ""))


def human_size(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return ("%d %s" % (n, unit)) if unit == "B" else ("%.1f %s" % (n, unit))
        n /= 1024.0
    return str(n)
