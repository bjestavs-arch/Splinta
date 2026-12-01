import { parseLog, FORMATS } from './parser.js';
import {
  DEFAULT_FILTERS, parseAliases, prepare, applyFilters, overview, playerStats, mapStats,
  partnerStats, headToHead, timeline, formatSummary, lineupStats, sideCounts, mapMatchup,
} from './analysis.js';
import { barChart, rateChart, splitBars } from './charts.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* privat läge */ } },
};

const state = {
  all: [],
  displayName: (k) => k,
  filters: { ...DEFAULT_FILTERS },
  tab: store.get('splinta.tab') || 'overview',
  granularity: 'quarter',
  splitVariants: false,
  mapMode: 'sides', // 'sides' | 'teams'
  matchup: '', // "lagA|lagB"
  mapSort: 'games', // 'games' | 'even'
  playerSort: 'games',
  matchSearch: '',
  matchPage: 0,
  openMatch: null,
};

// ---------- formatering ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)} %`);
const num = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
const dateFmt = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' });
const dtFmt = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const fdate = (d) => (d ? dateFmt.format(d) : '–');
const fdt = (d) => (d ? dtFmt.format(d) : '–');
const dur = (s) => (s == null ? '–' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const hours = (s) => `${Math.round(s / 3600)} h`;
const name = (k) => esc(state.displayName(k));
const sideName = { spy: 'Spioner', merc: 'Legosoldater' };
const limit = (v) => (v === Infinity ? '∞' : v ?? '–');

// ---------- inläsning ----------
// source: { kind: 'local' | 'embedded' | 'file', name? }
function load(text, source) {
  const { matches } = parseLog(text);
  state.all = matches;
  state.source = source;
  applyAliases();
  $('#drop').hidden = true;
  $('#app').hidden = false;
  fillSelects();
  render();
  showSource();
}

function showSource(message, isError = false) {
  const el = $('#source');
  el.classList.toggle('error', isError);
  if (message) {
    el.textContent = message;
    return;
  }
  const src = state.source;
  if (!src) return (el.textContent = '');
  const done = state.all.filter((m) => m.status === 'complete');
  const last = done.findLast((m) => m.date)?.date;
  const what = {
    embedded: 'Publicerad logg',
    file: src.name,
    local: `Lokal fil ${src.name}, visas bara för dig`,
  }[src.kind];
  el.textContent = `${what} · ${state.all.length} poster, senaste match ${fdate(last)}`;
  const embedded = document.getElementById('embedded-log');
  if (src.kind === 'local' && embedded) {
    const back = document.createElement('button');
    back.type = 'button';
    back.textContent = 'Visa publicerade loggen';
    back.addEventListener('click', () => load(embedded.textContent, { kind: 'embedded' }));
    el.append(' · ', back);
  }
}

function applyAliases() {
  const aliases = parseAliases($('#filters [name=aliases]').value);
  const { displayName } = prepare(state.all, aliases);
  state.displayName = displayName;
}

$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) load(await readFile(f), { kind: 'local', name: f.name });
});

async function readFile(f) {
  // Loggen är ASCII/Latin-1; läs så att ovanliga tecken i namn överlever.
  const buf = await f.arrayBuffer();
  return new TextDecoder('latin1').decode(buf);
}

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const f = e.dataTransfer.files[0];
  if (f) load(await readFile(f), { kind: 'local', name: f.name });
});

// ---------- filter ----------
const form = $('#filters');
form.aliases.value = store.get('splinta.aliases') || '';

function fillSelects() {
  const { all } = state;
  const maps = new Map();
  const players = new Map();
  for (const m of all) {
    if (m.status !== 'complete') continue;
    maps.set(m.map.key, (maps.get(m.map.key) || 0) + 1);
    for (const p of m.players) players.set(p.key, (players.get(p.key) || 0) + 1);
  }
  const mapOpts = [...maps].sort((a, b) => b[1] - a[1]);
  form.map.innerHTML = '<option value="">Alla kartor</option>' + mapOpts.map(([k, n]) => `<option value="${esc(k)}">${esc(all.find((m) => m.map.key === k).map.base)} (${n})</option>`).join('');
  form.map.value = state.filters.map;
  const plOpts = [...players].sort((a, b) => b[1] - a[1]);
  form.player.innerHTML = '<option value="">Alla spelare</option>' + plOpts.map(([k, n]) => `<option value="${esc(k)}">${name(k)} (${n})</option>`).join('');
  form.player.value = state.filters.player;
}

