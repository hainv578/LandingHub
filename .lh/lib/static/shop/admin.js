/* LandingHub Shop — trang quản trị /admin/ (docs/SHOP_DESIGN.md §5, phase S4).
   Chạy hoàn toàn trên trình duyệt: đăng nhập Supabase Auth, đọc / ghi bảng qua RLS (chỉ profiles.role = 'admin' ghi được),
   ảnh nén webp ngay trên máy rồi tải lên Storage bucket "shop". Không có máy chủ riêng. */
(function () {
  "use strict";
  var CFG = window.SHOP || {};
  var root = document.getElementById("admin");
  var SB = CFG.sb && window.ShopSB ? window.ShopSB.create(CFG.sb.url, CFG.sb.key) : null;
  var STATUS = { "new": "Mới", confirmed: "Đã xác nhận", shipping: "Đang giao", done: "Giao thành công", returned: "Hoàn hàng", cancelled: "Đã huỷ" };
  var STATUS_ORDER = ["new", "confirmed", "shipping", "done", "returned", "cancelled"];
  var NEXT = { "new": ["confirmed", "cancelled"], confirmed: ["shipping", "cancelled"], shipping: ["done", "returned"], done: ["returned"] };
  var GENDERS = { nam: "Nam", nu: "Nữ", unisex: "Unisex" };
  var NAV = [["orders", "Đơn hàng"], ["products", "Sản phẩm"], ["brands", "Thương hiệu"], ["categories", "Danh mục"],
             ["menus", "Menu"], ["banners", "Banner"], ["settings", "Cài đặt"], ["users", "Tài khoản"]];
  var SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
  var me = null;
  var main = null;

  /* ------------------------------------------------------------ helpers */
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  function h(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function money(n) { return n == null || n === "" ? "" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "₫"; }
  function num(n) { return n == null || n === "" ? "" : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
  /** "450.000" / "450k" / "2,65tr" → 450000 / 450000 / 2650000; "" → null; invalid → NaN */
  function parseMoney(s) {
    s = String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, "").replace(/đ|₫|vnd$/g, "");
    if (!s) return null;
    var m = s.match(/^(\d+(?:[.,]\d+)?)(k|tr|triệu|m)$/);
    if (m) return Math.round(parseFloat(m[1].replace(",", ".")) * (m[2] === "k" ? 1e3 : 1e6));
    return /^[\d.,]+$/.test(s) ? parseInt(s.replace(/[.,]/g, ""), 10) : NaN;
  }
  function parseIntOrNull(s) {
    s = String(s == null ? "" : s).trim();
    if (!s) return null;
    return /^\d+$/.test(s) ? parseInt(s, 10) : NaN;
  }
  function fold(s) {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().trim();
  }
  function slugify(s) { return fold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80); }
  function dateVi(iso, withTime) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (withTime === false ? "" : p(d.getHours()) + ":" + p(d.getMinutes()) + " ") + p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
  }
  function img(path) { return !path ? "" : /^(https?:)?\/\//.test(path) ? path : SB.storage.url(path); }
  function siteUrl(rel) { return (CFG.base || "/") + String(rel || "").replace(/^\//, ""); }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
  function loading() { return '<p class="muted pad">Đang tải…</p>'; }

  function toast(msg, kind) {
    var box = $("#toasts");
    if (!box) { box = document.createElement("div"); box.id = "toasts"; box.className = "toasts"; document.body.appendChild(box); }
    var t = document.createElement("div");
    t.className = "toast" + (kind ? " " + kind : "");
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === "err" ? 7000 : 3000);
  }
  function fail(e) {
    toast((e && e.message) || "Có lỗi xảy ra", "err");
    if (!SB.auth.session()) route();
  }
  function remindBuild() {
    try { sessionStorage.setItem("adm-remind", "1"); } catch (e) { /* ignore */ }
    showRemind();
  }
  function showRemind() {
    var bar = $("#remind");
    var on = false;
    try { on = sessionStorage.getItem("adm-remind") === "1"; } catch (e) { /* ignore */ }
    if (bar) bar.hidden = !on;
  }

  function modal(title, body, opts) {
    opts = opts || {};
    var wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = '<div class="modal' + (opts.wide ? " wide" : "") + '" role="dialog" aria-modal="true"><div class="modal-head"><h2>' + h(title) +
      '</h2><button type="button" class="x" data-close aria-label="Đóng">×</button></div><div class="modal-body">' + body + "</div></div>";
    document.body.appendChild(wrap);
    document.body.classList.add("modal-open");
    function close() { wrap.remove(); document.body.classList.remove("modal-open"); document.removeEventListener("keydown", esc); }
    function esc(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", esc);
    wrap.addEventListener("click", function (e) { if (e.target === wrap || e.target.hasAttribute("data-close")) close(); });
    return { el: wrap, close: close };
  }

  /** All rows of a table (PostgREST caps one response at 1000 rows). make() must return a fresh query. */
  function fetchAll(make) {
    var out = [];
    function page(from) {
      return make().range(from, from + 999).then(function (rows) {
        out = out.concat(rows);
        return rows.length === 1000 ? page(from + 1000) : out;
      });
    }
    return page(0);
  }
  function seq(list, fn) { return list.reduce(function (p, x, i) { return p.then(function () { return fn(x, i); }); }, Promise.resolve()); }

  /* ------------------------------------------------------------ images */
  function readImage(file) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(u); ok(im); };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error("Không đọc được ảnh " + file.name)); };
      im.src = u;
    });
  }
  /** Resize in the browser → webp (jpeg when the browser cannot encode webp). SVG is uploaded as is. */
  function compress(file, maxW, maxH, quality) {
    if (file.type === "image/svg+xml") return Promise.resolve({ blob: file, ext: "svg" });
    if (!/^image\//.test(file.type)) return Promise.reject(new Error(file.name + " không phải ảnh"));
    if (file.size > 25 * 1024 * 1024) return Promise.reject(new Error(file.name + " lớn quá 25 MB"));
    return readImage(file).then(function (im) {
      var r = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight);
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.naturalWidth * r));
      c.height = Math.max(1, Math.round(im.naturalHeight * r));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(ok, "image/webp", quality || 0.82); }).then(function (b) {
        if (b && b.type === "image/webp") return { blob: b, ext: "webp" };
        return new Promise(function (ok) { c.toBlob(function (b2) { ok({ blob: b2, ext: "jpg" }); }, "image/jpeg", 0.85); });
      });
    });
  }
  function newPath(folder) {
    var d = new Date();
    return folder + "/" + d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + "/" +
      Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);
  }
  /** → storage path. A new random name each time (LandingHub caches images by path). */
  function uploadImage(file, folder, maxW, maxH) {
    var base = newPath(folder);
    return compress(file, maxW, maxH).then(function (r) {
      return SB.storage.upload(base + "." + r.ext, r.blob, r.blob.type || "image/" + r.ext);
    });
  }
  function uploadProductImage(file) {
    var base = newPath("products");
    return Promise.all([compress(file, 1200, 1200), compress(file, 400, 400)]).then(function (r) {
      return Promise.all([SB.storage.upload(base + "." + r[0].ext, r[0].blob, r[0].blob.type),
                          SB.storage.upload(base + "-t." + r[1].ext, r[1].blob, r[1].blob.type)]);
    }).then(function (p) { return { path: p[0], thumb: p[1], alt: "" }; });
  }

  /* ------------------------------------------------------------ boot / auth */
  function boot() {
    if (!SB) {
      root.innerHTML = '<div class="login"><div class="login-box"><h1>Trang quản trị</h1><p>Shop đang chạy bằng <b>dữ liệu mẫu</b> nên chưa có trang quản trị.</p>' +
        "<p>Mở LandingHub → thẻ Shop → <b>Cài đặt shop</b> → chọn nguồn <b>Supabase</b>, nhập Project URL + anon key → Lưu &amp; build, rồi mở lại trang này.</p>" +
        '<p><a class="btn btn-line" href="' + h(siteUrl("")) + '">← Về trang web</a></p></div></div>';
      return;
    }
    window.addEventListener("hashchange", route);
    SB.auth.getSession().then(function (s) { return s ? loadMe() : null; }).then(route, function (e) { route(); fail(e); });
  }
  function loadMe() {
    var u = SB.auth.user();
    if (!u) { me = null; return Promise.resolve(null); }
    return SB.from("profiles").select("*").eq("id", u.id).then(function (rows) {
      me = rows[0] || { id: u.id, role: "customer" };
      me.email = me.email || u.email;
      return me;
    });
  }

  function loginView(mode) {
    mode = mode || "in";
    root.innerHTML = '<div class="login"><form class="login-box" novalidate><div class="login-brand">' + h(CFG.shopName || "Shop") + "</div>" +
      "<h1>" + (mode === "in" ? "Đăng nhập quản trị" : "Tạo tài khoản quản trị") + "</h1>" +
      '<label class="f"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>' +
      '<label class="f"><span>Mật khẩu</span><input name="password" type="password" autocomplete="' + (mode === "in" ? "current-password" : "new-password") + '" required minlength="6"></label>' +
      (mode === "up" ? '<label class="f"><span>Họ tên</span><input name="full_name" autocomplete="name"></label>' : "") +
      '<p class="err" hidden></p><button class="btn btn-dark btn-block" type="submit">' + (mode === "in" ? "Đăng nhập" : "Tạo tài khoản") + "</button>" +
      '<p class="muted small">' + (mode === "in" ? 'Lần đầu dùng? <a href="#" data-mode="up">Tạo tài khoản</a> rồi cấp quyền admin bằng 1 câu SQL.'
                                                : 'Đã có tài khoản? <a href="#" data-mode="in">Đăng nhập</a>') + "</p>" +
      '<p class="small"><a href="' + h(siteUrl("")) + '">← Về trang web</a></p></form></div>';
    var form = $("form", root), err = $(".err", root);
    $("[data-mode]", root).addEventListener("click", function (e) { e.preventDefault(); loginView(e.target.dataset.mode); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = form.elements, btn = $("button[type=submit]", form);
      err.hidden = true;
      btn.disabled = true;
      var email = f.email.value.trim(), pass = f.password.value;
      var p = mode === "in" ? SB.auth.signIn(email, pass)
        : SB.auth.signUp(email, pass, { full_name: f.full_name.value.trim() }).then(function (s) {
          if (!s) throw new Error("Đã tạo tài khoản nhưng Supabase đang bật \"Confirm email\". Tắt nó trong Authentication → Sign In / Providers → Email rồi đăng nhập.");
          return s;
        });
      p.then(loadMe).then(route, function (e2) {   // stay on the section that was asked for (#product/12…)
        err.textContent = e2.message;
        err.hidden = false;
        btn.disabled = false;
      });
    });
  }

  function notAdminView() {
    var sql = "update public.profiles set role = 'admin' where email = '" + String(me.email || "").replace(/'/g, "''") + "';";
    root.innerHTML = '<div class="login"><div class="login-box wide"><h1>Chưa có quyền quản trị</h1>' +
      "<p>Tài khoản <b>" + h(me.email) + "</b> đã đăng nhập nhưng chưa phải admin. Cấp quyền 1 lần:</p>" +
      "<ol><li>Mở Supabase → project của shop → <b>SQL Editor</b> → New query</li><li>Dán câu lệnh dưới đây → bấm <b>Run</b></li><li>Quay lại đây bấm <b>Kiểm tra lại</b></li></ol>" +
      '<pre class="sql">' + h(sql) + '</pre><p><button class="btn btn-sm btn-line" type="button" data-copy>Sao chép câu lệnh</button></p>' +
      '<div class="row-btns"><button class="btn btn-dark" type="button" data-recheck>Kiểm tra lại</button>' +
      '<button class="btn btn-line" type="button" data-logout>Đăng xuất</button></div></div></div>';
    $("[data-copy]", root).addEventListener("click", function () {
      (navigator.clipboard ? navigator.clipboard.writeText(sql) : Promise.reject()).then(function () { toast("Đã sao chép"); }, function () { toast("Hãy bôi đen và sao chép câu lệnh", "err"); });
    });
    $("[data-recheck]", root).addEventListener("click", function () { loadMe().then(route, fail); });
    $("[data-logout]", root).addEventListener("click", logout);
  }
  function logout() { SB.auth.signOut().then(function () { me = null; location.hash = ""; route(); }); }

  /* ------------------------------------------------------------ shell / router */
  var VIEWS = {};
  function route() {
    if (!SB.auth.session() || !me) return loginView();
    if (me.role !== "admin") return notAdminView();
    var parts = (location.hash.replace(/^#\/?/, "") || "orders").split("/");
    var name = VIEWS[parts[0]] ? parts[0] : "orders";
    shell({ order: "orders", product: "products" }[name] || name);
    window.scrollTo(0, 0);
    VIEWS[name](main, decodeURIComponent(parts.slice(1).join("/")));
  }
  function shell(active) {
    if (!$(".adm-shell", root)) {
      root.innerHTML = '<div class="adm-shell"><header class="top"><button class="nav-btn" type="button" data-nav aria-label="Menu">☰</button>' +
        '<a class="brand" href="#orders">' + h(CFG.shopName || "Shop") + " <small>Quản trị</small></a>" +
        '<div class="top-r"><a class="view-site" href="' + h(siteUrl("")) + '" target="_blank" rel="noopener">Xem web ↗</a>' +
        '<span class="who">' + h(me.email) + '</span><button class="btn btn-sm btn-line" type="button" data-logout>Đăng xuất</button></div></header>' +
        '<div class="layout"><nav class="side" aria-label="Mục quản trị">' + NAV.map(function (n) { return '<a href="#' + n[0] + '" data-k="' + n[0] + '">' + h(n[1]) + "</a>"; }).join("") + "</nav>" +
        '<div class="content"><div class="remind" id="remind" hidden><span>Đã lưu vào Supabase. <b>Giá, tồn kho, đơn hàng</b> cập nhật trên web ngay. ' +
        "Tên, ảnh, mô tả, sản phẩm mới, menu, banner, cài đặt sẽ hiện đầy đủ sau khi mở LandingHub bấm <b>Build lại → Xuất bản</b>.</span>" +
        '<button type="button" class="x" data-remind-off aria-label="Ẩn">×</button></div><main id="main"></main></div></div></div>';
      $("[data-logout]", root).addEventListener("click", logout);
      $("[data-nav]", root).addEventListener("click", function () { document.body.classList.toggle("side-open"); });
      $(".side", root).addEventListener("click", function () { document.body.classList.remove("side-open"); });
      $("[data-remind-off]", root).addEventListener("click", function () {
        try { sessionStorage.removeItem("adm-remind"); } catch (e) { /* ignore */ }
        showRemind();
      });
    }
    // a fresh <main> per view: listeners of the previous view go away with it
    var fresh = document.createElement("main");
    fresh.id = "main";
    $("#main", root).replaceWith(fresh);
    main = fresh;
    $$(".side a", root).forEach(function (a) { a.classList.toggle("on", a.dataset.k === active); });
    showRemind();
  }

  /* ------------------------------------------------------------ shared lookups */
  var cache = {};
  function brands(force) {
    if (force || !cache.brands) cache.brands = fetchAll(function () { return SB.from("brands").select("*").order("sort").order("name"); });
    return cache.brands;
  }
  function categories(force) {
    if (force || !cache.categories) cache.categories = fetchAll(function () { return SB.from("categories").select("*").order("sort").order("id"); });
    return cache.categories;
  }
  function catTree(cats) {
    var out = [];
    cats.filter(function (c) { return !c.parent_id; }).forEach(function (c) {
      out.push({ c: c, depth: 0 });
      cats.filter(function (x) { return x.parent_id === c.id; }).forEach(function (x) { out.push({ c: x, depth: 1 }); });
    });
    cats.forEach(function (c) { if (!out.some(function (o) { return o.c === c; })) out.push({ c: c, depth: 0 }); });
    return out;
  }

  /* ------------------------------------------------------------ generic edit form */
  // field: {k, label, type: text|slug|textarea|number|money|check|select|image|datetime, from, options:[[v,l]], hint, required, folder, max:[w,h]}
  function formHtml(fields, row) {
    return fields.map(function (f) {
      var v = row[f.k];
      var id = "f-" + f.k;
      var input;
      if (f.type === "textarea") input = '<textarea id="' + id + '" name="' + f.k + '" rows="' + (f.rows || 3) + '">' + h(v) + "</textarea>";
      else if (f.type === "check") return '<label class="chk"><input type="checkbox" name="' + f.k + '"' + (v ? " checked" : "") + "> " + h(f.label) + "</label>";
      else if (f.type === "select") input = '<select id="' + id + '" name="' + f.k + '">' + f.options.map(function (o) {
        return '<option value="' + h(o[0]) + '"' + (String(o[0]) === String(v == null ? "" : v) ? " selected" : "") + ">" + h(o[1]) + "</option>";
      }).join("") + "</select>";
      else if (f.type === "image") input = '<div class="img-field" data-img="' + f.k + '"><input type="hidden" name="' + f.k + '" value="' + h(v) + '">' +
        '<div class="img-prev">' + (v ? '<img src="' + h(img(v)) + '" alt="">' : '<span class="muted">Chưa có ảnh</span>') + "</div>" +
        '<label class="btn btn-sm btn-line">Chọn ảnh<input type="file" accept="image/*" hidden></label>' +
        (v ? ' <button type="button" class="link" data-img-clear>Bỏ ảnh</button>' : "") + "</div>";
      else if (f.type === "datetime") input = '<input id="' + id + '" type="datetime-local" name="' + f.k + '" value="' + h(v ? toLocalInput(v) : "") + '">';
      else input = '<input id="' + id + '" name="' + f.k + '" value="' + h(f.type === "money" ? num(v) : v) + '"' +
        (f.type === "number" ? ' inputmode="numeric"' : f.type === "money" ? ' inputmode="numeric" data-money' : "") +
        (f.type === "slug" ? ' data-slug-from="' + (f.from || "name") + '" spellcheck="false"' : "") + (f.placeholder ? ' placeholder="' + h(f.placeholder) + '"' : "") + ">";
      return '<div class="f' + (f.wide ? " wide" : "") + '"><label for="' + id + '">' + h(f.label) + (f.required ? " *" : "") + "</label>" + input +
        (f.hint ? '<small class="hint">' + f.hint + "</small>" : "") + "</div>";
    }).join("");
  }
  function toLocalInput(iso) {
    var d = new Date(iso), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function bindForm(el, fields) {
    // slug follows the name until edited by hand
    $$("[data-slug-from]", el).forEach(function (s) {
      var src = el.querySelector('[name="' + s.dataset.slugFrom + '"]');
      var auto = !s.value || s.value === slugify(src.value);
      s.addEventListener("input", function () { auto = false; });
      src.addEventListener("input", function () { if (auto) s.value = slugify(src.value); });
    });
    $$("[data-money]", el).forEach(function (m) {
      m.addEventListener("blur", function () { var v = parseMoney(m.value); if (v != null && !isNaN(v)) m.value = num(v); });
    });
    $$("[data-img]", el).forEach(function (box) {
      var f = fields.filter(function (x) { return x.k === box.dataset.img; })[0];
      var hidden = $("input[type=hidden]", box), prev = $(".img-prev", box);
      $("input[type=file]", box).addEventListener("change", function (e) {
        var file = e.target.files[0];
        if (!file) return;
        prev.innerHTML = '<span class="muted">Đang nén &amp; tải lên…</span>';
        uploadImage(file, f.folder || "misc", (f.max || [1600])[0], (f.max || [1600, 1600])[1]).then(function (path) {
          hidden.value = path;
          prev.innerHTML = '<img src="' + h(img(path)) + '" alt="">';
        }, function (e2) { prev.innerHTML = '<span class="err">' + h(e2.message) + "</span>"; });
      });
      box.addEventListener("click", function (e) {
        if (e.target.hasAttribute("data-img-clear")) { hidden.value = ""; prev.innerHTML = '<span class="muted">Chưa có ảnh</span>'; e.target.remove(); }
      });
    });
  }
  /** → row object, or throws Error with a message for the first invalid field */
  function readForm(el, fields) {
    var row = {};
    fields.forEach(function (f) {
      var inp = el.querySelector('[name="' + f.k + '"]');
      var v = f.type === "check" ? inp.checked : inp.value.trim();
      if (f.type === "number") { v = v === "" ? 0 : parseInt(v, 10); if (isNaN(v)) throw new Error(f.label + ": phải là số"); }
      else if (f.type === "money") { v = parseMoney(v); if (v !== null && isNaN(v)) throw new Error(f.label + ": số tiền không hợp lệ"); }
      else if (f.type === "datetime") v = v ? new Date(v).toISOString() : null;
      else if (f.type === "select" && f.numeric) v = v === "" ? null : parseInt(v, 10);
      else if (f.type !== "check" && v === "" && !f.required) v = null;
      if (f.required && (v === null || v === "")) throw new Error("Vui lòng nhập " + f.label.toLowerCase());
      if (f.type === "slug" && !SLUG_RE.test(v || "")) throw new Error("Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang (vd: dior-sauvage)");
      row[f.k] = v;
    });
    return row;
  }
  /** Modal editor for one row of `table`; onSaved(row) after insert / update. */
  function editRow(table, title, fields, row, onSaved) {
    var isNew = !row.id;
    var m = modal(title, '<form class="form" novalidate>' + formHtml(fields, row) + '<p class="err" hidden></p><div class="row-btns">' +
      '<button class="btn btn-dark" type="submit">' + (isNew ? "Thêm" : "Lưu") + '</button><button class="btn btn-line" type="button" data-close>Huỷ</button></div></form>');
    var form = $("form", m.el), err = $(".err", m.el);
    bindForm(form, fields);
    var first = $("input:not([type=hidden]), textarea, select", form);
    if (first) first.focus();
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var data;
      try { data = readForm(form, fields); } catch (e2) { err.textContent = e2.message; err.hidden = false; return; }
      if (isNew) Object.keys(row).forEach(function (k) { if (!(k in data)) data[k] = row[k]; });   // menu, sort… not shown in the form
      var q = isNew ? SB.from(table).insert(data) : SB.from(table).update(data).eq("id", row.id);
      $("button[type=submit]", form).disabled = true;
      q.then(function (rows) {
        m.close();
        toast(isNew ? "Đã thêm" : "Đã lưu");
        remindBuild();
        onSaved(rows[0]);
      }, function (e2) { err.textContent = e2.message; err.hidden = false; $("button[type=submit]", form).disabled = false; });
    });
  }
  function delRow(table, id, what, onDone) {
    if (!window.confirm("Xoá " + what + "? Không hoàn tác được.")) return;
    SB.from(table).delete().eq("id", id).then(function () { toast("Đã xoá"); remindBuild(); onDone(); }, fail);
  }

  /* ------------------------------------------------------------ orders */
  var ost = { status: "", q: "", from: "", to: "", page: 0 };
  var PER = 50;
  function orderQuery(select) {
    var q = SB.from("orders").select(select);
    if (ost.status) q = q.eq("status", ost.status);
    var term = ost.q.replace(/[,()*"\\:%]/g, " ").replace(/\s+/g, " ").trim();
    if (term) {
      var digits = term.replace(/\D/g, "");
      if (/^84\d{9}$/.test(digits)) digits = "0" + digits.slice(2);
      var ors = ['code.ilike."*' + term + '*"', 'customer_name.ilike."*' + term + '*"'];
      if (digits.length >= 3) ors.push("phone.ilike.*" + digits + "*");
      q = q.or(ors.join(","));
    }
    if (ost.from) q = q.gte("created_at", new Date(ost.from + "T00:00:00").toISOString());
    if (ost.to) { var t = new Date(ost.to + "T00:00:00"); t.setDate(t.getDate() + 1); q = q.lt("created_at", t.toISOString()); }
    return q;
  }
  VIEWS.orders = function (el, code) {
    if (code) return orderDetail(el, code);
    el.innerHTML = '<div class="head"><h1>Đơn hàng</h1><div class="head-act"><button class="btn btn-sm btn-line" type="button" data-csv>Xuất Excel (CSV)</button></div></div>' +
      '<div class="tabs">' + [["", "Tất cả"]].concat(STATUS_ORDER.map(function (s) { return [s, STATUS[s]]; })).map(function (t) {
        return '<button type="button" data-st="' + t[0] + '" class="' + (t[0] === ost.status ? "on" : "") + '">' + h(t[1]) + ' <span class="cnt" data-cnt="' + t[0] + '"></span></button>';
      }).join("") + "</div>" +
      '<div class="toolbar"><input type="search" data-q placeholder="Tìm mã đơn, SĐT, tên khách" value="' + h(ost.q) + '">' +
      '<label>Từ <input type="date" data-from value="' + h(ost.from) + '"></label><label>Đến <input type="date" data-to value="' + h(ost.to) + '"></label></div>' +
      '<div class="card" data-list>' + loading() + '</div><div class="pager" data-pager></div>';
    function counts() {
      [""].concat(STATUS_ORDER).forEach(function (s) {
        var q = SB.from("orders").select("id").limit(1).count();
        if (s) q = q.eq("status", s);
        q.then(function (r) { var c = $('[data-cnt="' + s + '"]', el); if (c) c.textContent = r.count ? "(" + r.count + ")" : ""; }, function () {});
      });
    }
    function load() {
      var list = $("[data-list]", el);
      orderQuery("id,code,created_at,customer_name,phone,address,total,status,admin_note,note,meta")
        .order("created_at", { desc: true }).range(ost.page * PER, ost.page * PER + PER - 1).count()
        .then(function (rows) {
          var dup = {};
          rows.forEach(function (o) { dup[o.phone] = (dup[o.phone] || 0) + 1; });
          list.innerHTML = rows.length ? '<table class="tbl orders"><thead><tr><th>Mã đơn</th><th>Thời gian</th><th>Khách hàng</th><th class="r">Tổng</th><th>Trạng thái</th></tr></thead><tbody>' +
            rows.map(function (o) {
              return '<tr data-code="' + h(o.code) + '" class="click"><td><b>' + h(o.code) + "</b>" + (o.meta && o.meta.utm_source ? '<small class="tag">' + h(o.meta.utm_source) + "</small>" : "") + "</td>" +
                "<td>" + dateVi(o.created_at) + "</td><td>" + h(o.customer_name) + '<br><small class="muted">' + h(o.phone) +
                (dup[o.phone] > 1 ? ' <span class="warn" title="Nhiều đơn cùng SĐT trong trang này">⚠ trùng SĐT</span>' : "") + "</small>" +
                (o.admin_note ? '<br><small class="note">Ghi chú: ' + h(o.admin_note) + "</small>" : "") + "</td>" +
                '<td class="r">' + money(o.total) + '</td><td><span class="st st-' + o.status + '">' + h(STATUS[o.status]) + "</span></td></tr>";
            }).join("") + "</tbody></table>" : '<p class="muted pad">Không có đơn hàng.</p>';
          var pages = Math.ceil((rows.count || 0) / PER);
          $("[data-pager]", el).innerHTML = pages > 1 ? '<button class="btn btn-sm btn-line" data-pg="-1"' + (ost.page ? "" : " disabled") + '>← Trước</button><span>Trang ' + (ost.page + 1) + " / " + pages +
            " · " + rows.count + ' đơn</span><button class="btn btn-sm btn-line" data-pg="1"' + (ost.page + 1 < pages ? "" : " disabled") + ">Sau →</button>" : (rows.count ? rows.count + " đơn" : "");
        }, function (e) { list.innerHTML = '<p class="err pad">' + h(e.message) + "</p>"; });
    }
    el.addEventListener("click", function (e) {
      var t = e.target.closest("[data-st],[data-code],[data-pg],[data-csv]");
      if (!t) return;
      if (t.hasAttribute("data-st")) { ost.status = t.dataset.st; ost.page = 0; $$("[data-st]", el).forEach(function (b) { b.classList.toggle("on", b === t); }); load(); }
      else if (t.hasAttribute("data-code")) location.hash = "#order/" + encodeURIComponent(t.dataset.code);
      else if (t.hasAttribute("data-pg")) { ost.page += +t.dataset.pg; load(); }
      else exportCsv(t);
    });
    $("[data-q]", el).addEventListener("input", debounce(function (e) { ost.q = e.target.value; ost.page = 0; load(); }, 350));
    $("[data-from]", el).addEventListener("change", function (e) { ost.from = e.target.value; ost.page = 0; load(); });
    $("[data-to]", el).addEventListener("change", function (e) { ost.to = e.target.value; ost.page = 0; load(); });
    counts();
    load();
  };
  VIEWS.order = function (el, code) { orderDetail(el, code); };

  function exportCsv(btn) {
    btn.disabled = true;
    btn.textContent = "Đang xuất…";
    fetchAll(function () { return orderQuery("*").order("created_at", { desc: true }); }).then(function (orders) {
      var ids = orders.map(function (o) { return o.id; }), chunks = [];
      for (var i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
      var items = {};
      return seq(chunks, function (c) {
        return SB.from("order_items").select("order_id,product_name,variant_name,qty,price").in("order_id", c).order("id").then(function (rows) {
          rows.forEach(function (r) { (items[r.order_id] = items[r.order_id] || []).push(r); });
        });
      }).then(function () {
        var head = ["Mã đơn", "Ngày đặt", "Khách hàng", "SĐT", "Email", "Địa chỉ", "Sản phẩm", "Tạm tính", "Phí ship", "Giảm giá", "Tổng", "Trạng thái",
                    "Ghi chú khách", "Ghi chú shop", "Nguồn (utm_source)", "Chiến dịch (utm_campaign)"];
        var lines = orders.map(function (o) {
          var m = o.meta || {};
          return [o.code, dateVi(o.created_at), o.customer_name, o.phone, o.email, o.address,
                  (items[o.id] || []).map(function (i) { return i.product_name + " " + i.variant_name + " x" + i.qty; }).join("; "),
                  o.items_total, o.shipping_fee, o.discount, o.total, STATUS[o.status], o.note, o.admin_note, m.utm_source, m.utm_campaign];
        });
        var csv = [head].concat(lines).map(function (r) {
          return r.map(function (v) { v = v == null ? "" : String(v); return /[",\n;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",");
        }).join("\r\n");
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
        a.download = "don-hang-" + new Date().toISOString().slice(0, 10) + ".csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast("Đã xuất " + orders.length + " đơn");
      });
    }).catch(fail).then(function () { btn.disabled = false; btn.textContent = "Xuất Excel (CSV)"; });
  }

  function orderDetail(el, code) {
    el.innerHTML = loading();
    SB.from("orders").select("*").eq("code", code).then(function (rows) {
      var o = rows[0];
      if (!o) { el.innerHTML = '<p class="pad">Không tìm thấy đơn ' + h(code) + '. <a href="#orders">← Danh sách đơn</a></p>'; return; }
      return Promise.all([
        SB.from("order_items").select("*").eq("order_id", o.id).order("id"),
        SB.from("order_events").select("*").eq("order_id", o.id).order("created_at"),
        SB.from("orders").select("code,status,created_at,total").eq("phone", o.phone).neq("id", o.id).order("created_at", { desc: true }).limit(10),
      ]).then(function (r) { drawOrder(el, o, r[0], r[1], r[2]); });
    }).catch(function (e) { el.innerHTML = '<p class="err pad">' + h(e.message) + "</p>"; });
  }
  function drawOrder(el, o, items, events, others) {
    var m = o.meta || {};
    var src = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "fbclid", "gclid", "ttclid", "landing", "page", "referrer"]
      .filter(function (k) { return m[k]; }).map(function (k) { return "<div><dt>" + h(k) + "</dt><dd>" + h(String(m[k]).slice(0, 120)) + "</dd></div>"; }).join("");
    var phone = o.phone;
    el.innerHTML = '<div class="head"><div><a class="back" href="#orders">← Đơn hàng</a><h1>Đơn ' + h(o.code) + ' <span class="st st-' + o.status + '">' + h(STATUS[o.status]) + "</span></h1>" +
      '<small class="muted">Đặt lúc ' + dateVi(o.created_at) + "</small></div>" +
      '<div class="head-act no-print"><button class="btn btn-sm btn-line" type="button" data-print>In phiếu</button></div></div>' +
      '<div class="card pad no-print"><div class="status-act">' + (NEXT[o.status] || []).map(function (s) {
        return '<button class="btn btn-sm ' + (s === "cancelled" || s === "returned" ? "btn-danger" : "btn-dark") + '" type="button" data-set="' + s + '">→ ' + h(STATUS[s]) + "</button>";
      }).join("") + '<label class="inline">Đổi trạng thái <select data-status>' + STATUS_ORDER.map(function (s) {
        return '<option value="' + s + '"' + (s === o.status ? " selected" : "") + ">" + h(STATUS[s]) + "</option>";
      }).join("") + "</select></label></div>" +
      '<div class="f"><label for="anote">Ghi chú của shop (khách không thấy)</label><textarea id="anote" rows="2" data-note>' + h(o.admin_note) + "</textarea></div>" +
      '<button class="btn btn-sm btn-line" type="button" data-save-note>Lưu ghi chú</button></div>' +
      '<div class="grid2"><div class="card pad"><h2>Khách hàng</h2><dl class="dl"><div><dt>Họ tên</dt><dd>' + h(o.customer_name) + "</dd></div>" +
      '<div><dt>Điện thoại</dt><dd><a href="tel:' + h(phone) + '">' + h(phone) + '</a> · <a href="https://zalo.me/' + h(phone) + '" target="_blank" rel="noopener">Zalo</a></dd></div>' +
      (o.email ? "<div><dt>Email</dt><dd>" + h(o.email) + "</dd></div>" : "") +
      "<div><dt>Địa chỉ</dt><dd>" + h(o.address) + "</dd></div>" + (o.note ? '<div><dt>Ghi chú</dt><dd class="hl">' + h(o.note) + "</dd></div>" : "") +
      "<div><dt>Tài khoản</dt><dd>" + (o.user_id ? "Khách có tài khoản" : "Khách vãng lai") + "</dd></div></dl></div>" +
      '<div class="card pad"><h2>Lịch sử</h2><ul class="timeline">' + events.map(function (e) {
        return "<li><b>" + h(STATUS[e.status] || e.status) + "</b> <small class=\"muted\">" + dateVi(e.created_at) + "</small>" + (e.note ? "<br>" + h(e.note) : "") + "</li>";
      }).join("") + "</ul>" + (src ? '<h2>Nguồn đơn</h2><dl class="dl small">' + src + "</dl>" : "") + "</div></div>" +
      '<div class="card pad"><h2>Sản phẩm</h2><table class="tbl"><thead><tr><th></th><th>Sản phẩm</th><th class="r">Đơn giá</th><th class="r">SL</th><th class="r">Thành tiền</th></tr></thead><tbody>' +
      items.map(function (i) {
        return '<tr><td class="thumb">' + (i.image ? '<img src="' + h(img(i.image)) + '" alt="">' : "") + "</td><td>" + h(i.product_name) + '<br><small class="muted">' + h(i.variant_name) + "</small></td>" +
          '<td class="r">' + money(i.price) + '</td><td class="r">' + i.qty + '</td><td class="r">' + money(i.line_total) + "</td></tr>";
      }).join("") + '</tbody><tfoot><tr><td colspan="4" class="r">Tạm tính</td><td class="r">' + money(o.items_total) + "</td></tr>" +
      '<tr><td colspan="4" class="r">Phí giao hàng</td><td class="r">' + money(o.shipping_fee) + "</td></tr>" +
      (o.discount ? '<tr><td colspan="4" class="r">Giảm giá</td><td class="r">-' + money(o.discount) + "</td></tr>" : "") +
      '<tr class="total"><td colspan="4" class="r">Thu hộ (COD)</td><td class="r">' + money(o.total) + "</td></tr></tfoot></table></div>" +
      (others.length ? '<div class="card pad no-print"><h2>Đơn khác cùng số điện thoại</h2><ul class="plain">' + others.map(function (x) {
        return '<li><a href="#order/' + h(x.code) + '">' + h(x.code) + "</a> · " + dateVi(x.created_at) + " · " + money(x.total) + ' · <span class="st st-' + x.status + '">' + h(STATUS[x.status]) + "</span></li>";
      }).join("") + "</ul></div>" : "");
    function setStatus(s) {
      if (s === o.status) return;
      if ((s === "cancelled" || s === "returned") && !window.confirm(STATUS[s] + " đơn " + o.code + "? Tồn kho sẽ được cộng lại và không mở lại đơn được.")) {
        $("[data-status]", el).value = o.status;
        return;
      }
      SB.from("orders").update({ status: s }).eq("id", o.id).then(function () { toast("Đã chuyển sang " + STATUS[s]); orderDetail(el, o.code); },
        function (e) { $("[data-status]", el).value = o.status; fail(e); });
    }
    $$("[data-set]", el).forEach(function (b) { b.addEventListener("click", function () { setStatus(b.dataset.set); }); });
    $("[data-status]", el).addEventListener("change", function (e) { setStatus(e.target.value); });
    $("[data-save-note]", el).addEventListener("click", function () {
      SB.from("orders").update({ admin_note: $("[data-note]", el).value.trim() || null }).eq("id", o.id).then(function () { toast("Đã lưu ghi chú"); }, fail);
    });
    $("[data-print]", el).addEventListener("click", function () { window.print(); });
  }

  /* ------------------------------------------------------------ products */
  var pst = { q: "", status: "", brand: "", page: 0 };
  VIEWS.products = function (el) {
    el.innerHTML = '<div class="head"><h1>Sản phẩm</h1><div class="head-act"><a class="btn btn-sm btn-dark" href="#product/new">+ Thêm sản phẩm</a></div></div>' +
      '<div class="toolbar"><input type="search" data-q placeholder="Tìm tên sản phẩm" value="' + h(pst.q) + '">' +
      '<select data-status><option value="">Mọi trạng thái</option><option value="active">Đang bán</option><option value="draft">Nháp</option><option value="hidden">Đã ẩn</option></select>' +
      '<select data-brand><option value="">Mọi thương hiệu</option></select></div><div class="card" data-list>' + loading() + '</div><div class="pager" data-pager></div>';
    $("[data-status]", el).value = pst.status;
    var all = [], vmap = {}, bmap = {};
    Promise.all([
      fetchAll(function () { return SB.from("products").select("id,slug,name,brand_id,status,images,is_featured,is_new,sort,updated_at").order("sort").order("id"); }),
      fetchAll(function () { return SB.from("variants").select("id,product_id,price,stock,is_active").order("id"); }),
      brands(),
    ]).then(function (r) {
      all = r[0];
      r[1].forEach(function (v) { if (v.is_active) (vmap[v.product_id] = vmap[v.product_id] || []).push(v); });
      r[2].forEach(function (b) { bmap[b.id] = b; });
      $("[data-brand]", el).innerHTML = '<option value="">Mọi thương hiệu</option>' + r[2].map(function (b) { return '<option value="' + b.id + '">' + h(b.name) + "</option>"; }).join("");
      $("[data-brand]", el).value = pst.brand;
      draw();
    }).catch(function (e) { $("[data-list]", el).innerHTML = '<p class="err pad">' + h(e.message) + "</p>"; });
    function draw() {
      var q = fold(pst.q);
      var list = all.filter(function (p) {
        return (!q || fold(p.name + " " + p.slug + " " + ((bmap[p.brand_id] || {}).name || "")).indexOf(q) >= 0) &&
          (!pst.status || p.status === pst.status) && (!pst.brand || String(p.brand_id) === pst.brand);
      });
      var pages = Math.max(1, Math.ceil(list.length / PER));
      if (pst.page >= pages) pst.page = pages - 1;
      var rows = list.slice(pst.page * PER, pst.page * PER + PER);
      $("[data-list]", el).innerHTML = rows.length ? '<table class="tbl"><thead><tr><th></th><th>Sản phẩm</th><th>Giá</th><th class="r">Tồn kho</th><th>Trạng thái</th><th></th></tr></thead><tbody>' +
        rows.map(function (p) {
          var vs = vmap[p.id] || [], im = (p.images || [])[0] || {};
          var prices = vs.map(function (v) { return v.price; });
          var lo = Math.min.apply(null, prices), hi = Math.max.apply(null, prices);
          var stock = vs.some(function (v) { return v.stock == null; }) ? "∞" : vs.reduce(function (s, v) { return s + v.stock; }, 0);
          return '<tr><td class="thumb">' + (im.path ? '<img src="' + h(img(im.thumb || im.path)) + '" alt="" loading="lazy">' : "") + "</td>" +
            '<td><a href="#product/' + p.id + '"><b>' + h(p.name) + "</b></a>" + (p.is_featured ? ' <small class="tag">Nổi bật</small>' : "") + (p.is_new ? ' <small class="tag">Mới</small>' : "") +
            '<br><small class="muted">' + h((bmap[p.brand_id] || {}).name || "—") + " · " + vs.length + " dung tích</small></td>" +
            "<td>" + (vs.length ? money(lo) + (hi > lo ? " – " + money(hi) : "") : '<span class="muted">Liên hệ</span>') + "</td>" +
            '<td class="r' + (stock === 0 ? " warn" : "") + '">' + stock + "</td>" +
            '<td><select class="mini" data-pstatus="' + p.id + '"><option value="active"' + (p.status === "active" ? " selected" : "") + '>Đang bán</option>' +
            '<option value="draft"' + (p.status === "draft" ? " selected" : "") + '>Nháp</option><option value="hidden"' + (p.status === "hidden" ? " selected" : "") + ">Đã ẩn</option></select></td>" +
            '<td class="acts"><a class="btn btn-sm btn-line" href="#product/' + p.id + '">Sửa</a><button class="btn btn-sm btn-line" type="button" data-dup="' + p.id + '">Nhân bản</button>' +
            '<button class="btn btn-sm btn-line danger" type="button" data-del="' + p.id + '">Xoá</button></td></tr>';
        }).join("") + "</tbody></table>" : '<p class="muted pad">' + (all.length ? "Không có sản phẩm phù hợp." : 'Chưa có sản phẩm. <a href="#product/new">Thêm sản phẩm đầu tiên</a>.') + "</p>";
      $("[data-pager]", el).innerHTML = (pages > 1 ? '<button class="btn btn-sm btn-line" data-pg="-1"' + (pst.page ? "" : " disabled") + '>← Trước</button><span>Trang ' + (pst.page + 1) + " / " + pages + "</span>" +
        '<button class="btn btn-sm btn-line" data-pg="1"' + (pst.page + 1 < pages ? "" : " disabled") + ">Sau →</button>" : "") + "<span>" + list.length + " sản phẩm</span>";
    }
    $("[data-q]", el).addEventListener("input", debounce(function (e) { pst.q = e.target.value; pst.page = 0; draw(); }, 200));
    $("[data-status]", el).addEventListener("change", function (e) { pst.status = e.target.value; pst.page = 0; draw(); });
    $("[data-brand]", el).addEventListener("change", function (e) { pst.brand = e.target.value; pst.page = 0; draw(); });
    el.addEventListener("change", function (e) {
      var id = e.target.dataset.pstatus;
      if (!id) return;
      SB.from("products").update({ status: e.target.value }).eq("id", id).then(function () {
        all.forEach(function (p) { if (String(p.id) === id) p.status = e.target.value; });
        toast("Đã đổi trạng thái");
        remindBuild();
      }, fail);
    });
    el.addEventListener("click", function (e) {
      var t = e.target;
      if (t.dataset.pg) { pst.page += +t.dataset.pg; draw(); }
      if (t.dataset.dup) duplicate(+t.dataset.dup);
      if (t.dataset.del) {
        var p = all.filter(function (x) { return x.id === +t.dataset.del; })[0];
        if (!window.confirm('Xoá hẳn "' + p.name + '"? (Đơn cũ vẫn giữ tên sản phẩm.)\nMuốn tạm ngừng bán thì chọn trạng thái "Đã ẩn" thay vì xoá.')) return;
        SB.from("products").delete().eq("id", p.id).then(function () {
          all = all.filter(function (x) { return x !== p; });
          toast("Đã xoá");
          remindBuild();
          draw();
        }, fail);
      }
    });
  };

  function freeSlug(base) {
    return SB.from("products").select("slug").ilike("slug", base + "*").then(function (rows) {
      var used = {};
      rows.forEach(function (r) { used[r.slug] = 1; });
      if (!used[base]) return base;
      for (var i = 2; ; i++) if (!used[base + "-" + i]) return base + "-" + i;
    });
  }
  function duplicate(id) {
    Promise.all([SB.from("products").select("*").eq("id", id), SB.from("variants").select("*").eq("product_id", id).order("sort").order("id"),
                 SB.from("product_categories").select("*").eq("product_id", id)]).then(function (r) {
      var p = r[0][0];
      return freeSlug(p.slug + "-ban-sao").then(function (slug) {
        var copy = {};
        ["name", "brand_id", "gender", "concentration", "scent_family", "notes", "short_desc", "description", "images", "is_featured", "is_new", "sort", "seo_title", "seo_desc"]
          .forEach(function (k) { copy[k] = p[k]; });
        copy.name = p.name + " (bản sao)";
        copy.slug = slug;
        copy.status = "draft";
        return SB.from("products").insert(copy).then(function (rows) {
          var nid = rows[0].id;
          var vs = r[1].map(function (v) { return { product_id: nid, name: v.name, price: v.price, compare_price: v.compare_price, stock: v.stock, sort: v.sort, is_active: v.is_active }; });
          var pcs = r[2].map(function (c) { return { product_id: nid, category_id: c.category_id }; });
          return (vs.length ? SB.from("variants").insert(vs) : Promise.resolve()).then(function () {
            return pcs.length ? SB.from("product_categories").insert(pcs) : null;
          }).then(function () { toast("Đã nhân bản (trạng thái Nháp)"); location.hash = "#product/" + nid; });
        });
      });
    }).catch(fail);
  }

  // description: plain text paragraphs ↔ simple HTML
  function toHtml(text) {
    if (!text) return null;
    if (/<[a-z][\s\S]*>/i.test(text)) return text;
    return text.split(/\n\s*\n/).map(function (p) { return "<p>" + h(p.trim()).replace(/\n/g, "<br>") + "</p>"; }).join("");
  }
  function fromHtml(html) {
    if (!html) return "";
    if (!/^(\s*<p>([^<]|<br>)*<\/p>\s*)+$/.test(html)) return html;   // real HTML: edit as is
    return html.replace(/<\/p>\s*<p>/g, "\n\n").replace(/<br>/g, "\n").replace(/<\/?p>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  }

  VIEWS.product = function (el, id) {
    var isNew = !id || id === "new";
    el.innerHTML = loading();
    Promise.all([
      brands(true), categories(true),
      isNew ? [null] : SB.from("products").select("*").eq("id", id),
      isNew ? [] : SB.from("variants").select("*").eq("product_id", id).order("sort").order("id"),
      isNew ? [] : SB.from("product_categories").select("category_id").eq("product_id", id),
    ]).then(function (r) {
      var p = r[2][0];
      if (!isNew && !p) { el.innerHTML = '<p class="pad">Không tìm thấy sản phẩm. <a href="#products">← Danh sách</a></p>'; return; }
      productForm(el, p || { status: "active", notes: {}, images: [], sort: 0 }, r[3].length || !isNew ? r[3] : [{ name: "", price: null, stock: null, is_active: true }],
                  r[2][0] ? r[4].map(function (x) { return x.category_id; }) : [], r[0], r[1], isNew);
    }).catch(function (e) { el.innerHTML = '<p class="err pad">' + h(e.message) + "</p>"; });
  };

  function productForm(el, p, variants, catIds, brandList, catList, isNew) {
    var V = variants.map(function (v) { return Object.assign({}, v); });
    var origIds = variants.filter(function (v) { return v.id; }).map(function (v) { return v.id; });
    var IM = (p.images || []).slice();
    var notes = p.notes || {};
    var CONC = ["EDP", "EDT", "Parfum", "Extrait de Parfum", "EDC", "Body Mist"];
    var FAM = ["Hương gỗ", "Hương hoa cỏ", "Hương phương Đông", "Hương cam chanh", "Hương thơm mát", "Hương ngọt", "Hương da thuộc", "Hương biển", "Hương xạ hương"];
    el.innerHTML = '<form class="pform" novalidate><div class="head"><div><a class="back" href="#products">← Sản phẩm</a><h1>' + (isNew ? "Thêm sản phẩm" : h(p.name)) + "</h1></div>" +
      '<div class="head-act">' + (isNew ? "" : '<a class="btn btn-sm btn-line" href="' + h(siteUrl("san-pham/" + p.slug + "/")) + '" target="_blank" rel="noopener">Xem trên web ↗</a>') + "</div></div>" +
      '<div class="pgrid"><div class="pcol">' +
      '<section class="card pad"><h2>Thông tin</h2><div class="form">' +
      '<div class="f wide"><label for="p-name">Tên sản phẩm *</label><input id="p-name" name="name" value="' + h(p.name) + '" maxlength="200" placeholder="VD: Dior Sauvage EDP"></div>' +
      '<div class="f wide"><label for="p-slug">Đường dẫn</label><div class="slug-row"><span class="muted">/san-pham/</span><input id="p-slug" name="slug" value="' + h(p.slug) + '" data-slug-from="name" spellcheck="false"></div>' +
      '<small class="hint">Tự tạo từ tên. Đổi đường dẫn của sản phẩm đã bán sẽ làm link cũ (quảng cáo, Google) báo 404.</small></div>' +
      '<div class="f"><label for="p-brand">Thương hiệu</label><select id="p-brand" name="brand_id"><option value="">— Không —</option>' +
      brandList.map(function (b) { return '<option value="' + b.id + '"' + (b.id === p.brand_id ? " selected" : "") + ">" + h(b.name) + "</option>"; }).join("") + "</select>" +
      '<small class="hint"><a href="#brands">Quản lý thương hiệu</a></small></div>' +
      '<div class="f"><label for="p-gender">Giới tính</label><select id="p-gender" name="gender"><option value="">—</option>' +
      Object.keys(GENDERS).map(function (g) { return '<option value="' + g + '"' + (g === p.gender ? " selected" : "") + ">" + GENDERS[g] + "</option>"; }).join("") + "</select></div>" +
      '<div class="f"><label for="p-conc">Nồng độ</label><input id="p-conc" name="concentration" list="dl-conc" value="' + h(p.concentration) + '"></div>' +
      '<div class="f"><label for="p-fam">Nhóm hương</label><input id="p-fam" name="scent_family" list="dl-fam" value="' + h(p.scent_family) + '"></div>' +
      '<datalist id="dl-conc">' + CONC.map(function (c) { return '<option value="' + h(c) + '">'; }).join("") + "</datalist>" +
      '<datalist id="dl-fam">' + FAM.map(function (c) { return '<option value="' + h(c) + '">'; }).join("") + "</datalist>" +
      '<div class="f wide"><label for="p-short">Mô tả ngắn</label><textarea id="p-short" name="short_desc" rows="2" maxlength="500">' + h(p.short_desc) + "</textarea>" +
      '<small class="hint">Hiện dưới tên sản phẩm và trong kết quả Google.</small></div>' +
      '<div class="f wide"><label for="p-desc">Mô tả chi tiết</label><textarea id="p-desc" name="description" rows="8">' + h(fromHtml(p.description)) + "</textarea>" +
      '<small class="hint">Viết bình thường, cách 1 dòng trống để sang đoạn mới. (Biết HTML thì có thể dùng &lt;b&gt;, &lt;ul&gt;&lt;li&gt;…)</small></div></div></section>' +
      '<section class="card pad"><h2>Ảnh sản phẩm</h2><div class="imgs" data-imgs></div>' +
      '<label class="drop" data-drop><input type="file" accept="image/*" multiple hidden data-files><b>+ Chọn ảnh</b> hoặc kéo thả vào đây' +
      '<small class="muted">Ảnh vuông đẹp nhất. Tự nén còn ~100–200 KB (webp) trước khi tải lên.</small></label></section>' +
      '<section class="card pad"><h2>Dung tích &amp; giá</h2><div data-variants></div><button class="btn btn-sm btn-line" type="button" data-addv>+ Thêm dung tích</button>' +
      '<small class="hint block">Giá nhập dạng 450000, 450.000, 450k hoặc 2,65tr. Tồn kho để trống = không theo dõi kho (luôn còn hàng).</small></section>' +
      '<section class="card pad"><h2>Tầng hương</h2><div class="form">' +
      '<div class="f wide"><label for="n-top">Hương đầu</label><input id="n-top" name="n_top" value="' + h(notes.top) + '"></div>' +
      '<div class="f wide"><label for="n-mid">Hương giữa</label><input id="n-mid" name="n_middle" value="' + h(notes.middle) + '"></div>' +
      '<div class="f wide"><label for="n-base">Hương cuối</label><input id="n-base" name="n_base" value="' + h(notes.base) + '"></div></div></section>' +
      '<section class="card pad"><details><summary><b>SEO (tuỳ chọn)</b></summary><div class="form">' +
      '<div class="f wide"><label for="p-st">Tiêu đề trên Google</label><input id="p-st" name="seo_title" value="' + h(p.seo_title) + '" maxlength="120" placeholder="Để trống = tên sản phẩm"></div>' +
      '<div class="f wide"><label for="p-sd">Mô tả trên Google</label><textarea id="p-sd" name="seo_desc" rows="2" maxlength="300" placeholder="Để trống = mô tả ngắn">' + h(p.seo_desc) + "</textarea></div></div></details></section>" +
      '</div><aside class="pside"><section class="card pad"><h2>Hiển thị</h2>' +
      '<div class="f"><label for="p-status">Trạng thái</label><select id="p-status" name="status"><option value="active">Đang bán</option><option value="draft">Nháp (chưa hiện)</option><option value="hidden">Đã ẩn</option></select></div>' +
      '<label class="chk"><input type="checkbox" name="is_featured"' + (p.is_featured ? " checked" : "") + "> Sản phẩm nổi bật (trang chủ)</label>" +
      '<label class="chk"><input type="checkbox" name="is_new"' + (p.is_new ? " checked" : "") + "> Hàng mới về</label>" +
      '<div class="f"><label for="p-sort">Thứ tự</label><input id="p-sort" name="sort" inputmode="numeric" value="' + h(p.sort || 0) + '"><small class="hint">Số nhỏ hiện trước</small></div></section>' +
      '<section class="card pad"><h2>Danh mục</h2><div class="cats">' + catTree(catList).map(function (t) {
        return '<label class="chk' + (t.depth ? " sub" : "") + '"><input type="checkbox" name="cat" value="' + t.c.id + '"' + (catIds.indexOf(t.c.id) >= 0 ? " checked" : "") + "> " + h(t.c.name) + "</label>";
      }).join("") + '</div><small class="hint"><a href="#categories">Quản lý danh mục</a></small></section></aside></div>' +
      '<div class="savebar"><p class="err" hidden></p><button class="btn btn-dark" type="submit">' + (isNew ? "Thêm sản phẩm" : "Lưu thay đổi") + "</button>" +
      '<a class="btn btn-line" href="#products">Huỷ</a></div></form>';
    var form = $("form", el);
    form.elements.status.value = p.status || "active";
    bindForm(form, []);
    var err = $(".savebar .err", el);

    function drawImgs() {
      $("[data-imgs]", el).innerHTML = IM.length ? IM.map(function (im, i) {
        return '<div class="im" data-i="' + i + '">' + (im.uploading ? '<span class="muted">Đang tải…</span>' : '<img src="' + h(img(im.thumb || im.path)) + '" alt="">') +
          (i === 0 ? '<span class="main-tag">Ảnh chính</span>' : "") + '<div class="im-act">' +
          '<button type="button" data-mv="-1" title="Lên trước"' + (i ? "" : " disabled") + '>←</button><button type="button" data-mv="1" title="Ra sau"' + (i < IM.length - 1 ? "" : " disabled") + ">→</button>" +
          '<button type="button" data-rm title="Bỏ ảnh">×</button></div></div>';
      }).join("") : '<p class="muted">Chưa có ảnh.</p>';
    }
    function addFiles(files) {
      Array.prototype.forEach.call(files, function (file) {
        var slot = { uploading: true };
        IM.push(slot);
        drawImgs();
        uploadProductImage(file).then(function (r) {
          slot.uploading = false;
          slot.path = r.path;
          slot.thumb = r.thumb;
          slot.alt = "";
          drawImgs();
        }, function (e) { IM.splice(IM.indexOf(slot), 1); drawImgs(); fail(e); });
      });
    }
    $("[data-files]", el).addEventListener("change", function (e) { addFiles(e.target.files); e.target.value = ""; });
    var drop = $("[data-drop]", el);
    drop.addEventListener("dragover", function (e) { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", function () { drop.classList.remove("over"); });
    drop.addEventListener("drop", function (e) { e.preventDefault(); drop.classList.remove("over"); addFiles(e.dataTransfer.files); });
    $("[data-imgs]", el).addEventListener("click", function (e) {
      var box = e.target.closest("[data-i]");
      if (!box) return;
      var i = +box.dataset.i;
      if (e.target.hasAttribute("data-rm")) IM.splice(i, 1);
      if (e.target.dataset.mv) { var j = i + +e.target.dataset.mv; var t = IM[i]; IM[i] = IM[j]; IM[j] = t; }
      drawImgs();
    });

    function syncV() {
      $$("[data-v]", el).forEach(function (row) {
        var v = V[+row.dataset.v];
        v.name = $('[name="v_name"]', row).value;
        v._price = $('[name="v_price"]', row).value;
        v._compare = $('[name="v_compare"]', row).value;
        v._stock = $('[name="v_stock"]', row).value;
        v.sku = $('[name="v_sku"]', row).value;
        v.is_active = $('[name="v_active"]', row).checked;
      });
    }
    function drawV() {
      $("[data-variants]", el).innerHTML = V.length ? '<div class="vtable"><div class="vrow vhead"><span>Dung tích / loại *</span><span>Giá bán *</span><span>Giá gạch</span><span>Tồn kho</span><span>Mã SKU</span><span>Bán</span><span></span></div>' +
        V.map(function (v, i) {
          var val = function (k, raw) { return h(v["_" + k] !== undefined ? v["_" + k] : raw); };
          // <small> captions only show on phones, where the header row is hidden
          return '<div class="vrow" data-v="' + i + '"><label class="vc vname"><small>Dung tích / loại</small><input name="v_name" value="' + h(v.name) + '" placeholder="10ml / Fullbox 100ml"></label>' +
            '<label class="vc"><small>Giá bán</small><input name="v_price" value="' + val("price", num(v.price)) + '" inputmode="numeric" placeholder="450000" data-money></label>' +
            '<label class="vc"><small>Giá gạch</small><input name="v_compare" value="' + val("compare", num(v.compare_price)) + '" inputmode="numeric" placeholder="—" data-money></label>' +
            '<label class="vc"><small>Tồn kho</small><input name="v_stock" value="' + val("stock", v.stock == null ? "" : v.stock) + '" inputmode="numeric" placeholder="∞"></label>' +
            '<label class="vc"><small>Mã SKU</small><input name="v_sku" value="' + h(v.sku) + '" placeholder="—"></label>' +
            '<label class="chk"><input type="checkbox" name="v_active"' + (v.is_active !== false ? " checked" : "") + '><small class="m-only">Đang bán</small></label>' +
            '<span class="vact"><button type="button" data-vmv="-1" title="Lên"' + (i ? "" : " disabled") + '>↑</button><button type="button" data-vmv="1" title="Xuống"' + (i < V.length - 1 ? "" : " disabled") + ">↓</button>" +
            '<button type="button" data-vrm title="Xoá dòng">×</button></span></div>';
        }).join("") + "</div>" : '<p class="muted">Chưa có dung tích — sản phẩm sẽ hiện "Liên hệ".</p>';
      bindForm($("[data-variants]", el), []);
    }
    $("[data-addv]", el).addEventListener("click", function () { syncV(); V.push({ name: "", is_active: true }); drawV(); $$('[name="v_name"]', el).pop().focus(); });
    $("[data-variants]", el).addEventListener("click", function (e) {
      var row = e.target.closest("[data-v]");
      if (!row) return;
      syncV();
      var i = +row.dataset.v;
      if (e.target.hasAttribute("data-vrm")) V.splice(i, 1);
      if (e.target.dataset.vmv) { var j = i + +e.target.dataset.vmv; var t = V[i]; V[i] = V[j]; V[j] = t; }
      drawV();
    });
    drawImgs();
    drawV();

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      syncV();
      err.hidden = true;
      var f = form.elements;
      var row, vrows;
      try {
        if (IM.some(function (x) { return x.uploading; })) throw new Error("Ảnh đang tải lên, chờ chút rồi lưu");
        var name = f.name.value.trim(), slug = f.slug.value.trim() || slugify(name);
        if (!name) throw new Error("Vui lòng nhập tên sản phẩm");
        if (!SLUG_RE.test(slug)) throw new Error("Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang");
        var sort = parseIntOrNull(f.sort.value);
        if (isNaN(sort)) throw new Error("Thứ tự phải là số");
        row = { name: name, slug: slug, brand_id: f.brand_id.value ? +f.brand_id.value : null, gender: f.gender.value || null,
                concentration: f.concentration.value.trim() || null, scent_family: f.scent_family.value.trim() || null,
                notes: { top: f.n_top.value.trim(), middle: f.n_middle.value.trim(), base: f.n_base.value.trim() },
                short_desc: f.short_desc.value.trim() || null, description: toHtml(f.description.value.trim()),
                images: IM.map(function (x) { return { path: x.path, thumb: x.thumb || x.path, alt: x.alt || "" }; }),
                status: f.status.value, is_featured: f.is_featured.checked, is_new: f.is_new.checked, sort: sort || 0,
                seo_title: f.seo_title.value.trim() || null, seo_desc: f.seo_desc.value.trim() || null };
        vrows = V.filter(function (v) { return (v.name || "").trim() || (v._price || "").trim(); }).map(function (v, i) {
          var label = (v.name || "").trim() || "dòng " + (i + 1);
          var price = parseMoney(v._price), compare = parseMoney(v._compare), stock = parseIntOrNull(v._stock);
          if (!(v.name || "").trim()) throw new Error("Nhập tên dung tích cho " + label);
          if (price === null || isNaN(price)) throw new Error("Giá bán của " + label + " không hợp lệ");
          if (compare !== null && isNaN(compare)) throw new Error("Giá gạch của " + label + " không hợp lệ");
          if (stock !== null && isNaN(stock)) throw new Error("Tồn kho của " + label + " phải là số ≥ 0 (để trống = không theo dõi)");
          return { id: v.id, name: v.name.trim(), price: price, compare_price: compare && compare > price ? compare : null, stock: stock,
                   sku: (v.sku || "").trim() || null, is_active: v.is_active !== false, sort: i };
        });
      } catch (e2) { err.textContent = e2.message; err.hidden = false; return; }
      var cats = $$('[name="cat"]:checked', form).map(function (c) { return +c.value; });
      var btn = $("button[type=submit]", form);
      btn.disabled = true;
      btn.textContent = "Đang lưu…";
      var pid = isNew ? null : p.id;
      (isNew ? SB.from("products").insert(row) : SB.from("products").update(row).eq("id", pid)).then(function (rows) {
        pid = rows[0].id;
        var keep = vrows.filter(function (v) { return v.id; }).map(function (v) { return v.id; });
        var gone = origIds.filter(function (x) { return keep.indexOf(x) < 0; });
        return (gone.length ? SB.from("variants").delete().in("id", gone) : Promise.resolve()).then(function () {
          return seq(vrows, function (v) {
            var data = { product_id: pid, name: v.name, price: v.price, compare_price: v.compare_price, stock: v.stock, sku: v.sku, is_active: v.is_active, sort: v.sort };
            return v.id ? SB.from("variants").update(data).eq("id", v.id) : SB.from("variants").insert(data);
          });
        }).then(function () { return SB.from("product_categories").delete().eq("product_id", pid); })
          .then(function () { return cats.length ? SB.from("product_categories").insert(cats.map(function (c) { return { product_id: pid, category_id: c }; })) : null; });
      }).then(function () {
        toast(isNew ? "Đã thêm sản phẩm" : "Đã lưu");
        remindBuild();
        if (isNew) location.hash = "#product/" + pid; else VIEWS.product(el, String(pid));
      }, function (e2) {
        err.textContent = e2.message + (pid && isNew ? " (sản phẩm đã được tạo — mở lại để sửa tiếp)" : "");
        err.hidden = false;
        btn.disabled = false;
        btn.textContent = isNew ? "Thêm sản phẩm" : "Lưu thay đổi";
        if (pid && isNew) location.hash = "#product/" + pid;
      });
    });
  }

  /* ------------------------------------------------------------ brands / categories */
  VIEWS.brands = function (el) {
    var fields = [
      { k: "name", label: "Tên thương hiệu", required: true },
      { k: "slug", label: "Đường dẫn", type: "slug", required: true, hint: "/thuong-hieu/<b>đường-dẫn</b>/" },
      { k: "logo", label: "Logo", type: "image", folder: "brands", max: [400, 400] },
      { k: "description", label: "Giới thiệu", type: "textarea" },
      { k: "sort", label: "Thứ tự", type: "number" },
      { k: "is_active", label: "Hiển thị trên web", type: "check" },
    ];
    el.innerHTML = '<div class="head"><h1>Thương hiệu</h1><div class="head-act"><button class="btn btn-sm btn-dark" type="button" data-add>+ Thêm thương hiệu</button></div></div><div class="card" data-list>' + loading() + "</div>";
    function load() {
      Promise.all([brands(true), fetchAll(function () { return SB.from("products").select("id,brand_id"); })]).then(function (r) {
        var cnt = {};
        r[1].forEach(function (p) { cnt[p.brand_id] = (cnt[p.brand_id] || 0) + 1; });
        $("[data-list]", el).innerHTML = r[0].length ? '<table class="tbl"><thead><tr><th></th><th>Tên</th><th>Đường dẫn</th><th class="r">Sản phẩm</th><th class="r">Thứ tự</th><th>Hiện</th><th></th></tr></thead><tbody>' +
          r[0].map(function (b) {
            return '<tr><td class="thumb">' + (b.logo ? '<img src="' + h(img(b.logo)) + '" alt="">' : "") + "</td><td><b>" + h(b.name) + '</b></td><td class="muted">' + h(b.slug) + "</td>" +
              '<td class="r">' + (cnt[b.id] || 0) + '</td><td class="r">' + b.sort + "</td><td>" + (b.is_active ? "✓" : '<span class="muted">Ẩn</span>') + "</td>" +
              '<td class="acts"><button class="btn btn-sm btn-line" type="button" data-edit="' + b.id + '">Sửa</button><button class="btn btn-sm btn-line danger" type="button" data-del="' + b.id + '">Xoá</button></td></tr>';
          }).join("") + "</tbody></table>" : '<p class="muted pad">Chưa có thương hiệu.</p>';
        el.onclick = function (e) {
          var t = e.target;
          var b = r[0].filter(function (x) { return x.id === +(t.dataset.edit || t.dataset.del); })[0];
          if (t.hasAttribute("data-add")) editRow("brands", "Thêm thương hiệu", fields, { is_active: true, sort: 0 }, load);
          if (t.dataset.edit) editRow("brands", "Sửa thương hiệu", fields, b, load);
          if (t.dataset.del) delRow("brands", b.id, 'thương hiệu "' + b.name + '"' + (cnt[b.id] ? " (" + cnt[b.id] + " sản phẩm sẽ không còn thương hiệu)" : ""), load);
        };
      }).catch(fail);
    }
    load();
  };

  VIEWS.categories = function (el) {
    el.innerHTML = '<div class="head"><h1>Danh mục</h1><div class="head-act"><button class="btn btn-sm btn-dark" type="button" data-add>+ Thêm danh mục</button></div></div><div class="card" data-list>' + loading() + "</div>";
    function load() {
      Promise.all([categories(true), fetchAll(function () { return SB.from("product_categories").select("product_id,category_id"); })]).then(function (r) {
        var cats = r[0], cnt = {};
        r[1].forEach(function (x) { cnt[x.category_id] = (cnt[x.category_id] || 0) + 1; });
        var fields = [
          { k: "name", label: "Tên danh mục", required: true },
          { k: "slug", label: "Đường dẫn", type: "slug", required: true, hint: "/danh-muc/<b>đường-dẫn</b>/" },
          { k: "parent_id", label: "Thuộc danh mục", type: "select", numeric: true, options: [["", "— Danh mục gốc —"]].concat(cats.filter(function (c) { return !c.parent_id; }).map(function (c) { return [c.id, c.name]; })) },
          { k: "image", label: "Ảnh (ô danh mục trang chủ)", type: "image", folder: "categories", max: [800, 800] },
          { k: "description", label: "Mô tả", type: "textarea" },
          { k: "sort", label: "Thứ tự", type: "number" },
          { k: "is_active", label: "Hiển thị trên web", type: "check" },
        ];
        $("[data-list]", el).innerHTML = cats.length ? '<table class="tbl"><thead><tr><th></th><th>Tên</th><th>Đường dẫn</th><th class="r">Sản phẩm</th><th class="r">Thứ tự</th><th>Hiện</th><th></th></tr></thead><tbody>' +
          catTree(cats).map(function (t) {
            var c = t.c;
            return '<tr><td class="thumb">' + (c.image ? '<img src="' + h(img(c.image)) + '" alt="">' : "") + "</td><td>" + (t.depth ? '<span class="muted">└ </span>' : "") + "<b>" + h(c.name) + "</b></td>" +
              '<td class="muted">' + h(c.slug) + '</td><td class="r">' + (cnt[c.id] || 0) + '</td><td class="r">' + c.sort + "</td><td>" + (c.is_active ? "✓" : '<span class="muted">Ẩn</span>') + "</td>" +
              '<td class="acts"><button class="btn btn-sm btn-line" type="button" data-edit="' + c.id + '">Sửa</button><button class="btn btn-sm btn-line danger" type="button" data-del="' + c.id + '">Xoá</button></td></tr>';
          }).join("") + "</tbody></table>" : '<p class="muted pad">Chưa có danh mục.</p>';
        el.onclick = function (e) {
          var t = e.target;
          var c = cats.filter(function (x) { return x.id === +(t.dataset.edit || t.dataset.del); })[0];
          if (t.hasAttribute("data-add")) editRow("categories", "Thêm danh mục", fields, { is_active: true, sort: 0 }, load);
          if (t.dataset.edit) editRow("categories", "Sửa danh mục", fields.map(function (f) {
            return f.k !== "parent_id" ? f : Object.assign({}, f, { options: f.options.filter(function (o) { return o[0] !== c.id; }) });
          }), c, load);
          if (t.dataset.del) delRow("categories", c.id, 'danh mục "' + c.name + '"' + (cnt[c.id] ? " (sản phẩm vẫn giữ, chỉ bỏ khỏi danh mục này)" : ""), load);
        };
      }).catch(fail);
    }
    load();
  };

  /* ------------------------------------------------------------ menus */
  var mst = { menu: "main" };
  VIEWS.menus = function (el) {
    el.innerHTML = '<div class="head"><h1>Menu</h1><div class="head-act"><button class="btn btn-sm btn-dark" type="button" data-add>+ Thêm mục</button></div></div>' +
      '<div class="tabs"><button type="button" data-menu="main">Menu chính (đầu trang)</button><button type="button" data-menu="footer">Menu chân trang</button></div>' +
      '<div class="card" data-list>' + loading() + "</div>";
    var rows = [], cats = [], brs = [];
    function links() {
      return [["", "— Chọn nhanh trang —"], ["/", "Trang chủ"], ["/cua-hang/", "Cửa hàng (tất cả sản phẩm)"], ["/cua-hang/?sale=1", "Đang giảm giá"],
              ["/thuong-hieu/", "Tất cả thương hiệu"], ["/tra-cuu-don/", "Tra cứu đơn hàng"], ["/gio-hang/", "Giỏ hàng"]]
        .concat(cats.map(function (c) { return ["/danh-muc/" + c.slug + "/", "Danh mục: " + c.name]; }))
        .concat(brs.map(function (b) { return ["/thuong-hieu/" + b.slug + "/", "Thương hiệu: " + b.name]; }));
    }
    function siblings(m) {
      return rows.filter(function (x) { return x.menu === m.menu && (x.parent_id || null) === (m.parent_id || null); })
        .sort(function (a, b) { return a.sort - b.sort || a.id - b.id; });
    }
    function load() {
      Promise.all([fetchAll(function () { return SB.from("menus").select("*").order("sort").order("id"); }), categories(), brands()]).then(function (r) {
        rows = r[0]; cats = r[1]; brs = r[2];
        draw();
      }).catch(fail);
    }
    function draw() {
      $$("[data-menu]", el).forEach(function (b) { b.classList.toggle("on", b.dataset.menu === mst.menu); });
      var top = rows.filter(function (m) { return m.menu === mst.menu && !m.parent_id; }).sort(function (a, b) { return a.sort - b.sort || a.id - b.id; });
      function item(m, depth, i, n) {
        return '<li class="mi' + (m.is_active ? "" : " off") + '"><div class="mi-row"><span class="mi-label">' + (depth ? "└ " : "") + "<b>" + h(m.label) + '</b> <small class="muted">' + h(m.url) + "</small>" +
          (m.is_active ? "" : ' <small class="tag">Ẩn</small>') + '</span><span class="acts"><button class="btn btn-sm btn-line" type="button" data-up="' + m.id + '"' + (i ? "" : " disabled") + ' title="Lên">↑</button>' +
          '<button class="btn btn-sm btn-line" type="button" data-down="' + m.id + '"' + (i < n - 1 ? "" : " disabled") + ' title="Xuống">↓</button>' +
          (depth || mst.menu !== "main" ? "" : '<button class="btn btn-sm btn-line" type="button" data-child="' + m.id + '">+ Mục con</button>') +
          '<button class="btn btn-sm btn-line" type="button" data-edit="' + m.id + '">Sửa</button><button class="btn btn-sm btn-line danger" type="button" data-del="' + m.id + '">Xoá</button></span></div>' +
          (depth ? "" : (function () {
            var kids = siblings({ menu: m.menu, parent_id: m.id });
            return kids.length ? '<ul class="mi-kids">' + kids.map(function (k, j) { return item(k, 1, j, kids.length); }).join("") + "</ul>" : "";
          })()) + "</li>";
      }
      $("[data-list]", el).innerHTML = top.length ? '<ul class="menu-tree">' + top.map(function (m, i) { return item(m, 0, i, top.length); }).join("") + "</ul>"
        : '<div class="pad"><p class="muted">Chưa có mục nào — web đang tự dùng ' + (mst.menu === "main" ? "danh sách danh mục + Thương hiệu" : "Cửa hàng + Tra cứu đơn hàng") + " làm menu.</p>" +
          (mst.menu === "main" ? '<button class="btn btn-sm btn-line" type="button" data-seed>Tạo menu từ danh mục hiện có</button>' : "") + "</div>";
    }
    function form(m) {
      var parents = rows.filter(function (x) { return x.menu === m.menu && !x.parent_id && x.id !== m.id; });
      var fields = [
        { k: "label", label: "Chữ hiển thị", required: true },
        { k: "url", label: "Liên kết", required: true, placeholder: "/danh-muc/nuoc-hoa-nam/", hint: "Đường dẫn trong web (bắt đầu bằng /) hoặc link ngoài https://…" },
        { k: "parent_id", label: "Nằm trong", type: "select", numeric: true, options: [["", "— Mục chính —"]].concat(parents.map(function (x) { return [x.id, x.label]; })) },
        { k: "is_active", label: "Hiển thị", type: "check" },
      ];
      if (m.menu !== "main") fields.splice(2, 1);
      var data = Object.assign({}, m);
      var title = m.id ? "Sửa mục menu" : "Thêm mục menu";
      editRow("menus", title, fields, data, load);
      // quick-pick select under the URL field
      var urlInput = $('.modal [name="url"]');
      var pick = document.createElement("select");
      pick.className = "pick";
      pick.innerHTML = links().map(function (l) { return '<option value="' + h(l[0]) + '">' + h(l[1]) + "</option>"; }).join("");
      pick.addEventListener("change", function () {
        if (!pick.value) return;
        urlInput.value = pick.value;
        var lab = $('.modal [name="label"]');
        if (!lab.value) lab.value = pick.options[pick.selectedIndex].text.replace(/^(Danh mục|Thương hiệu): /, "");
      });
      urlInput.parentNode.insertBefore(pick, urlInput.nextSibling);
    }
    function move(m, dir) {
      var sib = siblings(m), i = sib.indexOf(m), j = i + dir;
      if (j < 0 || j >= sib.length) return;
      sib.splice(j, 0, sib.splice(i, 1)[0]);
      seq(sib, function (x, k) { return x.sort === k ? null : SB.from("menus").update({ sort: k }).eq("id", x.id).then(function () { x.sort = k; }); })
        .then(function () { remindBuild(); draw(); }, fail);
    }
    el.onclick = function (e) {
      var t = e.target;
      var m = rows.filter(function (x) { return x.id === +(t.dataset.edit || t.dataset.del || t.dataset.up || t.dataset.down || t.dataset.child); })[0];
      var next = function (menu, parent) { return siblings({ menu: menu, parent_id: parent }).reduce(function (s, x) { return Math.max(s, x.sort + 1); }, 0); };
      if (t.dataset.menu) { mst.menu = t.dataset.menu; draw(); }
      else if (t.hasAttribute("data-add")) form({ menu: mst.menu, is_active: true, sort: next(mst.menu, null) });
      else if (t.dataset.child) form({ menu: mst.menu, parent_id: m.id, is_active: true, sort: next(mst.menu, m.id) });
      else if (t.dataset.edit) form(m);
      else if (t.dataset.del) delRow("menus", m.id, 'mục "' + m.label + '"' + (siblings({ menu: m.menu, parent_id: m.id }).length ? " và các mục con" : ""), load);
      else if (t.dataset.up) move(m, -1);
      else if (t.dataset.down) move(m, 1);
      else if (t.hasAttribute("data-seed")) {
        var items = cats.filter(function (c) { return !c.parent_id && c.is_active; }).map(function (c, i) { return { menu: "main", label: c.name, url: "/danh-muc/" + c.slug + "/", sort: i }; });
        items.push({ menu: "main", label: "Thương hiệu", url: "/thuong-hieu/", sort: items.length });
        SB.from("menus").insert(items).then(function () { toast("Đã tạo menu"); remindBuild(); load(); }, fail);
      }
    };
    load();
  };

  /* ------------------------------------------------------------ banners */
  VIEWS.banners = function (el) {
    var POS = [["home_hero", "Banner chính trang chủ (chạy slide)"]];
    var fields = [
      { k: "image", label: "Ảnh cho máy tính *", type: "image", folder: "banners", max: [1920, 1200], hint: "Khuyên dùng 1600 × 600" },
      { k: "image_mobile", label: "Ảnh cho điện thoại", type: "image", folder: "banners", max: [1080, 1350], hint: "Khuyên dùng 800 × 600 (hoặc 4:5). Bỏ trống = dùng ảnh máy tính" },
      { k: "title", label: "Mô tả ngắn (đọc bởi Google / người khiếm thị)" },
      { k: "link", label: "Bấm vào đi tới", placeholder: "/cua-hang/?sale=1" },
      { k: "position", label: "Vị trí", type: "select", options: POS },
      { k: "sort", label: "Thứ tự", type: "number" },
      { k: "starts_at", label: "Bắt đầu hiện (tuỳ chọn)", type: "datetime" },
      { k: "ends_at", label: "Ngừng hiện (tuỳ chọn)", type: "datetime" },
      { k: "is_active", label: "Bật", type: "check" },
    ];
    el.innerHTML = '<div class="head"><h1>Banner</h1><div class="head-act"><button class="btn btn-sm btn-dark" type="button" data-add>+ Thêm banner</button></div></div>' +
      '<p class="muted">Banner hẹn giờ chỉ đổi trên web ở lần Build lại kế tiếp sau thời điểm đó.</p><div data-list>' + loading() + "</div>";
    function load() {
      fetchAll(function () { return SB.from("banners").select("*").order("position").order("sort").order("id"); }).then(function (rows) {
        $("[data-list]", el).innerHTML = rows.length ? '<div class="banners">' + rows.map(function (b) {
          return '<div class="card bn' + (b.is_active ? "" : " off") + '"><img src="' + h(img(b.image)) + '" alt=""><div class="pad"><b>' + h(b.title || "(không tiêu đề)") + "</b>" +
            '<br><small class="muted">' + h(b.link || "→ /cua-hang/") + " · thứ tự " + b.sort + (b.image_mobile ? " · có ảnh điện thoại" : "") +
            (b.starts_at || b.ends_at ? "<br>" + (b.starts_at ? "từ " + dateVi(b.starts_at) : "") + (b.ends_at ? " đến " + dateVi(b.ends_at) : "") : "") + (b.is_active ? "" : " · Đang tắt") + "</small>" +
            '<div class="acts"><button class="btn btn-sm btn-line" type="button" data-edit="' + b.id + '">Sửa</button><button class="btn btn-sm btn-line danger" type="button" data-del="' + b.id + '">Xoá</button></div></div></div>';
        }).join("") + "</div>" : '<p class="muted card pad">Chưa có banner — trang chủ hiện khối chữ tên shop + nút Mua sắm.</p>';
        el.onclick = function (e) {
          var t = e.target;
          var b = rows.filter(function (x) { return x.id === +(t.dataset.edit || t.dataset.del); })[0];
          if (t.hasAttribute("data-add")) editRow("banners", "Thêm banner", fields, { position: "home_hero", is_active: true, sort: rows.length }, load);
          if (t.dataset.edit) editRow("banners", "Sửa banner", fields, b, load);
          if (t.dataset.del) delRow("banners", b.id, "banner này", load);
        };
      }).catch(fail);
    }
    load();
  };

  /* ------------------------------------------------------------ settings */
  VIEWS.settings = function (el) {
    var KEYS = [
      { k: "shop_name", label: "Tên shop", required: true, hint: "Chữ đầu và phần còn lại tách bằng dấu cách để làm logo (vd N.H Perfume)" },
      { k: "tagline", label: "Khẩu hiệu", hint: "Hiện trên thanh đầu trang, chân trang và mô tả Google" },
      { k: "hotline", label: "Hotline", placeholder: "0912 345 678" },
      { k: "zalo", label: "Số Zalo", placeholder: "0912345678", hint: "Hiện nút Zalo nổi góc màn hình" },
      { k: "email", label: "Email liên hệ" },
      { k: "address", label: "Địa chỉ cửa hàng", type: "textarea", rows: 2 },
      { k: "shipping_fee", label: "Phí giao hàng", type: "money", hint: "Áp dụng cho mọi đơn (máy chủ tự tính lại khi đặt)" },
      { k: "free_ship_from", label: "Miễn phí giao hàng cho đơn từ", type: "money", hint: "0 = không miễn phí" },
      { k: "footer_html", label: "Nội dung thêm ở chân trang", type: "textarea", rows: 3, hint: "Vd: giấy phép kinh doanh, giờ mở cửa. Có thể dùng HTML đơn giản." },
    ];
    var HOOK = [{ k: "order_webhook_url", label: "URL ứng dụng web Apps Script (…/exec)", placeholder: "https://script.google.com/macros/s/…/exec",
                  hint: "Mỗi đơn mới sẽ được gửi thêm 1 dòng sang Google Sheet (dùng mã Apps Script của LandingHub: templates/apps_script.gs). " +
                        "Để trống = không gửi. Đơn vẫn quản lý ở trang này; đổi trạng thái ở đây không đồng bộ sang Sheet." }];
    el.innerHTML = '<div class="head"><h1>Cài đặt shop</h1></div><div class="card pad" data-box>' + loading() + "</div>" +
      '<div class="card pad"><h2>Gửi đơn sang Google Sheet (tuỳ chọn)</h2><div data-hook></div></div>' +
      (CFG.autoUpdate ? '<div class="card pad"><h2>Tự cập nhật web</h2><p>Web tự build lại trên GitHub khoảng <b>' + h(CFG.autoUpdate.every || 30) +
        " phút</b> một lần khi có thay đổi (sản phẩm, menu, banner, cài đặt…). Cần cập nhật ngay: mở " +
        '<a href="https://github.com/' + h(CFG.autoUpdate.repo) + '/actions" target="_blank" rel="noopener">GitHub → Actions</a> → <b>Cập nhật shop</b> → <b>Run workflow</b>.</p></div>' : "");
    SB.from("settings").select("key,value").then(function (rows) {
      var cur = {};
      rows.forEach(function (r) { cur[r.key] = r.value; });
      $("[data-box]", el).innerHTML = '<form class="form" novalidate>' + formHtml(KEYS, cur) + '<p class="err" hidden></p><div class="row-btns"><button class="btn btn-dark" type="submit">Lưu cài đặt</button></div></form>';
      var form = $("form", el);
      bindForm(form, KEYS);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var data, err = $(".err", form);
        try { data = readForm(form, KEYS); } catch (e2) { err.textContent = e2.message; err.hidden = false; return; }
        err.hidden = true;
        var up = KEYS.map(function (f) { return { key: f.k, value: f.type === "money" ? (data[f.k] || 0) : (data[f.k] || "") }; });
        SB.from("settings").upsert(up, "key").then(function () { toast("Đã lưu cài đặt"); remindBuild(); }, fail);
      });
      $("[data-hook]", el).innerHTML = '<form class="form" novalidate>' + formHtml(HOOK, cur) + '<p class="err" hidden></p><div class="row-btns"><button class="btn btn-dark" type="submit">Lưu</button></div></form>';
      var hook = $("[data-hook] form", el);
      hook.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = hook.elements.order_webhook_url.value.trim(), err = $(".err", hook);
        if (v && !/^https:\/\/\S+$/.test(v)) { err.textContent = "URL phải bắt đầu bằng https://"; err.hidden = false; return; }
        err.hidden = true;
        // separate upsert: this key must stay private (is_public = false)
        SB.from("settings").upsert([{ key: "order_webhook_url", value: v, is_public: false }], "key").then(function () { toast(v ? "Đơn mới sẽ được gửi sang Google Sheet" : "Đã tắt gửi đơn sang Google Sheet"); }, fail);
      });
    }).catch(fail);
  };

  /* ------------------------------------------------------------ users */
  VIEWS.users = function (el) {
    el.innerHTML = '<div class="head"><h1>Tài khoản</h1></div><p class="muted">Tài khoản tạo khi khách đăng ký trên web hoặc ở trang đăng nhập quản trị. Chỉ tài khoản <b>Admin</b> vào được trang này.</p>' +
      '<div class="toolbar"><input type="search" data-q placeholder="Tìm email, tên, SĐT"></div><div class="card" data-list>' + loading() + "</div>";
    var all = [];
    function draw() {
      var q = fold($("[data-q]", el).value);
      var rows = all.filter(function (u) { return !q || fold([u.email, u.full_name, u.phone].join(" ")).indexOf(q) >= 0; });
      $("[data-list]", el).innerHTML = '<table class="tbl"><thead><tr><th>Email</th><th>Họ tên</th><th>SĐT</th><th>Ngày tạo</th><th>Quyền</th></tr></thead><tbody>' +
        rows.map(function (u) {
          return "<tr><td>" + h(u.email) + (u.id === me.id ? ' <small class="tag">Bạn</small>' : "") + "</td><td>" + h(u.full_name) + "</td><td>" + h(u.phone) + "</td><td>" + dateVi(u.created_at, false) + "</td>" +
            '<td><select class="mini" data-role="' + u.id + '"' + (u.id === me.id ? " disabled" : "") + '><option value="customer"' + (u.role === "customer" ? " selected" : "") + '>Khách hàng</option>' +
            '<option value="admin"' + (u.role === "admin" ? " selected" : "") + ">Admin</option></select></td></tr>";
        }).join("") + "</tbody></table>";
    }
    fetchAll(function () { return SB.from("profiles").select("*").order("created_at", { desc: true }); }).then(function (rows) { all = rows; draw(); }).catch(fail);
    $("[data-q]", el).addEventListener("input", debounce(draw, 200));
    el.onchange = function (e) {
      var id = e.target.dataset.role;
      if (!id) return;
      var u = all.filter(function (x) { return x.id === id; })[0];
      if (e.target.value === "admin" && !window.confirm("Cấp quyền ADMIN cho " + u.email + "? Người này sẽ sửa được mọi dữ liệu và xem mọi đơn hàng.")) { e.target.value = u.role; return; }
      SB.from("profiles").update({ role: e.target.value }).eq("id", id).then(function () { u.role = e.target.value; toast("Đã đổi quyền"); }, function (e2) { e.target.value = u.role; fail(e2); });
    };
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
