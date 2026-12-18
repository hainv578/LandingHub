"""HTML for every storefront page (docs/SHOP_DESIGN.md §4). Pure functions of (Ctx, data) → str."""
import json
import re
from html import escape as e

from .catalog import GENDERS

FONTS = ("https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700"
         "&family=Cormorant+Garamond:wght@500;600;700&display=swap")
PER_PAGE = 24
PRICE_RANGES = [("0-1000000", "Dưới 1 triệu"), ("1000000-3000000", "1 – 3 triệu"),
                ("3000000-5000000", "3 – 5 triệu"), ("5000000-", "Trên 5 triệu")]

I_SEARCH = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
I_USER = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
I_BAG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 8h14l-1 13H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 8V6a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'
I_MENU = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
I_CLOSE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
I_PHONE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z" fill="currentColor"/></svg>'
I_FILTER = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
USPS = [("✓", "Chính hãng 100%", "Hoàn tiền gấp đôi nếu phát hiện hàng giả"),
        ("⛟", "Giao hàng toàn quốc", "Kiểm tra hàng trước khi thanh toán (COD)"),
        ("↺", "Đổi trả 7 ngày", "Lỗi do nhà sản xuất hoặc vận chuyển"),
        ("☏", "Tư vấn tận tâm", "Chọn mùi hợp với bạn qua Zalo / hotline")]


def money(n) -> str:
    return "{:,}".format(int(n)).replace(",", ".") + "₫"


def _digits(s) -> str:
    return re.sub(r"[^0-9]", "", str(s or ""))


class Ctx:
    """Rendering context: catalog, URL base ('/' or '/preview/<id>/'), absolute site URL (for SEO tags)."""

    def __init__(self, cat, base="/", site_url="", head_extra="", body_extra="", client=None):
        self.cat = cat
        self.client = client or {"demo": True}
        self.base = base if base.endswith("/") else base + "/"
        self.site_url = site_url.rstrip("/")
        self.head_extra = head_extra
        self.body_extra = body_extra

    def u(self, rel="") -> str:
        """Site-relative URL ('san-pham/x/') → link usable on the page."""
        rel = rel or ""
        if re.match(r"^([a-z]+:|//|#)", rel):
            return rel
        return self.base + rel.lstrip("/")

    def abs(self, rel="") -> str:
        return (self.site_url + "/" + rel.lstrip("/")) if self.site_url else ""

    def img(self, path) -> str:
        if not path:
            return ""
        if re.match(r"^(https?:)?//", path):
            return path
        return self.base + "img/" + path.lstrip("/")

    def img_abs(self, path) -> str:
        if not path or re.match(r"^(https?:)?//", path):
            return path or ""
        return self.abs("img/" + path.lstrip("/"))


def product_url(p) -> str:
    return "san-pham/%s/" % p["slug"]


# ------------------------------------------------------------------ layout
def _menu_items(ctx, items, depth=0) -> str:
    out = []
    for m in items:
        kids = m.get("children") or []
        if kids:
            sub = '<ul class="sub%s">%s</ul>' % (" mega" if len(kids) > 6 else "", _menu_items(ctx, kids, depth + 1))
            out.append('<li class="has-sub"><a href="%s">%s</a><button class="sub-toggle" type="button" aria-label="Mở menu con">+</button>%s</li>'
                       % (e(ctx.u(m["url"])), e(m["label"]), sub))
        else:
            out.append('<li><a href="%s">%s</a></li>' % (e(ctx.u(m["url"])), e(m["label"])))
    return "".join(out)


def _default_menu(ctx) -> list:
    cat = ctx.cat
    items = [{"label": c["name"], "url": "danh-muc/%s/" % c["slug"], "children": []} for c in cat.categories if not c.get("parent_id")]
    items.append({"label": "Thương hiệu", "url": "thuong-hieu/", "children": []})
    return items


