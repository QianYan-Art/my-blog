const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

// 让总数占三位、各分类占两位，覆盖窄屏下的实际排版。
const SAMPLE_ARTICLES = {
  updatedAt: "2026-12-14T00:00:00.000Z",
  categories: ["本地", "服务器", "工作站"],
  groups: { local: 40, server: 40, station: 40 },
  articles: [
    { id: "a1", title: "示例文章一", summary: "示例摘要。", category: "本地", tags: ["Config"], date: "2026-12-01", href: "/posts/kbase/a1.html", words: 800, readingTime: "2 min" },
    { id: "a2", title: "示例文章二", summary: "示例摘要。", category: "服务器", tags: ["Tencent", "Blog"], date: "2026-11-01", href: "/posts/kbase/a2.html", words: 900, readingTime: "3 min" },
    { id: "a3", title: "示例文章三", summary: "示例摘要。", category: "工作站", tags: ["Worker"], date: "2025-10-01", href: "/posts/kbase/a3.html", words: 700, readingTime: "2 min" },
  ].flatMap((article) => Array.from({ length: 40 }, (_, i) => ({ ...article, id: article.id + "-" + i }))),
};

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/assets/data/articles.json") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(SAMPLE_ARTICLES));
        return;
      }
      let filePath = path.join(ROOT, urlPath === "/" ? "index.html" : urlPath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, "index.html");
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function createCdp(browserPath) {
  const port = 19500 + Math.floor(Math.random() * 450);
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-align-test-"));
  const proc = spawn(
    browserPath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) break;
    } catch {}
    await sleep(150);
  }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("未能连接到无头浏览器页面调试目标");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message));
      else res(msg.result);
    }
  };

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });

  return {
    send,
    async eval(expression) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result.value;
    },
    async close() {
      try { ws.close(); } catch {}
      try { proc.kill(); } catch {}
      await sleep(250);
      fs.rmSync(userDir, { recursive: true, force: true });
    },
  };
}

function assertAligned(label, diff, maxPx, fixHint) {
  assert(
    typeof diff === "number" && Number.isFinite(diff) && Math.abs(diff) <= maxPx,
    `${label} 偏差 ${diff}px（允许 <= ${maxPx}px）。修复提示：${fixHint}`
  );
}

