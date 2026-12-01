// Statistik ovanpå den normaliserade matchmodellen från parser.js.

export const DEFAULT_FILTERS = {
  from: null, // Date
  to: null, // Date
  formats: ['A', 'B', 'C', 'D'],
  map: '', // map.key
  player: '', // spelarnyckel som måste vara med
  lineup: 'versus', // 'versus' | 'even' | '2v2' | 'all'
  decidedOnly: true, // bara matcher med vinnare
};

// Spelarnamn jämförs utan skiftläge (t.ex. "LogiMOX" och "LogiMoX").
// `aliases` mappar nyckel -> nyckel för manuella sammanslagningar.
export function playerKey(name, aliases = {}) {
  let k = name.trim().toLowerCase();
  const seen = new Set();
  while (aliases[k] && !seen.has(k)) {
    seen.add(k);
    k = aliases[k];
  }
  return k;
}

export function parseAliases(text) {
  const out = {};
  for (const line of (text || '').split(/\n|,/)) {
    const m = /^\s*(.+?)\s*(?:=|->|=>)\s*(.+?)\s*$/.exec(line);
    if (m) out[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return out;
}

// Lägger till spelarnycklar och visningsnamn (senast använda stavning).
export function prepare(matches, aliases = {}) {
  const names = new Map();
  for (const m of matches) {
    for (const p of m.players) {
      p.key = playerKey(p.name, aliases);
      names.set(p.key, p.name);
    }
  }
  for (const [k, v] of Object.entries(aliases)) if (!names.has(v) && names.has(k)) names.set(v, names.get(k));
  return { matches, displayName: (k) => names.get(k) ?? k };
}

export function sideCounts(m) {
  const c = { spy: 0, merc: 0 };
  for (const p of m.players) if (p.team) c[p.team]++;
  return c;
}

export function applyFilters(matches, f) {
  return matches.filter((m) => {
    if (m.status !== 'complete') return false;
    if (!f.formats.includes(m.format)) return false;
    if (f.decidedOnly && !m.winner) return false;
    if (f.from && (!m.date || m.date < f.from)) return false;
    if (f.to && (!m.date || m.date > f.to)) return false;
    if (f.map && m.map.key !== f.map) return false;
    if (f.player && !m.players.some((p) => p.key === f.player)) return false;
    const c = sideCounts(m);
    if (f.lineup === 'versus' && (c.spy < 1 || c.merc < 1)) return false;
    if (f.lineup === 'even' && (c.spy < 1 || c.spy !== c.merc)) return false;
    if (f.lineup === '2v2' && (c.spy !== 2 || c.merc !== 2)) return false;
    return true;
  });
}

const ratio = (a, b) => (b ? a / b : null);

export function overview(matches) {
  let spyWins = 0;
  let mercWins = 0;
  let time = 0;
  for (const m of matches) {
    if (m.winner === 'spy') spyWins++;
    if (m.winner === 'merc') mercWins++;
    time += m.playedTime || 0;
  }
  const dated = matches.filter((m) => m.date);
  return {
    matches: matches.length,
    spyWins,
    mercWins,
    spyRate: ratio(spyWins, spyWins + mercWins),
    playedSeconds: time,
    first: dated[0]?.date ?? null,
    last: dated[dated.length - 1]?.date ?? null,
  };
}

// statGames: matcher med statistik per spelare (format D saknar den).
function emptySide() {
  return { games: 0, wins: 0, statGames: 0, kills: 0, deaths: 0, objectives: 0 };
}

export const UNKNOWN_MAP = '(okänd)';

export function playerStats(matches) {
  const by = new Map();
  for (const m of matches) {
    for (const p of m.players) {
      if (!p.team) continue;
      let s = by.get(p.key);
      if (!s) {
        s = { key: p.key, games: 0, wins: 0, losses: 0, kills: 0, deaths: 0, objectives: 0, hosted: 0, seconds: 0, spy: emptySide(), merc: emptySide(), first: null, last: null };
        by.set(p.key, s);
      }
      const side = s[p.team];
      const won = m.winner ? m.winner === p.team : null;
      s.games++;
      side.games++;
      if (won === true) {
        s.wins++;
        side.wins++;
      } else if (won === false) s.losses++;
      s.kills += p.kills;
      s.deaths += p.deaths;
      s.objectives += p.objectives;
      if (p.hasStats) side.statGames++;
      side.kills += p.kills;
      side.deaths += p.deaths;
      side.objectives += p.objectives;
      if (p.host) s.hosted++;
      s.seconds += m.playedTime || 0;
      if (m.date) {
        if (!s.first) s.first = m.date;
        s.last = m.date;
      }
    }
  }
  return [...by.values()]
    .map((s) => ({
      ...s,
      winRate: ratio(s.wins, s.wins + s.losses),
      spyWinRate: ratio(s.spy.wins, s.spy.games),
      mercWinRate: ratio(s.merc.wins, s.merc.games),
      mercKd: ratio(s.merc.kills, s.merc.deaths),
      mercKillsPerGame: ratio(s.merc.kills, s.merc.statGames),
      spyObjPerGame: ratio(s.spy.objectives, s.spy.statGames),
      spyDeathsPerGame: ratio(s.spy.deaths, s.spy.statGames),
    }))
    .sort((a, b) => b.games - a.games);
}

export function mapStats(matches, splitVariants = false) {
  const by = new Map();
  for (const m of matches) {
    if (m.map.key === UNKNOWN_MAP) continue;
    const key = splitVariants ? `${m.map.variant}|${m.map.key}` : m.map.key;
    let s = by.get(key);
    if (!s) {
      s = { key, mapKey: m.map.key, name: m.map.base, variant: splitVariants ? m.map.variant : null, variants: new Set(), games: 0, spyWins: 0, mercWins: 0, seconds: 0, spyTimeWins: [] };
      by.set(key, s);
    }
    s.variants.add(m.map.variant);
    s.games++;
    if (m.winner === 'spy') {
      s.spyWins++;
      if (m.playedTime) s.spyTimeWins.push(m.playedTime);
    }
    if (m.winner === 'merc') s.mercWins++;
    s.seconds += m.playedTime || 0;
  }
  return [...by.values()]
    .map((s) => ({
      ...s,
      variants: [...s.variants],
      spyRate: ratio(s.spyWins, s.spyWins + s.mercWins),
      avgSeconds: ratio(s.seconds, s.games),
      avgSpyWinSeconds: s.spyTimeWins.length ? s.spyTimeWins.reduce((a, b) => a + b, 0) / s.spyTimeWins.length : null,
    }))
    .sort((a, b) => b.games - a.games);
}

// Lagkamrater: hur ofta två spelare vinner tillsammans.
export function partnerStats(matches) {
  const by = new Map();
  for (const m of matches) {
    if (!m.winner) continue;
    for (const side of ['spy', 'merc']) {
      const keys = [...new Set(m.players.filter((p) => p.team === side).map((p) => p.key))].sort();
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const k = `${keys[i]}|${keys[j]}`;
          let s = by.get(k);
          if (!s) by.set(k, (s = { a: keys[i], b: keys[j], games: 0, wins: 0, spy: emptySide(), merc: emptySide() }));
          s.games++;
          s[side].games++;
          if (m.winner === side) {
            s.wins++;
            s[side].wins++;
          }
        }
      }
    }
  }
  return [...by.values()].map((s) => ({ ...s, winRate: ratio(s.wins, s.games) })).sort((a, b) => b.games - a.games);
}