def header(ctx) -> str:
    cat = ctx.cat
    hotline = cat.setting("hotline")
    free = cat.setting("free_ship_from", 0)
    notes = []
    if free:
        notes.append("Freeship đơn từ %s" % money(free))
    notes.append(str(cat.setting("tagline", "Nước hoa chính hãng 100%")))
    if hotline:
        notes.append('Hotline <a href="tel:%s">%s</a>' % (_digits(hotline), e(hotline)))
    menu = cat.menus.get("main") or _default_menu(ctx)
    return (
        '<div class="topbar"><div class="wrap">%s</div></div>' % " · ".join(n if n.startswith("Hotline") else e(n) for n in notes) +
        '<header class="hdr"><div class="wrap hdr-in">'
        '<button class="icon-btn nav-toggle" type="button" aria-label="Mở menu" data-nav-open>%s</button>' % I_MENU +
        '<a class="logo" href="%s">%s</a>' % (e(ctx.u("")), logo_html(cat.shop_name)) +
        '<form class="search" action="%s" method="get" role="search"><input type="search" name="q" placeholder="Tìm nước hoa, thương hiệu…" '
        'aria-label="Tìm kiếm" autocomplete="off"><button type="submit" aria-label="Tìm">%s</button></form>' % (e(ctx.u("cua-hang/")), I_SEARCH) +
        '<div class="hdr-icons"><a class="icon-btn" href="%s" aria-label="Tài khoản">%s</a>' % (e(ctx.u("tai-khoan/")), I_USER) +
        '<a class="icon-btn cart-link" href="%s" aria-label="Giỏ hàng">%s<span class="cart-count" data-cart-count hidden>0</span></a></div>'
        % (e(ctx.u("gio-hang/")), I_BAG) +
        '</div><nav class="nav" data-nav aria-label="Menu chính"><div class="nav-head"><span>Danh mục</span>'
        '<button class="icon-btn" type="button" aria-label="Đóng menu" data-nav-close>%s</button></div>' % I_CLOSE +
        '<div class="wrap"><ul class="menu">%s</ul></div></nav><div class="nav-backdrop" data-nav-close></div></header>' % _menu_items(ctx, menu))


def logo_html(name: str) -> str:
    parts = name.split(" ", 1)
    if len(parts) == 2:
        return '%s <span>%s</span>' % (e(parts[0]), e(parts[1].upper()))
    return e(name)


def footer(ctx) -> str:
    cat = ctx.cat
    hotline, zalo, email, addr = (cat.setting(k) for k in ("hotline", "zalo", "email", "address"))
    contact = []
    if addr:
        contact.append("<li>%s</li>" % e(addr))
    if hotline:
        contact.append('<li>Hotline: <a href="tel:%s">%s</a></li>' % (_digits(hotline), e(hotline)))
    if zalo:
        contact.append('<li>Zalo: <a href="https://zalo.me/%s" target="_blank" rel="noopener">%s</a></li>' % (_digits(zalo), e(zalo)))
    if email:
        contact.append('<li>Email: <a href="mailto:%s">%s</a></li>' % (e(email), e(email)))
    cats = "".join('<li><a href="%s">%s</a></li>' % (e(ctx.u("danh-muc/%s/" % c["slug"])), e(c["name"]))
                   for c in cat.categories if not c.get("parent_id"))
    fmenu = cat.menus.get("footer") or [{"label": "Cửa hàng", "url": "cua-hang/"}, {"label": "Tra cứu đơn hàng", "url": "tra-cuu-don/"}]
    support = "".join('<li><a href="%s">%s</a></li>' % (e(ctx.u(m["url"])), e(m["label"])) for m in fmenu)
    extra = cat.setting("footer_html")
    float_btns = ""
    if zalo:
        float_btns += '<a class="fab fab-zalo" href="https://zalo.me/%s" target="_blank" rel="noopener" aria-label="Chat Zalo">Zalo</a>' % _digits(zalo)
    if hotline:
        float_btns += '<a class="fab fab-call" href="tel:%s" aria-label="Gọi hotline">%s</a>' % (_digits(hotline), I_PHONE)
    return (
        '<footer class="ftr"><div class="wrap ftr-grid">'
        '<div><div class="logo logo-ftr">%s</div><p class="muted">%s</p><ul class="ftr-list">%s</ul></div>'
        % (logo_html(cat.shop_name), e(str(cat.setting("tagline", "Nước hoa chính hãng 100%"))), "".join(contact)) +
        '<div><h4>Danh mục</h4><ul class="ftr-list">%s<li><a href="%s">Thương hiệu</a></li></ul></div>' % (cats, e(ctx.u("thuong-hieu/"))) +
        '<div><h4>Hỗ trợ khách hàng</h4><ul class="ftr-list">%s</ul></div>' % support +
        '<div><h4>Cam kết</h4><ul class="ftr-list">%s</ul></div>' % "".join("<li>%s</li>" % e(t) for _i, t, _d in USPS) +
        '</div>%s<div class="ftr-bottom"><div class="wrap">© %s</div></div></footer>'
        % (('<div class="wrap ftr-extra">%s</div>' % sanitize_html(str(extra))) if extra else "", e(cat.shop_name)) +
        ('<div class="fabs">%s</div>' % float_btns if float_btns else "") +
        '<div class="toast" data-toast role="status" aria-live="polite" hidden></div>')


