import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert';

globalThis.window = globalThis;
for (const file of ['src/00-core.js', 'src/05-encoding.js', 'src/gbk-table.js']) {
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
const ER = globalThis.ER;

const utf8 = fs.readFileSync('test/fixtures/sample-utf8.txt');
const gbk = fs.readFileSync('test/fixtures/sample-gbk.txt');
const a = ER.decodeText(utf8);
const b = ER.decodeText(gbk);
assert.equal(a.encoding, 'UTF-8');
assert.equal(b.encoding, 'GBK');
assert.equal(a.text.replace(/\r\n/g, '\n'), b.text.replace(/\r\n/g, '\n'));
assert.ok(a.text.includes('山中札记'));
console.log('utf8/gbk ok:', a.text.length, 'chars');

const utf16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('山海小记 test', 'utf16le')]);
assert.equal(ER.decodeText(utf16).encoding, 'UTF-16LE');
assert.equal(ER.decodeText(utf16).text, '山海小记 test');

const latin = Buffer.from('caf\xe9 \x93quoted\x94', 'latin1');
const c = ER.decodeText(latin);
assert.ok(c.text.includes('café'));
assert.ok(c.text.includes('“quoted”'));
console.log('cp1252 ok:', c.encoding);

// UTF-8 with one broken byte should still prefer UTF-8 when mostly valid.
const broken = Buffer.concat([Buffer.from('这是一段正常的中文文字，'), Buffer.from([0xFF]), Buffer.from('后面还有内容。')]);
const d = ER.decodeText(broken);
assert.equal(d.encoding, 'UTF-8');
console.log('broken utf8 ok:', d.encoding, d.text.includes('\uFFFD'));
