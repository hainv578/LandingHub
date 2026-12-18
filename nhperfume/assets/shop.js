/* LandingHub Shop — storefront behaviour (docs/SHOP_DESIGN.md §4).
   S2: menu, slider, listing filters / sort / search / paging, product variants & gallery.
   Cart, checkout, order lookup and accounts come in S3 / S5. */
(function () {
  "use strict";
  var CFG = window.SHOP || {};
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function money(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "₫"; }
  function fold(s) {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d")
      .toLowerCase().replace(/\s+/g, " ").trim();
  }
  var toastTimer;
  function toast(msg) {
    var t = $("[data-toast]");
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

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
  function initProduct() {
    var box = $("[data-price-box]");
    var gal = $("[data-gallery]");
    if (gal) {
      var main = $("[data-main-img]", gal);
      $$("[data-thumb]", gal).forEach(function (b) {
        b.addEventListener("click", function () {
          main.src = b.dataset.thumb;
          $$("[data-thumb]", gal).forEach(function (x) { x.classList.toggle("on", x === b); });
        });
      });
    }
    if (!box) return;
    var msg = $("[data-stock-msg]");
    var qty = $("[data-qty-input]");
    function update() {
      var r = $('input[name="variant"]:checked');
      if (!r) return;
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
      if (qty) qty.max = left === null ? 20 : Math.max(1, Math.min(20, left));
    }
    document.addEventListener("change", function (e) { if (e.target.name === "variant") update(); });
    $$("[data-qty]").forEach(function (b) {
      b.addEventListener("click", function () {
        var v = Math.max(1, Math.min(+qty.max || 20, (+qty.value || 1) + +b.dataset.qty));
        qty.value = v;
      });
    });
    $$("[data-add-cart], [data-buy-now]").forEach(function (b) {
      b.addEventListener("click", function () { toast("Giỏ hàng & đặt hàng sẽ hoạt động ở bước tiếp theo (S3)."); });
    });
    update();
  }

  /* ----------------------------------------------------------- app pages */
  function initApps() {
    $$("[data-app]").forEach(function (el) {
      var v = el.dataset.app;
      if (v === "notfound") return;
      el.innerHTML = '<p class="muted">Chức năng này đang được hoàn thiện (S3 / S5).</p>';
    });
  }

  function start() {
    initNav();
    initSlider();
    $$("[data-listing]").forEach(initListing);
    initProduct();
    initApps();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
