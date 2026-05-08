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

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderTable(wrap, users, currentUsername, onDelete) {
    if (!users || !users.length) {
      wrap.innerHTML = '<p class="admin-msg">暂无用户（不应发生）。</p>';
      return;
    }
    var rows = users
      .map(function (u) {
        var del =
          u.username === currentUsername
            ? '<span class="admin-muted">当前账号</span>'
            : '<button type="button" class="auth-bar__btn auth-bar__btn--danger admin-del" data-username="' +
              escapeHtml(u.username) +
              '">注销</button>';
        return (
          "<tr><td>" +
          escapeHtml(u.username) +
          "</td><td>" +
          (u.role === "admin" ? "管理员" : "普通用户") +
          "</td><td>" +
          del +
          "</td></tr>"
        );
      })
      .join("");
    wrap.innerHTML =
      '<table class="admin-table"><thead><tr><th>用户名</th><th>角色</th><th></th></tr></thead><tbody>' +
      rows +
      "</tbody></table>";
    wrap.querySelectorAll(".admin-del").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var name = btn.getAttribute("data-username");
        if (!name) return;
        if (!confirm("确定注销用户「" + name + "」？")) return;
        onDelete(name);
      });
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var form = document.getElementById("add-user-form");
    var msg = document.getElementById("add-user-msg");
    var wrap = document.getElementById("user-table-wrap");
    if (!form || !wrap) return;

    var currentUser = null;

    function setMsg(text, isErr) {
      if (!msg) return;
      msg.textContent = text || "";
      msg.classList.toggle("admin-msg--error", !!isErr);
    }

    function loadUsers() {
      credFetch(apiBase() + "/api/admin/users")
        .then(function (r) {
          if (r.status === 403) {
            wrap.innerHTML =
              '<p class="admin-msg admin-msg--error">需要管理员权限。</p>';
            return null;
          }
          return r.json();
        })
        .then(function (data) {
          if (!data || !data.users) return;
          return credFetch(apiBase() + "/api/auth/me").then(function (r2) {
            return r2.json().then(function (me) {
              currentUser = me && me.user ? me.user.username : "";
              renderTable(wrap, data.users, currentUser, deleteUser);
            });
          });
        })
        .catch(function () {
          wrap.innerHTML =
            '<p class="admin-msg admin-msg--error">加载失败，请确认已通过 npm start 访问。</p>';
        });
    }

    function deleteUser(username) {
      credFetch(
        apiBase() +
          "/api/admin/users/" +
          encodeURIComponent(username),
        { method: "DELETE" }
      )
        .then(function (r) {
          return r.json().then(function (body) {
            return { ok: r.ok, body: body };
          });
        })
        .then(function (x) {
          if (!x.ok) {
            alert((x.body && x.body.error) || "注销失败");
            return;
          }
          loadUsers();
        })
        .catch(function () {
          alert("网络错误");
        });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(form);
      var username = String(fd.get("username") || "").trim();
      var password = String(fd.get("password") || "");
      var role = String(fd.get("role") || "user");
      setMsg("");
      credFetch(apiBase() + "/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username,
          password: password,
          role: role,
        }),
      })
        .then(function (r) {
          return r.json().then(function (body) {
            return { ok: r.ok, body: body };
          });
        })
        .then(function (x) {
          if (!x.ok) {
            setMsg((x.body && x.body.error) || "添加失败", true);
            return;
          }
          form.reset();
          setMsg("已添加用户。");
          loadUsers();
        })
        .catch(function () {
          setMsg("网络错误", true);
        });
    });

    loadUsers();
  });
})();
