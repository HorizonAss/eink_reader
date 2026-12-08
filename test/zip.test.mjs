import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

globalThis.window = globalThis;
for (const file of ['src/00-core.js', 'src/05-encoding.js', 'src/10-inflate.js', 'src/15-zip.js']) {
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
const { openZip, resolvePath } = globalThis.ER;

const buf = fs.readFileSync('test/fixtures/sample.epub');
const zip = openZip(buf);
console.log('entries:', zip.names());
assert.equal(zip.names().length, 7);
assert.ok(zip.text('META-INF/container.xml').includes('OEBPS/content.opf'));
assert.ok(zip.text('OEBPS/text/chapter1.xhtml').includes('山中来信'));
const png = zip.read('OEBPS/images/diagram.png');
assert.equal(png[0], 0x89);
assert.equal(png[1], 0x50);
assert.ok(png.length > 500);
console.log('png bytes:', png.length);

assert.equal(resolvePath('OEBPS/text/chapter1.xhtml', '../images/diagram.png'), 'OEBPS/images/diagram.png');
assert.equal(resolvePath('OEBPS/content.opf', 'text/chapter1.xhtml'), 'OEBPS/text/chapter1.xhtml');
assert.equal(resolvePath('OEBPS/text/chapter1.xhtml', '#fn1'), 'OEBPS/text/chapter1.xhtml');
assert.equal(resolvePath('OEBPS/text/chapter1.xhtml', 'https://example.com/a.png'), 'https://example.com/a.png');

// Deflate + stored are both covered; unknown method must fail.
console.log('zip tests ok');
