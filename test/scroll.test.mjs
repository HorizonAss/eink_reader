import { Page, sleep } from './cdp.mjs';
import path from 'node:path';

const file = path.join(process.cwd(), 'test', 'fixtures', 'sample-utf8.txt');
const page = await Page.open();
await page.viewport(390, 844, 1, true);
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(700);

async function waitFor(expr, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.eval(expr)) return true;
    await sleep(120);
  }
  throw new Error('timeout: ' + expr);
}
const text = sel => page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);

await page.setFileInput('#fileInput', [file]);
await waitFor("document.querySelectorAll('.book-item').length === 1", 15000);
await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(500);

// TOC on a phone.
await page.eval("document.getElementById('tocBtn').click()");
await sleep(200);
console.log('toc width:', await page.eval("document.getElementById('tocPanel').getBoundingClientRect().width"), 'viewport:', 390);
await page.screenshot('test/shot-phone-toc.png');
await page.eval("document.getElementById('tocClose').click()");
await sleep(100);

// Display panel on a phone.
await page.eval("document.getElementById('displayBtn').click()");
await sleep(200);
console.log('display rect:', await page.eval("JSON.stringify(document.getElementById('displayPanel').getBoundingClientRect())"));
await page.screenshot('test/shot-phone-display.png');

// Scroll mode.
await page.eval("[...document.querySelectorAll('#modeOptions button')].find(b=>b.dataset.mode==='scroll').click()");
await sleep(600);
console.log('scroll info:', await text('#pageInfo'), 'scrollTop:', await page.eval("document.getElementById('pageClip').scrollTop"));
const before = await page.eval("document.getElementById('pageClip').scrollTop");
await page.eval("document.getElementById('displayClose').click()");
await sleep(100);
await page.eval("document.getElementById('nextPage').click()");
await sleep(500);
const after = await page.eval("document.getElementById('pageClip').scrollTop");
console.log('scroll next:', before, '=>', after, '|', await text('#pageInfo'), '|', await text('#bookPercent'));
await page.screenshot('test/shot-phone-scroll.png');

// Back to page mode and check page count.
await page.eval("document.getElementById('displayBtn').click()");
await sleep(150);
await page.eval("[...document.querySelectorAll('#modeOptions button')].find(b=>b.dataset.mode==='page').click()");
await sleep(500);
console.log('back to page:', await text('#pageInfo'), '| mode pressed:', await page.eval("[...document.querySelectorAll('#modeOptions button')].map(b=>b.dataset.mode+':'+b.getAttribute('aria-pressed')).join(',')"));
await page.screenshot('test/shot-phone-page-restored.png');
console.log('errors:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