// Inbördes möten: rad-spelaren mot kolumn-spelaren när de stod i olika lag.
export function headToHead(matches, keys) {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const grid = keys.map(() => keys.map(() => ({ games: 0, wins: 0 })));
  for (const m of matches) {
    if (!m.winner) continue;
    const ps = m.players.filter((p) => p.team && idx.has(p.key));
    for (const a of ps) {
      for (const b of ps) {
        if (a.team === b.team) continue;
        const c = grid[idx.get(a.key)][idx.get(b.key)];
        c.games++;
        if (m.winner === a.team) c.wins++;
      }
    }
  }
  return grid;
}

export function periodKey(d, granularity = 'month') {
  const y = d.getFullYear();
  if (granularity === 'year') return `${y}`;
  if (granularity === 'quarter') return `${y} K${Math.floor(d.getMonth() / 3) + 1}`;
  return `${y}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Per period: antal matcher, spionernas vinstandel och valfria spelares vinstandel.
export function timeline(matches, playerKeys = [], granularity = 'month') {
  const by = new Map();
  for (const m of matches) {
    if (!m.date) continue;
    const k = periodKey(m.date, granularity);
    let s = by.get(k);
    if (!s) by.set(k, (s = { period: k, games: 0, spyWins: 0, decided: 0, formats: new Set(), players: Object.fromEntries(playerKeys.map((p) => [p, { games: 0, wins: 0 }])) }));
    s.games++;
    s.formats.add(m.format);
    if (m.winner) s.decided++;
    if (m.winner === 'spy') s.spyWins++;
    for (const p of m.players) {
      const ps = s.players[p.key];
      if (!ps || !m.winner) continue;
      ps.games++;
      if (m.winner === p.team) ps.wins++;
    }
  }
  return [...by.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).map((s) => ({ ...s, formats: [...s.formats], spyRate: ratio(s.spyWins, s.decided) }));
}

// Sammanfattning per loggformat, inklusive trasiga poster.
export function formatSummary(allMatches) {
  const by = new Map();
  for (const m of allMatches) {
    let s = by.get(m.format);
    if (!s) by.set(m.format, (s = { format: m.format, total: 0, complete: 0, incomplete: 0, fragment: 0, decided: 0, first: null, last: null, firstLine: m.line, lastLine: m.line, modes: new Map(), finishes: new Map() }));
    s.total++;
    s[m.status]++;
    if (m.winner) s.decided++;
    if (m.date) {
      if (!s.first || m.date < s.first) s.first = m.date;
      if (!s.last || m.date > s.last) s.last = m.date;
    }
    s.lastLine = m.line;
    if (m.mode) s.modes.set(m.mode, (s.modes.get(m.mode) || 0) + 1);
    if (m.finish) s.finishes.set(m.finish, (s.finishes.get(m.finish) || 0) + 1);
  }
  return [...by.values()].sort((a, b) => a.firstLine - b.firstLine);
}

// Möten mellan exakta laguppställningar, oavsett vem som var spion.
export function lineupStats(matches) {
  const by = new Map();
  for (const m of matches) {
    if (!m.winner) continue;
    const side = (t) => [...new Set(m.players.filter((p) => p.team === t).map((p) => p.key))].sort();
    const spy = side('spy');
    const merc = side('merc');
    if (!spy.length || !merc.length) continue;
    const [a, b] = [spy.join('+'), merc.join('+')].sort();
    const k = `${a}|${b}`;
    let s = by.get(k);
    if (!s) by.set(k, (s = { a: a.split('+'), b: b.split('+'), games: 0, aWins: 0, aSpyGames: 0, aSpyWins: 0, bSpyGames: 0, bSpyWins: 0 }));
    const aIsSpy = spy.join('+') === a;
    const aWon = (m.winner === 'spy') === aIsSpy;
    s.games++;
    if (aWon) s.aWins++;
    if (aIsSpy) {
      s.aSpyGames++;
      if (m.winner === 'spy') s.aSpyWins++;
    } else {
      s.bSpyGames++;
      if (m.winner === 'spy') s.bSpyWins++;
    }
  }
  return [...by.values()].sort((x, y) => y.games - x.games);
}

// Lagets nyckel för en sida i en match, t.ex. "bjestavs+doxos".
export function teamKey(m, side) {
  return [...new Set(m.players.filter((p) => p.team === side).map((p) => p.key))].sort().join('+');
}

// Lag mot lag per karta: hur ofta lag A vinner mot lag B, totalt och per sida.
// Kartorna spelas oftast två gånger med ombytta sidor, så A:s totala andel
// säger hur jämn kartan är mellan lagen oavsett vem som spelar spion.
export function mapMatchup(matches, a, b) {
  const by = new Map();
  for (const m of matches) {
    if (!m.winner || m.map.key === UNKNOWN_MAP) continue;
    const spy = teamKey(m, 'spy');
    const merc = teamKey(m, 'merc');
    let aSide;
    if (spy === a && merc === b) aSide = 'spy';
    else if (spy === b && merc === a) aSide = 'merc';
    else continue;
    let s = by.get(m.map.key);
    if (!s) by.set(m.map.key, (s = { key: m.map.key, name: m.map.base, games: 0, aWins: 0, aSpyGames: 0, aSpyWins: 0, aMercGames: 0, aMercWins: 0 }));
    const aWon = m.winner === aSide;
    s.games++;
    if (aWon) s.aWins++;
    if (aSide === 'spy') {
      s.aSpyGames++;
      if (aWon) s.aSpyWins++;
    } else {
      s.aMercGames++;
      if (aWon) s.aMercWins++;
    }
  }
  return [...by.values()]
    .map((s) => ({ ...s, bWins: s.games - s.aWins, aRate: s.aWins / s.games, balance: Math.abs(s.aWins / s.games - 0.5) }))
    .sort((x, y) => y.games - x.games);
}
