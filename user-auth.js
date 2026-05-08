/**
 * 用户账号：data/users.json，密码 bcrypt 存储。
 */
var fs = require("fs");
var path = require("path");
var bcrypt = require("bcryptjs");

var DEFAULT_ADMIN_USER = "admin";
var DEFAULT_ADMIN_PASSWORD = "123456";

function usersPath(dataDir) {
  return path.join(dataDir, "users.json");
}

function loadUsers(dataDir) {
  var p = usersPath(dataDir);
  try {
    var raw = fs.readFileSync(p, "utf8");
    var data = JSON.parse(raw);
    if (!Array.isArray(data.users)) data.users = [];
    return data;
  } catch (e) {
    return { users: [] };
  }
}

function saveUsers(dataDir, data) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(usersPath(dataDir), JSON.stringify(data, null, 2), "utf8");
}

function initUsersFile(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  var p = usersPath(dataDir);
  var pwd =
    process.env.DEFAULT_ADMIN_PASSWORD != null &&
    String(process.env.DEFAULT_ADMIN_PASSWORD).length
      ? String(process.env.DEFAULT_ADMIN_PASSWORD)
      : DEFAULT_ADMIN_PASSWORD;

  if (!fs.existsSync(p)) {
    var hash = bcrypt.hashSync(pwd, 10);
    saveUsers(dataDir, {
      users: [
        {
          username: DEFAULT_ADMIN_USER,
          passwordHash: hash,
          role: "admin",
        },
      ],
    });
    console.log(
      "已创建默认管理员账号：" +
        DEFAULT_ADMIN_USER +
        " / 初始密码：" +
        pwd +
        "（可通过环境变量 DEFAULT_ADMIN_PASSWORD 修改）"
    );
    return;
  }

  var data = loadUsers(dataDir);
  if (!data.users.length) {
    var h = bcrypt.hashSync(pwd, 10);
    data.users.push({
      username: DEFAULT_ADMIN_USER,
      passwordHash: h,
      role: "admin",
    });
    saveUsers(dataDir, data);
    console.log(
      "用户库为空，已写入默认管理员 " +
        DEFAULT_ADMIN_USER +
        " / 初始密码：" +
        pwd
    );
  }
}

function findUser(dataDir, username) {
  var data = loadUsers(dataDir);
  return data.users.find(function (u) {
    return u.username === username;
  });
}

function verifyPassword(user, plain) {
  if (!user || !plain) return false;
  return bcrypt.compareSync(plain, user.passwordHash);
}

function countAdmins(dataDir) {
  return loadUsers(dataDir).users.filter(function (u) {
    return u.role === "admin";
  }).length;
}

function addUserRecord(dataDir, username, plainPassword, role) {
  var data = loadUsers(dataDir);
  if (data.users.some(function (u) {
    return u.username === username;
  })) {
    return { ok: false, error: "用户名已存在" };
  }
  var hash = bcrypt.hashSync(plainPassword, 10);
  data.users.push({
    username: username,
    passwordHash: hash,
    role: role === "admin" ? "admin" : "user",
  });
  saveUsers(dataDir, data);
  return { ok: true };
}

function deleteUserRecord(dataDir, username, currentUsername) {
  var data = loadUsers(dataDir);
  var idx = data.users.findIndex(function (u) {
    return u.username === username;
  });
  if (idx === -1) return { ok: false, error: "用户不存在" };
  var target = data.users[idx];
  if (target.username === currentUsername) {
    return { ok: false, error: "不能删除当前登录账号" };
  }
  if (target.role === "admin" && countAdmins(dataDir) <= 1) {
    return { ok: false, error: "不能删除最后一位管理员" };
  }
  data.users.splice(idx, 1);
  saveUsers(dataDir, data);
  return { ok: true };
}

module.exports = {
  initUsersFile: initUsersFile,
  loadUsers: loadUsers,
  findUser: findUser,
  verifyPassword: verifyPassword,
  addUserRecord: addUserRecord,
  deleteUserRecord: deleteUserRecord,
  DEFAULT_ADMIN_USER: DEFAULT_ADMIN_USER,
};