def layout(ctx, *, title, body, rel, desc="", og_image="", jsonld=None, cls="", noindex=False) -> str:
    cat = ctx.cat
    full_title = title if cat.shop_name in title else "%s | %s" % (title, cat.shop_name)
    desc = (desc or str(cat.setting("tagline", "")) or full_title)[:300]
    head = ['<meta charset="utf-8">', '<meta name="viewport" content="width=device-width,initial-scale=1">',
            "<title>%s</title>" % e(full_title), '<meta name="description" content="%s">' % e(desc),
            '<meta name="generator" content="LandingHub Shop">', '<meta name="theme-color" content="#151515">']
    if noindex:
        head.append('<meta name="robots" content="noindex">')
    url = ctx.abs(rel)
    if url:
        head.append('<link rel="canonical" href="%s">' % e(url))
        head.append('<meta property="og:url" content="%s">' % e(url))
    head += ['<meta property="og:type" content="%s">' % ("product" if "pd-page" in cls else "website"),
             '<meta property="og:title" content="%s">' % e(full_title), '<meta property="og:description" content="%s">' % e(desc),
             '<meta property="og:site_name" content="%s">' % e(cat.shop_name)]
    if og_image:
        head.append('<meta property="og:image" content="%s">' % e(og_image))
    head += ['<link rel="preconnect" href="https://fonts.googleapis.com">', '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
             '<link rel="stylesheet" href="%s">' % FONTS, '<link rel="stylesheet" href="%s">' % e(ctx.u("assets/shop.css")),
             '<link rel="icon" href="%s">' % e(ctx.u("assets/favicon.svg"))]
    for ld in jsonld or []:
        head.append('<script type="application/ld+json">%s</script>' % _json_script(ld))
    return ('<!DOCTYPE html><html lang="vi"><head>%s%s</head><body class="%s">%s<main class="main">%s</main>%s'
            '<script>window.SHOP=%s;</script>%s<script src="%s" defer></script>%s</body></html>'
            % ("".join(head), ctx.head_extra, e(cls), header(ctx), body, footer(ctx), _json_script(client_cfg(ctx)),
               ('<script src="%s" defer></script>' % e(ctx.u("assets/sb.js"))) if ctx.client.get("sb") else "",
               e(ctx.u("assets/shop.js")), ctx.body_extra))


def client_cfg(ctx) -> dict:
    """window.SHOP for shop.js / admin.js (the anon key is public by design — RLS protects the data)."""
    cat = ctx.cat
    cfg = {"base": ctx.base, "perPage": PER_PAGE, "shopName": cat.shop_name, "img": ctx.base + "img/",
           "ship": {"fee": _int(cat.setting("shipping_fee", 30000)), "freeFrom": _int(cat.setting("free_ship_from", 0))},
           "hotline": str(cat.setting("hotline", "")), "zalo": _digits(cat.setting("zalo", ""))}
    cfg.update(ctx.client)
    return cfg


def _int(v) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def _json_script(data) -> str:
    return json.dumps(data, ensure_ascii=False).replace("</", "<\\/")


_BAD_TAGS = re.compile(r"<\s*(script|iframe|object|embed|style|link|meta|form)\b[^>]*>.*?<\s*/\s*\1\s*>|<\s*(script|iframe|object|embed|link|meta)\b[^>]*/?>", re.I | re.S)
_BAD_ATTRS = re.compile(r"\s(on[a-z]+|style)\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", re.I)
_JS_URL = re.compile(r"(href|src)\s*=\s*([\"']?)\s*javascript:[^\"'>\s]*", re.I)


def sanitize_html(html: str) -> str:
    """Admin-written descriptions: keep simple formatting, drop scripts / event handlers / javascript: links."""
    html = _BAD_TAGS.sub("", html or "")
    html = _BAD_ATTRS.sub("", html)
    return _JS_URL.sub(r'\1=\2#', html)


def breadcrumb(ctx, items) -> str:
    """items: [(label, rel or None)] — first is the home page."""
    parts = []
    for label, rel in items:
        parts.append('<a href="%s">%s</a>' % (e(ctx.u(rel)), e(label)) if rel is not None else '<span aria-current="page">%s</span>' % e(label))
    return '<nav class="crumbs wrap" aria-label="Breadcrumb">%s</nav>' % '<span class="sep">/</span>'.join(parts)


def breadcrumb_ld(ctx, items):
    if not ctx.site_url:
        return None
    lst = []
    for i, (label, rel) in enumerate(items):
        it = {"@type": "ListItem", "position": i + 1, "name": label}
        if rel is not None:
            it["item"] = ctx.abs(rel)
        lst.append(it)
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": lst}


# ------------------------------------------------------------------ product card / listing
def price_html(p) -> str:
    if p["price_min"] is None:
        return '<span class="now">Liên hệ</span>'
    if p["price_min"] == p["price_max"]:
        v = p["variants"][0]
        old = v.get("compare_price")
        return '<span class="now">%s</span>%s' % (money(p["price_min"]), ('<s class="old">%s</s>' % money(old)) if old and old > v["price"] else "")
    return '<span class="now">%s – %s</span>' % (money(p["price_min"]), money(p["price_max"]))


