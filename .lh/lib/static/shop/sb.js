/* LandingHub Shop — Supabase client nhỏ (Auth + REST + Storage) cho shop.js / admin.js, không thư viện ngoài.
   Chỉ dùng phần API ổn định của Supabase: /auth/v1, /rest/v1 (PostgREST), /storage/v1.
     var sb = ShopSB.create(url, anonKey);
     await sb.from("products").select("id,name").eq("status", "active").order("sort").limit(50);   // → mảng dòng
     await sb.from("orders").select("*").count().range(0, 49);   // mảng dòng, kèm .count
     await sb.rpc("place_order", {...});  await sb.auth.signIn(email, pass);  await sb.storage.upload(path, blob); */
(function (root) {
  "use strict";

  var AUTH_MSG = [
    [/invalid login credentials/i, "Sai email hoặc mật khẩu"],
    [/already registered|user_already_exists/i, "Email này đã có tài khoản — hãy đăng nhập"],
    [/resource already exists/i, "Tệp cùng tên đã có trên máy chủ"],
    [/at least 6|weak_password|weak password/i, "Mật khẩu cần ít nhất 6 ký tự"],
    [/email not confirmed/i, "Email chưa được xác nhận. Chủ shop cần tắt \"Confirm email\" trong Supabase (Authentication → Sign In / Providers → Email)"],
    [/invalid format|validate email/i, "Email không hợp lệ"],
    [/rate limit|too many/i, "Thao tác quá nhiều lần, vui lòng thử lại sau ít phút"],
    [/refresh token/i, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"],
    [/row-level security|permission denied/i, "Không có quyền thực hiện (tài khoản chưa phải admin hoặc đã đăng xuất)"],
    [/invalid api key|no api ?key/i, "Sai Supabase anon key trong Cài đặt shop"],
  ];

  function friendly(msg, code, status) {
    if (code === "23505") return "Bị trùng dữ liệu (đường dẫn / mã đã tồn tại): " + msg;
    if (code === "23503") return "Dữ liệu đang được dùng ở nơi khác, không xoá được: " + msg;
    for (var i = 0; i < AUTH_MSG.length; i++) if (AUTH_MSG[i][0].test(msg || "")) return AUTH_MSG[i][1];
    if (status === 429) return "Thao tác quá nhiều lần, vui lòng thử lại sau ít phút";
    return msg || ("Lỗi máy chủ (HTTP " + status + ")");
  }

  function SBError(status, body) {
    body = body || {};
    var raw = body.message || body.msg || body.error_description || body.error || "";
    var e = new Error(friendly(raw, body.code, status));
    e.status = status;
    e.code = body.code || body.error_code || "";
    e.raw = raw;
    return e;
  }

  function store(key) {
    return {
      get: function () { try { return JSON.parse(root.localStorage.getItem(key) || "null"); } catch (e) { return null; } },
      set: function (v) { try { if (v) root.localStorage.setItem(key, JSON.stringify(v)); else root.localStorage.removeItem(key); } catch (e) { /* private mode */ } },
    };
  }

  function create(url, key, opts) {
    opts = opts || {};
    url = String(url || "").replace(/\/+$/, "");
    var host = url.replace(/^https?:\/\//, "").split(/[.:/]/)[0] || "local";
    var saved = store(opts.storageKey || "sb-" + host + "-auth");
    var session = saved.get();
    var listeners = [];
    var refreshing = null;

    function emit() { listeners.forEach(function (fn) { try { fn(session); } catch (e) { /* ignore */ } }); }
    function setSession(s) {
      session = s && s.access_token ? { access_token: s.access_token, refresh_token: s.refresh_token,
                                         expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: s.user } : null;
      saved.set(session);
      emit();
    }

    function headers(extra, useSession) {
      var h = { apikey: key };
      if (useSession !== false && session) h.Authorization = "Bearer " + session.access_token;
      // anon key cũ (JWT) gửi kèm Authorization như supabase-js; key mới "sb_publishable_…" chỉ cần apikey
      else if (/^eyJ/.test(key)) h.Authorization = "Bearer " + key;
      for (var k in extra || {}) h[k] = extra[k];
      return h;
    }

    function raw(method, path, body, extra, useSession) {
      var init = { method: method, headers: headers(extra, useSession) };
      if (body !== undefined && body !== null) {
        if (typeof Blob !== "undefined" && body instanceof Blob) init.body = body;
        else { init.body = JSON.stringify(body); init.headers["Content-Type"] = "application/json"; }
      }
      return root.fetch(url + path, init).catch(function () {
        throw SBError(0, { message: "Không kết nối được máy chủ dữ liệu. Kiểm tra mạng rồi thử lại." });
      });
    }

    function parse(res) {
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = { message: t.slice(0, 200) }; }
        if (!res.ok) throw SBError(res.status, data);
        return data;
      });
    }

    function refresh() {
      if (!session) return Promise.resolve(null);
      if (!refreshing) {
        refreshing = raw("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token }, null, false)
          .then(parse)
          .then(function (s) { setSession(s); return session; }, function (e) {
            if (e.status >= 400 && e.status < 500) setSession(null);   // token bị thu hồi → đăng xuất; lỗi mạng → giữ phiên
            throw e;
          })
          .then(function (s) { refreshing = null; return s; }, function (e) { refreshing = null; throw e; });
      }
      return refreshing;
    }

    function fresh() {
      if (session && session.expires_at - 60 < Date.now() / 1000) return refresh().catch(function () { return null; });
      return Promise.resolve(session);
    }

    /** Request with the current session; refreshes an expired token once. */
    function request(method, path, body, extra) {
      return fresh().then(function () {
        return raw(method, path, body, extra).then(function (res) {
          if (res.status === 401 && session) {
            return refresh().then(function () { return raw(method, path, body, extra); }, function () { return raw(method, path, body, extra); });
          }
          return res;
        });
      }).then(function (res) {
        var range = res.headers.get("Content-Range");
        return parse(res).then(function (data) {
          if (range && Array.isArray(data)) data.count = +(range.split("/")[1]) || 0;
          return data;
        });
      });
    }

    function enc(v) { return encodeURIComponent(v); }
    function listVal(v) {
      v = String(v);
      return /[,()"\s]/.test(v) ? '"' + v.replace(/"/g, '\\"') + '"' : v;
    }

    function Query(table) {
      this.table = table;
      this.params = [];
      this.method = "GET";
      this.body = undefined;
      this.prefer = [];
    }
    Query.prototype = {
      select: function (cols) { this.params.push("select=" + enc(cols || "*")); return this; },
      _f: function (col, op, val) { this.params.push(enc(col) + "=" + op + "." + enc(val)); return this; },
      eq: function (c, v) { return this._f(c, "eq", v); },
      neq: function (c, v) { return this._f(c, "neq", v); },
      gt: function (c, v) { return this._f(c, "gt", v); },
      gte: function (c, v) { return this._f(c, "gte", v); },
      lt: function (c, v) { return this._f(c, "lt", v); },
      lte: function (c, v) { return this._f(c, "lte", v); },
      ilike: function (c, v) { return this._f(c, "ilike", v); },
      is: function (c, v) { return this._f(c, "is", v === null ? "null" : String(v)); },
      in: function (c, arr) { this.params.push(enc(c) + "=in.(" + arr.map(function (v) { return enc(listVal(v)); }).join(",") + ")"); return this; },
      /** or("code.ilike.*abc*,phone.ilike.*abc*") — raw PostgREST logic tree */
      or: function (expr) { this.params.push("or=(" + enc(expr) + ")"); return this; },
      order: function (col, o) {
        o = o || {};
        this.params.push("order=" + enc(col) + (o.desc ? ".desc" : ".asc") + (o.nullsLast ? ".nullslast" : ""));
        return this;
      },
      limit: function (n) { this.params.push("limit=" + (n | 0)); return this; },
      range: function (from, to) { this.params.push("offset=" + (from | 0), "limit=" + ((to | 0) - (from | 0) + 1)); return this; },
      count: function () { this.prefer.push("count=exact"); return this; },
      insert: function (rows) { this.method = "POST"; this.body = rows; this.prefer.push("return=representation"); return this; },
      upsert: function (rows, onConflict) {
        this.method = "POST"; this.body = rows;
        this.prefer.push("resolution=merge-duplicates", "return=representation");
        if (onConflict) this.params.push("on_conflict=" + enc(onConflict));
        return this;
      },
      update: function (patch) { this.method = "PATCH"; this.body = patch; this.prefer.push("return=representation"); return this; },
      delete: function () { this.method = "DELETE"; return this; },
      then: function (ok, fail) {
        var extra = this.prefer.length ? { Prefer: this.prefer.join(",") } : null;
        var qs = this.params.length ? "?" + this.params.join("&") : "";
        return request(this.method, "/rest/v1/" + this.table + qs, this.body, extra).then(ok, fail);
      },
    };

    var sb = {
      url: url,
      from: function (table) { return new Query(table); },
      rpc: function (fn, args) { return request("POST", "/rest/v1/rpc/" + fn, args || {}); },
      auth: {
        session: function () { return session; },
        user: function () { return session && session.user; },
        getSession: fresh,
        onChange: function (fn) { listeners.push(fn); },
        signIn: function (email, password) {
          return raw("POST", "/auth/v1/token?grant_type=password", { email: email, password: password }, null, false)
            .then(parse).then(function (s) { setSession(s); return session; });
        },
        /** → session, or null when the project still requires e-mail confirmation */
        signUp: function (email, password, data) {
          return raw("POST", "/auth/v1/signup", { email: email, password: password, data: data || {} }, null, false)
            .then(parse).then(function (s) { if (s && s.access_token) { setSession(s); return session; } return null; });
        },
        /** E-mail a password-reset link that comes back to redirectTo (must be allowed in Supabase → Auth → URL Configuration). */
        recover: function (email, redirectTo) {
          return raw("POST", "/auth/v1/recover" + (redirectTo ? "?redirect_to=" + enc(redirectTo) : ""), { email: email }, null, false).then(parse);
        },
        /** Pick up a session from an e-mail link (#access_token=…&type=recovery|signup); → "recovery" | "signup" | … | null */
        fromUrl: function () {
          var hash = String((root.location && root.location.hash) || "").replace(/^#/, "");
          if (!/(^|&)(access_token|error)=/.test(hash)) return Promise.resolve(null);
          var q = {};
          hash.split("&").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) q[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")); });
          try { root.history.replaceState(null, "", root.location.pathname + root.location.search); } catch (e) { /* ignore */ }
          if (q.error) {
            return Promise.reject(SBError(400, { message: /expired|invalid/i.test(q.error_description || q.error_code || "")
              ? "Link đã hết hạn hoặc đã dùng rồi — vui lòng gửi lại" : (q.error_description || q.error) }));
          }
          setSession({ access_token: q.access_token, refresh_token: q.refresh_token, expires_in: +q.expires_in || 3600, expires_at: +q.expires_at || 0 });
          return request("GET", "/auth/v1/user").then(function (u) {
            session.user = u;
            saved.set(session);
            emit();
            return q.type || "magiclink";
          });
        },
        signOut: function () {
          var had = session;
          setSession(null);
          if (!had) return Promise.resolve();
          // scope=local: only this browser; the shop owner's phone / other devices stay signed in
          return root.fetch(url + "/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: key, Authorization: "Bearer " + had.access_token } })
            .then(function () {}, function () {});
        },
        updateUser: function (attrs) {
          return request("PUT", "/auth/v1/user", attrs).then(function (u) {
            if (session) { session.user = u; saved.set(session); emit(); }
            return u;
          });
        },
      },
      storage: {
        bucket: "shop",
        url: function (path) { return url + "/storage/v1/object/public/shop/" + String(path).split("/").map(enc).join("/"); },
        upload: function (path, blob, contentType) {
          var p = String(path).split("/").map(enc).join("/");
          return request("POST", "/storage/v1/object/shop/" + p, blob,
                         { "Content-Type": contentType || blob.type || "application/octet-stream", "x-upsert": "false", "cache-control": "31536000" })
            .then(function () { return path; });
        },
        remove: function (paths) { return request("DELETE", "/storage/v1/object/shop", { prefixes: paths }); },
      },
    };
    return sb;
  }

  root.ShopSB = { create: create, friendly: friendly };
})(typeof window !== "undefined" ? window : globalThis);