function readFilters() {
  const day = (v, end) => (v ? new Date(`${v}T${end ? '23:59:59' : '00:00:00'}`) : null);
  state.filters = {
    from: day(form.from.value),
    to: day(form.to.value, true),
    formats: $$('[name=fmt]', form).filter((c) => c.checked).map((c) => c.value),
    map: form.map.value,
    player: form.player.value,
    lineup: form.lineup.value,
    decidedOnly: form.decided.checked,
  };
  state.matchPage = 0;
}

form.addEventListener('input', (e) => {
  if (e.target.name === 'aliases') {
    store.set('splinta.aliases', form.aliases.value);
    applyAliases();
    fillSelects();
  }
  readFilters();
  render();
});
form.addEventListener('submit', (e) => e.preventDefault());
$('#reset').addEventListener('click', () => {
  form.from.value = form.to.value = '';
  form.map.value = form.player.value = '';
  form.lineup.value = 'versus';
  form.decided.checked = true;
  $$('[name=fmt]', form).forEach((c) => (c.checked = true));
  readFilters();
  render();
});

function setPlayerFilter(k) {
  form.player.value = k;
  readFilters();
  render();
}

// ---------- flikar ----------
$$('.tabs button').forEach((b) =>
  b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    store.set('splinta.tab', state.tab);
    render();
  }),
);

function render() {
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  const sel = applyFilters(state.all, state.filters);
  const view = $('#view');
  const fn = { overview: renderOverview, players: renderPlayers, teams: renderTeams, maps: renderMaps, matches: renderMatches, formats: renderFormats }[state.tab] || renderOverview;
  fn(view, sel);
}

function seg(id, options, current) {
  return `<div class="seg" data-seg="${id}">${options.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === current}">${l}</button>`).join('')}</div>`;
}

function bindSeg(view, id, cb) {
  $$(`[data-seg="${id}"] button`, view).forEach((b) => b.addEventListener('click', () => cb(b.dataset.v)));
}

function topPlayers(sel, n) {
  return playerStats(sel).slice(0, n).map((p) => p.key);
}

// ---------- översikt ----------
function renderOverview(view, sel) {
  const o = overview(sel);
  const broken = state.all.filter((m) => m.status !== 'complete').length;
  const undated = sel.filter((m) => !m.date).length;
  const decided = sel.filter((m) => m.winner).length;
  view.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="k">Matcher</div><div class="v">${o.matches}</div><div class="d">av ${state.all.length} poster i loggen</div></div>
      <div class="tile"><div class="k">Speltid</div><div class="v">${hours(o.playedSeconds)}</div><div class="d">snitt ${dur(Math.round(o.playedSeconds / (o.matches || 1)))} per match</div></div>
      <div class="tile"><div class="k">Spionerna vann</div><div class="v">${pct(o.spyRate)}</div><div class="d">${o.spyWins} spionvinster, ${o.mercWins} legovinster</div></div>
      <div class="tile"><div class="k">Period</div><div class="v" style="font-size:1.05rem;padding:.45rem 0">${fdate(o.first)} – ${fdate(o.last)}</div><div class="d">${undated ? `${undated} matcher utan datum (format D), ` : ''}${broken} trasiga poster utelämnade</div></div>
    </div>
    <div class="card">
      <div class="chart-head"><h2>Matcher per period</h2>${seg('gran', [['month', 'Månad'], ['quarter', 'Kvartal'], ['year', 'År']], state.granularity)}</div>
      <p class="muted">Bandet längst ned visar vilket loggformat perioden skrevs i, så att du ser var formatbytena ligger.</p>
      <div id="c-games"></div>
    </div>
    <div class="grid2">
      <div class="card">
        <h2>Spionernas vinstandel</h2>
        <p class="muted">Andel av ${decided} avgjorda matcher som spionerna vann. Streckad linje = 50 %.</p>
        <div id="c-spy"></div>
      </div>
      <div class="card">
        <h2>Vinstandel per spelare</h2>
        <p class="muted">De fyra spelarna med flest matcher i urvalet.</p>
        <div id="c-players"></div>
      </div>
    </div>`;
  bindSeg(view, 'gran', (v) => {
    state.granularity = v;
    render();
  });
  const keys = topPlayers(sel, 4);
  const tl = timeline(sel, keys, state.granularity);
  barChart($('#c-games', view), tl, {
    label: 'Antal matcher per period',
    valueOf: (b) => b.games,
    tipOf: (b) => `${b.period}\n${b.games} matcher\nFormat: ${b.formats.join(', ')}`,
  });
  rateChart($('#c-spy', view), tl, [{ name: 'Spioner', cls: 's1', values: tl.map((b) => b.spyRate), games: tl.map((b) => b.decided) }], {
    label: 'Spionernas vinstandel per period',
    tipOf: (b) => `${b.period}\nSpioner vann ${pct(b.spyRate)} (${b.spyWins} av ${b.decided})`,
  });
  rateChart(
    $('#c-players', view),
    tl,
    keys.map((k, i) => ({
      name: state.displayName(k),
      cls: `s${i + 1}`,
      values: tl.map((b) => (b.players[k].games ? b.players[k].wins / b.players[k].games : null)),
      games: tl.map((b) => b.players[k].games),
    })),
    {
      label: 'Vinstandel per spelare och period',
      tipOf: (b) => `${b.period}\n` + keys.map((k) => `${state.displayName(k)}: ${b.players[k].games ? `${pct(b.players[k].wins / b.players[k].games)} (${b.players[k].wins}/${b.players[k].games})` : '–'}`).join('\n'),
    },
  );
}

