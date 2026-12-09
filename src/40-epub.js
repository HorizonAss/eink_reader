/*
 * EPUB 2/3 importer.
 * Reads the ZIP container, OPF package, spine, NCX / EPUB3 navigation and
 * embedded raster images. No network access is used.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};
  ER.CONTENT_VERSION = 2;

  function text(el) {
    return ER.collapseSpace(ER.textOf(el));
  }

  function directChildren(parent, localName) {
    var out = [];
    if (!parent) return out;
    var child = parent.firstChild;
    while (child) {
      if (child.nodeType === 1 && ER.localName(child) === localName) out.push(child);
      child = child.nextSibling;
    }
    return out;
  }

  function parseContainerRootPath(zip) {
    var xml = zip.text('META-INF/container.xml');
    if (!xml) throw new Error('不是有效的 EPUB：缺少 META-INF/container.xml');
    var doc = ER.parseXml(xml);
    var rootfile = doc ? ER.firstByLocal(doc, 'rootfile') : null;
    var path = rootfile ? ER.attr(rootfile, 'full-path') : null;
    if (!path) {
      var m = /full-path\s*=\s*["']([^"']+)["']/i.exec(xml);
      if (m) path = m[1];
    }
    if (!path) throw new Error('EPUB 容器中没有找到 OPF 包文件');
    return decodeHref(path).replace(/^\/+/, '');
  }

  function decodeHref(href) {
    try { return decodeURIComponent(href); } catch (e) { return href; }
  }

  function checkDrm(zip) {
    if (zip.has('META-INF/rights.xml')) {
      throw new Error('这本 EPUB 带有 DRM 版权保护，无法解析');
    }
    var enc = zip.text('META-INF/encryption.xml');
    if (enc && /http:\/\/www\.w3\.org\/2001\/04\/xmlenc#aes/i.test(enc)) {
      throw new Error('这本 EPUB 带有 DRM 加密，无法解析');
    }
  }

  function readMetadata(doc, opfPath, filename) {
    var title = '';
    var author = '';
    var language = '';
    var ids = [];
    if (doc) {
      var titles = ER.findAllByLocal(doc, 'title');
      for (var i = 0; i < titles.length && !title; i++) {
        if (titles[i].parentNode && ER.localName(titles[i].parentNode) === 'metadata') {
          title = text(titles[i]);
        }
      }
      if (!title && titles.length) title = text(titles[0]);
      var creators = ER.findAllByLocal(doc, 'creator');
      var names = [];
      for (var c = 0; c < creators.length; c++) {
        var name = text(creators[c]);
        if (name) names.push(name);
      }
      author = names.join('、');
      var langs = ER.findAllByLocal(doc, 'language');
      if (langs.length) language = text(langs[0]);
      var identifiers = ER.findAllByLocal(doc, 'identifier');
      for (var d = 0; d < identifiers.length; d++) {
        var idv = text(identifiers[d]);
        if (idv) ids.push(idv);
      }
    }
    if (!title) {
      title = filename.replace(/\.[^.]+$/, '');
    }
    return {
      title: ER.cleanTitle(title, filename),
      author: author || '未知作者',
      language: language,
      identifiers: ids
    };
  }

  function parseManifest(doc) {
    var items = [];
    var nodes = doc ? ER.findAllByLocal(doc, 'item') : [];
    for (var i = 0; i < nodes.length; i++) {
      var id = ER.attr(nodes[i], 'id');
      var href = ER.attr(nodes[i], 'href');
      if (!id || !href) continue;
      items.push({
        id: id,
        href: decodeHref(href),
        mediaType: ER.attr(nodes[i], 'media-type') || '',
        properties: ER.attr(nodes[i], 'properties') || ''
      });
    }
    return items;
  }

  function parseSpine(doc) {
    var out = [];
    var nodes = doc ? ER.findAllByLocal(doc, 'itemref') : [];
    for (var i = 0; i < nodes.length; i++) {
      var idref = ER.attr(nodes[i], 'idref');
      if (!idref) continue;
      out.push({
        idref: idref,
        linear: ER.attr(nodes[i], 'linear') !== 'no'
      });
    }
    return out;
  }

  function fallbackManifest(xml) {
    var items = [];
    var re = /<item\b([^>]*)\/?>/gi;
    var m;
    while ((m = re.exec(xml))) {
      var attrs = m[1];
      var id = /id\s*=\s*"([^"]*)"|id\s*=\s*'([^']*)'/i.exec(attrs);
      var href = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(attrs);
      var type = /media-type\s*=\s*"([^"]*)"|media-type\s*=\s*'([^']*)'/i.exec(attrs);
      if (id && href) {
        items.push({
          id: id[1] || id[2],
          href: decodeHref(href[1] || href[2]),
          mediaType: type ? (type[1] || type[2]) : '',
          properties: ''
        });
      }
    }
    return items;
  }

  function fallbackSpine(xml) {
    var out = [];
    var re = /<itemref\b([^>]*)\/?>/gi;
    var m;
    while ((m = re.exec(xml))) {
      var attrs = m[1];
      var idref = /idref\s*=\s*"([^"]*)"|idref\s*=\s*'([^']*)'/i.exec(attrs);
      var linear = /linear\s*=\s*"([^"]*)"|linear\s*=\s*'([^']*)'/i.exec(attrs);
      if (idref) out.push({ idref: idref[1] || idref[2], linear: !linear || (linear[1] || linear[2]) !== 'no' });
    }
    return out;
  }

  function fallbackTitle(xml) {
    var m = /<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i.exec(xml);
    if (!m) return '';
    return ER.collapseSpace(ER.stripTags(m[1]));
  }

  function fallbackCreator(xml) {
    var re = /<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/gi;
    var names = [];
    var m;
    while ((m = re.exec(xml))) {
      var v = ER.collapseSpace(ER.stripTags(m[1]));
      if (v) names.push(v);
    }
    return names.join('、');
  }

  function navPointList(navMap) {
    var out = [];
    function walk(parent, level) {
      var points = directChildren(parent, 'navpoint');
      for (var i = 0; i < points.length; i++) {
        var point = points[i];
        var labelEl = directChildren(point, 'navlabel')[0];
        var label = labelEl ? text(labelEl) : '';
        var content = directChildren(point, 'content')[0];
        var src = content ? ER.attr(content, 'src') : '';
        if (src) out.push({ src: src, label: label, level: level });
        walk(point, level + 1);
      }
    }
    if (navMap) walk(navMap, 1);
    return out;
  }

  function parseNcx(xml, ncxPath) {
    if (!xml) return [];
    var doc = ER.parseXml(xml);
    if (!doc) {
      /* Very lenient fallback: navPoint / navLabel / content in order. */
      var out = [];
      var re = /<navPoint\b[\s\S]*?<navLabel>\s*<text>([\s\S]*?)<\/text>\s*<\/navLabel>[\s\S]*?<content\b[^>]*src\s*=\s*["']([^"']+)["']/gi;
      var m;
      while ((m = re.exec(xml))) {
        out.push({ src: m[2], label: ER.collapseSpace(ER.stripTags(m[1])), level: 1 });
      }
      return mapTocPaths(out, ncxPath);
    }
    var navMap = ER.firstByLocal(doc, 'navmap');
    return mapTocPaths(navPointList(navMap), ncxPath);
  }

  function parseEpub3Nav(xml, navPath) {
    if (!xml) return [];
    var doc = ER.parseHtml(xml);
    var navs = ER.findAllByLocal(doc, 'nav');
    var chosen = null;
    for (var i = 0; i < navs.length; i++) {
      var type = ER.attr(navs[i], 'epub:type') || ER.attr(navs[i], 'type') || '';
      if (/toc|目录/i.test(type)) { chosen = navs[i]; break; }
    }
    if (!chosen && navs.length) chosen = navs[0];
    if (!chosen) return [];
    var links = ER.findAllByLocal(chosen, 'a');
    var out = [];
    for (var j = 0; j < links.length; j++) {
      var href = ER.attr(links[j], 'href');
      if (!href) continue;
      var level = 1;
      var p = links[j].parentNode;
      while (p && p !== chosen) {
        if (ER.localName(p) === 'ol' || ER.localName(p) === 'ul') level++;
        p = p.parentNode;
      }
      out.push({ src: href, label: ER.collapseSpace(ER.textOf(links[j])), level: level });
    }
    return mapTocPaths(out, navPath);
  }

  function mapTocPaths(entries, basePath) {
    var out = [];
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e.src) continue;
      var raw = String(e.src);
      var hash = raw.indexOf('#');
      var anchor = hash >= 0 ? raw.substring(hash + 1) : '';
      try { anchor = decodeURIComponent(anchor); } catch (err) { /* keep raw */ }
      var path = ER.resolvePath(basePath, e.src);
      if (ER.isExternalHref(path)) continue;
      out.push({
        path: path,
        anchor: anchor,
        label: e.label || '',
        level: e.level || 1
      });
    }
    return out;
  }

  function makeImageResolver(zip, mediaTypes, cache, basePath) {
    var limit = 3.5 * 1024 * 1024;
    return function (src) {
      if (!src) return null;
      if (/^data:image\//i.test(src)) return src;
      if (ER.isExternalHref(src)) return null;
      var path = ER.resolvePath(basePath, src);
      if (cache[path] !== undefined) return cache[path];
      var bytes;
      try {
        bytes = zip.read(path);
      } catch (e) {
        bytes = null;
      }
      if (!bytes || !bytes.length || bytes.length > limit) {
        cache[path] = null;
        return null;
      }
      var mime = ER.mimeFromBytes(bytes) || mediaTypes[path.toLowerCase()] || ER.mimeFromName(path);
      if (!/^image\//.test(mime)) {
        cache[path] = null;
        return null;
      }
      var url = ER.dataUrl(mime, bytes);
      cache[path] = url;
      return url;
    };
  }

  function fallbackName(item, path) {
    var text = String(item.id || '') + ' ' + String(path || '');
    if (/cover/i.test(text)) return '封面';
    if (/title[\s_-]*page/i.test(text)) return '扉页';
    if (/(^|[\s_-])(toc|contents|nav)([\s_.-]|$)/i.test(text)) return '目录';
    return '';
  }

  function looksLikeId(text) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    text = text.replace(/\s*[(（]\d+[)）]\s*$/, '').trim();
    if (!text || /\s/.test(text)) return false;
    if (text.length < 6 || text.length > 64) return false;
    if (!/^[A-Za-z0-9_.:-]+$/.test(text)) return false;
    return /[0-9]/.test(text) && /[a-z]/.test(text) && /^[a-z0-9_.:-]+$/.test(text);
  }

  function cleanTocLabel(label) {
    var text = ER.cleanTitle(label, '');
    return looksLikeId(text) ? '' : text;
  }

  function nodeContains(parent, child) {
    while (child) {
      if (child === parent) return true;
      child = child.parentNode;
    }
    return false;
  }

  function findAnchor(doc, body, anchor) {
    var id = String(anchor || '');
    if (!id) return null;
    try { id = decodeURIComponent(id); } catch (e) { /* keep raw */ }
    var found = null;
    try { found = doc.getElementById(id); } catch (e) { found = null; }
    if (found && nodeContains(body, found)) return found;
    var all = body.getElementsByTagName('*');
    for (var i = 0; i < all.length; i++) {
      if (ER.attr(all[i], 'id') === id || ER.attr(all[i], 'name') === id) return all[i];
    }
    return null;
  }

  function extractBefore(doc, body, target) {
    if (!doc.createRange) return null;
    try {
      var range = doc.createRange();
      range.setStart(body, 0);
      range.setEndBefore(target);
      if (range.collapsed) return null;
      return range.extractContents();
    } catch (e) {
      return null;
    }
  }

  function sectionTitle(html, label, fallback) {
    var heading = ER.firstHeadingText(html) || ER.guessBlockHeading(html);
    var clean = cleanTocLabel(label);
    if (clean) return clean;
    if (heading && !looksLikeId(heading)) return heading;
    return fallback || '正文';
  }

  function splitDomAtAnchors(doc, body, entries, resolveImage, fallback) {
    var points = [];
    var seen = {};
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry.anchor || seen[entry.anchor]) continue;
      var target = findAnchor(doc, body, entry.anchor);
      if (!target) continue;
      seen[entry.anchor] = true;
      points.push({ entry: entry, target: target });
    }
    if (!points.length) return null;

    points.sort(function (a, b) {
      try {
        if (a.target === b.target) return 0;
        return (a.target.compareDocumentPosition(b.target) & 4) ? -1 : 1;
      } catch (e) {
        return 0;
      }
    });

    var sections = [];
    var currentTitle = '';
    var currentAnchor = '';
    for (var p = 0; p < points.length; p++) {
      var point = points[p];
      var frag = extractBefore(doc, body, point.target);
      if (frag) {
        var beforeHtml = ER.sanitizeToHtml(frag, { resolveImage: resolveImage });
        if (ER.htmlCharCount(beforeHtml) || /<img\b/i.test(beforeHtml)) {
          sections.push({
            html: beforeHtml,
            title: currentTitle,
            anchor: currentAnchor
          });
        }
      }
      currentTitle = point.entry.label || '';
      currentAnchor = point.entry.anchor || '';
    }
    var rest = ER.sanitizeToHtml(body, { resolveImage: resolveImage });
    if (ER.htmlCharCount(rest) || /<img\b/i.test(rest)) {
      sections.push({ html: rest, title: currentTitle, anchor: currentAnchor });
    }
    if (!sections.length) return null;
    for (var s = 0; s < sections.length; s++) {
      sections[s].title = sectionTitle(sections[s].html, sections[s].title, fallback);
    }
    return sections;
  }

  ER.parseEpub = function (input, filename) {
    var zip = ER.openZip(input);
    checkDrm(zip);
    var opfPath = parseContainerRootPath(zip);
    var opfText = zip.text(opfPath);
    if (!opfText) throw new Error('EPUB 中没有找到 OPF 包文件');

    var opfDoc = ER.parseXml(opfText);
    var metadata = readMetadata(opfDoc, opfPath, filename);
    if (!metadata.title || metadata.title === filename.replace(/\.[^.]+$/, '')) {
      var t = fallbackTitle(opfText);
      if (t) metadata.title = ER.cleanTitle(t, filename);
    }
    if (!metadata.author || metadata.author === '未知作者') {
      var a = fallbackCreator(opfText);
      if (a) metadata.author = a;
    }

    var manifest = opfDoc ? parseManifest(opfDoc) : fallbackManifest(opfText);
    var spine = opfDoc ? parseSpine(opfDoc) : fallbackSpine(opfText);
    var byId = {};
    var mediaTypes = {};
    var i;
    for (i = 0; i < manifest.length; i++) {
      byId[manifest[i].id] = manifest[i];
      var full = ER.resolvePath(opfPath, manifest[i].href);
      mediaTypes[full.toLowerCase()] = manifest[i].mediaType;
    }

    var chapterItems = [];
    for (i = 0; i < spine.length; i++) {
      if (!spine[i].linear) continue;
      var item = byId[spine[i].idref];
      if (!item) continue;
      if (item.mediaType && !/xhtml|html/i.test(item.mediaType)) continue;
      chapterItems.push(item);
    }
    if (!chapterItems.length) {
      for (i = 0; i < manifest.length; i++) {
        if (/xhtml|html/i.test(manifest[i].mediaType) && !/nav/i.test(manifest[i].properties)) {
          chapterItems.push(manifest[i]);
        }
      }
    }
    if (!chapterItems.length) throw new Error('EPUB 中没有可阅读的正文');

    var imageCache = {};
    var resolveImage = null;
    var chapters = [];
    var pathToIndex = {};
    var anchorToIndex = {};
    var seenPaths = {};

    /* ---- navigation (parsed before chapters so anchors can split them) ---- */
    var tocEntries = [];
    var ncxItem = null;
    var spineEls = opfDoc ? ER.findAllByLocal(opfDoc, 'spine') : [];
    var spineTocId = spineEls.length ? ER.attr(spineEls[0], 'toc') : null;
    if (spineTocId && byId[spineTocId]) ncxItem = byId[spineTocId];
    if (!ncxItem) {
      for (i = 0; i < manifest.length; i++) {
        if (/dtbncx/i.test(manifest[i].mediaType)) { ncxItem = manifest[i]; break; }
      }
    }
    if (ncxItem) {
      var ncxPath = ER.resolvePath(opfPath, ncxItem.href);
      tocEntries = parseNcx(zip.text(ncxPath), ncxPath);
    }
    if (!tocEntries.length) {
      for (i = 0; i < manifest.length; i++) {
        if (/\bnav\b/i.test(' ' + manifest[i].properties + ' ')) {
          var navPath = ER.resolvePath(opfPath, manifest[i].href);
          tocEntries = parseEpub3Nav(zip.text(navPath), navPath);
          break;
        }
      }
    }
    var entriesByPath = {};
    for (i = 0; i < tocEntries.length; i++) {
      var tocPath = tocEntries[i].path;
      if (!entriesByPath[tocPath]) entriesByPath[tocPath] = [];
      entriesByPath[tocPath].push(tocEntries[i]);
    }

    for (i = 0; i < chapterItems.length; i++) {
      var item = chapterItems[i];
      var itemPath = ER.resolvePath(opfPath, item.href);
      if (seenPaths[itemPath]) continue;
      seenPaths[itemPath] = true;
      var htmlText = null;
      try {
        htmlText = zip.text(itemPath);
      } catch (e) {
        htmlText = null;
      }
      if (!htmlText) continue;
      var doc = ER.parseHtml(htmlText);
      var body = doc.body || doc.documentElement;
      if (!body) continue;
      resolveImage = makeImageResolver(zip, mediaTypes, imageCache, itemPath);
      var sanitized = ER.sanitizeToHtml(body, { resolveImage: resolveImage });
      var chars = ER.htmlCharCount(sanitized);
      var hasImage = /<img\b/i.test(sanitized);
      if (!chars && !hasImage) continue;

      var fallback = ER.firstHeadingText(sanitized) ||
        ER.guessBlockHeading(sanitized) ||
        fallbackName(item, itemPath) ||
        '第 ' + (chapters.length + 1) + ' 节';
      var startIndex = chapters.length;
      var sections = null;
      var itemEntries = entriesByPath[itemPath];
      if (itemEntries && itemEntries.length) {
        try {
          sections = splitDomAtAnchors(doc, body, itemEntries, resolveImage, fallback);
        } catch (sectionError) {
          sections = null;
        }
      }
      if (!sections) {
        sections = [{ html: sanitized, title: fallback, anchor: '' }];
      }

      for (var s = 0; s < sections.length; s++) {
        var section = sections[s];
        var sectionHtml = section.html;
        var sectionChars = ER.htmlCharCount(sectionHtml);
        if (!sectionChars && !/<img\b/i.test(sectionHtml)) continue;
        var sectionTitleText = section.title || fallback;
        var sectionStart = chapters.length;
        if (sectionChars > 120000) {
          var parts = ER.splitHtmlByHeadings(sectionHtml, 8000);
          if (parts.length < 2) parts = ER.splitHtmlBySize(sectionHtml, 30000);
          for (var p = 0; p < parts.length; p++) {
            var pchars = ER.htmlCharCount(parts[p].html);
            if (!pchars && !/<img\b/i.test(parts[p].html)) continue;
            var partTitle = parts[p].title;
            if (!partTitle || partTitle === '续') {
              partTitle = sectionTitleText + (p > 0 ? '（' + (p + 1) + '）' : '');
            }
            chapters.push({
              title: ER.cleanTitle(partTitle || sectionTitleText, sectionTitleText),
              html: parts[p].html,
              chars: Math.max(1, pchars),
              sourcePath: itemPath,
              sourceAnchor: p === 0 ? (section.anchor || '') : ''
            });
          }
        } else {
          chapters.push({
            title: ER.cleanTitle(sectionTitleText, fallback),
            html: sectionHtml,
            chars: Math.max(1, sectionChars),
            sourcePath: itemPath,
            sourceAnchor: section.anchor || ''
          });
        }
        if (section.anchor && chapters.length > sectionStart &&
            anchorToIndex[itemPath + '#' + section.anchor] === undefined) {
          anchorToIndex[itemPath + '#' + section.anchor] = sectionStart;
        }
      }
      if (chapters.length > startIndex && pathToIndex[itemPath] === undefined) {
        pathToIndex[itemPath] = startIndex;
      }
    }

    if (!chapters.length) {
      throw new Error('EPUB 正文为空，或使用了暂不支持的内容格式');
    }

    /* ---- navigation ---- */
    var labelMap = {};
    for (i = 0; i < tocEntries.length; i++) {
      var entry = tocEntries[i];
      var mappedIndex;
      if (entry.anchor) {
        mappedIndex = anchorToIndex[entry.path + '#' + entry.anchor];
      }
      if (mappedIndex === undefined) mappedIndex = pathToIndex[entry.path];
      if (mappedIndex === undefined) continue;
      var key = String(mappedIndex);
      if (!labelMap[key]) {
        labelMap[key] = {
          title: cleanTocLabel(entry.label),
          level: Math.max(0, Math.min(3, (entry.level || 1) - 1))
        };
      }
    }

    var toc = [];
    for (i = 0; i < chapters.length; i++) {
      var ch = chapters[i];
      var mapped = labelMap[String(i)];
      toc.push({
        chapterIndex: i,
        title: mapped && mapped.title ? mapped.title : ch.title,
        level: mapped ? mapped.level : 0
      });
    }

    var total = 0;
    for (i = 0; i < chapters.length; i++) total += chapters[i].chars;

    return {
      title: metadata.title,
      author: metadata.author,
      language: metadata.language,
      format: 'EPUB',
      chapters: chapters,
      toc: toc,
      totalChars: total
    };
  };
})(window);
