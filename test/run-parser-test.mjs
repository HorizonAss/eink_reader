import { Page, sleep } from './cdp.mjs';

const page = await Page.open();
await page.viewport(900, 700, 1);
await page.navigate('http://127.0.0.1:8765/test/browser-parser.html');
for (let i = 0; i < 200; i++) {
  const done = await page.eval('document.title');
  if (done.includes('ok') || done.includes('error')) break;
  await sleep(100);
}
const title = await page.eval('document.title');
const errors = await page.eval('window.__errors');
const result = await page.eval('window.__result');
console.log('title:', title);
if (errors && errors.length) console.log('errors:', errors);
for (const r of result || []) {
  console.log(`\n[${r.label}] ${r.title} / ${r.author} / ${r.format} / ${r.chapters} ch / ${r.totalChars} chars / imgs ${r.chaptersWithImages}`);
  console.log('toc:', r.toc.map(t => `${t.chapterIndex}:${t.title}`).join(' | '));
  console.log('html:', r.firstChapterHtml.slice(0, 260).replace(/\n/g, ' '));
}
await page.close();
