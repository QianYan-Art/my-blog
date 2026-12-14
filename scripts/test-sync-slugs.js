const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { createSyncFixture, withTempDir } = require("./sync-test-helpers");

withTempDir("blog-sync-slugs-", (scratch) => {
  const fixture = createSyncFixture(scratch);

  const original = fixture.writeKbase(
    path.join("public", "my_local", "a-测试", "2026-01-02_短链接测试.md"),
    "# 短链接测试\n\n记录日期：2026-01-02\n**最后更新**：2026-01-03\n范围：内部目录\n\n正文内容。\n"
  );
  fixture.runSync();

  const first = fixture.readIndex().articles[0];
  assert.strictEqual(first.summary, "正文内容。", "摘要应跳过记录日期、更新日期与范围");
  assert.match(first.id, /^2026-01-02-[0-9a-f]{12}$/, "默认地址应使用日期和短哈希");
  assert.strictEqual(first.href, `/posts/kbase/${first.id}.html`);
  assert(/^[\x00-\x7F]+$/.test(first.href), "默认文章地址不应包含中文或百分号编码");
  assert.strictEqual(first.title, "短链接测试", "短链接不应改变文章标题");
  assert(fs.existsSync(path.join(fixture.postsDir, `${first.id}.html`)), "短链接文章 HTML 未生成");

  const archived = path.join(fixture.kbase, "public", "my_local", "b-新目录", "archived", path.basename(original));
  fs.mkdirSync(path.dirname(archived), { recursive: true });
  fs.renameSync(original, archived);
  fixture.runSync();
  const moved = fixture.readIndex().articles[0];
  assert.strictEqual(moved.href, first.href, "移动目录或归档不应改变默认地址");
  assert.strictEqual(moved.sourcePath, "my_local/b-新目录/archived/2026-01-02_短链接测试.md");
  assert.deepStrictEqual(fixture.htmlFiles(), [`${first.id}.html`]);

  const renamed = path.join(path.dirname(archived), "2026-01-03_改名后的记录.md");
  fs.renameSync(archived, renamed);
  fixture.runSync();
  const renamedArticle = fixture.readIndex().articles[0];
  assert.notStrictEqual(renamedArticle.href, first.href, "改文件名应生成新地址");
  assert(!fs.existsSync(path.join(fixture.postsDir, `${first.id}.html`)), "改名后的旧 HTML 应被删除");
  assert(fs.existsSync(path.join(fixture.postsDir, `${renamedArticle.id}.html`)), "改名后的新 HTML 未生成");

  const duplicate = fixture.writeKbase(
    path.join("public", "my_server", "d-测试", path.basename(renamed)),
    "# 同名文章\n\n另一篇同名文章。\n"
  );
  const indexBeforeConflict = fs.readFileSync(fixture.indexFile, "utf8");
  const conflict = fixture.runSync({ expectedStatus: 1 });
  assert.match(conflict.stderr, /文章地址冲突/, "同名冲突应给出明确错误");
  assert.match(conflict.stderr, /显式设置不同的 slug/, "同名冲突应提示处理方式");
  assert.strictEqual(fs.readFileSync(fixture.indexFile, "utf8"), indexBeforeConflict, "同名冲突不应替换现有索引");
  assert.deepStrictEqual(fixture.htmlFiles(), [`${renamedArticle.id}.html`], "同名冲突不应改动现有文章");
  fs.rmSync(duplicate);

  const privateFile = path.join(fixture.kbase, "private", path.basename(renamed));
  fs.mkdirSync(path.dirname(privateFile), { recursive: true });
  fs.renameSync(renamed, privateFile);
  fixture.runSync();
  assert.strictEqual(fixture.readIndex().articles.length, 0, "移到 private 的文章应下线");
  assert.deepStrictEqual(fixture.htmlFiles(), [], "移到 private 后旧 HTML 应被删除");

  const explicit = fixture.writeKbase(
    path.join("public", "my_local", "a-测试", "2026-02-03_显式地址.md"),
    "---\nslug: custom-note\n---\n# 显式地址\n\n正文内容。\n"
  );
  fixture.runSync();
  const explicitArticle = fixture.readIndex().articles[0];
  assert.strictEqual(explicitArticle.href, "/posts/kbase/custom-note.html");
  const renamedExplicit = path.join(path.dirname(explicit), "2026-02-04_显式地址改名.md");
  fs.renameSync(explicit, renamedExplicit);
  fixture.runSync();
  assert.strictEqual(fixture.readIndex().articles[0].href, explicitArticle.href, "显式 slug 应在改名后保持固定地址");

  fixture.writeKbase(path.join("public", "my_local", "a-测试", "长期规范.md"), "# 长期规范\n\n正文内容。\n");
  fixture.writeKbase(
    path.join("public", "my_server", "f-NetCup", "2026-09-11_NetCup Komari 1.5.1 升级、主题检查与冗余清理记录.md"),
    "# 2026-09-11 NetCup Komari 1.5.1 升级、主题检查与冗余清理记录\n\n正文内容。\n"
  );
  fixture.runSync();
  const undatedArticle = fixture.readIndex().articles.find((article) => article.title === "长期规范");
  assert.match(undatedArticle.id, /^note-[0-9a-f]{12}$/, "无日期文件应使用 note 前缀");
  const dottedArticle = fixture.readIndex().articles.find((article) => article.sourcePath === "my_server/f-NetCup/2026-09-11_NetCup Komari 1.5.1 升级、主题检查与冗余清理记录.md");
  assert(dottedArticle, "应同步文件名包含版本号点号的文章");
  assert.strictEqual(dottedArticle.title, "NetCup Komari 1.5.1 升级、主题检查与冗余清理记录", "含点号的文件名不应被二次截断标题");

  const taxonomy = createSyncFixture(scratch, "taxonomy");
  taxonomy.writeKbase(path.join("public", "my_station", "a-worker", "archived", "2026-03-01_工作站旧记录.md"), "# 工作站旧记录\n\n正文内容。\n");
  taxonomy.writeKbase(path.join("public", "my_server", "z-new-host", "frp", "2026-03-02_新主机.md"), "# 新主机\n\n正文内容。\n");
  taxonomy.writeKbase(path.join("public", "my_local", "c-project", "opensource", "2026-03-03_本机配置.md"), "# 本机配置\n\n正文内容。\n");
  taxonomy.runSync();
  const taxonomyIndex = taxonomy.readIndex();
  const byTitle = (title) => taxonomyIndex.articles.find((article) => article.title === title);
  assert.deepStrictEqual(taxonomyIndex.categories, ["本地", "服务器", "工作站"], "索引应按固定顺序列出分类");
  assert.deepStrictEqual(taxonomyIndex.groups, { local: 1, server: 1, station: 1 });
  const station = byTitle("工作站旧记录");
  assert.strictEqual(station.category, "工作站", "my_station 应独立归为工作站分类");
  assert.deepStrictEqual(station.tags, ["Worker", "Archived"], "目录标签应去掉字母前缀并转为大驼峰原目录名");
  assert.deepStrictEqual(byTitle("本机配置").tags, ["Project", "OpenSource"], "复合目录名应按大驼峰或专有大小写显示");
  assert.deepStrictEqual(byTitle("新主机").tags, ["NewHost", "FRP"], "连字符目录名应转为大驼峰，缩写保留大写");

  // 摘要：优先取文档头的介绍段，统一长度，不在名字里的点上断句。
  const summaryFixture = createSyncFixture(scratch, "summary");
  // 包名落在第 80 到 110 字之间，句末判断若把名字里的点当句号，就会截成“com.example.”。
  const longIntro = "本文记录千颜在本机（时区 America/Los_Angeles，UTC-8）把桌面端复用能力扩展为独立安卓客户端的工程架构与配置管理过程，产物位于 C:\\tmp\\core-android（com.example.android、arm64-v8a）并已正式交付使用。";
  summaryFixture.writeKbase(
    path.join("public", "my_server", "a-x", "2026-04-01_引用块文档头.md"),
    "# 引用块文档头\n\n> 记录日期：2026-04-01\n> 已归档：本文为早期快照，现行记录见别处。\n> 适用服务器：示例主机\n> 文档定位：本文作为示例主机的运维基线。\n> 脱敏约定：不写凭据。\n\n## 0. 当前状态\n\n正文深处的一段话，不应成为摘要。\n"
  );
  summaryFixture.writeKbase(
    path.join("public", "my_local", "a-x", "2026-04-02_长介绍.md"),
    `# 长介绍\n\n记录日期：2026-04-02\n\n${longIntro}\n\n## 0. 结论\n\n正文。\n`
  );
  summaryFixture.writeKbase(
    path.join("public", "my_local", "a-x", "2026-04-03_列表文档头.md"),
    "# 列表文档头\n\n**适用场景**：\n\n- 普通用户权限\n- 容器环境\n\n## 0. 部署\n\n这是正文第一段说明。\n"
  );
  summaryFixture.runSync();
  const summaries = Object.fromEntries(summaryFixture.readIndex().articles.map((article) => [article.title, article.summary]));
  assert.strictEqual(summaries["引用块文档头"], "本文作为示例主机的运维基线。", "引用块文档头应取文档定位，跳过日期、归档提示和其他字段");
  const longSummary = summaries["长介绍"];
  assert(longSummary.startsWith("本文记录千颜在本机"), "摘要应取文档开头的介绍段");
  assert(longSummary.length >= 80 && longSummary.length <= 112, `摘要长度应在 80 到 110 字左右，实际 ${longSummary.length}：${longSummary}`);
  assert(!/com\.example\.?$/.test(longSummary) && !/com\.$/.test(longSummary), `不应在包名的点上断句：${longSummary}`);
  assert.strictEqual(summaries["列表文档头"], "这是正文第一段说明。", "文档头只有列表时应退回正文第一段");

  console.log("文章短链接、目录移动、归档、改名、冲突、下线、分类目录与摘要测试通过。");
});
