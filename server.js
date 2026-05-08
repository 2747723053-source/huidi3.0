/**
 * 惠帝 · 公开图库后端：把图片放进 lishuanglong 项目里的文件夹即可，保存文件后网站会自动列出（前端定时刷新）。
 *
 * 推荐（项目根目录，与 server.js 同级）：
 *   场景页 → 文件夹「场景」
 *   人物页 → 文件夹「人物」
 *   道具页 → 文件夹「道具」
 * 兼容旧路径：uploads/scenes、uploads/characters、uploads/props（同名文件以「中文文件夹」优先）
 *
 * 支持 jpg/png/gif/webp/bmp/svg；列表会与 data/manifest.json 中的名称合并。
 *
 * 启动：npm install && npm start（不提供网页上传接口，加图只通过文件夹）
 * 可选环境变量：PORT（默认 3847）、HUIDI_UPLOAD_TOKEN（设置后删图、改名称需 Bearer 或管理员 Cookie 会话）
 * SESSION_SECRET（会话密钥）、DEFAULT_ADMIN_PASSWORD（首次生成的 admin 密码，默认 123456）
 */

var express = require("express");
var session = require("express-session");
var fs = require("fs");
var path = require("path");

var userAuth = require("./user-auth.js");

var ROOT = __dirname;
var UPLOAD_ROOT = path.join(ROOT, "uploads");
var DATA_DIR = path.join(ROOT, "data");
var MANIFEST_PATH = path.join(DATA_DIR, "manifest.json");
var CATEGORIES = ["scenes", "characters", "props"];

/** API 栏目 → 项目根目录下的中文文件夹名 */
var CATEGORY_ZH_DIR = {
  scenes: "场景",
  characters: "人物",
  props: "道具",
};

function primaryDir(category) {
  return path.join(ROOT, CATEGORY_ZH_DIR[category]);
}

function legacyDir(category) {
  return path.join(UPLOAD_ROOT, category);
}

function resolveImagePath(category, filename) {
  var a = path.join(primaryDir(category), filename);
  if (fs.existsSync(a)) return a;
  var b = path.join(legacyDir(category), filename);
  if (fs.existsSync(b)) return b;
  return a;
}

var IMAGE_EXT = /\.(jpe?g|jfif|png|gif|webp|avif|bmp|svg)$/i;

function isImageFilename(name) {
  return IMAGE_EXT.test(name);
}

function manifestIndexByFile(list) {
  var byFile = {};
  (list || []).forEach(function (item) {
    if (item && item.file) byFile[item.file] = item;
  });
  return byFile;
}

/**
 * 扫描栏目目录：含根目录 + 一层子文件夹内的图片（不设更深递归）。
 * relPath 形如 "a.jpg" 或 "子文件夹/b.jpg"，用于 URL 与删除路径。
 */
function eachImageFileInCategory(category, visitor) {
  var seen = {};
  var dirs = [primaryDir(category), legacyDir(category)];
  dirs.forEach(function (rootDir) {
    fs.mkdirSync(rootDir, { recursive: true });
    scanGalleryRoot(rootDir, visitor, seen);
  });
}

function scanGalleryRoot(rootDir, visitor, seen) {
  var names = [];
  try {
    names = fs.readdirSync(rootDir);
  } catch (e) {
    return;
  }
  names.forEach(function (name) {
    var fp = path.join(rootDir, name);
    var stat;
    try {
      stat = fs.statSync(fp);
    } catch (e) {
      return;
    }
    if (stat.isDirectory()) {
      scanOneSubdir(rootDir, name, visitor, seen);
      return;
    }
    if (!stat.isFile() || !isImageFilename(name)) return;
    if (seen[name]) return;
    seen[name] = true;
    visitor(name, fp, stat);
  });
}

function scanOneSubdir(rootDir, subName, visitor, seen) {
  var subRoot = path.join(rootDir, subName);
  var subNames = [];
  try {
    subNames = fs.readdirSync(subRoot);
  } catch (e) {
    return;
  }
  subNames.forEach(function (name) {
    if (!isImageFilename(name)) return;
    var rel = subName + "/" + name;
    if (seen[rel]) return;
    var fp = path.join(subRoot, name);
    var stat;
    try {
      stat = fs.statSync(fp);
    } catch (e) {
      return;
    }
    if (!stat.isFile()) return;
    seen[rel] = true;
    visitor(rel, fp, stat);
  });
}

