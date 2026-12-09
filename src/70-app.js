/*
 * 墨读 Ink Reader — application shell, library, reader and pagination.
 * ES5 only. No frameworks, no network requests.
 */
(function (global) {
  'use strict';

  var ER = global.ER;
  var doc = global.document;

  var state = {
    books: [],
    filter: 'all',
    deleteArmed: null,
    deleteButton: null,
    view: 'library',
    storage: null,
    storageWarned: false,
    importing: false,
    libraryScroll: 0,
    serverBooks: [],
    serverLoaded: false,
    serverLoading: false,
    supabaseEnabled: false,
    signedIn: false,
    userEmail: '',
    authOpen: false,
    syncing: false,
    remoteProgress: {},
    progressTimer: null,
    progressQueue: {},
    flushingProgress: false,

    book: null,
    meta: null,
    chapters: [],
    toc: [],
    tocItems: [],
    charsBefore: [],
    totalChars: 0,
    chapterIndex: 0,
    pageIndex: 0,
    totalPages: 1,
    pageWidth: 0,
    chapterFraction: 0,
    ready: false,
    mode: 'page',
    columnsOk: true,
    fontSize: 20,
    lineHeight: 1.7,
    margin: 28,
    tocOpen: false,
    displayOpen: false,
    lastFocus: null,
    scrollTimer: null,
    resizeTimer: null,
    pageClip: null,
    loadToken: 0
  };

  var els = {};

  function $(id) { return doc.getElementById(id); }

  function addClass(el, name) {
    if (!el) return;
    var current = ' ' + el.className + ' ';
    if (current.indexOf(' ' + name + ' ') < 0) {
      el.className = (el.className ? el.className + ' ' : '') + name;
    }
  }

  function removeClass(el, name) {
    if (!el) return;
    el.className = (' ' + el.className + ' ')
      .replace(' ' + name + ' ', ' ')
      .replace(/^\s+|\s+$/g, '');
  }

  function hasClass(el, name) {
    return !!el && (' ' + el.className + ' ').indexOf(' ' + name + ' ') >= 0;
  }

  function setHidden(el, hidden) {
    if (!el) return;
    if (hidden) addClass(el, 'is-hidden');
    else removeClass(el, 'is-hidden');
  }

  function setStatus(text) {
    els.libraryStatus.textContent = text || '';
    if (els.statusLine) setHidden(els.statusLine, !text);
    if (els.liveRegion) els.liveRegion.textContent = text || '';
  }

  function formatGroup(format) {
    if (format === 'EPUB' || format === 'TXT' || format === 'MOBI') return format;
    return 'OTHER';
  }

  function safeNumber(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function progressFor(book) {
    return ER.store.getProgress(book.id);
  }

  /* --------------------------------------------------------------- storage */

  function loadLibrary(cb) {
    ER.store.loadMeta(function (err, list) {
      if (err) {
        state.books = [];
        setStatus('读取书库失败');
      } else {
        state.books = (list || []).slice();
        setStatus('');
      }
      normalizeBooks();
      renderLibrary();
      if (typeof cb === 'function') cb();
    });
  }

  function normalizeBooks() {
    var out = [];
    for (var i = 0; i < state.books.length; i++) {
      var book = state.books[i] || {};
      if (!book.id) continue;
      book.title = book.title || '未命名图书';
      book.author = book.author || '未知作者';
      book.format = String(book.format || '').toUpperCase() || 'TXT';
      book.chapterCount = safeNumber(book.chapterCount, 0);
      book.totalChars = safeNumber(book.totalChars, 0);
      book.importedAt = safeNumber(book.importedAt, 0);
      out.push(book);
    }
    state.books = out;
  }

  /* --------------------------------------------------------------- library */

  function sortedBooks() {
    var list = state.books.slice();
    list.sort(function (a, b) {
      var pa = ER.store.getProgress(a.id);
      var pb = ER.store.getProgress(b.id);
      var ta = pa && pa.updatedAt ? pa.updatedAt : 0;
      var tb = pb && pb.updatedAt ? pb.updatedAt : 0;
      if (ta !== tb) return tb - ta;
      return (b.importedAt || 0) - (a.importedAt || 0);
    });
    return list;
  }

  function renderLibrary() {
    var list = sortedBooks();
    var visible = [];
    var i;
    for (i = 0; i < list.length; i++) {
      if (state.filter === 'all' || formatGroup(list[i].format) === state.filter) {
        visible.push(list[i]);
      }
    }

    ER.clear(els.bookList);
    var fragment = doc.createDocumentFragment();
    for (i = 0; i < visible.length; i++) {
      fragment.appendChild(makeBookItem(visible[i]));
    }
    els.bookList.appendChild(fragment);

    renderFilterState();
    renderServerLibrary();
  }

  function makeBookItem(book) {
    var progress = progressFor(book);
    var percent = progress ? ER.clamp(Math.round(Number(progress.percent) || 0), 0, 100) : 0;

    var li = doc.createElement('li');
    li.className = 'book-item';

    var open = doc.createElement('button');
    open.type = 'button';
    open.className = 'book-open';
    open.setAttribute('data-id', book.id);
    open.setAttribute('aria-label',
      '阅读《' + book.title + '》，作者 ' + book.author + '，' +
      (progress ? '进度 ' + percent + '%' : '尚未开始') + '。');

    var top = doc.createElement('span');
    top.className = 'book-topline';
    top.appendChild(doc.createTextNode('[' + book.format + '] · ' + percent + '%'));

    var title = doc.createElement('span');
    title.className = 'book-title';
    title.appendChild(doc.createTextNode(book.title));

    var author = doc.createElement('span');
    author.className = 'book-author';
    author.appendChild(doc.createTextNode(book.author));

    var progressWrap = doc.createElement('span');
    progressWrap.className = 'book-progress';
    var track = doc.createElement('span');
    track.className = 'progress-track';
    var fill = doc.createElement('span');
    fill.className = 'progress-fill';
    fill.style.width = percent + '%';
    track.appendChild(fill);
    progressWrap.appendChild(track);

    open.appendChild(top);
    open.appendChild(title);
    open.appendChild(author);
    open.appendChild(progressWrap);
    open.addEventListener('click', (function (b) {
      return function () { openBook(b); };
    })(book), false);

    var actions = doc.createElement('div');
    actions.className = 'book-actions';
    var del = doc.createElement('button');
    del.type = 'button';
    del.className = 'book-delete' + (state.deleteArmed === book.id ? ' is-armed' : '');
    del.setAttribute('data-id', book.id);
    del.setAttribute('aria-label', '删除《' + book.title + '》');
    del.appendChild(doc.createTextNode(state.deleteArmed === book.id ? '确认删除' : '删除'));
    del.addEventListener('click', (function (b, btn) {
      return function (event) {
        event.preventDefault();
        handleDelete(b, btn);
      };
    })(book, del), false);
    actions.appendChild(del);

    li.appendChild(open);
    li.appendChild(actions);
    return li;
  }

  function renderFilterState() {
    var buttons = els.formatFilters.getElementsByTagName('button');
    for (var i = 0; i < buttons.length; i++) {
      var value = buttons[i].getAttribute('data-filter');
      buttons[i].setAttribute('aria-pressed', String(value === state.filter));
    }
  }

  function resetDeleteArmed() {
    if (state.deleteButton) {
      state.deleteButton.className = 'book-delete';
      state.deleteButton.textContent = '删除';
    }
    state.deleteArmed = null;
    state.deleteButton = null;
  }

  function handleDelete(book, button) {
    if (state.deleteArmed !== book.id) {
      resetDeleteArmed();
      state.deleteArmed = book.id;
      state.deleteButton = button;
      button.className = 'book-delete is-armed';
      button.textContent = '确认删除';
      return;
    }
    var removeLocal = function () {
      ER.store.deleteBook(book.id, function (err) {
        var next = [];
        for (var i = 0; i < state.books.length; i++) {
          if (state.books[i].id !== book.id) next.push(state.books[i]);
        }
        state.books = next;
        resetDeleteArmed();
        renderLibrary();
        setStatus(err ? '删除失败' : '');
      });
    };
    if (book.remote) {
      deleteRemoteBook(book, function (err) {
        if (err) {
          resetDeleteArmed();
          setStatus('删除失败');
          return;
        }
        removeLocal();
      });
    } else {
      removeLocal();
    }
  }

  function handleFilter(value) {
    resetDeleteArmed();
    state.filter = value;
    renderLibrary();
  }

  /* ---------------------------------------------------------------- reader */

  function showReader() {
    state.libraryScroll = global.pageYOffset || doc.documentElement.scrollTop || 0;
    state.view = 'reader';
    setHidden(els.libraryView, true);
    setHidden(els.readerView, false);
    addClass(doc.body, 'reading');
    global.scrollTo(0, 0);
    updateLayoutMetrics();
    global.setTimeout(function () {
      try { els.backBtn.focus(); } catch (e) { /* ignore */ }
    }, 0);
  }

  function showLibrary() {
    if (state.view !== 'reader') return;
    saveProgress();
    closeToc();
    closeDisplay();
    state.view = 'library';
    setHidden(els.readerView, true);
    setHidden(els.libraryView, false);
    removeClass(doc.body, 'reading');
    state.book = null;
    state.meta = null;
    state.chapters = [];
    state.tocItems = [];
    state.ready = false;
    state.loadToken++;
    doc.title = '墨读 · 本地电子书阅读器';
    renderLibrary();
    global.setTimeout(function () {
      global.scrollTo(0, state.libraryScroll);
    }, 0);
  }

  function openBook(book) {
    resetDeleteArmed();
    if (state.importing) return;
    state.meta = book;
    state.book = null;
    state.chapters = [];
    state.toc = [];
    state.charsBefore = [];
    state.totalChars = 0;
    state.chapterIndex = 0;
    state.pageIndex = 0;
    state.totalPages = 1;
    state.ready = false;
    state.deleteArmed = null;

    els.tocBtn.disabled = true;
    els.tocBtn.setAttribute('aria-disabled', 'true');
    els.tocBtn.setAttribute('aria-expanded', 'false');
    els.displayBtn.disabled = false;
    els.pageInfo.textContent = '1 / 1';
    els.bookPercent.textContent = '0%';
    ER.clear(els.pageFlow);
    els.readerLoading.textContent = '正在载入…';
    setHidden(els.readerLoading, false);
    showReader();
    doc.title = book.title;
    applyReaderStyles();
    var loadToken = ++state.loadToken;

    loadBookContent(book, function (err, content) {
      if (loadToken !== state.loadToken || state.view !== 'reader') return;
      if (err || !content || !content.chapters || !content.chapters.length) {
        els.readerLoading.textContent = '载入失败';
        return;
      }
      state.book = content;
      state.chapters = content.chapters;
      state.toc = content.toc && content.toc.length ? content.toc : buildDefaultToc(content.chapters);
      state.totalChars = 0;
      state.charsBefore = [];
      for (var i = 0; i < state.chapters.length; i++) {
        state.charsBefore.push(state.totalChars);
        state.totalChars += state.chapters[i].chars || 0;
      }
      if (!state.totalChars) state.totalChars = book.totalChars || 0;
      renderToc();
      els.tocBtn.disabled = false;
      els.tocBtn.setAttribute('aria-disabled', 'false');
      state.ready = true;

      var progress = ER.store.getProgress(book.id);
      var chapterIndex = 0;
      var fraction = 0;
      if (progress && progress.chapterIndex !== undefined) {
        chapterIndex = safeNumber(progress.chapterIndex, 0);
        if (chapterIndex < 0 || chapterIndex >= state.chapters.length) chapterIndex = 0;
        var savedFraction = state.mode === 'scroll'
          ? (progress.scrollFraction !== undefined ? progress.scrollFraction : progress.pageFraction)
          : progress.pageFraction;
        fraction = ER.clamp(Number(savedFraction) || 0, 0, 1);
      }
      if (book.reparsePercent !== undefined && progress && state.totalChars > 0) {
        var targetChar = state.totalChars * ER.clamp(Number(book.reparsePercent) || 0, 0, 100) / 100;
        var mappedIndex = 0;
        while (mappedIndex < state.chapters.length - 1 &&
               (state.charsBefore[mappedIndex + 1] || 0) <= targetChar) {
          mappedIndex++;
        }
        chapterIndex = mappedIndex;
        var localChars = targetChar - (state.charsBefore[mappedIndex] || 0);
        fraction = ER.clamp(localChars / Math.max(1, state.chapters[mappedIndex].chars || 1), 0, 1);
        delete book.reparsePercent;
      }

      loadChapter(chapterIndex, fraction, false);
      setHidden(els.readerLoading, true);
      updateLayoutMetrics();
      layoutPages(getChapterFraction());
      saveProgress();
    });
  }

  function buildDefaultToc(chapters) {
    var toc = [];
    for (var i = 0; i < chapters.length; i++) {
      toc.push({ chapterIndex: i, title: chapters[i].title || ('第 ' + (i + 1) + ' 节'), level: 0 });
    }
    return toc;
  }

  function renderToc() {
    ER.clear(els.tocList);
    state.tocItems = [];
    if (!state.toc.length) return;
    var fragment = doc.createDocumentFragment();
    for (var i = 0; i < state.toc.length; i++) {
      var entry = state.toc[i];
      var chapterIndex = entry.chapterIndex;
      if (chapterIndex === undefined || chapterIndex < 0 || chapterIndex >= state.chapters.length) continue;
      var li = doc.createElement('li');
      li.className = 'toc-item';
      li.setAttribute('aria-current', 'false');
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'toc-link';
      button.setAttribute('data-index', String(chapterIndex));
      button.setAttribute('aria-current', 'false');
      var level = Math.max(0, Math.min(3, safeNumber(entry.level, 0)));
      button.style.paddingLeft = (18 + level * 16) + 'px';
      button.appendChild(doc.createTextNode(entry.title || state.chapters[chapterIndex].title));
      button.addEventListener('click', (function (index) {
        return function () {
          closeToc();
          loadChapter(index, 0, true);
        };
      })(chapterIndex), false);
      li.appendChild(button);
      fragment.appendChild(li);
      state.tocItems.push(li);
    }
    els.tocList.appendChild(fragment);
    updateTocCurrent();
  }

  function updateTocCurrent() {
    if (!state.tocItems.length) return;
    var current = state.chapterIndex;
    for (var i = 0; i < state.tocItems.length; i++) {
      var li = state.tocItems[i];
      var button = li.getElementsByTagName('button')[0];
      var index = button ? Number(button.getAttribute('data-index')) : -1;
      var active = index === current;
      var value = active ? 'true' : 'false';
      if (li.getAttribute('aria-current') !== value) li.setAttribute('aria-current', value);
      if (button && button.getAttribute('aria-current') !== value) button.setAttribute('aria-current', value);
    }
  }

  function loadChapter(index, fraction, announceChange) {
    if (!state.chapters.length) return;
    index = ER.clamp(index, 0, state.chapters.length - 1);
    var chapter = state.chapters[index];
    if (!chapter) return;
    state.chapterIndex = index;
    state.pageIndex = 0;
    state.totalPages = 1;
    state.chapterFraction = ER.clamp(fraction || 0, 0, 1);
    els.pageClip.scrollLeft = 0;
    els.pageClip.scrollTop = 0;
    els.pageFlow.innerHTML = chapter.html + '<span class="page-end" aria-hidden="true">\u200b</span>';
    updateTocCurrent();
    updateLayoutMetrics();
    layoutPages(state.chapterFraction);
    setHidden(els.readerLoading, true);
    saveProgress();
  }

  function updateLayoutMetrics() {
    if (state.view !== 'reader') return;
    var top = els.readerBar.offsetHeight || 58;
    var bottom = els.readerFooter.offsetHeight || 68;
    els.pageViewport.style.top = top + 'px';
    els.pageViewport.style.bottom = bottom + 'px';
  }

  function applyReaderStyles() {
    els.pageFlow.style.fontSize = state.fontSize + 'px';
    els.pageFlow.style.lineHeight = String(state.lineHeight);
    els.pageViewport.style.paddingLeft = state.margin + 'px';
    els.pageViewport.style.paddingRight = state.margin + 'px';
    els.fontValue.textContent = state.fontSize + ' px';
    updateOptionState();
  }

  function updateOptionState() {
    var lineBtns = els.lineOptions.getElementsByTagName('button');
    for (var i = 0; i < lineBtns.length; i++) {
      lineBtns[i].setAttribute('aria-pressed', String(Number(lineBtns[i].getAttribute('data-line')) === state.lineHeight));
    }
    var marginBtns = els.marginOptions.getElementsByTagName('button');
    for (var j = 0; j < marginBtns.length; j++) {
      marginBtns[j].setAttribute('aria-pressed', String(Number(marginBtns[j].getAttribute('data-margin')) === state.margin));
    }
    var modeBtns = els.modeOptions.getElementsByTagName('button');
    for (var k = 0; k < modeBtns.length; k++) {
      var value = modeBtns[k].getAttribute('data-mode');
      modeBtns[k].setAttribute('aria-pressed', String(value === state.mode));
      if (value === 'page') {
        modeBtns[k].disabled = !state.columnsOk;
        modeBtns[k].setAttribute('aria-disabled', String(!state.columnsOk));
      }
    }
    if (els.fontDown) els.fontDown.disabled = state.fontSize <= 16;
    if (els.fontUp) els.fontUp.disabled = state.fontSize >= 32;
  }

  function supportsColumns() {
    var probe = doc.createElement('div');
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:120px;height:100px;' +
      'overflow:hidden;-webkit-column-width:120px;column-width:120px;' +
      '-webkit-column-gap:0;column-gap:0;-webkit-column-fill:auto;column-fill:auto;';
    probe.innerHTML = '<div style="height:600px;width:100%"></div>';
    doc.body.appendChild(probe);
    var ok = probe.scrollWidth > 200;
    doc.body.removeChild(probe);
    return ok;
  }

  function layoutPages(targetFraction) {
    if (!state.book || !state.chapters.length) return;
    if (state.view !== 'reader') return;

    var clip = els.pageClip;
    var flow = els.pageFlow;
    var width = clip.clientWidth;
    var height = clip.clientHeight;
    if (!width || !height) {
      global.setTimeout(function () { layoutPages(targetFraction); }, 80);
      return;
    }
    if (!state.columnsOk && state.mode === 'page') {
      state.mode = 'scroll';
      updateOptionState();
    }

    var fraction = targetFraction;
    if (fraction === undefined || fraction === null) fraction = getChapterFraction();
    fraction = ER.clamp(Number(fraction) || 0, 0, 1);
    state.pageWidth = width;

    if (state.mode === 'page') {
      flow.style.width = width + 'px';
      flow.style.height = height + 'px';
      flow.style.webkitColumnWidth = width + 'px';
      flow.style.columnWidth = width + 'px';
      flow.style.webkitColumnCount = 'auto';
      flow.style.columnCount = 'auto';
      flow.style.webkitColumnGap = '0px';
      flow.style.columnGap = '0px';
      flow.style.webkitColumnFill = 'auto';
      flow.style.columnFill = 'auto';
      flow.style.overflow = 'visible';
      clip.style.overflow = 'hidden';
      clip.style.overflowX = 'hidden';
      clip.style.overflowY = 'hidden';
      clip.scrollLeft = 0;
      clip.scrollTop = 0;

      /* force a reflow before measuring */
      var ignored = flow.offsetWidth;

      var scrollWidth = Math.max(flow.scrollWidth, clip.scrollWidth);
      var byScroll = Math.max(1, Math.round(scrollWidth / width));
      var total = byScroll;
      var sentinel = flow.lastChild;
      if (total <= 1 && sentinel && sentinel.offsetLeft > width * 0.5) {
        total = Math.floor(sentinel.offsetLeft / width) + 1;
      }
      state.totalPages = Math.max(1, total);
      if (state.totalPages === 1 && flow.scrollHeight > height * 1.4) {
        state.columnsOk = false;
        state.mode = 'scroll';
        updateOptionState();
        layoutPages(fraction);
        return;
      }
      state.pageIndex = ER.clamp(Math.round(fraction * (state.totalPages - 1)), 0, state.totalPages - 1);
      clip.scrollLeft = state.pageIndex * width;

      if (state.pageIndex > 0 && Math.abs(clip.scrollLeft - state.pageIndex * width) > 2) {
        /* The engine ignored horizontal column overflow; fall back to scroll. */
        state.columnsOk = false;
        state.mode = 'scroll';
        updateOptionState();
        state.pageIndex = 0;
        layoutPages(fraction);
        return;
      }
    } else {
      flow.style.width = width + 'px';
      flow.style.height = 'auto';
      flow.style.webkitColumnWidth = 'auto';
      flow.style.columnWidth = 'auto';
      flow.style.webkitColumnCount = 'auto';
      flow.style.columnCount = 'auto';
      flow.style.webkitColumnGap = 'normal';
      flow.style.columnGap = 'normal';
      flow.style.overflow = 'visible';
      clip.style.overflow = 'auto';
      clip.style.overflowX = 'hidden';
      clip.style.overflowY = 'auto';
      clip.style.webkitOverflowScrolling = 'touch';
      clip.scrollLeft = 0;
      var ignored2 = flow.offsetHeight;
      var max = Math.max(0, flow.scrollHeight - height);
      clip.scrollTop = Math.round(fraction * max);
      state.totalPages = 0;
      state.pageIndex = 0;
    }

    state.chapterFraction = getChapterFraction();
    updatePositionUI();
  }

  function getChapterFraction() {
    if (!state.chapters.length) return 0;
    if (state.mode === 'page') {
      if (state.totalPages <= 1) {
        return state.chapterIndex === state.chapters.length - 1 ? 1 : 0;
      }
      return ER.clamp(state.pageIndex / (state.totalPages - 1), 0, 1);
    }
    var clip = els.pageClip;
    var max = Math.max(0, els.pageFlow.scrollHeight - clip.clientHeight);
    if (max <= 0) return state.chapterIndex === state.chapters.length - 1 ? 1 : 0;
    return ER.clamp(clip.scrollTop / max, 0, 1);
  }

  function bookPercentValue(fraction) {
    if (!state.chapters.length) return 0;
    var chapter = state.chapters[state.chapterIndex];
    var chapterChars = chapter ? (chapter.chars || 0) : 0;
    var before = state.charsBefore[state.chapterIndex] || 0;
    var total = state.totalChars || 1;
    var value = Math.floor(((before + chapterChars * fraction) / total) * 100);
    if (state.chapterIndex === state.chapters.length - 1 && fraction >= 0.995) value = 100;
    return ER.clamp(value, 0, 100);
  }

  function updatePositionUI() {
    if (!state.book) return;
    var fraction = getChapterFraction();
    state.chapterFraction = fraction;
    if (state.mode === 'page') {
      els.pageInfo.textContent = (state.chapterIndex + 1) + '/' + state.chapters.length +
        ' · ' + (state.pageIndex + 1) + '/' + state.totalPages;
    } else {
      els.pageInfo.textContent = (state.chapterIndex + 1) + '/' + state.chapters.length +
        ' · ' + Math.round(fraction * 100) + '%';
    }
    var percent = bookPercentValue(fraction);
    var percentText = String(percent);
    if (percent === 0 && (state.chapterIndex > 0 || state.pageIndex > 0)) percentText = '<1';
    els.bookPercent.textContent = percentText + '%';
    updateTocCurrent();
    saveProgress();
  }

  function saveProgress() {
    if (!state.ready || !state.book || !state.meta) return;
    var fraction = getChapterFraction();
    var percent = bookPercentValue(fraction);
    var finished = state.chapterIndex === state.chapters.length - 1 && fraction >= 0.995;
    var progress = {
      chapterIndex: state.chapterIndex,
      pageFraction: fraction,
      scrollFraction: state.mode === 'scroll' ? fraction : undefined,
      percent: percent,
      finished: finished,
      updatedAt: new Date().getTime()
    };
    ER.store.saveProgress(state.meta.id, progress);
    if (state.signedIn && state.meta.remote) queueProgress(state.meta, progress);
    state.meta.progress = percent;
    state.meta.finished = finished;
    state.meta.lastReadAt = progress.updatedAt;
    state.chapterFraction = fraction;
  }

  function goPage(delta) {
    if (!state.book || !state.ready) return;
    if (state.mode === 'page') {
      var target = state.pageIndex + delta;
      if (target < 0) {
        if (state.chapterIndex > 0) {
          loadChapter(state.chapterIndex - 1, 1, true);
        }
        return;
      }
      if (target >= state.totalPages) {
        if (state.chapterIndex < state.chapters.length - 1) {
          loadChapter(state.chapterIndex + 1, 0, true);
        } else {
          saveProgress();
        }
        return;
      }
      state.pageIndex = target;
      els.pageClip.scrollLeft = state.pageIndex * state.pageWidth;
      updatePositionUI();
      return;
    }

    var clip = els.pageClip;
    var max = Math.max(0, els.pageFlow.scrollHeight - clip.clientHeight);
    var top = clip.scrollTop;
    if (delta < 0 && top <= 2) {
      if (state.chapterIndex > 0) {
        loadChapter(state.chapterIndex - 1, 1, true);
      }
      return;
    }
    if (delta > 0 && top >= max - 2) {
      if (state.chapterIndex < state.chapters.length - 1) {
        loadChapter(state.chapterIndex + 1, 0, true);
      } else {
        saveProgress();
      }
      return;
    }
    clip.scrollTop = ER.clamp(top + delta * clip.clientHeight * 0.92, 0, max);
    updatePositionUI();
  }

  function reflowPreserve() {
    if (!state.book || state.view !== 'reader') {
      applyReaderStyles();
      return;
    }
    var fraction = getChapterFraction();
    applyReaderStyles();
    updateLayoutMetrics();
    layoutPages(fraction);
  }

  /* ----------------------------------------------------------------- panels */

  function contains(parent, node) {
    var current = node;
    while (current) {
      if (current === parent) return true;
      current = current.parentNode;
    }
    return false;
  }

  function openToc() {
    if (!state.book) return;
    closeDisplay();
    state.tocOpen = true;
    state.lastFocus = doc.activeElement;
    setHidden(els.tocPanel, false);
    els.tocBtn.setAttribute('aria-expanded', 'true');
    global.setTimeout(function () {
      try { els.tocClose.focus(); } catch (e) { /* ignore */ }
      var current = null;
      for (var i = 0; i < state.tocItems.length; i++) {
        if (state.tocItems[i].getAttribute('aria-current') === 'true') { current = state.tocItems[i]; break; }
      }
      if (current && current.getBoundingClientRect) {
        var panelRect = els.tocPanel.getBoundingClientRect();
        var itemRect = current.getBoundingClientRect();
        if (itemRect.top < panelRect.top + 80 || itemRect.bottom > panelRect.bottom - 40) {
          els.tocPanel.scrollTop += itemRect.top - panelRect.top - 100;
        }
      }
    }, 0);
  }

  function closeToc() {
    if (!state.tocOpen) {
      setHidden(els.tocPanel, true);
      els.tocBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    state.tocOpen = false;
    setHidden(els.tocPanel, true);
    els.tocBtn.setAttribute('aria-expanded', 'false');
    if (state.lastFocus && state.lastFocus.focus) {
      try { state.lastFocus.focus(); } catch (e) { /* ignore */ }
    }
  }

  function openDisplay() {
    closeToc();
    state.displayOpen = true;
    state.lastFocus = doc.activeElement;
    updateOptionState();
    setHidden(els.panelBackdrop, false);
    setHidden(els.displayPanel, false);
    els.displayBtn.setAttribute('aria-expanded', 'true');
    global.setTimeout(function () { els.displayClose.focus(); }, 0);
  }

  function closeDisplay() {
    if (!state.displayOpen) {
      setHidden(els.displayPanel, true);
      setHidden(els.panelBackdrop, true);
      els.displayBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    state.displayOpen = false;
    setHidden(els.displayPanel, true);
    setHidden(els.panelBackdrop, true);
    els.displayBtn.setAttribute('aria-expanded', 'false');
    if (state.lastFocus && state.lastFocus.focus) {
      try { state.lastFocus.focus(); } catch (e) { /* ignore */ }
    }
  }

  function anyPanelOpen() {
    return state.tocOpen || state.displayOpen;
  }

  function trapPanelTab(event) {
    var panel = state.tocOpen ? els.tocPanel : els.displayPanel;
    if (!panel) return;
    var buttons = panel.getElementsByTagName('button');
    var focusable = [];
    for (var i = 0; i < buttons.length; i++) {
      if (!buttons[i].disabled && buttons[i].offsetParent !== null) focusable.push(buttons[i]);
    }
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    var active = doc.activeElement;
    if (event.shiftKey) {
      if (active === first || !contains(panel, active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !contains(panel, active)) {
      event.preventDefault();
      first.focus();
    }
  }

  /* -------------------------------------------------------------- supabase */

  function updateAuthUI() {
    if (!state.supabaseEnabled) {
      setHidden(els.authBtn, true);
      return;
    }
    setHidden(els.authBtn, false);
    els.authBtn.textContent = state.signedIn ? '账号' : '登录';
    setHidden(els.authForm, state.signedIn);
    setHidden(els.authSignedIn, !state.signedIn);
    if (els.authUser) els.authUser.textContent = state.userEmail || '';
  }

  function openAuth() {
    if (!state.supabaseEnabled) return;
    state.authOpen = true;
    updateAuthUI();
    setHidden(els.authPanel, false);
    setHidden(els.authBackdrop, false);
    global.setTimeout(function () {
      try {
        if (state.signedIn) els.authLogout.focus();
        else els.authEmail.focus();
      } catch (e) { /* ignore */ }
    }, 0);
  }

  function closeAuth() {
    if (!state.authOpen) {
      setHidden(els.authPanel, true);
      setHidden(els.authBackdrop, true);
      return;
    }
    state.authOpen = false;
    setHidden(els.authPanel, true);
    setHidden(els.authBackdrop, true);
    try { els.authBtn.focus(); } catch (e) { /* ignore */ }
  }

  function doLogin() {
    if (!state.supabaseEnabled) return;
    var email = ER.trim(els.authEmail.value);
    var password = els.authPassword.value;
    if (!email || !password) {
      setStatus('登录失败');
      return;
    }
    els.authLogin.disabled = true;
    els.authLogin.textContent = '登录中';
    ER.supabase.signIn(email, password, function (err, user) {
      els.authLogin.disabled = false;
      els.authLogin.textContent = '登录';
      if (err) {
        setStatus('登录失败');
        return;
      }
      state.signedIn = true;
      state.userEmail = user && user.email ? user.email : email;
      els.authPassword.value = '';
      updateAuthUI();
      closeAuth();
      setStatus('同步中…');
      syncRemote();
    });
  }

  function doLogout() {
    ER.supabase.signOut(function () { /* ignore */ });
    if (state.progressTimer) {
      global.clearTimeout(state.progressTimer);
      state.progressTimer = null;
    }
    state.flushingProgress = false;
    state.signedIn = false;
    state.userEmail = '';
    state.remoteProgress = {};
    state.progressQueue = {};
    updateAuthUI();
    closeAuth();
    setStatus('');
  }

  function parseTime(value) {
    var t = Date.parse(value);
    return isNaN(t) ? 0 : t;
  }

  function syncAuthState() {
    if (!ER.supabase.signedIn() && state.signedIn) {
      state.signedIn = false;
      state.userEmail = '';
      updateAuthUI();
    }
  }

  function remoteMeta(row) {
    return {
      id: row.id,
      remote: true,
      storagePath: row.storage_path,
      hash: row.hash,
      fingerprint: row.hash,
      title: row.title || '未命名图书',
      author: row.author || '未知作者',
      format: String(row.format || 'TXT').toUpperCase(),
      filename: row.filename || '',
      size: Number(row.size) || 0,
      chapterCount: Number(row.chapter_count) || 0,
      totalChars: Number(row.total_chars) || 0,
      importedAt: parseTime(row.created_at) || new Date().getTime()
    };
  }

  function mergeRemoteBooks(rows) {
    var byId = {};
    var hashes = {};
    var i;
    for (i = 0; i < rows.length; i++) {
      var meta = remoteMeta(rows[i]);
      byId[meta.id] = meta;
      hashes[meta.hash] = true;
    }

    var kept = [];
    for (i = 0; i < state.books.length; i++) {
      var book = state.books[i];
      if (book.remote && !byId[book.id]) {
        ER.store.deleteBook(book.id, function () { /* ignore */ });
        continue;
      }
      if (!book.remote && book.fingerprint && hashes[book.fingerprint]) {
        ER.store.deleteBook(book.id, function () { /* ignore */ });
        continue;
      }
      kept.push(book);
    }

    for (var id in byId) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) continue;
      var remote = byId[id];
      var found = false;
      for (i = 0; i < kept.length; i++) {
        if (kept[i].id === id) {
          kept[i] = remote;
          found = true;
          break;
        }
      }
      if (!found) kept.push(remote);
      ER.store.saveMeta(remote, function () { /* cache is best effort */ });
    }

    state.books = kept;
  }

  function mergeRemoteProgress(rows) {
    state.remoteProgress = {};
    if (!state.signedIn) return;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var book = null;
      for (var j = 0; j < state.books.length; j++) {
        if (state.books[j].id === row.book_id && state.books[j].remote) {
          book = state.books[j];
          break;
        }
      }
      if (!book) continue;
      var remotePercent = ER.clamp(Number(row.percent) || 0, 0, 100);
      var remoteTime = parseTime(row.updated_at);
      var mapped = {
        chapterIndex: Number(row.chapter_index) || 0,
        pageFraction: ER.clamp(Number(row.page_fraction) || 0, 0, 1),
        scrollFraction: row.scroll_fraction === null || row.scroll_fraction === undefined
          ? undefined : ER.clamp(Number(row.scroll_fraction) || 0, 0, 1),
        percent: remotePercent,
        finished: !!row.finished,
        updatedAt: remoteTime
      };
      state.remoteProgress[book.id] = mapped;
      var local = ER.store.getProgress(book.id);
      if (!local || remoteTime > (local.updatedAt || 0)) {
        ER.store.saveProgress(book.id, mapped);
      } else if ((local.updatedAt || 0) > remoteTime + 1500) {
        queueProgress(book, local);
      }
    }
  }

  function syncRemote() {
    if (!state.supabaseEnabled || !state.signedIn || state.syncing) return;
    state.syncing = true;
    setStatus('同步中…');
    ER.supabase.listBooks(function (bookErr, books) {
      if (bookErr) {
        state.syncing = false;
        if (!ER.supabase.signedIn()) {
          state.signedIn = false;
          updateAuthUI();
        }
        setStatus('同步失败');
        return;
      }
      mergeRemoteBooks(books || []);
      ER.supabase.listProgress(function (progressErr, progress) {
        state.syncing = false;
        if (!progressErr) mergeRemoteProgress(progress || []);
        if (progressErr && !ER.supabase.signedIn()) {
          state.signedIn = false;
          updateAuthUI();
        }
        renderLibrary();
        setStatus(progressErr ? '同步失败' : '');
        flushProgress();
      });
    });
  }

  function progressPayload(meta, progress) {
    var user = ER.supabase.user();
    if (!meta || !meta.remote || !user || !user.id) return null;
    return {
      user_id: user.id,
      book_id: meta.id,
      chapter_index: Number(progress.chapterIndex) || 0,
      page_fraction: Number(progress.pageFraction) || 0,
      scroll_fraction: progress.scrollFraction === undefined ? null : progress.scrollFraction,
      percent: ER.clamp(Number(progress.percent) || 0, 0, 100),
      finished: !!progress.finished,
      updated_at: new Date(progress.updatedAt || new Date().getTime()).toISOString()
    };
  }

  function queueProgress(meta, progress) {
    if (!state.signedIn || !meta || !meta.remote) return;
    var payload = progressPayload(meta, progress);
    if (!payload) return;
    state.progressQueue[meta.id] = payload;
    if (state.progressTimer) return;
    state.progressTimer = global.setTimeout(function () {
      state.progressTimer = null;
      flushProgress();
    }, 600);
  }

  function flushProgress() {
    if (!state.signedIn || state.flushingProgress) return;
    var ids = [];
    var id;
    for (id in state.progressQueue) {
      if (Object.prototype.hasOwnProperty.call(state.progressQueue, id)) ids.push(id);
    }
    if (!ids.length) return;
    state.flushingProgress = true;
    var pending = ids.length;
    var failed = false;
    function done() {
      pending--;
      if (pending > 0) return;
      state.flushingProgress = false;
      if (failed) {
        setStatus('同步失败');
        syncAuthState();
      } else if (!state.syncing) setStatus('');
      var more = false;
      for (var key in state.progressQueue) {
        if (Object.prototype.hasOwnProperty.call(state.progressQueue, key)) { more = true; break; }
      }
      if (more) {
        state.progressTimer = global.setTimeout(function () {
          state.progressTimer = null;
          flushProgress();
        }, 1500);
      }
    }
    for (var i = 0; i < ids.length; i++) {
      id = ids[i];
      (function (bookId, payload) {
        ER.supabase.saveProgress(payload, function (err) {
          if (err) failed = true;
          else delete state.progressQueue[bookId];
          done();
        });
      })(id, state.progressQueue[id]);
    }
  }

  function uploadToRemote(meta, content, bytes, filename, done) {
    var user = ER.supabase.user();
    if (!user || !user.id) {
      done(new Error('请先登录'));
      return;
    }
    var ext = ER.extensionOf(filename) || String(meta.format || 'txt').toLowerCase();
    ext = ext.replace(/[^a-z0-9]/gi, '') || 'txt';
    var hash = String(meta.fingerprint || ER.hashBytes(bytes)).replace(/[^a-z0-9]/gi, '');
    var storagePath = user.id + '/' + hash + '.' + ext;
    var mime = /^epub$/i.test(ext) ? 'application/epub+zip'
      : (/^txt$/i.test(ext) ? 'text/plain'
        : (/^mobi$|^prc$|^azw$/i.test(ext) ? 'application/x-mobipocket-ebook'
          : (/^html?$/i.test(ext) ? 'text/html'
            : (/^md$|^markdown$/i.test(ext) ? 'text/markdown' : 'application/octet-stream'))));
    setStatus('正在上传…');
    ER.supabase.uploadBook(storagePath, bytes, mime, function (uploadErr) {
      if (uploadErr) {
        setStatus('上传失败');
        syncAuthState();
        done(uploadErr);
        return;
      }
      ER.supabase.insertBook({
        user_id: user.id,
        hash: meta.fingerprint,
        title: meta.title,
        author: meta.author,
        format: meta.format,
        filename: filename,
        size: meta.size || bytes.length,
        chapter_count: meta.chapterCount,
        total_chars: meta.totalChars,
        storage_path: storagePath
      }, function (insertErr, row) {
        if (insertErr || !row) {
          if (!insertErr || insertErr.status !== 409) {
            ER.supabase.deleteFile(storagePath, function () { /* ignore */ });
          }
          setStatus('上传失败');
          syncAuthState();
          done(insertErr || new Error('无法保存图书信息'));
          return;
        }
        meta.id = row.id;
        meta.remote = true;
        meta.storagePath = storagePath;
        meta.filename = filename;
        meta.hash = row.hash;
        meta.fingerprint = row.hash;
        meta.importedAt = parseTime(row.created_at) || new Date().getTime();
        ER.store.saveBook(meta, content, function () {
          var exists = false;
          for (var i = 0; i < state.books.length; i++) {
            if (state.books[i].id === meta.id) { state.books[i] = meta; exists = true; break; }
          }
          if (!exists) state.books.push(meta);
          setStatus('');
          done(null, meta);
        });
      });
    });
  }

  function loadBookContent(meta, cb) {
    var oldProgress = ER.store.getProgress(meta.id);
    ER.store.loadContent(meta.id, function (err, content) {
      var hasContent = !err && content && content.chapters && content.chapters.length;
      var stale = hasContent && meta.remote && state.signedIn &&
        (content.v || 0) < (ER.CONTENT_VERSION || 1);
      if (hasContent && !stale) {
        cb(null, content);
        return;
      }
      if (!meta.remote) {
        cb(err || new Error('内容不存在'));
        return;
      }
      if (!state.signedIn) {
        cb(new Error('请先登录'));
        return;
      }
      setStatus('正在下载…');
      ER.supabase.downloadBook(meta.storagePath, function (downloadErr, bytes) {
        if (downloadErr) {
          setStatus('下载失败');
          syncAuthState();
          if (hasContent) {
            cb(null, content);
          } else {
            cb(downloadErr);
          }
          return;
        }
        var filename = meta.filename || (
          meta.title + '.' + String(meta.format || 'txt').toLowerCase().replace(/[^a-z0-9]/g, '')
        );
        var parsed;
        try {
          parsed = parseFile(filename, bytes);
        } catch (parseErr) {
          setStatus('下载失败');
          cb(parseErr);
          return;
        }
        var value = { chapters: parsed.chapters, toc: parsed.toc || [], v: ER.CONTENT_VERSION || 1 };
        meta.chapterCount = parsed.chapters.length;
        meta.totalChars = parsed.totalChars || 0;
        if (stale && oldProgress && oldProgress.percent !== undefined) {
          meta.reparsePercent = oldProgress.percent;
        }
        ER.store.saveBook(meta, value, function () {
          setStatus('');
          cb(null, value);
        });
      });
    });
  }

  function deleteRemoteBook(meta, cb) {
    if (!meta || !meta.remote) { cb(null); return; }
    if (!state.signedIn) { cb(new Error('请先登录')); return; }
    ER.supabase.deleteBookRow(meta.id, function (err) {
      if (err && err.status !== 404) { syncAuthState(); cb(err); return; }
      if (meta.storagePath) {
        ER.supabase.deleteFile(meta.storagePath, function () { cb(null); });
      } else {
        cb(null);
      }
    });
  }

  /* ----------------------------------------------------------------- import */

  function xhrGetJson(url, cb) {
    var xhr = global.XMLHttpRequest ? new global.XMLHttpRequest() : null;
    if (!xhr) { cb(new Error('浏览器不支持网络请求')); return; }
    xhr.open('GET', url, true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          cb(null, JSON.parse(xhr.responseText));
        } catch (e) {
          cb(e);
        }
      } else {
        cb(new Error('HTTP ' + xhr.status));
      }
    };
    xhr.onerror = function () { cb(new Error('网络错误')); };
    xhr.send(null);
  }

  /*
   * Load a binary file from the local server. Modern browsers use
   * responseType=arraybuffer; older WebKit falls back to a
   * "x-user-defined" text response and maps each character back to a byte.
   */
  function xhrGetBytes(url, cb) {
    var xhr = global.XMLHttpRequest ? new global.XMLHttpRequest() : null;
    if (!xhr) { cb(new Error('浏览器不支持网络请求')); return; }
    var finished = false;
    var fallbackTried = false;

    function finish(err, bytes) {
      if (finished) return;
      finished = true;
      cb(err, bytes);
    }

    function loadAsText() {
      if (fallbackTried) { finish(new Error('无法读取二进制文件')); return; }
      fallbackTried = true;
      var x2 = new global.XMLHttpRequest();
      x2.open('GET', url, true);
      try { x2.overrideMimeType('text/plain; charset=x-user-defined'); } catch (e) { /* ignore */ }
      x2.onreadystatechange = function () {
        if (x2.readyState !== 4) return;
        if (x2.status >= 200 && x2.status < 300) {
          var text = x2.responseText || '';
          var bytes = new Uint8Array(text.length);
          for (var i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xFF;
          finish(null, bytes);
        } else {
          finish(new Error('HTTP ' + x2.status));
        }
      };
      x2.onerror = function () { finish(new Error('网络错误')); };
      x2.send(null);
    }

    xhr.open('GET', url, true);
    try { xhr.responseType = 'arraybuffer'; } catch (e) { /* ignore */ }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        if (xhr.response instanceof ArrayBuffer) {
          finish(null, new Uint8Array(xhr.response));
        } else if (xhr.response && xhr.response.byteLength) {
          finish(null, new Uint8Array(xhr.response));
        } else {
          loadAsText();
        }
      } else {
        loadAsText();
      }
    };
    xhr.onerror = function () { loadAsText(); };
    xhr.send(null);
  }

  function loadServerLibrary() {
    if (state.serverLoading) return;
    if (!/^https?:$/i.test(global.location.protocol)) {
      setHidden(els.serverLibrary, true);
      return;
    }
    state.serverLoading = true;
    setHidden(els.serverLibrary, true);
    xhrGetJson('/api/books', function (err, data) {
      state.serverLoading = false;
      if (err || !data || !data.books) {
        state.serverLoaded = false;
        setHidden(els.serverLibrary, true);
        return;
      }
      state.serverLoaded = true;
      state.serverBooks = data.books;
      renderServerLibrary();
    });
  }

  function renderServerLibrary() {
    if (!state.serverLoaded) {
      setHidden(els.serverLibrary, true);
      return;
    }
    setHidden(els.serverLibrary, false);
    ER.clear(els.serverList);
    var fragment = doc.createDocumentFragment();
    for (var i = 0; i < state.serverBooks.length; i++) {
      var file = state.serverBooks[i];
      var imported = null;
      for (var j = 0; j < state.books.length; j++) {
        if (state.books[j].sourceName === file.name) { imported = state.books[j]; break; }
      }
      var li = doc.createElement('li');
      li.className = 'server-item';
      var info = doc.createElement('div');
      info.className = 'server-info';
      var title = doc.createElement('span');
      title.className = 'server-title';
      title.appendChild(doc.createTextNode(file.name.replace(/\.[^.]+$/, '')));
      info.appendChild(title);

      var action = doc.createElement('div');
      action.className = 'server-action';
      var button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = imported ? '已导入' : '导入';
      button.setAttribute('aria-label', (imported ? '已导入《' : '导入《') + title.textContent + '》到本机');
      if (imported) button.disabled = true;
      button.addEventListener('click', (function (entry, btn) {
        return function () { importServerFile(entry, btn); };
      })(file, button), false);
      action.appendChild(button);
      li.appendChild(info);
      li.appendChild(action);
      fragment.appendChild(li);
    }
    els.serverList.appendChild(fragment);
  }

  function importServerFile(file, button) {
    if (state.importing) return;
    state.importing = true;
    button.disabled = true;
    button.textContent = '读取中';
    xhrGetBytes(file.url, function (err, bytes) {
      if (err) {
        state.importing = false;
        button.disabled = false;
        button.textContent = '导入';
        setStatus('读取失败');
        return;
      }
      button.textContent = '解析中';
      global.setTimeout(function () {
        importBytes(file.name, bytes, bytes.length, { name: file.name, url: file.url }, function (result) {
          state.importing = false;
          if (result.status === 'error') {
            button.disabled = false;
            button.textContent = '导入';
            setStatus('导入失败');
          } else if (result.status === 'duplicate') {
            button.disabled = true;
            button.textContent = '已导入';
            setStatus('');
          } else {
            button.disabled = true;
            button.textContent = '已导入';
            setStatus(result.saveError ? '导入失败' : '');
          }
          renderLibrary();
          renderServerLibrary();
        });
      }, 40);
    });
  }

  function importBytes(name, bytes, size, source, done) {
    var book;
    try {
      book = parseFile(name, bytes);
    } catch (error) {
      done({ status: 'error', error: error });
      return;
    }
    if (!book || !book.chapters || !book.chapters.length) {
      done({ status: 'error', error: new Error('没有找到正文') });
      return;
    }
    var fingerprint = ER.hashBytes(bytes);
    for (var d = 0; d < state.books.length; d++) {
      if (state.books[d].fingerprint === fingerprint) {
        done({ status: 'duplicate', meta: state.books[d] });
        return;
      }
    }
    var meta = {
      id: ER.uid('b'),
      title: ER.cleanTitle(book.title, name),
      author: book.author || '未知作者',
      format: book.format || formatOfName(name) || 'TXT',
      encoding: book.encoding || '',
      chapterCount: book.chapters.length,
      totalChars: book.totalChars || 0,
      importedAt: new Date().getTime(),
      fingerprint: fingerprint,
      size: size,
      filename: name,
      sourceName: source && source.name ? source.name : undefined,
      sourceUrl: source && source.url ? source.url : undefined
    };
    var content = { chapters: book.chapters, toc: book.toc || [], v: ER.CONTENT_VERSION || 1 };

    if (state.supabaseEnabled && state.signedIn) {
      uploadToRemote(meta, content, bytes, name, function (uploadErr, remote) {
        if (uploadErr) {
          done({ status: 'error', error: uploadErr });
          return;
        }
        done({ status: 'added', meta: remote, saveError: null });
        renderServerLibrary();
      });
      return;
    }

    ER.store.saveBook(meta, content, function (saveErr) {
      state.books.push(meta);
      if (saveErr) state.storageWarned = true;
      done({ status: 'added', meta: meta, saveError: saveErr || null });
      renderServerLibrary();
    });
  }

  function formatOfName(name) {
    var ext = ER.extensionOf(name);
    if (ext === 'epub') return 'EPUB';
    if (ext === 'mobi' || ext === 'azw' || ext === 'prc') return 'MOBI';
    if (ext === 'azw3') return 'AZW3';
    if (ext === 'txt' || ext === 'text') return 'TXT';
    if (ext === 'md' || ext === 'markdown' || ext === 'mdown') return 'MD';
    if (ext === 'html' || ext === 'htm' || ext === 'xhtml') return 'HTML';
    return '';
  }

  function parseFile(name, bytes) {
    var format = formatOfName(name);
    if (format === 'EPUB') return ER.parseEpub(bytes, name);
    if (format === 'TXT' || format === 'MD') return ER.parsePlainText(bytes, name);
    if (format === 'MOBI') return ER.parseMobi(bytes, name);
    if (format === 'AZW3') throw new Error('AZW3/KF8 格式暂不支持，请先用 Calibre 转换为 EPUB');
    if (format === 'HTML') return ER.parseHtmlBook(bytes, name);
    throw new Error('暂不支持这种文件格式');
  }

  function handleFiles(fileList) {
    if (state.importing) return;
    var files = ER.toArray(fileList);
    if (!files.length) return;
    state.importing = true;
    resetDeleteArmed();
    var failed = [];
    var index = 0;
    var total = files.length;

    function next() {
      if (index >= total) {
        state.importing = false;
        renderLibrary();
        setStatus(failed.length ? '导入失败：' + failed[0].error : '');
        els.fileInput.value = '';
        return;
      }
      var file = files[index++];
      var format = formatOfName(file.name);

      if (!format) {
        failed.push({ name: file.name, error: '不支持的文件类型' });
        global.setTimeout(next, 30);
        return;
      }
      if (file.size > 64 * 1024 * 1024) {
        failed.push({ name: file.name, error: '文件超过 64MB' });
        global.setTimeout(next, 30);
        return;
      }
      if (typeof global.FileReader === 'undefined') {
        failed.push({ name: file.name, error: '浏览器不支持读取本地文件' });
        setStatus('导入失败');
        state.importing = false;
        return;
      }

      setStatus('正在读取…');
      var reader = new global.FileReader();
      reader.onerror = function () {
        failed.push({ name: file.name, error: '读取文件失败' });
        global.setTimeout(next, 30);
      };
      reader.onload = function () {
        var bytes = new Uint8Array(reader.result);
        setStatus('正在解析…');
        global.setTimeout(function () {
          importBytes(file.name, bytes, file.size, null, function (result) {
            if (result.status === 'error') {
              failed.push({ name: file.name, error: result.error.message || String(result.error) });
            } else if (result.status === 'added' && result.saveError) {
              failed.push({ name: file.name, error: '存储空间不足' });
            }
            global.setTimeout(next, 20);
          });
        }, 40);
      };
      reader.readAsArrayBuffer(file);
    }
    next();
  }

  /* ------------------------------------------------------------------ setup */

  function bindEvents() {
    els.importBtn.addEventListener('click', function () { els.fileInput.click(); }, false);
    els.fileInput.addEventListener('change', function () {
      handleFiles(els.fileInput.files);
    }, false);

    if (els.authBtn) {
      els.authBtn.addEventListener('click', function () {
        if (state.authOpen) closeAuth();
        else openAuth();
      }, false);
      els.authClose.addEventListener('click', closeAuth, false);
      els.authBackdrop.addEventListener('click', closeAuth, false);
      els.authLogout.addEventListener('click', doLogout, false);
      els.authForm.addEventListener('submit', function (event) {
        if (event.preventDefault) event.preventDefault();
        doLogin();
        return false;
      }, false);
    }

    var filterButtons = els.formatFilters.getElementsByTagName('button');
    for (var i = 0; i < filterButtons.length; i++) {
      filterButtons[i].addEventListener('click', (function (button) {
        return function () { handleFilter(button.getAttribute('data-filter')); };
      })(filterButtons[i]), false);
    }

    els.backBtn.addEventListener('click', showLibrary, false);
    els.prevPage.addEventListener('click', function () { goPage(-1); }, false);
    els.nextPage.addEventListener('click', function () { goPage(1); }, false);
    els.tocBtn.addEventListener('click', function () {
      if (state.tocOpen) closeToc();
      else openToc();
    }, false);
    els.tocClose.addEventListener('click', closeToc, false);
    els.displayBtn.addEventListener('click', function () {
      if (state.displayOpen) closeDisplay();
      else openDisplay();
    }, false);
    els.displayClose.addEventListener('click', closeDisplay, false);

    els.fontDown.addEventListener('click', function () { changeFont(-1); }, false);
    els.fontUp.addEventListener('click', function () { changeFont(1); }, false);
    els.resetSettings.addEventListener('click', resetSettings, false);
    if (els.serverRefresh) {
      els.serverRefresh.addEventListener('click', function () {
        state.serverLoaded = false;
        loadServerLibrary();
      }, false);
    }

    var lineBtns = els.lineOptions.getElementsByTagName('button');
    for (var l = 0; l < lineBtns.length; l++) {
      lineBtns[l].addEventListener('click', (function (button) {
        return function () {
          state.lineHeight = Number(button.getAttribute('data-line'));
          savePrefs();
          reflowPreserve();
        };
      })(lineBtns[l]), false);
    }
    var marginBtns = els.marginOptions.getElementsByTagName('button');
    for (var m = 0; m < marginBtns.length; m++) {
      marginBtns[m].addEventListener('click', (function (button) {
        return function () {
          state.margin = Number(button.getAttribute('data-margin'));
          savePrefs();
          reflowPreserve();
        };
      })(marginBtns[m]), false);
    }
    var modeBtns = els.modeOptions.getElementsByTagName('button');
    for (var n = 0; n < modeBtns.length; n++) {
      modeBtns[n].addEventListener('click', (function (button) {
        return function () {
          var mode = button.getAttribute('data-mode');
          if (mode === 'page' && !state.columnsOk) return;
          var fraction = getChapterFraction();
          state.mode = mode;
          savePrefs();
          applyReaderStyles();
          updateLayoutMetrics();
          layoutPages(fraction);
        };
      })(modeBtns[n]), false);
    }

    document.addEventListener('keydown', handleKeydown, false);
    document.addEventListener('click', handleDocumentClick, false);
    global.addEventListener('resize', scheduleResize, false);
    global.addEventListener('orientationchange', scheduleResize, false);
    global.addEventListener('online', function () { flushProgress(); }, false);
    global.addEventListener('beforeunload', function () { saveProgress(); }, false);
    document.addEventListener('visibilitychange', function () {
      if (doc.hidden) saveProgress();
    }, false);

    var touchStart = null;
    els.pageViewport.addEventListener('touchstart', function (event) {
      if (event.touches.length !== 1) { touchStart = null; return; }
      touchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY,
        time: new Date().getTime()
      };
    }, false);
    els.pageViewport.addEventListener('touchend', function (event) {
      if (!touchStart) return;
      var touch = event.changedTouches[0];
      if (!touch) { touchStart = null; return; }
      var dx = touch.clientX - touchStart.x;
      var dy = touch.clientY - touchStart.y;
      var elapsed = new Date().getTime() - touchStart.time;
      touchStart = null;
      if (elapsed < 700 && Math.abs(dx) > 60 && Math.abs(dy) < 60) {
        goPage(dx < 0 ? 1 : -1);
      }
    }, false);

    els.pageClip.addEventListener('scroll', function () {
      if (state.mode !== 'scroll' || !state.ready) return;
      if (state.scrollTimer) global.clearTimeout(state.scrollTimer);
      state.scrollTimer = global.setTimeout(function () {
        state.scrollTimer = null;
        updatePositionUI();
      }, 180);
    }, false);

    /* Drag and drop onto the library. */
    var dragDepth = 0;
    document.addEventListener('dragenter', function (event) {
      if (state.view !== 'library' || !event.dataTransfer) return;
      dragDepth++;
      addClass(doc.body, 'dragging');
      if (event.preventDefault) event.preventDefault();
    }, false);
    document.addEventListener('dragover', function (event) {
      if (state.view !== 'library' || !event.dataTransfer) return;
      if (event.preventDefault) event.preventDefault();
    }, false);
    document.addEventListener('dragleave', function () {
      if (state.view !== 'library') return;
      dragDepth--;
      if (dragDepth <= 0) {
        dragDepth = 0;
        removeClass(doc.body, 'dragging');
      }
    }, false);
    document.addEventListener('drop', function (event) {
      if (state.view !== 'library') return;
      dragDepth = 0;
      removeClass(doc.body, 'dragging');
      if (event.preventDefault) event.preventDefault();
      if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) {
        handleFiles(event.dataTransfer.files);
      }
    }, false);
  }

  function handleKeydown(event) {
    if (state.authOpen) {
      var authKey = event.key || '';
      var authCode = event.keyCode || 0;
      if (authKey === 'Escape' || authCode === 27) closeAuth();
      return;
    }
    if (state.view !== 'reader') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var key = event.key || '';
    var code = event.keyCode || 0;
    if (anyPanelOpen()) {
      if (key === 'Tab' || code === 9) {
        trapPanelTab(event);
        return;
      }
      if (key === 'Escape' || code === 27) {
        if (state.tocOpen) closeToc();
        if (state.displayOpen) closeDisplay();
      }
      return;
    }
    if (key === 'Escape' || code === 27) {
      showLibrary();
      return;
    }
    if (key === 'ArrowRight' || key === 'PageDown' || code === 39 || code === 34) {
      event.preventDefault();
      goPage(1);
      return;
    }
    if (key === 'ArrowLeft' || key === 'PageUp' || code === 37 || code === 33) {
      event.preventDefault();
      goPage(-1);
      return;
    }
    if (key === ' ' || key === 'Spacebar' || code === 32) {
      var tag = (event.target && event.target.tagName || '').toLowerCase();
      if (tag === 'button' || tag === 'a' || tag === 'input') return;
      event.preventDefault();
      goPage(1);
    }
  }

  function handleDocumentClick(event) {
    var target = event.target;
    if (state.authOpen && !contains(els.authPanel, target) && !contains(els.authBtn, target)) {
      closeAuth();
    }
    if (state.tocOpen && !contains(els.tocPanel, target) && !contains(els.tocBtn, target)) {
      closeToc();
    }
    if (state.displayOpen && !contains(els.displayPanel, target) && !contains(els.displayBtn, target)) {
      closeDisplay();
    }
  }

  function scheduleResize() {
    if (state.resizeTimer) global.clearTimeout(state.resizeTimer);
    state.resizeTimer = global.setTimeout(function () {
      state.resizeTimer = null;
      if (state.view === 'reader' && state.book) {
        var fraction = getChapterFraction();
        updateLayoutMetrics();
        layoutPages(fraction);
      }
    }, 180);
  }

  function changeFont(delta) {
    var next = ER.clamp(state.fontSize + delta, 16, 32);
    if (next === state.fontSize) return;
    state.fontSize = next;
    savePrefs();
    reflowPreserve();
  }

  function resetSettings() {
    state.fontSize = 20;
    state.lineHeight = 1.7;
    state.margin = 28;
    state.mode = state.columnsOk ? 'page' : 'scroll';
    savePrefs();
    applyReaderStyles();
    if (state.book) {
      updateLayoutMetrics();
      layoutPages(0);
    }
  }

  function savePrefs() {
    ER.store.savePrefs({
      fontSize: state.fontSize,
      lineHeight: state.lineHeight,
      margin: state.margin,
      mode: state.mode
    });
  }

  function cacheElements() {
    els.libraryView = $('libraryView');
    els.readerView = $('readerView');
    els.importBtn = $('importBtn');
    els.formatFilters = $('formatFilters');
    els.libraryStatus = $('libraryStatus');
    els.statusLine = $('statusLine');
    els.authBtn = $('authBtn');
    els.authPanel = $('authPanel');
    els.authBackdrop = $('authBackdrop');
    els.authClose = $('authClose');
    els.authForm = $('authForm');
    els.authEmail = $('authEmail');
    els.authPassword = $('authPassword');
    els.authLogin = $('authLogin');
    els.authUser = $('authUser');
    els.authSignedIn = $('authSignedIn');
    els.authLogout = $('authLogout');
    els.bookList = $('bookList');
    els.serverLibrary = $('serverLibrary');
    els.serverList = $('serverList');
    els.serverRefresh = $('serverRefresh');
    els.fileInput = $('fileInput');
    els.readerBar = $('readerBar');
    els.backBtn = $('backBtn');
    els.tocBtn = $('tocBtn');
    els.displayBtn = $('displayBtn');
    els.pageViewport = $('pageViewport');
    els.pageClip = $('pageClip');
    els.pageFlow = $('pageFlow');
    els.readerLoading = $('readerLoading');
    els.readerFooter = $('readerFooter');
    els.prevPage = $('prevPage');
    els.nextPage = $('nextPage');
    els.pageInfo = $('pageInfo');
    els.bookPercent = $('bookPercent');
    els.tocPanel = $('tocPanel');
    els.tocClose = $('tocClose');
    els.tocList = $('tocList');
    els.displayPanel = $('displayPanel');
    els.displayClose = $('displayClose');
    els.fontDown = $('fontDown');
    els.fontUp = $('fontUp');
    els.fontValue = $('fontValue');
    els.lineOptions = $('lineOptions');
    els.marginOptions = $('marginOptions');
    els.modeOptions = $('modeOptions');
    els.resetSettings = $('resetSettings');
    els.panelBackdrop = $('panelBackdrop');
    els.liveRegion = $('liveRegion');
  }

  function init() {
    cacheElements();
    bindEvents();

    ER.store.init(function (info) {
      state.storage = info;

      var prefs = ER.store.loadPrefs();
      state.fontSize = prefs.fontSize;
      state.lineHeight = prefs.lineHeight;
      state.margin = prefs.margin;
      state.mode = prefs.mode;
      state.columnsOk = supportsColumns();
      if (state.mode === 'page' && !state.columnsOk) state.mode = 'scroll';
      applyReaderStyles();

      state.supabaseEnabled = ER.supabase.enabled;
      if (state.supabaseEnabled) {
        state.signedIn = ER.supabase.signedIn();
        state.userEmail = state.signedIn ? ER.supabase.email() : '';
      }
      updateAuthUI();

      loadLibrary(function () {
        if (state.signedIn) syncRemote();
      });
      loadServerLibrary();
    });
  }

  global.onerror = function () {
    try {
      if (els.libraryStatus) setStatus('页面异常');
    } catch (e) { /* ignore */ }
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', init, false);
  } else {
    global.setTimeout(init, 0);
  }
})(window);
