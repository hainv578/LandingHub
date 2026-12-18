"""Sample shop data (same shape as the Supabase tables in templates/shop/schema.sql) + placeholder SVG images."""
import hashlib
from html import escape

SHOP_NAME = "N.H Perfume"

BRANDS = [
    ("dior", "Dior"), ("chanel", "Chanel"), ("tom-ford", "Tom Ford"), ("creed", "Creed"),
    ("yves-saint-laurent", "Yves Saint Laurent"), ("giorgio-armani", "Giorgio Armani"),
    ("jean-paul-gaultier", "Jean Paul Gaultier"), ("narciso-rodriguez", "Narciso Rodriguez"),
    ("maison-francis-kurkdjian", "Maison Francis Kurkdjian"), ("le-labo", "Le Labo"),
    ("versace", "Versace"), ("gucci", "Gucci"),
]

CATEGORIES = [
    ("nuoc-hoa-nam", "Nước hoa Nam", "Mùi hương nam tính, lịch lãm cho phái mạnh."),
    ("nuoc-hoa-nu", "Nước hoa Nữ", "Ngọt ngào, quyến rũ và đầy cá tính."),
    ("nuoc-hoa-unisex", "Nước hoa Unisex", "Dùng được cho cả nam và nữ."),
    ("nuoc-hoa-mini", "Nước hoa Mini", "Chai mini & chiết 10ml tiện mang theo, thử trước khi mua full."),
    ("gift-set", "Gift Set", "Hộp quà tặng sang trọng cho người thân yêu."),
]

