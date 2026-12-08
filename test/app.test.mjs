import { Page, sleep } from './cdp.mjs';
import path from 'node:path';
import fs from 'node:fs/promises';

const root = process.cwd();
const file = name => path.join(root, 'test', 'fixtures', name);

const page = await Page.open();
await page.viewport(1024, 768, 1);
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(600);
await page.eval("localStorage.setItem('inkreader.v1.prefs', JSON.stringify({fontSize:20,lineHeight:1.7,margin:28,mode:'page'}))");
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(800);

async function waitFor(expr, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await page.eval(expr);
    if (v) return v;
    await sleep(120);
  }
  throw new Error('timeout: ' + expr);
}

async function text(sel) {
  return page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
}

console.log('initial status:', await text('#libraryStatus'));
console.log('status hidden:', await page.eval("document.getElementById('statusLine').classList.contains('is-hidden')"));

// Import EPUB.
await page.setFileInput('#fileInput', [file('sample.epub')]);
await waitFor("document.querySelectorAll('.book-item').length === 1", 15000);
console.log('after epub:', await text('#libraryStatus'));
console.log('book count:', await page.eval("document.querySelectorAll('.book-item').length"));
await page.screenshot('test/shot-library-epub.png');

// Import TXT and MOBI.
await page.setFileInput('#fileInput', [file('sample-utf8.txt'), file('sample-mobi-huff.mobi')]);
await waitFor("document.querySelectorAll('.book-item').length === 3", 20000);
console.log('after 3:', await text('#libraryStatus'));
console.log('books:', await page.eval("[...document.querySelectorAll('.book-title')].map(e=>e.textContent)"));
await page.screenshot('test/shot-library-3.png');

// Open first book.
await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(500);
console.log('reader title:', await page.eval("document.title"));
console.log('pageInfo:', await text('#pageInfo'));
console.log('percent:', await text('#bookPercent'));
console.log('flow text:', (await text('#pageFlow')).slice(0, 100));
await page.screenshot('test/shot-reader-epub.png');

// Next page.
const before = await text('#pageInfo');
await page.eval("document.getElementById('nextPage').click()");
await sleep(300);
console.log('page before/after:', before, '=>', await text('#pageInfo'));
await page.screenshot('test/shot-reader-epub-page2.png');

// TOC.
await page.eval("document.getElementById('tocBtn').click()");
await sleep(200);
console.log('toc visible:', await page.eval("!document.getElementById('tocPanel').classList.contains('is-hidden')"));
console.log('toc items:', await page.eval("document.querySelectorAll('.toc-item').length"));
console.log('toc current:', await page.eval("document.querySelector('.toc-item[aria-current=true] .toc-link')?.textContent"));
await page.screenshot('test/shot-reader-toc.png');
await page.eval("document.getElementById('tocClose').click()");

// Display settings font up.
await page.eval("document.getElementById('displayBtn').click()");
await sleep(150);
const beforeFont = await text('#pageInfo');
await page.eval("document.getElementById('fontUp').click()");
await sleep(500);
console.log('font:', await text('#fontValue'), 'pages:', beforeFont, '=>', await text('#pageInfo'));
await page.screenshot('test/shot-reader-display.png');
await page.eval("document.getElementById('displayClose').click()");

// Back, open TXT.
await page.eval("document.getElementById('backBtn').click()");
await sleep(300);
console.log('back status:', await text('#libraryStatus'));
console.log('open buttons:', await page.eval("document.querySelectorAll('.book-open').length"));
await page.eval("[...document.querySelectorAll('.book-open')].find(b=>b.textContent.includes('山海小记') && b.textContent.includes('TXT'))?.click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(300);
console.log('txt book:', await page.eval("document.title"), '|', await text('#pageInfo'));
await page.screenshot('test/shot-reader-txt.png');

// Turn two pages, go back, reopen: reading position should be restored.
await page.eval("document.getElementById('nextPage').click(); document.getElementById('nextPage').click()");
await sleep(500);
const savedPage = await text('#pageInfo');
await page.eval("document.getElementById('backBtn').click()");
await sleep(400);
await page.eval("document.querySelector('[data-filter=all]').click()");
await sleep(200);
await page.eval("[...document.querySelectorAll('.book-open')].find(b=>b.textContent.includes('山海小记') && b.textContent.includes('TXT'))?.click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(500);
const restoredPage = await text('#pageInfo');
console.log('restore page:', savedPage, '=>', restoredPage);

// EPUB image and page with illustration.
await page.eval("document.getElementById('backBtn').click()");
await sleep(300);
await page.eval("document.querySelector('[data-filter=EPUB]').click()");
await sleep(200);
await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 8000);
await sleep(400);
let imageVisible = false;
for (let i = 0; i < 8; i++) {
  imageVisible = await page.eval("(() => { const c=document.getElementById('pageClip').getBoundingClientRect(); const im=document.querySelector('#pageFlow img'); if(!im) return false; const r=im.getBoundingClientRect(); return r.bottom > c.top + 2 && r.top < c.bottom - 2 && r.right > c.left + 2 && r.left < c.right - 2; })()");
  if (imageVisible) break;
  await page.eval("document.getElementById('nextPage').click()");
  await sleep(350);
}
console.log('epub image in flow:', await page.eval("document.querySelectorAll('#pageFlow img').length"), 'visible page:', imageVisible, 'page:', await text('#pageInfo'));
console.log('image src prefix:', await page.eval("document.querySelector('#pageFlow img')?.src.slice(0,30)"));
await page.screenshot('test/shot-reader-epub-image.png');

// Mobile viewport reader.
await page.viewport(390, 844, 1, true);
await sleep(600);
await page.screenshot('test/shot-reader-phone.png');
console.log('phone pageInfo:', await text('#pageInfo'));

// Back and phone library.
await page.eval("document.getElementById('backBtn').click()");
await sleep(400);
await page.screenshot('test/shot-library-phone.png');

// Kindle 800x600.
await page.viewport(800, 600, 1);
await sleep(300);
await page.screenshot('test/shot-library-kindle.png');
console.log('errors:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => JSON.stringify(e.params)).slice(0, 5));
await page.close();
