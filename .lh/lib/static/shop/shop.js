/* LandingHub Shop — storefront behaviour (docs/SHOP_DESIGN.md §4).
   S2: menu, slider, listing filters / sort / search / paging, product variants & gallery.
   S3: cart (localStorage), live price / stock from Supabase, COD checkout (place_order), order lookup,
       404.html draws products added after the last build. Without Supabase (sample data) the shop runs in
       demo mode: orders stay in this browser only.
   S5: customer accounts on /tai-khoan/ (sign up / in, my orders, profile, password, reset by e-mail link),
       checkout fills in the profile and the order is linked to the account; orders placed on this device are claimed. */
(function () {
  "use strict";
  var CFG = window.SHOP || {};
  var SB = CFG.sb && window.ShopSB ? window.ShopSB.create(CFG.sb.url, CFG.sb.key) : null;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var STATUS = { "new": "Chờ xác nhận", confirmed: "Đã xác nhận", shipping: "Đang giao", done: "Giao thành công",
                 returned: "Hoàn hàng", cancelled: "Đã huỷ" };

  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "₫"; }
  function fold(s) {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d")
      .toLowerCase().replace(/\s+/g, " ").trim();
  }
  function h(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function url(rel) { return (CFG.base || "/") + String(rel || "").replace(/^\//, ""); }
  function imgUrl(path) {
    if (!path) return "";
    if (/^(https?:)?\/\//.test(path) || path.charAt(0) === "/") return path;
    return SB ? SB.storage.url(path) : (CFG.img || url("img/")) + path;
  }
  function dateVi(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return p(d.getHours()) + ":" + p(d.getMinutes()) + " " + p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
  }
  function normPhone(p) {
    var d = String(p || "").replace(/\D/g, "");
    if (/^84\d{9}$/.test(d)) d = "0" + d.slice(2);
    return /^0[35789]\d{8}$/.test(d) ? d : "";
  }
  function local(key, val) {
    key = "shop:" + (CFG.base || "/") + ":" + key;
    try {
      if (val === undefined) return JSON.parse(localStorage.getItem(key) || "null");
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* private mode / storage full */ }
    return val;
  }
  var toastTimer;
  function toast(msg, link) {
    var t = $("[data-toast]");
    if (!t) return;
    t.innerHTML = h(msg) + (link ? ' <a class="toast-link" href="' + h(link[1]) + '">' + h(link[0]) + "</a>" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, link ? 5000 : 3200);
  }
  function track(name, data) {
    try {
      if (window.fbq) window.fbq("track", name, data);
      if (window.gtag) window.gtag("event", { AddToCart: "add_to_cart", InitiateCheckout: "begin_checkout", Purchase: "purchase" }[name] || name,
                                   { value: data.value, currency: "VND", transaction_id: data.order_id });
      if (window.ttq) window.ttq.track(name === "Purchase" ? "CompletePayment" : name, { value: data.value, currency: "VND" });
    } catch (e) { /* tracking must never break the shop */ }
  }

  /* ---------------------------------------------------------------- cart */
  var Cart = {
    items: function () { return local("cart") || []; },
    save: function (items) { local("cart", items); Cart.badge(); },
    count: function () { return Cart.items().reduce(function (n, i) { return n + i.qty; }, 0); },
    add: function (item, qty) {
      var items = Cart.items(), cur = null;
      items.forEach(function (i) { if (i.vid === item.vid) cur = i; });
      var max = item.stock == null ? 20 : Math.min(20, item.stock);
      if (cur) { cur.qty = Math.min(max, cur.qty + qty); cur.price = item.price; cur.stock = item.stock; }
      else { item.qty = Math.min(max, qty); items.push(item); }
      Cart.save(items);
    },
    badge: function () {
      var n = Cart.count();
      $$("[data-cart-count]").forEach(function (b) { b.textContent = n > 99 ? "99+" : n; b.hidden = !n; });
    },
    totals: function (items) {
      var sub = items.reduce(function (s, i) { return s + i.price * i.qty; }, 0);
      var ship = CFG.ship || {};
      var fee = !items.length ? 0 : ship.freeFrom && sub >= ship.freeFrom ? 0 : ship.fee || 0;
      return { sub: sub, fee: fee, total: sub + fee };
    },
    /** Re-read price / stock from Supabase; drop what is no longer sold. → list of change notes */
    refresh: function () {
      var items = Cart.items();
      if (!SB || !items.length) return Promise.resolve([]);
      return SB.from("variants").select("id,product_id,name,price,compare_price,stock")
        .in("id", items.map(function (i) { return i.vid; })).then(function (rows) {
          var byId = {}, notes = [];
          rows.forEach(function (r) { byId[r.id] = r; });
          var keep = items.filter(function (i) {
            var r = byId[i.vid];
            if (!r || r.stock === 0) { notes.push(i.name + " (" + i.variant + ") đã hết hàng / ngừng bán — đã bỏ khỏi giỏ"); return false; }
            if (r.price !== i.price) notes.push(i.name + " (" + i.variant + ") đổi giá: " + money(i.price) + " → " + money(r.price));
            if (r.stock != null && i.qty > r.stock) { notes.push(i.name + " (" + i.variant + ") chỉ còn " + r.stock + " sản phẩm"); i.qty = r.stock; }
            i.price = r.price; i.compare = r.compare_price; i.stock = r.stock; i.variant = r.name;
            return true;
          });
          Cart.save(keep);
          return notes;
        }, function () { return []; });   // offline: keep the cart as is, the server re-checks at checkout
    },
  };

  /* ---------------------------------------------------------------- menu */
  function initNav() {
    var body = document.body;
    $$("[data-nav-open]").forEach(function (b) { b.addEventListener("click", function () { body.classList.add("nav-open"); }); });
    $$("[data-nav-close]").forEach(function (b) {
      b.addEventListener("click", function () { body.classList.remove("nav-open"); body.classList.remove("filters-open"); });
    });
    $$(".sub-toggle").forEach(function (b) {
      b.addEventListener("click", function () { b.parentNode.classList.toggle("open"); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { body.classList.remove("nav-open"); body.classList.remove("filters-open"); }
    });
  }

  /* -------------------------------------------------------------- slider */
  function initSlider() {
    var root = $("[data-slider]");
    if (!root) return;
    var track = $("[data-slides]", root), dots = $("[data-dots]", root);
    var n = track.children.length;
    if (n < 2 || !dots) return;
    for (var i = 0; i < n; i++) {
      var d = document.createElement("button");
      d.type = "button";
      d.setAttribute("aria-label", "Banner " + (i + 1));
      d.addEventListener("click", go.bind(null, i));
      dots.appendChild(d);
    }
    function cur() { return Math.round(track.scrollLeft / track.clientWidth); }
    function go(i) { track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" }); }
    function mark() { $$("button", dots).forEach(function (b, i) { b.classList.toggle("on", i === cur()); }); }
    track.addEventListener("scroll", function () { window.requestAnimationFrame(mark); }, { passive: true });
    mark();
    var timer = setInterval(function () { if (!document.hidden) go((cur() + 1) % n); }, 5000);
    root.addEventListener("pointerdown", function () { clearInterval(timer); }, { once: true });
  }

  /* ------------------------------------------------------------- listing */
  function initListing(root) {
    var grid = $(".grid", root);
    var cards = $$(".card", grid);
    var sortSel = $("[data-sort]", root), more = $("[data-more]", root), count = $("[data-count]", root);
    var empty = $("[data-empty]", root), note = $("[data-search-note]", root);
    var per = CFG.perPage || 24, shown = per;
    var params = new URLSearchParams(location.search);
    var q = fold(params.get("q") || "");

    if (params.get("q")) $$(".search input[name=q]").forEach(function (i) { i.value = params.get("q"); });
    if (params.get("sale")) check("sale", "1");
    if (params.get("brand")) params.get("brand").split(",").forEach(function (b) { check("brand", b); });
    if (params.get("gender")) check("gender", params.get("gender"));
    if (params.get("sort") && sortSel) sortSel.value = params.get("sort");

    function check(key, val) {
      $$('input[data-f="' + key + '"]', root).forEach(function (i) { if (i.value === val) i.checked = true; });
    }
    function selected() {
      var f = {};
      $$("input[data-f]:checked", root).forEach(function (i) { (f[i.dataset.f] = f[i.dataset.f] || []).push(i.value); });
      return f;
    }
    function match(c, f) {
      var d = c.dataset;
      if (q && q.split(" ").some(function (w) { return d.name.indexOf(w) < 0; })) return false;
      if (f.gender && f.gender.indexOf(d.gender) < 0) return false;
      if (f.brand && f.brand.indexOf(d.brand) < 0) return false;
      if (f.conc && f.conc.indexOf(d.conc) < 0) return false;
      if (f.sale && !d.sale) return false;
      if (f.stock && !d.stock) return false;
      if (f.price) {
        var p = d.price === "" ? -1 : +d.price;
        if (!f.price.some(function (r) { var a = r.split("-"); return p >= +a[0] && (a[1] === "" || p < +a[1]); })) return false;
      }
      return true;
    }
    function sorter(mode) {
      // products without a price ("Liên hệ") always go last
      var byPrice = function (dir) {
        return function (a, b) {
          var x = a.dataset.price, y = b.dataset.price;
          if (x === "" || y === "") return (x === "") - (y === "");
          return dir * (+x - +y);
        };
      };
      if (mode === "price-asc") return byPrice(1);
      if (mode === "price-desc") return byPrice(-1);
      if (mode === "name") return function (a, b) { return $(".card-name", a).textContent.localeCompare($(".card-name", b).textContent, "vi"); };
      if (mode === "new") return function (a, b) { return (b.dataset.new ? 1 : 0) - (a.dataset.new ? 1 : 0) || (b.dataset.date > a.dataset.date ? 1 : b.dataset.date < a.dataset.date ? -1 : 0); };
      return function (a, b) { return +a.dataset.i - +b.dataset.i; };
    }
    function apply(resetPage) {
      if (resetPage) shown = per;
      var f = selected();
      var list = cards.filter(function (c) { return match(c, f); }).sort(sorter(sortSel ? sortSel.value : ""));
      cards.forEach(function (c) { c.hidden = true; });
      list.forEach(function (c, i) { grid.appendChild(c); c.hidden = i >= shown; });
      count.textContent = list.length + " sản phẩm";
      empty.hidden = list.length > 0;
      more.hidden = list.length <= shown;
      if (more && !more.hidden) more.textContent = "Xem thêm " + Math.min(per, list.length - shown) + " sản phẩm";
      if (note) {
        note.hidden = !q;
        if (q) note.textContent = 'Kết quả tìm kiếm cho "' + params.get("q") + '": ' + list.length + " sản phẩm";
      }
    }
    root.addEventListener("change", function (e) { if (e.target.matches("input[data-f], [data-sort]")) apply(true); });
    more.addEventListener("click", function () { shown += per; apply(false); });
    $$("[data-clear]", root).forEach(function (b) {
      b.addEventListener("click", function () {
        $$("input[data-f]", root).forEach(function (i) { i.checked = false; });
        if (q) { q = ""; history.replaceState(null, "", location.pathname); $$(".search input[name=q]").forEach(function (i) { i.value = ""; }); }
        apply(true);
      });
    });
    $$("[data-filters-open]", root).forEach(function (b) { b.addEventListener("click", function () { document.body.classList.add("filters-open"); }); });
    $$("[data-filters-close]", root).forEach(function (b) { b.addEventListener("click", function () { document.body.classList.remove("filters-open"); }); });
    apply(true);
  }

  /* ------------------------------------------------------------- product */
  function variantOptions(vs, selId) {
    var sel = null;
    vs.forEach(function (v) { if (v.id === selId && v.stock !== 0) sel = v; });
    if (!sel) vs.forEach(function (v) { if (!sel && v.stock !== 0) sel = v; });
    return vs.map(function (v) {
      var out = v.stock === 0;
      return '<label class="vopt' + (out ? " out" : "") + '"><input type="radio" name="variant" value="' + v.id + '" data-price="' + v.price +
        '" data-compare="' + (v.compare_price || "") + '" data-stock="' + (v.stock == null ? "" : v.stock) + '"' +
        (v === sel ? " checked" : "") + (out ? " disabled" : "") + "><span>" + h(v.name) + "</span></label>";
    }).join("");
  }

  function initProduct() {
    var box = $("[data-price-box]");
    var gal = $("[data-gallery]");
    var dataEl = $("#product-data");
    var pd = dataEl ? JSON.parse(dataEl.textContent) : null;
    if (gal) {
      var main = $("[data-main-img]", gal);
      $$("[data-thumb]", gal).forEach(function (b) {
        b.addEventListener("click", function () {
          main.src = b.dataset.thumb;
          $$("[data-thumb]", gal).forEach(function (x) { x.classList.toggle("on", x === b); });
        });
      });
    }
    if (!box || !pd) return;
    var msg = $("[data-stock-msg]");
    var qty = $("[data-qty-input]");
    var buttons = $$("[data-add-cart], [data-buy-now]");
    function current() { return $('input[name="variant"]:checked:not(:disabled)'); }
    function update() {
      var r = current();
      buttons.forEach(function (b) { b.disabled = !r; });
      if (!r) { msg.textContent = "Tạm hết hàng"; msg.classList.add("out"); return; }
      var price = +r.dataset.price, old = +(r.dataset.compare || 0), stock = r.dataset.stock;
      $("[data-now]", box).textContent = money(price);
      var off = old > price ? Math.round((old - price) * 100 / old) : 0;
      $("[data-old]", box).hidden = !off;
      $("[data-old]", box).textContent = off ? money(old) : "";
      $("[data-off]", box).hidden = !off;
      $("[data-off]", box).textContent = "-" + off + "%";
      var left = stock === "" ? null : +stock;
      msg.classList.toggle("out", left === 0);
      msg.textContent = left === 0 ? "Tạm hết hàng" : left !== null && left <= 5 ? "Chỉ còn " + left + " sản phẩm" : "Còn hàng";
      if (qty) {
        qty.max = left === null ? 20 : Math.max(1, Math.min(20, left));
        if (+qty.value > +qty.max) qty.value = qty.max;
      }
    }
    document.addEventListener("change", function (e) { if (e.target.name === "variant") update(); });
    $$("[data-qty]").forEach(function (b) {
      b.addEventListener("click", function () {
        qty.value = Math.max(1, Math.min(+qty.max || 20, (+qty.value || 1) + +b.dataset.qty));
      });
    });
    function add() {
      var r = current();
      if (!r) return false;
      var v = null;
      pd.variants.forEach(function (x) { if (x.id === +r.value) v = x; });
      var n = Math.max(1, Math.min(+qty.max || 20, +qty.value || 1));
      Cart.add({ vid: +r.value, pid: pd.id, slug: pd.slug, name: pd.name, brand: pd.brand, variant: v ? v.name : "",
                 price: +r.dataset.price, compare: +(r.dataset.compare || 0) || null,
                 stock: r.dataset.stock === "" ? null : +r.dataset.stock, image: pd.image }, n);
      track("AddToCart", { value: +r.dataset.price * n, content_ids: [String(r.value)], content_name: pd.name, content_type: "product" });
      return true;
    }
    $$("[data-add-cart]").forEach(function (b) {
      b.addEventListener("click", function () { if (add()) toast("Đã thêm vào giỏ hàng.", ["Xem giỏ →", url("gio-hang/")]); });
    });
    $$("[data-buy-now]").forEach(function (b) {
      b.addEventListener("click", function () { if (add()) location.href = url("thanh-toan/"); });
    });
    update();

    // live price / stock (admin may have changed them after the last build)
    if (SB) {
      SB.from("variants").select("id,name,price,compare_price,stock,sort").eq("product_id", pd.id).order("sort").order("id")
        .then(function (vs) {
          var wrap = $(".pd-variants");
          if (!wrap) return;
          var cur = current();
          if (!vs.length) {
            wrap.innerHTML = "";
            msg.textContent = "Sản phẩm tạm ngừng bán";
            msg.classList.add("out");
            buttons.forEach(function (b) { b.disabled = true; });
            return;
          }
          pd.variants = vs.map(function (v) { return { id: v.id, name: v.name, price: v.price, compare: v.compare_price, stock: v.stock }; });
          wrap.innerHTML = variantOptions(vs, cur ? +cur.value : null);
          update();
        }, function () { /* offline → keep built prices */ });
    }
  }

  /* --------------------------------------------------------------- cart page */
  function cartView(el) {
    function draw(notes) {
      var items = Cart.items();
      if (!items.length) {
        el.innerHTML = '<div class="empty-box"><p>Giỏ hàng đang trống.</p><a class="btn btn-dark" href="' + h(url("cua-hang/")) + '">Tiếp tục mua sắm</a></div>';
        return;
      }
      var t = Cart.totals(items), ship = CFG.ship || {};
      el.innerHTML =
        (notes && notes.length ? '<div class="alert">' + notes.map(h).join("<br>") + "</div>" : "") +
        '<div class="cart-grid"><div class="cart-list">' + items.map(function (i) {
          var max = i.stock == null ? 20 : Math.min(20, i.stock);
          return '<div class="cart-item" data-vid="' + i.vid + '"><a class="ci-img" href="' + h(url("san-pham/" + i.slug + "/")) + '">' +
            (i.image ? '<img src="' + h(i.image) + '" alt="" width="80" height="80">' : "") + "</a>" +
            '<div class="ci-info"><a class="ci-name" href="' + h(url("san-pham/" + i.slug + "/")) + '">' + h(i.name) + "</a>" +
            '<div class="muted">' + h(i.variant) + "</div>" +
            '<div class="ci-price">' + money(i.price) + (i.compare && i.compare > i.price ? ' <s class="old">' + money(i.compare) + "</s>" : "") + "</div></div>" +
            '<div class="ci-act"><div class="qty"><button type="button" data-step="-1" aria-label="Giảm">−</button>' +
            '<input type="number" min="1" max="' + max + '" value="' + i.qty + '" inputmode="numeric" aria-label="Số lượng" data-q>' +
            '<button type="button" data-step="1" aria-label="Tăng">+</button></div>' +
            '<strong class="ci-line">' + money(i.price * i.qty) + "</strong>" +
            '<button type="button" class="link" data-remove>Xoá</button></div></div>';
        }).join("") + "</div>" +
        '<aside class="summary"><h2>Tóm tắt đơn hàng</h2>' +
        '<div class="sum-row"><span>Tạm tính</span><span>' + money(t.sub) + "</span></div>" +
        '<div class="sum-row"><span>Phí giao hàng</span><span>' + (t.fee ? money(t.fee) : "Miễn phí") + "</span></div>" +
        (ship.freeFrom && t.fee ? '<p class="sum-note">Mua thêm ' + money(ship.freeFrom - t.sub) + " để được miễn phí giao hàng</p>" : "") +
        '<div class="sum-row sum-total"><span>Tổng cộng</span><span>' + money(t.total) + "</span></div>" +
        '<a class="btn btn-gold btn-block" href="' + h(url("thanh-toan/")) + '">Tiến hành đặt hàng</a>' +
        '<a class="btn btn-line btn-block" href="' + h(url("cua-hang/")) + '">Tiếp tục mua sắm</a>' +
        '<p class="sum-note">Thanh toán khi nhận hàng (COD) – được kiểm tra hàng trước khi trả tiền.</p></aside></div>';
    }
    function setQty(vid, q) {
      var items = Cart.items();
      items.forEach(function (i) {
        if (i.vid === vid) i.qty = Math.max(1, Math.min(i.stock == null ? 20 : Math.min(20, i.stock), q || 1));
      });
      Cart.save(items);
      draw();
    }
    el.addEventListener("click", function (e) {
      var row = e.target.closest("[data-vid]");
      if (!row) return;
      var vid = +row.dataset.vid;
      if (e.target.matches("[data-remove]")) { Cart.save(Cart.items().filter(function (i) { return i.vid !== vid; })); draw(); }
      if (e.target.matches("[data-step]")) setQty(vid, +$("[data-q]", row).value + +e.target.dataset.step);
    });
    el.addEventListener("change", function (e) {
      var row = e.target.closest("[data-vid]");
      if (row && e.target.matches("[data-q]")) setQty(+row.dataset.vid, +e.target.value);
    });
    draw();
    Cart.refresh().then(function (notes) { if (notes.length) draw(notes); });
  }

  /* ----------------------------------------------------------- checkout */
  function demoNote() {
    return CFG.demo ? '<div class="alert">Đang chạy bằng <b>dữ liệu mẫu</b>: đơn chỉ lưu trên trình duyệt này, shop không nhận được. ' +
      "Kết nối Supabase trong LandingHub (Cài đặt shop) để nhận đơn thật.</div>" : "";
  }

  function placeOrder(customer, items, note) {
    var meta = local("utm") || {};
    meta.page = location.pathname;
    meta.ua = navigator.userAgent.slice(0, 200);
    if (document.referrer) meta.referrer = document.referrer.slice(0, 300);
    var lines = items.map(function (i) { return { variant_id: i.vid, qty: i.qty }; });
    if (SB) return SB.rpc("place_order", { customer: customer, items: lines, note: note || null, meta: meta });
    if (!CFG.demo) return Promise.reject(new Error("Shop chưa kết nối máy chủ đặt hàng. Vui lòng gọi hotline."));
    // demo: same totals as place_order, kept in this browser only
    var t = Cart.totals(items), now = new Date();
    var code = "DEMO" + String(now.getTime()).slice(-6);
    var demo = local("demo-orders") || [];
    demo.unshift({ code: code, status: "new", created_at: now.toISOString(), customer_name: customer.name, phone: normPhone(customer.phone),
                   address: customer.address, note: note, items_total: t.sub, shipping_fee: t.fee, discount: 0, total: t.total,
                   items: items.map(function (i) { return { product_name: i.name, variant_name: i.variant, image: i.image, price: i.price, qty: i.qty, line_total: i.price * i.qty }; }),
                   events: [{ status: "new", at: now.toISOString() }] });
    local("demo-orders", demo.slice(0, 20));
    return Promise.resolve({ code: code, items_total: t.sub, shipping_fee: t.fee, total: t.total });
  }

  function checkoutView(el) {
    var me = local("customer") || {};
    var signedIn = !!(SB && SB.auth.session());
    function summary(items) {
      var t = Cart.totals(items);
      return "<h2>Đơn hàng (" + items.reduce(function (n, i) { return n + i.qty; }, 0) + " sản phẩm)</h2>" +
        '<div class="co-items">' + items.map(function (i) {
          return '<div class="co-item">' + (i.image ? '<img src="' + h(i.image) + '" alt="" width="56" height="56">' : "<span></span>") +
            "<div><div>" + h(i.name) + '</div><small class="muted">' + h(i.variant) + " × " + i.qty + "</small></div><strong>" + money(i.price * i.qty) + "</strong></div>";
        }).join("") + "</div>" +
        '<div class="sum-row"><span>Tạm tính</span><span>' + money(t.sub) + "</span></div>" +
        '<div class="sum-row"><span>Phí giao hàng</span><span>' + (t.fee ? money(t.fee) : "Miễn phí") + "</span></div>" +
        '<div class="sum-row sum-total"><span>Tổng thanh toán</span><span>' + money(t.total) + "</span></div>" +
        '<a class="link" href="' + h(url("gio-hang/")) + '">Sửa giỏ hàng</a>';
    }
    function draw(notes) {
      var items = Cart.items();
      if (!items.length) {
        el.innerHTML = '<div class="empty-box"><p>Giỏ hàng đang trống.</p><a class="btn btn-dark" href="' + h(url("cua-hang/")) + '">Chọn sản phẩm</a></div>';
        return;
      }
      el.innerHTML = demoNote() + (notes && notes.length ? '<div class="alert">' + notes.map(h).join("<br>") + "</div>" : "") +
        '<div class="cart-grid"><form class="co-form" novalidate>' +
        "<h2>Thông tin nhận hàng</h2>" +
        (SB ? '<p class="co-acc muted small">' + (signedIn ? "Đơn sẽ lưu vào tài khoản <b>" + h((SB.auth.user() || {}).email) + "</b>."
          : 'Đã có tài khoản? <a href="' + h(url("tai-khoan/?next=thanh-toan/")) + '">Đăng nhập</a> để điền nhanh và theo dõi đơn.') + "</p>" : "") +
        '<label class="fld"><span>Họ và tên *</span><input name="name" autocomplete="name" required maxlength="100" value="' + h(me.name || "") + '"></label>' +
        '<label class="fld"><span>Số điện thoại *</span><input name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" value="' + h(me.phone || "") + '"></label>' +
        '<label class="fld"><span>Địa chỉ nhận hàng *</span><textarea name="address" rows="2" autocomplete="street-address" required maxlength="300" ' +
        'placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố">' + h(me.address || "") + "</textarea></label>" +
        '<label class="fld"><span>Email (không bắt buộc)</span><input name="email" type="email" autocomplete="email" maxlength="120" value="' + h(me.email || "") + '"></label>' +
        '<label class="fld"><span>Ghi chú</span><textarea name="note" rows="2" maxlength="1000" placeholder="Giờ nhận hàng, gói quà…"></textarea></label>' +
        '<div class="pay"><label class="pay-opt"><input type="radio" name="pay" value="cod" checked> <span><b>Thanh toán khi nhận hàng (COD)</b>' +
        "<small>Được kiểm tra hàng trước khi thanh toán</small></span></label></div>" +
        '<p class="form-err" data-err hidden></p>' +
        '<button class="btn btn-gold btn-block" type="submit">Đặt hàng</button>' +
        '<p class="sum-note">Shop sẽ gọi điện xác nhận trước khi giao.' + (CFG.hotline ? " Cần hỗ trợ: " + h(CFG.hotline) : "") + "</p>" +
        '</form><aside class="summary">' + summary(items) + "</aside></div>";
      var form = $("form", el), err = $("[data-err]", el);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var f = form.elements;
        var customer = { name: f.name.value.trim(), phone: f.phone.value.trim(), address: f.address.value.trim(), email: f.email.value.trim() };
        var bad = customer.name.length < 2 ? [f.name, "Vui lòng nhập họ tên"]
          : !normPhone(customer.phone) ? [f.phone, "Số điện thoại không hợp lệ (vd 0912 345 678)"]
          : customer.address.length < 5 ? [f.address, "Vui lòng nhập địa chỉ nhận hàng đầy đủ"] : null;
        if (bad) { err.textContent = bad[1]; err.hidden = false; bad[0].focus(); return; }
        err.hidden = true;
        var btn = $("button[type=submit]", form);
        btn.disabled = true;
        btn.textContent = "Đang gửi đơn…";
        local("customer", customer);
        var items = Cart.items();
        placeOrder(customer, items, f.note.value.trim()).then(function (r) {
          var mine = local("orders") || [];
          mine.unshift({ code: r.code, phone: normPhone(customer.phone), total: r.total, at: new Date().toISOString() });
          local("orders", mine.slice(0, 20));
          Cart.save([]);
          track("Purchase", { value: r.total, order_id: r.code, num_items: items.length, content_type: "product",
                              content_ids: items.map(function (i) { return String(i.vid); }) });
          thanks(r, customer);
        }, function (e2) {
          err.textContent = e2.message || "Không gửi được đơn, vui lòng thử lại";
          err.hidden = false;
          btn.disabled = false;
          btn.textContent = "Đặt hàng";
          if (/còn|không còn bán|tải lại/.test(e2.message || "")) {
            Cart.refresh().then(function (n) { if (n.length) { draw(n); $("[data-err]", el).textContent = e2.message; $("[data-err]", el).hidden = false; } });
          }
        });
      });
    }
    function thanks(r, customer) {
      var phone = normPhone(customer.phone);
      el.innerHTML = '<div class="thanks"><div class="thanks-ic">✓</div><h2>Đặt hàng thành công!</h2>' +
        '<p>Mã đơn hàng của bạn</p><p class="order-code" data-order-code>' + h(r.code) + "</p>" +
        "<p>Tổng thanh toán khi nhận hàng: <b>" + money(r.total) + "</b>" +
        (r.shipping_fee ? " (đã gồm " + money(r.shipping_fee) + " phí giao hàng)" : " (miễn phí giao hàng)") + "</p>" +
        '<p class="muted">Shop sẽ gọi số <b>' + h(phone) + "</b> để xác nhận đơn. Lưu lại mã đơn để tra cứu khi cần.</p>" + demoNote() +
        '<div class="thanks-act"><a class="btn btn-dark" href="' + h(url("tra-cuu-don/?code=" + encodeURIComponent(r.code) + "&phone=" + phone)) + '">Theo dõi đơn hàng</a>' +
        '<a class="btn btn-line" href="' + h(url("")) + '">Về trang chủ</a></div></div>';
      document.title = "Đặt hàng thành công | " + (CFG.shopName || "");
      window.scrollTo(0, 0);
    }
    if (Cart.count()) track("InitiateCheckout", { value: Cart.totals(Cart.items()).total, num_items: Cart.count() });
    if (signedIn && !me.name) {
      // first checkout on this device: fill in from the account profile
      profile().then(function (p) {
        if (!p || !(p.full_name || p.phone || p.address)) return;
        me = { name: p.full_name || "", phone: p.phone || "", address: p.address || "", email: p.email || "" };
        if ($("form.co-form", el)) draw();
      });
    }
    draw();
    Cart.refresh().then(function (notes) { if (notes.length) draw(notes); });
  }

  /* ------------------------------------------------------------- lookup */
  function orderHtml(o) {
    var steps = ["new", "confirmed", "shipping", "done"];
    var at = {};
    (o.events || []).forEach(function (e) { at[e.status] = e.at; });
    var timeline = (o.status === "cancelled" || o.status === "returned")
      ? '<div class="alert">' + h(STATUS[o.status]) + (at[o.status] ? " lúc " + dateVi(at[o.status]) : "") + "</div>"
      : '<ol class="steps">' + steps.map(function (s) {
          var done = steps.indexOf(s) <= steps.indexOf(o.status);
          return '<li class="' + (done ? "on" : "") + '"><b>' + h(STATUS[s]) + "</b>" + (at[s] ? "<small>" + dateVi(at[s]) + "</small>" : "") + "</li>";
        }).join("") + "</ol>";
    return '<div class="order"><div class="order-head"><div><small class="muted">Mã đơn</small><div class="order-code">' + h(o.code) + "</div></div>" +
      '<span class="st st-' + h(o.status) + '" data-order-status>' + h(STATUS[o.status] || o.status) + "</span></div>" + timeline +
      '<div class="co-items">' + (o.items || []).map(function (i) {
        return '<div class="co-item">' + (i.image ? '<img src="' + h(imgUrl(i.image)) + '" alt="" width="56" height="56">' : "<span></span>") +
          "<div><div>" + h(i.product_name) + '</div><small class="muted">' + h(i.variant_name) + " × " + i.qty + "</small></div><strong>" + money(i.line_total) + "</strong></div>";
      }).join("") + "</div>" +
      '<div class="sum-row"><span>Tạm tính</span><span>' + money(o.items_total) + "</span></div>" +
      '<div class="sum-row"><span>Phí giao hàng</span><span>' + (o.shipping_fee ? money(o.shipping_fee) : "Miễn phí") + "</span></div>" +
      (o.discount ? '<div class="sum-row"><span>Giảm giá</span><span>-' + money(o.discount) + "</span></div>" : "") +
      '<div class="sum-row sum-total"><span>Tổng thanh toán (COD)</span><span>' + money(o.total) + "</span></div>" +
      '<dl class="order-info"><div><dt>Người nhận</dt><dd>' + h(o.customer_name) + " · " + h(o.phone) + "</dd></div>" +
      "<div><dt>Địa chỉ</dt><dd>" + h(o.address) + "</dd></div>" + (o.note ? "<div><dt>Ghi chú</dt><dd>" + h(o.note) + "</dd></div>" : "") +
      "<div><dt>Đặt lúc</dt><dd>" + dateVi(o.created_at) + "</dd></div></dl></div>";
  }

  function lookupView(el) {
    var params = new URLSearchParams(location.search);
    var mine = (local("orders") || []).concat((local("demo-orders") || []).map(function (o) { return { code: o.code, phone: o.phone, total: o.total, at: o.created_at }; }));
    var seen = {};
    mine = mine.filter(function (o) { if (seen[o.code]) return false; seen[o.code] = 1; return true; });
    el.innerHTML = '<form class="lookup-form" novalidate><label class="fld"><span>Mã đơn hàng</span><input name="code" required placeholder="VD: NH261218K7QX" ' +
      'autocapitalize="characters" value="' + h(params.get("code") || "") + '"></label>' +
      '<label class="fld"><span>Số điện thoại đặt hàng</span><input name="phone" type="tel" inputmode="tel" required value="' + h(params.get("phone") || "") + '"></label>' +
      '<button class="btn btn-dark" type="submit">Tra cứu</button></form><p class="form-err" data-err hidden></p><div data-result></div>' +
      (mine.length ? '<div class="my-orders"><h2>Đơn đã đặt trên máy này</h2>' + mine.slice(0, 10).map(function (o) {
        return '<button type="button" class="my-order" data-code="' + h(o.code) + '" data-phone="' + h(o.phone) + '"><b>' + h(o.code) + "</b><span>" +
          money(o.total) + '</span><small class="muted">' + dateVi(o.at) + "</small></button>";
      }).join("") + "</div>" : "");
    var form = $("form", el), err = $("[data-err]", el), out = $("[data-result]", el);
    function find(code, phone) {
      code = code.trim().toUpperCase();
      err.hidden = true;
      if (!code || !normPhone(phone)) { err.textContent = "Nhập mã đơn và số điện thoại đúng"; err.hidden = false; return; }
      out.innerHTML = '<p class="muted">Đang tra cứu…</p>';
      var demo = null;
      (local("demo-orders") || []).forEach(function (o) { if (o.code === code && o.phone === normPhone(phone)) demo = o; });
      var p = demo ? Promise.resolve(demo) : SB ? SB.rpc("lookup_order", { code: code, phone: phone }) : Promise.resolve(null);
      p.then(function (o) {
        out.innerHTML = o ? orderHtml(o) : "";
        if (!o) { err.textContent = "Không tìm thấy đơn với mã và số điện thoại này"; err.hidden = false; }
      }, function (e) { out.innerHTML = ""; err.textContent = e.message; err.hidden = false; });
    }
    form.addEventListener("submit", function (e) { e.preventDefault(); find(form.elements.code.value, form.elements.phone.value); });
    $$("[data-code]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        form.elements.code.value = b.dataset.code;
        form.elements.phone.value = b.dataset.phone;
        find(b.dataset.code, b.dataset.phone);
      });
    });
    if (params.get("code") && params.get("phone")) find(params.get("code"), params.get("phone"));
  }

  /* ---------------------------------------------- 404: product added after the build */
  function notFound(el) {
    var base = CFG.base || "/";
    var path = decodeURI(location.pathname);
    var m = path.indexOf(base) === 0 && path.slice(base.length).match(/^san-pham\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/);
    if (!m || !SB) return;
    SB.from("products").select("*").eq("slug", m[1]).limit(1).then(function (ps) {
      var p = ps[0];
      if (!p) return;
      return Promise.all([
        SB.from("variants").select("id,name,price,compare_price,stock,sort").eq("product_id", p.id).order("sort").order("id"),
        p.brand_id ? SB.from("brands").select("id,slug,name").eq("id", p.brand_id) : Promise.resolve([]),
      ]).then(function (r) { drawProduct(el, p, r[0], r[1][0]); });
    }).catch(function () { /* keep the 404 page */ });
  }

  function drawProduct(el, p, vs, brand) {
    var imgs = (p.images || []).filter(function (i) { return i && i.path; });
    var first = imgs[0] || {};
    var sel = null;
    vs.forEach(function (v) { if (!sel && v.stock !== 0) sel = v; });
    var notes = p.notes || {};
    var noteHtml = [["top", "Hương đầu"], ["middle", "Hương giữa"], ["base", "Hương cuối"]].filter(function (n) { return notes[n[0]]; })
      .map(function (n) { return '<div class="note"><small>' + n[1] + "</small><p>" + h(notes[n[0]]) + "</p></div>"; }).join("");
    var off = sel && sel.compare_price > sel.price ? Math.round((sel.compare_price - sel.price) * 100 / sel.compare_price) : 0;
    var main = document.createElement("div");
    main.innerHTML =
      '<nav class="crumbs wrap" aria-label="Breadcrumb"><a href="' + h(url("")) + '">Trang chủ</a><span class="sep">/</span><span aria-current="page">' + h(p.name) + "</span></nav>" +
      '<section class="wrap pd"><div class="pd-gallery" data-gallery><div class="pd-main">' +
      (first.path ? '<img src="' + h(imgUrl(first.path)) + '" alt="' + h(first.alt || p.name) + '" width="500" height="500" data-main-img>'
                  : '<span class="noimg">' + h(brand ? brand.name : "") + "</span>") + "</div>" +
      (imgs.length > 1 ? '<div class="pd-thumbs">' + imgs.map(function (im, i) {
        return '<button type="button" class="' + (i ? "" : "on") + '" data-thumb="' + h(imgUrl(im.path)) + '"><img src="' + h(imgUrl(im.thumb || im.path)) + '" alt="" width="80" height="80"></button>';
      }).join("") + "</div>" : "") + "</div>" +
      '<div class="pd-info">' + (brand ? '<a class="pd-brand" href="' + h(url("thuong-hieu/" + brand.slug + "/")) + '">' + h(brand.name) + "</a>" : "") +
      "<h1>" + h(p.name) + "</h1>" + (p.short_desc ? '<p class="pd-short">' + h(p.short_desc) + "</p>" : "") +
      (vs.length ? '<div class="pd-price" data-price-box><span class="now" data-now>' + money(sel ? sel.price : vs[0].price) + "</span>" +
        '<s class="old" data-old' + (off ? "" : " hidden") + ">" + (off ? money(sel.compare_price) : "") + "</s>" +
        '<span class="off" data-off' + (off ? "" : " hidden") + ">-" + off + "%</span></div>" +
        '<div class="pd-variants" role="radiogroup" aria-label="Dung tích">' + variantOptions(vs, null) + "</div>" +
        '<p class="pd-stock" data-stock-msg></p><div class="pd-buy"><div class="qty"><button type="button" data-qty="-1" aria-label="Giảm">−</button>' +
        '<input type="number" value="1" min="1" max="20" inputmode="numeric" data-qty-input aria-label="Số lượng"><button type="button" data-qty="1" aria-label="Tăng">+</button></div>' +
        '<button class="btn btn-dark" type="button" data-add-cart>Thêm vào giỏ</button></div>' +
        '<button class="btn btn-gold btn-block" type="button" data-buy-now>Mua ngay – giao tận nơi, trả tiền khi nhận</button>'
        : '<div class="pd-price"><span class="now">Liên hệ</span></div>') + "</div></section>" +
      (noteHtml ? '<section class="wrap sec"><h2 class="sec-title">Tầng hương</h2><div class="notes">' + noteHtml + "</div></section>" : "") +
      (p.description ? '<section class="wrap sec pd-desc"><h2 class="sec-title">Mô tả sản phẩm</h2><div class="rich" data-desc></div></section>' : "");
    var data = document.createElement("script");
    data.type = "application/json";
    data.id = "product-data";
    data.textContent = JSON.stringify({ id: p.id, slug: p.slug, name: p.name, brand: brand ? brand.name : "", image: imgUrl(first.thumb || first.path || ""),
      variants: vs.map(function (v) { return { id: v.id, name: v.name, price: v.price, compare: v.compare_price, stock: v.stock }; }) });
    main.appendChild(data);
    el.replaceWith(main);
    // description is admin HTML: shown as plain text here (the next build renders it sanitised)
    if (p.description) $("[data-desc]", main).textContent = p.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    document.body.classList.add("pd-page");
    document.title = (p.seo_title || p.name) + " | " + (CFG.shopName || "");
    initProduct();
  }

  /* ------------------------------------------------------------- account (S5) */
  function profile() {
    var u = SB && SB.auth.user();
    if (!u) return Promise.resolve(null);
    return SB.from("profiles").select("full_name,phone,address,email").eq("id", u.id).then(function (r) { return r[0] || {}; }, function () { return {}; });
  }

  /** Link orders placed on this device (before signing in) to the account. → number claimed */
  function claimLocal() {
    var mine = local("orders") || [];
    return mine.reduce(function (p, o) {
      return p.then(function (n) {
        return SB.rpc("claim_order", { code: o.code, phone: o.phone }).then(function (ok) { return n + (ok ? 1 : 0); }, function () { return n; });
      });
    }, Promise.resolve(0));
  }

  function accountView(el) {
    if (!SB) {
      el.innerHTML = '<div class="empty-box"><p>' + (CFG.demo ? "Tài khoản khách cần kết nối Supabase (đang chạy bằng dữ liệu mẫu)." : "Chức năng tài khoản chưa bật.") +
        '<br>Bạn có thể tra cứu đơn bằng <b>mã đơn + số điện thoại</b>.</p><a class="btn btn-dark" href="' + h(url("tra-cuu-don/")) + '">Tra cứu đơn hàng</a></div>';
      return;
    }
    var next = new URLSearchParams(location.search).get("next");
    function done(msg) {
      if (next && /^[a-z0-9\-/]+$/.test(next)) { location.href = url(next); return; }
      draw(msg);
    }
    function draw(msg) {
      if (SB.auth.session()) return home(msg);
      guest(msg);
    }
    function guest(msg, tab) {
      tab = tab || "in";
      el.innerHTML = (msg ? '<div class="alert">' + h(msg) + "</div>" : "") +
        '<div class="acc-tabs"><button type="button" data-tab="in" class="' + (tab === "in" ? "on" : "") + '">Đăng nhập</button>' +
        '<button type="button" data-tab="up" class="' + (tab === "up" ? "on" : "") + '">Tạo tài khoản</button></div>' +
        (tab === "in"
          ? '<form class="acc-form" data-form="in" novalidate><label class="fld"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>' +
            '<label class="fld"><span>Mật khẩu</span><input name="password" type="password" autocomplete="current-password" required></label>' +
            '<p class="form-err" data-err hidden></p><button class="btn btn-dark btn-block" type="submit">Đăng nhập</button>' +
            '<p class="muted small"><button type="button" class="link" data-tab="forgot">Quên mật khẩu?</button></p></form>'
          : tab === "up"
          ? '<form class="acc-form" data-form="up" novalidate><label class="fld"><span>Họ và tên</span><input name="name" autocomplete="name" required maxlength="100"></label>' +
            '<label class="fld"><span>Số điện thoại</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required maxlength="20"></label>' +
            '<label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>' +
            '<label class="fld"><span>Mật khẩu (ít nhất 6 ký tự)</span><input name="password" type="password" autocomplete="new-password" required minlength="6"></label>' +
            '<p class="form-err" data-err hidden></p><button class="btn btn-dark btn-block" type="submit">Tạo tài khoản</button>' +
            '<p class="muted small">Có tài khoản để xem lại đơn hàng, lịch sử giao hàng và đặt hàng nhanh hơn. Đơn đã đặt trên máy này sẽ tự được thêm vào tài khoản.</p></form>'
          : '<form class="acc-form" data-form="forgot" novalidate><p>Nhập email đã đăng ký, shop sẽ gửi link đặt lại mật khẩu.</p>' +
            '<label class="fld"><span>Email</span><input name="email" type="email" autocomplete="email" required></label>' +
            '<p class="form-err" data-err hidden></p><button class="btn btn-dark btn-block" type="submit">Gửi link đặt lại mật khẩu</button>' +
            '<p class="muted small">Không nhận được email?' + (CFG.zalo ? ' Nhắn Zalo <a href="https://zalo.me/' + h(CFG.zalo) + '" target="_blank" rel="noopener">' + h(CFG.zalo) + "</a>" : "") +
            (CFG.hotline ? " hoặc gọi " + h(CFG.hotline) : " Liên hệ shop") + " để được hỗ trợ.</p></form>");
      $$("[data-tab]", el).forEach(function (b) { b.addEventListener("click", function () { guest(null, b.dataset.tab); }); });
      var form = $("form", el), err = $("[data-err]", el);
      var first = $("input", form);
      if (first && tab !== "in") first.focus();
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var f = form.elements, btn = $("button[type=submit]", form);
        err.hidden = true;
        var email = f.email.value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Email không hợp lệ"; err.hidden = false; return; }
        var job;
        if (tab === "in") job = SB.auth.signIn(email, f.password.value);
        else if (tab === "up") {
          if (f.name.value.trim().length < 2) { err.textContent = "Vui lòng nhập họ tên"; err.hidden = false; return; }
          if (!normPhone(f.phone.value)) { err.textContent = "Số điện thoại không hợp lệ"; err.hidden = false; return; }
          job = SB.auth.signUp(email, f.password.value, { full_name: f.name.value.trim(), phone: normPhone(f.phone.value) }).then(function (s) {
            if (!s) throw new Error("Đã tạo tài khoản. Vui lòng mở email để xác nhận rồi đăng nhập.");
            return s;
          });
        } else {
          job = SB.auth.recover(email, location.origin + url("tai-khoan/")).then(function () {
            guest("Nếu email " + email + " đã đăng ký, link đặt lại mật khẩu sẽ được gửi tới trong vài phút (xem cả mục Spam).");
            return null;
          });
        }
        btn.disabled = true;
        job.then(function (s) {
          if (!s) return;
          return claimLocal().then(function (n) { done(n ? "Đã thêm " + n + " đơn đặt trước đây vào tài khoản." : ""); });
        }).catch(function (e2) { err.textContent = e2.message; err.hidden = false; btn.disabled = false; });
      });
    }
    function home(msg, tab) {
      tab = tab || "orders";
      var u = SB.auth.user() || {};
      el.innerHTML = (msg ? '<div class="alert ok">' + h(msg) + "</div>" : "") +
        '<div class="acc-head"><div><small class="muted">Đang đăng nhập</small><div class="acc-email">' + h(u.email) + "</div></div>" +
        '<button type="button" class="btn btn-line btn-sm" data-logout>Đăng xuất</button></div>' +
        '<div class="acc-tabs"><button type="button" data-tab="orders" class="' + (tab === "orders" ? "on" : "") + '">Đơn của tôi</button>' +
        '<button type="button" data-tab="info" class="' + (tab === "info" ? "on" : "") + '">Thông tin giao hàng</button>' +
        '<button type="button" data-tab="pass" class="' + (tab === "pass" ? "on" : "") + '">Đổi mật khẩu</button></div><div data-pane><p class="muted">Đang tải…</p></div>';
      $("[data-logout]", el).addEventListener("click", function () { SB.auth.signOut().then(function () { guest("Đã đăng xuất."); }); });
      $$("[data-tab]", el).forEach(function (b) { b.addEventListener("click", function () { home(null, b.dataset.tab); }); });
      var pane = $("[data-pane]", el);
      if (tab === "orders") myOrders(pane);
      else if (tab === "info") myInfo(pane);
      else myPassword(pane);
    }
    function fail(pane, e) {
      if (!SB.auth.session()) { guest("Phiên đăng nhập đã hết, vui lòng đăng nhập lại."); return; }
      pane.innerHTML = '<p class="form-err">' + h(e.message) + "</p>";
    }
    function myOrders(pane) {
      SB.from("orders").select("id,code,status,created_at,customer_name,phone,address,note,items_total,shipping_fee,discount,total")
        .order("created_at", { desc: true }).limit(100).then(function (orders) {
          pane.innerHTML = (orders.length ? '<div class="acc-orders">' + orders.map(function (o) {
            return '<details class="acc-order" data-id="' + h(o.id) + '"><summary><b>' + h(o.code) + '</b><span class="muted">' + dateVi(o.created_at) + "</span>" +
              "<span>" + money(o.total) + '</span><span class="st st-' + h(o.status) + '">' + h(STATUS[o.status] || o.status) + "</span></summary>" +
              '<div class="acc-detail"><p class="muted">Đang tải…</p></div></details>';
          }).join("") + "</div>" : '<div class="empty-box"><p>Chưa có đơn hàng nào trong tài khoản.</p><a class="btn btn-dark" href="' + h(url("cua-hang/")) + '">Mua sắm ngay</a></div>') +
            '<form class="claim" novalidate><h3>Thêm đơn đã đặt trước đây</h3><p class="muted small">Đơn đặt khi chưa đăng nhập: nhập mã đơn + số điện thoại đặt hàng.</p>' +
            '<div class="claim-row"><input name="code" placeholder="Mã đơn" aria-label="Mã đơn" autocapitalize="characters"><input name="phone" type="tel" placeholder="Số điện thoại" aria-label="Số điện thoại">' +
            '<button class="btn btn-line btn-sm" type="submit">Thêm</button></div><p class="form-err" data-err hidden></p></form>';
          var byId = {};
          orders.forEach(function (o) { byId[o.id] = o; });
          $$("details[data-id]", pane).forEach(function (d) {
            d.addEventListener("toggle", function () {
              if (!d.open || d.dataset.loaded) return;
              d.dataset.loaded = "1";
              var o = byId[d.dataset.id];
              Promise.all([SB.from("order_items").select("*").eq("order_id", o.id).order("id"),
                           SB.from("order_events").select("status,note,created_at").eq("order_id", o.id).order("created_at")]).then(function (r) {
                o.items = r[0];
                o.events = r[1].map(function (e) { return { status: e.status, note: e.note, at: e.created_at }; });
                $(".acc-detail", d).innerHTML = orderHtml(o);
              }, function (e) { $(".acc-detail", d).innerHTML = '<p class="form-err">' + h(e.message) + "</p>"; });
            });
          });
          var form = $("form.claim", pane), err = $("[data-err]", form);
          form.addEventListener("submit", function (e) {
            e.preventDefault();
            var code = form.elements.code.value.trim(), phone = form.elements.phone.value.trim();
            if (!code || !normPhone(phone)) { err.textContent = "Nhập mã đơn và số điện thoại đúng"; err.hidden = false; return; }
            SB.rpc("claim_order", { code: code, phone: phone }).then(function (ok) {
              if (ok) home("Đã thêm đơn " + code.toUpperCase() + " vào tài khoản.");
              else { err.textContent = "Không tìm thấy đơn, sai số điện thoại, hoặc đơn đã thuộc tài khoản khác"; err.hidden = false; }
            }, function (e2) { err.textContent = e2.message; err.hidden = false; });
          });
        }, function (e) { fail(pane, e); });
    }
    function myInfo(pane) {
      profile().then(function (p) {
        p = p || {};
        pane.innerHTML = '<form class="acc-form" novalidate><p class="muted small">Dùng để điền sẵn khi thanh toán.</p>' +
          '<label class="fld"><span>Họ và tên</span><input name="full_name" autocomplete="name" maxlength="100" value="' + h(p.full_name || "") + '"></label>' +
          '<label class="fld"><span>Số điện thoại</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" value="' + h(p.phone || "") + '"></label>' +
          '<label class="fld"><span>Địa chỉ nhận hàng</span><textarea name="address" rows="2" autocomplete="street-address" maxlength="300">' + h(p.address || "") + "</textarea></label>" +
          '<p class="form-err" data-err hidden></p><button class="btn btn-dark" type="submit">Lưu thông tin</button></form>';
        var form = $("form", pane), err = $("[data-err]", pane);
        form.addEventListener("submit", function (e) {
          e.preventDefault();
          var f = form.elements;
          if (f.phone.value.trim() && !normPhone(f.phone.value)) { err.textContent = "Số điện thoại không hợp lệ"; err.hidden = false; return; }
          SB.from("profiles").update({ full_name: f.full_name.value.trim() || null, phone: normPhone(f.phone.value) || null, address: f.address.value.trim() || null })
            .eq("id", SB.auth.user().id).then(function () { home("Đã lưu thông tin.", "info"); }, function (e2) { err.textContent = e2.message; err.hidden = false; });
        });
      });
    }
    function myPassword(pane, reset) {
      pane.innerHTML = '<form class="acc-form" novalidate>' + (reset ? "<p>Nhập mật khẩu mới cho tài khoản của bạn.</p>" : "") +
        '<label class="fld"><span>Mật khẩu mới (ít nhất 6 ký tự)</span><input name="p1" type="password" autocomplete="new-password" minlength="6" required></label>' +
        '<label class="fld"><span>Nhập lại mật khẩu mới</span><input name="p2" type="password" autocomplete="new-password" minlength="6" required></label>' +
        '<p class="form-err" data-err hidden></p><button class="btn btn-dark" type="submit">Đổi mật khẩu</button></form>';
      var form = $("form", pane), err = $("[data-err]", pane);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var a = form.elements.p1.value, b = form.elements.p2.value;
        if (a.length < 6) { err.textContent = "Mật khẩu cần ít nhất 6 ký tự"; err.hidden = false; return; }
        if (a !== b) { err.textContent = "Hai mật khẩu không giống nhau"; err.hidden = false; return; }
        SB.auth.updateUser({ password: a }).then(function () { home("Đã đổi mật khẩu."); }, function (e2) { err.textContent = e2.message; err.hidden = false; });
      });
    }
    // e-mail link opened in a tab already on this page: only the #hash changes, no reload
    window.addEventListener("hashchange", function () { if (/access_token=|error=/.test(location.hash)) accountView(el); }, { once: true });
    SB.auth.fromUrl().then(function (type) {
      if (type === "recovery") {
        el.innerHTML = '<h2>Đặt lại mật khẩu</h2><div data-pane></div>';
        myPassword($("[data-pane]", el), true);
        return;
      }
      return SB.auth.getSession().then(function () { draw(type ? "Đã xác nhận email, chào mừng bạn!" : ""); });
    }, function (e) { guest(e.message, "forgot"); });
  }

  /* ----------------------------------------------------------- app pages */
  function initApps() {
    var views = { cart: cartView, checkout: checkoutView, lookup: lookupView, account: accountView, notfound: notFound };
    $$("[data-app]").forEach(function (el) {
      var fn = views[el.dataset.app];
      if (fn) fn(el);
    });
  }

  /* remember the ad click that brought the visitor (sent with the order in meta) */
  function rememberUtm() {
    var p = new URLSearchParams(location.search), got = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "gclid", "ttclid"].forEach(function (k) {
      if (p.get(k)) got[k] = p.get(k).slice(0, 200);
    });
    if (Object.keys(got).length) { got.landing = location.pathname; local("utm", got); }
  }

  function start() {
    rememberUtm();
    initNav();
    initSlider();
    $$("[data-listing]").forEach(initListing);
    initProduct();
    initApps();
    Cart.badge();
    window.addEventListener("storage", function () { Cart.badge(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
