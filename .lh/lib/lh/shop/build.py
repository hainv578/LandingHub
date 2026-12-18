"""Load shop data (sample or Supabase) and turn it into static files (docs/SHOP_DESIGN.md §4, §6)."""
import hashlib
import json
import shutil
from pathlib import Path

from .. import util
from . import catalog, client_config, sample, shop_config, supa, views

STATIC_SHOP = Path(__file__).resolve().parent.parent.parent / "static" / "shop"
ASSETS = ("shop.css", "shop.js", "sb.js", "admin.css", "admin.js", "favicon.svg")


def _noop(_msg):
    pass


def content_hash(tables: dict) -> str:
    """Fingerprint of what the static pages show: unchanged → no rebuild needed (S6).
    Stock only counts as in / out of stock, so orders alone do not trigger rebuilds (prices / stock are live anyway)."""
    norm = {}
    for name in sorted(tables):
        rows = []
        for r in tables[name]:
            r = {k: v for k, v in r.items() if k != "updated_at"}
            if name == "variants" and r.get("stock") is not None:
                r["stock"] = r["stock"] > 0
            rows.append(r)
        norm[name] = rows
    return hashlib.sha256(json.dumps(norm, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")).hexdigest()


def load(store, pid: str, meta: dict, log=None):
    """Return (Catalog, image_source(path) -> bytes | None); Catalog.digest = content_hash of the raw tables."""
    log = log or _noop
    cfg = shop_config(meta)
    if cfg["source"] == "supabase":
        if not (cfg["supabaseUrl"] and cfg["anonKey"]):
            raise ValueError("Chưa nhập Supabase URL / anon key (Cài đặt shop)")
        tables = supa.fetch_tables(cfg["supabaseUrl"], cfg["anonKey"], log)
        images = supa.ImageCache(cfg["supabaseUrl"], store.page_dir(pid) / "shopcache" / "img", log).get
    else:
        tables = sample.raw_tables(cfg["sampleCount"])
        images = lambda path: sample.image_bytes(path, tables)   # noqa: E731
    digest = content_hash(tables)
    cat = catalog.Catalog(tables)
    cat.digest = digest
    return cat, images


def render_files(cat, images, *, base="/", site_url="", head_extra="", body_extra="", root=True, client=None, log=None):
    """Yield (relative path, bytes) for the whole shop. root=False: shop lives in a sub folder (no robots.txt).
    client: client_config() — Supabase URL + anon key for cart / checkout / admin, or demo mode."""
    log = log or _noop
    ctx = views.Ctx(cat, base=base, site_url=site_url, head_extra=head_extra, body_extra=body_extra, client=client)

    def page(rel, html):
        return (rel + "index.html" if rel.endswith("/") or not rel else rel), html.encode("utf-8")

    yield page("", views.home(ctx))
    yield page("cua-hang/", views.shop_page(ctx))
    yield page("thuong-hieu/", views.brands_page(ctx))
    for c in cat.categories:
        yield page("danh-muc/%s/" % c["slug"], views.category_page(ctx, c))
    for b in cat.brands:
        yield page("thuong-hieu/%s/" % b["slug"], views.brand_page(ctx, b))
    for p in cat.products:
        yield page(views.product_url(p), views.product_page(ctx, p))
    for rel in views.APP_PAGES:
        yield page(rel, views.app_page(ctx, rel))
    yield "404.html", views.not_found(ctx).encode("utf-8")
    yield page("admin/", views.admin_page(ctx))
    for name in ASSETS:
        yield "assets/" + name, (STATIC_SHOP / name).read_bytes()
    missing = 0
    for path in sorted(cat.image_paths()):
        data = images(path)
        if data is None:
            missing += 1
            continue
        yield "img/" + util.safe_relpath(path), data
    if missing:
        cat.warnings.append("%d ảnh không lấy được — trang vẫn build, ảnh đó sẽ bị trống" % missing)
    if site_url:
        urls = [""] + ["cua-hang/", "thuong-hieu/"] + ["danh-muc/%s/" % c["slug"] for c in cat.categories] + \
               ["thuong-hieu/%s/" % b["slug"] for b in cat.brands] + [views.product_url(p) for p in cat.products]
        lastmod = {views.product_url(p): (p.get("updated_at") or p.get("created_at") or "")[:10] for p in cat.products}
        yield "sitemap.xml", ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n%s</urlset>\n' % "".join(
            "<url><loc>%s</loc>%s</url>\n" % (views.e(ctx.abs(u)), ("<lastmod>%s</lastmod>" % lastmod[u]) if lastmod.get(u) else "")
            for u in urls)).encode("utf-8")
    elif root:
        cat.warnings.append("Chưa có tên miền → không tạo sitemap.xml, thẻ canonical / JSON-LD (SEO). Nhập tên miền ở nơi xuất bản.")
    if root:
        yield "robots.txt", ("User-agent: *\nAllow: /\nDisallow: /gio-hang/\nDisallow: /thanh-toan/\nDisallow: /tai-khoan/\n"
                             "Disallow: /tra-cuu-don/\nDisallow: /admin/\n"
                             + ("Sitemap: %s\n" % ctx.abs("sitemap.xml") if site_url else "")).encode("utf-8")