function countImagesInCategory(category) {
  var n = 0;
  eachImageFileInCategory(category, function () {
    n++;
  });
  return n;
}

function buildGalleryList(category, req) {
  var m = loadManifest();
  var manifestList = m[category] || [];
  var byFile = manifestIndexByFile(manifestList);
  var out = [];
  eachImageFileInCategory(category, function (filename, fp, stat) {
    var stem = path.basename(filename, path.extname(filename));
    var fromMan = byFile[filename];
    out.push({
      id: fromMan && fromMan.id ? fromMan.id : stem,
      file: filename,
      caption: fromMan && fromMan.caption != null ? fromMan.caption : stem,
      addedAt:
        fromMan && fromMan.addedAt
          ? fromMan.addedAt
          : Math.floor(stat.mtimeMs),
      url:
        "/uploads/" +
        category +
        "/" +
        filename
          .split("/")
          .map(function (seg) {
            return encodeURIComponent(seg);
          })
          .join("/"),
    });
  });
  out.sort(function (a, b) {
    return (b.addedAt || 0) - (a.addedAt || 0);
  });
  return out;
}

function findManifestOrDiskItem(category, id) {
  var m = loadManifest();
  var list = m[category] || [];
  var byId = list.find(function (x) {
    return String(x.id) === String(id);
  });
  if (byId) return { manifest: m, list: list, item: byId, category: category };
  var match = null;
  eachImageFileInCategory(category, function (filename) {
    if (match) return;
    var stem = path.basename(filename, path.extname(filename));
    if (stem === id) {
      match = filename;
    }
  });
  if (!match) return null;
  return {
    manifest: m,
    list: list,
    item: null,
    diskFile: match,
    category: category,
  };
}

function loadManifest() {
  try {
    var raw = fs.readFileSync(MANIFEST_PATH, "utf8");
    var m = JSON.parse(raw);
    CATEGORIES.forEach(function (c) {
      if (!Array.isArray(m[c])) m[c] = [];
    });
    return m;
  } catch (e) {
    var empty = {};
    CATEGORIES.forEach(function (c) {
      empty[c] = [];
    });
    return empty;
  }
}

function saveManifest(m) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(m, null, 2), "utf8");
}

function ensureCategory(cat) {
  if (CATEGORIES.indexOf(cat) === -1) {
    var err = new Error("invalid category");
    err.status = 400;
    throw err;
  }
}

var UPLOAD_TOKEN = process.env.HUIDI_UPLOAD_TOKEN || "";

function mutAuth(req, res, next) {
  if (!UPLOAD_TOKEN) return next();
  var h = req.headers.authorization || "";
  var want = "Bearer " + UPLOAD_TOKEN;
  if (h !== want) {
    return res.status(401).json({ error: "需要上传密钥（Authorization: Bearer …）" });
  }
  next();
}

/** 管理员登录会话可代替 Bearer，用于删图、改名称 */
function galleryMutAuth(req, res, next) {
  if (
    req.session &&
    req.session.user &&
    req.session.user.role === "admin"
  ) {
    return next();
  }
  return mutAuth(req, res, next);
}

function requireAdmin(req, res, next) {
  if (
    req.session &&
    req.session.user &&
    req.session.user.role === "admin"
  ) {
    return next();
  }
  return res.status(403).json({ error: "需要管理员登录" });
}

function safeJoinUnderRoot(absRoot, urlPart) {
  if (!urlPart || urlPart.indexOf("\0") !== -1) return null;
  var decoded;
  try {
    decoded = decodeURIComponent(urlPart);
  } catch (e) {
    return null;
  }
  if (decoded.indexOf("\0") !== -1) return null;
  var fp = path.resolve(absRoot, path.normalize(decoded));
  var rootR = path.resolve(absRoot);
  var rel = path.relative(rootR, fp);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return fp;
}

function sendGalleryUploads(absRoot) {
  return function (req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    var urlPart = req.url.split("?")[0];
    if (urlPart.charAt(0) === "/") urlPart = urlPart.slice(1);
    var fp = safeJoinUnderRoot(absRoot, urlPart);
    if (!fp) return next();
    fs.stat(fp, function (err, st) {
      if (err || !st.isFile()) return next();
      res.sendFile(fp, function (sendErr) {
        if (sendErr) next();
      });
    });
  };
}

fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
CATEGORIES.forEach(function (cat) {
  fs.mkdirSync(primaryDir(cat), { recursive: true });
  fs.mkdirSync(legacyDir(cat), { recursive: true });
});

fs.mkdirSync(DATA_DIR, { recursive: true });
userAuth.initUsersFile(DATA_DIR);

var app = express();
app.use(express.json({ limit: "512kb" }));
app.use(
  session({
    name: "huidi.sid",
    secret:
      process.env.SESSION_SECRET ||
      "huidi-session-dev-change-with-SESSION_SECRET",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

app.get("/api/health", function (req, res) {
  res.json({ ok: true });
});

app.get("/api/auth/me", function (req, res) {
  if (!req.session || !req.session.user) {
    return res.json({ user: null });
  }
  res.json({
    user: {
      username: req.session.user.username,
      role: req.session.user.role,
    },
  });
});

app.post("/api/auth/login", function (req, res) {
  var username =
    req.body && req.body.username != null
      ? String(req.body.username).trim()
      : "";
  var password =
    req.body && req.body.password != null
      ? String(req.body.password)
      : "";
  if (!username || !password) {
    return res.status(400).json({ error: "需要用户名与密码" });
  }
  var user = userAuth.findUser(DATA_DIR, username);
  if (!user || !userAuth.verifyPassword(user, password)) {
    return res.status(401).json({ error: "用户名或密码错误" });
  }
  var role = user.role === "admin" ? "admin" : "user";
  req.session.user = {
    username: user.username,
    role: role,
  };
  res.json({
    ok: true,
    user: {
      username: user.username,
      role: role,
    },
  });
});

app.post("/api/auth/logout", function (req, res) {
  req.session.destroy(function (err) {
    if (err) return res.status(500).json({ error: "退出失败" });
    res.json({ ok: true });
  });
});

app.get("/api/admin/users", requireAdmin, function (req, res) {
  var data = userAuth.loadUsers(DATA_DIR);
  var users = data.users.map(function (u) {
    return { username: u.username, role: u.role === "admin" ? "admin" : "user" };
  });
  res.json({ users: users });
});

app.post("/api/admin/users", requireAdmin, function (req, res) {
  var username =
    req.body && req.body.username != null
      ? String(req.body.username).trim()
      : "";
  var password =
    req.body && req.body.password != null
      ? String(req.body.password)
      : "";
  var roleRaw =
    req.body && req.body.role != null ? String(req.body.role).trim() : "user";
  if (!username || username.length > 64) {
    return res.status(400).json({ error: "用户名无效（1～64 字符）" });
  }
  if (!password || password.length < 4) {
    return res.status(400).json({ error: "密码至少 4 位" });
  }
  var role = roleRaw === "admin" ? "admin" : "user";
  var result = userAuth.addUserRecord(DATA_DIR, username, password, role);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ ok: true });
});

app.delete("/api/admin/users/:username", requireAdmin, function (req, res) {
  var username = req.params.username ? String(req.params.username) : "";
  var current = req.session.user.username;
  var result = userAuth.deleteUserRecord(DATA_DIR, username, current);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ ok: true });
});

CATEGORIES.forEach(function (cat) {
  app.use("/uploads/" + cat, sendGalleryUploads(primaryDir(cat)));
  app.use("/uploads/" + cat, sendGalleryUploads(legacyDir(cat)));
  app.use("/uploads/" + cat, function (req, res) {
    res.sendStatus(404);
  });
});

