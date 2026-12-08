/*
 * HTML / XHTML cleanup for reading.
 * Only a small, safe allow-list of tags survives. Inline styles, scripts,
 * external images and links are removed so a book can render offline and
 * without any network request.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

  var DROP = {
    script: 1, style: 1, iframe: 1, object: 1, embed: 1, applet: 1,
    form: 1, input: 1, button: 1, select: 1, option: 1, textarea: 1,
    link: 1, meta: 1, base: 1, title: 1, head: 1, audio: 1, video: 1,
    canvas: 1, map: 1, area: 1, frame: 1, frameset: 1, noframes: 1,
    template: 1, math: 1, param: 1, source: 1, track: 1
  };

  var KEEP = {
    p: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    blockquote: 1, ul: 1, ol: 1, li: 1, pre: 1, hr: 1, br: 1,
    table: 1, thead: 1, tbody: 1, tfoot: 1, tr: 1, th: 1, td: 1,
    caption: 1, dl: 1, dt: 1, dd: 1, figure: 1, figcaption: 1,
    b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, strike: 1, del: 1,
    ins: 1, code: 1, kbd: 1, samp: 1, var: 1, mark: 1, small: 1,
    big: 1, sub: 1, sup: 1, ruby: 1, rt: 1, rp: 1, cite: 1, q: 1,
    abbr: 1, acronym: 1, dfn: 1, time: 1, span: 1
  };

  var BLOCK = {
    p: 1, div: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    blockquote: 1, ul: 1, ol: 1, li: 1, pre: 1, hr: 1, table: 1,
    thead: 1, tbody: 1, tfoot: 1, tr: 1, th: 1, td: 1, caption: 1,
    dl: 1, dt: 1, dd: 1, figure: 1, figcaption: 1, section: 1,
    article: 1, header: 1, footer: 1, main: 1, aside: 1, nav: 1,
    center: 1, address: 1
  };

  var INLINE_GENERIC = {
    font: 1, span: 1, a: 1, nobr: 1, tt: 1, label: 1, br: 1,
    blink: 1, marquee: 1
  };

  /* ---------------------------------------------------------------- parsing */

  ER.parseHtml = function (text) {
    var holder;
    if (typeof global.DOMParser !== 'undefined') {
      try {
        var doc = new global.DOMParser().parseFromString(text, 'text/html');
        if (doc && doc.body) return doc;
      } catch (e) { /* fall through */ }
    }
    holder = document.createElement('div');
    holder.innerHTML = text;
    return holder;
  };

  ER.parseXml = function (text) {
    if (typeof global.DOMParser !== 'undefined') {
      try {
        var doc = new global.DOMParser().parseFromString(text, 'application/xml');
        if (doc && doc.documentElement &&
            !doc.getElementsByTagName('parsererror').length) {
          return doc;
        }
      } catch (e) { /* fall through */ }
    }
    return null;
  };

  ER.localName = function (node) {
    if (!node) return '';
    if (node.localName) return String(node.localName).toLowerCase();
    var name = node.nodeName || node.tagName || '';
    var idx = name.indexOf(':');
    return (idx >= 0 ? name.substring(idx + 1) : name).toLowerCase();
  };

  ER.findAllByLocal = function (root, name) {
    var out = [];
    if (!root) return out;
    name = name.toLowerCase();
    var all = root.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      if (ER.localName(all[i]) === name) out.push(all[i]);
    }
    return out;
  };

  ER.firstByLocal = function (root, name) {
    var list = ER.findAllByLocal(root, name);
    return list.length ? list[0] : null;
  };

  ER.attr = function (node, name) {
    if (!node || !node.getAttribute) return null;
    var value = node.getAttribute(name);
    if (value === null && node.getAttributeNS) {
      try { value = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href'); } catch (e) { /* ignore */ }
    }
    return value;
  };

  /* --------------------------------------------------------------- sanitizer */

  function appendText(target, text, inPre) {
    if (!text) return;
    if (!inPre) text = text.replace(/[\t\r\n ]+/g, ' ');
    if (!text) return;
    target.appendChild(document.createTextNode(text));
  }

  function hasBlockChild(node) {
    var child = node.firstChild;
    while (child) {
      if (child.nodeType === 1) {
        var tag = ER.localName(child);
        if (BLOCK[tag] || tag === 'div' || tag === 'section' || tag === 'article') return true;
      }
      child = child.nextSibling;
    }
    return false;
  }

  function hasMeaningfulContent(node) {
    if (ER.textOf(node).replace(/[\s\u00a0]/g, '')) return true;
    var imgs = node.getElementsByTagName('img');
    if (imgs.length) return true;
    var brs = node.getElementsByTagName('br');
    if (brs.length) return true;
    return false;
  }

  function findSvgImage(node) {
    var images = ER.findAllByLocal(node, 'image');
    if (!images.length) return null;
    var href = ER.attr(images[0], 'xlink:href') || ER.attr(images[0], 'href');
    return href || null;
  }

  function makeImage(src, alt, opts) {
    var url = opts.resolveImage ? opts.resolveImage(src) : null;
    if (!url) {
      var missing = document.createElement('span');
      missing.className = 'img-missing';
      missing.appendChild(document.createTextNode(alt ? '[图片：' + alt + ']' : '[图片]'));
      return missing;
    }
    if (url.length > 4.2 * 1024 * 1024) {
      var tooBig = document.createElement('span');
      tooBig.className = 'img-missing';
      tooBig.appendChild(document.createTextNode(alt ? '[图片较大，已省略：' + alt + ']' : '[图片较大，已省略]'));
      return tooBig;
    }
    var img = document.createElement('img');
    img.className = 'book-img';
    img.setAttribute('src', url);
    img.setAttribute('alt', alt || '');
    return img;
  }

  function sanitizeChildren(source, target, opts, inPre) {
    var child = source.firstChild;
    while (child) {
      var next = child.nextSibling;
      sanitizeNode(child, target, opts, inPre);
      child = next;
    }
  }

  function sanitizeNode(node, target, opts, inPre) {
    if (node.nodeType === 3) {
      appendText(target, node.nodeValue, inPre);
      return;
    }
    if (node.nodeType !== 1) return;

    var tag = ER.localName(node);

    if (DROP[tag]) return;

    if (tag === 'br') {
      target.appendChild(document.createElement('br'));
      return;
    }
    if (tag === 'hr') {
      target.appendChild(document.createElement('hr'));
      return;
    }
    if (tag === 'img' || tag === 'image') {
      var src = ER.attr(node, 'src') || ER.attr(node, 'xlink:href') || ER.attr(node, 'href');
      if (src) {
        var alt = ER.attr(node, 'alt') || '';
        target.appendChild(makeImage(src, alt, opts));
      } else {
        var ph = document.createElement('span');
        ph.className = 'img-missing';
        ph.appendChild(document.createTextNode('[图片]'));
        target.appendChild(ph);
      }
      return;
    }
    if (tag === 'svg') {
      var svgSrc = findSvgImage(node);
      if (svgSrc) {
        target.appendChild(makeImage(svgSrc, ER.attr(node, 'aria-label') || '', opts));
      }
      return;
    }
    if (tag === 'a') {
      /* Keep the words, drop the link: external taps must not leave the book. */
      sanitizeChildren(node, target, opts, inPre);
      return;
    }
    if (tag === 'div' || tag === 'section' || tag === 'article' ||
        tag === 'header' || tag === 'footer' || tag === 'main' ||
        tag === 'aside' || tag === 'nav' || tag === 'address') {
      if (hasBlockChild(node)) {
        sanitizeChildren(node, target, opts, inPre);
      } else {
        var para = document.createElement('p');
        sanitizeChildren(node, para, opts, inPre);
        if (hasMeaningfulContent(para)) target.appendChild(para);
      }
      return;
    }
    if (tag === 'center') {
      var center = document.createElement('div');
      center.className = 'center';
      sanitizeChildren(node, center, opts, inPre);
      if (hasMeaningfulContent(center)) target.appendChild(center);
      return;
    }
    if (INLINE_GENERIC[tag] || tag === 'span') {
      sanitizeChildren(node, target, opts, inPre);
      return;
    }
    if (tag === 'wbr') return;

    if (KEEP[tag]) {
      var copy = document.createElement(tag);
      if (tag === 'td' || tag === 'th') {
        var colspan = ER.attr(node, 'colspan');
        var rowspan = ER.attr(node, 'rowspan');
        if (colspan && /^\d{1,2}$/.test(colspan)) copy.setAttribute('colspan', colspan);
        if (rowspan && /^\d{1,2}$/.test(rowspan)) copy.setAttribute('rowspan', rowspan);
      }
      if (tag === 'ol') {
        var start = ER.attr(node, 'start');
        if (start && /^-?\d{1,4}$/.test(start)) copy.setAttribute('start', start);
      }
      if (tag === 'q') {
        copy.appendChild(document.createTextNode('“'));
        sanitizeChildren(node, copy, opts, inPre);
        copy.appendChild(document.createTextNode('”'));
      } else {
        sanitizeChildren(node, copy, opts, inPre || tag === 'pre');
      }
      if ((tag === 'p' || tag === 'li' || tag === 'blockquote' || tag === 'figure' ||
           tag === 'figcaption' || tag === 'td' || tag === 'th') && !hasMeaningfulContent(copy)) {
        return;
      }
      target.appendChild(copy);
      return;
    }

    /* Unknown block-ish element: keep its text, drop the wrapper. */
    sanitizeChildren(node, target, opts, inPre);
  }

  /*
   * options:
   *   resolveImage(src) -> data URL or null
   *   bodyOnly (default true)
   * Returns an HTML string of safe block-level content.
   */
  ER.sanitizeToHtml = function (root, options) {
    var opts = options || {};
    var source = root;
    if (!source) return '';
    if (source.nodeType === 9) {
      source = source.body || source.documentElement;
    }
    if (!source) return '';
    var holder = document.createElement('div');
    sanitizeChildren(source, holder, opts, false);
    return holder.innerHTML;
  };

  ER.stripTags = function (html) {
    var holder = document.createElement('div');
    holder.innerHTML = html || '';
    return ER.textOf(holder);
  };

  ER.htmlCharCount = function (html) {
    var text = ER.stripTags(html);
    var count = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code > 32 && code !== 0x00A0 && code !== 0x3000) count++;
    }
    return count;
  };

  ER.firstHeadingText = function (html) {
    var holder = document.createElement('div');
    holder.innerHTML = html || '';
    var tags = ['h1', 'h2', 'h3', 'h4'];
    for (var t = 0; t < tags.length; t++) {
      var nodes = holder.getElementsByTagName(tags[t]);
      for (var i = 0; i < nodes.length; i++) {
        var text = ER.collapseSpace(ER.textOf(nodes[i]));
        if (text) return text.substring(0, 120);
      }
    }
    return '';
  };

  function boldTextOf(node) {
    var parts = [];
    var all = node.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      var tag = ER.localName(all[i]);
      if (tag === 'b' || tag === 'strong') {
        var text = ER.collapseSpace(ER.textOf(all[i]));
        if (text) parts.push(text);
      }
    }
    return ER.collapseSpace(parts.join(' '));
  }

  /*
   * Some MOBI/HTML books style chapter titles as a bold paragraph instead of
   * <h1>. Look at the first few block elements for a short heading-like line.
   */
  ER.guessBlockHeading = function (html) {
    var holder = document.createElement('div');
    holder.innerHTML = html || '';
    var nodes = holder.childNodes;
    var seen = 0;
    for (var i = 0; i < nodes.length && seen < 14; i++) {
      var node = nodes[i];
      if (node.nodeType !== 1) continue;
      var tag = ER.localName(node);
      if (tag === 'script' || tag === 'style') continue;
      seen++;
      var text = ER.collapseSpace(ER.textOf(node));
      if (!text) continue;
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        return text.substring(0, 120);
      }
      if (tag !== 'p' && tag !== 'div') continue;
      if (text.length > 80) continue;
      if (/^(chapter|part|book|prologue|epilogue|afterword|preface)\b/i.test(text) ||
          /^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]{1,14}\s*[章回节節卷部篇]/.test(text)) {
        return text.substring(0, 120);
      }
      if (/[。！？!?]$/.test(text)) continue;
      var bold = boldTextOf(node).replace(/\s/g, '');
      var plain = text.replace(/\s/g, '');
      if (bold && plain && bold.length >= plain.length * 0.8) {
        return text.substring(0, 120);
      }
    }
    return '';
  };

  ER.cleanTitle = function (title, fallback) {
    var text = ER.collapseSpace(String(title || '')).replace(/^[\s:：·\-–—]+|[\s:：·\-–—]+$/g, '');
    if (!text) text = String(fallback || '').replace(/\.[^.]+$/, '');
    return text.substring(0, 120);
  };

  /*
   * Split an HTML fragment into block-aligned chunks. Used as a safety net
   * for books that put a whole novel into one spine item / one HTML file.
   */
  ER.splitHtmlBySize = function (html, maxChars) {
    var holder = document.createElement('div');
    holder.innerHTML = html || '';
    var parts = [];
    var current = document.createElement('div');
    var currentChars = 0;
    var child = holder.firstChild;

    function flush() {
      if (!hasMeaningfulContent(current)) return;
      parts.push({
        title: '',
        html: current.innerHTML,
        chars: ER.htmlCharCount(current.innerHTML)
      });
      current = document.createElement('div');
      currentChars = 0;
    }

    while (child) {
      var next = child.nextSibling;
      current.appendChild(child);
      if (child.nodeType === 3) currentChars += child.nodeValue.length;
      else if (child.nodeType === 1) currentChars += ER.textOf(child).length;
      if (currentChars >= (maxChars || 30000)) flush();
      child = next;
    }
    flush();
    if (!parts.length) {
      parts.push({ title: '', html: html || '<p></p>', chars: ER.htmlCharCount(html || '') });
    }
    return parts;
  };

  /*
   * Split an HTML fragment at h1/h2/h3 boundaries. Used for single-file
   * HTML books and unusually large EPUB spine items.
   */
  ER.splitHtmlByHeadings = function (html, minPartChars) {
    var holder = document.createElement('div');
    holder.innerHTML = html || '';
    var parts = [];
    var useH1 = holder.getElementsByTagName('h1').length > 0;
    var current = document.createElement('div');
    var currentTitle = '';
    var currentChars = 0;
    var child = holder.firstChild;

    function flush() {
      if (!hasMeaningfulContent(current)) return;
      parts.push({
        title: currentTitle || (parts.length ? '续' : ''),
        html: current.innerHTML,
        chars: ER.htmlCharCount(current.innerHTML)
      });
      current = document.createElement('div');
      currentChars = 0;
    }

    while (child) {
      var next = child.nextSibling;
      var tag = child.nodeType === 1 ? ER.localName(child) : '';
      var isHeading = useH1 ? (tag === 'h1') : (tag === 'h1' || tag === 'h2' || tag === 'h3');
      if (isHeading && currentChars >= (minPartChars || 400)) {
        flush();
        currentTitle = ER.collapseSpace(ER.textOf(child)).substring(0, 120);
      }
      if (isHeading && !currentTitle) {
        currentTitle = ER.collapseSpace(ER.textOf(child)).substring(0, 120);
      }
      current.appendChild(child);
      if (child.nodeType === 3) currentChars += child.nodeValue.length;
      else if (child.nodeType === 1) currentChars += ER.htmlCharCount(child.innerHTML || ER.textOf(child));
      child = next;
    }
    flush();
    if (!parts.length) {
      parts.push({ title: '', html: '<p></p>', chars: 0 });
    }
    return parts;
  };
})(window);