async function main() {
  const browser = findBrowser();
  if (!browser) {
    if (process.env.REQUIRE_UI_ALIGNMENT === "1") {
      throw new Error("未找到可用的 Chromium/Chrome 浏览器，无法执行对齐检查");
    }
    console.log("跳过浏览器对齐检查：当前环境未安装 Chrome/Edge。");
    return;
  }

  const { server, base } = await startStaticServer();
  const cdp = await createCdp(browser);
  try {
    // 1. 首页桌面端：顶栏和主按钮图标文字对齐
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: `${base}/` });
    await sleep(600);
    await cdp.eval("document.fonts.ready");
    const home = await cdp.eval(`(() => {
      const cy = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
      const pair = (a, b) => Math.round((cy(a) - cy(b)) * 10) / 10;
      const ctaText = document.querySelector(".cta > span:not(.cta-ornament):not(.cta-corner)");
      return {
        brandMark: pair(document.querySelector(".site-nav__mark"), document.querySelector(".site-nav__title")),
        ghArrow: pair(document.querySelector(".site-nav__github-arrow"), document.querySelector(".site-nav__github-label")),
        ctaMark: pair(document.querySelector(".cta-ornament"), ctaText),
        ctaArrow: pair(document.querySelector(".cta > svg"), ctaText),
      };
    })()`);
    assertAligned("桌面顶栏品牌菱形与文字", home.brandMark, 1, "检查 components.css 中 .site-nav__brand 与 .site-nav__mark 垂直居中");
    assertAligned("桌面顶栏 GitHub 箭头与文字", home.ghArrow, 1, "检查 components.css 中 .site-nav__github 对齐");
    assertAligned("首页 CTA 菱形与文字", home.ctaMark, 1, "检查 components.css 中 .cta 垂直居中");
    assertAligned("首页 CTA 箭头与文字", home.ctaArrow, 1, "检查 components.css 中 .cta > svg 垂直居中");

    // 2. 文章列表桌面与手机端：搜索放大镜与分类页签文字中心对齐（含展开态不跳动）+ 手机顶栏视觉居中
    for (const vp of [
      { name: "桌面 1440", width: 1440, height: 900, mobile: false },
      { name: "手机 390", width: 390, height: 844, mobile: true },
      { name: "手机 360", width: 360, height: 800, mobile: true },
      { name: "手机 320", width: 320, height: 640, mobile: true },
    ]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.mobile ? 2 : 1,
        mobile: vp.mobile,
      });
      await cdp.send("Page.navigate", { url: `${base}/blog/` });
      for (let i = 0; i < 20; i++) {
        await sleep(150);
        if (await cdp.eval(`document.querySelectorAll(".article-filter").length >= 4`)) break;
      }
      await cdp.eval("document.fonts.ready");

      const blog = await cdp.eval(`(() => {
        const cy = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; };
        const icon = document.querySelector(".article-search__icon");
        const lens = icon.querySelector("circle") || icon;
        const filterText = document.querySelector(".article-filter [data-ink]");
        const collapsedDiff = Math.round((cy(lens) - cy(filterText)) * 10) / 10;
        const collapsedIconY = cy(lens);

        const searchEl = document.querySelector(".article-search");
        const searchBox = searchEl.getBoundingClientRect();
        const counts = Array.from(document.querySelectorAll(".article-filter__count"), (el) => {
          const box = el.getBoundingClientRect();
          const visible = el.checkVisibility({ visibilityProperty: true }) && box.width > 0 && box.left >= 0 && box.right <= innerWidth;
          return visible && (box.right <= searchBox.left || box.left >= searchBox.right) ? el.innerText : "";
        });
        searchEl.classList.add("is-open");
        const input = document.querySelector("#articleSearch");
        const clearBtn = document.querySelector("#articleSearchClear");
        clearBtn.hidden = false;
        const openShift = Math.round((cy(lens) - collapsedIconY) * 10) / 10;
        const inputDiff = Math.round((cy(input) - cy(filterText)) * 10) / 10;
        const clearDiff = Math.round((cy(clearBtn) - cy(filterText)) * 10) / 10;
        searchEl.classList.remove("is-open");
        clearBtn.hidden = true;

        const brand = document.querySelector(".site-nav__brand").getBoundingClientRect();
        const firstLink = document.querySelector(".site-nav__links a:first-child").getBoundingClientRect();
        const lastLink = document.querySelector(".site-nav__links a:last-child").getBoundingClientRect();
        const ghSvg = document.querySelector(".site-nav__github-mobile svg").getBoundingClientRect();
        const mobileGapDiff = ghSvg.width
          ? Math.round(((firstLink.left - brand.right) - (ghSvg.left - lastLink.right)) * 10) / 10
          : 0;
        const mobileGhYDiff = ghSvg.width
          ? Math.round((((ghSvg.top + ghSvg.bottom) / 2) - ((firstLink.top + firstLink.bottom) / 2)) * 10) / 10
          : 0;

        return { counts, collapsedDiff, openShift, inputDiff, clearDiff, mobileGapDiff, mobileGhYDiff };
      })()`);

      assert.deepStrictEqual(blog.counts, ["120", "40", "40", "40"], `${vp.name} 应显示全部和各分类篇数，且不与搜索按钮重叠`);
      assertAligned(
        `${vp.name} 搜索放大镜镜圈与分类页签文字视觉中心`,
        blog.collapsedDiff,
        1.5,
        "让 .article-search__field 与 .article-filter 共用相同的上下 padding 与行高基准并保留图标光学补偿，见 assets/css/articles-pagination.css"
      );
      assertAligned(
        `${vp.name} 搜索框展开前后放大镜垂直位置`,
        blog.openShift,
        1,
        "保持搜索框展开前后 .article-search__field 内容区高度与上下留白不变"
      );
      assertAligned(
        `${vp.name} 搜索输入框与分类页签垂直中心`,
        blog.inputDiff,
        1,
        "检查 .article-search__field 内 input 行高与 flex 居中对齐"
      );
      assertAligned(
        `${vp.name} 搜索清空按钮与分类页签垂直中心`,
        blog.clearDiff,
        1,
        "检查 .article-search__clear 高度与垂直居中，避免撑偏内容区"
      );
      if (vp.mobile) {
        assertAligned("手机顶栏左右净空对称度", blog.mobileGapDiff, 1, "检查 components.css 中手机端 .site-nav 三列网格与右侧图标占位宽度");
        assertAligned("手机顶栏 GitHub 图标与导航垂直中心", blog.mobileGhYDiff, 1, "检查 components.css 中 .site-nav__github-mobile 垂直居中");
      }
    }

    console.log("页面图标与文字对齐回归测试通过。");
  } finally {
    await cdp.close();
    server.close();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