def tracking(meta: dict):
    """(head, body) snippets: pixels + custom code entered for this shop in the tool."""
    from .. import pagecfg   # heavy import, not needed by the GitHub Actions rebuild (ci.py)
    return pagecfg.tracking_head(meta, ""), (meta.get("code") or {}).get("body") or ""


def build_preview(store, pid: str, log=None) -> dict:
    """Build into pages/<pid>/build/ served by /preview/<pid>/ ; returns and stores a short report."""
    log = log or _noop
    meta = store.get_meta(pid)
    cat, images = load(store, pid, meta, log)
    out = store.page_dir(pid) / "build"
    tmp = store.page_dir(pid) / "build.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    head, body = tracking(meta)
    n = 0
    for rel, data in render_files(cat, images, base="/preview/%s/" % pid, head_extra=head, body_extra=body,
                                  client=client_config(meta), log=log):
        f = util.safe_join(tmp, rel)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
        n += 1
    shutil.rmtree(out, ignore_errors=True)
    tmp.rename(out)
    report = {"at": util.now_iso(), "files": n, "products": len(cat.products), "brands": len(cat.brands),
              "categories": len(cat.categories), "warnings": [w for w in cat.warnings if "tên miền" not in w],
              "source": (meta.get("shop") or {}).get("source", "sample")}
    meta = store.get_meta(pid)
    meta["shopBuild"] = report
    store.save_meta(pid, meta)
    log("Đã build %d file (%d sản phẩm)." % (n, len(cat.products)))
    return report


def auto_update(meta: dict, target) -> dict:
    """{"repo": "owner/repo", "every": minutes} when this shop rebuilds itself on GitHub Actions (S6), else {}."""
    cfg = shop_config(meta)
    if not (cfg["autoUpdate"] and cfg["source"] == "supabase" and target and target.get("provider") == "github"):
        return {}
    tc = target.get("config") or {}
    if not (tc.get("owner") and tc.get("repo")):
        return {}
    return {"repo": "%s/%s" % (tc["owner"].strip(), tc["repo"].strip()), "every": cfg["updateEvery"]}


def write_site(store, meta: dict, writer, path: str, domain: str, owner: str, log=None, target=None) -> int:
    """Publish hook (lh/publish build_site): write the shop under `path` ('' = site root) through _Writer.
    With auto-update on a GitHub target, also writes the self-rebuild bundle (ci.bundle)."""
    from . import ci
    cat, images = load(store, meta["id"], meta, log)
    base = "/" + (path + "/" if path else "")
    site_url = ("https://%s%s" % (domain, base)).rstrip("/") if domain else ""
    head, body = tracking(meta)
    auto = auto_update(meta, target)
    client = dict(client_config(meta), **({"autoUpdate": auto} if auto else {}))
    files = []
    for rel, data in render_files(cat, images, base=base, site_url=site_url, head_extra=head, body_extra=body, root=not path,
                                  client=client, log=log):
        full = (path + "/" + rel) if path else rel
        writer.write_bytes(full, data, owner)
        files.append(full)
    if auto:
        cfg = shop_config(meta)
        conf = {"pid": meta["id"], "name": meta.get("name") or "", "path": path, "base": base, "siteUrl": site_url,
                "head": head, "body": body, "client": client, "supabaseUrl": cfg["supabaseUrl"], "anonKey": cfg["anonKey"]}
        state = {"hash": cat.digest, "files": sorted(files), "at": util.now_iso()}
        for rel, data in ci.bundle(meta["id"], meta.get("name") or meta["id"], conf, state, auto["every"]):
            # the library / entry point are shared by every shop on this site
            writer.write_bytes(rel, data, "LandingHub" if rel.startswith((".lh/lib/", ".lh/run.py")) else owner)
    return len(files)