app.get("/api/gallery/:category", function (req, res) {
  try {
    ensureCategory(req.params.category);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  res.json(buildGalleryList(req.params.category, req));
});

/** 调试：看服务器实际扫描到哪些文件（确认「场景」路径是否放对） */
app.get("/api/gallery-status/:category", function (req, res) {
  try {
    ensureCategory(req.params.category);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  var cat = req.params.category;
  var files = [];
  eachImageFileInCategory(cat, function (filename) {
    files.push(filename);
  });
  files.sort();
  res.json({
    category: cat,
    folderZh: primaryDir(cat),
    folderLegacy: legacyDir(cat),
    imageCount: files.length,
    sampleFiles: files.slice(0, 40),
    hint:
      "imageCount 为 0 表示进程读到的目录里没有支持的图片；请对照 folderZh 的绝对路径放置文件。",
  });
});

app.patch("/api/gallery/:category/:id", galleryMutAuth, function (req, res) {
  try {
    ensureCategory(req.params.category);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  var caption =
    req.body && req.body.caption != null ? String(req.body.caption).trim() : null;
  if (caption === null) {
    return res.status(400).json({ error: "需要 JSON body: { caption }" });
  }
  var found = findManifestOrDiskItem(req.params.category, req.params.id);
  if (!found) return res.status(404).json({ error: "未找到" });
  var m = found.manifest;
  var list = m[found.category];
  if (found.item) {
    found.item.caption = caption;
  } else if (found.diskFile) {
    var stem = path.basename(found.diskFile, path.extname(found.diskFile));
    list.push({
      id: stem,
      file: found.diskFile,
      caption: caption,
      addedAt: Date.now(),
    });
  }
  saveManifest(m);
  res.json({ ok: true });
});

app.delete("/api/gallery/:category/:id", galleryMutAuth, function (req, res) {
  try {
    ensureCategory(req.params.category);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  var found = findManifestOrDiskItem(req.params.category, req.params.id);
  if (!found) return res.status(404).json({ error: "未找到" });
  var m = found.manifest;
  var list = m[found.category];
  var filename = found.item ? found.item.file : found.diskFile;
  var fp = resolveImagePath(req.params.category, filename);
  try {
    fs.unlinkSync(fp);
  } catch (e) {}
  var alt =
    fp === path.join(primaryDir(req.params.category), filename)
      ? path.join(legacyDir(req.params.category), filename)
      : path.join(primaryDir(req.params.category), filename);
  try {
    fs.unlinkSync(alt);
  } catch (e) {}
  var next = list.filter(function (x) {
    return x.file !== filename;
  });
  m[found.category] = next;
  saveManifest(m);
  res.json({ ok: true });
});

app.use(function (err, req, res, next) {
  if (err && err.message) {
    return res.status(400).json({ error: err.message || String(err) });
  }
  next(err);
});

app.get("/admin-users.html", function (req, res) {
  if (!req.session || !req.session.user || req.session.user.role !== "admin") {
    return res.redirect(302, "/index.html");
  }
  res.sendFile(path.join(ROOT, "admin-users.html"));
});

var STATIC_SKIP = /^\/(?:node_modules|data|\.git)(?:\/|$)/;
app.use(function (req, res, next) {
  if (STATIC_SKIP.test(req.path)) return res.sendStatus(404);
  next();
});
app.use(express.static(ROOT, { index: ["index.html"] }));

var PORT = Number(process.env.PORT) || 3847;
app.listen(PORT, function () {
  console.log("惠帝图库: http://127.0.0.1:" + PORT);
  console.log(
    "图片放入项目根目录文件夹即可：「场景」「人物」「道具」（或与 uploads/scenes 等兼容路径）"
  );
  CATEGORIES.forEach(function (cat) {
    var zh = CATEGORY_ZH_DIR[cat];
    var n = countImagesInCategory(cat);
    console.log(
      "  [" +
        zh +
        " → " +
        cat +
        "] " +
        n +
        " 张 | " +
        primaryDir(cat)
    );
  });
  console.log(
    "调试某一栏是否读到文件：浏览器打开 http://127.0.0.1:" +
      PORT +
      "/api/gallery-status/scenes"
  );
  if (UPLOAD_TOKEN) {
    console.log(
      "已启用 HUIDI_UPLOAD_TOKEN：删图、改名称需 Bearer 密钥或管理员登录（/api/auth/login）。"
    );
  } else {
    console.log(
      "警告：未设置 HUIDI_UPLOAD_TOKEN，任意访客均可删除图库条目并改名称。公网建议设置密钥或仅信任本地访问。"
    );
  }
  console.log(
    "用户与管理员：默认账号 admin，初始密码见首次启动日志或环境变量 DEFAULT_ADMIN_PASSWORD；管理用户页 /admin-users.html（需管理员登录）。"
  );
  if (process.env.NODE_ENV === "production" && !UPLOAD_TOKEN) {
    console.warn(
      "[安全] 生产环境未设置 HUIDI_UPLOAD_TOKEN，图库可被他人篡改。"
    );
  }
});
