// Minimal Supabase-compatible mock for local browser tests.
// Not part of the deployed app. Run: node test/mock-supabase.mjs
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = 8766;
const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'reader@example.com',
  password: 'reader1234',
};
const users = new Map([[USER.email, USER]]);
const accessTokens = new Map();
const refreshTokens = new Map();
const books = [];
const progress = new Map();
const files = new Map();

function cors(res, extra = {}) {
  res.writeHead(200, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, prefer, x-upsert, x-client-info, accept',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    ...extra,
  });
}

function json(res, status, value) {
  const body = JSON.stringify(value);
  cors(res, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function authUser(req) {
  const header = req.headers.authorization || '';
  const token = header.replace(/^Bearer\s+/i, '');
  return accessTokens.get(token) || null;
}

function issue(user) {
  const access = 'mock_' + crypto.randomBytes(12).toString('hex');
  const refresh = 'refresh_' + crypto.randomBytes(12).toString('hex');
  accessTokens.set(access, user);
  refreshTokens.set(refresh, user);
  return { access, refresh };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    cors(res, { 'Content-Length': '0' });
    res.end();
    return;
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  const body = await readBody(req);

  try {
    if (path === '/__reset') {
      books.length = 0;
      progress.clear();
      files.clear();
      json(res, 200, { ok: true });
      return;
    }

    if (path === '/__state') {
      json(res, 200, {
        books: books.map(b => ({ id: b.id, title: b.title, hash: b.hash, storage_path: b.storage_path })),
        progress: [...progress.values()],
        files: [...files.keys()],
      });
      return;
    }

    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      const data = body.length ? JSON.parse(body.toString('utf8')) : {};
      if (grant === 'password') {
        const user = users.get(data.email);
        if (!user || user.password !== data.password) {
          json(res, 400, { error_description: 'Invalid login credentials' });
          return;
        }
        const t = issue(user);
        json(res, 200, {
          access_token: t.access, refresh_token: t.refresh, expires_in: 3600,
          token_type: 'bearer', user: { id: user.id, email: user.email },
        });
        return;
      }
      if (grant === 'refresh_token') {
        const user = refreshTokens.get(data.refresh_token);
        if (!user) {
          json(res, 400, { error_description: 'Invalid Refresh Token' });
          return;
        }
        const t = issue(user);
        json(res, 200, {
          access_token: t.access, refresh_token: t.refresh, expires_in: 3600,
          token_type: 'bearer', user: { id: user.id, email: user.email },
        });
        return;
      }
      json(res, 400, { error_description: 'Unsupported grant' });
      return;
    }

    if (path === '/auth/v1/logout') {
      json(res, 204, {});
      return;
    }

    const user = authUser(req);
    if (!user) {
      json(res, 401, { message: 'JWT expired or invalid' });
      return;
    }

    if (path === '/rest/v1/books' && req.method === 'GET') {
      json(res, 200, books.filter(b => b.user_id === user.id));
      return;
    }

    if (path === '/rest/v1/books' && req.method === 'POST') {
      const input = JSON.parse(body.toString('utf8'));
      const existing = books.find(b => b.user_id === user.id && b.hash === input.hash);
      if (existing) {
        json(res, 409, { message: 'duplicate key value violates unique constraint' });
        return;
      }
      const row = {
        id: crypto.randomUUID(),
        user_id: user.id,
        hash: input.hash,
        title: input.title,
        author: input.author,
        format: input.format,
        filename: input.filename,
        size: input.size,
        chapter_count: input.chapter_count,
        total_chars: input.total_chars,
        storage_path: input.storage_path,
        created_at: new Date().toISOString(),
      };
      books.push(row);
      json(res, 201, [row]);
      return;
    }

    if (path === '/rest/v1/books' && req.method === 'DELETE') {
      const id = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      for (let i = books.length - 1; i >= 0; i--) {
        if (books[i].id === id && books[i].user_id === user.id) books.splice(i, 1);
      }
      progress.delete(id);
      json(res, 204, {});
      return;
    }

    if (path === '/rest/v1/progress' && req.method === 'GET') {
      json(res, 200, [...progress.values()].filter(p => p.user_id === user.id));
      return;
    }

    if (path === '/rest/v1/progress' && req.method === 'POST') {
      const input = JSON.parse(body.toString('utf8'));
      const row = { ...input, user_id: user.id };
      progress.set(input.book_id, row);
      json(res, 201, {});
      return;
    }

    if (path.startsWith('/storage/v1/object/books/') && req.method === 'POST') {
      const filePath = decodeURIComponent(path.substring('/storage/v1/object/books/'.length));
      if (!filePath.startsWith(user.id + '/')) {
        json(res, 403, { message: 'not allowed' });
        return;
      }
      files.set(filePath, Buffer.from(body));
      json(res, 200, { Key: filePath });
      return;
    }

    if (path.startsWith('/storage/v1/object/books/') && req.method === 'GET') {
      const filePath = decodeURIComponent(path.substring('/storage/v1/object/books/'.length));
      if (!filePath.startsWith(user.id + '/') || !files.has(filePath)) {
        json(res, 404, { message: 'not found' });
        return;
      }
      const data = files.get(filePath);
      cors(res, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': data.length,
      });
      res.end(data);
      return;
    }

    if (path === '/storage/v1/object/books' && req.method === 'DELETE') {
      const input = JSON.parse(body.toString('utf8'));
      for (const prefix of input.prefixes || []) files.delete(prefix);
      json(res, 200, []);
      return;
    }

    json(res, 404, { message: 'mock route not found: ' + req.method + ' ' + path });
  } catch (error) {
    json(res, 500, { message: error.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('mock supabase on http://127.0.0.1:' + PORT);
});
