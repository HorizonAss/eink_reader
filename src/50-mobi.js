/*
 * MOBI (Mobipocket / PalmDOC) importer.
 * Supports uncompressed, PalmDOC LZ77 and HUFF/CDIC text records, EXTH
 * metadata and embedded images. KF8/AZW3 is detected and reported as
 * unsupported (convert it to EPUB with Calibre first).
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

  function be16(b, o) {
    return (b[o] << 8) | b[o + 1];
  }

  function be32(b, o) {
    return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  }

  function ascii(b, o, len) {
    var s = '';
    for (var i = 0; i < len; i++) s += String.fromCharCode(b[o + i] || 0);
    return s;
  }

  function ByteWriter(hint) {
    this.buf = new Uint8Array(hint && hint > 0 ? hint : 4096);
    this.len = 0;
  }

  ByteWriter.prototype.ensure = function (n) {
    if (this.len + n <= this.buf.length) return;
    var next = this.buf.length;
    while (next < this.len + n) next *= 2;
    var bigger = new Uint8Array(next);
    bigger.set(this.buf.subarray(0, this.len));
    this.buf = bigger;
  };

  ByteWriter.prototype.write = function (byte) {
    if (this.len >= this.buf.length) this.ensure(1);
    this.buf[this.len++] = byte & 0xFF;
  };

  ByteWriter.prototype.writeBytes = function (bytes, start, end) {
    start = start || 0;
    end = end === undefined ? bytes.length : end;
    var n = end - start;
    if (n <= 0) return;
    this.ensure(n);
    this.buf.set(bytes.subarray(start, end), this.len);
    this.len += n;
  };

  ByteWriter.prototype.copyBack = function (distance, length) {
    if (distance <= 0 || distance > this.len) return;
    this.ensure(length);
    for (var i = 0; i < length; i++) {
      this.buf[this.len] = this.buf[this.len - distance];
      this.len++;
    }
  };

  ByteWriter.prototype.toUint8Array = function () {
    return this.buf.subarray(0, this.len);
  };

  /* --------------------------------------------------------------- PalmDB */

  function parsePdb(bytes) {
    if (bytes.length < 78) throw new Error('不是有效的 MOBI 文件');
    var name = ascii(bytes, 0, 32).replace(/\u0000+$/, '');
    var type = ascii(bytes, 60, 4);
    var creator = ascii(bytes, 64, 4);
    if (type !== 'BOOK' && type !== 'TEXt') {
      throw new Error('不是有效的 MOBI 电子书');
    }
    var count = be16(bytes, 76);
    if (!count || count > 100000) throw new Error('MOBI 记录表无效');
    if (78 + count * 8 + 2 > bytes.length) throw new Error('MOBI 记录表不完整');
    var records = [];
    for (var i = 0; i < count; i++) {
      var offset = be32(bytes, 78 + i * 8);
      var next = i + 1 < count ? be32(bytes, 78 + (i + 1) * 8) : bytes.length;
      if (offset < 78 || next < offset || next > bytes.length) {
        throw new Error('MOBI 记录偏移无效');
      }
      records.push(bytes.subarray(offset, next));
    }
    return { name: name, type: type, creator: creator, records: records };
  }

  /* -------------------------------------------------------------- PalmDOC */

  function palmdocDecompress(input) {
    var out = new ByteWriter(Math.max(4096, input.length * 6));
    var i = 0;
    var n = input.length;
    while (i < n) {
      var b = input[i++];
      if (b >= 0xC0) {
        out.write(0x20);
        out.write(b ^ 0x80);
      } else if (b >= 0x80) {
        if (i >= n) break;
        var next = input[i++];
        var pair = (b << 8) | next;
        var distance = (pair >> 3) & 0x7FF;
        var length = (next & 0x07) + 3;
        if (distance === 0 || distance > out.len) throw new Error('PalmDOC 回溯距离无效');
        out.copyBack(distance, length);
      } else if (b >= 0x09) {
        out.write(b);
      } else if (b >= 0x01) {
        if (i + b > n) break;
        out.writeBytes(input, i, i + b);
        i += b;
      } else {
        out.write(0);
      }
    }
    return out.toUint8Array();
  }

  /* ---------------------------------------------------------- trailing data */

  function trailingSize(data, flags) {
    if (!flags) return 0;
    var pos = data.length - 1;
    var extra = 0;
    for (var bit = 15; bit > 0; bit--) {
      if (!(flags & (1 << bit))) continue;
      var val = 0;
      var shift = 0;
      var bytesRead = 0;
      var stopped = false;
      while (bytesRead < 4 && pos >= 0) {
        var b = data[pos--];
        bytesRead++;
        val |= (b & 0x7F) << shift;
        shift += 7;
        if (b & 0x80) { stopped = true; break; }
      }
      if (!stopped || val < bytesRead) return -1;
      pos -= (val - bytesRead);
      if (pos < -1) return -1;
      extra += val;
    }
    if (flags & 1) {
      if (pos < 0) return -1;
      var size = (data[pos] & 0x03) + 1;
      pos -= size;
      if (pos < -1) return -1;
      extra += size;
    }
    if (extra > data.length) return -1;
    return extra;
  }

  /* ------------------------------------------------------------- HUFF/CDIC */

  function parseHuffCdic(records, huffIndex, huffCount) {
    if (huffCount < 2 || huffIndex + huffCount > records.length) {
      throw new Error('MOBI 的 HUFF/CDIC 压缩表不完整');
    }
    var huff = records[huffIndex];
    if (ascii(huff, 0, 4) !== 'HUFF') throw new Error('HUFF 记录无效');
    var headerLength = be32(huff, 4);
    var data1 = be32(huff, 8);
    var data2 = be32(huff, 12);
    if (headerLength < 24 || data1 + 1024 > huff.length || data2 + 256 > huff.length) {
      throw new Error('HUFF 记录长度无效');
    }
    var table1 = new Uint32Array(256);
    for (var i = 0; i < 256; i++) table1[i] = be32(huff, data1 + i * 4);
    var mincode = new Uint32Array(33);
    var maxcode = new Uint32Array(33);
    mincode[0] = 0;
    maxcode[0] = 0xFFFFFFFF;
    for (var len = 1; len <= 32; len++) {
      var minRaw = be32(huff, data2 + (len - 1) * 8);
      var maxRaw = be32(huff, data2 + (len - 1) * 8 + 4);
      var shift = 32 - len;
      mincode[len] = (minRaw << shift) >>> 0;
      maxcode[len] = ((((maxRaw + 1) << shift) - 1) >>> 0);
    }

    var cdics = [];
    var symbolOffsets = [];
    var codeLength = 0;
    var indexCount = 0;
    for (var c = 0; c < huffCount - 1; c++) {
      var rec = records[huffIndex + 1 + c];
      if (ascii(rec, 0, 4) !== 'CDIC') throw new Error('CDIC 记录无效');
      var recHeader = be32(rec, 4);
      var recIndexCount = be32(rec, 8);
      var recCodeLength = be32(rec, 12);
      if (recHeader < 16 || recCodeLength < 1 || recCodeLength > 32) {
        throw new Error('CDIC 记录头无效');
      }
      if (c === 0) {
        codeLength = recCodeLength;
        indexCount = recIndexCount;
        if (indexCount <= 0 || indexCount > 4 * 1024 * 1024) {
          throw new Error('CDIC 索引数量异常');
        }
      } else if (codeLength !== recCodeLength || indexCount !== recIndexCount) {
        throw new Error('CDIC 记录之间参数不一致');
      }
      var symbols = rec.subarray(16);
      var take = indexCount - symbolOffsets.length;
      var perRecord = recCodeLength >= 31 ? take : (1 << recCodeLength);
      if (take > perRecord) take = perRecord;
      if (take < 0) take = 0;
      if (16 + take * 2 > rec.length) throw new Error('CDIC 索引数据不完整');
      for (var k = 0; k < take; k++) {
        var offset = be16(rec, 16 + k * 2);
        if (offset + 2 > symbols.length) throw new Error('CDIC 符号偏移无效');
        symbolOffsets.push(offset);
      }
      cdics.push(symbols);
    }
    if (!cdics.length || !symbolOffsets.length) throw new Error('CDIC 字典为空');
    if (symbolOffsets.length !== indexCount) throw new Error('CDIC 字典数量不完整');
    return {
      table1: table1,
      mincode: mincode,
      maxcode: maxcode,
      cdics: cdics,
      codeLength: codeLength,
      symbolOffsets: symbolOffsets
    };
  }

  function huffDecompress(input, huff, writer, depth) {
    if (depth > 24) throw new Error('HUFF 字典嵌套过深');
    var totalBits = input.length * 8;
    var pos = 0;
    var n = input.length;

    function peek8(bitPos) {
      var byteIndex = bitPos >> 3;
      var bitOffset = bitPos & 7;
      var b0 = byteIndex < n ? input[byteIndex] : 0;
      var b1 = byteIndex + 1 < n ? input[byteIndex + 1] : 0;
      return ((b0 << 8) | b1) >> (8 - bitOffset) & 0xFF;
    }

    while (pos < totalBits) {
      var t1 = huff.table1[peek8(pos)];
      var startLength = t1 & 0x1F;
      if (!startLength || startLength > 32) throw new Error('HUFF 码长无效');
      var codeLength = startLength;
      var code = 0;
      var i;
      if (pos + codeLength > totalBits) break;
      for (i = 0; i < codeLength; i++) {
        code |= ((input[(pos + i) >> 3] >> (7 - ((pos + i) & 7))) & 1) << (31 - i);
      }
      code = code >>> 0;
      if (!(t1 & 0x80)) {
        while (codeLength < 32 && code < huff.mincode[codeLength]) {
          codeLength++;
          var bit = pos + codeLength - 1 < totalBits
            ? ((input[(pos + codeLength - 1) >> 3] >> (7 - ((pos + codeLength - 1) & 7))) & 1)
            : 0;
          code |= bit << (32 - codeLength);
          code = code >>> 0;
        }
      }
      if (pos + codeLength > totalBits) break;
      var max = 0;
      if (t1 & 0x80) {
        max = ((((t1 >>> 8) + 1) << (32 - codeLength)) - 1) >>> 0;
      } else {
        max = huff.maxcode[codeLength];
      }
      var index = (((max - code) >>> 0) >>> (32 - codeLength));
      var cdicIndex = index >>> huff.codeLength;
      if (index >= huff.symbolOffsets.length || cdicIndex >= huff.cdics.length) {
        throw new Error('HUFF 符号索引越界');
      }
      var symbols = huff.cdics[cdicIndex];
      var offset = huff.symbolOffsets[index];
      if (offset + 2 > symbols.length) throw new Error('HUFF 符号长度无效');
      var len = (symbols[offset] << 8) | symbols[offset + 1];
      var unpacked = !!(len & 0x8000);
      len &= 0x7FFF;
      if (offset + 2 + len > symbols.length) throw new Error('HUFF 符号数据越界');
      pos += codeLength;
      if (unpacked) {
        writer.writeBytes(symbols, offset + 2, offset + 2 + len);
      } else {
        huffDecompress(symbols.subarray(offset + 2, offset + 2 + len), huff, writer, depth + 1);
      }
    }
  }

  /* ------------------------------------------------------------ MOBI header */

  function decodeTextWithEncoding(bytes, encoding) {
    if (encoding === 65001) return ER.decodeUtf8(bytes).text;
    if (encoding === 1252) return ER.decodeCp1252(bytes);
    return ER.decodeText(bytes).text;
  }

  function parseExth(rec0, headerLength, encoding) {
    var tags = {};
    var pos = 16 + headerLength;
    if (pos + 12 > rec0.length || ascii(rec0, pos, 4) !== 'EXTH') return tags;
    var length = be32(rec0, pos + 4);
    var count = be32(rec0, pos + 8);
    var end = Math.min(rec0.length, pos + length);
    var p = pos + 12;
    for (var i = 0; i < count && p + 8 <= end; i++) {
      var tag = be32(rec0, p);
      var size = be32(rec0, p + 4);
      p += 8;
      if (size < 8 || p + size - 8 > end) break;
      var data = rec0.subarray(p, p + size - 8);
      p += size - 8;
      if (!tags[tag]) tags[tag] = data;
    }
    return tags;
  }

  function exthText(tags, tag, encoding) {
    if (!tags[tag]) return '';
    return ER.collapseSpace(ER.stripTags(
      decodeTextWithEncoding(tags[tag], encoding).replace(/\u0000/g, '')
    ));
  }

  function parseHeader(rec0, filename) {
    if (rec0.length < 16) throw new Error('MOBI 文件头不完整');
    var compression = be16(rec0, 0);
    var textLength = be32(rec0, 4);
    var textRecordCount = be16(rec0, 8);
    var recordSize = be16(rec0, 10);
    var encryption = be16(rec0, 12);
    if (encryption !== 0) {
      throw new Error('这本 MOBI 带有 DRM 加密，无法解析');
    }
    if (compression !== 1 && compression !== 2 && compression !== 17480) {
      throw new Error('不支持的 MOBI 压缩方式：' + compression);
    }
    var info = {
      compression: compression,
      textLength: textLength,
      textRecordCount: textRecordCount,
      recordSize: recordSize,
      encoding: 0,
      version: 6,
      firstTextIndex: 1,
      firstImageIndex: 0,
      huffIndex: 0,
      huffCount: 0,
      extraFlags: 0,
      title: '',
      author: '',
      language: '',
      isKf8: false
    };
    if (rec0.length < 24 || ascii(rec0, 16, 4) !== 'MOBI') {
      info.title = filename.replace(/\.[^.]+$/, '');
      return info;
    }
    var headerLength = be32(rec0, 20);
    if (headerLength < 24 || 16 + headerLength > rec0.length) {
      headerLength = Math.min(Math.max(headerLength, 24), rec0.length - 16);
    }
    info.headerLength = headerLength;
    info.encoding = be32(rec0, 28);
    info.version = be32(rec0, 36);
    info.isKf8 = info.version === 8;
    if (headerLength >= 104) {
      info.firstImageIndex = be32(rec0, 108);
      info.huffIndex = be32(rec0, 112);
      info.huffCount = be32(rec0, 116);
      if (info.huffIndex === 0xFFFFFFFF) info.huffIndex = 0;
      if (info.huffCount === 0xFFFFFFFF) info.huffCount = 0;
    }
    if (headerLength >= 180) {
      var firstText = be16(rec0, 192);
      if (firstText > 0 && firstText < 0xFFFF) info.firstTextIndex = firstText;
    }
    if (headerLength >= 228) {
      info.extraFlags = be16(rec0, 242);
    }
    var fullNameOffset = be32(rec0, 84);
    var fullNameLength = be32(rec0, 88);
    var tags = parseExth(rec0, headerLength, info.encoding);
    info.title = exthText(tags, 503, info.encoding);
    info.author = exthText(tags, 100, info.encoding);
    info.language = exthText(tags, 524, info.encoding);
    if (!info.title && fullNameOffset && fullNameLength &&
        fullNameOffset + fullNameLength <= rec0.length) {
      info.title = ER.collapseSpace(decodeTextWithEncoding(
        rec0.subarray(fullNameOffset, fullNameOffset + fullNameLength),
        info.encoding
      ));
    }
    if (!info.title) info.title = filename.replace(/\.[^.]+$/, '');
    return info;
  }

  /* ---------------------------------------------------------------- images */

  function extractImage(bytes) {
    var limit = Math.min(bytes.length, 96);
    for (var start = 0; start < limit; start++) {
      var slice = bytes.subarray(start);
      var mime = ER.mimeFromBytes(slice);
      if (mime) return { mime: mime, data: slice };
    }
    return null;
  }

  function rewriteMobiImages(doc) {
    var images = doc.getElementsByTagName('img');
    var i;
    for (i = 0; i < images.length; i++) {
      var recindex = ER.attr(images[i], 'recindex') || ER.attr(images[i], 'mediarecindex');
      var src = ER.attr(images[i], 'src');
      if (!src && recindex && /^\d+$/.test(recindex)) {
        images[i].setAttribute('src', 'mobi-image://' + String(parseInt(recindex, 10)));
      }
    }
    var svgImages = ER.findAllByLocal(doc, 'image');
    for (i = 0; i < svgImages.length; i++) {
      var href = ER.attr(svgImages[i], 'xlink:href') || ER.attr(svgImages[i], 'href');
      if (!href) {
        var ri = ER.attr(svgImages[i], 'recindex');
        if (ri && /^\d+$/.test(ri)) {
          svgImages[i].setAttribute('href', 'mobi-image://' + String(parseInt(ri, 10)));
        }
      }
    }
  }

  function makeMobiImageResolver(pdb, info, cache) {
    return function (src) {
      var m = /^mobi-image:\/\/(\d+)$/.exec(src || '');
      if (!m) return null;
      var n = parseInt(m[1], 10);
      if (!n) return null;
      if (!info.firstImageIndex || info.firstImageIndex === 0xFFFFFFFF) return null;
      if (cache[n] !== undefined) return cache[n];
      var recIndex = info.firstImageIndex + n - 1;
      if (recIndex <= 0 || recIndex >= pdb.records.length) {
        cache[n] = null;
        return null;
      }
      var image = extractImage(pdb.records[recIndex]);
      if (!image) {
        cache[n] = null;
        return null;
      }
      var url = ER.dataUrl(image.mime, image.data);
      cache[n] = url;
      return url;
    };
  }

  /* ------------------------------------------------------------ HTML split */

  function splitMobiHtml(text) {
    var parts = text.split(/<mbp:pagebreak[^>]*>/i);
    if (parts.length > 1) return parts;
    return [text];
  }

  ER.parseMobi = function (input, filename) {
    var bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    var ext = ER.extensionOf(filename || '');
    if (ext === 'azw3') {
      throw new Error('AZW3/KF8 格式暂不支持，请先用 Calibre 转换为 EPUB');
    }
    var pdb = parsePdb(bytes);
    var info = parseHeader(pdb.records[0], filename);
    if (info.isKf8) {
      throw new Error('这是 KF8/AZW3 格式的电子书，请先用 Calibre 转换为 EPUB');
    }
    if (!info.textRecordCount) throw new Error('MOBI 中没有找到正文记录');

    var huff = null;
    if (info.compression === 17480) {
      huff = parseHuffCdic(pdb.records, info.huffIndex, info.huffCount);
    }

    var chunks = [];
    var total = 0;
    var start = info.firstTextIndex > 0 ? info.firstTextIndex : 1;
    var count = info.textRecordCount;
    for (var i = 0; i < count; i++) {
      var record = pdb.records[start + i];
      if (!record) break;
      var extra = 0;
      if (info.extraFlags) {
        extra = trailingSize(record, info.extraFlags);
        if (extra < 0) throw new Error('MOBI 记录尾部数据无效');
      }
      var recordSize = record.length - extra;
      if (recordSize <= 0) continue;
      var source = record.subarray(0, recordSize);
      var output;
      if (info.compression === 1) {
        output = source;
      } else if (info.compression === 2) {
        output = palmdocDecompress(source);
      } else {
        var writer = new ByteWriter(Math.max(4096, source.length * 8));
        huffDecompress(source, huff, writer, 0);
        output = writer.toUint8Array();
      }
      chunks.push(output);
      total += output.length;
      if (info.textLength && total >= info.textLength) break;
    }
    if (!chunks.length) throw new Error('MOBI 正文解压失败');

    var merged = new Uint8Array(total);
    var at = 0;
    for (var c = 0; c < chunks.length; c++) {
      merged.set(chunks[c], at);
      at += chunks[c].length;
    }
    if (info.textLength && merged.length > info.textLength) {
      merged = merged.subarray(0, info.textLength);
    }

    var rawText = decodeTextWithEncoding(merged, info.encoding)
      .replace(/\u0000/g, '')
      .replace(/\r\n?/g, '\n');
    if (!ER.trim(ER.stripTags(rawText))) throw new Error('MOBI 中没有可阅读的文字');

    var rawParts = splitMobiHtml(rawText);
    var imageCache = {};
    var resolveImage = makeMobiImageResolver(pdb, info, imageCache);
    var chapters = [];

    for (var p = 0; p < rawParts.length; p++) {
      var partText = rawParts[p];
      if (!ER.trim(partText)) continue;
      var doc = ER.parseHtml(partText);
      var body = doc.body || doc.documentElement;
      if (!body) continue;
      rewriteMobiImages(doc);
      var sanitized = ER.sanitizeToHtml(body, { resolveImage: resolveImage });
      var chars = ER.htmlCharCount(sanitized);
      var hasImage = /<img\b/i.test(sanitized);
      if (!chars && !hasImage) continue;

      if (rawParts.length === 1 && chars > 5000) {
        var split = ER.splitHtmlByHeadings(sanitized, 2000);
        if (split.length < 2 && chars > 60000) split = ER.splitHtmlBySize(sanitized, 30000);
        if (split.length > 1) {
          for (var s = 0; s < split.length; s++) {
            var schars = ER.htmlCharCount(split[s].html);
            if (!schars) continue;
            var stitle = split[s].title;
            if (!stitle || stitle === '续') {
              stitle = '第 ' + (chapters.length + 1) + ' 节' + (s > 0 ? '（' + (s + 1) + '）' : '');
            }
            chapters.push({
              title: ER.cleanTitle(stitle, '第 ' + (chapters.length + 1) + ' 节'),
              html: split[s].html,
              chars: schars
            });
          }
          continue;
        }
      }
      var fallback = ER.firstHeadingText(sanitized) ||
        ER.guessBlockHeading(sanitized) ||
        ('第 ' + (chapters.length + 1) + ' 节');
      chapters.push({
        title: ER.cleanTitle(fallback, '第 ' + (chapters.length + 1) + ' 节'),
        html: sanitized,
        chars: Math.max(1, chars)
      });
    }

    if (!chapters.length) throw new Error('MOBI 中没有可阅读的文字');

    var toc = [];
    var totalChars = 0;
    for (var t = 0; t < chapters.length; t++) {
      totalChars += chapters[t].chars;
      toc.push({ chapterIndex: t, title: chapters[t].title, level: 0 });
    }

    return {
      title: ER.cleanTitle(info.title, filename),
      author: info.author || '未知作者',
      language: info.language,
      format: 'MOBI',
      encoding: info.encoding === 65001 ? 'UTF-8' : (info.encoding === 1252 ? 'CP1252' : ''),
      chapters: chapters,
      toc: toc,
      totalChars: totalChars
    };
  };
})(window);