def card(ctx, p, i=0) -> str:
    img = p["images"][0] if p["images"] else {}
    src = ctx.img(img.get("thumb") or img.get("path"))
    badges = []
    if p["discount"]:
        badges.append('<span class="badge sale">-%d%%</span>' % p["discount"])
    if p.get("is_new"):
        badges.append('<span class="badge new">Mới</span>')
    if not p["in_stock"]:
        badges.append('<span class="badge out">Hết hàng</span>')
    brand = p["brand"] or {}
    attrs = {"data-name": p["search"], "data-brand": brand.get("slug", ""), "data-gender": p.get("gender") or "",
             "data-conc": p.get("concentration") or "", "data-price": p["price_min"] if p["price_min"] is not None else "",
             "data-sale": "1" if p["discount"] else "", "data-new": "1" if p.get("is_new") else "",
             "data-stock": "1" if p["in_stock"] else "", "data-i": i, "data-date": p.get("created_at") or ""}
    return ('<article class="card" %s><a class="card-img" href="%s">%s<span class="badges">%s</span></a>'
            '<div class="card-body"><div class="card-brand">%s</div><h3 class="card-name"><a href="%s">%s</a></h3>'
            '<div class="price">%s</div></div></article>'
            % (" ".join('%s="%s"' % (k, e(str(v))) for k, v in attrs.items()), e(ctx.u(product_url(p))),
               ('<img src="%s" alt="%s" loading="lazy" decoding="async" width="500" height="500">' % (e(src), e(img.get("alt") or p["name"]))) if src
               else '<span class="noimg">%s</span>' % e(brand.get("name", "")),
               "".join(badges), e(brand.get("name", "")), e(ctx.u(product_url(p))), e(p["name"]), price_html(p)))


def grid(ctx, products, cls="grid") -> str:
    return '<div class="%s">%s</div>' % (cls, "".join(card(ctx, p, i) for i, p in enumerate(products)))


def _facet(title, key, options) -> str:
    if len(options) < 2:
        return ""
    return ('<fieldset class="facet"><legend>%s</legend>%s</fieldset>'
            % (e(title), "".join('<label><input type="checkbox" data-f="%s" value="%s"> %s <small>(%d)</small></label>'
                                 % (key, e(v), e(lbl), n) for v, lbl, n in options)))


def listing(ctx, products, *, facets=("gender", "brand", "conc", "price", "flags")) -> str:
    cnt = {}
    for p in products:
        for k, v in (("gender", p.get("gender")), ("brand", (p["brand"] or {}).get("slug")), ("conc", p.get("concentration"))):
            if v:
                cnt.setdefault(k, {}).setdefault(v, 0)
                cnt[k][v] += 1
    names = {b["slug"]: b["name"] for b in ctx.cat.brands}
    parts = []
    if "gender" in facets:
        parts.append(_facet("Giới tính", "gender", [(g, GENDERS[g], cnt["gender"][g]) for g in GENDERS if g in cnt.get("gender", {})]))
    if "brand" in facets:
        parts.append(_facet("Thương hiệu", "brand", sorted(((s, names.get(s, s), n) for s, n in cnt.get("brand", {}).items()), key=lambda x: x[1].lower())))
    if "conc" in facets:
        parts.append(_facet("Nồng độ", "conc", sorted((c, c, n) for c, n in cnt.get("conc", {}).items())))
    if "price" in facets:
        opts = []
        for val, lbl in PRICE_RANGES:
            lo, hi = val.split("-")
            n = sum(1 for p in products if p["price_min"] is not None and p["price_min"] >= int(lo) and (not hi or p["price_min"] < int(hi)))
            if n:
                opts.append((val, lbl, n))
        parts.append(_facet("Khoảng giá", "price", opts))
    if "flags" in facets:
        parts.append('<fieldset class="facet"><legend>Tình trạng</legend>'
                     '<label><input type="checkbox" data-f="sale" value="1"> Đang giảm giá</label>'
                     '<label><input type="checkbox" data-f="stock" value="1"> Còn hàng</label></fieldset>')
    filters = "".join(parts)
    return (
        '<div class="listing" data-listing>'
        '<aside class="filters" data-filters><div class="filters-head"><strong>Bộ lọc</strong>'
        '<button class="icon-btn" type="button" data-filters-close aria-label="Đóng bộ lọc">%s</button></div>%s'
        '<button class="btn btn-line btn-block" type="button" data-clear>Xoá bộ lọc</button></aside>' % (I_CLOSE, filters) +
        '<div class="list-main"><div class="list-bar"><span class="muted" data-count>%d sản phẩm</span>'
        '<div class="list-tools"><button class="btn btn-line btn-sm filter-open" type="button" data-filters-open>%s Lọc</button>'
        '<select data-sort aria-label="Sắp xếp"><option value="">Nổi bật</option><option value="new">Mới nhất</option>'
        '<option value="price-asc">Giá tăng dần</option><option value="price-desc">Giá giảm dần</option>'
        '<option value="name">Tên A → Z</option></select></div></div>' % (len(products), I_FILTER) +
        '<p class="search-note" data-search-note hidden></p>%s' % grid(ctx, products) +
        '<p class="empty" data-empty hidden>Không có sản phẩm phù hợp. <button class="link" type="button" data-clear>Xoá bộ lọc</button></p>'
        '<div class="more"><button class="btn btn-line" type="button" data-more hidden>Xem thêm</button></div></div></div>')


