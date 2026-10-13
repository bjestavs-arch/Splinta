#!/usr/bin/env node
// Snabb sammanfattning i terminalen: node bin/sc-stats.js ChaosTheory.log
import { readFileSync } from 'node:fs';
import { parseLog } from '../src/parser.js';
import { prepare, applyFilters, DEFAULT_FILTERS, overview, playerStats, mapStats, formatSummary } from '../src/analysis.js';

const file = process.argv[2];
if (!file) {
  console.error('Användning: node bin/sc-stats.js <ChaosTheory.log>');
  process.exit(1);
}
const { matches } = parseLog(readFileSync(file, 'latin1'));
const { displayName } = prepare(matches);
const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const date = (d) => (d ? d.toISOString().slice(0, 10) : '–');

console.log('Loggformat:');
for (const f of formatSummary(matches)) {
  console.log(`  ${f.format}: ${f.total} poster (${f.complete} kompletta, ${f.incomplete} avbrutna, ${f.fragment} fragment)  ${date(f.first)} – ${date(f.last)}`);
}
const sel = applyFilters(matches, DEFAULT_FILTERS);
const o = overview(sel);
console.log(`\n${o.matches} avgjorda versusmatcher, spioner vann ${pct(o.spyRate)}, ${Math.round(o.playedSeconds / 3600)} h speltid\n`);
console.table(
  playerStats(sel)
    .filter((p) => p.games >= 5)
    .map((p) => ({ spelare: displayName(p.key), matcher: p.games, vinst: pct(p.winRate), spy: pct(p.spyWinRate), merc: pct(p.mercWinRate), 'merc K/D': p.mercKd?.toFixed(2) ?? '–', 'obj/spy-match': p.spyObjPerGame?.toFixed(2) ?? '–' })),
);
console.table(mapStats(sel).slice(0, 15).map((m) => ({ karta: m.name, matcher: m.games, 'spy vinst': pct(m.spyRate), varianter: m.variants.join(', ') })));
