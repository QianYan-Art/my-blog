const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const https = require("https");
const { execFileSync } = require("child_process");
const { SocksProxyAgent } = require("socks-proxy-agent");
const MarkdownIt = require("markdown-it");
const markdownItAbbr = require("markdown-it-abbr");
const markdownItDeflist = require("markdown-it-deflist");
const markdownItFootnote = require("markdown-it-footnote");
const markdownItMark = require("markdown-it-mark");
const markdownItSub = require("markdown-it-sub");
const markdownItSup = require("markdown-it-sup");
const markdownItTaskLists = require("markdown-it-task-lists");

const ROOT = path.resolve(__dirname, "..");
const OWNER = process.env.KBASE_OWNER || "QianYan-Art";
const REPO = process.env.KBASE_REPO || "QianYan-KBase";
const BRANCH = process.env.KBASE_BRANCH || "main";
const TOKEN = process.env.GITHUB_TOKEN || process.env.KBASE_TOKEN;
const LOCAL_PATH = process.env.KBASE_LOCAL_PATH || path.resolve(ROOT, "..", "QianYan-KBase");
const PUBLIC_DIR = process.env.KBASE_PUBLIC_DIR || "public";
const SOURCE_MODE = process.env.KBASE_SOURCE || (fs.existsSync(LOCAL_PATH) ? "local" : "github");
const OUTPUT = path.join(ROOT, "assets", "data", "articles.json");
const POSTS_DIR = path.join(ROOT, "posts", "kbase");
const TEMP_ROOT = path.join(ROOT, ".tmp", "kbase-sync");
const REQUEST_TIMEOUT_MS = Number(process.env.KBASE_REQUEST_TIMEOUT_MS || 45000);
const PROXY_URL = process.env.ALL_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "";
const GITHUB_AGENT = /^socks/i.test(PROXY_URL) ? new SocksProxyAgent(PROXY_URL) : undefined;

if (SOURCE_MODE === "github" && !TOKEN) {
  console.error("缺少 GITHUB_TOKEN 或 KBASE_TOKEN。不要把 token 写进前端代码，请在本地/CI 环境变量中提供。");
  process.exit(1);
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      agent: GITHUB_AGENT,
      headers: {
        "User-Agent": "qianyan-static-blog-sync",
        "Accept": "application/vnd.github+json",
        "Authorization": `Bearer ${TOKEN}`,
        "X-GitHub-Api-Version": "2022-11-28"
      }
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => body += chunk);
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`GitHub API ${res.statusCode}: ${body.slice(0, 300)}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error(`GitHub API timeout after ${REQUEST_TIMEOUT_MS}ms: ${url}`));
    });
    req.on("error", reject);
    req.end();
  });
}

async function getBlobText(sha) {
  const blob = await requestJson(`https://api.github.com/repos/${OWNER}/${REPO}/git/blobs/${sha}`);
  if (blob.encoding === "base64") {
    return Buffer.from(blob.content, "base64").toString("utf8");
  }
  return blob.content || "";
}

function slugify(value) {
  return String(value || "note")
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .pop()
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "note";
}

function automaticSlug(filePath) {
  const filename = titleFromPath(filePath).normalize("NFC");
  const date = dateHintFromPath(filename);
  const digest = crypto.createHash("sha256").update(filename, "utf8").digest("hex").slice(0, 12);
  return `${date || "note"}-${digest}`;
}

function uniqueSlug(base, used, sourcePath) {
  const slug = base || "note";
  if (used.has(slug)) {
    throw new Error(`文章地址冲突：${used.get(slug)} 与 ${sourcePath} 都会生成 ${slug}.html，请为其中一篇显式设置不同的 slug。`);
  }
  used.set(slug, sourcePath);
  return slug;
}

