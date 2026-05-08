(function () {
  function apiBase() {
    if (
      typeof window.HUIDI_API_BASE === "string" &&
      window.HUIDI_API_BASE.length
    ) {
      return window.HUIDI_API_BASE.replace(/\/$/, "");
    }
    return "";
  }

  function credFetch(url, opts) {
    var o = opts || {};
    return fetch(url, {
      credentials: "include",
      cache: "no-store",
      method: o.method,
      headers: o.headers,
      body: o.body,
    });
  }

  function render(host, user, errMsg) {
    host.innerHTML = "";
    if (errMsg) {
      var er = document.createElement("p");
      er.className = "auth-bar__error";
      er.setAttribute("role", "alert");
      er.textContent = errMsg;
      host.appendChild(er);
    }

    if (user) {
      var wrap = document.createElement("div");
      wrap.className = "auth-bar__logged";
      var span = document.createElement("span");
      span.className = "auth-bar__name";
      span.textContent =
        user.role === "admin"
          ? user.username + "（管理员）"
          : user.username;
      wrap.appendChild(span);
      if (user.role === "admin") {
        var a = document.createElement("a");
        a.href = "admin-users.html";
        a.className = "auth-bar__link";
        a.textContent = "管理用户";
        wrap.appendChild(a);
      }
      var out = document.createElement("button");
      out.type = "button";
      out.className = "auth-bar__btn auth-bar__btn--ghost";
      out.textContent = "退出";
      out.addEventListener("click", function () {
        credFetch(apiBase() + "/api/auth/logout", { method: "POST" })
          .then(function (r) {
            return r.json();
          })
          .then(function () {
            location.reload();
          })
          .catch(function () {
            location.reload();
          });
      });
      wrap.appendChild(out);
      host.appendChild(wrap);
      return;
    }

    var form = document.createElement("form");
    form.className = "auth-bar__form";
    form.setAttribute("autocomplete", "on");

    var u = document.createElement("input");
    u.type = "text";
    u.name = "username";
    u.placeholder = "用户名";
    u.className = "auth-bar__input";
    u.setAttribute("aria-label", "用户名");

    var p = document.createElement("input");
    p.type = "password";
    p.name = "password";
    p.placeholder = "密码";
    p.className = "auth-bar__input";
    p.setAttribute("aria-label", "密码");

    var btn = document.createElement("button");
    btn.type = "submit";
    btn.className = "auth-bar__btn";
    btn.textContent = "登录";

    form.appendChild(u);
    form.appendChild(p);
    form.appendChild(btn);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = u.value.trim();
      var pass = p.value;
      if (!name || !pass) return;
      credFetch(apiBase() + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: name, password: pass }),
      })
        .then(function (r) {
          return r.json().then(function (body) {
            return { ok: r.ok, body: body };
          });
        })
        .then(function (x) {
          if (x.ok && x.body && x.body.user) {
            location.reload();
            return;
          }
          render(
            host,
            null,
            (x.body && x.body.error) || "登录失败"
          );
        })
        .catch(function () {
          render(host, null, "网络错误");
        });
    });

    host.appendChild(form);
  }

  document.addEventListener("DOMContentLoaded", function () {
    var host = document.getElementById("auth-bar");
    if (!host) return;

    if (location.protocol !== "http:" && location.protocol !== "https:") {
      host.innerHTML =
        '<span class="auth-bar__hint">file 打开时无法登录；请 npm start 后用 http 访问。</span>';
      return;
    }

    credFetch(apiBase() + "/api/auth/me")
      .then(function (r) {
        return r.json();
      })
      .then(function (d) {
        render(host, d && d.user ? d.user : null, null);
      })
      .catch(function () {
        render(host, null, null);
      });
  });
})();