// ---------- spelare ----------
const PLAYER_COLS = [
  ['name', 'Spelare', (p) => `<a class="plink" data-player="${esc(p.key)}">${name(p.key)}</a>`, (p) => state.displayName(p.key).toLowerCase()],
  ['games', 'Matcher', (p) => p.games],
  ['winRate', 'Vinst', (p) => pct(p.winRate)],
  ['wl', 'V–F', (p) => `${p.wins}–${p.losses}`, (p) => p.wins - p.losses],
  ['spyGames', 'Som spion', (p) => p.spy.games, (p) => p.spy.games],
  ['spyWinRate', 'Spion vinst', (p) => pct(p.spyWinRate)],
  ['spyObjPerGame', 'Mål / spionmatch', (p) => num(p.spyObjPerGame)],
  ['spyDeathsPerGame', 'Döda / spionmatch', (p) => num(p.spyDeathsPerGame)],
  ['mercGames', 'Som lego', (p) => p.merc.games, (p) => p.merc.games],
  ['mercWinRate', 'Lego vinst', (p) => pct(p.mercWinRate)],
  ['mercKillsPerGame', 'Kills / legomatch', (p) => num(p.mercKillsPerGame)],
  ['mercKd', 'Lego K/D', (p) => num(p.mercKd)],
  ['hosted', 'Värd', (p) => p.hosted],
  ['last', 'Senast', (p) => fdate(p.last), (p) => p.last?.getTime() ?? 0],
];

