#!/usr/bin/env node
/*
 * 墨读 · 局域网静态服务器
 * 用法：node serve.mjs [端口]
 * 默认端口 8080。启动后同一 Wi-Fi 下的 Kindle / iPad / iPhone
 * 访问终端里打印的 http://局域网IP:端口/ 即可。
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const BOOKS_DIR = path.join(ROOT, 'books');
const BOOK_EXTS = new Set(['.epub', '.txt', '.mobi', '.prc', '.azw', '.azw3', '.md', '.markdown', '.html', '.htm']);

try {
  fs.mkdirSync(BOOKS_DIR, { recursive: true });
} catch { /* the static server can still run without the optional folder */ }

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.epub': 'application/epub+zip',
  '.mobi': 'application/x-mobipocket-ebook',
  '.azw': 'application/vnd.amazon.ebook',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function safeJoin(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+/, '');
  const target = path.resolve(ROOT, relative || 'index.html');
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return null;
  return target;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const urlPath = (req.url || '/').split('?')[0].split('#')[0];
    if (urlPath === '/api/books') {
      const books = [];
      try {
        const entries = await fsp.readdir(BOOKS_DIR, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!BOOK_EXTS.has(ext)) continue;
          const stat = await fsp.stat(path.join(BOOKS_DIR, entry.name));
          books.push({
            name: entry.name,
            size: stat.size,
            mtime: stat.mtimeMs,
            format: ext.replace('.', '').toUpperCase(),
            url: '/books/' + encodeURIComponent(entry.name),
          });
        }
        books.sort((a, b) => b.mtime - a.mtime);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const body = JSON.stringify({ books });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') { res.end(); return; }
      res.end(body);
      return;
    }

    let file = safeJoin(req.url || '/');
    if (!file) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    let stat;
    try {
      stat = await fsp.stat(file);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    if (stat.isDirectory()) {
      file = path.join(file, 'index.html');
      try { stat = await fsp.stat(file); } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Server Error: ' + error.message);
  }
});

function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('墨读 · 本地阅读器服务已启动');
  console.log('  本机:    http://127.0.0.1:' + PORT + '/');
  for (const ip of lanAddresses()) {
    console.log('  局域网:  http://' + ip + ':' + PORT + '/');
  }
  console.log('');
  console.log('把上面的“局域网”地址输入 Kindle / iPad / iPhone 的浏览器。');
  console.log('也可以把电子书放进 books/ 文件夹，网页里的“电脑书库”会列出它们。');
  console.log('按 Ctrl+C 停止。');
  console.log('');
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用，请换一个端口，例如：node serve.mjs 8081');
  } else {
    console.error(error);
  }
  process.exit(1);
});
