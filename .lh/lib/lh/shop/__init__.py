"""Shop: static perfume store built from Supabase (or sample) data — docs/SHOP_DESIGN.md."""
import base64
import json
import re

DEFAULT_CONFIG = {
    "source": "sample",        # sample | supabase
    "supabaseUrl": "",
    "anonKey": "",
    "sampleCount": 0,          # 0 = bộ mẫu gốc; > 0 = nhân bản thêm cho đủ số sản phẩm (thử tải)
    "autoUpdate": False,       # S6: GitHub Actions tự build lại khi dữ liệu Supabase đổi (chỉ khi xuất bản lên GitHub Pages)
    "updateEvery": 30,         # phút: 15 / 30 / 60 / 180
}


def shop_config(meta: dict) -> dict:
    cfg = dict(DEFAULT_CONFIG)
    cfg.update({k: v for k, v in (meta.get("shop") or {}).items() if k in DEFAULT_CONFIG})
    return cfg


def clean_config(body: dict) -> dict:
    cfg = dict(DEFAULT_CONFIG)
    src = (body.get("source") or "sample").strip()
    if src not in ("sample", "supabase"):
        raise ValueError("Nguồn dữ liệu không hợp lệ")
    cfg["source"] = src
    url = (body.get("supabaseUrl") or "").strip().rstrip("/")
    # http only for a local Supabase (supabase start → http://127.0.0.1:54321)
    if url and not re.match(r"^(https://[^/\s]+|http://(127\.0\.0\.1|localhost)(:\d+)?)$", url):
        raise ValueError("Supabase URL phải dạng https://xxxx.supabase.co")
    cfg["supabaseUrl"] = url
    cfg["anonKey"] = (body.get("anonKey") or "").strip()
    if cfg["anonKey"] and is_secret_key(cfg["anonKey"]):
        raise ValueError("Đây là service_role / secret key — key này có toàn quyền database, tuyệt đối không dùng "
                         "(nó sẽ bị nhúng vào web công khai). Hãy dùng anon public key (hoặc publishable key).")
    if src == "supabase" and not (url and cfg["anonKey"]):
        raise ValueError("Cần nhập Supabase URL và anon key")
    try:
        cfg["sampleCount"] = max(0, min(1000, int(body.get("sampleCount") or 0)))
    except (TypeError, ValueError):
        raise ValueError("Số sản phẩm mẫu phải là số")
    cfg["autoUpdate"] = bool(body.get("autoUpdate"))
    try:
        every = int(body.get("updateEvery") or 30)
    except (TypeError, ValueError):
        every = 30
    cfg["updateEvery"] = every if every in (15, 30, 60, 180) else 30
    return cfg


def is_secret_key(key: str) -> bool:
    """service_role JWT or new-style sb_secret_ key: must never be embedded into the public site."""
    if key.startswith("sb_secret_"):
        return True
    parts = key.split(".")
    if len(parts) == 3 and key.startswith("eyJ"):
        try:
            payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return False
        return payload.get("role") == "service_role"
    return False


def client_config(meta: dict) -> dict:
    """What the browser scripts get in window.SHOP: Supabase URL + anon key, or demo mode for sample data."""
    cfg = shop_config(meta)
    if cfg["source"] == "supabase" and cfg["supabaseUrl"] and cfg["anonKey"]:
        return {"sb": {"url": cfg["supabaseUrl"], "key": cfg["anonKey"]}}
    return {"demo": True}
