"""Read the public shop data from Supabase (PostgREST + Storage) with the anon key — stdlib only."""
import json
from pathlib import Path
from urllib.parse import quote

from .. import util

PAGE = 1000          # PostgREST default max rows per request
TABLES = {
    "settings": "key", "brands": "id", "categories": "id", "products": "id",
    "product_categories": "product_id,category_id", "variants": "id", "menus": "id", "banners": "id",
}
BUCKET = "shop"


class SupabaseError(RuntimeError):
    pass


def _headers(key: str) -> dict:
    h = {"apikey": key, "Accept": "application/json"}
    if key.startswith("eyJ"):       # legacy anon JWT; new "sb_publishable_…" keys go in apikey only
        h["Authorization"] = "Bearer " + key
    return h


def fetch_table(url: str, key: str, table: str, order: str, timeout=30) -> list:
    rows, offset = [], 0
    while True:
        q = "%s/rest/v1/%s?select=*&order=%s&limit=%d&offset=%d" % (url, table, quote(order, safe=",."), PAGE, offset)
        status, _h, body = util.http_request(q, headers=_headers(key), timeout=timeout)
        if status == 401:
            raise SupabaseError("Supabase từ chối anon key (401). Kiểm tra lại key trong Project Settings → API.")
        if status == 404 or (status >= 400 and b"PGRST205" in body):
            raise SupabaseError("Không thấy bảng '%s' trên Supabase — đã chạy templates/shop/schema.sql chưa?" % table)
        if status != 200:
            raise SupabaseError("Supabase lỗi %s khi đọc '%s': %s" % (status, table, body[:300].decode("utf-8", "replace")))
        try:
            page = json.loads(body.decode("utf-8"))
        except ValueError:
            raise SupabaseError("Supabase trả dữ liệu không phải JSON khi đọc '%s'" % table)
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        offset += PAGE


def fetch_tables(url: str, key: str, log=None) -> dict:
    out = {}
    for table, order in TABLES.items():
        out[table] = fetch_table(url, key, table, order)
        if log:
            log("Đã đọc %s: %d dòng" % (table, len(out[table])))
    return out


def test_connection(url: str, key: str) -> dict:
    """Small read used by the 'Kiểm tra kết nối' button."""
    counts = {}
    for table in ("settings", "products", "variants"):
        counts[table] = len(fetch_table(url, key, table, TABLES[table], timeout=15))
    return counts


def public_url(url: str, path: str) -> str:
    return "%s/storage/v1/object/public/%s/%s" % (url, BUCKET, quote(path))


class ImageCache:
    """Downloads Storage objects once into cache_dir (keyed by path); later builds reuse the file."""

    def __init__(self, url: str, cache_dir: Path, log=None):
        self.url = url
        self.dir = Path(cache_dir)
        self.log = log
        self.failed = []

    def get(self, path: str):
        try:
            f = util.safe_join(self.dir, path)
        except ValueError:
            return None
        if f.is_file():
            return f.read_bytes()
        try:
            data, _ctype = util.download(public_url(self.url, path), timeout=30, max_bytes=15 * 1024 * 1024)
        except Exception as e:
            self.failed.append(path)
            if self.log:
                self.log("Không tải được ảnh %s: %s" % (path, e))
            return None
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
        return data
