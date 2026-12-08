// Minimal Chrome DevTools Protocol helper for local UI tests.
// Requires a Chrome started with --remote-debugging-port=9222.
import fs from 'node:fs/promises';

const BASE = 'http://127.0.0.1:9222';

async function getJson(path, options) {
  const res = await fetch(BASE + path, options);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function ensurePage(url = 'about:blank') {
  const list = await getJson('/json/list');
  let page = list.find(t => t.type === 'page');
  if (!page) {
    await fetch(`${BASE}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
    for (let i = 0; i < 50; i++) {
      await new Promise(r => setTimeout(r, 100));
      const l = await getJson('/json/list');
      page = l.find(t => t.type === 'page');
      if (page) break;
    }
  }
  if (!page) throw new Error('no page target');
  return page;
}

export class Page {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  static async open(url = 'about:blank') {
    const target = await ensurePage(url);
    if (!target.webSocketDebuggerUrl) throw new Error('target has no ws url');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const page = new Page(ws);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('DOM.enable');
    if (url !== 'about:blank') await page.navigate(url);
    return page;
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async navigate(url) {
    const loaded = new Promise(resolve => {
      const timer = setTimeout(resolve, 15000);
      const handler = ev => {
        const msg = JSON.parse(ev.data);
        if (msg.method === 'Page.loadEventFired') {
          clearTimeout(timer);
          this.ws.removeEventListener('message', handler);
          resolve();
        }
      };
      this.ws.addEventListener('message', handler);
    });
    await this.send('Page.navigate', { url });
    await loaded;
  }

  async eval(expression, awaitPromise = false) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    }
    return result.value;
  }

  async viewport(width, height, scale = 1, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: scale, mobile,
    });
  }

  async screenshot(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(file, Buffer.from(data, 'base64'));
  }

  async setFileInput(selector, files) {
    const { result } = await this.send('Runtime.evaluate', {
      expression: `document.querySelector(${JSON.stringify(selector)})`,
      returnByValue: false,
    });
    if (!result.objectId) throw new Error('input not found');
    await this.send('DOM.setFileInputFiles', { files, objectId: result.objectId });
  }

  async close() {
    this.ws.close();
  }
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
