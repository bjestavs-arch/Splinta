// Parser för ChaosTheory.log (Splinter Cell Chaos Theory, versus).
//
// Loggformatet har ändrats under spelets livslängd. Parsern känner igen
// varje matchpost för sig och normaliserar till en gemensam modell:
//
//   A  (–juni 2024)   [MATCHINFO] / [TEAMINFOSPY] / [ENDGAMEINFO] i versaler,
//                     "Alternate=falseMode=Multi" på samma rad, Team=SPY|MERC,
//                     Victory=SPY|MERCS, NewGame=<lokal tid>, LastObjectiveTimetaken
//   B  (juni 2024–)   [MatchInfo] / [TeamInfoSpy] / [EndGameInfo] i CamelCase,
//                     Alternate=False + Mode=Story på egna rader, Team=Spy|Merc,
//                     Victory=Spies|Mercs, True/False, LastObjectiveTimeTaken
//   C  (mars 2025–)   som B men NewGame=<lokal tid> ersatt av UTCTime=<ISO, UTC>
//   D  (okt 2026–)    bara [TeamInfoSpy] / [TeamInfoMerc] / [EndGameInfo]: ingen
//                     startrad, ingen [MatchInfo] (alltså ingen tid eller karta)
//                     och inga [PlayerN]. Laguppställning och resultat finns kvar.
//
// Poster avgränsas av en rad med ">>>>" (start) och en rad med "<<<<" (slut).
// Spelet skriver ibland en start utan slut (krasch/avbrott) och ibland ett
// slut utan start (t.ex. första posten i filen); dessa markeras som
// "incomplete" respektive "fragment" i stället för att kastas.

export const FORMATS = {
  A: {
    id: 'A',
    label: 'Format A – original',
    description:
      'Sektioner i versaler, Mode inklistrat efter Alternate ("falseMode=Multi"), lagnamn SPY/MERCS, lokal starttid (NewGame).',
  },
  B: {
    id: 'B',
    label: 'Format B – CamelCase',
    description:
      'Sektioner i CamelCase, Mode på egen rad (Story), lagnamn Spies/Mercs, True/False, LastObjectiveTimeTaken. Fortfarande lokal starttid (NewGame).',
  },
  C: {
    id: 'C',
    label: 'Format C – UTC-tid',
    description: 'Som B, men starttiden loggas som UTCTime (ISO-datum i UTC) i stället för NewGame.',
  },
  D: {
    id: 'D',
    label: 'Format D – bara resultat',
    description:
      'Bara laguppställning och resultat: ingen startrad, ingen MatchInfo (alltså varken tid eller karta) och ingen statistik per spelare.',
  },
};

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

const MAP_VARIANTS = [
  [/^(ENHANCED|ENH)\s+/, 'Enhanced'],
  [/^PHOENIX'?S\s+/, "Phoenix's"],
  [/^UMP\s+/, 'UMP'],
  [/^SNAKE\s+/, 'Snake'],
  [/^PS2\s+/, 'PS2'],
];

export function parseLog(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const records = [];
  let cur = null;

  const open = (lineNo, hasStart) => {
    cur = { startLine: lineNo, hasStart, hasEnd: false, sections: [], section: null };
    records.push(cur);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (/^>{5,}\s*$/.test(line)) {
      open(lineNo, true);
      continue;
    }
    if (/^<{5,}\s*$/.test(line)) {
      if (cur) cur.hasEnd = true;
      cur = null;
      continue;
    }
    const sec = /^\[([^\]]+)\]\s*$/.exec(line);
    if (sec) {
      // Data utan föregående start: slutet av en post vars början saknas.
      if (!cur) open(lineNo, false);
      cur.section = { rawName: sec[1], name: sec[1].toLowerCase(), fields: {} };
      cur.sections.push(cur.section);
      continue;
    }
    const eq = line.indexOf('=');
    if (eq > 0 && cur && cur.section) {
      cur.section.fields[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1);
    }
  }

  const matches = [];
  let prevFormat = null;
  for (const rec of records) {
    if (!rec.sections.length) continue;
    const m = normalizeRecord(rec, matches.length, prevFormat);
    if (m.format) prevFormat = m.format;
    matches.push(m);
  }
  return { matches, lineCount: lines.length };
}

