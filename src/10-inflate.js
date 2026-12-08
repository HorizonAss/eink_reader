/*
 * Raw DEFLATE (RFC 1951) decoder.
 * Used for EPUB (ZIP) entries and MOBI PalmDOC text records.
 * ES5, no dependencies.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

  var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289,
    16385, 24577];
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  var MAX_OUTPUT = 256 * 1024 * 1024;

  var fixedLit = null;
  var fixedDist = null;

  function buildHuffman(lengths, allowEmpty) {
    var maxBits = 0;
    var i;
    for (i = 0; i < lengths.length; i++) {
      if (lengths[i] > maxBits) maxBits = lengths[i];
      if (lengths[i] < 0 || lengths[i] > 15) throw new Error('无效的 Huffman 码长');
    }
    if (!maxBits) {
      if (allowEmpty) return { table: null, max: 0 };
      throw new Error('无效的 Huffman 表');
    }
    var size = 1 << maxBits;
    var table = new Int32Array(size);
    var blCount = new Int32Array(16);
    var nextCode = new Int32Array(16);
    for (i = 0; i < lengths.length; i++) blCount[lengths[i]]++;
    blCount[0] = 0;
    var code = 0;
    for (var bits = 1; bits <= 15; bits++) {
      code = (code + blCount[bits - 1]) << 1;
      nextCode[bits] = code;
    }
    for (i = 0; i < lengths.length; i++) {
      var len = lengths[i];
      if (!len) continue;
      var c = nextCode[len]++;
      var rev = 0;
      for (var b = 0; b < len; b++) {
        rev = (rev << 1) | (c & 1);
        c >>>= 1;
      }
      var step = 1 << len;
      var entry = (i << 4) | len;
      for (var j = rev; j < size; j += step) table[j] = entry;
    }
    return { table: table, max: maxBits };
  }

  function getFixed() {
    if (fixedLit) return;
    var lit = [];
    var i;
    for (i = 0; i < 144; i++) lit.push(8);
    for (; i < 256; i++) lit.push(9);
    for (; i < 280; i++) lit.push(7);
    for (; i < 288; i++) lit.push(8);
    fixedLit = buildHuffman(lit, false);
    var dist = [];
    for (i = 0; i < 32; i++) dist.push(5);
    fixedDist = buildHuffman(dist, false);
  }

  ER.inflateRaw = function (input, sizeHint) {
    if (!input || typeof input.length !== 'number') throw new Error('无压缩数据');
    var inputLen = input.length;
    var capacity;
    if (sizeHint && sizeHint > 0 && sizeHint < MAX_OUTPUT) capacity = sizeHint;
    else capacity = Math.max(1024, Math.min(inputLen * 4, 8 * 1024 * 1024));
    var out = new Uint8Array(capacity);
    var outPos = 0;
    var pos = 0;
    var bitbuf = 0;
    var bitcnt = 0;

    function grow(need) {
      var next = out.length;
      while (next < outPos + need) next = Math.max(next * 2, outPos + need);
      if (next > MAX_OUTPUT) throw new Error('解压结果过大');
      var bigger = new Uint8Array(next);
      bigger.set(out.subarray(0, outPos));
      out = bigger;
    }

    function ensure(n) {
      if (outPos + n > out.length) grow(n);
    }

    function need(n) {
      while (bitcnt < n && pos < inputLen) {
        bitbuf |= input[pos++] << bitcnt;
        bitcnt += 8;
      }
    }

    function peek(n) {
      need(n);
      if (!n) return 0;
      return bitbuf & ((1 << n) - 1);
    }

    function take(n) {
      if (!n) return 0;
      need(n);
      if (bitcnt < n) throw new Error('压缩数据提前结束');
      var value = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n;
      bitcnt -= n;
      return value;
    }

    function readBits(n) {
      return take(n);
    }

    function decodeSymbol(h) {
      if (!h.table) throw new Error('Huffman 表为空');
      var idx = peek(h.max);
      var entry = h.table[idx];
      if (!entry) throw new Error('遇到无效的压缩码');
      var len = entry & 15;
      if (len > bitcnt) throw new Error('压缩数据提前结束');
      take(len);
      return entry >>> 4;
    }

    function putByte(value) {
      if (outPos >= out.length) grow(1);
      out[outPos++] = value;
    }

    function inflateBlock(lit, dist) {
      for (;;) {
        var sym = decodeSymbol(lit);
        if (sym < 256) {
          putByte(sym);
          continue;
        }
        if (sym === 256) return;
        var li = sym - 257;
        if (li < 0 || li >= LEN_BASE.length) throw new Error('无效的长度码');
        var length = LEN_BASE[li] + readBits(LEN_EXTRA[li]);
        var dsym = decodeSymbol(dist);
        if (dsym < 0 || dsym >= DIST_BASE.length) throw new Error('无效的距离码');
        var distance = DIST_BASE[dsym] + readBits(DIST_EXTRA[dsym]);
        if (distance > outPos) throw new Error('无效的回溯距离');
        ensure(length);
        for (var k = 0; k < length; k++) {
          out[outPos] = out[outPos - distance];
          outPos++;
        }
      }
    }

    function alignToByte() {
      bitbuf = 0;
      bitcnt = 0;
    }

    var final = 0;
    while (!final) {
      final = readBits(1);
      var type = readBits(2);
      if (type === 0) {
        alignToByte();
        if (pos + 4 > inputLen) throw new Error('存储块数据不完整');
        var len = input[pos] | (input[pos + 1] << 8);
        var nlen = input[pos + 2] | (input[pos + 3] << 8);
        pos += 4;
        if ((len ^ 0xFFFF) !== nlen) throw new Error('存储块长度校验失败');
        if (pos + len > inputLen) throw new Error('存储块数据不完整');
        ensure(len);
        for (var s = 0; s < len; s++) out[outPos++] = input[pos++];
      } else if (type === 1) {
        getFixed();
        inflateBlock(fixedLit, fixedDist);
      } else if (type === 2) {
        var hlit = readBits(5) + 257;
        var hdist = readBits(5) + 1;
        var hclen = readBits(4) + 4;
        if (hlit > 286 || hdist > 32) throw new Error('动态 Huffman 头无效');
        var clLengths = new Int32Array(19);
        for (var ci = 0; ci < hclen; ci++) clLengths[CL_ORDER[ci]] = readBits(3);
        var clHuff = buildHuffman(clLengths, false);
        var lengths = new Int32Array(hlit + hdist);
        var count = 0;
        while (count < hlit + hdist) {
          var code = decodeSymbol(clHuff);
          if (code < 16) {
            lengths[count++] = code;
          } else if (code === 16) {
            if (count === 0) throw new Error('重复码缺少前值');
            var prev = lengths[count - 1];
            var rep = readBits(2) + 3;
            while (rep-- > 0 && count < lengths.length) lengths[count++] = prev;
          } else if (code === 17) {
            var rep17 = readBits(3) + 3;
            while (rep17-- > 0 && count < lengths.length) lengths[count++] = 0;
          } else if (code === 18) {
            var rep18 = readBits(7) + 11;
            while (rep18-- > 0 && count < lengths.length) lengths[count++] = 0;
          } else {
            throw new Error('无效的码长码');
          }
        }
        var litLengths = [];
        for (var a = 0; a < hlit; a++) litLengths.push(lengths[a]);
        var distLengths = [];
        for (var b = 0; b < hdist; b++) distLengths.push(lengths[hlit + b]);
        var litHuff = buildHuffman(litLengths, false);
        var distHuff = buildHuffman(distLengths, true);
        inflateBlock(litHuff, distHuff);
      } else {
        throw new Error('无效的压缩块类型');
      }
      if (outPos > MAX_OUTPUT) throw new Error('解压结果过大');
    }

    return out.subarray(0, outPos);
  };
})(window);
