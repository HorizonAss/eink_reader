/*
 * EPUB 2/3 importer.
 * Reads the ZIP container, OPF package, spine, NCX / EPUB3 navigation and
 * embedded raster images. No network access is used.
 */
(function (global) {
  'use strict';

  var ER = global.ER = global.ER || {};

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
      var path = ER.resolvePath(basePath, e.src);
      if (ER.isExternalHref(path)) continue;
      out.push({ path: path, label: e.label || '', level: e.level || 1 });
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
    var seenPaths = {};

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
        ER.cleanTitle(item.id, '第 ' + (chapters.length + 1) + ' 节');
      var startIndex = chapters.length;

      if (chars > 120000) {
        var parts = ER.splitHtmlByHeadings(sanitized, 8000);
        if (parts.length < 2) parts = ER.splitHtmlBySize(sanitized, 30000);
        for (var p = 0; p < parts.length; p++) {
          var pchars = ER.htmlCharCount(parts[p].html);
          if (!pchars && !/<img\b/i.test(parts[p].html)) continue;
          var partTitle = parts[p].title;
          if (!partTitle || partTitle === '续') {
            partTitle = fallback + (p > 0 ? '（' + (p + 1) + '）' : '');
          }
          chapters.push({
            title: ER.cleanTitle(partTitle || fallback, fallback),
            html: parts[p].html,
            chars: Math.max(1, pchars),
            sourcePath: itemPath
          });
        }
      } else {
        chapters.push({
          title: ER.cleanTitle(fallback, '第 ' + (chapters.length + 1) + ' 节'),
          html: sanitized,
          chars: Math.max(1, chars),
          sourcePath: itemPath
        });
      }
      if (chapters.length > startIndex && pathToIndex[itemPath] === undefined) {
        pathToIndex[itemPath] = startIndex;
      }
    }

    if (!chapters.length) {
      throw new Error('EPUB 正文为空，或使用了暂不支持的内容格式');
    }

    /* ---- navigation ---- */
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

    var labelMap = {};
    for (i = 0; i < tocEntries.length; i++) {
      var entry = tocEntries[i];
      if (pathToIndex[entry.path] === undefined) continue;
      var key = String(pathToIndex[entry.path]);
      if (!labelMap[key]) {
        var label = ER.cleanTitle(entry.label, '');
        if (/^[a-z0-9_.-]{10,}$/i.test(label) && !/\s/.test(label)) label = '';
        labelMap[key] = {
          title: label,
          level: Math.max(0, Math.min(3, (entry.level || 1) - 1))
        };
      }
    }

    var toc = [];
    var added = {};
    for (i = 0; i < chapters.length; i++) {
      var ch = chapters[i];
      var mapped = labelMap[String(i)];
      if (!mapped && i > 0 && chapters[i - 1].sourcePath === ch.sourcePath) {
        mapped = { title: ch.title, level: 0 };
      }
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