# ------------------------------------------------------------------ pages
def home(ctx) -> str:
    cat = ctx.cat
    slides = []
    for b in cat.banners.get("home_hero", []):
        pic = '<picture>%s<img src="%s" alt="%s" width="1600" height="600"%s></picture>' % (
            ('<source media="(max-width:640px)" srcset="%s">' % e(ctx.img(b["image_mobile"]))) if b.get("image_mobile") else "",
            e(ctx.img(b["image"])), e(b.get("title") or cat.shop_name), "" if not slides else ' loading="lazy"')
        slides.append('<a class="slide" href="%s">%s</a>' % (e(ctx.u(b.get("link") or "cua-hang/")), pic))
    hero = ('<section class="hero" data-slider><div class="slides" data-slides>%s</div>%s</section>'
            % ("".join(slides), '<div class="dots" data-dots></div>' if len(slides) > 1 else "")) if slides else (
        '<section class="hero-text"><div class="wrap"><h1>%s</h1><p>%s</p><a class="btn btn-gold" href="%s">Mua sắm ngay</a></div></section>'
        % (e(cat.shop_name), e(str(cat.setting("tagline", ""))), e(ctx.u("cua-hang/"))))
    usp = '<section class="usp wrap">%s</section>' % "".join(
        '<div class="usp-i"><span class="usp-ic">%s</span><div><strong>%s</strong><small>%s</small></div></div>' % (e(i), e(t), e(d))
        for i, t, d in USPS)
    tiles = "".join('<a class="tile tile-%d" href="%s">%s<span>%s</span></a>'
                    % (n % 5, e(ctx.u("danh-muc/%s/" % c["slug"])),
                       ('<img src="%s" alt="" loading="lazy">' % e(ctx.img(c["image"]))) if c.get("image") else "", e(c["name"]))
                    for n, c in enumerate(c for c in cat.categories if not c.get("parent_id")))
    sections = [hero, usp]
    if tiles:
        sections.append('<section class="wrap sec"><h2 class="sec-title">Danh mục</h2><div class="tiles">%s</div></section>' % tiles)

    def block(title, items, more_rel):
        if not items:
            return ""
        return ('<section class="wrap sec"><div class="sec-head"><h2 class="sec-title">%s</h2><a class="more-link" href="%s">Xem tất cả →</a></div>%s</section>'
                % (e(title), e(ctx.u(more_rel)), grid(ctx, items[:10], "grid grid-home")))

    ps = cat.products
    sections.append(block("Sản phẩm nổi bật", [p for p in ps if p.get("is_featured")] or ps, "cua-hang/"))
    sections.append(block("Hàng mới về", [p for p in ps if p.get("is_new")], "cua-hang/?sort=new"))
    sections.append(block("Đang giảm giá", sorted((p for p in ps if p["discount"]), key=lambda p: -p["discount"]), "cua-hang/?sale=1"))
    if cat.brands:
        sections.append('<section class="wrap sec"><div class="sec-head"><h2 class="sec-title">Thương hiệu</h2><a class="more-link" href="%s">Tất cả →</a></div>'
                        '<div class="brands">%s</div></section>'
                        % (e(ctx.u("thuong-hieu/")), "".join(brand_tile(ctx, b) for b in cat.brands[:18])))
    ld = [{"@context": "https://schema.org", "@type": "WebSite", "name": cat.shop_name, "url": ctx.abs(""),
           "potentialAction": {"@type": "SearchAction", "target": ctx.abs("cua-hang/") + "?q={q}", "query-input": "required name=q"}}] if ctx.site_url else []
    first = cat.banners.get("home_hero", [{}])[0].get("image")
    return layout(ctx, title="%s – %s" % (cat.shop_name, cat.setting("tagline", "Nước hoa chính hãng")), body="".join(sections), rel="",
                  og_image=ctx.img_abs(first), jsonld=ld, cls="home")


def brand_tile(ctx, b) -> str:
    inner = ('<img src="%s" alt="%s" loading="lazy">' % (e(ctx.img(b["logo"])), e(b["name"]))) if b.get("logo") else "<span>%s</span>" % e(b["name"])
    return '<a class="brand-tile" href="%s">%s</a>' % (e(ctx.u("thuong-hieu/%s/" % b["slug"])), inner)