function renderPlayers(view, sel) {
  const stats = playerStats(sel);
  const col = PLAYER_COLS.find((c) => c[0] === state.playerSort) || PLAYER_COLS[1];
  const key = col[3] || ((p) => p[col[0]] ?? -1);
  stats.sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return typeof x === 'string' ? x.localeCompare(y) : y - x;
  });
  view.innerHTML = `
    <div class="card">
      <h2>Spelare</h2>
      <p class="muted">Klicka på en kolumn för att sortera och på ett namn för att filtrera på spelaren. Spionernas mål räknas per spelare, legosoldaternas K/D är kills delat med egna dödsfall.</p>
      <div class="table-wrap"><table>
        <thead><tr>${PLAYER_COLS.map((c) => `<th data-sort="${c[0]}" class="${c[0] === col[0] ? 'sorted' : ''}">${c[1]}</th>`).join('')}</tr></thead>
        <tbody>${stats.map((p) => `<tr>${PLAYER_COLS.map((c) => `<td>${c[2](p)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="14" class="empty">Inga matcher i urvalet</td></tr>'}</tbody>
      </table></div>
    </div>`;
  $$('th[data-sort]', view).forEach((th) =>
    th.addEventListener('click', () => {
      state.playerSort = th.dataset.sort;
      render();
    }),
  );
  $$('[data-player]', view).forEach((a) => a.addEventListener('click', () => setPlayerFilter(a.dataset.player)));
}

// ---------- lag ----------
function renderTeams(view, sel) {
  const partners = partnerStats(sel).filter((p) => p.games >= 3);
  const lineups = lineupStats(sel).filter((l) => l.games >= 3);
  const stats = playerStats(sel);
  const minGames = Math.max(5, Math.round(sel.length * 0.02));
  const keys = stats.filter((p) => p.games >= minGames).slice(0, 10).map((p) => p.key);
  const grid = headToHead(sel, keys);
  const team = (ks) => ks.map(name).join(' + ');
  view.innerHTML = `
    <div class="card">
      <h2>Laguppställningar mot varandra</h2>
      <p class="muted">Exakta lag (minst 3 möten). Vänster lag:s vinster, totalt och uppdelat på vem som spelade spion.</p>
      <div class="table-wrap"><table>
        <thead><tr><th class="l">Lag 1</th><th class="l">Lag 2</th><th>Möten</th><th>Lag 1 vann</th><th>Lag 1 som spion</th><th>Lag 2 som spion</th></tr></thead>
        <tbody>${lineups.map((l) => `<tr><td class="l">${team(l.a)}</td><td class="l">${team(l.b)}</td><td>${l.games}</td><td>${l.aWins} (${pct(l.aWins / l.games)})</td><td>${l.aSpyWins}/${l.aSpyGames} vinster</td><td>${l.bSpyWins}/${l.bSpyGames} vinster</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Inga återkommande uppställningar</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="grid2">
      <div class="card">
        <h2>Lagkamrater</h2>
        <p class="muted">Par som spelat i samma lag minst 3 gånger.</p>
        <div class="table-wrap"><table>
          <thead><tr><th class="l">Par</th><th>Matcher</th><th>Vinst</th><th>Som spioner</th><th>Som lego</th></tr></thead>
          <tbody>${partners.map((p) => `<tr><td class="l">${name(p.a)} + ${name(p.b)}</td><td>${p.games}</td><td>${pct(p.winRate)}</td><td>${p.spy.wins}/${p.spy.games}</td><td>${p.merc.wins}/${p.merc.games}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Inga par</td></tr>'}</tbody>
        </table></div>
      </div>
      <div class="card">
        <h2>Inbördes möten</h2>
        <p class="muted">Radspelarens vinstandel mot kolumnspelaren när de stod i olika lag (spelare med minst ${minGames} matcher).</p>
        <div class="table-wrap"><table class="h2h">
          <thead><tr><th></th>${keys.map((k) => `<th>${name(k)}</th>`).join('')}</tr></thead>
          <tbody>${keys.map((r, i) => `<tr><th class="l">${name(r)}</th>${keys.map((c, j) => {
            const g = grid[i][j];
            if (i === j || !g.games) return '<td class="cell muted">·</td>';
            const rate = g.wins / g.games;
            return `<td class="cell ${rate > 0.5 ? 'win' : rate < 0.5 ? 'loss' : ''}" title="${g.wins} av ${g.games}">${pct(rate)}<br><span class="muted">${g.games}</span></td>`;
          }).join('')}</tr>`).join('')}</tbody>
        </table></div>
      </div>
    </div>`;
}

// ---------- kartor ----------
function renderMaps(view, sel) {
  if (state.mapMode === 'teams') return renderMapTeams(view, sel);
  const rows = mapStats(sel, state.splitVariants);
  const label = (r) => (r.variant && r.variant !== 'Original' ? `${r.name} (${r.variant})` : r.name);
  const top = rows.slice(0, 25);
  view.innerHTML = `
    <div class="card">
      <div class="chart-head">
        <h2>Vinster per karta</h2>
        ${seg('mapmode', [['sides', 'Spioner mot lego'], ['teams', 'Lag mot lag']], state.mapMode)}
      </div>
      <div class="chart-head">
        <div class="legend"><span style="--c:var(--series-1)">Spioner</span><span style="--c:var(--series-2)">Legosoldater</span></div>
        ${seg('variants', [['0', 'Slå ihop varianter'], ['1', 'Dela upp varianter']], state.splitVariants ? '1' : '0')}
      </div>
      <p class="muted">Kartnamnen har skrivits olika genom åren (t.ex. "Offshore Oilrig" och "OFFSHORE OILRIG") och finns i varianter som Enhanced, Phoenix's och UMP. Som standard slås de ihop till grundkartan. Matcher utan karta (format D) räknas inte här. De ${top.length} mest spelade visas, streckad linje = 50 %.</p>
      <div id="c-maps"></div>
    </div>
    <div class="card">
      <h2>Alla kartor</h2>
      <div class="table-wrap"><table>
        <thead><tr><th class="l">Karta</th><th class="l">Varianter</th><th>Matcher</th><th>Spion vinst</th><th>Snittlängd</th><th>Snittlängd spionvinst</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td class="l">${esc(label(r))}</td><td class="l">${esc(r.variants.join(', '))}</td><td>${r.games}</td><td>${pct(r.spyRate)}</td><td>${dur(Math.round(r.avgSeconds))}</td><td>${r.avgSpyWinSeconds ? dur(Math.round(r.avgSpyWinSeconds)) : '–'}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;
  bindSeg(view, 'mapmode', setMapMode);
  bindSeg(view, 'variants', (v) => {
    state.splitVariants = v === '1';
    render();
  });
  splitBars($('#c-maps', view), top, {
    label: 'Spion- och legovinster per karta',
    nameOf: label,
    tipOf: (r) => `${label(r)}\nSpioner ${r.spyWins} (${pct(r.spyRate)})\nLegosoldater ${r.mercWins}\nSnittlängd ${dur(Math.round(r.avgSeconds))}`,
  });
}

function setMapMode(v) {
  state.mapMode = v;
  render();
}

// Lag mot lag: vilka kartor är jämna mellan två bestämda lag, oavsett sida.
function renderMapTeams(view, sel) {
  const lineups = lineupStats(sel).filter((l) => l.games >= 5);
  const keyOf = (l) => `${l.a.join('+')}|${l.b.join('+')}`;
  const team = (k) => k.split('+').map(name).join(' + ');
  if (!lineups.some((l) => keyOf(l) === state.matchup)) state.matchup = lineups[0] ? keyOf(lineups[0]) : '';
  const [a, b] = state.matchup ? state.matchup.split('|') : ['', ''];
  const rows = state.matchup ? mapMatchup(sel, a, b) : [];
  if (state.mapSort === 'even') rows.sort((x, y) => x.balance - y.balance || y.games - x.games);
  const charted = rows.filter((r) => r.games >= 4).slice(0, 25);
  const verdict = (r) => {
    if (r.games < 6) return '<span class="muted">för få</span>';
    if (r.balance <= 0.1) return '<span class="pill even">Jämn</span>';
    return `<span class="pill">${r.aRate > 0.5 ? team(a) : team(b)}</span>`;
  };
  const totals = rows.reduce((t, r) => ({ games: t.games + r.games, aWins: t.aWins + r.aWins }), { games: 0, aWins: 0 });
  const even = rows.filter((r) => r.games >= 6 && r.balance <= 0.1).length;
  view.innerHTML = `
    <div class="card">
      <div class="chart-head">
        <h2>Vinster per karta</h2>
        ${seg('mapmode', [['sides', 'Spioner mot lego'], ['teams', 'Lag mot lag']], state.mapMode)}
      </div>
      <div class="map-controls">
        <label>Möte <select id="matchup">${lineups.map((l) => `<option value="${esc(keyOf(l))}" ${keyOf(l) === state.matchup ? 'selected' : ''}>${team(l.a.join('+'))} mot ${team(l.b.join('+'))} (${l.games})</option>`).join('')}</select></label>
        ${seg('mapsort', [['games', 'Mest spelade'], ['even', 'Jämnast först']], state.mapSort)}
      </div>
      <p class="muted">Kartorna spelas oftast två gånger med ombytta sidor, så andelen visar hur jämn kartan är mellan lagen oavsett vem som är spion. ${rows.length ? `Totalt vann ${team(a)} ${totals.aWins} av ${totals.games} (${pct(totals.aWins / totals.games)}). ${even} kartor är jämna (40–60 %, minst 6 möten).` : 'Inga återkommande möten i urvalet.'} Kartor med minst 4 möten visas, streckad linje = 50 %.</p>
      ${rows.length ? `<div class="legend"><span style="--c:var(--series-3)">${team(a)}</span><span style="--c:var(--series-4)">${team(b)}</span></div>` : ''}
      <div id="c-maps"></div>
    </div>
    <div class="card">
      <h2>Alla kartor i mötet</h2>
      <div class="table-wrap"><table>
        <thead><tr><th class="l">Karta</th><th>Möten</th><th>${team(a)} vann</th><th>${team(a)} som spion</th><th>${team(a)} som lego</th><th class="l">Fördel</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td class="l">${esc(r.name)}</td><td>${r.games}</td><td>${r.aWins}–${r.bWins} (${pct(r.aRate)})</td><td>${r.aSpyWins}/${r.aSpyGames}</td><td>${r.aMercWins}/${r.aMercGames}</td><td class="l">${verdict(r)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Inga möten</td></tr>'}</tbody>
      </table></div>
    </div>`;
  bindSeg(view, 'mapmode', setMapMode);
  bindSeg(view, 'mapsort', (v) => {
    state.mapSort = v;
    render();
  });
  $('#matchup', view)?.addEventListener('change', (e) => {
    state.matchup = e.target.value;
    render();
  });
  splitBars($('#c-maps', view), charted, {
    label: 'Vinster per karta mellan två lag',
    nameOf: (r) => r.name,
    left: (r) => r.aWins,
    right: (r) => r.bWins,
    cls: ['s3', 's4'],
    tipOf: (r) => `${r.name}\n${team(a)}: ${r.aWins} (${pct(r.aRate)})\n${team(b)}: ${r.bWins}\n${team(a)} som spion ${r.aSpyWins}/${r.aSpyGames}, som lego ${r.aMercWins}/${r.aMercGames}`,
  });
}

// ---------- matcher ----------
function renderMatches(view, sel) {
  const q = state.matchSearch.trim().toLowerCase();
  const list = sel
    .filter((m) => !q || m.map.raw.toLowerCase().includes(q) || m.players.some((p) => p.name.toLowerCase().includes(q) || state.displayName(p.key).toLowerCase().includes(q)))
    .slice()
    .reverse();
  const per = 50;
  const pages = Math.max(1, Math.ceil(list.length / per));
  state.matchPage = Math.min(state.matchPage, pages - 1);
  const page = list.slice(state.matchPage * per, state.matchPage * per + per);
  const roster = (m, t) => m.players.filter((p) => p.team === t).map((p) => name(p.key)).join(', ') || '–';
  view.innerHTML = `
    <div class="card">
      <div class="chart-head"><h2>Matcher (${list.length})</h2><input class="search" type="search" placeholder="Sök karta eller spelare" value="${esc(state.matchSearch)}"></div>
      <p class="muted">Senaste först. Klicka på en rad för detaljer.</p>
      <div class="table-wrap"><table>
        <thead><tr><th class="l">Tid</th><th class="l">Format</th><th class="l">Karta</th><th class="l">Spioner</th><th class="l">Legosoldater</th><th class="l">Vinnare</th><th>Längd</th><th class="l">Slut</th></tr></thead>
        <tbody>${page.map((m) => `
          <tr class="match-row" data-i="${m.index}">
            <td class="l">${m.date ? fdt(m.date) : '<span class="muted">okänd</span>'}</td><td class="l">${m.format}</td><td class="l">${m.map.raw ? esc(m.map.raw) : '<span class="muted">okänd</span>'}</td>
            <td class="l">${roster(m, 'spy')}</td><td class="l">${roster(m, 'merc')}</td>
            <td class="l">${m.winner ? `<span class="pill ${m.winner}">${sideName[m.winner]}</span>` : '<span class="muted">Ingen</span>'}</td>
            <td>${dur(m.playedTime)}</td><td class="l">${esc(m.finish ?? '–')}</td>
          </tr>${state.openMatch === m.index ? `<tr class="match-detail"><td colspan="8">${matchDetail(m)}</td></tr>` : ''}`).join('') || '<tr><td colspan="8" class="empty">Inga matcher</td></tr>'}
        </tbody>
      </table></div>
      <div class="pager"><button type="button" data-p="-1" ${state.matchPage ? '' : 'disabled'}>Föregående</button><span>Sida ${state.matchPage + 1} av ${pages}</span><button type="button" data-p="1" ${state.matchPage < pages - 1 ? '' : 'disabled'}>Nästa</button></div>
    </div>`;
  const search = $('.search', view);
  search.addEventListener('input', () => {
    state.matchSearch = search.value;
    state.matchPage = 0;
    render();
    const s = $('#view .search');
    s.focus();
    s.setSelectionRange(s.value.length, s.value.length);
  });
  $$('.match-row', view).forEach((tr) =>
    tr.addEventListener('click', () => {
      const i = +tr.dataset.i;
      state.openMatch = state.openMatch === i ? null : i;
      render();
    }),
  );
  $$('[data-p]', view).forEach((b) =>
    b.addEventListener('click', () => {
      state.matchPage += +b.dataset.p;
      render();
    }),
  );
}

function matchDetail(m) {
  const c = sideCounts(m);
  const rows = m.players
    .slice()
    .sort((a, b) => (a.team === b.team ? 0 : a.team === 'spy' ? -1 : 1))
    .map((p) => `<tr><td class="l">${esc(p.name)}${p.host ? ' <span class="pill">värd</span>' : ''}</td><td class="l"><span class="pill ${p.team}">${sideName[p.team] ?? '?'}</span></td>${p.hasStats ? `<td>${p.kills}</td><td>${p.deaths}</td><td>${p.objectives}</td>` : '<td class="muted">–</td><td class="muted">–</td><td class="muted">–</td>'}</tr>`)
    .join('');
  const t = (s) => m.teams[s];
  return `<div class="detail-grid">
    <table><thead><tr><th class="l">Spelare</th><th class="l">Lag</th><th>Kills</th><th>Döda</th><th>Mål</th></tr></thead><tbody>${rows}</tbody></table>
    <dl class="kv">
      <dt>Läge</dt><dd>${esc(m.mode ?? '–')}${m.format === 'A' ? ' <span class="muted">(format A skriver alltid "Multi")</span>' : ''}</dd>
      <dt>Lag</dt><dd>${c.spy} mot ${c.merc}</dd>
      <dt>Mål</dt><dd>${m.objectivesTotal != null ? `${m.objectivesTotal} st, ` : ''}sista klart efter ${dur(m.lastObjectiveTime)}</dd>
      <dt>Tidsgräns</dt><dd>${m.timeLimit === Infinity ? '∞' : dur(m.timeLimit)}</dd>
      <dt>Liv</dt><dd>Spioner ${limit(t('spy')?.lives)}, lego ${limit(t('merc')?.lives)}</dd>
      <dt>Respawn</dt><dd>Spioner ${t('spy')?.respawnTime ?? '–'} s, lego ${t('merc')?.respawnTime ?? '–'} s</dd>
      <dt>Logg</dt><dd class="raw">rad ${m.line}, format ${m.format}${m.rawTime ? `, ${m.timeSource === 'utc' ? 'UTCTime' : 'NewGame'}=${esc(m.rawTime)}` : ''}</dd>
      ${m.format === 'D' ? '<dt>Obs</dt><dd class="muted">Format D loggar varken tid, karta eller statistik per spelare.</dd>' : ''}
    </dl>
  </div>`;
}

// ---------- loggformat ----------
function renderFormats(view) {
  const summary = formatSummary(state.all);
  const broken = state.all.filter((m) => m.status !== 'complete');
  const map = (mp) => [...mp].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} (${n})`).join(', ') || '–';
  view.innerHTML = `
    <div class="card">
      <h2>Hur loggen har förändrats</h2>
      <p class="muted">Spelet har skrivit matcherna på fyra olika sätt. Varje post känns igen för sig och översätts till samma modell, så statistiken går att jämföra över hela perioden. Filtret "Loggformat" ovan låter dig jämföra perioderna.</p>
      <div class="table-wrap"><table class="cmp">
        <thead><tr><th class="l">Fält</th><th class="l">A (2021 – juni 2024)</th><th class="l">B (juni 2024 – mars 2025)</th><th class="l">C (mars 2025 – okt 2026)</th><th class="l">D (okt 2026 –)</th></tr></thead>
        <tbody>
          <tr><td class="l">Sektioner</td><td class="l"><code>[MATCHINFO]</code>, <code>[ENDGAMEINFO]</code></td><td class="l"><code>[MatchInfo]</code>, <code>[EndGameInfo]</code></td><td class="l muted">som B</td><td class="l">bara <code>[TeamInfoSpy]</code>, <code>[TeamInfoMerc]</code>, <code>[EndGameInfo]</code>, ingen startrad och inga <code>[PlayerN]</code></td></tr>
          <tr><td class="l">Starttid</td><td class="l"><code>NewGame=Thu Apr 01 16:09:40 2021</code> (lokal tid)</td><td class="l muted">som A</td><td class="l"><code>UTCTime=2025-03-31 18:56:41</code> (UTC, visas i din lokala tid)</td><td class="l">saknas, matcherna har ingen tid och ingen karta</td></tr>
          <tr><td class="l">Läge</td><td class="l"><code>Alternate=falseMode=Multi</code> (samma rad, säger inget om spelläget)</td><td class="l"><code>Alternate=False</code> + <code>Mode=Story</code></td><td class="l muted">som B</td><td class="l">saknas</td></tr>
          <tr><td class="l">Lag / vinnare</td><td class="l"><code>SPY</code>/<code>MERC</code>, <code>Victory=SPY|MERCS</code></td><td class="l"><code>Spy</code>/<code>Merc</code>, <code>Victory=Spies|Mercs</code></td><td class="l muted">som B</td><td class="l muted">som B, lagen läses från uppställningen</td></tr>
          <tr><td class="l">Sant/falskt</td><td class="l"><code>true</code>/<code>false</code></td><td class="l"><code>True</code>/<code>False</code></td><td class="l muted">som B</td><td class="l muted">som B</td></tr>
          <tr><td class="l">Sista mål</td><td class="l"><code>LastObjectiveTimetaken</code></td><td class="l"><code>LastObjectiveTimeTaken</code></td><td class="l muted">som B</td><td class="l muted">som B</td></tr>
        </tbody>
      </table></div>
    </div>
    <div class="format-cards">${summary.map((s) => `
      <div class="card">
        <h3>${esc(FORMATS[s.format].label)}</h3>
        <p class="muted" style="margin:0;font-size:.85rem">${esc(FORMATS[s.format].description)}</p>
        <dl class="kv">
          <dt>Period</dt><dd>${fdate(s.first)} – ${fdate(s.last)}</dd>
          <dt>Rader</dt><dd>${s.firstLine} – ${s.lastLine}</dd>
          <dt>Poster</dt><dd>${s.total} (${s.complete} kompletta)</dd>
          <dt>Avbrutna</dt><dd>${s.incomplete} <span class="muted">start utan slut</span></dd>
          <dt>Fragment</dt><dd>${s.fragment} <span class="muted">slut utan start</span></dd>
          <dt>Avgjorda</dt><dd>${s.decided}</dd>
          <dt>Läge</dt><dd>${map(s.modes)}</dd>
          <dt>Avslut</dt><dd>${map(s.finishes)}</dd>
        </dl>
      </div>`).join('')}
    </div>
    <div class="card">
      <h2>Trasiga poster (${broken.length})</h2>
      <p class="muted">Avbrutna poster (spelet kraschade eller matchen avbröts innan resultatet skrevs) och fragment (resultat utan matchhuvud) räknas inte i statistiken.</p>
      <div class="table-wrap"><table>
        <thead><tr><th class="l">Rad</th><th class="l">Typ</th><th class="l">Format</th><th class="l">Tid</th><th class="l">Karta</th><th class="l">Spelare</th></tr></thead>
        <tbody>${broken.map((m) => `<tr><td class="l">${m.line}</td><td class="l">${m.status === 'fragment' ? 'Fragment' : 'Avbruten'}</td><td class="l">${m.format}</td><td class="l">${fdt(m.date)}</td><td class="l">${esc(m.map.raw || '–')}</td><td class="l">${m.players.map((p) => esc(p.name)).join(', ')}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

let resizeTimer;
let lastWidth = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === lastWidth || $('#app').hidden) return;
  lastWidth = innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 150);
});