# name, brand, gender, concentration, scent family, (top, middle, base), variants [(name, price, compare, stock)],
# featured, new, extra categories
_V_STD = [("Chiết 10ml", 450000, None, 20), ("Fullbox 100ml", 3200000, 3500000, 5)]
PRODUCTS = [
    ("Dior Sauvage EDP", "dior", "nam", "EDP", "Hương gỗ thơm", ("Cam Bergamot", "Tiêu Tứ Xuyên, Oải hương", "Ambroxan, Vani"),
     [("Chiết 10ml", 450000, None, 30), ("Fullbox 60ml", 2650000, 2900000, 8), ("Fullbox 100ml", 3350000, 3700000, 6)], True, False, ()),
    ("Dior Sauvage Elixir", "dior", "nam", "Parfum", "Hương gỗ cay", ("Quế, Nhục đậu khấu", "Oải hương", "Cam thảo, Gỗ đàn hương"),
     [("Chiết 10ml", 650000, None, 15), ("Fullbox 60ml", 3900000, None, 4)], True, True, ()),
    ("Dior Miss Dior Blooming Bouquet", "dior", "nu", "EDT", "Hương hoa cỏ", ("Quýt hồng", "Mẫu đơn, Hoa hồng", "Xạ hương trắng"),
     [("Chiết 10ml", 420000, None, 12), ("Fullbox 100ml", 3100000, 3400000, 3)], True, False, ()),
    ("Dior J'adore EDP", "dior", "nu", "EDP", "Hương hoa cỏ", ("Lê, Dưa lưới", "Hoa nhài, Hoa hồng", "Vani, Xạ hương"),
     _V_STD, False, False, ()),
    ("Chanel Bleu de Chanel EDP", "chanel", "nam", "EDP", "Hương gỗ thơm", ("Bưởi, Chanh", "Gừng, Hoa nhài", "Gỗ đàn hương, Hổ phách"),
     [("Chiết 10ml", 480000, None, 25), ("Fullbox 100ml", 3800000, 4100000, 4)], True, False, ()),
    ("Chanel Coco Mademoiselle EDP", "chanel", "nu", "EDP", "Hương hoắc hương", ("Cam, Bưởi", "Hoa hồng, Hoa nhài", "Hoắc hương, Vani"),
     [("Chiết 10ml", 470000, None, 18), ("Fullbox 100ml", 3700000, None, 5)], True, False, ()),
    ("Chanel Chance Eau Tendre EDT", "chanel", "nu", "EDT", "Hương hoa cỏ trái cây", ("Bưởi, Mộc qua", "Hoa nhài, Lục bình", "Xạ hương, Gỗ tuyết tùng"),
     _V_STD, False, True, ()),
    ("Chanel Allure Homme Sport", "chanel", "nam", "EDT", "Hương cam chanh", ("Cam, Gió biển", "Tiêu, Hoa cam", "Đậu Tonka, Vani"),
     _V_STD, False, False, ()),
    ("Tom Ford Oud Wood", "tom-ford", "unisex", "EDP", "Hương gỗ trầm", ("Gỗ hồng, Bạch đậu khấu", "Trầm hương, Gỗ đàn hương", "Đậu Tonka, Hổ phách"),
     [("Chiết 10ml", 890000, None, 10), ("Fullbox 50ml", 6200000, 6800000, 2)], True, False, ()),
    ("Tom Ford Lost Cherry", "tom-ford", "unisex", "EDP", "Hương hổ phách ngọt", ("Anh đào đen, Hạnh nhân", "Hoa hồng Thổ Nhĩ Kỳ", "Vani, Gỗ đàn hương"),
     [("Chiết 10ml", 990000, None, 8), ("Fullbox 50ml", 7900000, None, 2)], True, True, ()),
    ("Tom Ford Ombré Leather", "tom-ford", "nam", "EDP", "Hương da thuộc", ("Bạch đậu khấu", "Da thuộc, Hoa nhài", "Hổ phách, Rêu"),
     [("Chiết 10ml", 690000, None, 0), ("Fullbox 100ml", 4900000, 5300000, 0)], False, False, ()),
    ("Creed Aventus", "creed", "nam", "EDP", "Hương trái cây gỗ", ("Dứa, Lý chua đen", "Bạch dương, Hoắc hương", "Xạ hương, Rêu sồi"),
     [("Chiết 10ml", 1150000, None, 10), ("Fullbox 100ml", 8900000, 9500000, 3)], True, False, ()),
    ("Creed Silver Mountain Water", "creed", "unisex", "EDP", "Hương xanh", ("Cam Bergamot, Quýt", "Trà xanh, Lý chua đen", "Xạ hương, Gỗ đàn hương"),
     [("Chiết 10ml", 990000, None, 6), ("Fullbox 100ml", 7600000, None, 2)], False, False, ()),
    ("YSL Libre EDP", "yves-saint-laurent", "nu", "EDP", "Hương hoa cỏ phương Đông", ("Oải hương, Quýt", "Hoa cam, Hoa nhài", "Vani, Xạ hương"),
     [("Chiết 10ml", 450000, None, 20), ("Fullbox 90ml", 3300000, 3600000, 5)], True, True, ()),
    ("YSL Y EDP", "yves-saint-laurent", "nam", "EDP", "Hương thơm gỗ", ("Táo, Gừng", "Xô thơm, Phong lữ", "Đậu Tonka, Gỗ tuyết tùng"),
     _V_STD, False, False, ()),
    ("YSL Black Opium EDP", "yves-saint-laurent", "nu", "EDP", "Hương vani cà phê", ("Lê, Tiêu hồng", "Cà phê, Hoa nhài", "Vani, Hoắc hương"),
     _V_STD, True, False, ()),
    ("Armani Acqua di Giò Profondo", "giorgio-armani", "nam", "Parfum", "Hương biển", ("Cam Bergamot, Gió biển", "Hương thảo, Oải hương", "Hoắc hương, Hổ phách"),
     [("Chiết 10ml", 430000, None, 22), ("Fullbox 75ml", 2950000, 3200000, 6)], False, True, ()),
    ("Armani Sì Passione", "giorgio-armani", "nu", "EDP", "Hương trái cây hoa cỏ", ("Lê, Lý chua đen", "Hoa hồng, Hoa vòi voi", "Vani, Gỗ tuyết tùng"),
     _V_STD, False, False, ()),
    ("Jean Paul Gaultier Le Male Le Parfum", "jean-paul-gaultier", "nam", "EDP", "Hương phương Đông", ("Bạch đậu khấu", "Oải hương, Diên vĩ", "Vani, Gỗ"),
     [("Mini 7ml", 290000, None, 15), ("Chiết 10ml", 390000, None, 25), ("Fullbox 125ml", 2850000, 3100000, 7)], True, False, ()),
    ("Jean Paul Gaultier Scandal", "jean-paul-gaultier", "nu", "EDP", "Hương mật ong", ("Cam máu, Quýt", "Mật ong, Hoa nhài", "Sáp ong, Hoắc hương"),
     _V_STD, False, False, ()),
    ("Narciso Rodriguez For Her EDP", "narciso-rodriguez", "nu", "EDP", "Hương xạ hương hoa cỏ", ("Hoa hồng, Đào", "Xạ hương", "Hoắc hương, Gỗ đàn hương"),
     [("Chiết 10ml", 420000, None, 20), ("Fullbox 100ml", 2900000, 3200000, 6)], True, False, ()),
    ("Narciso Rodriguez Pure Musc", "narciso-rodriguez", "nu", "EDP", "Hương xạ hương", ("Hoa nhài", "Xạ hương, Hoa diên vĩ", "Hổ phách, Gỗ cashmere"),
     _V_STD, False, True, ()),
    ("MFK Baccarat Rouge 540 EDP", "maison-francis-kurkdjian", "unisex", "EDP", "Hương hổ phách hoa cỏ", ("Nghệ tây, Hoa nhài", "Gỗ hổ phách", "Nhựa thông, Gỗ tuyết tùng"),
     [("Chiết 10ml", 1250000, None, 12), ("Fullbox 70ml", 8200000, 8900000, 2)], True, False, ()),
    ("MFK Grand Soir", "maison-francis-kurkdjian", "unisex", "EDP", "Hương hổ phách", ("Hoa cam", "Hổ phách, Benzoin", "Đậu Tonka, Vani"),
     _V_STD, False, False, ()),
    ("Le Labo Santal 33", "le-labo", "unisex", "EDP", "Hương gỗ", ("Bạch đậu khấu, Diên vĩ", "Tím, Gỗ đàn hương", "Gỗ tuyết tùng, Da thuộc"),
     [("Chiết 10ml", 1050000, None, 9), ("Fullbox 100ml", 7900000, None, 2)], True, False, ()),
    ("Le Labo Another 13", "le-labo", "unisex", "EDP", "Hương xạ hương", ("Lê, Chanh", "Hoa nhài, Rêu", "Ambroxan, Xạ hương"),
     _V_STD, False, True, ()),
    ("Versace Eros EDT", "versace", "nam", "EDT", "Hương thơm phương Đông", ("Bạc hà, Táo xanh", "Đậu Tonka, Phong lữ", "Vani, Gỗ tuyết tùng"),
     [("Chiết 10ml", 320000, None, 30), ("Fullbox 100ml", 1950000, 2300000, 10)], False, False, ()),
    ("Versace Bright Crystal", "versace", "nu", "EDT", "Hương hoa cỏ trái cây", ("Lựu, Yuzu", "Mẫu đơn, Hoa sen", "Xạ hương, Gỗ gụ"),
     _V_STD, False, False, ()),
    ("Gucci Bloom EDP", "gucci", "nu", "EDP", "Hương hoa trắng", ("Hoa nhài", "Hoa huệ", "Rangoon creeper"),
     _V_STD, False, False, ()),
    ("Gucci Guilty Pour Homme EDP", "gucci", "nam", "EDP", "Hương thơm gỗ", ("Hoa hồng, Ớt", "Hoa cam, Oải hương", "Hoắc hương, Gỗ tuyết tùng"),
     _V_STD, False, True, ()),
    ("Gift Set Dior Sauvage (EDT 100ml + 10ml)", "dior", "nam", "EDT", "Hương gỗ thơm", ("Cam Bergamot", "Tiêu", "Ambroxan"),
     [("Hộp quà", 3450000, 3900000, 4)], False, True, ("gift-set",)),
    ("Gift Set YSL Libre (EDP 50ml + Son)", "yves-saint-laurent", "nu", "EDP", "Hương hoa cỏ", ("Oải hương", "Hoa cam", "Vani"),
     [("Hộp quà", 3150000, 3500000, 3)], False, True, ("gift-set",)),
]

