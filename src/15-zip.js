/*
 * Minimal ZIP reader for EPUB / DOCX containers.
 * Supports stored and DEFLATE entries, UTF-8 names, and lazy inflation.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

  function u16(b, o) {
    return b[o] | (b[o + 1] << 8);
  }

  function u32(b, o) {
    return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  }

  function decodeName(bytes, utf8Flag) {
    var decoded;
    if (utf8Flag) {
      decoded = ER.decodeUtf8(bytes).text;
    } else {
      var ascii = true;
      for (var i = 0; i < bytes.length; i++) {
        if (bytes[i] >= 0x80) { ascii = false; break; }
      }
      if (ascii) {
        decoded = ER.decodeUtf8(bytes).text;
      } else {
        var utf8 = ER.decodeUtf8(bytes);
        decoded = utf8.invalid === 0 ? utf8.text : ER.decodeCp1252(bytes);
      }
    }
    return decoded.replace(/\\/g, '/');
  }

  function normalizeName(name) {
    name = String(name || '').replace(/\\/g, '/');
    while (name.indexOf('./') === 0) name = name.substring(2);
    if (name.charAt(0) === '/') name = name.substring(1);
    return name;
  }

  function ZipEntry(owner, name, flags, method, compSize, uncompSize, localOffset) {
    this.name = name;
    this.flags = flags;
    this.method = method;
    this.compSize = compSize;
    this.uncompSize = uncompSize;
    this.localOffset = localOffset;
    this.owner = owner;
    this.cache = null;
  }

  ZipEntry.prototype.read = function () {
    if (this.cache) return this.cache;
    if (this.uncompSize > 64 * 1024 * 1024) {
      throw new Error('压缩包中的单个文件过大');
    }
    var owner = this.owner;
    var bytes = owner.bytes;
    var off = this.localOffset;
    if (off + 30 > bytes.length) throw new Error('ZIP 本地文件头不完整');
    if (u32(bytes, off) !== 0x04034b50) throw new Error('ZIP 本地文件头无效');
    if (this.flags & 1) throw new Error('压缩包受密码保护');
    var nameLen = u16(bytes, off + 26);
    var extraLen = u16(bytes, off + 28);
    var dataStart = off + 30 + nameLen + extraLen;
    if (dataStart + this.compSize > bytes.length) throw new Error('ZIP 数据不完整');
    var raw = bytes.subarray(dataStart, dataStart + this.compSize);
    var result;
    if (this.method === 0) {
      result = new Uint8Array(raw.length);
      result.set(raw);
    } else if (this.method === 8) {
      result = ER.inflateRaw(raw, this.uncompSize);
    } else {
      throw new Error('不支持的 ZIP 压缩方式：' + this.method);
    }
    if (this.uncompSize && result.length !== this.uncompSize) {
      throw new Error('ZIP 内容长度与目录记录不一致');
    }
    this.cache = result;
    return result;
  };

  ZipEntry.prototype.text = function () {
    return ER.decodeUtf8(this.read()).text;
  };

  function Zip(bytes) {
    this.bytes = bytes;
    this.entries = [];
    this.map = {};
  }

  Zip.prototype.getEntry = function (name) {
    name = normalizeName(name);
    if (this.map[name]) return this.map[name];
    var decoded = name;
    try {
      decoded = decodeURIComponent(name);
    } catch (e) { /* keep raw */ }
    if (this.map[decoded]) return this.map[decoded];
    var lower = decoded.toLowerCase();
    for (var i = 0; i < this.entries.length; i++) {
      if (this.entries[i].name.toLowerCase() === lower) return this.entries[i];
    }
    return null;
  };

  Zip.prototype.has = function (name) {
    return !!this.getEntry(name);
  };

  Zip.prototype.read = function (name) {
    var entry = this.getEntry(name);
    if (!entry) return null;
    return entry.read();
  };

  Zip.prototype.text = function (name) {
    var entry = this.getEntry(name);
    if (!entry) return null;
    return entry.text();
  };

  Zip.prototype.names = function () {
    var out = [];
    for (var i = 0; i < this.entries.length; i++) out.push(this.entries[i].name);
    return out;
  };

  ER.openZip = function (input) {
    var bytes;
    if (input instanceof Uint8Array) bytes = input;
    else if (input && typeof input.byteLength === 'number') bytes = new Uint8Array(input);
    else throw new Error('无法读取压缩包数据');
    if (bytes.length < 22) throw new Error('不是有效的 ZIP/EPUB 文件');

    var eocd = -1;
    var min = Math.max(0, bytes.length - 65557);
    for (var i = bytes.length - 22; i >= min; i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('未找到 ZIP 目录（文件可能损坏）');

    var count = u16(bytes, eocd + 10);
    var cdSize = u32(bytes, eocd + 12);
    var cdOffset = u32(bytes, eocd + 16);
    if (count === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
      throw new Error('暂不支持 ZIP64 格式的电子书');
    }
    if (cdOffset + cdSize > bytes.length) throw new Error('ZIP 目录位置无效');

    var zip = new Zip(bytes);
    var p = cdOffset;
    for (var n = 0; n < count; n++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) {
        throw new Error('ZIP 目录项损坏');
      }
      var flags = u16(bytes, p + 8);
      var method = u16(bytes, p + 10);
      var compSize = u32(bytes, p + 20);
      var uncompSize = u32(bytes, p + 24);
      var nameLen = u16(bytes, p + 28);
      var extraLen = u16(bytes, p + 30);
      var commentLen = u16(bytes, p + 32);
      var localOffset = u32(bytes, p + 42);
      if (p + 46 + nameLen > bytes.length) throw new Error('ZIP 名称数据损坏');
      var rawName = bytes.subarray(p + 46, p + 46 + nameLen);
      var name = normalizeName(decodeName(rawName, !!(flags & 0x800)));
      if (name && name.charAt(name.length - 1) !== '/') {
        var entry = new ZipEntry(zip, name, flags, method, compSize, uncompSize, localOffset);
        zip.entries.push(entry);
        zip.map[name] = entry;
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    if (!zip.entries.length) throw new Error('压缩包中没有可读取的文件');
    return zip;
  };

  /*
   * Resolve an OPF/XHTML href against a base file path.
   * External schemes are returned unchanged (callers reject them).
   */
  ER.resolvePath = function (baseFile, href) {
    href = String(href || '');
    var hash = href.indexOf('#');
    if (hash >= 0) href = href.substring(0, hash);
    var query = href.indexOf('?');
    if (query >= 0) href = href.substring(0, query);
    if (!href) return baseFile || '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
    try { href = decodeURIComponent(href); } catch (e) { /* keep raw */ }
    href = href.replace(/\\/g, '/');
    var baseDir = String(baseFile || '').replace(/[^\/]*$/, '');
    var full = href.charAt(0) === '/' ? href.substring(1) : baseDir + href;
    var parts = full.split('/');
    var stack = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part || part === '.') continue;
      if (part === '..') {
        if (stack.length) stack.pop();
        continue;
      }
      stack.push(part);
    }
    return stack.join('/');
  };

  ER.isExternalHref = function (href) {
    return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(String(href || ''));
  };
})(window);
