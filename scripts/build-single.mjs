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

// Med en logg bäddas även sidans egen mall in (base64), så att den publicerade
// sidan kan bygga om sig själv med en ny logg (se "uppladdning" i src/app.js).
const LOG_MARK = '@@LOG@@';
const TEMPLATE_MARK = '@@TEMPLATE@@';
const page = (extra) => `<title>Splinta matchanalys</title>\n<style>\n${read('styles.css')}</style>\n${body}\n${extra}<script type="module">\n${js}</script>\n`;

let output = page('');
if (logPath) {
  const log = readFileSync(logPath, 'latin1').replace(/\r\n/g, '\n');
  if (/<\/script|<!--/i.test(log)) throw new Error('Loggen innehåller tecken som inte kan bäddas in');
  const template = page(`<script type="text/plain" id="embedded-log">${LOG_MARK}</script>\n<script type="text/plain" id="page-template">${TEMPLATE_MARK}</script>\n`);
  const b64 = Buffer.from(template, 'utf8').toString('base64');
  output = template.replace(TEMPLATE_MARK, () => b64).replace(LOG_MARK, () => log);
}

writeFileSync(out, output);
console.log(`Skrev ${out}`);