_PALETTES = [("#1f2a44", "#c9a227"), ("#6b1d2a", "#f3d9a4"), ("#14453d", "#e8d8b0"), ("#2b2b2b", "#d4af37"),
             ("#4a3060", "#f0d6ff"), ("#8a5a2b", "#fff1dc"), ("#103a5c", "#bfe3ff"), ("#5c1a3c", "#ffd1e6")]


def _palette(key: str):
    n = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:6], 16)
    return _PALETTES[n % len(_PALETTES)], n


def bottle_svg(title: str, brand: str, key: str) -> bytes:
    (glass, label), n = _palette(key)
    shape = n % 3
    body = {0: '<rect x="130" y="190" width="240" height="250" rx="26"/>',
            1: '<path d="M150 190h200l26 60v170a24 24 0 0 1-24 24H148a24 24 0 0 1-24-24V250z"/>',
            2: '<ellipse cx="250" cy="320" rx="130" ry="128"/>'}[shape]
    t = escape(title[:26])
    b = escape(brand.upper()[:22])
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="500" height="500">'
            '<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="%s"/><stop offset=".55" stop-color="%s" stop-opacity=".82"/>'
            '<stop offset="1" stop-color="%s"/></linearGradient></defs>'
            '<rect width="500" height="500" fill="#f7f4ef"/><ellipse cx="250" cy="452" rx="150" ry="14" fill="#000" opacity=".08"/>'
            '<rect x="215" y="96" width="70" height="34" rx="6" fill="%s"/><rect x="200" y="126" width="100" height="70" rx="10" fill="#2a2a2a"/>'
            '<g fill="url(#g)">%s</g><rect x="175" y="285" width="150" height="70" rx="6" fill="%s"/>'
            '<text x="250" y="315" font-family="Georgia,serif" font-size="17" text-anchor="middle" fill="#222">%s</text>'
            '<text x="250" y="339" font-family="Arial,sans-serif" font-size="11" letter-spacing="1" text-anchor="middle" fill="#555">%s</text>'
            '</svg>' % (glass, glass, glass, label, body, label, b, t)).encode("utf-8")


