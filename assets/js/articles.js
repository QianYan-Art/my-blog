(function(root, factory) {
  var api = factory(root && root.document ? root.document : null, root || {});
  if (root) root.ArticleList = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function(doc, win) {
  var DEFAULT_PAGE_SIZE = 20;
  var PAGE_SIZE_OPTIONS = [10, 20, 50];
  var RETURN_STATE_KEY = 'qianyan.article-list-state';

  var grid = doc && doc.getElementById ? doc.getElementById('articleGrid') : null;
  var filters = doc && doc.getElementById ? doc.getElementById('articleFilters') : null;
  var count = doc && doc.getElementById ? doc.getElementById('articleCount') : null;
  var searchInput = doc && doc.getElementById ? doc.getElementById('articleSearch') : null;
  var searchClear = doc && doc.getElementById ? doc.getElementById('articleSearchClear') : null;
  var searchBox = searchInput && searchInput.closest ? searchInput.closest('.article-search') : null;
  var pagination = doc && doc.getElementById ? doc.getElementById('articlePagination') : null;
  var paginationSummary = doc && doc.getElementById ? doc.getElementById('articlePaginationSummary') : null;
  var paginationPrev = doc && doc.getElementById ? doc.getElementById('articlePaginationPrev') : null;
  var paginationPages = doc && doc.getElementById ? doc.getElementById('articlePaginationPages') : null;
  var paginationNext = doc && doc.getElementById ? doc.getElementById('articlePaginationNext') : null;
  var pageSizeSelect = doc && doc.getElementById ? doc.getElementById('articlePageSize') : null;
  /** @type {Array<Record<string, any>>} 文章索引数据。 */
  var articles = [];
  /** @type {Array<Record<string, any>>} 当前筛选结果。 */
  var visibleArticles = [];
  var yearRule = doc && doc.getElementById ? doc.getElementById('articleYears') : null;
  /** @type {string[]} 索引中出现的年份，升序，供刻度尺与 URL 校验使用。 */
  var availableYears = [];
  var INK_MARK = '<span class="ink-mark" aria-hidden="true"></span>';
  var year = '';
  var active = 'all';
  var query = '';
  var pageSize = DEFAULT_PAGE_SIZE;
  var currentPage = 1;
  var isComposing = false;
  var loadError = false;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || '';
    });
  }

  function formatDate(value) {
    if (!value) return 'Undated';
    var date = parseDateValue(value);
    if (Number.isNaN(date.getTime())) return value;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return String(date.getDate()).padStart(2, '0') + ' ' + months[date.getMonth()] + ' ' + date.getFullYear();
  }

  function parseDateValue(value) {
    if (!value) return new Date('');
    var normalized = String(value).trim().replace(/\./g, '-').replace(/\//g, '-');
    var matched = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (matched) {
      return new Date(Number(matched[1]), Number(matched[2]) - 1, Number(matched[3]));
    }
    return new Date(normalized);
  }

  function compareByDateDesc(a, b) {
    var left = parseDateValue(a.date);
    var right = parseDateValue(b.date);
    var leftTime = left.getTime();
    var rightTime = right.getTime();
    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    if (Number.isNaN(leftTime) && !Number.isNaN(rightTime)) return 1;
    if (!Number.isNaN(leftTime) && Number.isNaN(rightTime)) return -1;
    return String(b.date || '').localeCompare(String(a.date || ''));
  }

  function getCategories(items) {
    return (items || []).reduce(function(result, item) {
      var category = item.category || '未分类';
      if (result.indexOf(category) === -1) result.push(category);
      return result;
    }, []);
  }

  function normalizeText(value) {
    return String(value == null ? '' : value).trim().toLowerCase();
  }

  function normalizePageNumber(value) {
    var text = String(value == null ? '' : value).trim();
    if (!/^\d+$/.test(text)) return 1;
    var number = Number(text);
    return Number.isFinite(number) && number >= 1 ? Math.floor(number) : 1;
  }

  function normalizePageSize(value) {
    var number = Number(value);
    return PAGE_SIZE_OPTIONS.indexOf(number) === -1 ? DEFAULT_PAGE_SIZE : number;
  }

  function getPageCount(total, size) {
    var safeTotal = Math.max(0, Number(total) || 0);
    return Math.ceil(safeTotal / normalizePageSize(size));
  }

  function clampPage(value, totalPages) {
    var safeTotalPages = Math.max(0, Number(totalPages) || 0);
    var page = normalizePageNumber(value);
    if (!safeTotalPages) return 1;
    return Math.min(page, safeTotalPages);
  }

  function getPageItems(items, page, size) {
    var source = Array.isArray(items) ? items : [];
    var safeSize = normalizePageSize(size);
    var safePage = clampPage(page, getPageCount(source.length, safeSize));
    var start = (safePage - 1) * safeSize;
    return source.slice(start, start + safeSize);
  }

  function getPaginationItems(page, totalPages) {
    var safeTotalPages = Math.max(0, Number(totalPages) || 0);
    if (!safeTotalPages) return [];
    if (safeTotalPages <= 7) {
      return Array.apply(null, { length: safeTotalPages }).map(function(_, index) {
        return index + 1;
      });
    }

    var current = clampPage(page, safeTotalPages);
    var result = [1, 'ellipsis'].slice(0, 1);
    var start = Math.max(2, current - 1);
    var end = Math.min(safeTotalPages - 1, current + 1);
    if (current <= 2) end = Math.min(safeTotalPages - 1, 3);
    if (current >= safeTotalPages - 1) start = Math.max(2, safeTotalPages - 2);
    if (start > 2) result.push('ellipsis');
    for (var number = start; number <= end; number += 1) result.push(number);
    if (end < safeTotalPages - 1) result.push('ellipsis');
    result.push(safeTotalPages);
    return result;
  }

  function matchesSearch(item) {
    if (!query) return true;
    var haystack = [
      item.title,
      item.summary,
      item.category,
      item.section,
      item.date,
      (item.tags || []).join(' ')
    ].map(normalizeText).join(' ');
    return haystack.indexOf(query) !== -1;
  }

  function safeDecodeURIComponent(value) {
    try {
      return decodeURIComponent(value);
    } catch (error) {
      return value;
    }
  }

  function readSearchParams(search) {
    var source = String(search || '').replace(/^\?/, '');
    if (typeof win.URLSearchParams === 'function') {
      return new win.URLSearchParams(source);
    }

    var values = {};
    source.split('&').forEach(function(pair) {
      if (!pair) return;
      var parts = pair.split('=');
      var key = safeDecodeURIComponent((parts.shift() || '').replace(/\+/g, ' '));
      var value = safeDecodeURIComponent(parts.join('=').replace(/\+/g, ' '));
      values[key] = value;
    });
    return {
      has: function(key) { return Object.prototype.hasOwnProperty.call(values, key); },
      get: function(key) { return values[key] == null ? null : values[key]; }
    };
  }

  function parseListState(search) {
    var params = readSearchParams(search);
    var hasState = ['q', 'category', 'page', 'size', 'year'].some(function(key) {
      return params.has(key);
    });
    var category = params.has('category') ? String(params.get('category') || '') : 'all';
    return {
      hasUrlState: hasState,
      year: params.get('year') || '',
      query: params.has('q') ? normalizeText(params.get('q')) : '',
      active: category || 'all',
      page: params.has('page') ? normalizePageNumber(params.get('page')) : 1,
      pageSize: params.has('size') ? normalizePageSize(params.get('size')) : DEFAULT_PAGE_SIZE
    };
  }

  function serializeListState(state) {
    var source = state || {};
    var parts = [''];
    parts.pop();
    var safePage = normalizePageNumber(source.page);
    var safeSize = normalizePageSize(source.pageSize == null ? source.size : source.pageSize);
    var safeQuery = normalizeText(source.query);
    var safeCategory = String(source.active || source.category || 'all');
    if (/^\d{4}$/.test(source.year)) parts.push('year=' + source.year);
    if (safePage > 1) parts.push('page=' + encodeURIComponent(String(safePage)));
    if (safeSize !== DEFAULT_PAGE_SIZE) parts.push('size=' + encodeURIComponent(String(safeSize)));
    if (safeQuery) parts.push('q=' + encodeURIComponent(safeQuery));
    if (safeCategory && safeCategory !== 'all') parts.push('category=' + encodeURIComponent(safeCategory));
    return parts.join('&');
  }

  function getColumns() {
    if (win.matchMedia && win.matchMedia('(max-width: 720px)').matches) return 1;
    if (win.matchMedia && win.matchMedia('(max-width: 1100px)').matches) return 2;
    return 3;
  }

  function updateSearchClear() {
    if (!searchClear) return;
    searchClear.hidden = !query;
  }

  function setSearchOpen(open) {
    if (!searchBox) return;
    searchBox.classList.toggle('is-open', Boolean(open));
  }

  function searchHasFocus() {
    return Boolean(searchBox && searchBox.contains(doc.activeElement));
  }

  function updateFilterButtons() {
    if (!filters) return;
    Array.prototype.forEach.call(filters.querySelectorAll('.article-filter'), function(button) {
      button.classList.toggle('is-active', button.dataset.filter === active);
      button.setAttribute('aria-pressed', String(button.dataset.filter === active));
    });
    placeInk(filters, '.article-filter.is-active');
  }

  // 把容器里的朱砂一笔移到选中项的文字下方。首次定位不做过渡，之后由 CSS 过渡滑动。
  function placeInk(container, activeSelector) {
    if (!container || !container.querySelector) return;
    var ink = container.querySelector('.ink-mark');
    var active = container.querySelector(activeSelector);
    if (!ink || !ink.style) return;
    if (!active) {
      ink.style.opacity = '0';
      return;
    }
    var label = active.querySelector('[data-ink]') || active;
    var box = container.getBoundingClientRect();
    var rect = label.getBoundingClientRect();
    if (!rect.width) return;
    if (!ink.dataset.placed) ink.style.transition = 'none';
    ink.style.width = rect.width + 'px';
    ink.style.transform = 'translateX(' + (rect.left - box.left) + 'px)';
    ink.style.opacity = '1';
    if (!ink.dataset.placed) {
      ink.dataset.placed = 'true';
      void ink.offsetWidth;
      ink.style.transition = '';
    }
  }

  function placeAllInk() {
    placeInk(filters, '.article-filter.is-active');
  }

  // 分类顺序由同步脚本写入索引；旧索引没有该字段时按文章出现顺序。
  function orderCategories(items, preferred) {
    var present = getCategories(items);
    var ordered = (Array.isArray(preferred) ? preferred : []).filter(function(category) {
      return present.indexOf(category) !== -1;
    });
    return ordered.concat(present.filter(function(category) {
      return ordered.indexOf(category) === -1;
    }));
  }

  function filterButton(value, label) {
    return '<button class="article-filter" type="button" data-filter="' + escapeHtml(value) + '" data-label="' + escapeHtml(label) + '">' +
      '<span data-ink>' + escapeHtml(label) + '</span><span class="article-filter__count" aria-hidden="true"></span></button>';
  }

  function renderFilters(items, preferred) {
    if (!filters) return;
    filters.innerHTML = filterButton('all', '全部') +
      orderCategories(items || [], preferred).map(function(category) {
        return filterButton(category, category);
      }).join('') + INK_MARK;
    updateFilterButtons();
  }

  // 篇数按当前年份与搜索词计算，即点下该分类后会看到的篇数；为 0 时按钮变淡。
  // 篇数只在宽屏显示，读屏从 aria-label 获得。
  function updateFilterCounts(pool) {
    if (!filters) return;
    Array.prototype.forEach.call(filters.querySelectorAll('.article-filter'), function(button) {
      var value = button.dataset.filter;
      var total = value === 'all' ? pool.length : pool.filter(function(item) {
        return getCategories([item])[0] === value;
      }).length;
      var counter = button.querySelector('.article-filter__count');
      if (counter) counter.textContent = String(total);
      button.setAttribute('aria-label', (button.dataset.label || value) + '，' + total + ' 篇');
      button.classList.toggle('is-empty', total === 0);
    });
    placeInk(filters, '.article-filter.is-active');
  }

  // 卡片右下角显示文章字数（同步时计算）；旧索引没有字数时退回阅读时长
  function formatWordCount(item) {
    var count = Number(item.wordCount);
    if (count > 0) return count.toLocaleString('en-US') + ' 字';
    return item.readingTime ? item.readingTime + ' 阅读' : '阅读';
  }

  // 旧索引的摘要已被压成一行，移除开头的日期字段，保留后续正文。
  function cardSummary(item) {
    var text = String(item.summary || '').replace(/^(?:(?:记录日期|最后更新(?:日期)?|更新日期)[:：]\s*\d{4}-\d{2}-\d{2}(?:（[^）]*）)?[。.]?\s*)+/, '');
    return text.replace(/^(?:适用)?范围[:：]\s*/, '') || '这篇文章还没有摘要，但已经被安静地装进了索引。';
  }

  function buildArticleCard(item, index) {
    var tags = (item.tags || []).map(function(tag) {
      return '<span>' + escapeHtml(tag) + '</span>';
    }).join('');
    var featuredClass = item.featured && index === 0 ? ' article-card--featured' : '';
    var href = item.href || '#';
    var cardIndex = index % Math.max(getColumns(), 1);

    return [
      '<article class="article-card' + featuredClass + '" style="--card-index:' + cardIndex + '">',
      '  <a class="article-card__link" data-article-link="true" href="' + escapeHtml(href) + '">',
      '    <div class="article-card__topline">',
      '      <span>' + escapeHtml(item.category || '未分类') + '</span>',
      '      <span>' + escapeHtml(formatDate(item.date)) + '</span>',
      '    </div>',
      '    <h3>' + escapeHtml(item.title) + '</h3>',
      '    <p>' + escapeHtml(cardSummary(item)) + '</p>',
      '    <div class="article-card__foot">',
      '      <div class="article-card__tags">' + tags + '</div>',
      '      <span class="article-card__read">' + escapeHtml(formatWordCount(item)) + ' →</span>',
      '    </div>',
      '  </a>',
      '</article>'
    ].join('');
  }

  function updateCount() {
    if (count) count.textContent = String(visibleArticles.length).padStart(2, '0') + ' entries';
  }

  function emptyMessage() {
    if (loadError) return '文章索引暂时无法读取。';
    if (query) return '没有找到匹配的文章。';
    if (year && active !== 'all') return year + ' 年还没有「' + active + '」的文章。';
    if (active !== 'all') return '这个分类下暂时没有文章。';
    return '暂时没有文章。';
  }

  function renderEmpty(message) {
    if (grid) {
      grid.innerHTML = '<article class="article-empty"><p>' + escapeHtml(message) + '</p></article>';
      grid.setAttribute('aria-busy', 'false');
    }
    updateCount();
  }

  function renderPagination() {
    if (!pagination) return;
    var total = visibleArticles.length;
    var totalPages = getPageCount(total, pageSize);
    currentPage = clampPage(currentPage, totalPages);
    pagination.hidden = false;

    if (paginationSummary) {
      if (!total) {
        paginationSummary.textContent = '共 0 篇';
      } else {
        var start = (currentPage - 1) * pageSize + 1;
        var end = Math.min(currentPage * pageSize, total);
        paginationSummary.textContent = '共 ' + total + ' 篇 · 第 ' + currentPage + ' / ' + totalPages + ' 页 · 显示 ' + start + '-' + end + ' 篇';
      }
    }

    if (pageSizeSelect) pageSizeSelect.value = String(pageSize);
    if (paginationPrev) {
      paginationPrev.disabled = !totalPages || currentPage <= 1;
      paginationPrev.setAttribute('aria-disabled', String(paginationPrev.disabled));
    }
    if (paginationNext) {
      paginationNext.disabled = !totalPages || currentPage >= totalPages;
      paginationNext.setAttribute('aria-disabled', String(paginationNext.disabled));
    }
    if (paginationPages) {
      paginationPages.innerHTML = getPaginationItems(currentPage, totalPages).map(function(item) {
        if (item === 'ellipsis') {
          return '<span class="article-pagination__ellipsis" aria-hidden="true">...</span>';
        }
        var current = item === currentPage ? ' aria-current="page"' : '';
        var activeClass = item === currentPage ? ' is-current' : '';
        return '<button class="article-pagination__page' + activeClass + '" type="button" data-page="' + item + '" aria-label="第 ' + item + ' 页"' + current + '>' + item + '</button>';
      }).join('');
    }
  }

  function renderPage() {
    var totalPages = getPageCount(visibleArticles.length, pageSize);
    currentPage = clampPage(currentPage, totalPages);
    if (!visibleArticles.length) {
      renderEmpty(emptyMessage());
      renderPagination();
      return;
    }

    var start = (currentPage - 1) * pageSize;
    var pageItems = getPageItems(visibleArticles, currentPage, pageSize);
    grid.innerHTML = pageItems.map(function(item, index) {
      return buildArticleCard(item, start + index);
    }).join('');
    grid.setAttribute('aria-busy', 'false');
    settleGrid();
    updateCount();
    renderPagination();
  }

  // 首屏由页面入场动画负责；之后每次筛选、翻页让卡片区轻轻浮现，避免内容硬切。
  var gridReady = false;
  function settleGrid() {
    if (!gridReady) {
      gridReady = true;
      return;
    }
    if (!grid.classList) return;
    grid.classList.toggle('is-settling', false);
    void grid.offsetWidth;
    grid.classList.toggle('is-settling', true);
  }

  function updateUrl() {
    if (!win.location || !win.history || !win.history.replaceState || typeof win.URLSearchParams !== 'function') return;
    var params = new win.URLSearchParams(win.location.search || '');
    var encoded = serializeListState({
      page: currentPage,
      pageSize: pageSize,
      year: year,
      query: query,
      active: active
    });
    ['page', 'size', 'q', 'category', 'year'].forEach(function(key) {
      params.delete(key);
    });
    if (encoded) {
      encoded.split('&').forEach(function(pair) {
        var parts = pair.split('=');
        params.set(decodeURIComponent(parts[0]), decodeURIComponent(parts.slice(1).join('=')));
      });
    }
    var nextSearch = params.toString();
    var next = win.location.pathname + (nextSearch ? '?' + nextSearch : '') + (win.location.hash || '');
    var current = win.location.pathname + (win.location.search || '') + (win.location.hash || '');
    if (next !== current) win.history.replaceState({ articleList: true }, '', next);
  }

  function getSessionStorage() {
    try {
      return win.sessionStorage || null;
    } catch (error) {
      return null;
    }
  }

  function readSessionState() {
    var storage = getSessionStorage();
    if (!storage || !win.location) return null;
    try {
      var raw = storage.getItem(RETURN_STATE_KEY);
      if (!raw) return null;
      var saved = JSON.parse(raw);
      if (!saved || (saved.path && saved.path !== win.location.pathname)) return null;
      return {
        hasUrlState: true,
        year: saved.year || '',
        query: normalizeText(saved.query),
        active: String(saved.active || 'all'),
        page: normalizePageNumber(saved.page),
        pageSize: normalizePageSize(saved.pageSize)
      };
    } catch (error) {
      return null;
    }
  }

  function rememberReturnState() {
    var storage = getSessionStorage();
    if (!storage || !win.location) return;
    try {
      storage.setItem(RETURN_STATE_KEY, JSON.stringify({
        path: win.location.pathname,
        year: year,
        query: query,
        active: active,
        page: currentPage,
        pageSize: pageSize
      }));
    } catch (error) {
      // 隐私模式或存储配额不足时，URL 状态仍然可以恢复列表。
    }
  }

  function getInitialState() {
    var urlState = parseListState(win.location ? win.location.search : '');
    if (urlState.hasUrlState) return urlState;
    return readSessionState() || urlState;
  }

  function isKnownFilter(value) {
    return value === 'all' || getCategories(articles).indexOf(value) !== -1;
  }

  function refreshVisible(resetToFirst) {
    var pool = /** @type {any[]} */ (articles).filter(function(item) {
      return (!year || String(item.date).slice(0, 4) === year) && matchesSearch(item);
    });
    updateFilterCounts(pool);
    visibleArticles = pool.filter(function(item) {
      return active === 'all' || getCategories([item])[0] === active;
    });
    if (resetToFirst) currentPage = 1;
    renderPage();
    updateUrl();
  }

  function setActiveFilter(value) {
    var next = value || 'all';
    active = isKnownFilter(next) ? next : 'all';
    updateFilterButtons();
    refreshVisible(true);
  }

  function applySearchValue(value) {
    query = normalizeText(value);
    updateSearchClear();
    refreshVisible(true);
  }

  function closeSearch() {
    setSearchOpen(false);
    if (searchBox && searchBox.contains(doc.activeElement) && doc.activeElement.blur) doc.activeElement.blur();
  }

  function focusCurrentPage() {
    if (!paginationPages) return;
    var button = paginationPages.querySelector('[data-page="' + currentPage + '"]');
    if (button && button.focus) button.focus();
  }

  function setPage(value, keepFocus) {
    currentPage = clampPage(value, getPageCount(visibleArticles.length, pageSize));
    renderPage();
    updateUrl();
    if (keepFocus) focusCurrentPage();
  }

  function setPageSize(value) {
    pageSize = normalizePageSize(value);
    currentPage = 1;
    renderPage();
    updateUrl();
  }

  function restoreFromUrl() {
    var state = parseListState(win.location ? win.location.search : '');
    query = state.query;
    setYear(state.year, true);
    pageSize = state.pageSize;
    currentPage = state.page;
    active = isKnownFilter(state.active) ? state.active : 'all';
    if (searchInput) searchInput.value = query;
    updateSearchClear();
    setSearchOpen(Boolean(query) || searchHasFocus());
    updateFilterButtons();
    refreshVisible(false);
  }

  var api = {
    DEFAULT_PAGE_SIZE: DEFAULT_PAGE_SIZE,
    PAGE_SIZE_OPTIONS: PAGE_SIZE_OPTIONS.slice(),
    clampPage: clampPage,
    compareByDateDesc: compareByDateDesc,
    getPageCount: getPageCount,
    getPageItems: getPageItems,
    getPaginationItems: getPaginationItems,
    matchesSearch: function(item, value) {
      var previous = query;
      query = normalizeText(value);
      var matched = matchesSearch(item);
      query = previous;
      return matched;
    },
    normalizePageSize: normalizePageSize,
    normalizeText: normalizeText,
    orderCategories: orderCategories,
    parseListState: parseListState,
    serializeListState: serializeListState
  };

  if (!grid) return api;

  var initialState = getInitialState();
  query = initialState.query;
  active = initialState.active;
  pageSize = initialState.pageSize;
  currentPage = initialState.page;
  if (searchInput) searchInput.value = query;
  if (pageSizeSelect) pageSizeSelect.value = String(pageSize);
  updateSearchClear();
  setSearchOpen(Boolean(query));
  grid.setAttribute('aria-busy', 'true');

  // 年份表盘由 year-dial.js 提供；缺少时年份仍可通过 URL 筛选。
  var yearDial = yearRule && win.YearDial ? win.YearDial(yearRule, {
    onChange: function(value) {
      if (value === year) return;
      setYear(value);
      refreshVisible(true);
    }
  }) : null;

  // 年份升序排开，“全部”放在最右端：默认对准“全部”，往左一格就是最新一年。
  function renderYears() {
    if (!yearRule) return;
    yearRule.hidden = availableYears.length < 2;
    if (!yearDial || yearRule.hidden) return;
    yearDial.setItems(availableYears.map(function(value) {
      return { value: value, label: value, text: value + ' 年' };
    }).concat([{ value: '', label: '全部', text: '全部年份' }]));
  }

  function setYear(value, animate) {
    var next = String(value || '');
    year = availableYears.indexOf(next) === -1 ? '' : next;
    if (yearDial && !yearRule.hidden) yearDial.setValue(year, animate);
  }

  if (filters) {
    filters.addEventListener('click', function(event) {
      var target = event.target;
      var button = target && target.closest ? target.closest('.article-filter') : null;
      if (!button) return;
      if (!searchHasFocus()) setSearchOpen(false);
      setActiveFilter(button.dataset.filter || 'all');
    });
  }

  if (pagination) {
    pagination.addEventListener('click', function(event) {
      var target = event.target;
      var button = target && target.closest ? target.closest('button') : null;
      if (!button || button.disabled) return;
      if (button.dataset.page) {
        setPage(Number(button.dataset.page), true);
        return;
      }
      if (button.dataset.paginationAction === 'prev') {
        setPage(currentPage - 1, true);
      } else if (button.dataset.paginationAction === 'next') {
        setPage(currentPage + 1, true);
      }
    });
  }

  if (pageSizeSelect) {
    pageSizeSelect.addEventListener('change', function() {
      setPageSize(pageSizeSelect.value);
    });
  }

  if (searchBox) {
    searchBox.addEventListener('pointerenter', function(event) {
      if (!event.pointerType || event.pointerType === 'mouse') setSearchOpen(true);
    });

    searchBox.addEventListener('pointerleave', function(event) {
      if ((!event.pointerType || event.pointerType === 'mouse') && !searchHasFocus()) setSearchOpen(false);
    });

    searchBox.addEventListener('pointerdown', function(event) {
      if (event.pointerType && event.pointerType !== 'mouse') setSearchOpen(true);
    });

    searchBox.addEventListener('click', function() {
      setSearchOpen(true);
      if (searchInput) searchInput.focus();
    });

    searchBox.addEventListener('focusout', function() {
      win.setTimeout(function() {
        if (!searchHasFocus()) setSearchOpen(false);
      }, 0);
    });
  }

  if (searchInput) {
    searchInput.addEventListener('compositionstart', function() {
      isComposing = true;
      setSearchOpen(true);
    });

    searchInput.addEventListener('compositionend', function() {
      isComposing = false;
      applySearchValue(searchInput.value);
    });

    searchInput.addEventListener('input', function(event) {
      updateSearchClear();
      if (isComposing || event.isComposing) return;
      applySearchValue(searchInput.value);
    });

    searchInput.addEventListener('search', function() {
      applySearchValue(searchInput.value);
    });

    searchInput.addEventListener('keydown', function(event) {
      if (event.key !== 'Escape' || isComposing || event.isComposing) return;
      event.preventDefault();
      if (searchInput.value || query) {
        searchInput.value = '';
        applySearchValue('');
        return;
      }
      closeSearch();
    });

    searchInput.addEventListener('focus', function() {
      setSearchOpen(true);
    });

  }

  if (searchClear) {
    searchClear.addEventListener('click', function(event) {
      event.preventDefault();
      if (searchInput) searchInput.value = '';
      applySearchValue('');
      setSearchOpen(true);
      if (searchInput) searchInput.focus();
    });
  }

  if (doc.addEventListener) {
    doc.addEventListener('pointerdown', function(event) {
      if (searchBox && !searchBox.contains(event.target)) closeSearch();
    });

    doc.addEventListener('keydown', function(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape' && searchHasFocus()) {
        event.preventDefault();
        if (searchInput && (searchInput.value || query)) {
          searchInput.value = '';
          applySearchValue('');
          searchInput.focus();
        } else {
          closeSearch();
        }
        return;
      }
      if (!searchInput || event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      var activeEl = doc.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) return;
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    });
  }

  if (grid) {
    grid.addEventListener('click', function(event) {
      var target = event.target;
      var link = target && target.closest ? target.closest('a.article-card__link') : null;
      if (link) rememberReturnState();
    });
  }

  if (win.addEventListener) {
    win.addEventListener('popstate', restoreFromUrl);
    win.addEventListener('resize', placeAllInk);
  }
  // 网页字体到位后文字宽度会变，重新对齐朱砂。
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(placeAllInk);

  if (typeof win.fetch === 'function') {
    win.fetch('/assets/data/articles.json', { cache: 'no-store' })
      .then(function(response) {
        if (!response.ok) throw new Error('文章索引读取失败');
        return response.json();
      })
      .then(function(data) {
        articles = (data.articles || []).slice().sort(compareByDateDesc);
        availableYears = articles.reduce(function(result, item) {
          var value = String(item.date).slice(0, 4);
          if (/^\d{4}$/.test(value) && result.indexOf(value) === -1) result.push(value);
          return result;
        }, []).sort();
        renderYears();
        setYear(initialState.year);
        renderFilters(articles, data.categories);
        if (!isKnownFilter(active)) active = 'all';
        updateFilterButtons();
        updateSearchClear();
        refreshVisible(false);
      })
      .catch(function() {
        loadError = true;
        articles = [];
        active = 'all';
        renderFilters(articles);
        updateSearchClear();
        refreshVisible(false);
      });
  } else {
    loadError = true;
    refreshVisible(false);
  }

  return api;
});
