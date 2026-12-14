'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const articleScript = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'articles.js'), 'utf8');
const postScript = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'post.js'), 'utf8');

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decodeHtml = (s) => String(s || '').replace(/&(amp|lt|gt|quot|#39);/g, (_, k) => ENTITIES[k] || '');
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function matchesSelector(el, selector) {
  const attrs = [];
  const classes = [];
  const tag = String(selector || '').trim()
    .replace(/\[([^\]=]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/g, (_, k, a, b, c) => (attrs.push([k.trim().toLowerCase(), a ?? b ?? c ?? null]), ''))
    .replace(/\.([a-zA-Z0-9_-]+)/g, (_, c) => (classes.push(c), ''));
  if (tag && el.tagName !== tag.toUpperCase()) return false;
  if (classes.some((c) => !el.classList.contains(c))) return false;
  return attrs.every(([k, v]) => el.getAttribute(k) !== null && (v === null || el.getAttribute(k) === v));
}

function parseHtmlInto(html, doc, root) {
  const stack = [root];
  const tokenRe = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=>]+)))?/g;
  for (let m; (m = tokenRe.exec(html));) {
    const parent = stack[stack.length - 1];
    if (m[3] !== undefined) { parent._text += decodeHtml(m[3]); continue; }
    const tag = m[1].toLowerCase();
    if (m[0][1] === '/') {
      const idx = stack.findLastIndex((n, i) => i > 0 && n.tagName.toLowerCase() === tag);
      if (idx > 0) stack.length = idx;
      continue;
    }
    const el = new DomElement(doc, tag);
    for (let a; (a = attrRe.exec(m[2]));) {
      const key = a[1].toLowerCase();
      const val = decodeHtml(a[2] ?? a[3] ?? a[4] ?? '');
      if (key === 'id') el.id = val;
      if (key === 'class') val.split(/\s+/).filter(Boolean).forEach((c) => el.classList.toggle(c, true));
      else {
        el.setAttribute(key, val);
        if (key.startsWith('data-')) el.dataset[toCamel(key.slice(5))] = val;
      }
    }
    parent.append(el);
    if (!VOID_TAGS.has(tag) && !m[2].trim().endsWith('/')) stack.push(el);
  }
}

class DomEventHub {
  constructor() { this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
  dispatch(type, init) {
    const event = Object.assign({ type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }, init || {});
    (this.listeners[type] || []).forEach((fn) => fn.call(this, event));
    return event;
  }
}

class DomElement extends DomEventHub {
  constructor(doc, tagName, id = '', className = '') {
    super();
    const classes = new Set(String(className).split(/\s+/).filter(Boolean));
    Object.assign(this, {
      ownerDocument: doc, tagName: String(tagName || 'div').toUpperCase(), id,
      parentNode: null, children: [], dataset: {}, attributes: {}, style: {},
      hidden: false, disabled: false, isContentEditable: false, value: '', _text: '', _html: '',
      classList: {
        toggle: (n, force) => ((force == null ? !classes.has(n) : Boolean(force)) ? (classes.add(n), true) : (classes.delete(n), false)),
        contains: (n) => classes.has(n)
      }
    });
  }

  get innerHTML() { return this._html; }
  set innerHTML(v) {
    this._html = String(v == null ? '' : v);
    this.children = [];
    this._text = '';
    parseHtmlInto(this._html, this.ownerDocument, this);
  }

  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = []; this._text = String(v == null ? '' : v); }

  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
      if (node.id) this.ownerDocument.elements[node.id] = node;
    }
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) {
    if (Object.prototype.hasOwnProperty.call(this.attributes, name)) return this.attributes[name];
    if (name.startsWith('data-') && Object.prototype.hasOwnProperty.call(this.dataset, toCamel(name.slice(5)))) {
      return String(this.dataset[toCamel(name.slice(5))]);
    }
    return null;
  }

  contains(node) { for (let c = node; c; c = c.parentNode) if (c === this) return true; return false; }
  closest(selector) { for (let c = this; c; c = c.parentNode) if (c.tagName && matchesSelector(c, selector)) return c; return null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const out = [];
    const walk = (n) => n.children.forEach((c) => { if (matchesSelector(c, selector)) out.push(c); walk(c); });
    walk(this);
    return out;
  }

  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  focus() { this.ownerDocument.activeElement = this; this.dispatch('focus'); }
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = this.ownerDocument.body;
    this.dispatch('blur');
  }
  select() {}
}

