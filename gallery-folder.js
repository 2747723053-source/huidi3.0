(function () {
  function apiBaseUrl() {
    if (typeof window.HUIDI_API_BASE === "string") return window.HUIDI_API_BASE;
    return "";
  }

  function authHeadersJson() {
    var h = { "Content-Type": "application/json" };
    var t = window.HUIDI_UPLOAD_TOKEN;
    if (t) h.Authorization = "Bearer " + t;
    return h;
  }

  function authHeadersMultipart() {
    var t = window.HUIDI_UPLOAD_TOKEN;
    if (!t) return {};
    return { Authorization: "Bearer " + t };
  }

  var galleryCred = { credentials: "include", cache: "no-store" };

  function detectPublicApi() {
    if (location.protocol !== "http:" && location.protocol !== "https:") {
      return Promise.resolve(false);
    }
    if (window.HUIDI_USE_PUBLIC_API === false) {
      return Promise.resolve(false);
    }
    var base = apiBaseUrl();
    return fetch(
      base + "/api/health",
      Object.assign({ method: "GET" }, galleryCred)
    )
      .then(function (r) {
        return r.ok;
      })
      .catch(function () {
        return false;
      });
  }

  function createHttpAdapter(category) {
    var base = apiBaseUrl();
    return {
      kind: "http",
      list: function () {
        return fetch(
          base + "/api/gallery/" + encodeURIComponent(category),
          galleryCred
        ).then(function (r) {
          if (!r.ok) throw new Error("加载列表失败");
          return r.json();
        });
      },
      remove: function (id) {
        return fetch(
          base +
            "/api/gallery/" +
            encodeURIComponent(category) +
            "/" +
            encodeURIComponent(id),
          Object.assign({}, galleryCred, {
            method: "DELETE",
            headers: authHeadersMultipart(),
          })
        ).then(function (r) {
          if (!r.ok) throw new Error("删除失败");
          return r.json();
        });
      },
      updateCaption: function (id, caption) {
        return fetch(
          base +
            "/api/gallery/" +
            encodeURIComponent(category) +
            "/" +
            encodeURIComponent(id),
          Object.assign({}, galleryCred, {
            method: "PATCH",
            headers: authHeadersJson(),
            body: JSON.stringify({ caption: caption }),
          })
        ).then(function (r) {
          if (!r.ok) throw new Error("保存名称失败");
          return r.json();
        });
      },
    };
  }

  function createOfflineAdapter() {
    return {
      kind: "offline",
      list: function () {
        return Promise.resolve([]);
      },
      remove: function () {
        return Promise.reject(new Error("offline"));
      },
      updateCaption: function () {
        return Promise.reject(new Error("offline"));
      },
    };
  }

  document.addEventListener("DOMContentLoaded", function () {
    var main = document.querySelector("main[data-gallery]");
    if (!main) return;

    var category = main.getAttribute("data-gallery");

    function zhFolderForCategory(cat) {
      return cat === "scenes"
        ? "场景"
        : cat === "characters"
          ? "人物"
          : "道具";
    }

    function diagnosticPageUrl() {
      var root =
        typeof window.HUIDI_API_BASE === "string" &&
        window.HUIDI_API_BASE.length
          ? window.HUIDI_API_BASE.replace(/\/$/, "")
          : window.location.origin;
      return (
        root +
        "/api/gallery-status/" +
        encodeURIComponent(category)
      );
    }

    function resolveMediaUrl(u) {
      if (!u) return u;
      if (/^https?:\/\//i.test(u)) return u;
      var base =
        typeof window.HUIDI_API_BASE === "string"
          ? window.HUIDI_API_BASE.replace(/\/$/, "")
          : "";
      if (base && u.charAt(0) === "/") return base + u;
      return u;
    }

    var grid = document.getElementById("user-gallery");
    var emptyHint = document.getElementById("gallery-empty");

    if (!grid) return;

    if (location.protocol === "file:") {
      var ban = document.createElement("div");
      ban.className = "gallery-file-protocol-banner";
      ban.setAttribute("role", "alert");
      ban.innerHTML =
        "<strong>当前是本地 file 打开网页，不会读取「" +
        zhFolderForCategory(category) +
        "」文件夹。</strong><br>请在终端进入本项目目录运行 <code>npm start</code>，再用浏览器打开 <code>http://127.0.0.1:3847/" +
        (category === "scenes"
          ? "scenes"
          : category === "characters"
            ? "characters"
            : "props") +
        ".html</code>（端口以终端为准）。";
      main.insertBefore(ban, main.firstChild);
    }

    var adapter = null;
    var sessionUser = null;
    var canMutate = true;

    function fetchSessionUser() {
      var base = apiBaseUrl();
      return fetch(base + "/api/auth/me", galleryCred)
        .then(function (r) {
          return r.json();
        })
        .then(function (d) {
          sessionUser = d && d.user ? d.user : null;
          return sessionUser;
        })
        .catch(function () {
          sessionUser = null;
          return null;
        });
    }
    var urlById = {};
    var lightbox = null;
    var lightboxImg = null;
    var lightboxNameInput = null;
    var lightboxCaptionBaseline = "";

    function revokeBlobUrls() {
      Object.keys(urlById).forEach(function (id) {
        var u = urlById[id];
        if (u && String(u).indexOf("blob:") === 0) URL.revokeObjectURL(u);
      });
      urlById = {};
    }

    function flushLightboxCaption() {
      if (!canMutate) return;
      if (
        !lightbox ||
        lightbox.hidden ||
        lightbox._photoId == null ||
        !adapter ||
        !lightboxNameInput
      ) {
        return;
      }
      var id = lightbox._photoId;
      var v = lightboxNameInput.value.trim();
      if (v === lightboxCaptionBaseline) return;
      adapter
        .updateCaption(id, v)
        .then(function () {
          lightboxCaptionBaseline = v;
          var sid = String(id);
          var fig = grid.querySelector(
            '.gallery-card[data-photo-id="' + sid + '"]'
          );
          if (fig) {
            var inp = fig.querySelector(".gallery-card__caption-input");
            if (inp) inp.value = v;
          }
          if (lightboxImg) lightboxImg.alt = v || "预览";
        })
        .catch(console.error);
    }

    function ensureLightbox() {
      if (lightbox) return;
      lightbox = document.createElement("div");
      lightbox.id = "gallery-lightbox";
      lightbox.className = "gallery-lightbox";
      lightbox.setAttribute("role", "dialog");
      lightbox.setAttribute("aria-modal", "true");
      lightbox.setAttribute("aria-label", "图片预览");
      lightbox.hidden = true;

      var backdrop = document.createElement("div");
      backdrop.className = "gallery-lightbox__backdrop";

      var panel = document.createElement("div");
      panel.className = "gallery-lightbox__panel";

      var closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "gallery-lightbox__close";
      closeBtn.setAttribute("aria-label", "关闭预览");
      closeBtn.textContent = "×";

      lightboxImg = document.createElement("img");
      lightboxImg.className = "gallery-lightbox__img";
      lightboxImg.alt = "";

      var nameRow = document.createElement("div");
      nameRow.className = "gallery-lightbox__name-row";

      var nameLabel = document.createElement("label");
      nameLabel.className = "gallery-lightbox__name-label";
      nameLabel.setAttribute("for", "gallery-lightbox-name");
      nameLabel.textContent = "名称";

      lightboxNameInput = document.createElement("input");
      lightboxNameInput.type = "text";
      lightboxNameInput.id = "gallery-lightbox-name";
      lightboxNameInput.className = "gallery-lightbox__name-input";
      lightboxNameInput.placeholder = "输入名称或说明";
      lightboxNameInput.setAttribute("autocomplete", "off");

      lightboxNameInput.addEventListener("blur", function () {
        flushLightboxCaption();
      });
      lightboxNameInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          lightboxNameInput.blur();
        }
      });

      nameRow.appendChild(nameLabel);
      nameRow.appendChild(lightboxNameInput);

      panel.appendChild(closeBtn);
      panel.appendChild(lightboxImg);
      panel.appendChild(nameRow);
      lightbox.appendChild(backdrop);
      lightbox.appendChild(panel);
      document.body.appendChild(lightbox);

      function closeLightbox() {
        flushLightboxCaption();
        lightbox._photoId = null;
        lightbox.hidden = true;
        document.body.classList.remove("gallery-lightbox-open");
        document.removeEventListener("keydown", onKeyDown);
        var restore = lightbox._returnFocus;
        lightbox._returnFocus = null;
        if (restore && typeof restore.focus === "function") {
          restore.focus();
        }
      }

      function onKeyDown(e) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeLightbox();
        }
      }

      backdrop.addEventListener("click", closeLightbox);
      closeBtn.addEventListener("click", closeLightbox);

      lightbox._close = closeLightbox;
      lightbox._onKeyDown = onKeyDown;
    }

    function openPreview(id) {
      var sid = String(id);
      var url = urlById[sid];
      if (!url) return;
      ensureLightbox();
      var fig = grid.querySelector(
        '.gallery-card[data-photo-id="' + sid + '"]'
      );
      var caption = "";
      if (fig) {
        var inp = fig.querySelector(".gallery-card__caption-input");
        caption = inp ? inp.value.trim() : "";
      }
      lightbox._photoId = sid;
      lightboxCaptionBaseline = caption;
      lightbox._returnFocus = document.activeElement;
      lightboxImg.src = url;
      lightboxImg.alt = caption || "预览";
      lightboxNameInput.value = caption;
      lightboxNameInput.readOnly = !canMutate;
      lightboxNameInput.title = canMutate
        ? ""
        : "仅管理员可修改名称";
      lightbox.hidden = false;
      document.body.classList.add("gallery-lightbox-open");
      document.addEventListener("keydown", lightbox._onKeyDown);
      lightbox.querySelector(".gallery-lightbox__close").focus();
    }

    function render(rows) {
      revokeBlobUrls();
      grid.innerHTML = "";

      if (emptyHint) {
        emptyHint.hidden = rows.length > 0;
        if (rows.length === 0 && adapter && adapter.kind === "http") {
          emptyHint.textContent =
            "暂无图片。请确认：① 已运行 npm start，并用 http:// 打开本页；② 图片在项目「" +
            zhFolderForCategory(category) +
            "」文件夹内（根目录或一层子文件夹），jpg/png/webp 等；③ 打开 " +
            diagnosticPageUrl() +
            " ，若 imageCount 为 0 表示服务器未读到文件。";
          emptyHint.hidden = false;
        }
        if (rows.length === 0 && adapter && adapter.kind === "offline") {
          emptyHint.textContent =
            "未连接图库服务。请在本项目目录运行 npm start，再用浏览器打开终端里的 http 地址；把图片放进「" +
            zhFolderForCategory(category) +
            "」文件夹。";
          emptyHint.hidden = false;
        }
      }

      rows
        .slice()
        .sort(function (a, b) {
          return (b.addedAt || 0) - (a.addedAt || 0);
        })
        .forEach(function (row) {
          var sid = String(row.id);
          var url = row.url;
          if (!url && row.blob) {
            url = URL.createObjectURL(row.blob);
          } else if (url && adapter && adapter.kind === "http") {
            url = resolveMediaUrl(url);
          }
          if (!url) return;
          urlById[sid] = url;

          var fig = document.createElement("figure");
          fig.className = "gallery-card";
          fig.dataset.photoId = sid;

          var wrap = document.createElement("div");
          wrap.className = "gallery-card__img-wrap";

          var img = document.createElement("img");
          img.src = url;
          img.alt = row.caption || row.name || "";
          img.loading = "lazy";
          img.className = "gallery-card__thumb";
          img.title = "点击预览大图";
          img.tabIndex = 0;
          img.dataset.photoId = sid;

          var del = document.createElement("button");
          del.type = "button";
          del.className = "gallery-card__remove";
          del.setAttribute("aria-label", "删除此图");
          del.textContent = "×";
          del.dataset.id = sid;
          if (!canMutate) {
            del.hidden = true;
            del.setAttribute("aria-hidden", "true");
          }

          wrap.appendChild(img);
          wrap.appendChild(del);

          var cap = document.createElement("div");
          cap.className = "gallery-card__caption";

          var capInput = document.createElement("input");
          capInput.type = "text";
          capInput.className = "gallery-card__caption-input";
          capInput.value = row.caption || "";
          capInput.placeholder = "说明";
          capInput.dataset.id = sid;
          if (!canMutate) {
            capInput.readOnly = true;
            capInput.title = "仅浏览";
            capInput.tabIndex = -1;
          }

          cap.appendChild(capInput);

          fig.appendChild(wrap);
          fig.appendChild(cap);
          grid.appendChild(fig);
        });
    }

    function refresh() {
      return adapter.list().then(render).catch(function (e) {
        console.error(e);
        if (emptyHint) {
          emptyHint.textContent =
            adapter && adapter.kind === "http"
              ? "无法加载图库接口，请确认已启动服务（npm start）。"
              : "加载失败。";
          emptyHint.hidden = false;
        }
      });
    }

    function bindUi() {
      grid.addEventListener("click", function (e) {
        var t = e.target;
        if (t && t.classList && t.classList.contains("gallery-card__remove")) {
          if (!canMutate) return;
          var rid = t.dataset.id;
          if (!adapter || !rid) return;
          adapter.remove(rid).then(refresh).catch(console.error);
          return;
        }
        if (
          t &&
          t.tagName === "IMG" &&
          t.classList.contains("gallery-card__thumb")
        ) {
          openPreview(t.dataset.photoId);
        }
      });

      grid.addEventListener("keydown", function (e) {
        var t = e.target;
        if (
          t &&
          t.tagName === "IMG" &&
          t.classList.contains("gallery-card__thumb") &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          openPreview(t.dataset.photoId);
        }
      });

      grid.addEventListener(
        "change",
        function (e) {
          var t = e.target;
          if (
            t &&
            t.classList &&
            t.classList.contains("gallery-card__caption-input")
          ) {
            if (!canMutate) return;
            var rid = t.dataset.id;
            if (!adapter || !rid) return;
            adapter.updateCaption(rid, t.value.trim()).catch(console.error);
          }
        },
        true
      );
    }

    bindUi();

    function applyPublicPermissions() {
      var lead = main.querySelector(".page-lead");
      var folderTip =
        "开发时在项目里打开「" +
        zhFolderForCategory(category) +
        "」文件夹（与 server.js 同级）放入图片，运行 npm start 后访客即可在本页看到；也可使用 uploads/" +
        category +
        "/ 。";
      if (adapter && adapter.kind === "http") {
        var tokenMutate = !!window.HUIDI_UPLOAD_TOKEN;
        var adminMutate =
          sessionUser && sessionUser.role === "admin";
        canMutate = tokenMutate || adminMutate;
        if (!canMutate) {
          document.body.classList.add("gallery-public-readonly");
          if (lead) {
            lead.textContent =
              "图片由服务器文件夹同步，仅可浏览与预览。" + folderTip;
          }
        } else {
          document.body.classList.remove("gallery-public-readonly");
          if (lead) {
            var parts = [];
            if (adminMutate) parts.push("已以管理员登录");
            if (tokenMutate) parts.push("已配置管理密钥");
            var head =
              parts.length > 0
                ? parts.join("；") +
                  "：可删除条目或改名称；新增图片请放入文件夹，无网页上传。"
                : "可删除条目或改名称；新增图片请放入文件夹，无网页上传。";
            lead.textContent = head + folderTip;
          }
        }
      } else {
        canMutate = false;
        document.body.classList.add("gallery-public-readonly");
        if (lead) {
          lead.textContent =
            "本站已关闭网页上传与本地缓存图库。请运行 npm start，用 http:// 打开本页；" +
            folderTip;
        }
      }
    }

    var pollTimer = null;

    function stopAutoRefresh() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function startAutoRefresh() {
      if (!adapter || adapter.kind !== "http") return;
      stopAutoRefresh();
      var ms =
        typeof window.HUIDI_REFRESH_MS === "number"
          ? window.HUIDI_REFRESH_MS
          : 5000;
      pollTimer = setInterval(function () {
        if (document.visibilityState === "hidden") return;
        if (lightbox && !lightbox.hidden) return;
        refresh();
      }, ms);
    }

    window.addEventListener("beforeunload", stopAutoRefresh);

    detectPublicApi().then(function (useHttp) {
      if (
        !useHttp &&
        (location.protocol === "http:" || location.protocol === "https:")
      ) {
        var wb = document.createElement("div");
        wb.className =
          "gallery-file-protocol-banner gallery-backend-missing-banner";
        wb.setAttribute("role", "alert");
        wb.innerHTML =
          "<strong>当前页所在地址没有惠帝后端接口。</strong>若使用 Live Server、Python <code>http.server</code> 等打开 HTML，<strong>无法</strong>读取「场景」等文件夹里的图片。<br>请在终端进入本项目运行 <code>npm start</code>，只用终端里显示的地址打开（例如 <code>http://127.0.0.1:3847/scenes.html</code>）。若必须用其它工具预览网页，在 <code>owner-config.js</code> 之前加上：<code>window.HUIDI_API_BASE = \"http://127.0.0.1:3847\";</code>（端口改成终端里的）。";
        main.insertBefore(wb, main.firstChild);
      }
      if (useHttp) {
        return fetchSessionUser().then(function () {
          adapter = createHttpAdapter(category);
          applyPublicPermissions();
          return refresh().then(function () {
            startAutoRefresh();
          });
        });
      }
      adapter = createOfflineAdapter();
      applyPublicPermissions();
      return refresh();
    });
  });
})();