function parseFrontMatter(markdown) {
  const match = markdown.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (!match) return {};
  return match[1].split(/\r?\n/).reduce((data, line) => {
    const pair = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!pair) return data;
    const key = pair[1];
    let value = pair[2].trim();
    if ((value.startsWith("[") && value.endsWith("]"))) {
      value = value.slice(1, -1).split(",").map((item) => item.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
    } else {
      value = value.replace(/^['"]|['"]$/g, "");
    }
    data[key] = value;
    return data;
  }, {});
}

function stripFrontMatter(markdown) {
  return markdown.replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, "");
}

function titleFromMarkdown(markdown, fallback) {
  return stripFrontMatter(markdown).match(/^#\s+(.+)$/m)?.[1]?.trim() || fallback;
}

function basenameWithoutExt(filePath, pathImpl = path) {
  const value = String(filePath || "");
  return pathImpl.basename(value, pathImpl.extname(value));
}

function basenameTitleFromPath(filePath, pathImpl = path) {
  return cleanDisplayTitle(basenameWithoutExt(filePath, pathImpl));
}

function cleanDisplayTitle(value) {
  return String(value || "")
    .trim()
    .replace(/^(20\d{2})[._-](\d{1,2})[._-](\d{1,2})(?:\s*[_\- ]\s*|\s+)/, "")
    .replace(/^[_\-\s]+/, "")
    .trim();
}

function titleFromPath(relativePath) {
  const filename = String(relativePath || "").split(/[\\/]+/).filter(Boolean).pop() || "";
  return filename.replace(/\.[^.]+$/, "");
}

function dateFromPath(filePath, stats) {
  const matched = filePath.match(/(20\d{2})[.-](\d{1,2})[.-](\d{1,2})/);
  if (matched) {
    return `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}`;
  }
  return stats.mtime.toISOString().slice(0, 10);
}

function dateHintFromPath(filePath) {
  const matched = String(filePath).match(/(20\d{2})[.-](\d{1,2})[.-](\d{1,2})/);
  if (!matched) return "";
  return `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}`;
}

function readLocalGitDate(filePath) {
  try {
    const relative = path.relative(LOCAL_PATH, filePath).replace(/\\/g, "/");
    const value = execFileSync("git", ["-C", LOCAL_PATH, "log", "-1", "--format=%cs", "--", relative], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return value;
    }
  } catch {
    // ignore and fall back to filename / mtime date
  }
  return "";
}

async function readGithubCommitDate(repoPath) {
  try {
    const commits = await requestJson(`https://api.github.com/repos/${OWNER}/${REPO}/commits?sha=${encodeURIComponent(BRANCH)}&path=${encodeURIComponent(repoPath)}&per_page=1`);
    const value = commits?.[0]?.commit?.committer?.date || commits?.[0]?.commit?.author?.date || "";
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      return value.slice(0, 10);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return value;
    }
  } catch {
    // ignore and fall back to filename date
  }
  return "";
}

// KBase 顶层目录与博客分类的唯一对照表，数组顺序即前端筛选按钮顺序。
const KBASE_ROOTS = [
  { pattern: /^(my[-_]local|local)$/i, category: "本机", sourceType: "local", fallbackSection: "Local Notes" },
  { pattern: /^(my[-_]server|server)$/i, category: "服务器", sourceType: "server", fallbackSection: "Server Notes" },
  { pattern: /^(my[-_]station|station)$/i, category: "工作站", sourceType: "station", fallbackSection: "Station Notes" }
];
const KBASE_FALLBACK_ROOT = { category: "知识库", sourceType: "public", fallbackSection: "Public Notes" };

// KBase 目录统一为“字母前缀-英文短名”，这里给出博客上显示的名称；
// 未登记的目录去掉字母前缀后原样显示，新建目录不会因此同步失败。
const DIRECTORY_LABELS = {
  "config": "本机配置",
  "journal": "学习记录",
  "project": "项目创建",
  "software": "软件",
  "opensource": "开源",
  "initial": "初始化",
  "node": "节点",
  "record": "仅记录",
  "geelinx": "GeeLinx",
  "tencent": "腾讯云",
  "blog": "博客",
  "frp": "FRP",
  "tangyuge": "Tangyuge",
  "web2api": "Web2API",
  "racknerd": "RackNerd",
  "netcup": "NetCup",
  "oracle": "Oracle",
  "worker": "Windows",
  "kit": "边缘设备",
  "archived": "归档"
};

function directoryLabel(name) {
  const cleaned = cleanDisplayTitle(name);
  const key = cleaned.replace(/^[a-z]-(?=[^-])/i, "");
  return DIRECTORY_LABELS[key.toLowerCase()] || key;
}

function kbaseSection(relativePath) {
  const parts = String(relativePath).split(/[\\/]+/).filter(Boolean);
  const root = KBASE_ROOTS.find((item) => item.pattern.test(parts[0] || ""));
  if (!root) {
    return { category: KBASE_FALLBACK_ROOT.category, sourceType: KBASE_FALLBACK_ROOT.sourceType, section: KBASE_FALLBACK_ROOT.fallbackSection, tags: [] };
  }
  const trail = parts.slice(1, -1).map(directoryLabel).filter(Boolean);
  return {
    category: root.category,
    sourceType: root.sourceType,
    section: trail.length ? trail.join(" · ") : root.fallbackSection,
    tags: trail.slice(0, 3)
  };
}

// 写入索引的分类顺序：先按对照表，再追加 front matter 自定义的分类。
function categoryOrder(articles) {
  const known = [...KBASE_ROOTS, KBASE_FALLBACK_ROOT].map((root) => root.category);
  const used = new Set(articles.map((article) => article.category));
  return [...known.filter((category) => used.has(category)), ...[...used].filter((category) => !known.includes(category))];
}

function htmlEscape(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

// 文章字数：中文（含日文假名）按字计，英文单词与数字按词计；代码块、链接地址与 Markdown 标记不计入
function countWords(markdown) {
  const text = stripFrontMatter(markdown)
    .replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff]/g) || []).length;
  const words = (text.match(/[A-Za-z0-9]+(?:['._-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + words;
}

// 阅读时长按正文字数估算（约 400 字/分钟），与卡片、详情页显示的字数一致
function readingTimeFor(words) {
  return `${Math.max(1, Math.ceil(words / 400))} min`;
}

function formatWordCount(count) {
  return `${Number(count || 0).toLocaleString("en-US")} 字`;
}

function plainSummary(markdown) {
  // 先整体剥掉跨行的噪音块：代码围栏、块级公式、HTML 注释
  const body = stripFrontMatter(markdown)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  // 文档头字段：前者是元数据，后者是对全文的介绍。
  const META_FIELD = /^(?:\*{2})?(?:记录日期|最后更新(?:日期)?|更新日期|已归档|现行指引|现网指引|性质|注|适用(?:服务器|主机|对象)|关联[^：:*]{0,8}|脱敏约定|记录对象|记录性质|占位符|来源|作者|状态)(?:\*{2})?\s*[:：]/;
  const INTRO_FIELD = /^(?:\*{2})?(?:文档定位|适用范围|范围|简介|说明|概述|摘要|目的|目标|核心目标)(?:\*{2})?\s*[:：]\s*/;
  // 文档头里的“短标签：值”行；标签不含空格和英文冒号前的网址。
  const LABELED_LINE = /^(?:\*{2})?(?!https?\b)([^\s:：*]{1,8})(?:\*{2})?\s*[:：]\s*(.*)$/;

  // 判断文档头里的一行：返回 null 表示元数据（跳过），否则返回去掉标签后的正文与是否为明确的介绍字段。
  function readHeaderLine(line) {
    if (META_FIELD.test(line) || /^<?https?:\/\/\S+$/.test(line)) return null;
    if (INTRO_FIELD.test(line)) {
      const value = line.replace(INTRO_FIELD, "");
      // “范围：内部目录”这类短标签不是介绍。
      return value.replace(/\*/g, "").length < 8 ? null : { text: value, explicit: true };
    }
    const labeled = line.match(LABELED_LINE);
    if (!labeled) return { text: line, explicit: false };
    // 其他字段：值较短或以日期、数字开头的是元数据（日期、操作者、机器配置等）；值是一段完整说明的，去掉标签后保留。
    const value = labeled[2].replace(/[*`]/g, "").trim();
    return value.length < 40 || /^\d/.test(value) ? null : { text: value, explicit: false };
  }

  // 逐行筛掉结构性语法（标题/表格/分隔线）。
  // 第一遍只取正文段落行（列表/引用行常是目录式碎片，拼进摘要很乱）；
  // 找不到正文段落时再第二遍补列表/引用行兜底。
  function collectLines(includeListLines) {
    const collected = [];
    for (const rawLine of body.split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line) continue;
      if (/^#{1,6}\s/.test(line)) continue;        // 标题行
      if (/^\|.*\|/.test(line)) continue;          // 表格行
      if (/^[-=*_]{3,}$/.test(line)) continue;     // 分隔线
      if (/^[^\s:：]{1,12}[:：]$/.test(line.replace(/\*/g, ""))) continue; // 只有标签的行
      const isListOrQuote = /^(>\s?|[-*+]\s+|\d+[.)]\s+)/.test(line);
      if (isListOrQuote && !includeListLines) continue;
      line = line
        .replace(/^>\s?/, "")                       // 引用
        .replace(/^[-*+]\s+/, "")                   // 无序列表
        .replace(/^\d+[.)]\s+/, "");               // 有序列表
      // 正文开始前的字段行按文档头规则处理，正文中的同名字段保留。
      if (!collected.length) {
        const header = readHeaderLine(line);
        if (!header || header.explicit) continue;
        line = header.text;
      }
      collected.push(line);
      if (collected.join(" ").length >= 140) break;
    }
    return collected;
  }

  // 文档头：总标题之后、第一个二级标题或分隔线之前的部分。
  let explicitIntro = false;
  function collectIntro() {
    const collected = [];
    for (const rawLine of body.split(/\r?\n/)) {
      let line = rawLine.trim();
      if (/^#{2,6}\s/.test(line) || /^[-=*_]{3,}$/.test(line)) break;
      if (!line || /^#\s/.test(line) || /^\|.*\|/.test(line)) continue;
      line = line.replace(/^>\s?/, "").trim();
      // 列表项与只有标签的行（如“**适用场景**：”）不是介绍段。
      if (!line || /^([-*+]|\d+[.)])\s+/.test(line) || /^[^\s:：]{1,12}[:：]$/.test(line.replace(/\*/g, ""))) continue;
      const header = readHeaderLine(line);
      if (!header) continue;
      if (header.explicit) explicitIntro = true;
      collected.push(header.text);
      if (collected.join(" ").length >= 140) break;
    }
    return collected;
  }

  let parts = collectIntro();
  if (!explicitIntro && parts.join(" ").length < 30) parts = collectLines(false);
  // 正文一段都没有时，才退而用列表与引用行。
  if (!parts.length) parts = collectLines(true);

  // 行内语法清洗：图片/链接/行内代码/行内公式/强调符
  const text = parts.join(" ")
    .replace(/!\[[^\]]*]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)]\([^)]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\$([^$\n]+)\$/g, "$1")
    .replace(/[*~]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) return "这篇文章来自千颜的私有知识库，已在同步阶段生成静态索引。";
  return truncateSummary(text);
}

// 摘要统一控制在约 80 到 110 字，卡片上的行数因此大致一致。
// 只在中文句末标点、或后面跟空格的英文句末标点处断句，避免把 com.example 这类名字里的点当成句号。
const SUMMARY_MAX = 110;
const SUMMARY_MIN = 80;

function truncateSummary(text) {
  if (text.length <= SUMMARY_MAX) return text;
  const window = text.slice(0, SUMMARY_MAX);
  let sentenceEnd = -1;
  for (let i = 0; i < window.length; i += 1) {
    const char = window[i];
    if ("。！？".includes(char) || (".!?".includes(char) && /\s/.test(text[i + 1] || ""))) sentenceEnd = i;
  }
  if (sentenceEnd + 1 >= SUMMARY_MIN) return window.slice(0, sentenceEnd + 1);
  const clauseEnd = Math.max(window.lastIndexOf("，"), window.lastIndexOf("、"), window.lastIndexOf("；"), window.lastIndexOf(", "), window.lastIndexOf("; "));
  if (clauseEnd >= SUMMARY_MIN) return window.slice(0, clauseEnd) + "……";
  return text.slice(0, SUMMARY_MAX - 10).trimEnd() + "……";
}

function parseDateValue(value) {
  if (!value) return NaN;
  const normalized = String(value).trim().replace(/\./g, "-").replace(/\//g, "-");
  const matched = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (matched) {
    return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3])).getTime();
  }
  const timestamp = new Date(normalized).getTime();
  return Number.isNaN(timestamp) ? NaN : timestamp;
}

function compareByDateDesc(a, b) {
  const left = parseDateValue(a.date);
  const right = parseDateValue(b.date);
  if (!Number.isNaN(left) && !Number.isNaN(right) && left !== right) {
    return right - left;
  }
  if (Number.isNaN(left) && !Number.isNaN(right)) return 1;
  if (!Number.isNaN(left) && Number.isNaN(right)) return -1;
  return String(b.date || "").localeCompare(String(a.date || ""));
}

function markdownToHtml(markdown) {
  const body = stripFrontMatter(markdown).replace(/^\s*#\s+.+(?:\r?\n)+/, "");
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: false,
    typographer: false
  })
    .use(markdownItFootnote)
    .use(markdownItDeflist)
    .use(markdownItAbbr)
    .use(markdownItMark)
    .use(markdownItSub)
    .use(markdownItSup)
    .use(markdownItTaskLists, {
      enabled: true,
      label: true,
      labelAfter: true
    });

  function sanitizeHref(rawHref) {
    const value = String(rawHref || "").trim();
    if (!value) return "";
    if (value.startsWith("#") || value.startsWith("/") || value.startsWith("./") || value.startsWith("../")) {
      return value;
    }
    if (/^https?:/i.test(value) || /^mailto:/i.test(value)) {
      return value;
    }
    return "";
  }

  const renderToken = md.renderer.renderToken.bind(md.renderer);
  const defaultLinkOpen = md.renderer.rules.link_open || renderToken;
  const defaultImage = md.renderer.rules.image;
  const defaultHeadingOpen = md.renderer.rules.heading_open || renderToken;
  const defaultHeadingClose = md.renderer.rules.heading_close || renderToken;

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const hrefIndex = tokens[idx].attrIndex("href");
    const href = hrefIndex >= 0 ? tokens[idx].attrs[hrefIndex][1] : "";
    const safeHref = sanitizeHref(href);
    if (!safeHref) {
      tokens[idx].attrSet("href", "#");
    } else {
      tokens[idx].attrSet("href", safeHref);
    }
    tokens[idx].attrSet("target", "_blank");
    tokens[idx].attrSet("rel", "noopener noreferrer");
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const srcIndex = tokens[idx].attrIndex("src");
    const src = srcIndex >= 0 ? tokens[idx].attrs[srcIndex][1] : "";
    const safeSrc = sanitizeHref(src);
    if (!safeSrc) {
      return md.utils.escapeHtml(tokens[idx].content || "");
    }
    tokens[idx].attrSet("src", safeSrc);
    tokens[idx].attrSet("loading", "lazy");
    return defaultImage ? defaultImage(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.table_open = () => "<div class=\"post-table-wrap\"><table>";
  md.renderer.rules.table_close = () => "</table></div>";

  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const originalLevel = Number(tokens[idx].tag.replace(/^h/, "")) || 1;
    tokens[idx].tag = `h${Math.min(6, originalLevel + 1)}`;
    return defaultHeadingOpen(tokens, idx, options, env, self);
  };

  md.renderer.rules.heading_close = (tokens, idx, options, env, self) => {
    const originalLevel = Number(tokens[idx].tag.replace(/^h/, "")) || 1;
    tokens[idx].tag = `h${Math.min(6, originalLevel + 1)}`;
    return defaultHeadingClose(tokens, idx, options, env, self);
  };

  return md.render(body);
}

function renderPost(article, markdown) {
  const tags = (article.tags || []).map((tag) => `<span>${htmlEscape(tag)}</span>`).join("");
  const title = htmlEscape(article.title);
  const summary = htmlEscape(article.summary);
  const category = htmlEscape(article.category);
  const date = htmlEscape(article.date);
  const readingTime = htmlEscape(article.readingTime);
  const wordCount = article.wordCount ? `<span>${htmlEscape(formatWordCount(article.wordCount))}</span>` : "";
  const content = markdownToHtml(markdown);
  const mathSource = stripFrontMatter(markdown)
    .replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, " ")
    .replace(/`[^`\n]*`/g, "");
  const hasMath = ["$", "\\(", "\\["].some((marker) => mathSource.includes(marker));
  const mathAssets = hasMath ? `<script>
    window.MathJax = {
      tex: { inlineMath: [["$", "$"], ["\\\\(", "\\\\)"]], displayMath: [["$$", "$$"], ["\\\\[", "\\\\]"]] },
      svg: { fontCache: "global" }
    };
  </script>
  <script defer src="/assets/vendor/mathjax/tex-svg.js?v=20261214k"></script>` : "";
  const highlightAsset = content.includes("<pre><code")
    ? `<script src="/assets/vendor/highlight/highlight.min.js?v=20261214k"></script>`
    : "";
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} · 千颜</title>
  <meta name="description" content="${summary}">
  <link rel="icon" type="image/svg+xml" href="/assets/img/favicon.svg?v=20260526a">
  <link rel="icon" type="image/png" sizes="32x32" href="/assets/img/favicon-32.png?v=20260526a">
  <link rel="shortcut icon" href="/assets/img/favicon-32.png?v=20260526a">
  <link rel="stylesheet" href="/assets/css/fonts.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/tokens.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/base.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/layout.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/components.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/articles.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/post.css?v=20261214k">
  <link rel="stylesheet" href="/assets/css/motion.css?v=20261214k">
  ${mathAssets}
</head>
<body class="page page--articles">
  <div class="binding"></div>
  <header class="site-nav">
    <a class="site-nav__brand" href="/">
      <span class="site-nav__mark" aria-hidden="true"></span>
      <span class="site-nav__title">千颜</span>
    </a>
    <span class="site-nav__meta">QianYan · KBase · Note</span>
    <nav class="site-nav__links">
      <a href="/blog/">文章</a>
      <a href="/projects/">项目</a>
      <a href="/about/">关于</a>
    </nav>
    <a class="site-nav__github" href="https://github.com/QianYan-Art" target="_blank" rel="noopener" aria-label="GitHub">
      <span class="site-nav__github-label">GitHub</span>
      <svg class="site-nav__github-arrow" width="10" height="9" viewBox="0 0 10 9" fill="none" aria-hidden="true"><path d="M0.5 4.5H8M5 1.5L8 4.5L5 7.5" stroke="currentColor" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </a>
    <a class="site-nav__github-mobile" href="https://github.com/QianYan-Art" target="_blank" rel="noopener" aria-label="GitHub">
      <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
    </a>
  </header>
  <div class="site-nav__rule"></div>
  <main class="page-main post-shell">
    <a class="post-back" href="/blog/">← 返回文章</a>
    <article class="post-body">
      <p class="post-kicker">${category}</p>
      <h1>${title}</h1>
      <div class="post-meta"><span>${date}</span>${wordCount}<span>${readingTime}</span></div>
      <div class="article-card__tags">${tags}</div>
      <div class="post-content">${content}</div>
    </article>
  </main>
  <footer class="site-footer">
    <div class="site-footer__rule"></div>
    <div class="status-bar">
      <div class="status-legal">
        <a class="status-filing" href="https://beian.miit.gov.cn/#/Integrated/recordQuery" target="_blank" rel="noopener noreferrer">黑ICP备2025044264号-1</a>
        <a class="status-filing status-filing--police" href="https://beian.mps.gov.cn/#/query/webSearch?code=23010802000130" target="_blank" rel="noopener noreferrer"><img src="/assets/img/police-filing.png" width="16" height="16" alt="">黑公网安备23010802000130号</a>
      </div>
      <div class="status-meta">
        <div class="status-item"><span class="status-key">Email</span><a class="status-email" href="mailto:shi@qianyan.me">shi@qianyan.me</a></div>
        <div class="status-item"><span class="status-key">Updated</span><span class="status-val" id="footDate">${date}</span></div>
      </div>
    </div>
  </footer>
  <script src="/assets/js/home.js?v=20261214k"></script>
  ${highlightAsset}
  <script src="/assets/js/post.js?v=20261214k"></script>
</body>
</html>`;
}

function walkMarkdownFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === ".obsidian" || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkMarkdownFiles(fullPath));
    } else if (/\.mdx?$/i.test(entry.name)) {
      result.push(fullPath);
    }
  }
  return result;
}

function readLocalConfig(filePath) {
  const configPath = path.join(path.dirname(filePath), "config.json");
  if (!fs.existsSync(configPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    return {};
  }
}

/**
 * 统一构建单篇文章元数据并生成静态 HTML 页面，保留来源各自的读取、路径分隔符与日期回退策略。
 */
async function buildAndWriteArticle({
  relativePath,
  sourcePath,
  markdown,
  config,
  used,
  outputDir,
  pathImpl = path,
  titleFallback,
  resolveFallbackDate
}) {
  const section = kbaseSection(relativePath);
  const frontMatter = parseFrontMatter(markdown);
  const meta = { ...frontMatter, ...config };
  const baseSlug = meta.slug ? slugify(meta.slug) : automaticSlug(relativePath);
  const slug = uniqueSlug(baseSlug, used, relativePath);
  const preferredDate = dateHintFromPath(relativePath) || meta.date || meta.created || "";
  const date = preferredDate || (resolveFallbackDate ? await resolveFallbackDate() : "") || "";
  const wordCount = countWords(markdown);
  const sectionTags = section.tags || [];
  const metaTags = Array.isArray(meta.tags) ? meta.tags : [];
  const fallbackTitle = typeof titleFallback === "function" ? titleFallback(slug) : (titleFallback || slug);
  const article = {
    id: slug,
    title: basenameTitleFromPath(relativePath, pathImpl) || cleanDisplayTitle(meta.title || titleFromMarkdown(markdown, fallbackTitle)),
    summary: meta.summary || meta.description || plainSummary(markdown),
    date,
    category: meta.category || section.category,
    tags: Array.from(new Set([...sectionTags, ...metaTags])),
    href: `/posts/kbase/${slug}.html`,
    readingTime: meta.readingTime || readingTimeFor(wordCount),
    wordCount,
    featured: Boolean(meta.featured),
    sourceType: section.sourceType,
    section: section.section,
    sourcePath
  };
  fs.writeFileSync(path.join(outputDir, `${slug}.html`), renderPost(article, markdown), "utf8");
  return article;
}

async function syncLocal(outputDir) {
  if (!fs.existsSync(LOCAL_PATH)) {
    throw new Error(`本地知识库不存在：${LOCAL_PATH}`);
  }
  const publicPath = path.join(LOCAL_PATH, PUBLIC_DIR);
  if (!fs.existsSync(publicPath)) {
    throw new Error(`公开文章目录不存在：${publicPath}`);
  }

  const used = new Map();
  const files = walkMarkdownFiles(publicPath);
  const articles = [];
  for (const filePath of files) {
    const markdown = fs.readFileSync(filePath, "utf8");
    const stats = fs.statSync(filePath);
    const relativePath = path.relative(publicPath, filePath);
    const config = readLocalConfig(filePath);
    articles.push(await buildAndWriteArticle({
      relativePath,
      sourcePath: relativePath.replace(/\\/g, "/"),
      markdown,
      config,
      used,
      outputDir,
      pathImpl: path,
      titleFallback: basenameWithoutExt(filePath, path),
      resolveFallbackDate: () => readLocalGitDate(filePath) || dateFromPath(relativePath, stats)
    }));
  }

  articles.sort(compareByDateDesc);
  return articles;
}

async function syncGithub(outputDir) {
  if (GITHUB_AGENT) {
    console.error(`[sync:kbase] GitHub requests using proxy ${PROXY_URL.replace(/\/\/.*@/, "//<redacted>@")}`);
  }
  const tree = await requestJson(`https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${encodeURIComponent(BRANCH)}?recursive=1`);
  const files = tree.tree.filter((item) => item.type === "blob");
  const configs = new Map(files.filter((file) => /(^|\/)config\.json$/i.test(file.path)).map((file) => [path.posix.dirname(file.path), file]));
  const publicPrefix = `${PUBLIC_DIR.replace(/^\/|\/$/g, "")}/`;
  const markdownFiles = files.filter((file) => file.path.startsWith(publicPrefix) && /\.mdx?$/i.test(file.path));
  const used = new Map();
  const articles = [];

  for (const mdFile of markdownFiles) {
    const dir = path.posix.dirname(mdFile.path);
    const relativePath = mdFile.path.slice(publicPrefix.length);
    const configFile = configs.get(dir);
    const markdown = await getBlobText(mdFile.sha);
    let config = {};
    if (configFile) {
      try {
        config = JSON.parse(await getBlobText(configFile.sha));
      } catch {
        console.warn(`[sync:kbase] 跳过损坏配置: ${configFile.path}`);
        config = {};
      }
    }
    articles.push(await buildAndWriteArticle({
      relativePath,
      sourcePath: relativePath,
      markdown,
      config,
      used,
      outputDir,
      pathImpl: path.posix,
      resolveFallbackDate: () => readGithubCommitDate(mdFile.path)
    }));
  }

  articles.sort(compareByDateDesc);
  return articles;
}

// posts/kbase/README.md 是受 Git 跟踪的占位说明。同步会整体替换该目录，
// 替换前先把它带进新目录，避免每次同步后占位说明消失、三端哈希核对出现差异。
const POSTS_PLACEHOLDER = "README.md";

function carryPlaceholder(fromDir, toDir) {
  const source = path.join(fromDir, POSTS_PLACEHOLDER);
  const target = path.join(toDir, POSTS_PLACEHOLDER);
  if (fs.existsSync(source) && !fs.existsSync(target)) {
    fs.copyFileSync(source, target);
  }
}

// 为每次同步创建独立临时目录：不提前清空共享 TEMP_ROOT，避免干扰并发任务或失败留存副本；
// 使用 mkdirSync（而非默认 0700 的 mkdtempSync）以遵循 umask 002 与父目录 setgid 权限模型。
function createRunTempDir(tempRoot) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    fs.mkdirSync(tempRoot, { recursive: true });
    const suffix = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
    const candidate = path.join(tempRoot, `run-${suffix}`);
    try {
      fs.mkdirSync(candidate);
      return candidate;
    } catch (error) {
      if (error && (error.code === "EEXIST" || error.code === "ENOENT")) {
        continue;
      }
      throw error;
    }
  }
  throw new Error(`无法在 ${tempRoot} 创建唯一的临时工作目录`);
}

// 只串行化最终替换。不能按锁的年龄抢占，持锁者可能还在写磁盘。
async function acquireCommitLock() {
  const lock = path.join(TEMP_ROOT, ".commit.lock");
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      return lock;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (Date.now() >= deadline) {
        throw new Error(`同步锁等待超时。请先核对在运行的同步任务与备份，再处理残留锁：${lock}`);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
}

function removeEmpty(dir) {
  try {
    fs.rmdirSync(dir);
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) {
      console.warn(`无法清理 ${dir}：${error.message}`);
    }
  }
}

// 每次移动成功后才记录逆操作。恢复失败时保留整个工作目录供人工恢复。
async function commitSyncOutputs(runDir, nextPostsDir, nextOutput) {
  const lock = await acquireCommitLock();
  let release = true;
  const undo = [];
  function move(from, to) {
    fs.renameSync(from, to);
    undo.push(() => fs.renameSync(to, from));
  }
  try {
    fs.mkdirSync(path.dirname(POSTS_DIR), { recursive: true });
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    carryPlaceholder(POSTS_DIR, nextPostsDir);
    if (fs.existsSync(POSTS_DIR)) move(POSTS_DIR, path.join(runDir, "backup-posts"));
    move(nextPostsDir, POSTS_DIR);
    if (fs.existsSync(OUTPUT)) move(OUTPUT, path.join(runDir, "backup-articles.json"));
    move(nextOutput, OUTPUT);
  } catch (error) {
    const failures = [];
    for (const restore of undo.reverse()) {
      try { restore(); } catch (failure) { failures.push(failure.message); }
    }
    if (failures.length) {
      const failure = new Error(`${error.message}，回滚未完成：${failures.join("；")}。请检查 ${runDir} 和锁 ${lock}`);
      release = false;
      failure.preserveBackup = true;
      throw failure;
    }
    throw error;
  } finally {
    if (release) removeEmpty(lock);
  }
}

async function main() {
  const runDir = createRunTempDir(TEMP_ROOT);
  const nextPostsDir = path.join(runDir, "posts");
  const nextOutput = path.join(runDir, "articles.json");

  let articles;
  let groups;
  let preserveBackup = false;
  try {
    fs.mkdirSync(nextPostsDir, { recursive: true });
    articles = SOURCE_MODE === "github" ? await syncGithub(nextPostsDir) : await syncLocal(nextPostsDir);

    groups = articles.reduce((result, article) => {
      const key = article.sourceType || "public";
      result[key] = (result[key] || 0) + 1;
      return result;
    }, {});

    fs.writeFileSync(nextOutput, JSON.stringify({
      updatedAt: new Date().toISOString(),
      source: SOURCE_MODE === "github" ? `${OWNER}/${REPO}` : LOCAL_PATH,
      publicDir: PUBLIC_DIR,
      groups,
      categories: categoryOrder(articles),
      articles
    }, null, 2), "utf8");

    await commitSyncOutputs(runDir, nextPostsDir, nextOutput);
  } catch (error) {
    preserveBackup = Boolean(error.preserveBackup);
    throw error;
  } finally {
    if (!preserveBackup) {
      try {
        fs.rmSync(runDir, { recursive: true, force: true });
      } catch (error) {
        console.warn(`临时目录清理失败 ${runDir}：${error.message}`);
      }
      removeEmpty(TEMP_ROOT);
      removeEmpty(path.dirname(TEMP_ROOT));
    }
  }

  const groupSummary = Object.entries(groups).map(([key, value]) => `${key} ${value}`).join("，");
  console.log(`已从 ${SOURCE_MODE}/${PUBLIC_DIR} 同步 ${articles.length} 篇文章（${groupSummary}）到 ${path.relative(ROOT, OUTPUT)}。`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
