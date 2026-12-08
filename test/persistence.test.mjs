import { Page, sleep } from './cdp.mjs';
import path from 'node:path';

const file = path.join(process.cwd(), 'test', 'fixtures', 'sample.epub');
const page = await Page.open();
await page.viewport(1024, 768, 1);
await page.navigate('about:blank');
await page.send('Storage.clearDataForOrigin', {
  origin: 'http://127.0.0.1:8765',
  storageTypes: 'all',
});
await page.navigate('http://127.0.0.1:8765/index.html');
await sleep(1500);

async function waitFor(expr, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.eval(expr)) return true;
    await sleep(120);
  }
  throw new Error('timeout: ' + expr);
}
const text = sel => page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);

console.log('initial books:', await page.eval("document.querySelectorAll('.book-item').length"));
console.log('status:', await text('#libraryStatus'));

await page.setFileInput('#fileInput', [file]);
await waitFor("document.querySelectorAll('.book-item').length === 1", 15000);
console.log('books after import:', await page.eval("document.querySelectorAll('.book-item').length"));

await page.navigate('http://127.0.0.1:8765/index.html');
await sleep(1500);
await waitFor("document.querySelectorAll('.book-item').length === 1", 8000);
console.log('books after reload:', await page.eval("document.querySelectorAll('.book-item').length"));
console.log('title after reload:', await page.eval("document.querySelector('.book-title')?.textContent"));

await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(300);
console.log('open after reload:', await page.eval("document.title"), '|', await text('#pageInfo'));

// Delete (two-step) and reload.
await page.eval("document.getElementById('backBtn').click()");
await sleep(400);
await page.eval("document.querySelector('.book-delete').click()");
await sleep(100);
console.log('armed:', await text('.book-delete'));
await page.eval("document.querySelector('.book-delete').click()");
await waitFor("document.querySelectorAll('.book-item').length === 0", 5000);
console.log('after delete:', await text('#libraryStatus'));
await page.navigate('http://127.0.0.1:8765/index.html');
await sleep(1200);
console.log('books after delete reload:', await page.eval("document.querySelectorAll('.book-item').length"));

await page.close();
