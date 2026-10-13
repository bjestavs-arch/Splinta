import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLog, normMap, normVictory, normTeam, parseNewGame, parseUtcTime } from '../src/parser.js';
import { prepare, applyFilters, DEFAULT_FILTERS, playerStats, parseAliases, formatSummary, lineupStats } from '../src/analysis.js';

// Utdrag ur en riktig logg (CRLF): fragment, A, avbruten A, A, B, fragment B, C.
const text = readFileSync(new URL('./fixtures/sample.log', import.meta.url), 'latin1');
const { matches } = parseLog(text);

test('hittar alla poster och deras status och format', () => {
  assert.deepEqual(
    matches.map((m) => `${m.format}:${m.status}`),
    ['A:fragment', 'A:complete', 'A:incomplete', 'A:complete', 'B:complete', 'B:fragment', 'C:complete'],
  );
});

test('format A: Mode inklistrad efter Alternate och lokal NewGame', () => {
  const m = matches[1];
  assert.equal(m.alternate, false);
  assert.equal(m.mode, 'Multi');
  assert.equal(m.timeSource, 'local');
  assert.deepEqual([m.date.getFullYear(), m.date.getMonth(), m.date.getDate(), m.date.getHours()], [2021, 3, 1, 16]);
  assert.equal(m.winner, 'spy');
  assert.equal(m.players[0].team, 'spy');
  assert.equal(m.players[0].host, true);
  assert.equal(m.lastObjectiveTime, 228);
});

test('avbruten post utan spelarsektioner använder lagens uppställning', () => {
  const m = matches[2];
  assert.equal(m.map.base, 'Museum');
  assert.equal(m.winner, null);
  assert.deepEqual(m.players.map((p) => [p.name, p.team, p.hasStats]), [['doxos', 'spy', false], ['bjestavs', 'merc', false]]);
});

test('format B: CamelCase, Mercs och True/False', () => {
  const m = matches[4];
  assert.equal(m.mode, 'Story');
  assert.equal(m.winner, 'merc');
  assert.equal(m.players.find((p) => p.name === 'bjestavs').host, true);
  assert.equal(m.players.find((p) => p.name === 'bjestavs').team, 'merc');
  assert.equal(m.lastObjectiveTime, 0);
});

test('format C: UTCTime tolkas som UTC', () => {
  const m = matches[6];
  assert.equal(m.timeSource, 'utc');
  assert.equal(m.date.toISOString(), '2025-03-31T18:56:41.000Z');
  assert.equal(m.winner, 'spy');
  assert.equal(m.timeLimit, 720);
});

test('normalisering av lag, vinnare, kartor och tider', () => {
  assert.equal(normVictory('MERCS'), 'merc');
  assert.equal(normVictory('Spies'), 'spy');
  assert.equal(normVictory('None'), null);
  assert.equal(normTeam('Spy'), 'spy');
  assert.equal(normTeam('MERC'), 'merc');
  assert.deepEqual(normMap('ENHANCED STEEL SQUAT'), { raw: 'ENHANCED STEEL SQUAT', base: 'Steel Squat', variant: 'Enhanced', key: 'STEEL SQUAT' });
  assert.equal(normMap('Offshore Oilrig').key, normMap('OFFSHORE OILRIG').key);
  assert.equal(normMap("PHOENIX'S WAREHOUSE").variant, "Phoenix's");
  assert.equal(normMap('ENH SCHERMERHORN SABO').key, 'SCHERMERHORN SABO');
  assert.equal(normMap('UMP Vertigo Plaza 2005').variant, 'UMP');
  assert.equal(parseNewGame('Mon Mar 24 21:57:49 2025').getMonth(), 2);
  assert.equal(parseUtcTime('2026-10-13 20:24:27').toISOString(), '2026-10-13T20:24:27.000Z');
});

test('"Inf" blir oändligt', () => {
  const { matches: ms } = parseLog('>>>>>>>>\n[MATCHINFO]\nMap=AQUARIUS\nAlternate=falseMode=DeathMatch\nTimeLimit=Inf\n[TEAMINFOSPY]\nLives=Inf\n[ENDGAMEINFO]\nVictory=None\n<<<<<<<<\n');
  assert.equal(ms[0].timeLimit, Infinity);
  assert.equal(ms[0].teams.spy.lives, Infinity);
  assert.equal(ms[0].mode, 'DeathMatch');
});

test('analys: filter, skiftlägesoberoende namn och alias', () => {
  prepare(matches, parseAliases('LogiMoxx = LogiMoX'));
  const sel = applyFilters(matches, DEFAULT_FILTERS);
  // Bara kompletta, avgjorda matcher med minst en spelare per sida: B och C.
  assert.deepEqual(sel.map((m) => m.format), ['B', 'C']);
  const bj = playerStats(sel).find((p) => p.key === 'bjestavs');
  assert.equal(bj.games, 2);
  assert.equal(bj.wins, 1); // merc-vinst i B, förlust som merc i C
  assert.equal(bj.merc.games, 2);
  const all = applyFilters(matches, { ...DEFAULT_FILTERS, lineup: 'all' });
  assert.equal(all.length, 3);
  assert.equal(applyFilters(matches, { ...DEFAULT_FILTERS, formats: ['C'] }).length, 1);
  assert.equal(lineupStats(sel).length, 1); // samma möte i båda matcherna
  assert.equal(lineupStats(sel)[0].aWins, 1);
});

test('formatsammanfattning räknar trasiga poster', () => {
  const s = Object.fromEntries(formatSummary(matches).map((f) => [f.format, f]));
  assert.equal(s.A.fragment, 1);
  assert.equal(s.A.incomplete, 1);
  assert.equal(s.B.fragment, 1);
  assert.equal(s.C.complete, 1);
});

test('lag mot lag per karta', async () => {
  const { mapMatchup, teamKey } = await import('../src/analysis.js');
  prepare(matches);
  const sel = applyFilters(matches, DEFAULT_FILTERS);
  assert.equal(teamKey(sel[0], 'merc'), 'bjestavs+doxos');
  const rows = mapMatchup(sel, 'bjestavs+doxos', 'kakan+logimox');
  const ghost = rows.find((r) => r.key === 'GHOST TOWN');
  assert.deepEqual([ghost.games, ghost.aWins, ghost.aMercGames, ghost.aMercWins], [1, 1, 1, 1]);
  const zio = rows.find((r) => r.key === 'ZIOPLEX');
  assert.deepEqual([zio.games, zio.aWins, zio.aRate], [1, 0, 0]);
});
