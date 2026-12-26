// Fails when the scripts a visitor waits for before the first paint have grown
// too heavy, usually because something imported the globe directly again.
// Run after a build: node .github/scripts/first-paint.mjs
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const LIMIT_KB = 120;
const site = 'dist/client';

const page = readFileSync(`${site}/index.html`, 'utf8');
const scripts = [...page.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((match) => match[1]);
if (scripts.length === 0) {
  console.error(`No script found in ${site}/index.html. Has the build run?`);
  process.exit(1);
}

let total = 0;
for (const script of scripts) {
  const size = gzipSync(readFileSync(site + script)).length / 1024;
  total += size;
  console.log(`${size.toFixed(1).padStart(7)} KB  ${script}`);
}
console.log(`${total.toFixed(1).padStart(7)} KB  compressed, of ${LIMIT_KB} KB allowed`);
process.exit(total > LIMIT_KB ? 1 : 0);
