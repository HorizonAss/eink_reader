import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';

globalThis.window = globalThis;
for (const file of ['src/00-core.js', 'src/10-inflate.js']) {
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
const { inflateRaw } = globalThis.ER;

function check(name, original) {
  const compressed = zlib.deflateRawSync(original);
  const out = inflateRaw(compressed, original.length);
  const a = Buffer.from(original);
  const b = Buffer.from(out.buffer, out.byteOffset, out.length);
  if (!a.equals(b)) {
    throw new Error(`${name}: mismatch ${a.length} vs ${b.length}`);
  }
  console.log(`ok ${name} (${a.length} -> ${compressed.length})`);
}

check('empty', Buffer.alloc(0));
check('hello', Buffer.from('hello, world'));
check('ascii-100k', Buffer.from('The quick brown fox jumps over the lazy dog. '.repeat(3000)));
check('cjk', Buffer.from('墨读是一个本地阅读器，支持电子墨水屏。'.repeat(5000)));
const random = Buffer.alloc(200000);
for (let i = 0; i < random.length; i++) random[i] = (Math.random() * 256) | 0;
check('random-200k', random);
check('zeros-1m', Buffer.alloc(1024 * 1024));
check('one-byte', Buffer.from([0x42]));

// Force stored blocks and fixed blocks by tuning compression level / strategy.
const text = Buffer.from('stored block test '.repeat(500));
check('stored', zlib.deflateRawSync(text, { level: 0 }));
check('fixed', zlib.deflateRawSync(text, { strategy: zlib.constants.Z_FIXED }));

// Small sizeHint should still grow.
const big = Buffer.from('abc'.repeat(100000));
const out = inflateRaw(zlib.deflateRawSync(big), 10);
if (Buffer.from(out).toString() !== big.toString()) throw new Error('sizeHint growth failed');
console.log('ok sizeHint growth');

let failed = false;
try { inflateRaw(zlib.deflateRawSync(text).subarray(0, 20), text.length); } catch (e) { failed = true; }
if (!failed) throw new Error('truncated stream should fail');
console.log('ok truncated stream rejected');