def banner_svg(title: str, sub: str, key: str, w=1600, hgt=600) -> bytes:
    (c1, c2), _n = _palette(key)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">'
            '<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="%s"/><stop offset="1" stop-color="#111"/></linearGradient></defs>'
            '<rect width="100%%" height="100%%" fill="url(#b)"/>'
            '<circle cx="%d" cy="%d" r="%d" fill="%s" opacity=".18"/><circle cx="%d" cy="%d" r="%d" fill="%s" opacity=".12"/>'
            '<text x="%d" y="%d" font-family="Georgia,serif" font-size="%d" fill="#fff">%s</text>'
            '<text x="%d" y="%d" font-family="Arial,sans-serif" font-size="%d" letter-spacing="3" fill="%s">%s</text></svg>'
            % (w, hgt, w, hgt, c1, int(w * .78), int(hgt * .5), int(hgt * .45), c2, int(w * .9), int(hgt * .2), int(hgt * .3), c2,
               int(w * .07), int(hgt * .48), int(hgt * .13), escape(title), int(w * .07), int(hgt * .62), int(hgt * .045), c2,
               escape(sub.upper()))).encode("utf-8")


def raw_tables(count: int = 0) -> dict:
    """Rows as they would come from Supabase (only active rows matter; ids are stable)."""
    brands = [{"id": i + 1, "slug": s, "name": n, "logo": None, "description": "Nước hoa %s chính hãng, đủ size từ chiết 10ml đến fullbox." % n,
               "sort": i, "is_active": True} for i, (s, n) in enumerate(BRANDS)]
    bid = {b["slug"]: b["id"] for b in brands}
    cats = [{"id": i + 1, "slug": s, "name": n, "parent_id": None, "description": d, "image": None, "sort": i, "is_active": True}
            for i, (s, n, d) in enumerate(CATEGORIES)]
    cid = {c["slug"]: c["id"] for c in cats}
    gender_cat = {"nam": "nuoc-hoa-nam", "nu": "nuoc-hoa-nu", "unisex": "nuoc-hoa-unisex"}

    rows = list(PRODUCTS)
    base_n = len(rows)
    while count and len(rows) < count:
        src = rows[len(rows) % base_n]
        k = len(rows) // base_n + 1
        rows.append((src[0] + " (Bản %d)" % k,) + src[1:7] + (False, False) + src[9:])

    products, pcs, variants = [], [], []
    from ..util import slugify
    for i, (name, brand, gender, conc, family, notes, vs, featured, new, extra) in enumerate(rows):
        pid = i + 1
        slug = slugify(name)
        img = "sample/%s.svg" % slug
        products.append({
            "id": pid, "slug": slug, "name": name, "brand_id": bid[brand], "gender": gender, "concentration": conc,
            "scent_family": family, "notes": {"top": notes[0], "middle": notes[1], "base": notes[2]},
            "short_desc": "%s – %s %s, %s. Hàng chính hãng, đủ bill." % (name, family.lower(), conc, {"nam": "dành cho nam", "nu": "dành cho nữ"}.get(gender, "unisex")),
            "description": "<p><strong>%s</strong> mang %s cuốn hút, lưu hương 6–8 tiếng, toả hương gần.</p>"
                           "<p>Phù hợp đi làm, đi chơi và các buổi hẹn. Shop cam kết hàng chính hãng 100%%, "
                           "hỗ trợ kiểm tra hàng trước khi thanh toán.</p>" % (escape(name), family.lower()),
            "images": [{"path": img, "thumb": img, "alt": name}],
            "status": "active", "is_featured": featured, "is_new": new, "sort": i,
            "seo_title": None, "seo_desc": None, "created_at": "2026-12-%02dT10:00:00+07:00" % (1 + i % 18),
        })
        pcs.append({"product_id": pid, "category_id": cid[gender_cat[gender]]})
        for e in extra:
            pcs.append({"product_id": pid, "category_id": cid[e]})
        if any(v[0].startswith(("Chiết", "Mini")) for v in vs):
            pcs.append({"product_id": pid, "category_id": cid["nuoc-hoa-mini"]})
        for j, (vn, price, compare, stock) in enumerate(vs):
            variants.append({"id": len(variants) + 1, "product_id": pid, "name": vn, "sku": "%s-%d" % (slug[:20], j + 1),
                             "price": price, "compare_price": compare, "stock": stock, "sort": j, "is_active": True})

    menus = []

    def menu(label, url, parent=None):
        menus.append({"id": len(menus) + 1, "menu": "main", "parent_id": parent, "label": label, "url": url,
                      "sort": len(menus), "is_active": True})
        return len(menus)

    menu("Nước hoa Nam", "/danh-muc/nuoc-hoa-nam/")
    menu("Nước hoa Nữ", "/danh-muc/nuoc-hoa-nu/")
    menu("Unisex", "/danh-muc/nuoc-hoa-unisex/")
    th = menu("Thương hiệu", "/thuong-hieu/")
    for s, n in BRANDS[:8]:
        menu(n, "/thuong-hieu/%s/" % s, th)
    menu("Xem tất cả thương hiệu", "/thuong-hieu/", th)
    menu("Nước hoa Mini", "/danh-muc/nuoc-hoa-mini/")
    menu("Gift Set", "/danh-muc/gift-set/")
    menu("Hot Deals", "/cua-hang/?sale=1")
    for label, url in (("Cửa hàng", "/cua-hang/"), ("Tra cứu đơn hàng", "/tra-cuu-don/"), ("Tài khoản", "/tai-khoan/"),
                       ("Giỏ hàng", "/gio-hang/")):
        menus.append({"id": len(menus) + 1, "menu": "footer", "parent_id": None, "label": label, "url": url,
                      "sort": len(menus), "is_active": True})

    banners = [
        {"id": 1, "position": "home_hero", "image": "sample/banner-1.svg", "image_mobile": "sample/banner-1-m.svg", "link": "/danh-muc/nuoc-hoa-nam/",
         "title": "Mùa lễ hội – giảm đến 15%", "sort": 0, "is_active": True},
        {"id": 2, "position": "home_hero", "image": "sample/banner-2.svg", "image_mobile": "sample/banner-2-m.svg", "link": "/danh-muc/nuoc-hoa-mini/",
         "title": "Chiết 10ml – thử trước, mua sau", "sort": 1, "is_active": True},
    ]
    settings = [
        {"key": "shop_name", "value": SHOP_NAME},
        {"key": "tagline", "value": "Nước hoa chính hãng 100%"},
        {"key": "hotline", "value": "0900 000 000"},
        {"key": "zalo", "value": "0900000000"},
        {"key": "email", "value": ""},
        {"key": "address", "value": "Địa chỉ cửa hàng (sửa trong Cài đặt)"},
        {"key": "shipping_fee", "value": 30000},
        {"key": "free_ship_from", "value": 1000000},
        {"key": "footer_html", "value": ""},
    ]
    return {"settings": settings, "brands": brands, "categories": cats, "products": products,
            "product_categories": pcs, "variants": variants, "menus": menus, "banners": banners}


def image_bytes(path: str, tables: dict) -> bytes:
    """Placeholder for a sample image path (None when the path is not a sample image)."""
    if not path.startswith("sample/") or not path.endswith(".svg"):
        return None
    key = path[len("sample/"):-4]
    if key.startswith("banner-"):
        n = key.split("-")[1]
        b = {"1": ("Mùa lễ hội – giảm đến 15%", "Nước hoa chính hãng · Freeship đơn từ 1 triệu"),
             "2": ("Chiết 10ml – thử trước", "Hơn 300 mùi hương · Giao toàn quốc")}.get(n, ("N.H Perfume", "Nước hoa chính hãng"))
        if key.endswith("-m"):      # mobile version: 4:3, shorter lines
            return banner_svg(b[0].split(" – ")[0], b[0].split(" – ")[-1], "banner-" + n, 800, 600)
        return banner_svg(b[0], b[1], key)
    brands = {b["id"]: b["name"] for b in tables["brands"]}
    for p in tables["products"]:
        if p["slug"] == key:
            return bottle_svg(p["name"].split(" (Bản")[0], brands.get(p["brand_id"], ""), key)
    return None