class DomDocument extends DomEventHub {
  constructor(referrer = '') {
    super();
    this.referrer = referrer;
    this.elements = {};
    this.body = new DomElement(this, 'body', 'body');
    this.activeElement = this.body;
  }
  createElement(tag, id = '', cls = '') {
    const el = new DomElement(this, tag, id, cls);
    if (id) this.elements[id] = el;
    return el;
  }
  getElementById(id) { return this.elements[id] || null; }
  querySelector(selector) { return this.body.querySelector(selector); }
}

const makeArticles = () => Array.from({ length: 45 }, (_, index) => ({
  id: String(index + 1),
  title: '文章 ' + (index + 1),
  summary: index === 0 ? '首篇记录' : '列表测试内容',
  category: index < 30 ? '本地记录' : '服务器记录',
  tags: ['测试'],
  date: '',
  href: '/posts/kbase/' + (index + 1) + '.html'
}));

function createHarness(options = {}) {
  const doc = new DomDocument();
  const specs = {
    grid: ['div', 'articleGrid', 'article-grid'],
    filters: ['div', 'articleFilters', 'article-filters'],
    count: ['span', 'articleCount', ''],
    searchBox: ['label', 'articleSearchBox', 'article-search'],
    searchInput: ['input', 'articleSearch', ''],
    searchClear: ['button', 'articleSearchClear', 'article-search__clear'],
    pagination: ['div', 'articlePagination', 'article-pagination'],
    summary: ['p', 'articlePaginationSummary', 'article-pagination__summary'],
    prev: ['button', 'articlePaginationPrev', 'article-pagination__nav'],
    pages: ['nav', 'articlePaginationPages', 'article-pagination__pages'],
    next: ['button', 'articlePaginationNext', 'article-pagination__nav']
  };
  const els = Object.fromEntries(Object.entries(specs).map(([k, [t, id, cls]]) => [k, doc.createElement(t, id, cls)]));
  els.searchBox.append(els.searchInput, els.searchClear);
  els.pagination.hidden = true;
  els.prev.dataset.paginationAction = 'prev';
  els.next.dataset.paginationAction = 'next';
  els.pagination.append(els.summary, els.prev, els.pages, els.next);
  doc.body.append(els.filters, els.count, els.searchBox, els.grid, els.pagination);
  Object.assign(doc, els);

  const location = { pathname: '/blog/', search: options.search || '', hash: '' };
  const windowHub = new DomEventHub();
  const map = new Map();
  const storage = options.storage || { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
  const win = {
    document: doc,
    location,
    history: {
      replaceState(_s, _t, value) {
        const next = new URL(value, 'https://blog.test');
        Object.assign(location, { pathname: next.pathname, search: next.search, hash: next.hash });
      }
    },
    sessionStorage: storage,
    URLSearchParams,
    fetch: () => options.fetchError
      ? Promise.reject(new Error('索引读取失败'))
      : Promise.resolve({ ok: true, json: () => Promise.resolve({ articles: options.articles || makeArticles(), categories: options.categories }) }),
    matchMedia: () => ({ matches: false }),
    setTimeout: (cb) => (cb(), 0),
    addEventListener: windowHub.addEventListener.bind(windowHub),
    dispatch: windowHub.dispatch.bind(windowHub)
  };
  if (options.noUrlSearchParams) delete win.URLSearchParams;
  if (options.storageGetterThrows) {
    Object.defineProperty(win, 'sessionStorage', { configurable: true, get() { throw new Error('sessionStorage is unavailable'); } });
  }

  vm.runInContext(articleScript, vm.createContext({ window: win, Promise, URL, URLSearchParams }), { filename: 'assets/js/articles.js' });
  return { document: doc, window: win, location, storage };
}

const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };

