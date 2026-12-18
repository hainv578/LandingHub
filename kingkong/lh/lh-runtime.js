/* LandingHub runtime — popup, scroll, countdown, gallery, video, lightbox, animation, order forms.
   Standalone: no external dependency. Config: window.LH_CONFIG */
(function () {
  "use strict";
  var CFG = window.LH_CONFIG || {};
  var doc = document;
  var PHONE_RE = /^(0|\+84|84)(3|5|7|8|9)[0-9]{8}$/;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function $(sel, root) { return (root || doc).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }
  function parse(json, dflt) { try { return JSON.parse(json); } catch (e) { return dflt; } }
  function store(kind) { try { return window[kind]; } catch (e) { return null; } }
  function money(n) { n = Math.round(Number(n) || 0); return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ"; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoLocal(d) {
    var off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-";
    off = Math.abs(off);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" +
      pad(d.getMinutes()) + ":" + pad(d.getSeconds()) + sign + pad(Math.floor(off / 60)) + ":" + pad(off % 60);
  }

  /* ------------------------------------------------ ad params · referrer · IP (docs/ORDERS_V2.md §1) */
  var AD_DEFAULT = { platform: "utm_source", type: "utm_medium", campaign: "campaign_id,utm_campaign",
    adset: "adset_id,utm_content", ad: "ad_id,utm_term" };
  var UTM_KEYS = ["source", "medium", "campaign", "content", "term"];
  var KEEP_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "ttclid", "gclid",
    "campaign_id", "adset_id", "ad_id"];
  function adParams() {
    var c = CFG.adParams || {}, out = {};
    Object.keys(AD_DEFAULT).forEach(function (k) {
      out[k] = String(c[k] || AD_DEFAULT[k]).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    });
    return out;
  }
  (function captureParams() {
    var ss = store("sessionStorage"), q = new URLSearchParams(location.search), got = {}, n = 0, keys = KEEP_PARAMS.slice();
    var ap = adParams();
    Object.keys(ap).forEach(function (k) { ap[k].forEach(function (p) { if (keys.indexOf(p) < 0) keys.push(p); }); });
    keys.forEach(function (k) { var v = q.get(k); if (v) { got[k] = v.slice(0, 300); n++; } });
    /* a new ad click replaces the previous attribution of this visit */
    try { if (ss && n) ss.setItem("lh_params", JSON.stringify(got)); } catch (e) {}
    try { if (ss && ss.getItem("lh_ref") == null) ss.setItem("lh_ref", doc.referrer || ""); } catch (e) {}
  })();
  function params() {
    var ss = store("sessionStorage");
    try { return parse(ss && ss.getItem("lh_params"), {}) || {}; } catch (e) { return {}; }
  }
  function referrer() {
    var ss = store("sessionStorage");
    try { return (ss && ss.getItem("lh_ref")) || doc.referrer || ""; } catch (e) { return doc.referrer || ""; }
  }
  function utm() {
    var p = params(), o = {};
    UTM_KEYS.forEach(function (k) { o[k] = p["utm_" + k] || ""; });
    return o;
  }
  function adsInfo() {
    var p = params(), ap = adParams();
    function first(list) { for (var i = 0; i < list.length; i++) if (p[list[i]]) return p[list[i]]; return ""; }
    var click = p.fbclid || p.ttclid || p.gclid, ref = referrer(), ext = false;
    try { ext = !!ref && new URL(ref).hostname !== location.hostname; } catch (e) {}
    return {
      platform: first(ap.platform) || (p.fbclid ? "fb" : p.ttclid ? "tiktok" : p.gclid ? "google" : ""),
      type: first(ap.type) || (click ? "paid" : ext ? "organic" : "direct"),
      campaignId: first(ap.campaign), adsetId: first(ap.adset), adId: first(ap.ad),
      fbclid: p.fbclid || "", ttclid: p.ttclid || "", gclid: p.gclid || ""
    };
  }
  /* public IP asked by the browser (no own backend) — reference only, see ipSource */
  var ipPromise = null;
  function lookupIp() {
    if (ipPromise) return ipPromise;
    var ss = store("sessionStorage"), cached = "";
    try { cached = (ss && ss.getItem("lh_ip")) || ""; } catch (e) {}
    if (cached || CFG.ipLookup === false || !window.fetch) { ipPromise = Promise.resolve(cached); return ipPromise; }
    ipPromise = new Promise(function (res) {
      var done = false, ctl = window.AbortController ? new AbortController() : null;
      var timer = setTimeout(function () { if (!done) { done = true; res(""); try { if (ctl) ctl.abort(); } catch (e) {} } }, 4000);
      fetch("https://api.ipify.org?format=json", { cache: "no-store", signal: ctl ? ctl.signal : undefined })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var ip = d && typeof d.ip === "string" && /^[0-9a-fA-F:.]{3,45}$/.test(d.ip) ? d.ip : "";
          try { if (ss && ip) ss.setItem("lh_ip", ip); } catch (e) {}
          if (!done) { done = true; clearTimeout(timer); res(ip); }
        }, function () { if (!done) { done = true; clearTimeout(timer); res(""); } });
    });
    return ipPromise;
  }
  function ipWithin(ms) {
    return Promise.race([lookupIp(), new Promise(function (res) { setTimeout(function () { res(""); }, ms); })]);
  }

  /* -------------------------------------------------------------- popup */
  function openPopup(id) {
    var w = $('.lh-popup-wrap[data-popup="' + id + '"]');
    if (!w) return;
    w.classList.add("lh-open");
    w.setAttribute("aria-hidden", "false");
    doc.documentElement.style.overflow = "hidden";
    initVisible(w);
  }
  function closePopup(w) {
    if (!w) { $$(".lh-popup-wrap.lh-open").forEach(closePopup); return; }
    w.classList.remove("lh-open");
    w.setAttribute("aria-hidden", "true");
    $$("video", w).forEach(function (v) { try { v.pause(); } catch (e) {} });
    $$(".lh-video iframe", w).forEach(function (f) { f.parentNode.removeChild(f); });
    if (!$(".lh-popup-wrap.lh-open")) doc.documentElement.style.overflow = "";
  }

  function scrollToSection(id) {
    var el = doc.getElementById(id);
    if (!el) return;
    var top = el.getBoundingClientRect().top + window.pageYOffset;
    var sticky = $(".lh-sticky-top");
    if (sticky) top -= sticky.offsetHeight;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }

  function lightbox(src) {
    if (!src) return;
    var box = doc.createElement("div");
    box.className = "lh-lightbox";
    box.innerHTML = '<img alt="">';
    box.firstChild.src = src;
    box.addEventListener("click", function () { box.parentNode.removeChild(box); });
    doc.body.appendChild(box);
  }

  function runAction(a, el, ev) {
    if (!a || !a.type || a.type === "none") return;
    var v = a.value || "";
    switch (a.type) {
      case "popup": ev.preventDefault(); openPopup(v); break;
      case "close": ev.preventDefault(); closePopup(el.closest(".lh-popup-wrap")); break;
      case "dialog": ev.preventDefault(); if (window.LH) window.LH.showDialog(v); break;
      case "section": ev.preventDefault(); closePopup(); scrollToSection(v); break;
      case "lightbox":
        ev.preventDefault();
        if (!v) { var img = el.querySelector("img"); v = img && img.src; }
        lightbox(v); break;
      case "link":
        if (el.tagName === "A" && el.getAttribute("href")) return;
        ev.preventDefault();
        if (a.newTab) window.open(v, "_blank", "noopener"); else location.href = v;
        break;
      case "phone":
        if (el.tagName === "A" && el.getAttribute("href")) return;
        location.href = "tel:" + v.replace(/[^0-9+]/g, ""); break;
      case "email":
        if (el.tagName === "A" && el.getAttribute("href")) return;
        location.href = "mailto:" + v; break;
    }
  }

  doc.addEventListener("click", function (ev) {
    var t = ev.target;
    if (t.closest(".lh-popup-close") || t.classList.contains("lh-popup-overlay")) {
      closePopup(t.closest(".lh-popup-wrap"));
      return;
    }
    var el = t.closest("[data-action]");
    if (el) { runAction(parse(el.getAttribute("data-action"), null), el, ev); return; }
    var a = t.closest('a[href^="#"]');
    if (a && a.getAttribute("href").length > 1 && doc.getElementById(a.getAttribute("href").slice(1))) {
      ev.preventDefault();
      scrollToSection(a.getAttribute("href").slice(1));
    }
  });
  doc.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closePopup();
    if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches && ev.target.matches('[role="button"][data-action]')) {
      runAction(parse(ev.target.getAttribute("data-action"), null), ev.target, ev);
    }
  });

  /* ---------------------------------------------------------- countdown */
  function initCountdowns() {
    var ls = store("localStorage");
    var items = $$("[data-countdown]").map(function (el) {
      var c = parse(el.getAttribute("data-countdown"), {}) || {};
      var end;
      if (c.mode === "date" && c.end) {
        end = new Date(c.end).getTime();
      } else {
        var minutes = Number(c.minutes) || 60, key = "lh_cd_" + (CFG.pageId || "") + "_" + (c.key || "");
        var start = 0;
        try { start = Number(ls && ls.getItem(key)) || 0; } catch (e) {}
        var span = minutes * 60000, now = Date.now();
        if (!start || start > now) { start = now; try { ls && ls.setItem(key, String(start)); } catch (e) {} }
        end = start + span * (Math.floor((now - start) / span) + 1);
        c.span = span;
      }
      return { el: el, end: end, c: c };
    });
    if (!items.length) return;
    function tick() {
      var now = Date.now();
      items.forEach(function (it) {
        if (it.c.span && now >= it.end) it.end += it.c.span * Math.ceil((now - it.end + 1) / it.c.span);
        var left = Math.max(0, Math.floor((it.end - now) / 1000));
        var vals = { d: Math.floor(left / 86400), h: Math.floor(left % 86400 / 3600), m: Math.floor(left % 3600 / 60), s: left % 60 };
        var hasDay = !!it.el.querySelector('[data-u="d"]');
        if (!hasDay) vals.h += vals.d * 24;
        $$("[data-u]", it.el).forEach(function (n) { n.textContent = pad(vals[n.getAttribute("data-u")] || 0); });
      });
    }
    tick();
    setInterval(tick, 1000);
  }

  /* ------------------------------------------------------------ gallery */
  function initGallery(el) {
    if (el._lh) return; el._lh = 1;
    var cfg = parse(el.getAttribute("data-gallery"), {}) || {};
    var imgs = $$(".lh-gal-img", el), thumbs = $$(".lh-gal-thumb", el), cur = 0, timer = null;
    if (imgs.length < 2) { $$(".lh-gal-prev,.lh-gal-next", el).forEach(function (b) { b.style.display = "none"; }); return; }
    function show(i) {
      cur = (i + imgs.length) % imgs.length;
      imgs.forEach(function (im, k) { im.classList.toggle("lh-active", k === cur); });
      thumbs.forEach(function (t, k) { t.classList.toggle("lh-active", k === cur); });
      var t = thumbs[cur];
      if (t && t.parentNode) t.parentNode.scrollLeft = t.offsetLeft - t.parentNode.clientWidth / 2 + t.clientWidth / 2;
    }
    function restart() {
      if (timer) clearInterval(timer);
      if (cfg.autoplay) timer = setInterval(function () { show(cur + 1); }, (Number(cfg.interval) || 5) * 1000);
    }
    $(".lh-gal-prev", el).addEventListener("click", function () { show(cur - 1); restart(); });
    $(".lh-gal-next", el).addEventListener("click", function () { show(cur + 1); restart(); });
    thumbs.forEach(function (t) { t.addEventListener("click", function () { show(Number(t.getAttribute("data-i"))); restart(); }); });
    var view = $(".lh-gal-view", el), x0 = null;
    view.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    view.addEventListener("touchend", function (e) {
      if (x0 === null) return;
      var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); restart(); }
    });
    restart();
  }

  /* -------------------------------------------------------------- video */
  function ytFrame(id, autoplay, muted) {
    var f = doc.createElement("iframe");
    f.src = "https://www.youtube.com/embed/" + id + "?rel=0&playsinline=1" + (autoplay ? "&autoplay=1" : "") + (muted ? "&mute=1" : "");
    f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    f.setAttribute("allowfullscreen", "");
    return f;
  }
  function initVideo(el) {
    if (el._lh) return; el._lh = 1;
    var c = parse(el.getAttribute("data-video"), {}) || {};
    if (!c.yt) return;
    var inner = el.querySelector(".lh-inner"), poster = el.querySelector(".lh-video-poster");
    if (c.autoplay) { inner.innerHTML = ""; inner.appendChild(ytFrame(c.yt, true, true)); return; }
    if (poster) poster.addEventListener("click", function () { inner.innerHTML = ""; inner.appendChild(ytFrame(c.yt, true, false)); });
  }

  function initVisible(root) {
    $$("[data-gallery]", root).forEach(initGallery);
    $$("[data-video]", root).forEach(initVideo);
  }

  /* --------------------------------------------------------- animations */
  function initAnimations() {
    var els = $$(".lh-anim");
    if (!els.length) return;
    if (!("IntersectionObserver" in window)) { els.forEach(function (e) { e.classList.add("lh-in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("lh-in"); io.unobserve(en.target); } });
    }, { threshold: 0.15 });
    els.forEach(function (e) { io.observe(e); });
  }

  /* -------------------------------------------------------------- forms */
  var FIELD_ALIASES = {   /* same table as lh/htmlmode.py FIELD_ALIASES */
    name: ["name", "fullname", "full_name", "full-name", "ho_ten", "hoten", "ho-ten", "ten", "your-name", "customer_name"],
    phone: ["phone", "tel", "sdt", "so_dien_thoai", "sodienthoai", "mobile", "phone_number", "phonenumber", "your-phone", "dien_thoai"],
    address: ["address", "dia_chi", "diachi", "dia-chi", "your-address"],
    email: ["email", "your-email", "mail"],
    note: ["note", "message", "ghi_chu", "ghichu", "comment", "your-message", "noi_dung"],
    quantity: ["quantity", "so_luong", "soluong", "qty"],
    product: ["product", "san_pham", "sanpham"],
    price: ["price", "gia", "gia_tien", "giatien"]
  };
  var CONTACT = ["name", "phone", "address", "note", "email"];
  function canonical(name) {
    var n = String(name || "").toLowerCase();
    for (var k in FIELD_ALIASES) if (FIELD_ALIASES[k].indexOf(n) >= 0) return k;
    return n;
  }

  /* Form ID: form id → nearest ancestor id FORM\d+ → nearest ancestor id → form-<n> (= lh/htmlmode.py _form_id) */
  function formIdOf(form) {
    if (form.id) return form.id;
    var first = "";
    for (var a = form.parentElement; a && a !== doc.documentElement; a = a.parentElement) {
      if (!a.id) continue;
      if (/^FORM\d+$/i.test(a.id)) return a.id;
      if (!first) first = a.id;
    }
    return first || "form-" + ($$("form").indexOf(form) + 1);
  }
  /* per-form settings: builder → data-form; html → CFG.forms by Form ID */
  function formCfg(form) {
    var own = parse(form.getAttribute("data-form"), null);
    if (own) return own;
    var id = formIdOf(form), list = CFG.forms || [];
    for (var i = 0; i < list.length; i++) if (list[i].formId === id) return list[i];
    return { formId: id };
  }
  function roleOf(inp, cfg) {
    var map = cfg.fields || {};
    if (map[inp.name]) return map[inp.name];
    var r = canonical(inp.name);
    if (FIELD_ALIASES[r]) return r;
    if (inp.type === "tel") return "phone";
    if (inp.type === "email") return "email";
    return r;
  }

  /* product dropdown, or product radios / tiles / checkboxes (several products: names joined, prices added up) */
  function selectedProduct(form) {
    var sel = form.querySelector('select[data-product]');
    if (sel) {
      if (sel.selectedIndex < 0) return null;
      var opt = sel.options[sel.selectedIndex];
      return { name: opt.value, price: Number(opt.getAttribute("data-price")) || 0 };
    }
    var picked = $$('input[data-product]', form).filter(function (i) { return i.checked; });
    if (!picked.length) return null;
    return { name: picked.map(function (i) { return i.value; }).join(", "),
             price: picked.reduce(function (sum, i) { return sum + (Number(i.getAttribute("data-price")) || 0); }, 0) };
  }
  /* highlight the chosen radio / checkbox / tile (browsers without :has()) */
  function syncChoices(form) {
    $$(".lh-choice input", form).forEach(function (i) { i.parentNode.classList.toggle("lh-on", i.checked); i.parentNode.classList.remove("lh-invalid"); });
  }
  function quantity(form) {
    var q = form.querySelector('[name="quantity"]');
    return Math.max(1, parseInt(q && q.value, 10) || 1);
  }
  function updateTotal(form) {
    var out = form.querySelector(".lh-total-val");
    if (!out) return;
    var p = selectedProduct(form);
    out.textContent = money(p ? p.price * quantity(form) : 0);
  }

  /* centered box: imported HTML pages (absolute LadiPage layouts) clip anything appended inside the form */
  function notice(text, ok) {
    var old = doc.getElementById("lh-notice");
    if (old) old.parentNode.removeChild(old);
    if (!text) return;
    var wrap = doc.createElement("div");
    wrap.id = "lh-notice";
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;" +
      "background:rgba(0,0,0,.45);padding:16px";
    var box = doc.createElement("div");
    box.style.cssText = "background:#fff;color:#222;max-width:380px;width:100%;border-radius:12px;padding:22px 20px 16px;" +
      "font:15px/1.5 sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.25);border-top:5px solid " + (ok ? "#16a34a" : "#dc2626");
    var p = doc.createElement("div");
    p.textContent = text;
    var btn = doc.createElement("button");
    btn.type = "button";
    btn.textContent = "Đóng";
    btn.style.cssText = "margin-top:14px;padding:8px 22px;border:0;border-radius:8px;background:" + (ok ? "#16a34a" : "#dc2626") +
      ";color:#fff;font:600 14px sans-serif;cursor:pointer";
    box.appendChild(p);
    box.appendChild(btn);
    wrap.appendChild(box);
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    btn.addEventListener("click", close);
    wrap.addEventListener("click", function (ev) { if (ev.target === wrap) close(); });
    doc.body.appendChild(wrap);
  }

  /* ---- dialogs (LH_CONFIG.dialogs, lh/dialogs.py): age gate, confirm order, thank-you, redirect gate ---- */
  var DIALOGS = CFG.dialogs || [];
  var dialogOpen = false, dialogQueue = [];
  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  var PLACEHOLDERS = ["name", "phone", "address", "email", "note", "product", "quantity", "total", "orderId"];
  var SAMPLE_ORDER = { name: "Nguyễn Văn A", phone: "0912345678", address: "12 Lê Lợi, Q1, TP HCM", email: "", note: "",
                       product: "Sản phẩm mẫu", quantity: 1, total: "350.000đ", orderId: "LHTEST" };
  function fillText(text, data) {
    data = data || {};
    return String(text || "").replace(/\{(\w+)\}/g, function (m, k) {
      return PLACEHOLDERS.indexOf(k) < 0 ? m : escHtml(data[k] == null ? "" : data[k]);
    });
  }
  function dialogKey(d) { return "lh_dlg_" + (CFG.pageId || "") + "_" + d.id; }
  function dialogSeen(d) {
    if (!d.remember || CFG.preview) return false;   // preview: always show so it can be tested again
    var ls = store("localStorage"), at = 0;
    try { at = Number(ls && ls.getItem(dialogKey(d))) || 0; } catch (e) {}
    return at > 0 && Date.now() - at < d.remember * 86400000;
  }
  function dialogRemember(d) {
    var ls = store("localStorage");
    try { if (ls && d.remember) ls.setItem(dialogKey(d), String(Date.now())); } catch (e) {}
  }
  function findDialog(trigger, formId) {
    for (var i = 0; i < DIALOGS.length; i++) {
      var d = DIALOGS[i];
      if (d.trigger === trigger && (!d.forms || !d.forms.length || d.forms.indexOf(formId) >= 0)) return d;
    }
    return null;
  }
  function dialogById(id) {
    for (var i = 0; i < DIALOGS.length; i++) if (DIALOGS[i].id === id) return DIALOGS[i];
    return null;
  }
  /* layer behind the popup: dim | blur | color | image (same as backdrop_css() in lh/dialogs.py) */
  function backdropCss(d) {
    var dim = "rgba(0,0,0," + (d.backdropOpacity == null ? 55 : d.backdropOpacity) / 100 + ")";
    if (d.backdrop === "blur") {
      var b = "blur(" + (d.backdropBlur || 12) + "px)";
      return "background:" + dim + ";backdrop-filter:" + b + ";-webkit-backdrop-filter:" + b;
    }
    if (d.backdrop === "color") return "background:" + (d.backdropColor || "#111827");
    if (d.backdrop === "image") return "background:" + (d.backdropColor || "#111827") + ' url("' + String(d.backdropImage || "").replace(/["\\]/g, "") + '") center/cover no-repeat';
    return "background:" + dim;
  }
  var SUMMARY = [["name", "Họ tên"], ["phone", "Số điện thoại"], ["address", "Địa chỉ"], ["product", "Sản phẩm"],
                 ["quantity", "Số lượng"], ["total", "Tổng tiền"], ["note", "Ghi chú"]];
  /* → Promise of the clicked action: "continue" | "close" | "redirect". One dialog on screen at a time. */
  function showDialog(d, data) {
    if (dialogOpen && !doc.querySelector(".lh-dialog")) dialogOpen = false;   // removed by page scripts
    if (dialogOpen) return new Promise(function (res) { dialogQueue.push(function () { showDialog(d, data).then(res); }); });
    dialogOpen = true;
    return new Promise(function (resolve) {
      var color = d.color || "#e11d48";
      var wrap = doc.createElement("div");
      wrap.className = "lh-dialog";
      wrap.setAttribute("role", "dialog");
      wrap.setAttribute("aria-modal", "true");
      wrap.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;" +
        backdropCss(d) + ";padding:16px;overflow:auto";
      var box = doc.createElement("div");
      box.style.cssText = "position:relative;background:#fff;color:#222;width:100%;max-width:" + (d.width || 420) + "px;border-radius:14px;" +
        "padding:24px 20px 18px;font:15px/1.55 sans-serif;text-align:center;box-shadow:0 14px 40px rgba(0,0,0,.3);max-height:92vh;overflow:auto";
      var html = "";
      if (d.image) html += '<img src="' + escHtml(d.image) + '" alt="" style="max-width:100%;max-height:220px;border-radius:10px;margin:0 auto 12px;display:block">';
      if (d.title) html += '<div style="font:700 20px/1.3 sans-serif;margin:0 0 8px;color:' + color + '">' + escHtml(d.title) + "</div>";
      if (d.body) html += '<div class="lh-dialog-body">' + fillText(d.body, data) + "</div>";
      if (d.summary && data) {
        var rows = SUMMARY.filter(function (r) { return data[r[0]] !== "" && data[r[0]] != null; }).map(function (r) {
          return '<tr><td style="padding:5px 8px;color:#667085;white-space:nowrap;vertical-align:top">' + r[1] +
            '</td><td style="padding:5px 8px;font-weight:600;word-break:break-word">' + escHtml(data[r[0]]) + "</td></tr>";
        }).join("");
        if (rows) html += '<table style="width:100%;margin:12px 0 4px;border-collapse:collapse;text-align:left;background:#f8fafc;border-radius:8px;font-size:14px">' + rows + "</table>";
      }
      box.innerHTML = html;
      var bar = doc.createElement("div");
      bar.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:16px";
      function done(action) {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        doc.documentElement.style.overflow = prevOverflow;
        dialogOpen = false;
        resolve(action);
        var next = dialogQueue.shift();
        if (next) next();
      }
      (d.buttons || []).forEach(function (b, i) {
        var btn = doc.createElement("button");
        btn.type = "button";
        btn.textContent = b.label;
        btn.style.cssText = "flex:1 1 140px;max-width:260px;padding:11px 16px;border-radius:9px;font:600 15px sans-serif;cursor:pointer;" +
          (i === 0 ? "border:0;background:" + color + ";color:#fff" : "border:1px solid #d0d5dd;background:#fff;color:#344054");
        btn.addEventListener("click", function () {
          if (b.action === "redirect" && b.url) {
            var url = b.url.replace(/\{(\w+)\}/g, function (m, k) { return data && data[k] != null ? encodeURIComponent(data[k]) : ""; });
            if (d.trigger === "load") dialogRemember(d);
            if (b.newTab) { window.open(url, "_blank", "noopener"); done("redirect"); } else { location.href = url; }
            return;
          }
          if (b.action === "continue" && d.trigger === "load") dialogRemember(d);
          done(b.action === "continue" ? "continue" : "close");
        });
        bar.appendChild(btn);
      });
      box.appendChild(bar);
      if (d.closable) {
        var x = doc.createElement("button");
        x.type = "button";
        x.setAttribute("aria-label", "Đóng");
        x.innerHTML = "&times;";
        x.style.cssText = "position:absolute;top:6px;right:8px;border:0;background:none;font:26px/1 sans-serif;color:#98a2b3;cursor:pointer";
        x.addEventListener("click", function () { done("close"); });
        box.appendChild(x);
        wrap.addEventListener("click", function (ev) { if (ev.target === wrap) done("close"); });
      }
      wrap.appendChild(box);
      var prevOverflow = doc.documentElement.style.overflow;
      doc.documentElement.style.overflow = "hidden";
      doc.body.appendChild(wrap);
      doc.documentElement.classList.remove("lh-cover");   // page covered from the first paint (dialogs.cover_head)
    });
  }
  function orderData(got, total, id) {
    var data = {};
    Object.keys(got.fields).forEach(function (k) { data[k] = got.fields[k]; });
    CONTACT.forEach(function (k) { if (data[k] == null) data[k] = ""; });
    data.product = got.product || "";
    data.quantity = got.quantity === "" ? "" : got.quantity;
    data.total = total === "" ? "" : money(total);
    data.orderId = id || "";
    return data;
  }
  function dialogFromHash() {
    var m = /^#lhd-([\w\-]+)$/.exec(location.hash || "");
    var d = m && dialogById(m[1]);
    /* "Xem thử" in the editor opens /preview/<page>/#lhd-<id>: order dialogs show a sample order */
    if (d) showDialog(d, CFG.preview && (d.trigger === "submit" || d.trigger === "success") ? SAMPLE_ORDER : null);
  }
  function initDialogs() {
    if (!DIALOGS.length) return;
    DIALOGS.forEach(function (d) {
      if (d.trigger !== "load" || dialogSeen(d) || location.hash === "#lhd-" + d.id) return;
      setTimeout(function () { showDialog(d, null); }, (d.delay || 0) * 1000);
    });
    /* links "#lhd-<id>", elements marked data-lh-dialog="<id>" (html editor) and the dialog's own CSS selector open it;
       capture phase so page scripts (LadiPage links, scroll handlers) do not run */
    doc.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t.closest || t.closest(".lh-dialog")) return;
      var a = t.closest('a[href^="#lhd-"]'), mark = t.closest("[data-lh-dialog]");
      var d = a ? dialogById(a.getAttribute("href").slice(5)) : mark ? dialogById(mark.getAttribute("data-lh-dialog")) : null;
      if (!d) {
        for (var i = 0; i < DIALOGS.length && !d; i++) {
          if (DIALOGS[i].trigger === "click" && DIALOGS[i].selector) {
            try { if (t.closest(DIALOGS[i].selector)) d = DIALOGS[i]; } catch (e) {}
          }
        }
      }
      if (!d) return;
      ev.preventDefault();
      ev.stopPropagation();
      showDialog(d, null);
    }, true);
    window.addEventListener("hashchange", dialogFromHash);
    dialogFromHash();
  }

  function message(form, text, ok) {
    if (!form.classList.contains("lh-form-inner")) { notice(text, ok); return; }
    var m = form.querySelector(".lh-form-msg");
    if (!m) {
      m = doc.createElement("div");
      m.className = "lh-form-msg";
      m.style.cssText = "margin-top:8px;font:14px sans-serif;text-align:center";
      form.appendChild(m);
    }
    m.textContent = text;
    m.className = "lh-form-msg " + (ok ? "lh-ok" : "lh-err");
  }

  function validate(form, cfg) {
    var bad = null;
    $$(".lh-invalid", form).forEach(function (e) { e.classList.remove("lh-invalid"); });
    $$("input,select,textarea", form).forEach(function (inp) {
      if (bad || inp.type === "hidden" || inp.classList.contains("lh-hp") || inp.disabled) return;
      if ((inp.type === "radio" || inp.type === "checkbox") && inp.required) {
        var group = $$('input[name="' + (window.CSS && CSS.escape ? CSS.escape(inp.name) : inp.name) + '"]', form);
        /* label "Chọn gói" → "Vui lòng chọn gói", not "chọn chọn gói" */
        if (!group.some(function (g) { return g.checked; })) bad = { el: inp, msg: "Vui lòng chọn " + (inp.getAttribute("aria-label") || "một lựa chọn").toLowerCase().replace(/^chọn\s+/, "") };
        return;
      }
      var v = (inp.value || "").trim(), key = roleOf(inp, cfg), msg = "";
      if (inp.required && !v) msg = "Vui lòng nhập " + (inp.getAttribute("placeholder") || inp.name || "thông tin").replace(/[:*\s]+$/, "").toLowerCase();
      else if (v && key === "phone" && !PHONE_RE.test(v.replace(/[\s.\-()]/g, ""))) msg = "Số điện thoại không hợp lệ";
      else if (v && key === "email" && !EMAIL_RE.test(v)) msg = "Email không hợp lệ";
      if (msg) { bad = { el: inp, msg: msg }; }
    });
    if (bad) {
      bad.el.classList.add("lh-invalid");
      if (bad.el.parentNode && bad.el.parentNode.classList.contains("lh-choice")) {
        $$(".lh-choice", bad.el.parentNode.parentNode).forEach(function (c) { c.classList.add("lh-invalid"); });
      }
      try { bad.el.focus(); } catch (e) {}
    }
    return bad;
  }

  function num(v) {
    if (v === "" || v == null) return "";
    var n = Number(String(v).replace(/[^\d.\-]/g, ""));
    return isNaN(n) ? "" : n;
  }
  /* → {fields, product, quantity, price} using the form's field mapping */
  function collect(form, cfg) {
    var fields = {}, product = "", qty = "", price = "";
    $$("input,select,textarea", form).forEach(function (inp) {
      if (!inp.name || inp.classList.contains("lh-hp") || inp.type === "submit" || inp.type === "button" || inp.type === "file") return;
      if ((inp.type === "checkbox" || inp.type === "radio") && !inp.checked) return;
      var role = roleOf(inp, cfg), v = (inp.value || "").trim();
      if (role === "ignore" || inp.hasAttribute("data-product")) return;
      if (role === "product") { product = product ? product + ", " + v : v; return; }
      if (role === "quantity") { qty = Math.max(1, parseInt(v, 10) || 1); return; }
      if (role === "price") { price = num(v); return; }
      if (role === "phone") v = v.replace(/[\s.\-()]/g, "");
      if (fields[role]) fields[role] += ", " + v; else fields[role] = v;
    });
    var p = selectedProduct(form);
    if (p) { product = p.name; price = p.price || ""; if (qty === "") qty = quantity(form); }
    var prices = cfg.prices || {};
    if (price === "" && product && prices[product] != null) price = num(prices[product]);
    if (!product && cfg.product) product = cfg.product;
    if (price === "" && cfg.price !== "" && cfg.price != null) price = num(cfg.price);
    return { fields: fields, product: product, quantity: qty, price: price };
  }

  /* conversion events for an order: CFG.orderEvent (Lead | Purchase | CompleteRegistration, page setting); the order id is
     the event id so the same order is never counted twice. Never in preview: test orders must not reach the ad accounts. */
  var TT_EVENTS = { Lead: "SubmitForm", Purchase: "PlaceAnOrder", CompleteRegistration: "CompleteRegistration" };
  var GA_EVENTS = { Lead: "generate_lead", Purchase: "purchase", CompleteRegistration: "sign_up" };
  function track(total, id, product) {
    if (CFG.preview) return;
    var cur = CFG.currency || "VND", ev = TT_EVENTS[CFG.orderEvent] ? CFG.orderEvent : "Lead";
    var data = { value: total || 0, currency: cur };
    if (product) { data.content_name = product; data.content_type = "product"; }
    try { if (window.fbq) window.fbq("track", ev, data, id ? { eventID: id } : undefined); } catch (e) {}
    try { if (window.ttq) window.ttq.track(TT_EVENTS[ev], { value: total || 0, currency: cur, event_id: id || undefined }); } catch (e) {}
    try { if (window.gtag) window.gtag("event", GA_EVENTS[ev], { value: total || 0, currency: cur, transaction_id: id || undefined }); } catch (e) {}
    try {
      var g = CFG.gads;
      if (window.gtag && g && g.id && g.label) {
        var aw = /^AW-/i.test(g.id) ? g.id : "AW-" + g.id;
        window.gtag("event", "conversion", { send_to: aw + "/" + g.label, value: total || 0, currency: cur, transaction_id: id || "" });
      }
    } catch (e) {}
    try { if (window.dataLayer) window.dataLayer.push({ event: "lh_order", value: total || 0, order_id: id || "", order_event: ev }); } catch (e) {}
  }

  /* ---- sending + retry queue (Apps Script dedupes by orderId, so resending is safe) */
  function readResponse(t) {
    var d = parse(t, null);
    if (!d || typeof d !== "object") return { kind: "bad" };              // HTML login page / proxy error
    if (d.success === true || d.ok === true) return { kind: "ok", data: d };
    if (d.success === false || d.ok === false) return { kind: "rejected", msg: d.message || d.error || "" };
    return { kind: "bad" };
  }
  function postOnce(endpoint, body) {
    return fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body, redirect: "follow",
                             keepalive: body.length < 60000 })
      .then(function (r) { return r.text(); })
      .then(readResponse, function () { return { kind: "network" }; });
  }
  var QKEY = "lh_q";
  function queueRead() { var ls = store("localStorage"); try { return parse(ls && ls.getItem(QKEY), []) || []; } catch (e) { return []; } }
  function queueWrite(q) { var ls = store("localStorage"); try { if (ls) ls.setItem(QKEY, JSON.stringify(q.slice(-30))); } catch (e) {} }
  function queuePut(endpoint, payload) {
    var q = queueRead().filter(function (it) { return it.payload && it.payload.orderId !== payload.orderId; });
    q.push({ endpoint: endpoint, payload: payload, tries: 0, at: Date.now() });
    queueWrite(q);
  }
  function queueDrop(orderId) { queueWrite(queueRead().filter(function (it) { return !it.payload || it.payload.orderId !== orderId; })); }
  var flushing = false;
  function flushQueue() {
    if (flushing || !window.fetch) return;
    var q = queueRead();
    if (!q.length) return;
    flushing = true;
    var maxAge = 3 * 24 * 3600 * 1000;
    Promise.all(q.map(function (it) {
      if (!it.payload || it.tries >= 20 || Date.now() - (it.at || 0) > maxAge) return Promise.resolve(null);
      return postOnce(it.endpoint, JSON.stringify(it.payload)).then(function (res) {
        if (res.kind === "ok" || res.kind === "rejected") return null;
        it.tries = (it.tries || 0) + 1;
        return it;
      });
    })).then(function (left) {
      var keep = left.filter(Boolean), ids = {};
      keep.forEach(function (it) { ids[it.payload.orderId] = it; });
      /* merge with entries queued meanwhile */
      queueRead().forEach(function (it) { if (it.payload && !ids[it.payload.orderId] && q.every(function (o) { return o.payload.orderId !== it.payload.orderId; })) keep.push(it); });
      queueWrite(keep);
      flushing = false;
    }, function () { flushing = false; });
  }
  var FAST_MS = 500;   // longest wait for the Sheet before the thank-you (submit): catches offline / instant errors
  /* resolves {opaque} on (assumed) success, rejects Error with a customer message otherwise */
  function send(endpoint, payload) {
    var body = JSON.stringify(payload);
    return postOnce(endpoint, body).then(function (res) {
      if (res.kind === "ok") { queueDrop(payload.orderId); return { ok: true, data: res.data }; }
      if (res.kind === "rejected") { queueDrop(payload.orderId); throw new Error(res.msg || "Gửi đơn thất bại, vui lòng kiểm tra lại thông tin."); }
      queuePut(endpoint, payload);
      if (res.kind === "bad") throw new Error("Gửi đơn chưa thành công, vui lòng thử lại.");
      /* CORS / network: resend opaque; keep it queued until a later confirmed send */
      return fetch(endpoint, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body,
                               keepalive: body.length < 60000 })
        .then(function () { return { ok: true, opaque: true }; }, function () {
          throw new Error("Không gửi được đơn (mất kết nối?), vui lòng thử lại.");
        });
    });
  }

  function afterSuccess(form, cfg, data) {
    var s = (cfg && cfg.success) || {};
    form.reset();
    updateTotal(form);
    var dlg = findDialog("success", String((cfg && cfg.formId) || formIdOf(form)));
    if (dlg) { message(form, "", true); showDialog(dlg, data || null); return; }
    if (s.type === "redirect" && s.url) { location.href = s.url; return; }
    if (s.type === "popup" && s.popup && $('.lh-popup-wrap[data-popup="' + s.popup + '"]')) {
      closePopup(); openPopup(s.popup); message(form, "", true); return;
    }
    /* imported LadiPage page: open its own thank-you popup through the page's LadiPage script when present */
    if (s.type === "popup" && s.popup && typeof window.ladi === "function" && doc.getElementById(s.popup)) {
      try { window.ladi(s.popup).show(); return; } catch (e) {}
    }
    message(form, s.message || CFG.successMessage || "Cảm ơn bạn đã đặt hàng! Shop sẽ liên hệ sớm.", true);
  }

  function orderId() {
    var r = "";
    for (var i = 0; i < 4; i++) r += "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".charAt(Math.floor(Math.random() * 32));
    return "LH" + Date.now().toString(36).toUpperCase() + r;
  }

  function submit(form, ev, cfg, confirmed) {
    cfg = cfg || formCfg(form);
    if (ev) { ev.preventDefault(); ev.stopPropagation(); if (ev.stopImmediatePropagation) ev.stopImmediatePropagation(); }
    if (form._lhBusy) return;
    var hp = form.querySelector(".lh-hp");
    if (hp && hp.value) { afterSuccess(form, cfg); return; }
    var bad = validate(form, cfg);
    if (bad) { message(form, bad.msg, false); return; }
    /* cfg carries its resolved form config (form → page → default) when "configId" is present: use it as a whole so a
       form never writes its tab into another account's Sheet */
    var own = cfg.configId !== undefined;
    var endpoint = CFG.preview ? CFG.endpoint : (own ? cfg.endpoint : (cfg.endpoint || CFG.endpoint));
    if (!endpoint) { message(form, "Trang chưa cấu hình nơi nhận đơn (Google Sheet).", false); return; }
    var got = collect(form, cfg);
    var qty = got.quantity, price = got.price;
    var total = price !== "" ? price * (qty === "" ? 1 : qty) : "";
    form._lhOrderId = form._lhOrderId || orderId();
    var data = orderData(got, total, form._lhOrderId);
    var ask = !confirmed && findDialog("submit", String(cfg.formId || formIdOf(form)));
    if (ask) {
      /* the order is only sent after a real click on the dialog's "continue" button */
      if (form._lhAsking) return;
      form._lhAsking = true;
      showDialog(ask, data).then(function (act) {
        form._lhAsking = false;
        if (act === "continue") submit(form, null, cfg, true);
      });
      return;
    }
    var fields = {};
    Object.keys(got.fields).forEach(function (k) { fields[k] = got.fields[k]; });
    CONTACT.forEach(function (k) { if (fields[k] == null) fields[k] = ""; });
    var btn = form.querySelector('[type="submit"],.lh-submit');
    var label = btn ? btn.innerHTML : "";
    form._lhBusy = true;
    if (btn) { btn.disabled = true; btn.innerHTML = "Đang gửi..."; }
    message(form, "", true);
    /* the IP is looked up when the page opens: use it if it is there, never hold the order for it */
    ipWithin(100).then(function (ip) {
      var payload = {
        v: 2, orderId: form._lhOrderId, time: isoLocal(new Date()), pageId: CFG.pageId || "", pageName: CFG.pageName || doc.title,
        formId: String(cfg.formId || formIdOf(form)), url: location.href.split("#")[0], referrer: referrer(),
        userAgent: navigator.userAgent, sheet: (own ? cfg.sheet : CFG.sheet) || "", fields: fields,
        configId: (own ? cfg.configId : CFG.configId) || "", configName: (own ? cfg.configName : CFG.configName) || "",
        product: got.product || "", quantity: qty, price: price, total: total,
        ads: adsInfo(), utm: utm(), ip: ip || "", ipSource: "browser", test: !!CFG.preview, hp: ""
      };
      /* Google Apps Script answers in 2–5 s. Like LadiPage, thank the customer after FAST_MS at most: the order is
         stored first (localStorage queue, resent on the next visit if this send never confirms), the request keeps going
         in the background (keepalive) and the Sheet drops a repeated orderId. A quick error still shows on the form. */
      queuePut(endpoint, payload);
      var sending = send(endpoint, payload);
      if (CFG.preview) return sending;
      return Promise.race([sending, new Promise(function (res) { setTimeout(function () { res("slow"); }, FAST_MS); })]).then(function (r) {
        if (r === "slow") sending.then(null, function () {
          queuePut(endpoint, payload);                 // late failure after the thank-you: retry later, never lost
          setTimeout(flushQueue, 15000);
        });
      });
    }).then(function () {
      form._lhOrderId = null;
      track(total, data.orderId, got.product);
      afterSuccess(form, cfg, data);
    }).catch(function (e) {
      message(form, (e && e.message) || "Gửi đơn thất bại, vui lòng thử lại.", false);
    }).then(function () {
      form._lhBusy = false;
      if (btn) { btn.disabled = false; btn.innerHTML = label; }
    });
  }

  function initForms() {
    $$("form.lh-form-inner").forEach(function (form) {
      form.addEventListener("submit", function (ev) { submit(form, ev); });
      form.addEventListener("change", function () { syncChoices(form); updateTotal(form); });
      form.addEventListener("input", function (ev) {
        if (ev.target.name === "quantity") updateTotal(form);
        ev.target.classList.remove("lh-invalid");
      });
      updateTotal(form);
      if (CFG.privacyNote && !form.querySelector(".lh-privacy")) {
        var note = doc.createElement("div");
        note.className = "lh-privacy";
        note.style.cssText = "margin-top:6px;font:12px/1.4 sans-serif;color:#667085;text-align:center";
        note.textContent = CFG.privacyNote;
        var msg = form.querySelector(".lh-form-msg");
        form.insertBefore(note, msg || null);
      }
    });
    if (CFG.mode === "html") {
      var sel = CFG.formSelector || "form";
      var handle = function (f, ev) {
        if (!f || f.classList.contains("lh-form-inner")) return;
        var cfg = formCfg(f);
        if (cfg.enabled === false) return;      // leave the page's own behaviour
        submit(f, ev, cfg);
      };
      /* capture phase so we run before the page's own handlers */
      doc.addEventListener("submit", function (ev) {
        var f = ev.target;
        if (f && f.matches && f.matches(sel)) handle(f, ev);
      }, true);
      doc.addEventListener("click", function (ev) {
        var b = ev.target.closest && ev.target.closest('button[type="submit"],input[type="submit"],.ladi-button,[data-lh-submit]');
        if (!b) return;
        handle(b.closest(sel), ev);
      }, true);
    }
    if (window.fetch) {
      if (CFG.ipLookup !== false && $("form")) lookupIp();
      setTimeout(flushQueue, 1500);
      setInterval(flushQueue, 30000);
    }
  }

  function init() {
    initCountdowns();
    initVisible(doc.querySelector(".lh-page") || doc.body);
    initAnimations();
    initForms();
    initDialogs();
    var bottomBar = $(".lh-sticky-bottom");
    if (bottomBar) doc.body.style.paddingBottom = bottomBar.offsetHeight + "px";
    if (CFG.preview) {
      var bar = doc.createElement("div");
      bar.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:2000;background:#7a5af8;color:#fff;font:12px sans-serif;padding:5px 9px;border-radius:6px;opacity:.9;pointer-events:none";
      bar.textContent = "Xem thử · đơn gửi vào mục \"Đơn thử\"";
      doc.body.appendChild(bar);
    }
    window.LH = { openPopup: openPopup, closePopup: closePopup, scrollToSection: scrollToSection,
                  showDialog: function (id, data) { var d = dialogById(id); return d ? showDialog(d, data || null) : Promise.resolve(""); } };
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init); else init();
})();
