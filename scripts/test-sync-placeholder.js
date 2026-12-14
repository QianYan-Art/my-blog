// 回归测试：
// 1. 文章同步整体替换 posts/kbase 时保留受 Git 跟踪的占位说明 README.md。
// 2. 文章目录与索引文件成对替换途中发生文件系统故障时，保持旧站文章、索引与占位说明完整可用。
// 全部在临时目录中运行同步脚本副本，读取临时知识库，不触碰仓库内的真实文章与索引。
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { ROOT, createSyncFixture, withTempDir } = require("./sync-test-helpers");

const placeholder = fs.readFileSync(path.join(ROOT, "posts", "kbase", "README.md"));

function verifyPlaceholderPreserved(scratch) {
  const fixture = createSyncFixture(scratch, "placeholder");
  fixture.writeSite(path.join("posts", "kbase", "README.md"), placeholder);
  fixture.writeSite(path.join("posts", "kbase", "stale.html"), "<p>旧文章</p>");
  fixture.writeKbase(
    path.join("public", "my_local", "a-测试", "2026-01-02_占位测试记录.md"),
    "# 占位测试记录\n\n## 0. 第一节\n\n正文内容，用于验证同步。\n\n## 1. 第二节\n\n```bash\necho ok\n```\n"
  );

  fixture.runSync();
  const readmeFile = path.join(fixture.postsDir, "README.md");
  const files = fs.readdirSync(fixture.postsDir).sort();
  assert(files.includes("README.md"), "首次同步后占位说明被删除");
  assert(fs.readFileSync(readmeFile).equals(placeholder), "占位说明内容被改变");
  assert(!files.includes("stale.html"), "旧文章未被替换");
  assert.strictEqual(fixture.htmlFiles().length, 1, "生成文章数量不正确");

  const index = fixture.readIndex();
  assert.strictEqual(index.articles.length, 1, "索引文章数量不正确");
  assert(index.articles[0].wordCount > 0, "索引缺少字数");

  // 再次同步：占位说明仍保留且只有一份
  fixture.runSync();
  assert(fs.readFileSync(readmeFile).equals(placeholder), "再次同步后占位说明丢失或改变");

  // 目录中原本没有占位说明时，同步不应凭空创建
  fs.rmSync(readmeFile);
  fixture.runSync();
  assert(!fs.existsSync(readmeFile), "不应凭空生成占位说明");
}

function verifyPairwiseSwapFailure(scratch, name, pickFaultTarget) {
  const fixture = createSyncFixture(scratch, name);
  fixture.writeSite(path.join("posts", "kbase", "README.md"), placeholder);

  const oldAlpha = fixture.writeKbase(
    path.join("public", "my_local", "a-测试", "2026-01-01_旧文章甲.md"),
    "# 旧文章甲\n\n第一篇旧站正文内容。\n"
  );
  const oldBeta = fixture.writeKbase(
    path.join("public", "my_server", "b-测试", "2026-01-02_旧文章乙.md"),
    "# 旧文章乙\n\n第二篇旧站正文内容。\n"
  );

  fixture.runSync();

  const oldIndexRaw = fs.readFileSync(fixture.indexFile, "utf8");
  const oldIndex = JSON.parse(oldIndexRaw);
  assert.strictEqual(oldIndex.articles.length, 2, `${name}：初始化旧站文章数不正确`);
  const oldHtmlFiles = fixture.htmlFiles();
  const oldHtmlContents = new Map(
    oldIndex.articles.map((article) => {
      const file = path.join(fixture.site, article.href.replace(/^\//, ""));
      return [article.href, fs.readFileSync(file, "utf8")];
    })
  );

  // 更新知识库为全新文章，使新旧 slug 与内容完全不同。
  fs.rmSync(oldAlpha);
  fs.rmSync(oldBeta);
  fixture.writeKbase(
    path.join("public", "my_local", "a-测试", "2026-02-01_新文章丙.md"),
    "# 新文章丙\n\n新的正文内容，替换途中失败时不应暴露半残站点。\n"
  );

  const failed = fixture.runSync({ expectedStatus: null, faultTarget: pickFaultTarget(fixture) });
  assert.notStrictEqual(failed.status, 0, `${name}：外部文件系统故障时同步不应返回成功`);

  const readmeFile = path.join(fixture.postsDir, "README.md");
  assert(fs.existsSync(readmeFile), `${name}：替换失败后占位说明丢失`);
  assert(fs.readFileSync(readmeFile).equals(placeholder), `${name}：替换失败后占位说明内容受损`);
  assert(fs.existsSync(fixture.indexFile), `${name}：替换失败后旧索引丢失`);
  assert.strictEqual(fs.readFileSync(fixture.indexFile, "utf8"), oldIndexRaw, `${name}：替换失败后旧索引应保持完整未改`);
  assert.deepStrictEqual(fixture.htmlFiles(), oldHtmlFiles, `${name}：替换失败后文章目录应保持旧站文章集合`);

  for (const [href, content] of oldHtmlContents.entries()) {
    const file = path.join(fixture.site, href.replace(/^\//, ""));
    assert(fs.existsSync(file), `${name}：旧索引引用的文章丢失：${href}`);
    assert.strictEqual(fs.readFileSync(file, "utf8"), content, `${name}：旧文章内容被损坏：${href}`);
  }

  // 故障恢复后，再次同步应能正常完成新文章发布。
  fixture.runSync();
  const recovered = fixture.readIndex();
  assert.deepStrictEqual(recovered.articles.map((item) => item.title), ["新文章丙"], `${name}：故障恢复后应正常完成同步`);
  assert.strictEqual(fixture.htmlFiles().length, 1, `${name}：故障恢复后应仅保留新文章 HTML`);
  assert(fs.readFileSync(readmeFile).equals(placeholder), `${name}：故障恢复后占位说明应继续保留`);
}

withTempDir("blog-sync-placeholder-", (scratch) => {
  verifyPlaceholderPreserved(scratch);
  verifyPairwiseSwapFailure(scratch, "fault-posts-dir", (fixture) => fixture.postsDir);
  verifyPairwiseSwapFailure(scratch, "fault-index-file", (fixture) => fixture.indexFile);
  console.log("文章同步保留占位说明与成对替换失败保持旧站可用测试通过。");
});
