/*
 * Local persistence.
 * Preferred: IndexedDB (books + content). Fallback: localStorage for small
 * libraries. Last resort: memory for the current session only.
 * Progress and display preferences always use localStorage when available.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};
  var PREFIX = 'inkreader.v1.';
  var DB_NAME = 'inkreader';
  var DB_VERSION = 1;

  var mode = 'memory';
  var db = null;
  var storageOk = false;
  var memMetas = [];
  var memContents = {};
  var memProgress = {};
  var initDone = false;
  var initCallbacks = [];
  var lastInfo = null;

  function rememberMeta(meta) {
    for (var i = 0; i < memMetas.length; i++) {
      if (memMetas[i].id === meta.id) {
        memMetas[i] = meta;
        return;
      }
    }
    memMetas.push(meta);
  }

  function hasLocalStorage() {
    try {
      var key = PREFIX + 'probe';
      global.localStorage.setItem(key, '1');
      global.localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  function queryParam(name) {
    var m = new RegExp('[?&]' + name + '=([^&]*)').exec(global.location.search || '');
    return m ? decodeURIComponent(m[1]) : '';
  }

  function getIndexedDB() {
    return global.indexedDB || global.webkitIndexedDB || global.mozIndexedDB || null;
  }

  function finishInit() {
    var info = lastInfo;
    if (!info) {
      info = {
        mode: mode,
        persistent: mode === 'idb' || mode === 'local',
        label: mode === 'idb' ? '本机保存' : (mode === 'local' ? '浏览器存储' : '仅本次会话')
      };
      lastInfo = info;
    }
    if (initDone) return;
    initDone = true;
    var list = initCallbacks;
    initCallbacks = [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](info); } catch (e) { /* ignore */ }
    }
  }

  function fallbackInit() {
    if (initDone) return;
    mode = storageOk ? 'local' : 'memory';
    finishInit();
  }

  ER.store = {
    init: function (cb) {
      if (initDone) {
        if (typeof cb === 'function') {
          try { cb(lastInfo); } catch (e) { /* ignore */ }
        }
        return;
      }
      if (typeof cb === 'function') initCallbacks.push(cb);
      storageOk = hasLocalStorage();
      var forced = queryParam('storage');
      if (forced === 'local') { mode = storageOk ? 'local' : 'memory'; finishInit(); return; }
      if (forced === 'memory') { mode = 'memory'; finishInit(); return; }
      var idb = getIndexedDB();
      if (!idb) { fallbackInit(); return; }

      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          mode = storageOk ? 'local' : 'memory';
          finishInit();
        }
      }, 2200);

      var request;
      try {
        request = idb.open(DB_NAME, DB_VERSION);
      } catch (e) {
        clearTimeout(timer);
        fallbackInit();
        return;
      }
      request.onupgradeneeded = function (event) {
        var database = event.target.result;
        if (!database.objectStoreNames.contains('meta')) {
          database.createObjectStore('meta', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('content')) {
          database.createObjectStore('content', { keyPath: 'id' });
        }
      };
      request.onsuccess = function () {
        if (settled) {
          try { request.result.close(); } catch (e) { /* ignore */ }
          return;
        }
        settled = true;
        clearTimeout(timer);
        db = request.result;
        mode = 'idb';
        finishInit();
      };
      request.onerror = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fallbackInit();
      };
      request.onblocked = function () {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fallbackInit();
      };
    },

    mode: function () { return mode; },

    loadMeta: function (cb) {
      if (mode === 'memory') {
        cb(null, memMetas.slice());
        return;
      }
      if (mode === 'local') {
        try {
          var raw = global.localStorage.getItem(PREFIX + 'index');
          var list = raw ? JSON.parse(raw) : [];
          if (!list || typeof list.length !== 'number') list = [];
          memMetas = list.slice();
          cb(null, list);
        } catch (e) {
          cb(e, []);
        }
        return;
      }
      var out = [];
      try {
        var tx = db.transaction('meta', 'readonly');
        var store = tx.objectStore('meta');
        var req = store.openCursor();
        req.onsuccess = function (event) {
          var cursor = event.target.result;
          if (cursor) {
            out.push(cursor.value);
            cursor.continue();
          }
        };
        tx.oncomplete = function () {
          memMetas = out.slice();
          cb(null, out);
        };
        tx.onerror = function () { cb(tx.error || new Error('无法读取书库'), []); };
      } catch (e) {
        cb(e, []);
      }
    },

    saveBook: function (meta, content, cb) {
      rememberMeta(meta);
      memContents[meta.id] = content;

      if (mode === 'memory') {
        cb(null, { persisted: false });
        return;
      }
      if (mode === 'local') {
        try {
          global.localStorage.setItem(PREFIX + 'content.' + meta.id, JSON.stringify(content));
          var list = [];
          for (var j = 0; j < memMetas.length; j++) list.push(memMetas[j]);
          global.localStorage.setItem(PREFIX + 'index', JSON.stringify(list));
          cb(null, { persisted: true });
        } catch (e) {
          cb(e, { persisted: false });
        }
        return;
      }
      try {
        var tx = db.transaction(['meta', 'content'], 'readwrite');
        var finished = false;
        var finish = function (err, info) {
          if (finished) return;
          finished = true;
          cb(err, info);
        };
        tx.objectStore('meta').put(meta);
        tx.objectStore('content').put({ id: meta.id, chapters: content.chapters, toc: content.toc });
        tx.oncomplete = function () { finish(null, { persisted: true }); };
        tx.onerror = function () { finish(tx.error || new Error('无法保存图书'), { persisted: false }); };
        tx.onabort = function () { finish(tx.error || new Error('保存图书被中止'), { persisted: false }); };
      } catch (e) {
        cb(e, { persisted: false });
      }
    },

    saveMeta: function (meta, cb) {
      rememberMeta(meta);

      if (mode === 'memory') {
        cb(null, { persisted: false });
        return;
      }
      if (mode === 'local') {
        try {
          var list = [];
          for (var j = 0; j < memMetas.length; j++) list.push(memMetas[j]);
          global.localStorage.setItem(PREFIX + 'index', JSON.stringify(list));
          cb(null, { persisted: true });
        } catch (e) {
          cb(e, { persisted: false });
        }
        return;
      }
      try {
        var tx = db.transaction('meta', 'readwrite');
        var finished = false;
        var finish = function (err, info) {
          if (finished) return;
          finished = true;
          cb(err, info);
        };
        tx.objectStore('meta').put(meta);
        tx.oncomplete = function () { finish(null, { persisted: true }); };
        tx.onerror = function () { finish(tx.error || new Error('无法保存图书信息'), { persisted: false }); };
        tx.onabort = function () { finish(tx.error || new Error('保存图书信息被中止'), { persisted: false }); };
      } catch (e) {
        cb(e, { persisted: false });
      }
    },

    loadContent: function (id, cb) {
      if (memContents[id]) {
        cb(null, memContents[id]);
        return;
      }
      if (mode === 'memory') {
        cb(new Error('内容不在内存中'));
        return;
      }
      if (mode === 'local') {
        try {
          var raw = global.localStorage.getItem(PREFIX + 'content.' + id);
          if (!raw) { cb(new Error('未找到图书内容')); return; }
          var value = JSON.parse(raw);
          memContents[id] = value;
          cb(null, value);
        } catch (e) {
          cb(e);
        }
        return;
      }
      try {
        var req = db.transaction('content', 'readonly').objectStore('content').get(id);
        req.onsuccess = function () {
          if (!req.result) { cb(new Error('未找到图书内容')); return; }
          memContents[id] = req.result;
          cb(null, req.result);
        };
        req.onerror = function () { cb(req.error || new Error('无法读取图书内容')); };
      } catch (e) {
        cb(e);
      }
    },

    deleteBook: function (id, cb) {
      for (var i = 0; i < memMetas.length; i++) {
        if (memMetas[i].id === id) { memMetas.splice(i, 1); break; }
      }
      delete memContents[id];
      delete memProgress[id];
      try {
        global.localStorage.removeItem(PREFIX + 'progress.' + id);
        global.localStorage.removeItem(PREFIX + 'content.' + id);
      } catch (e) { /* ignore */ }

      if (mode === 'memory') { cb(null); return; }
      if (mode === 'local') {
        try {
          var list = [];
          for (var j = 0; j < memMetas.length; j++) list.push(memMetas[j]);
          global.localStorage.setItem(PREFIX + 'index', JSON.stringify(list));
          cb(null);
        } catch (e) {
          cb(e);
        }
        return;
      }
      try {
        var tx = db.transaction(['meta', 'content'], 'readwrite');
        var finished = false;
        var finish = function (err) {
          if (finished) return;
          finished = true;
          cb(err);
        };
        tx.objectStore('meta').delete(id);
        tx.objectStore('content').delete(id);
        tx.oncomplete = function () { finish(null); };
        tx.onerror = function () { finish(tx.error || new Error('无法删除图书')); };
        tx.onabort = function () { finish(tx.error || new Error('删除图书被中止')); };
      } catch (e) {
        cb(e);
      }
    },

    getProgress: function (id) {
      if (memProgress[id]) return memProgress[id];
      if (!storageOk) return null;
      try {
        var raw = global.localStorage.getItem(PREFIX + 'progress.' + id);
        if (!raw) return null;
        var value = JSON.parse(raw);
        memProgress[id] = value;
        return value;
      } catch (e) {
        return null;
      }
    },

    saveProgress: function (id, value) {
      memProgress[id] = value;
      if (!storageOk) return false;
      try {
        global.localStorage.setItem(PREFIX + 'progress.' + id, JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    },

    clearProgress: function (id) {
      delete memProgress[id];
      if (!storageOk) return;
      try { global.localStorage.removeItem(PREFIX + 'progress.' + id); } catch (e) { /* ignore */ }
    },

    loadPrefs: function () {
      var defaults = { fontSize: 20, lineHeight: 1.7, margin: 28, mode: 'page' };
      if (!storageOk) return defaults;
      try {
        var raw = global.localStorage.getItem(PREFIX + 'prefs');
        if (!raw) return defaults;
        var value = JSON.parse(raw);
        if (!value || typeof value !== 'object') return defaults;
        var size = Number(value.fontSize);
        if (size >= 16 && size <= 32) defaults.fontSize = Math.round(size);
        var lh = Number(value.lineHeight);
        if (lh === 1.5 || lh === 1.7 || lh === 1.9) defaults.lineHeight = lh;
        var margin = Number(value.margin);
        if (margin === 16 || margin === 28 || margin === 44) defaults.margin = margin;
        if (value.mode === 'page' || value.mode === 'scroll') defaults.mode = value.mode;
      } catch (e) { /* defaults */ }
      return defaults;
    },

    savePrefs: function (prefs) {
      if (!storageOk) return;
      try { global.localStorage.setItem(PREFIX + 'prefs', JSON.stringify(prefs)); } catch (e) { /* ignore */ }
    }
  };
})(window);
