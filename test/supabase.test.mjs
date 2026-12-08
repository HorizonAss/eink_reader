import { Page, sleep } from './cdp.mjs';
import path from 'node:path';

const MOCK = 'http://127.0.0.1:8766';
try {
  await fetch(MOCK + '/__reset');
} catch {
  throw new Error('Start the mock Supabase server first: node test/mock-supabase.mjs');
}

const page = await Page.open();
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: "window.INK_SUPABASE={url:'http://127.0.0.1:8766',anonKey:'test-anon',bucket:'books'};",
});
await page.viewport(1024, 768, 1);
await page.send('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1:8765', storageTypes: 'all' });
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(900);

const text = sel => page.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent || ''`);
async function waitFor(expr, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await page.eval(expr)) return true;
    await sleep(150);
  }
  throw new Error('timeout: ' + expr);
}

console.log('auth button:', await text('#authBtn'));
if ((await text('#authBtn')) !== '登录') throw new Error('auth button missing');

await page.eval("document.getElementById('authBtn').click()");
await sleep(150);
await page.eval("document.getElementById('authEmail').value='reader@example.com';" +
  "document.getElementById('authPassword').value='reader1234';" +
  "document.getElementById('authLogin').click()");
await waitFor("document.getElementById('authBtn').textContent === '账号'");
console.log('login ok');

await page.setFileInput('#fileInput', [path.join(process.cwd(), 'test', 'fixtures', 'sample.epub')]);
await waitFor("document.querySelectorAll('.book-item').length === 1", 20000);
let state = await (await fetch(MOCK + '/__state')).json();
if (state.books.length !== 1 || state.files.length !== 1) throw new Error('upload failed');
console.log('upload ok:', state.books[0].title);

await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')");
await sleep(300);
console.log('reader:', await text('#pageInfo'));
await page.eval("document.getElementById('nextPage').click()");
await sleep(1500);
state = await (await fetch(MOCK + '/__state')).json();
if (!state.progress.length) throw new Error('progress not synced');
console.log('progress synced:', state.progress[0].percent + '%');

await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(1800);
await waitFor("document.querySelectorAll('.book-item').length === 1");
if ((await text('#authBtn')) !== '账号') throw new Error('session not restored');
await page.eval("document.querySelector('.book-open').click()");
await waitFor("document.getElementById('readerLoading').classList.contains('is-hidden')", 15000);
await sleep(300);
const pageInfo = await text('#pageInfo');
if (!/2\/2/.test(pageInfo)) throw new Error('remote progress not restored: ' + pageInfo);
console.log('reload + download + restore ok:', pageInfo);

await page.eval("document.getElementById('backBtn').click()");
await sleep(300);
await page.eval("document.querySelector('.book-delete').click()");
await sleep(100);
await page.eval("document.querySelector('.book-delete').click()");
await waitFor("document.querySelectorAll('.book-item').length === 0");
await sleep(700);
state = await (await fetch(MOCK + '/__state')).json();
if (state.books.length || state.files.length) throw new Error('remote delete failed');
console.log('remote delete ok');

await page.eval("document.getElementById('authBtn').click()");
await sleep(150);
await page.eval("document.getElementById('authLogout').click()");
await sleep(250);
if ((await text('#authBtn')) !== '登录') throw new Error('logout failed');
console.log('logout ok');
console.log('exceptions:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