function testPurePaginationAndSearch() {
  const window = {};
  vm.runInContext(articleScript, vm.createContext({ window, Promise, URL, URLSearchParams }), { filename: 'assets/js/articles.js' });
  const paginationApi = window.ArticleList;

  assert.strictEqual(paginationApi.PAGE_SIZE, 12);
  assert.strictEqual(paginationApi.getPageCount(0), 0);
  assert.strictEqual(paginationApi.getPageCount(45), 4);
  assert.strictEqual(paginationApi.clampPage(99, 3), 3);
  assert.strictEqual(paginationApi.clampPage('bad', 3), 1);

  const items = Array.from({ length: 45 }, (_, index) => index + 1);
  assert.deepStrictEqual(Array.from(paginationApi.getPageItems(items, 1)), items.slice(0, 12));
  assert.deepStrictEqual(Array.from(paginationApi.getPageItems(items, 4)), items.slice(36));
  assert.deepStrictEqual(Array.from(paginationApi.getPaginationItems(1, 10)), [1, 2, 3, 'ellipsis', 10]);
  assert.deepStrictEqual(Array.from(paginationApi.getPaginationItems(5, 10)), [1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
  assert.deepStrictEqual(Array.from(paginationApi.getPaginationItems(10, 10)), [1, 'ellipsis', 8, 9, 10]);

  const article = { title: 'Deploy Notes', summary: 'Server checklist', category: '服务器记录', tags: ['release'] };
  assert.strictEqual(paginationApi.matchesSearch(article, 'deploy'), true);
  assert.strictEqual(paginationApi.matchesSearch(article, 'RELEASE'), true);
  assert.strictEqual(paginationApi.matchesSearch(article, 'missing'), false);

  const encoded = paginationApi.serializeListState({
    page: 3,
    year: '2025',
    query: ' Deploy ',
    active: '服务器记录'
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(paginationApi.parseListState('?' + encoded))), {
    hasUrlState: true,
    year: '2025',
    query: 'deploy',
    active: '服务器记录',
    page: 3
  });
  assert.strictEqual(paginationApi.parseListState('?q=').hasUrlState, true);
  assert.strictEqual(paginationApi.serializeListState(paginationApi.parseListState('?size=24&page=2')), 'page=2', '旧链接里的每页数量参数被忽略');
  assert.doesNotThrow(() => paginationApi.parseListState('?q=%'));
  assert.strictEqual(paginationApi.parseListState('?q=%').query, '%');
}

async function testBrowserPaginationAndSearch() {
  const articles = makeArticles();
  articles[0].summary = '记录日期：2026-11-07 最后更新：2026-11-08（本机时间）。 范围：本地博客维护。';
  const harness = createHarness({ articles });
  await flush();

  assert.ok(harness.document.grid.innerHTML.includes('本地博客维护。'));
  assert.ok(!harness.document.grid.innerHTML.includes('记录日期'), '旧索引卡片不应重复显示文档日期');
  assert.strictEqual(harness.document.summary.textContent, '共 45 篇 · 第 1 / 4 页 · 显示 1-12 篇');
  assert.strictEqual(harness.document.prev.disabled, true);
  assert.strictEqual(harness.document.next.disabled, false);
  assert.ok(harness.document.grid.innerHTML.includes('文章 12'));
  assert.ok(!harness.document.grid.innerHTML.includes('文章 13'));

  harness.document.pagination.dispatch('click', { target: harness.document.next });
  assert.strictEqual(harness.document.summary.textContent, '共 45 篇 · 第 2 / 4 页 · 显示 13-24 篇');
  assert.ok(harness.document.grid.innerHTML.includes('文章 13'));
  assert.ok(!harness.document.grid.innerHTML.includes('文章 12'));

  const page3 = harness.document.pages.querySelector('[data-page="3"]');
  assert.ok(page3, '页码 3 按钮应实际渲染在分页栏中');
  harness.document.pagination.dispatch('click', { target: page3 });
  assert.strictEqual(harness.document.summary.textContent, '共 45 篇 · 第 3 / 4 页 · 显示 25-36 篇');

  const serverFilter = harness.document.filters.querySelectorAll('.article-filter')
    .find((button) => button.dataset.filter === '服务器记录');
  harness.document.filters.dispatch('click', { target: serverFilter });
  assert.strictEqual(harness.document.summary.textContent, '共 15 篇 · 第 1 / 2 页 · 显示 1-12 篇');

  harness.document.pagination.dispatch('click', { target: harness.document.next });
  harness.document.searchInput.value = '服务';
  harness.document.searchInput.dispatch('compositionstart');
  harness.document.searchInput.value = '服务';
  harness.document.searchInput.dispatch('input', { isComposing: true });
  assert.strictEqual(harness.document.summary.textContent, '共 15 篇 · 第 2 / 2 页 · 显示 13-15 篇');
  harness.document.searchInput.dispatch('compositionend');
  assert.strictEqual(harness.document.summary.textContent, '共 15 篇 · 第 1 / 2 页 · 显示 1-12 篇');

  harness.document.searchInput.blur();
  harness.document.filters.dispatch('click', { target: serverFilter });
  harness.document.searchBox.dispatch('pointerleave', { pointerType: 'mouse' });
  await flush();
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), false);
  assert.strictEqual(harness.document.searchClear.hidden, false);
  assert.notStrictEqual(harness.document.searchInput.value, '');
  harness.document.searchBox.dispatch('pointerenter', { pointerType: 'mouse' });
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), true);
  harness.document.dispatch('pointerdown', { target: harness.document.body });
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), false);
  harness.document.searchBox.dispatch('click', { target: harness.document.searchBox });
  harness.document.searchClear.focus();
  harness.document.searchBox.dispatch('focusout');
  await flush();
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), true);
  harness.document.searchClear.blur();
  harness.document.searchBox.dispatch('focusout');
  await flush();
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), false);
  harness.document.searchBox.dispatch('click', { target: harness.document.searchBox });

  harness.document.searchClear.dispatch('click', { target: harness.document.searchClear });
  assert.strictEqual(harness.document.searchInput.value, '');
  assert.strictEqual(harness.document.activeElement, harness.document.searchInput);

  harness.document.searchInput.value = '服务器';
  harness.document.searchInput.dispatch('input');
  harness.document.searchInput.dispatch('keydown', { key: 'Escape' });
  assert.strictEqual(harness.document.searchInput.value, '');
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), true);
  harness.document.searchInput.dispatch('keydown', { key: 'Escape' });
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), false);

  harness.document.dispatch('keydown', { key: '/' });
  assert.strictEqual(harness.document.activeElement, harness.document.searchInput);
  harness.document.searchBox.dispatch('pointerdown', { pointerType: 'touch' });
  assert.strictEqual(harness.document.searchBox.classList.contains('is-open'), true);
}