function normalizeRecord(rec, index, prevFormat) {
  const find = (name) => rec.sections.find((s) => s.name === name);
  const mi = find('matchinfo');
  const spy = find('teaminfospy');
  const merc = find('teaminfomerc');
  const end = find('endgameinfo');
  const playerSecs = rec.sections.filter((s) => /^player\d+$/.test(s.name));

  const anySec = mi || end || playerSecs[0];
  const camel = anySec && anySec.rawName !== anySec.rawName.toUpperCase();
  let format;
  if (!mi && end && (spy || merc)) format = 'D';
  else if (mi && 'utctime' in mi.fields) format = 'C';
  else if (mi) format = camel ? 'B' : 'A';
  else if (!camel) format = 'A';
  else format = prevFormat === 'C' || prevFormat === 'D' ? 'C' : 'B'; // fragment i CamelCase: B och C går inte att skilja åt

  let status = 'complete';
  if (format === 'D') status = 'complete';
  else if (!mi) status = 'fragment';
  else if (!end) status = 'incomplete';

  const f = mi ? mi.fields : {};
  let alternate = f.alternate;
  let mode = f.mode;
  if (alternate != null) {
    const glued = /^(true|false)Mode=(.*)$/i.exec(alternate);
    if (glued) {
      alternate = glued[1];
      if (mode == null) mode = glued[2];
    }
  }

  let date = null;
  let timeSource = null;
  if (f.utctime) {
    date = parseUtcTime(f.utctime);
    timeSource = 'utc';
  } else if (f.newgame) {
    date = parseNewGame(f.newgame);
    timeSource = 'local';
  }

  const team = (s) =>
    s && {
      size: toInt(s.fields.nbplayers),
      lives: toNum(s.fields.lives),
      respawnTime: toInt(s.fields.respawntime),
      roster: Object.keys(s.fields)
        .filter((k) => /^playersname\d+$/.test(k))
        .sort()
        .map((k) => s.fields[k].trim())
        .filter(Boolean),
    };

  const teams = { spy: team(spy), merc: team(merc) };
  let players = playerSecs.map((s) => ({
    name: (s.fields.playername || '').trim(),
    team: normTeam(s.fields.team),
    host: /^true$/i.test(s.fields.server || ''),
    deaths: toInt(s.fields.died) ?? 0,
    kills: toInt(s.fields.kills) ?? 0,
    objectives: toInt(s.fields.objectives) ?? 0,
    hasStats: true,
  }));
  // Avbrutna matcher saknar spelarsektioner – fall tillbaka på lagens uppställning.
  if (!players.length) {
    for (const side of ['spy', 'merc']) {
      for (const name of teams[side]?.roster || []) {
        players.push({ name, team: side, host: false, deaths: 0, kills: 0, objectives: 0, hasStats: false });
      }
    }
  }
  players = players.filter((p) => p.name);

  const e = end ? end.fields : {};
  const lastObj = e.lastobjectivetimetaken;

  return {
    index,
    line: rec.startLine,
    format,
    status,
    date,
    timeSource,
    rawTime: f.utctime || f.newgame || null,
    map: normMap(f.map),
    mode: mode ?? null,
    alternate: alternate == null ? null : /^true$/i.test(alternate),
    objectivesTotal: toInt(f.nbobjectives),
    timeLimit: toNum(f.timelimit),
    teams,
    players,
    finish: e.matchfinish ?? null,
    winner: normVictory(e.victory),
    playedTime: toInt(e.playedtime),
    lastObjectiveTime: toInt(lastObj),
  };
}

export function parseNewGame(s) {
  // "Thu Apr 01 16:09:40 2021" – lokal tid utan tidszon.
  const m = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})/.exec(s.trim());
  if (!m) return null;
  const mon = MONTHS[m[1].toLowerCase()];
  if (mon == null) return null;
  return new Date(+m[6], mon, +m[2], +m[3], +m[4], +m[5]);
}

export function parseUtcTime(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s.trim());
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

export function normTeam(v) {
  const t = (v || '').trim().toLowerCase();
  if (t.startsWith('spy') || t.startsWith('spies')) return 'spy';
  if (t.startsWith('merc')) return 'merc';
  return null;
}

export function normVictory(v) {
  const t = (v || '').trim().toLowerCase();
  if (t === 'spy' || t === 'spies') return 'spy';
  if (t === 'merc' || t === 'mercs') return 'merc';
  return null; // None, tomt eller okänt
}

export function normMap(raw) {
  const clean = (raw || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { raw: raw ?? '', base: '(okänd)', variant: 'Original', key: '(okänd)' };
  let up = clean.toUpperCase();
  let variant = 'Original';
  for (const [re, name] of MAP_VARIANTS) {
    if (re.test(up)) {
      variant = name;
      up = up.replace(re, '');
      break;
    }
  }
  return { raw: clean, base: titleCase(up), variant, key: up };
}

function titleCase(s) {
  return s.toLowerCase().replace(/(^|[\s(-])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());
}

function toInt(v) {
  if (v == null || v === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

// "Inf" (obegränsat) blir Infinity.
function toNum(v) {
  if (v == null || v === '') return null;
  if (/^inf/i.test(v.trim())) return Infinity;
  return toInt(v);
}