def shop_page(ctx) -> str:
    cat = ctx.cat
    crumbs = [("Trang chủ", ""), ("Cửa hàng", None)]
    body = (breadcrumb(ctx, crumbs) + '<section class="wrap page-head"><h1>Tất cả nước hoa</h1>'
            '<p class="muted">Lọc theo giới tính, thương hiệu, nồng độ và khoảng giá để chọn mùi hương hợp với bạn.</p></section>'
            '<div class="wrap">%s</div>' % listing(ctx, cat.products))
    return layout(ctx, title="Cửa hàng nước hoa chính hãng", body=body, rel="cua-hang/", jsonld=[x for x in [breadcrumb_ld(ctx, crumbs)] if x])


def category_page(ctx, c) -> str:
    cat = ctx.cat
    crumbs = [("Trang chủ", "")]
    parent = next((x for x in cat.categories if x["id"] == c.get("parent_id")), None)
    if parent:
        crumbs.append((parent["name"], "danh-muc/%s/" % parent["slug"]))
    crumbs.append((c["name"], None))
    chips = "".join('<a class="chip" href="%s">%s</a>' % (e(ctx.u("danh-muc/%s/" % k["slug"])), e(k["name"])) for k in c.get("children") or [])
    items = cat.in_category(c)
    facets = ("brand", "conc", "price", "flags") if c["slug"] in ("nuoc-hoa-nam", "nuoc-hoa-nu") else ("gender", "brand", "conc", "price", "flags")
    body = (breadcrumb(ctx, crumbs) + '<section class="wrap page-head"><h1>%s</h1>%s%s</section>'
            % (e(c["name"]), ('<p class="muted">%s</p>' % e(c["description"])) if c.get("description") else "",
               ('<div class="chips">%s</div>' % chips) if chips else "") +
            '<div class="wrap">%s</div>' % listing(ctx, items, facets=facets))
    return layout(ctx, title=c["name"], body=body, rel="danh-muc/%s/" % c["slug"], desc=c.get("description") or "",
                  og_image=ctx.img_abs(c.get("image")), jsonld=[x for x in [breadcrumb_ld(ctx, crumbs)] if x])


def brands_page(ctx) -> str:
    groups = {}
    for b in sorted(ctx.cat.brands, key=lambda b: b["name"].lower()):
        k = b["name"][:1].upper()
        groups.setdefault(k if k.isalpha() else "#", []).append(b)
    letters = "".join('<a href="#chu-%s">%s</a>' % (e(k), e(k)) for k in groups)
    body = (breadcrumb(ctx, [("Trang chủ", ""), ("Thương hiệu", None)]) +
            '<section class="wrap page-head"><h1>Thương hiệu nước hoa</h1><nav class="az">%s</nav></section><div class="wrap">' % letters +
            "".join('<section class="az-group" id="chu-%s"><h2>%s</h2><div class="brands">%s</div></section>'
                    % (e(k), e(k), "".join(brand_tile(ctx, b) for b in bs)) for k, bs in groups.items()) + "</div>")
    return layout(ctx, title="Thương hiệu nước hoa", body=body, rel="thuong-hieu/")


def brand_page(ctx, b) -> str:
    crumbs = [("Trang chủ", ""), ("Thương hiệu", "thuong-hieu/"), (b["name"], None)]
    body = (breadcrumb(ctx, crumbs) + '<section class="wrap page-head brand-head">%s<div><h1>Nước hoa %s</h1>%s</div></section>'
            % (('<img src="%s" alt="%s" class="brand-logo">' % (e(ctx.img(b["logo"])), e(b["name"]))) if b.get("logo") else "",
               e(b["name"]), ('<p class="muted">%s</p>' % e(b["description"])) if b.get("description") else "") +
            '<div class="wrap">%s</div>' % listing(ctx, ctx.cat.of_brand(b), facets=("gender", "conc", "price", "flags")))
    return layout(ctx, title="Nước hoa %s chính hãng" % b["name"], body=body, rel="thuong-hieu/%s/" % b["slug"],
                  desc=b.get("description") or "", og_image=ctx.img_abs(b.get("logo")), jsonld=[x for x in [breadcrumb_ld(ctx, crumbs)] if x])