async function testStateRestoreAndEmptyResult() {
  const map = new Map();
  const storage = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
  const first = createHarness({ articles: makeArticles(), storage });
  await flush();
  first.document.pagination.dispatch('click', { target: first.document.next });
  first.document.searchInput.value = '文章';
  first.document.searchInput.dispatch('input');
  first.document.pagination.dispatch('click', { target: first.document.next });
  const articleLink = first.document.grid.querySelector('a.article-card__link');
  assert.ok(articleLink, '列表应渲染可点击的文章链接');
  first.document.grid.dispatch('click', { target: articleLink });

  const restored = createHarness({ articles: makeArticles(), storage });
  await flush();
  assert.strictEqual(restored.document.searchInput.value, '文章');
  assert.strictEqual(restored.document.summary.textContent, '共 45 篇 · 第 2 / 4 页 · 显示 13-24 篇');

  const fromUrl = createHarness({
    articles: makeArticles(),
    search: '?page=3&size=24&q=%E6%96%87%E7%AB%A0'
  });
  await flush();
  assert.strictEqual(fromUrl.document.summary.textContent, '共 45 篇 · 第 3 / 4 页 · 显示 25-36 篇');
  assert.ok(!fromUrl.location.search.includes('size='), '旧链接的每页数量参数应从地址栏清掉');

  fromUrl.location.search = '?category=%E6%9C%8D%E5%8A%A1%E5%99%A8%E8%AE%B0%E5%BD%95&page=2';
  fromUrl.window.dispatch('popstate');
  assert.strictEqual(fromUrl.document.summary.textContent, '共 15 篇 · 第 2 / 2 页 · 显示 13-15 篇', '浏览器历史回退应恢复分类与页码');
  assert.strictEqual(fromUrl.document.searchInput.value, '');

  const empty = createHarness({
    articles: makeArticles(),
    search: '?q=%E4%B8%8D%E5%AD%98%E5%9C%A8'
  });
  await flush();
  assert.ok(empty.document.grid.innerHTML.includes('没有找到匹配的文章。'));
  assert.strictEqual(empty.document.summary.textContent, '共 0 篇');
  assert.strictEqual(empty.document.prev.disabled, true);
  assert.strictEqual(empty.document.next.disabled, true);
  assert.strictEqual(empty.document.pages.innerHTML, '');

  const malformed = createHarness({
    articles: makeArticles(),
    search: '?q=%',
    noUrlSearchParams: true
  });
  await flush();
  assert.ok(malformed.document.grid.innerHTML.includes('没有找到匹配的文章。'));
  assert.strictEqual(malformed.document.summary.textContent, '共 0 篇');
}

async function testSessionStorageGetterFailure() {
  const disabled = createHarness({ articles: makeArticles(), storageGetterThrows: true });
  await flush();
  assert.strictEqual(disabled.document.summary.textContent, '共 45 篇 · 第 1 / 4 页 · 显示 1-12 篇');
  const articleLink = disabled.document.grid.querySelector('a.article-card__link');
  assert.doesNotThrow(() => disabled.document.grid.dispatch('click', { target: articleLink }));
}

