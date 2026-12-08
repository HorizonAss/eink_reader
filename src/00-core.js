/*
 * 墨读 Ink Reader — shared helpers.
 * ES5 only: this file must run in the Kindle experimental browser as well
 * as current iOS Safari / Chrome.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};
  ER.version = '1.0.0';

  ER.$ = function (id) {
    return document.getElementById(id);
  };

  ER.on = function (el, type, fn) {
    if (el) el.addEventListener(type, fn, false);
  };

  ER.el = function (tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.appendChild(document.createTextNode(String(text)));
    return node;
  };

  ER.clear = function (node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  };

  ER.escapeHtml = function (text) {
    return String(text === undefined || text === null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  ER.textOf = function (node) {
    if (!node) return '';
    return (node.textContent !== undefined ? node.textContent : node.innerText) || '';
  };

  ER.trim = function (text) {
    return String(text || '').replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '');
  };

  ER.collapseSpace = function (text) {
    return String(text || '').replace(/[\s\u00a0]+/g, ' ');
  };

  ER.clamp = function (value, min, max) {
    return value < min ? min : (value > max ? max : value);
  };

  ER.formatWords = function (count) {
    count = Number(count) || 0;
    if (count >= 10000) {
      var wan = count / 10000;
      var digits = wan >= 100 ? 0 : 1;
      return wan.toFixed(digits) + ' 万字';
    }
    return count + ' 字';
  };

  ER.formatSize = function (bytes) {
    bytes = Number(bytes) || 0;
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
    return bytes + ' B';
  };

  ER.pad2 = function (n) {
    return n < 10 ? '0' + n : String(n);
  };

  ER.formatDate = function (value, withTime) {
    var d;
    if (value instanceof Date) d = value;
    else if (typeof value === 'number') d = new Date(value);
    else if (value) d = new Date(value);
    else d = new Date();
    if (isNaN(d.getTime())) return '';
    var text = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    if (withTime) text += ' ' + ER.pad2(d.getHours()) + ':' + ER.pad2(d.getMinutes());
    return text;
  };

  ER.todayLabel = function () {
    var d = new Date();
    var week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · 星期' + week;
  };

  ER.uid = function (prefix) {
    return (prefix || 'b') + '_' + new Date().getTime().toString(36) +
      '_' + Math.floor(Math.random() * 0x100000).toString(36);
  };

  ER.toArray = function (list) {
    var out = [];
    if (!list) return out;
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    return out;
  };

  /* Fast, non-cryptographic content fingerprint used only for de-duplication. */
  ER.hashBytes = function (bytes) {
    var h = 5381;
    var len = bytes.length;
    for (var i = 0; i < len; i++) {
      h = ((h << 5) + h + bytes[i]) | 0;
    }
    h = (h ^ len) | 0;
    return (h >>> 0).toString(16) + '-' + len.toString(16);
  };

  ER.bytesToBase64 = function (bytes) {
    var i, chunk, binary = '';
    var step = 0x2000;
    for (i = 0; i < bytes.length; i += step) {
      var end = Math.min(i + step, bytes.length);
      var codes = [];
      for (var j = i; j < end; j++) codes.push(bytes[j]);
      chunk = codes;
      binary += String.fromCharCode.apply(null, chunk);
    }
    if (typeof btoa === 'function') return btoa(binary);
    /* Minimal fallback for very old engines without btoa. */
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var out = '';
    for (i = 0; i < bytes.length; i += 3) {
      var b1 = bytes[i], b2 = i + 1 < bytes.length ? bytes[i + 1] : 0, b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += chars.charAt(b1 >> 2);
      out += chars.charAt(((b1 & 3) << 4) | (b2 >> 4));
      out += i + 1 < bytes.length ? chars.charAt(((b2 & 15) << 2) | (b3 >> 6)) : '=';
      out += i + 2 < bytes.length ? chars.charAt(b3 & 63) : '=';
    }
    return out;
  };

  ER.dataUrl = function (mime, bytes) {
    return 'data:' + mime + ';base64,' + ER.bytesToBase64(bytes);
  };

  ER.mimeFromName = function (name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    var ext = m ? m[1].toLowerCase() : '';
    var map = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
      webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif'
    };
    return map[ext] || 'application/octet-stream';
  };

  ER.mimeFromBytes = function (bytes) {
    if (!bytes || bytes.length < 4) return '';
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return 'image/png';
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes.length > 11 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
      return 'image/webp';
    }
    if (bytes[0] === 0x42 && bytes[1] === 0x4D) return 'image/bmp';
    /* SVG is text; look for an <svg root in the first few KB. */
    var head = '';
    var n = Math.min(bytes.length, 2048);
    for (var i = 0; i < n; i++) head += String.fromCharCode(bytes[i]);
    if (/<svg[\s>]/i.test(head)) return 'image/svg+xml';
    return '';
  };

  ER.byteLengthOf = function (text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
      else n += 3;
    }
    return n;
  };

  ER.endsWith = function (text, suffix) {
    return text.length >= suffix.length && text.substring(text.length - suffix.length) === suffix;
  };

  ER.extensionOf = function (name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  };
})(window);