// ---------- tooltip ----------
const tip = $('#tip');
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (!t) {
    tip.hidden = true;
    return;
  }
  tip.textContent = t.getAttribute('data-tip');
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14;
  let y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
});

// ---------- uppladdning (publicerad sida) ----------
// Den publicerade sidan bär loggen inbäddad. Den som får ändra sidan kan
// ladda upp en ny logg: sidan bygger då om sig själv från sin egen mall
// (page-template, se scripts/build-single.mjs) med den nya loggen och
// publicerar den som en ny version. Alla besökare, även utloggade på en
// publik länk, ser därefter den nya loggen. Utanför claude.ai hoppas detta över.
const LOG_MARK = '@@' + 'LOG@@';
const TEMPLATE_MARK = '@@' + 'TEMPLATE@@';
const SKELETON_HEAD =
  '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' +
  ':root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}' +
  '</style></head><body>';
let artifactApi = null;

async function initPublishing() {
  const tpl = document.getElementById('page-template');
  if (!tpl || !window.claude?.use) return;
  const [artifact, user] = await Promise.all([window.claude.use('artifact'), window.claude.use('user')]);
  if (!artifact || !user || !(await user.canEdit().catch(() => false))) return;
  artifactApi = artifact;
  $('#upload-btn').hidden = false;
}

