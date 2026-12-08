/*
 * Supabase (Postgres + Storage + Auth) adapter.
 * Uses plain XMLHttpRequest so the reader stays ES5-compatible and can run in
 * the Kindle browser without loading a modern SDK.
 *
 * Configure src/65-supabase-config.js. The anon key is public and safe to
 * ship; NEVER put a service_role key in this file or in the built HTML.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};
  var cfg = global.INK_SUPABASE || {};
  var base = String(cfg.url || '').replace(/\/+$/, '');
  var anonKey = String(cfg.anonKey || '');
  var bucket = String(cfg.bucket || 'books');
  var enabled = !!(base && anonKey &&
    base.indexOf('YOUR') < 0 && anonKey.indexOf('YOUR') < 0);
  var SESSION_KEY = 'inkreader.v1.supabase.session';
  var session = null;
  var refreshing = false;
  var refreshWaiters = [];

  function now() { return new Date().getTime(); }

  function loadSession() {
    try {
      var raw = global.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var value = JSON.parse(raw);
      return value && value.access_token ? value : null;
    } catch (e) {
      return null;
    }
  }

  function saveSession(value) {
    session = value;
    try {
      if (value) global.localStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else global.localStorage.removeItem(SESSION_KEY);
    } catch (e) { /* ignore */ }
  }

  function parseError(xhr) {
    var message = 'HTTP ' + xhr.status;
    try {
      var body = JSON.parse(xhr.responseText);
      message = body.msg || body.message || body.error_description || body.error || message;
    } catch (e) {
      try {
        if (xhr.responseText) message = String(xhr.responseText).substring(0, 200);
      } catch (e2) { /* arraybuffer responses are opaque here */ }
    }
    var error = new Error(message);
    error.status = xhr.status;
    return error;
  }

  function encodePath(path) {
    var parts = String(path || '').split('/');
    for (var i = 0; i < parts.length; i++) parts[i] = encodeURIComponent(parts[i]);
    return parts.join('/');
  }

  function applySession(data) {
    if (!data || !data.access_token) throw new Error('登录响应无效');
    var expiresIn = Number(data.expires_in) || 3600;
    var user = data.user || (session && session.user) || null;
    var value = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || (session && session.refresh_token) || '',
      expires_at: now() + expiresIn * 1000,
      user: user
    };
    saveSession(value);
    return value;
  }

  function drainRefresh(err) {
    refreshing = false;
    var waiters = refreshWaiters;
    refreshWaiters = [];
    for (var i = 0; i < waiters.length; i++) {
      try { waiters[i](err, err ? null : session.access_token); } catch (e) { /* ignore */ }
    }
  }

  function refreshToken(cb) {
    if (!session || !session.refresh_token) {
      saveSession(null);
      cb(new Error('登录已过期'));
      return;
    }
    if (refreshing) {
      refreshWaiters.push(cb);
      return;
    }
    refreshing = true;
    sendRaw('POST', '/auth/v1/token?grant_type=refresh_token', {
      json: { refresh_token: session.refresh_token },
      auth: false
    }, function (err, data) {
      if (err) {
        saveSession(null);
        drainRefresh(err);
        return;
      }
      try {
        applySession(data);
        drainRefresh(null);
      } catch (e) {
        saveSession(null);
        drainRefresh(e);
      }
    });
  }

  function ensureToken(cb) {
    if (!session || !session.access_token) {
      cb(new Error('请先登录'));
      return;
    }
    if (!session.expires_at || session.expires_at > now() + 60000) {
      cb(null, session.access_token);
      return;
    }
    refreshToken(cb);
  }

  function sendRaw(method, path, opts, cb) {
    opts = opts || {};
    var xhr = new global.XMLHttpRequest();
    if (!xhr) { cb(new Error('浏览器不支持网络请求')); return; }
    var url = base + path;
    var body = null;
    var contentType = null;

    if (opts.json) {
      body = JSON.stringify(opts.json);
      contentType = 'application/json';
    } else if (opts.bytes) {
      body = opts.bytes;
      contentType = opts.contentType || 'application/octet-stream';
    }

    function run(token, retried) {
      try {
        xhr.open(method, url, true);
      } catch (e) {
        cb(e);
        return;
      }
      if (opts.binary) {
        try { xhr.responseType = 'arraybuffer'; } catch (e) { /* ignore */ }
      }
      xhr.setRequestHeader('apikey', anonKey);
      xhr.setRequestHeader('Accept', 'application/json');
      if (token) xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      if (contentType) xhr.setRequestHeader('Content-Type', contentType);
      if (opts.prefer) xhr.setRequestHeader('Prefer', opts.prefer);
      if (opts.headers) {
        for (var name in opts.headers) {
          if (Object.prototype.hasOwnProperty.call(opts.headers, name)) {
            xhr.setRequestHeader(name, opts.headers[name]);
          }
        }
      }
      xhr.timeout = opts.timeout || 120000;
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        if (xhr.status >= 200 && xhr.status < 300) {
          if (opts.binary) {
            var bytes = null;
            try {
              if (xhr.response instanceof ArrayBuffer) {
                bytes = new Uint8Array(xhr.response);
              } else if (xhr.response && xhr.response.byteLength) {
                bytes = new Uint8Array(xhr.response);
              } else if (xhr.responseText) {
                bytes = new Uint8Array(xhr.responseText.length);
                for (var i = 0; i < xhr.responseText.length; i++) {
                  bytes[i] = xhr.responseText.charCodeAt(i) & 0xFF;
                }
              }
            } catch (e) { bytes = null; }
            if (!bytes) cb(new Error('文件下载失败'));
            else cb(null, bytes);
            return;
          }
          var text = xhr.responseText || '';
          if (!text) { cb(null, null); return; }
          try { cb(null, JSON.parse(text)); }
          catch (e) { cb(e); }
          return;
        }
        if (xhr.status === 401 && token && !retried &&
            opts.auth !== false && session && session.refresh_token) {
          refreshToken(function (refreshErr) {
            if (refreshErr) cb(parseError(xhr));
            else run(session.access_token, true);
          });
          return;
        }
        cb(parseError(xhr));
      };
      xhr.onerror = function () { cb(new Error('网络错误')); };
      xhr.ontimeout = function () { cb(new Error('网络超时')); };
      xhr.send(body);
    }

    if (opts.auth === false) run(null, false);
    else ensureToken(function (err, token) {
      if (err) cb(err);
      else run(token, false);
    });
  }

  ER.supabase = {
    enabled: enabled,
    bucket: bucket,

    signedIn: function () {
      return !!(session && session.access_token);
    },

    user: function () {
      return session && session.user ? session.user : null;
    },

    email: function () {
      var user = this.user();
      return user ? (user.email || '') : '';
    },

    signIn: function (email, password, cb) {
      sendRaw('POST', '/auth/v1/token?grant_type=password', {
        auth: false,
        json: { email: email, password: password }
      }, function (err, data) {
        if (err) { cb(err); return; }
        try {
          applySession(data);
          cb(null, session.user);
        } catch (e) { cb(e); }
      });
    },

    signOut: function (cb) {
      var token = session && session.access_token;
      saveSession(null);
      if (!token) { if (cb) cb(null); return; }
      sendRaw('POST', '/auth/v1/logout', { auth: false }, function () {
        if (cb) cb(null);
      });
    },

    listBooks: function (cb) {
      sendRaw('GET', '/rest/v1/books?select=*&order=created_at.desc', {}, cb);
    },

    listProgress: function (cb) {
      sendRaw('GET', '/rest/v1/progress?select=*', {}, cb);
    },

    insertBook: function (fields, cb) {
      sendRaw('POST', '/rest/v1/books', {
        json: fields,
        prefer: 'return=representation'
      }, function (err, data) {
        if (err) { cb(err); return; }
        cb(null, data && data.length ? data[0] : null);
      });
    },

    deleteBookRow: function (id, cb) {
      sendRaw('DELETE', '/rest/v1/books?id=eq.' + encodeURIComponent(id), {}, cb);
    },

    saveProgress: function (payload, cb) {
      sendRaw('POST', '/rest/v1/progress?on_conflict=user_id,book_id', {
        json: payload,
        prefer: 'resolution=merge-duplicates,return=minimal'
      }, cb);
    },

    uploadBook: function (path, bytes, contentType, cb) {
      sendRaw('POST', '/storage/v1/object/' + encodeURIComponent(bucket) + '/' + encodePath(path), {
        bytes: bytes,
        contentType: contentType || 'application/octet-stream',
        headers: { 'x-upsert': 'true' },
        timeout: 180000
      }, cb);
    },

    downloadBook: function (path, cb) {
      sendRaw('GET', '/storage/v1/object/' + encodeURIComponent(bucket) + '/' + encodePath(path), {
        binary: true,
        timeout: 180000
      }, cb);
    },

    deleteFile: function (path, cb) {
      sendRaw('DELETE', '/storage/v1/object/' + encodeURIComponent(bucket), {
        json: { prefixes: [path] }
      }, cb);
    }
  };

  session = loadSession();
})(window);
