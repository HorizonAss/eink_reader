import { Page, sleep } from './cdp.mjs';

const page = await Page.open();
await page.viewport(1024, 768, 1);
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(1500);

async function waitFor(expr, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.eval(expr)) return true;
    await sleep(120);
  }
  throw new Error('timeout: ' + expr);
}
const text = sel => page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);

console.log('server section visible:', await page.eval("!document.getElementById('serverLibrary').classList.contains('is-hidden')"));
console.log('server items:', await page.eval("document.querySelectorAll('.server-item').length"));
console.log('server titles:', await page.eval("[...document.querySelectorAll('.server-title')].map(e=>e.textContent)"));
await page.screenshot('test/shot-library-server.png');

// Import the EPUB from the server list.
await page.eval("[...document.querySelectorAll('.server-item')].find(li=>li.textContent.includes('山海小记')).querySelector('button').click()");
await waitFor("document.querySelectorAll('.book-item').length === 1", 15000);
console.log('library books:', await page.eval("document.querySelectorAll('.book-item').length"));
console.log('server button:', await page.eval("[...document.querySelectorAll('.server-item')].find(li=>li.textContent.includes('山海小记')).querySelector('button').textContent"));
await page.screenshot('test/shot-library-server-imported.png');

// Open it.
await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(300);
console.log('reader:', await page.eval("document.title"), '|', await text('#pageInfo'));

// Back, refresh server list.
await page.eval("document.getElementById('backBtn').click()");
await sleep(300);
await page.eval("document.getElementById('serverRefresh').click()");
await sleep(600);
console.log('server after refresh:', await page.eval("document.querySelectorAll('.server-item').length"));
console.log('errors:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