def product_page(ctx, p) -> str:
    cat = ctx.cat
    brand = p["brand"] or {}
    main_cat = p["categories"][0] if p["categories"] else None
    crumbs = [("Trang chủ", "")]
    if main_cat:
        crumbs.append((main_cat["name"], "danh-muc/%s/" % main_cat["slug"]))
    crumbs.append((p["name"], None))
    imgs = p["images"] or [{}]
    gallery = ('<div class="pd-gallery" data-gallery><div class="pd-main">%s</div>%s</div>'
               % (('<img src="%s" alt="%s" width="500" height="500" data-main-img>' % (e(ctx.img(imgs[0].get("path"))), e(imgs[0].get("alt") or p["name"])))
                  if imgs[0].get("path") else '<span class="noimg">%s</span>' % e(brand.get("name", "")),
                  ('<div class="pd-thumbs">%s</div>' % "".join(
                      '<button type="button" class="%s" data-thumb="%s" aria-label="Ảnh %d"><img src="%s" alt="" loading="lazy" width="80" height="80"></button>'
                      % ("on" if i == 0 else "", e(ctx.img(im["path"])), i + 1, e(ctx.img(im.get("thumb") or im["path"])))
                      for i, im in enumerate(imgs))) if len(imgs) > 1 else ""))
    vs = p["variants"]
    sel = next((v for v in vs if v["in_stock"]), vs[0] if vs else None)
    meta_rows = [(lbl, val) for lbl, val in (("Thương hiệu", brand.get("name")), ("Giới tính", GENDERS.get(p.get("gender") or "")),
                                             ("Nồng độ", p.get("concentration")), ("Nhóm hương", p.get("scent_family"))) if val]
    if sel:
        old = sel.get("compare_price")
        off = round((old - sel["price"]) * 100.0 / old) if old and old > sel["price"] else 0
        price_box = ('<div class="pd-price" data-price-box><span class="now" data-now>%s</span><s class="old" data-old%s>%s</s>'
                     '<span class="off" data-off%s>-%d%%</span></div>'
                     % (money(sel["price"]), "" if off else " hidden", money(old) if off else "", "" if off else " hidden", off))
        opts = "".join(
            '<label class="vopt%s"><input type="radio" name="variant" value="%d" data-price="%d" data-compare="%s" data-stock="%s"%s%s>'
            '<span>%s</span></label>'
            % ("" if v["in_stock"] else " out", v["id"], v["price"], v.get("compare_price") or "",
               "" if v.get("stock") is None else v["stock"], " checked" if v is sel else "", "" if v["in_stock"] else " disabled", e(v["name"]))
            for v in vs)
        buy = ('%s<div class="pd-variants" role="radiogroup" aria-label="Dung tích">%s</div>'
               '<p class="pd-stock" data-stock-msg>%s</p>'
               '<div class="pd-buy"><div class="qty"><button type="button" data-qty="-1" aria-label="Giảm">−</button>'
               '<input type="number" value="1" min="1" max="20" inputmode="numeric" data-qty-input aria-label="Số lượng">'
               '<button type="button" data-qty="1" aria-label="Tăng">+</button></div>'
               '<button class="btn btn-dark" type="button" data-add-cart%s>Thêm vào giỏ</button></div>'
               '<button class="btn btn-gold btn-block" type="button" data-buy-now%s>Mua ngay – giao tận nơi, trả tiền khi nhận</button>'
               % (price_box, opts, "Còn hàng" if p["in_stock"] else "Tạm hết hàng",
                  "" if p["in_stock"] else " disabled", "" if p["in_stock"] else " disabled"))
    else:
        buy = '<div class="pd-price"><span class="now">Liên hệ</span></div>'
    hotline, zalo = cat.setting("hotline"), cat.setting("zalo")
    contact = ""
    if hotline or zalo:
        contact = '<p class="pd-contact">Cần tư vấn? %s%s</p>' % (
            ('<a href="https://zalo.me/%s" target="_blank" rel="noopener">Chat Zalo</a>' % _digits(zalo)) if zalo else "",
            (('%s<a href="tel:%s">Gọi %s</a>' % (" · " if zalo else "", _digits(hotline), e(hotline)))) if hotline else "")
    info = ('<div class="pd-info">%s<h1>%s</h1>%s%s%s<ul class="pd-usp">%s</ul>%s</div>'
            % (('<a class="pd-brand" href="%s">%s</a>' % (e(ctx.u("thuong-hieu/%s/" % brand["slug"])), e(brand["name"]))) if brand else "",
               e(p["name"]), ('<p class="pd-short">%s</p>' % e(p["short_desc"])) if p.get("short_desc") else "",
               ('<dl class="pd-meta">%s</dl>' % "".join("<div><dt>%s</dt><dd>%s</dd></div>" % (e(a), e(b)) for a, b in meta_rows)) if meta_rows else "",
               buy, "".join("<li>%s</li>" % e(t) for _i, t, _d in USPS), contact))
    notes = p["notes"]
    notes_html = "".join('<div class="note"><small>%s</small><p>%s</p></div>' % (lbl, e(notes[k]))
                         for k, lbl in (("top", "Hương đầu"), ("middle", "Hương giữa"), ("base", "Hương cuối")) if notes.get(k))
    rel_items = cat.related(p)
    body = (breadcrumb(ctx, crumbs) + '<section class="wrap pd">%s%s</section>' % (gallery, info) +
            ('<section class="wrap sec"><h2 class="sec-title">Tầng hương</h2><div class="notes">%s</div></section>' % notes_html if notes_html else "") +
            ('<section class="wrap sec pd-desc"><h2 class="sec-title">Mô tả sản phẩm</h2><div class="rich">%s</div></section>'
             % sanitize_html(p["description"]) if p.get("description") else "") +
            ('<section class="wrap sec"><h2 class="sec-title">Có thể bạn cũng thích</h2>%s</section>' % grid(ctx, rel_items, "grid grid-home") if rel_items else "") +
            '<script type="application/json" id="product-data">%s</script>' % _json_script({
                "id": p["id"], "slug": p["slug"], "name": p["name"], "brand": brand.get("name", ""),
                "image": ctx.img(imgs[0].get("thumb") or imgs[0].get("path") or ""),
                "variants": [{"id": v["id"], "name": v["name"], "price": v["price"], "compare": v.get("compare_price"),
                              "stock": v.get("stock")} for v in vs]}))
    ld = []
    if ctx.site_url:
        prod = {"@context": "https://schema.org", "@type": "Product", "name": p["name"], "url": ctx.abs(product_url(p)),
                "description": p.get("seo_desc") or p.get("short_desc") or "", "sku": (sel or {}).get("sku") or str(p["id"]),
                "image": [ctx.img_abs(i["path"]) for i in p["images"]]}
        if brand:
            prod["brand"] = {"@type": "Brand", "name": brand["name"]}
        if vs:
            prod["offers"] = {"@type": "AggregateOffer", "priceCurrency": "VND", "lowPrice": p["price_min"], "highPrice": p["price_max"],
                              "offerCount": len(vs), "availability": "https://schema.org/" + ("InStock" if p["in_stock"] else "OutOfStock")}
        ld = [prod, breadcrumb_ld(ctx, crumbs)]
    return layout(ctx, title=p.get("seo_title") or p["name"], body=body, rel=product_url(p),
                  desc=p.get("seo_desc") or p.get("short_desc") or "", og_image=ctx.img_abs(imgs[0].get("path")), jsonld=ld, cls="pd-page")


