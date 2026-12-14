// 首页是公共导航、页脚的唯一来源。同步后的页面仍是可直接托管的静态 HTML。
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const check = process.argv.includes("--check");
const read = file => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const home = read("index.html");

function block(source, tag, name) {
  const start = source.indexOf('<' + tag + ' class="' + name + '">');
  const close = '</' + tag + '>';
  const end = source.indexOf(close, start);
  if (start < 0 || end < 0) throw new Error('缺少公共区块 ' + name);
  return source.slice(start, end + close.length);
}

const header = block(home, "header", "site-nav");
const footer = block(home, "footer", "site-footer");
const meta = /<span class="site-nav__meta"[^>]*>([^<]+)<\/span>/;

for (const file of ["blog/index.html", "projects/index.html", "about/index.html", "404.html", "scripts/sync-kbase.js"]) {
  const source = read(file);
  const current = block(source, "header", "site-nav");
  const label = current.match(meta)?.[1];
  if (!label) throw new Error(file + " 缺少栏目副标题");
  let nav = header.replace(meta, () => '<span class="site-nav__meta">' + label + '</span>');
  if (file.endsWith("/index.html")) {
    const href = 'href="/' + path.dirname(file) + '/"';
    if (!nav.includes(href)) throw new Error("首页导航缺少 " + href);
    nav = nav.replace(href, href + ' aria-current="page"');
  }

  // 关于页、项目页和详情页不播放页脚入场动画。详情页保留文章日期变量。
  let bottom = footer;
  if (file !== "blog/index.html" && file !== "404.html") {
    bottom = bottom.replace(/ reveal reveal--(?:rule|fade)" style="--reveal-delay: var\(--t-status\)"/g, '"');
  }
  if (file === "scripts/sync-kbase.js") {
    bottom = bottom.replace(/id="footDate">[^<]*/, 'id="footDate">${date}');
  }
  const next = source.replace(current, () => nav)
    .replace(block(source, "footer", "site-footer"), () => bottom);
  if (next === source) continue;
  if (check) {
    console.error(file + " 公共区块未同步，请运行 npm run sync:shell");
    process.exitCode = 1;
  } else {
    fs.writeFileSync(path.join(root, file), next);
    console.log("已同步 " + file);
  }
}