function getPostBackHref(referrer) {
  const doc = new DomDocument(referrer);
  const back = doc.createElement('a', '', 'post-back');
  back.setAttribute('href', '/blog/');
  doc.body.append(back);
  const win = { URL, location: { href: 'https://blog.test/posts/kbase/example.html' } };
  vm.runInContext(postScript, vm.createContext({ window: win, document: doc, URL }), { filename: 'assets/js/post.js' });
  return back.getAttribute('href');
}

function testPostBackReferrer() {
  assert.strictEqual(
    getPostBackHref('https://blog.test/blog/?page=3&size=10&q=deploy#top'),
    '/blog/?page=3&size=10&q=deploy#top'
  );
  assert.strictEqual(getPostBackHref('https://outside.test/blog/?page=3'), '/blog/');
  assert.strictEqual(getPostBackHref('https://blog.test/posts/other.html?page=3'), '/blog/');
  assert.strictEqual(getPostBackHref('not a URL'), '/blog/');
}

async function testFilterOrderFollowsIndex() {
  const articles = ['工作站', '本机', '服务器', '本机'].map((category, index) => ({
    id: String(index + 1), title: '文章 ' + (index + 1), summary: '', category, tags: [], date: '', href: '/posts/kbase/' + (index + 1) + '.html'
  }));
  const harness = createHarness({ articles, categories: ['本机', '服务器', '工作站'] });
  await flush();
  const buttons = harness.document.filters.querySelectorAll('.article-filter');
  assert.deepStrictEqual(buttons.map((button) => button.dataset.filter), ['all', '本机', '服务器', '工作站'], '筛选按钮应按索引给出的分类顺序排列');
  const countOf = (filter) => buttons.find((button) => button.dataset.filter === filter).querySelector('.article-filter__count').textContent;
  assert.deepStrictEqual(['all', '本机', '服务器', '工作站'].map(countOf), ['4', '2', '1', '1'], '筛选按钮应显示各分类篇数');

  const dated = articles.map((item, index) => Object.assign({}, item, { date: index === 0 ? '2026-03-01' : '2025-05-01' }));
  // 搜索词会匹配日期，借它把结果收窄到 2025 年；篇数应只统计收窄后的文章。
  const narrowed = createHarness({ articles: dated, categories: ['本机', '服务器', '工作站'], search: '?q=2025' });
  await flush();
  const narrowedButtons = narrowed.document.filters.querySelectorAll('.article-filter');
  const station = narrowedButtons.find((button) => button.dataset.filter === '工作站');
  assert.strictEqual(narrowedButtons[0].querySelector('.article-filter__count').textContent, '3', '篇数应随年份或搜索收窄而变化');
  assert.strictEqual(station.querySelector('.article-filter__count').textContent, '0');
  assert.ok(station.classList.contains('is-empty'), '收窄后没有文章的分类应标记为空');
  assert.strictEqual(station.attributes['aria-label'], '工作站，0 篇');

  const yearly = createHarness({ articles: dated, categories: ['本机', '服务器', '工作站'], search: '?year=2025' });
  await flush();
  const yearButtons = yearly.document.filters.querySelectorAll('.article-filter');
  assert.strictEqual(yearButtons[0].querySelector('.article-filter__count').textContent, '3', '篇数应随年份变化');
  assert.strictEqual(yearly.document.summary.textContent, '共 3 篇 · 第 1 / 1 页 · 显示 1-3 篇', 'URL 中的年份应筛选列表');
  const yearlyStation = yearButtons.find((button) => button.dataset.filter === '工作站');
  yearly.document.filters.dispatch('click', { target: yearlyStation });
  assert.ok(yearly.document.grid.innerHTML.includes('2025 年还没有「工作站」的文章。'), '空结果应说明是哪一年哪个分类');

  const unknownYear = createHarness({ articles: dated, search: '?year=1999' });
  await flush();
  assert.strictEqual(unknownYear.document.summary.textContent, '共 4 篇 · 第 1 / 1 页 · 显示 1-4 篇', '索引中没有的年份应退回全部');

  const legacy = createHarness({ articles });
  await flush();
  assert.deepStrictEqual(legacy.document.filters.querySelectorAll('.article-filter').map((button) => button.dataset.filter), ['all', '工作站', '本机', '服务器'], '旧索引没有分类顺序时按文章出现顺序');
}

async function main() {
  testPurePaginationAndSearch();
  await testBrowserPaginationAndSearch();
  await testStateRestoreAndEmptyResult();
  await testSessionStorageGetterFailure();
  await testFilterOrderFollowsIndex();
  testPostBackReferrer();
  console.log('文章分页与搜索测试通过。');
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
