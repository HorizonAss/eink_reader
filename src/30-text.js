/*
 * Plain-text / Markdown / single-file HTML book import.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

  function isCjkChar(ch) {
    if (!ch) return false;
    var code = ch.charCodeAt(0);
    return (code >= 0x2E80 && code <= 0x9FFF) ||
      (code >= 0x3000 && code <= 0x303F) ||
      (code >= 0xF900 && code <= 0xFAFF) ||
      (code >= 0xFF00 && code <= 0xFFEF);
  }

  function escapeText(text) {
    return ER.escapeHtml(text);
  }

  function paragraph(text) {
    text = String(text || '').replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (!text) return '';
    return '<p>' + escapeText(text) + '</p>';
  }

  function heading(text, level) {
    level = level || 2;
    return '<h' + level + '>' + escapeText(text) + '</h' + level + '>';
  }

  function smartJoin(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (isCjkChar(a.charAt(a.length - 1)) || isCjkChar(b.charAt(0))) return a + b;
    return a + ' ' + b;
  }

  function looksLikeChapter(line, allowMarkdown) {
    var t = ER.trim(line);
    if (!t || t.length > 60) return null;
    var plain = t.replace(/^#{1,6}\s*/, '');
    if (!plain || plain.length > 60) return null;
    if (/[。！？!?；;]$/.test(plain)) return null;

    if (/^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]{1,14}\s*[章回节節卷部篇集话話幕](?:\s|[:：、.．\-—]|$)/.test(plain)) {
      return plain;
    }
    if (/^(序章|序言|前言|后记|后記|尾声|尾聲|楔子|番外|引子|终章|終章|目录|目錄)(?:\s|[:：、.．\-—]|$)/.test(plain)) {
      return plain;
    }
    if (/^chapter\s+[0-9ivxlcdm]+(?:\b|[:：.\-—])/i.test(plain)) return plain;
    if (/^(prologue|epilogue|preface|afterword|part\s+[0-9ivxlcdm]+)\b/i.test(plain)) return plain;
    if (allowMarkdown && /^#{1,3}\s+\S/.test(t)) return plain;
    return null;
  }

  function splitSentences(text, target) {
    var out = [];
    var start = 0;
    var n = text.length;
    var lastCut = 0;
    for (var i = 0; i < n; i++) {
      var ch = text.charAt(i);
      if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' || ch === '；' || ch === ';') {
        lastCut = i + 1;
      }
      if (i - start >= target && lastCut > start) {
        out.push(text.substring(start, lastCut));
        start = lastCut;
      }
    }
    if (start < n) out.push(text.substring(start));
    if (out.length === 1 && text.length > target * 2) {
      /* A line with no punctuation at all still needs to be broken up. */
      var hard = [];
      for (var h = 0; h < text.length; h += target) hard.push(text.substring(h, h + target));
      return hard;
    }
    return out;
  }

  function textToParagraphs(lines, useBlankBlocks) {
    var out = [];
    if (useBlankBlocks) {
      var block = [];
      var flush = function () {
        if (!block.length) return;
        var joined = '';
        for (var i = 0; i < block.length; i++) joined = smartJoin(joined, block[i]);
        block = [];
        if (!joined) return;
        if (joined.length > 700) {
          var pieces = splitSentences(joined, 520);
          for (var p = 0; p < pieces.length; p++) {
            var html = paragraph(pieces[p]);
            if (html) out.push(html);
          }
        } else {
          var h = paragraph(joined);
          if (h) out.push(h);
        }
      };
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].replace(/^[\s\u3000]+/, '').replace(/[\s\u3000]+$/, '');
        if (!line) {
          flush();
        } else {
          block.push(line);
        }
      }
      flush();
    } else {
      for (var j = 0; j < lines.length; j++) {
        var l = lines[j].replace(/^[\s\u3000]+/, '').replace(/[\s\u3000]+$/, '');
        if (!l) continue;
        if (l.length > 1400) {
          var pieces = splitSentences(l, 700);
          for (var q = 0; q < pieces.length; q++) {
            var piece = paragraph(pieces[q]);
            if (piece) out.push(piece);
          }
        } else {
          var para = paragraph(l);
          if (para) out.push(para);
        }
      }
    }
    return out;
  }

  /* -------------------------------------------------------------- Markdown */

  function inlineMarkdown(text) {
    var code = [];
    text = escapeText(text);
    text = text.replace(/`([^`]+)`/g, function (m, p1) {
      code.push('<code>' + p1 + '</code>');
      return '\u0001' + (code.length - 1) + '\u0002';
    });
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    text = text.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
    text = text.replace(/\u0001(\d+)\u0002/g, function (m, idx) {
      return code[Number(idx)] || '';
    });
    return text;
  }

  function renderMarkdown(lines) {
    var out = [];
    var i = 0;
    var inFence = false;
    var fence = [];
    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.replace(/^\s+|\s+$/g, '');
      if (/^```/.test(trimmed)) {
        if (inFence) {
          out.push('<pre><code>' + escapeText(fence.join('\n')) + '</code></pre>');
          fence = [];
          inFence = false;
        } else {
          inFence = true;
          fence = [];
        }
        i++;
        continue;
      }
      if (inFence) {
        fence.push(line);
        i++;
        continue;
      }
      if (!trimmed) { i++; continue; }
      var h = /^(#{1,6})\s+(.*)$/.exec(trimmed);
      if (h) {
        var level = h[1].length;
        out.push('<h' + level + '>' + inlineMarkdown(h[2]) + '</h' + level + '>');
        i++;
        continue;
      }
      if (/^([-*_])\s*\1\s*\1[\s\-*_]*$/.test(trimmed)) {
        out.push('<hr />');
        i++;
        continue;
      }
      if (/^>\s?/.test(trimmed)) {
        var quote = [];
        while (i < lines.length && /^>\s?/.test(lines[i].replace(/^\s+/, ''))) {
          quote.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push('<blockquote><p>' + inlineMarkdown(quote.join(' ')) + '</p></blockquote>');
        continue;
      }
      var ul = /^[-*+]\s+/.test(trimmed);
      var ol = /^\d{1,3}[.)]\s+/.test(trimmed);
      if (ul || ol) {
        var tag = ul ? 'ul' : 'ol';
        var items = [];
        while (i < lines.length) {
          var l = lines[i].replace(/^\s+|\s+$/g, '');
          var m = ul ? /^[-*+]\s+(.*)$/.exec(l) : /^\d{1,3}[.)]\s+(.*)$/.exec(l);
          if (!m) break;
          items.push('<li>' + inlineMarkdown(m[1]) + '</li>');
          i++;
        }
        out.push('<' + tag + '>' + items.join('') + '</' + tag + '>');
        continue;
      }
      var para = [];
      while (i < lines.length) {
        var t = lines[i].replace(/^\s+|\s+$/g, '');
        if (!t || /^(#{1,6})\s+/.test(t) || /^```/.test(t) || /^[-*+]\s+/.test(t) ||
            /^\d{1,3}[.)]\s+/.test(t) || /^>\s?/.test(t)) break;
        para.push(t);
        i++;
      }
      if (para.length) {
        var joined = para.join(isCjkChar(para[0].charAt(0)) ? '' : ' ');
        out.push('<p>' + inlineMarkdown(joined) + '</p>');
      }
    }
    if (inFence && fence.length) {
      out.push('<pre><code>' + escapeText(fence.join('\n')) + '</code></pre>');
    }
    return out.join('\n');
  }

  /* ---------------------------------------------------------- book metadata */

  function detectMetadata(lines, filename) {
    var fallback = filename.replace(/\.[^.]+$/, '');
    var first = '', second = '';
    for (var i = 0; i < lines.length && i < 30; i++) {
      var t = ER.trim(lines[i]);
      if (!t) continue;
      if (!first) first = t;
      else if (!second) second = t;
    }
    var title = fallback;
    var author = '未知作者';

    if (first && first.length <= 42 && !looksLikeChapter(first, false) &&
        !/[。！？!?]$/.test(first) && !/^(作者|著者|author)\b/i.test(first)) {
      title = first.replace(/^(书名|書名)\s*[:：]\s*/, '').replace(/^#{1,6}\s*/, '');
    }

    for (var j = 0; j < lines.length && j < 40; j++) {
      var line = ER.trim(lines[j]);
      var m = /^(作者|著者|作\s*者|author)\s*[:：]?\s*(.+)$/i.exec(line);
      if (m && m[2] && m[2].length <= 40) {
        author = m[2].replace(/[（(].*?[）)]/g, '').replace(/[著編编译]/g, '').trim();
        break;
      }
    }
    if (author === '未知作者') {
      var candidate = '';
      for (var k = 0; k < lines.length && k < 10; k++) {
        var v = ER.trim(lines[k]);
        if (v && v !== first) { candidate = v; break; }
      }
      if (candidate && candidate.length <= 24 && !looksLikeChapter(candidate, false) &&
          !/[，,。；;：:]/.test(candidate) && !/^(序|前言|目录|目錄)/.test(candidate) &&
          !/^\d/.test(candidate)) {
        author = candidate;
      }
    }

    return {
      title: ER.cleanTitle(title, fallback),
      author: author || '未知作者'
    };
  }

  /* --------------------------------------------------------------- TXT book */

  function buildChapters(lines, allowMarkdown) {
    var chapters = [];
    var current = null;
    var preface = [];
    var sawHeading = false;

    function flush() {
      if (!current) return;
      var html;
      if (allowMarkdown) {
        html = renderMarkdown(current.lines);
      } else {
        var nonEmpty = 0;
        for (var b = 0; b < current.lines.length; b++) {
          if (ER.trim(current.lines[b])) nonEmpty++;
        }
        var useBlocks = current.blankCount >= Math.max(2, Math.floor(nonEmpty * 0.02));
        html = textToParagraphs(current.lines, useBlocks);
        html = html.join('\n');
      }
      var title = current.title;
      if (title) html = heading(title, 2) + '\n' + html;
      var chars = ER.htmlCharCount(html);
      if (chars > 0 || /<img/i.test(html)) {
        chapters.push({ title: title || '正文', html: html, chars: chars });
      }
      current = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/\r$/, '');
      var title = looksLikeChapter(raw, allowMarkdown);
      if (title) {
        sawHeading = true;
        flush();
        if (!chapters.length && preface.length) {
          var preHtml = allowMarkdown ? renderMarkdown(preface) : textToParagraphs(preface, true).join('\n');
          var preChars = ER.htmlCharCount(preHtml);
          if (preChars > 160) {
            chapters.push({ title: '卷首', html: preHtml, chars: preChars });
          }
          preface = [];
        }
        current = { title: title, lines: [], blankCount: 0 };
        continue;
      }
      if (current) {
        if (!ER.trim(raw)) current.blankCount++;
        current.lines.push(raw);
      } else {
        preface.push(raw);
      }
    }
    flush();

    if (!sawHeading && preface.length) {
      var fallbackHtml = allowMarkdown ? renderMarkdown(preface) : null;
      if (!allowMarkdown) {
        var ne = 0;
        for (var p = 0; p < preface.length; p++) if (ER.trim(preface[p])) ne++;
        var blocks = preface.filter? null : null;
        var useBlocks2 = countBlank(preface) >= Math.max(2, Math.floor(ne * 0.02));
        fallbackHtml = textToParagraphs(preface, useBlocks2).join('\n');
      }
      var fChars = ER.htmlCharCount(fallbackHtml);
      if (fChars > 0) chapters.push({ title: '正文', html: fallbackHtml, chars: fChars });
    }

    return chapters;
  }

  function countBlank(lines) {
    var n = 0;
    for (var i = 0; i < lines.length; i++) if (!ER.trim(lines[i])) n++;
    return n;
  }

  function splitLongChapters(chapters, maxChars) {
    var out = [];
    for (var i = 0; i < chapters.length; i++) {
      var ch = chapters[i];
      if (ch.chars <= maxChars) {
        out.push(ch);
        continue;
      }
      var holder = document.createElement('div');
      holder.innerHTML = ch.html;
      var blocks = ER.toArray(holder.childNodes);
      var part = document.createElement('div');
      var partChars = 0;
      var partIndex = 1;
      var titleBase = ch.title;
      var flushPart = function () {
        if (!partChars) return;
        out.push({
          title: titleBase + (partIndex > 1 ? '（' + partIndex + '）' : ''),
          html: part.innerHTML,
          chars: ER.htmlCharCount(part.innerHTML)
        });
        part = document.createElement('div');
        partChars = 0;
        partIndex++;
      };
      for (var b = 0; b < blocks.length; b++) {
        part.appendChild(blocks[b]);
        var c = blocks[b].nodeType === 1
          ? ER.htmlCharCount(blocks[b].innerHTML || ER.textOf(blocks[b]))
          : String(blocks[b].nodeValue || '').length;
        partChars += c;
        if (partChars >= maxChars) flushPart();
      }
      flushPart();
    }
    return out;
  }

  ER.parsePlainText = function (bytes, filename) {
    var decoded = ER.decodeText(bytes);
    var text = decoded.text
      .replace(/\r\n?/g, '\n')
      .replace(/\u0000/g, '')
      .replace(/^\uFEFF/, '');
    if (!ER.trim(text)) throw new Error('文本文件为空');
    var ext = ER.extensionOf(filename);
    var allowMarkdown = ext === 'md' || ext === 'markdown' || ext === 'mdown';
    var lines = text.split('\n');
    var meta = detectMetadata(lines, filename);
    var chapters = buildChapters(lines, allowMarkdown);
    if (!chapters.length) throw new Error('没有识别到可阅读的正文');
    if (chapters.length > 1 && meta.title && chapters[0].title === meta.title) {
      chapters[0].title = '卷首';
    }
    chapters = splitLongChapters(chapters, 32000);

    var total = 0;
    var toc = [];
    for (var i = 0; i < chapters.length; i++) {
      total += chapters[i].chars;
      toc.push({ chapterIndex: i, title: chapters[i].title, level: 0 });
    }

    return {
      title: meta.title,
      author: meta.author,
      format: allowMarkdown ? 'MD' : 'TXT',
      encoding: decoded.encoding,
      chapters: chapters,
      toc: toc,
      totalChars: total
    };
  };

  /* -------------------------------------------------------------- HTML book */

  ER.parseHtmlBook = function (bytes, filename) {
    var decoded = ER.decodeText(bytes);
    var doc = ER.parseHtml(decoded.text);
    var body = doc.body || doc.documentElement;
    if (!body) throw new Error('HTML 文件为空');
    var title = '';
    var docTitle = doc.title || '';
    var metas = ER.findAllByLocal(doc, 'meta');
    var author = '';
    for (var i = 0; i < metas.length; i++) {
      var name = (ER.attr(metas[i], 'name') || '').toLowerCase();
      if (name === 'author' && !author) author = ER.attr(metas[i], 'content') || '';
      if (name === 'title' && !docTitle) docTitle = ER.attr(metas[i], 'content') || '';
    }
    var sanitized = ER.sanitizeToHtml(body, {
      resolveImage: function (src) {
        return /^data:image\//i.test(src) ? src : null;
      }
    });
    if (!ER.htmlCharCount(sanitized)) throw new Error('HTML 文件中没有文字内容');
    var firstHeading = ER.firstHeadingText(sanitized);
    title = ER.cleanTitle(docTitle || firstHeading, filename);
    if (!/^(未知作者|)$/.test(author)) author = ER.cleanTitle(author, '');
    if (!author) author = '未知作者';

    var parts = ER.splitHtmlByHeadings(sanitized, 100);
    if (parts.length < 2 && ER.htmlCharCount(sanitized) > 60000) {
      parts = ER.splitHtmlBySize(sanitized, 30000);
    }
    var chapters = [];
    for (var p = 0; p < parts.length; p++) {
      var chars = ER.htmlCharCount(parts[p].html);
      if (!chars) continue;
      var partTitle = parts[p].title;
      if (!partTitle || partTitle === '续') {
        partTitle = title + (p > 0 ? '（' + (p + 1) + '）' : '');
      }
      chapters.push({
        title: ER.cleanTitle(partTitle || title, '第 ' + (chapters.length + 1) + ' 节'),
        html: parts[p].html,
        chars: chars
      });
    }
    if (!chapters.length) throw new Error('HTML 文件中没有文字内容');

    var total = 0;
    var toc = [];
    for (var c = 0; c < chapters.length; c++) {
      total += chapters[c].chars;
      toc.push({ chapterIndex: c, title: chapters[c].title, level: 0 });
    }
    return {
      title: title,
      author: author,
      format: 'HTML',
      encoding: decoded.encoding,
      chapters: chapters,
      toc: toc,
      totalChars: total
    };
  };
})(window);
