const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "blog-sync-slugs-"));

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function runSync(site, kbase, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [path.join(site, "scripts", "sync-kbase.js")], {
    cwd: site,
    encoding: "utf8",
    env: {
      ...process.env,
      KBASE_SOURCE: "local",
      KBASE_LOCAL_PATH: kbase,
      KBASE_PUBLIC_DIR: "public",
      NODE_PATH: path.join(root, "node_modules")
    }
  });
  assert.strictEqual(result.status, expectedStatus, `同步退出码不符合预期：${result.stderr || result.stdout}`);
  return result;
}

function readIndex(site) {
  return JSON.parse(fs.readFileSync(path.join(site, "assets", "data", "articles.json"), "utf8"));
}

function htmlFiles(site) {
  return fs.readdirSync(path.join(site, "posts", "kbase")).filter((file) => file.endsWith(".html"));
}

try {
  const site = path.join(scratch, "site");
  const kbase = path.join(scratch, "kbase");
  const postsDir = path.join(site, "posts", "kbase");
  const indexFile = path.join(site, "assets", "data", "articles.json");
  write(path.join(site, "scripts", "sync-kbase.js"), fs.readFileSync(path.join(root, "scripts", "sync-kbase.js"), "utf8"));

  const original = path.join(kbase, "public", "my_local", "a-测试", "2026-01-02_短链接测试.md");
  write(original, "# 短链接测试\n\n记录日期：2026-01-02\n**最后更新**：2026-01-03\n范围：内部目录\n\n正文内容。\n");
  runSync(site, kbase);

  const first = readIndex(site).articles[0];
  assert.strictEqual(first.summary, "正文内容。", "摘要应跳过记录日期、更新日期与范围");
  assert.match(first.id, /^2026-01-02-[0-9a-f]{12}$/, "默认地址应使用日期和短哈希");
  assert.strictEqual(first.href, `/posts/kbase/${first.id}.html`);
  assert(/^[\x00-\x7F]+$/.test(first.href), "默认文章地址不应包含中文或百分号编码");
  assert.strictEqual(first.title, "短链接测试", "短链接不应改变文章标题");
  assert(fs.existsSync(path.join(postsDir, `${first.id}.html`)), "短链接文章 HTML 未生成");

  const archived = path.join(kbase, "public", "my_local", "b-新目录", "archived", path.basename(original));
  fs.mkdirSync(path.dirname(archived), { recursive: true });
  fs.renameSync(original, archived);
  runSync(site, kbase);
  const moved = readIndex(site).articles[0];
  assert.strictEqual(moved.href, first.href, "移动目录或归档不应改变默认地址");
  assert.strictEqual(moved.sourcePath, "my_local/b-新目录/archived/2026-01-02_短链接测试.md");
  assert.deepStrictEqual(htmlFiles(site), [`${first.id}.html`]);

  const renamed = path.join(path.dirname(archived), "2026-01-03_改名后的记录.md");
  fs.renameSync(archived, renamed);
  runSync(site, kbase);
  const renamedArticle = readIndex(site).articles[0];
  assert.notStrictEqual(renamedArticle.href, first.href, "改文件名应生成新地址");
  assert(!fs.existsSync(path.join(postsDir, `${first.id}.html`)), "改名后的旧 HTML 应被删除");
  assert(fs.existsSync(path.join(postsDir, `${renamedArticle.id}.html`)), "改名后的新 HTML 未生成");

  const duplicate = path.join(kbase, "public", "my_server", "d-测试", path.basename(renamed));
  write(duplicate, "# 同名文章\n\n另一篇同名文章。\n");
  const indexBeforeConflict = fs.readFileSync(indexFile, "utf8");
  const conflict = runSync(site, kbase, 1);
  assert.match(conflict.stderr, /文章地址冲突/, "同名冲突应给出明确错误");
  assert.match(conflict.stderr, /显式设置不同的 slug/, "同名冲突应提示处理方式");
  assert.strictEqual(fs.readFileSync(indexFile, "utf8"), indexBeforeConflict, "同名冲突不应替换现有索引");
  assert.deepStrictEqual(htmlFiles(site), [`${renamedArticle.id}.html`], "同名冲突不应改动现有文章");
  fs.rmSync(duplicate);

  const privateFile = path.join(kbase, "private", path.basename(renamed));
  fs.mkdirSync(path.dirname(privateFile), { recursive: true });
  fs.renameSync(renamed, privateFile);
  runSync(site, kbase);
  assert.strictEqual(readIndex(site).articles.length, 0, "移到 private 的文章应下线");
  assert.deepStrictEqual(htmlFiles(site), [], "移到 private 后旧 HTML 应被删除");

  const explicit = path.join(kbase, "public", "my_local", "a-测试", "2026-02-03_显式地址.md");
  write(explicit, "---\nslug: custom-note\n---\n# 显式地址\n\n正文内容。\n");
  runSync(site, kbase);
  const explicitArticle = readIndex(site).articles[0];
  assert.strictEqual(explicitArticle.href, "/posts/kbase/custom-note.html");
  const renamedExplicit = path.join(path.dirname(explicit), "2026-02-04_显式地址改名.md");
  fs.renameSync(explicit, renamedExplicit);
  runSync(site, kbase);
  assert.strictEqual(readIndex(site).articles[0].href, explicitArticle.href, "显式 slug 应在改名后保持固定地址");

  const undated = path.join(kbase, "public", "my_local", "a-测试", "长期规范.md");
  write(undated, "# 长期规范\n\n正文内容。\n");
  const dotted = path.join(kbase, "public", "my_server", "f-NetCup", "2026-09-11_NetCup Komari 1.5.1 升级、主题检查与冗余清理记录.md");
  write(dotted, "# 2026-09-11 NetCup Komari 1.5.1 升级、主题检查与冗余清理记录\n\n正文内容。\n");
  runSync(site, kbase);
  const undatedArticle = readIndex(site).articles.find((article) => article.title === "长期规范");
  assert.match(undatedArticle.id, /^note-[0-9a-f]{12}$/, "无日期文件应使用 note 前缀");
  const dottedArticle = readIndex(site).articles.find((article) => article.sourcePath === "my_server/f-NetCup/2026-09-11_NetCup Komari 1.5.1 升级、主题检查与冗余清理记录.md");
  assert(dottedArticle, "应同步文件名包含版本号点号的文章");
  assert.strictEqual(dottedArticle.title, "NetCup Komari 1.5.1 升级、主题检查与冗余清理记录", "含点号的文件名不应被二次截断标题");

  const taxonomySite = path.join(scratch, "taxonomy-site");
  const taxonomyKbase = path.join(scratch, "taxonomy-kbase");
  write(path.join(taxonomySite, "scripts", "sync-kbase.js"), fs.readFileSync(path.join(root, "scripts", "sync-kbase.js"), "utf8"));
  write(path.join(taxonomyKbase, "public", "my_station", "a-worker", "archived", "2026-03-01_工作站旧记录.md"), "# 工作站旧记录\n\n正文内容。\n");
  write(path.join(taxonomyKbase, "public", "my_server", "z-newhost", "2026-03-02_新主机.md"), "# 新主机\n\n正文内容。\n");
  write(path.join(taxonomyKbase, "public", "my_local", "a-config", "2026-03-03_本机配置.md"), "# 本机配置\n\n正文内容。\n");
  runSync(taxonomySite, taxonomyKbase);
  const taxonomy = readIndex(taxonomySite);
  const byTitle = (title) => taxonomy.articles.find((article) => article.title === title);
  assert.deepStrictEqual(taxonomy.categories, ["本机", "服务器", "工作站"], "索引应按固定顺序列出分类");
  assert.deepStrictEqual(taxonomy.groups, { local: 1, server: 1, station: 1 });
  const station = byTitle("工作站旧记录");
  assert.strictEqual(station.category, "工作站", "my_station 应独立归为工作站分类");
  assert.deepStrictEqual(station.tags, ["Windows", "归档"], "目录标签应显示中文名而不是英文目录名");
  assert.deepStrictEqual(byTitle("本机配置").tags, ["本机配置"]);
  assert.deepStrictEqual(byTitle("新主机").tags, ["newhost"], "未登记的目录应去掉字母前缀后显示");

  console.log("文章短链接、目录移动、归档、改名、冲突、下线与分类目录测试通过。");
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
