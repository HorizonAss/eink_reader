/*
 * Build the single-file reader: node build.mjs
 * Inlines src/style.css and the ES5 modules into index.html.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const template = await fs.readFile(path.join(root, 'src/index.template.html'), 'utf8');
const css = await fs.readFile(path.join(root, 'src/style.css'), 'utf8');

const scripts = [
  '00-core.js',
  '05-encoding.js',
  'gbk-table.js',
  '10-inflate.js',
  '15-zip.js',
  '20-html.js',
  '30-text.js',
  '40-epub.js',
  '50-mobi.js',
  '60-storage.js',
  '65-supabase-config.js',
  '68-supabase.js',
  '70-app.js',
];

const parts = [];
for (const file of scripts) {
  const code = await fs.readFile(path.join(root, 'src', file), 'utf8');
  parts.push(`/* ---- src/${file} ---- */\n${code}`);
}
const js = parts.join('\n\n');

const html = template
  .replace('@@STYLE@@', () => css)
  .replace('@@SCRIPTS@@', () => js.replace(/<\/script/gi, '<\\/script'));

await fs.writeFile(path.join(root, 'index.html'), html, 'utf8');
const stat = await fs.stat(path.join(root, 'index.html'));
console.log(`index.html built: ${(stat.size / 1024).toFixed(1)} KB`);
