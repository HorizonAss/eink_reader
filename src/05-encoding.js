/*
 * Text decoding: BOM detection, strict UTF-8 validation, UTF-16, GBK
 * fallback table and Windows-1252.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};
  var gbkTable = null;
  var cp1252High = null;

  /*
   * Decode into a small number of large strings instead of keeping one
   * JavaScript number per character: a 10 MB TXT must stay comfortable on a
   * Kindle with limited RAM.
   */
  function StringBuilder() {
    this.parts = [];
    this.buffer = [];
  }

  StringBuilder.prototype.push = function (code) {
    this.buffer.push(code);
    if (this.buffer.length >= 4096) this.flush();
  };

  StringBuilder.prototype.flush = function () {
    if (!this.buffer.length) return;
    this.parts.push(String.fromCharCode.apply(null, this.buffer));
    this.buffer = [];
  };

  StringBuilder.prototype.toString = function () {
    this.flush();
    return this.parts.join('');
  };

  ER.decodeUtf8 = function (bytes) {
    var out = new StringBuilder();
    var invalid = 0;
    var i = 0;
    var n = bytes.length;
    while (i < n) {
      var b = bytes[i++];
      if (b < 0x80) {
        out.push(b);
        continue;
      }
      var need, cp;
      if (b >= 0xC2 && b <= 0xDF) { need = 1; cp = b & 0x1F; }
      else if (b >= 0xE0 && b <= 0xEF) { need = 2; cp = b & 0x0F; }
      else if (b >= 0xF0 && b <= 0xF4) { need = 3; cp = b & 0x07; }
      else {
        invalid++;
        out.push(0xFFFD);
        continue;
      }
      if (i + need > n) {
        invalid++;
        out.push(0xFFFD);
        break;
      }
      var ok = true;
      for (var k = 0; k < need; k++) {
        var c = bytes[i + k];
        if ((c & 0xC0) !== 0x80) { ok = false; break; }
        cp = (cp << 6) | (c & 0x3F);
      }
      if (!ok) {
        invalid++;
        out.push(0xFFFD);
        continue;
      }
      i += need;
      if (cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) {
        invalid++;
        out.push(0xFFFD);
      } else if (cp >= 0x10000) {
        cp -= 0x10000;
        out.push(0xD800 + (cp >> 10));
        out.push(0xDC00 + (cp & 0x3FF));
      } else {
        out.push(cp);
      }
    }
    return { text: out.toString(), invalid: invalid };
  };

  ER.decodeUtf16 = function (bytes, littleEndian, offset) {
    offset = offset || 0;
    var out = new StringBuilder();
    for (var i = offset; i + 1 < bytes.length; i += 2) {
      out.push(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
    }
    return out.toString();
  };

  function getCp1252() {
    if (cp1252High) return cp1252High;
    cp1252High = {
      0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026,
      0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160,
      0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018, 0x92: 0x2019,
      0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
      0x98: 0x02DC, 0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153,
      0x9E: 0x017E, 0x9F: 0x0178
    };
    return cp1252High;
  }

  ER.decodeCp1252 = function (bytes, offset) {
    offset = offset || 0;
    var high = getCp1252();
    var out = new StringBuilder();
    for (var i = offset; i < bytes.length; i++) {
      var b = bytes[i];
      if (b >= 0x80 && b <= 0x9F && high[b]) out.push(high[b]);
      else out.push(b);
    }
    return out.toString();
  };

  function getGbkTable() {
    if (gbkTable) return gbkTable;
    if (!ER.GBK_BASE64) return null;
    var binary;
    try {
      binary = global.atob(ER.GBK_BASE64);
    } catch (e) {
      return null;
    }
    var table = new Uint16Array(binary.length >> 1);
    for (var i = 0; i < table.length; i++) {
      table[i] = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
    }
    gbkTable = table;
    return table;
  }

  ER.decodeGbk = function (bytes, offset) {
    offset = offset || 0;
    var table = getGbkTable();
    if (!table) {
      if (typeof global.TextDecoder !== 'undefined') {
        try {
          return new global.TextDecoder('gbk').decode(bytes.subarray(offset));
        } catch (e) { /* fall through */ }
      }
      return null;
    }
    var codes = new StringBuilder();
    var i = offset;
    while (i < bytes.length) {
      var b = bytes[i];
      if (b < 0x80) {
        codes.push(b);
        i++;
        continue;
      }
      if (b === 0x80) {
        codes.push(0x20AC);
        i++;
        continue;
      }
      if (i + 1 >= bytes.length) {
        codes.push(0xFFFD);
        break;
      }
      var trail = bytes[i + 1];
      if (trail >= 0x40 && trail <= 0xFE && trail !== 0x7F) {
        var idx = (b - 0x81) * 190 + (trail < 0x7F ? trail - 0x40 : trail - 0x41);
        var cp = table[idx] || 0xFFFD;
        codes.push(cp);
        i += 2;
      } else {
        codes.push(0xFFFD);
        i++;
      }
    }
    return codes.toString();
  };

  function countCjk(text, limit) {
    var n = Math.min(text.length, limit || 6000);
    var c = 0;
    for (var i = 0; i < n; i++) {
      var code = text.charCodeAt(i);
      if ((code >= 0x3400 && code <= 0x9FFF) || (code >= 0xF900 && code <= 0xFAFF)) c++;
    }
    return c;
  }

  function countReplacement(text, limit) {
    var n = Math.min(text.length, limit || 6000);
    var c = 0;
    for (var i = 0; i < n; i++) {
      if (text.charCodeAt(i) === 0xFFFD) c++;
    }
    return c;
  }

  /*
   * Decode a byte array that is believed to contain human-readable text.
   * Returns { text, encoding }.
   */
  ER.decodeText = function (bytes) {
    if (!bytes || !bytes.length) return { text: '', encoding: 'UTF-8' };

    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return { text: ER.decodeUtf8(bytes.subarray(3)).text, encoding: 'UTF-8' };
    }
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      return { text: ER.decodeUtf16(bytes, true, 2), encoding: 'UTF-16LE' };
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return { text: ER.decodeUtf16(bytes, false, 2), encoding: 'UTF-16BE' };
    }

    /* UTF-16 without BOM: lots of NUL bytes in the first few KB. */
    var sample = Math.min(bytes.length, 4000);
    if (sample >= 20) {
      var zeros = 0;
      for (var z = 0; z < sample; z++) if (bytes[z] === 0) zeros++;
      if (zeros > sample * 0.25) {
        var evenZeros = 0, oddZeros = 0;
        for (var q = 0; q + 1 < sample; q += 2) {
          if (bytes[q] === 0) evenZeros++;
          if (bytes[q + 1] === 0) oddZeros++;
        }
        if (oddZeros >= evenZeros * 2) {
          return { text: ER.decodeUtf16(bytes, true, 0), encoding: 'UTF-16LE' };
        }
        if (evenZeros >= oddZeros * 2) {
          return { text: ER.decodeUtf16(bytes, false, 0), encoding: 'UTF-16BE' };
        }
      }
    }

    var utf8 = ER.decodeUtf8(bytes);
    if (utf8.invalid === 0) return { text: utf8.text, encoding: 'UTF-8' };

    var uBad = countReplacement(utf8.text);
    var uCjk = countCjk(utf8.text);
    var gbkSampleBytes = bytes.subarray(0, Math.min(bytes.length, 65536));
    var gbkSample = ER.decodeGbk(gbkSampleBytes);
    if (gbkSample) {
      var gBad = countReplacement(gbkSample);
      var gCjk = countCjk(gbkSample);
      var gClean = gBad <= Math.max(2, gbkSample.length * 0.002);
      if (gClean && gCjk > 20) {
        return { text: ER.decodeGbk(bytes), encoding: 'GBK' };
      }
      /*
       * A few broken bytes in otherwise valid Chinese UTF-8 are common in
       * files edited on old Windows machines. Prefer the UTF-8 reading when
       * it still contains lots of valid CJK and only a little damage.
       */
      if (uCjk > 5 && uBad <= Math.max(4, utf8.text.length * 0.1)) {
        return { text: utf8.text, encoding: 'UTF-8' };
      }
      if (gClean && gCjk > uCjk + 5) {
        return { text: ER.decodeGbk(bytes), encoding: 'GBK' };
      }
    }

    if (uCjk > 0) return { text: utf8.text, encoding: 'UTF-8' };

    return { text: ER.decodeCp1252(bytes), encoding: 'Windows-1252' };
  };
})(window);
