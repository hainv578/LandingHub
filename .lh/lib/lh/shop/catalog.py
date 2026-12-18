"""Normalise raw shop tables (Supabase rows or sample) into the structure the views render."""
import re
import unicodedata

GENDERS = {"nam": "Nam", "nu": "Nữ", "unisex": "Unisex"}
SLUG_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


def fold(text: str) -> str:
    """Lower-case, no Vietnamese accents — used for search on the page."""
    t = unicodedata.normalize("NFD", (text or "").replace("đ", "d").replace("Đ", "D"))
    return re.sub(r"\s+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn")).lower().strip()


def _sorted(rows):
    return sorted(rows, key=lambda r: (r.get("sort") or 0, r.get("id") or 0))


class Catalog:
    def __init__(self, tables: dict):
        self.warnings = []
        self.settings = {r["key"]: r.get("value") for r in tables.get("settings") or []}
        self.brands = [b for b in _sorted(tables.get("brands") or []) if b.get("is_active", True) and self._slug_ok(b, "Thương hiệu")]
        self.brand_by_id = {b["id"]: b for b in self.brands}
        self.categories = [c for c in _sorted(tables.get("categories") or []) if c.get("is_active", True) and self._slug_ok(c, "Danh mục")]
        cat_by_id = {c["id"]: c for c in self.categories}
        for c in self.categories:
            c["children"] = [x for x in self.categories if x.get("parent_id") == c["id"]]

        variants = {}
        for v in _sorted(tables.get("variants") or []):
            if v.get("is_active", True):
                variants.setdefault(v["product_id"], []).append(v)
        pc = {}
        for r in tables.get("product_categories") or []:
            if r["category_id"] in cat_by_id:
                pc.setdefault(r["product_id"], []).append(cat_by_id[r["category_id"]])

        self.products = []
        for p in _sorted(tables.get("products") or []):
            if p.get("status", "active") != "active" or not self._slug_ok(p, "Sản phẩm"):
                continue
            p = dict(p)
            p["brand"] = self.brand_by_id.get(p.get("brand_id"))
            p["categories"] = pc.get(p["id"], [])
            vs = variants.get(p["id"], [])
            for v in vs:
                v["in_stock"] = v.get("stock") is None or v["stock"] > 0
            p["variants"] = vs
            p["images"] = [i for i in (p.get("images") or []) if isinstance(i, dict) and i.get("path")]
            p["notes"] = p.get("notes") or {}
            prices = [v["price"] for v in vs]
            p["price_min"] = min(prices) if prices else None
            p["price_max"] = max(prices) if prices else None
            p["in_stock"] = any(v["in_stock"] for v in vs)
            disc = [round((v["compare_price"] - v["price"]) * 100.0 / v["compare_price"])
                    for v in vs if v.get("compare_price") and v["compare_price"] > v["price"]]
            p["discount"] = max(disc) if disc else 0
            p["search"] = fold(" ".join(x for x in (p["name"], (p["brand"] or {}).get("name"), p.get("scent_family")) if x))
            self.products.append(p)
        self.product_by_slug = {p["slug"]: p for p in self.products}

        self.menus = {}
        menu_rows = [m for m in _sorted(tables.get("menus") or []) if m.get("is_active", True)]
        for m in menu_rows:
            m["children"] = [x for x in menu_rows if x.get("parent_id") == m["id"]]
        for m in menu_rows:
            if not m.get("parent_id"):
                self.menus.setdefault(m.get("menu") or "main", []).append(m)
        self.banners = {}
        for b in _sorted(tables.get("banners") or []):
            if b.get("is_active", True) and b.get("image"):
                self.banners.setdefault(b.get("position") or "home_hero", []).append(b)

    def _slug_ok(self, row, kind) -> bool:
        if SLUG_RE.match(row.get("slug") or ""):
            return True
        self.warnings.append("%s '%s' có slug không hợp lệ (%r) — bỏ qua" % (kind, row.get("name"), row.get("slug")))
        return False

    def setting(self, key, default=""):
        v = self.settings.get(key)
        return default if v in (None, "") else v

    @property
    def shop_name(self) -> str:
        return str(self.setting("shop_name", "N.H Perfume"))

    def in_category(self, cat) -> list:
        ids = {cat["id"]} | {c["id"] for c in cat.get("children") or []}
        return [p for p in self.products if any(c["id"] in ids for c in p["categories"])]

    def of_brand(self, brand) -> list:
        return [p for p in self.products if (p["brand"] or {}).get("id") == brand["id"]]

    def related(self, p, n=8) -> list:
        cats = {c["id"] for c in p["categories"]}
        same_brand = [x for x in self.products if x is not p and x["brand"] is p["brand"] and p["brand"]]
        same_cat = [x for x in self.products if x is not p and x not in same_brand and cats & {c["id"] for c in x["categories"]}]
        return (same_brand + same_cat)[:n]

    def image_paths(self) -> set:
        """Every Storage path the site references (absolute http(s) URLs are left alone)."""
        out = set()
        for p in self.products:
            for i in p["images"]:
                out.update(x for x in (i.get("path"), i.get("thumb")) if x)
        out.update(b["logo"] for b in self.brands if b.get("logo"))
        out.update(c["image"] for c in self.categories if c.get("image"))
        for bs in self.banners.values():
            for b in bs:
                out.update(x for x in (b.get("image"), b.get("image_mobile")) if x)
        return {x for x in out if not re.match(r"^(https?:)?//", x)}
