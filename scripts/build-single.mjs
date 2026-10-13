#!/usr/bin/env node
// Bygger en fristående HTML-fil (allt inbäddat), valfritt med en logg inläst.
//   node scripts/build-single.mjs ut.html [ChaosTheory.log]
import { readFileSync, writeFileSync } from 'node:fs';

const [out = 'dist/splinta.html', logPath] = process.argv.slice(2);
const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

// Modulerna slås ihop till ett skript: import-satser tas bort, export-nyckelord likaså.
const js = ['src/parser.js', 'src/analysis.js', 'src/charts.js', 'src/app.js']
  .map((p) => read(p).replace(/^import[\s\S]*?from\s+'[^']+';\n/gm, '').replace(/^export /gm, ''))
  .join('\n');

const html = read('index.html');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/\s*<script type="module" src="src\/app.js"><\/script>/, '');

let embedded = '';
if (logPath) {
  const log = readFileSync(logPath, 'latin1');
  if (/<\/script|<!--/i.test(log)) throw new Error('Loggen innehåller tecken som inte kan bäddas in');
  embedded = `<script type="text/plain" id="embedded-log">${log}</script>\n`;
}

writeFileSync(
  out,
  `<title>Splinta matchanalys</title>\n<style>\n${read('styles.css')}</style>\n${body}\n${embedded}<script type="module">\n${js}</script>\n`,
);
console.log(`Skrev ${out}`);