const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

function buildPage(logText) {
  const b64 = document.getElementById('page-template').textContent.trim();
  const template = fromBase64(b64);
  // Funktioner som ersättare så att "$" i loggen inte tolkas som mönster.
  const page = template.replace(TEMPLATE_MARK, () => b64).replace(LOG_MARK, () => logText);
  return `${SKELETON_HEAD}${page}</body></html>`;
}

const UPLOAD_ERRORS = {
  too_large: 'Filen är för stor för att publiceras.',
  rate_limited: 'För många uppladdningar på kort tid. Vänta en stund och försök igen.',
  not_writer: 'Du har inte behörighet att ändra den här sidan.',
  not_granted: 'Du har inte behörighet att ändra den här sidan.',
  conflict: 'Sidan uppdaterades samtidigt av någon annan. Den laddas om, försök sedan igen.',
};

$('#upload').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !artifactApi) return;
  const text = (await readFile(f)).replace(/\r\n/g, '\n');
  const matches = parseLog(text).matches.filter((m) => m.status === 'complete');
  if (!matches.length) {
    showSource(`${f.name} innehåller inga matcher. Välj ChaosTheory.log från spelets mapp.`, true);
    return;
  }
  if (/<\/script|<!--/i.test(text)) {
    showSource(`${f.name} innehåller tecken som inte går att bädda in i sidan.`, true);
    return;
  }
  showSource(`Publicerar ${f.name} med ${matches.length} matcher …`);
  try {
    await artifactApi.publish(buildPage(text));
    showSource(`${f.name} är publicerad. Sidan laddas om med den nya loggen.`);
  } catch (err) {
    showSource(UPLOAD_ERRORS[err?.code] || 'Uppladdningen misslyckades. Försök igen.', true);
  }
});

// Körs sist så att formulär och lyssnare finns. Inbäddad logg (fristående
// HTML-fil) eller data/ChaosTheory.log bredvid sidan läses in direkt.
(async () => {
  const embedded = document.getElementById('embedded-log');
  initPublishing();
  if (embedded) return load(embedded.textContent, { kind: 'embedded' });
  try {
    const res = await fetch('data/ChaosTheory.log');
    if (res.ok) load(new TextDecoder('latin1').decode(await res.arrayBuffer()), { kind: 'file', name: 'data/ChaosTheory.log' });
  } catch { /* ingen fil – vänta på att användaren väljer en */ }
})();
