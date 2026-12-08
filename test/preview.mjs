import { Page, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';

const root = process.cwd();
await fs.mkdir(path.join(root, 'docs'), { recursive: true });
const page = await Page.open();
await page.navigate('about:blank');
await page.send('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1:8765', storageTypes: 'all' });
await page.navigate('http://127.0.0.1:8765/index.html');
await sleep(1200);
await page.eval("localStorage.setItem('inkreader.v1.prefs', JSON.stringify({fontSize:20,lineHeight:1.7,margin:28,mode:'page'}))");
await page.navigate('http://127.0.0.1:8765/index.html');
await sleep(1400);

async function waitFor(expr, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.eval(expr)) return true;
    await sleep(150);
  }
  throw new Error('timeout: ' + expr);
}

const fx = name => path.join(root, 'test', 'fixtures', name);
await page.viewport(1024, 1100, 1);
await page.setFileInput('#fileInput', [fx('sample.epub'), fx('sample-utf8.txt'), fx('sample-mobi6.mobi')]);
await waitFor("document.querySelectorAll('.book-item').length === 3", 25000);
await sleep(800);
console.log('library books:', await page.eval("document.querySelectorAll('.book-item').length"));
await page.screenshot('docs/preview-library.png');

// Open the Chinese TXT book.
await page.viewport(1024, 768, 1);
await sleep(300);
await page.eval("[...document.querySelectorAll('.book-open')].find(b=>b.textContent.includes('山海小记') && b.textContent.includes('TXT'))?.click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 10000);
await sleep(700);
console.log('reader:', await page.eval("document.getElementById('pageInfo').textContent"));
await page.screenshot('docs/preview-reader.png');

// TOC.
await page.eval("document.getElementById('tocBtn').click()");
await sleep(300);
await page.screenshot('docs/preview-toc.png');
await page.eval("document.getElementById('tocClose').click()");
await sleep(200);

// Phone reader.
await page.viewport(390, 844, 1, true);
await sleep(700);
await page.screenshot('docs/preview-phone.png');

// Kindle-size reader.
await page.viewport(800, 600, 1);
await sleep(700);
await page.screenshot('docs/preview-kindle.png');

console.log('errors:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