APP_PAGES = {
    # rel: (title, view, intro)
    "gio-hang/": ("Giỏ hàng", "cart", ""),
    "thanh-toan/": ("Thanh toán", "checkout", "Giao hàng tận nơi – kiểm tra hàng rồi thanh toán khi nhận (COD)"),
    "tra-cuu-don/": ("Tra cứu đơn hàng", "lookup", "Nhập mã đơn và số điện thoại đã dùng khi đặt hàng"),
    "tai-khoan/": ("Tài khoản", "account", "Đăng nhập để xem đơn hàng và lịch sử mua hàng"),
}


def app_page(ctx, rel) -> str:
    title, view, intro = APP_PAGES[rel]
    body = (breadcrumb(ctx, [("Trang chủ", ""), (title, None)]) +
            '<section class="wrap app-page app-%s"><h1>%s</h1>%s<div class="app" data-app="%s">'
            '<p class="muted app-loading">Đang tải…</p><noscript>Vui lòng bật JavaScript để dùng chức năng này.</noscript></div></section>'
            % (view, e(title), ('<p class="muted">%s</p>' % e(intro)) if intro else "", view))
    return layout(ctx, title=title, body=body, rel=rel, noindex=True)


def not_found(ctx) -> str:
    body = ('<section class="wrap nf" data-app="notfound"><p class="nf-code">404</p><h1>Không tìm thấy trang</h1>'
            '<p class="muted">Trang bạn tìm có thể đã đổi địa chỉ hoặc sản phẩm đã ngừng bán.</p>'
            '<form class="search search-lg" action="%s" method="get"><input type="search" name="q" placeholder="Tìm nước hoa…" aria-label="Tìm kiếm">'
            '<button type="submit" aria-label="Tìm">%s</button></form><p><a class="btn btn-dark" href="%s">Về trang chủ</a></p></section>'
            % (e(ctx.u("cua-hang/")), I_SEARCH, e(ctx.u(""))))
    return layout(ctx, title="Không tìm thấy trang", body=body, rel="404.html", noindex=True)


def admin_page(ctx) -> str:
    """/admin/ — management app (static/shop/admin.js) on top of Supabase; no storefront chrome, no tracking pixels."""
    cfg = client_cfg(ctx)
    return ('<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="robots" content="noindex,nofollow"><title>Quản trị | %s</title>'
            '<link rel="icon" href="%s"><link rel="stylesheet" href="%s"></head>'
            '<body><div id="admin" class="adm"><p class="adm-boot">Đang tải trang quản trị…</p>'
            '<noscript>Vui lòng bật JavaScript.</noscript></div>'
            '<script>window.SHOP=%s;</script><script src="%s" defer></script><script src="%s" defer></script></body></html>'
            % (e(ctx.cat.shop_name), e(ctx.u("assets/favicon.svg")), e(ctx.u("assets/admin.css")), _json_script(cfg),
               e(ctx.u("assets/sb.js")), e(ctx.u("assets/admin.js"))))
