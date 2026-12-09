import { Page, sleep } from './cdp.mjs';
import fs from 'node:fs';

const page = await Page.open();
await page.navigate('http://127.0.0.1:8765/index.html?storage=memory');
await sleep(900);

const cases = [
  ['anchors.epub', ['Alpha', 'Beta', 'Gamma']],
  ['anchors-ids.epub', ['Alpha', 'Beta', 'Gamma']],
];

for (const [file, expected] of cases) {
  const b64 = fs.readFileSync('test/fixtures/' + file).toString('base64');
  const raw = await page.eval(`(function(){
    var s = atob('${b64}');
    var b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    var book = ER.parseEpub(b, ${JSON.stringify(file)});
    return JSON.stringify({
      chapters: book.chapters.map(function (c) { return c.title; }),
      toc: book.toc.map(function (t) { return t.title; })
    });
  })()`);
  const result = JSON.parse(raw);
  if (JSON.stringify(result.chapters) !== JSON.stringify(expected)) {
    throw new Error(file + ' chapters: ' + JSON.stringify(result.chapters));
  }
  if (JSON.stringify(result.toc) !== JSON.stringify(expected)) {
    throw new Error(file + ' toc: ' + JSON.stringify(result.toc));
  }
  console.log(file + ' ok: ' + result.toc.join(' | '));
}

await page.close();
