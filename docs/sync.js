export function parseLrc(text) {
  const offset = Number(text.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0);
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const words = line
      .slice(tags.at(-1).index + tags.at(-1)[0].length)
      .replace(/<\d+:\d+\.\d+>/g, '')
      .trim();
    if (!words || /^(作词|作曲|编曲|制作人|词|曲|混音|监制|录音|演唱|出品)\s*[:：]/.test(words))
      continue;
    for (const [, min, sec, frac = ''] of tags) {
      const at = (Number(min) * 60 + Number(sec)) * 1000 + Number(frac.padEnd(3, '0')) - offset;
      rows.push({ at: Math.max(0, at), words });
    }
  }
  const merged = [];
  for (const row of rows.sort((a, b) => a.at - b.at)) {
    const last = merged.at(-1);
    if (last && last.at === row.at) {
      if (last.words !== row.words) last.words += '\n' + row.words;
    } else merged.push(row);
  }
  return merged.slice(0, 1200);
}
export function lineAt(rows, ms) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].at <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
export class Clock {
  pos = 0;
  at = 0;
  duration = 0;
  playing = false;
  id = '';
  read(now) {
    return Math.max(
      0,
      Math.min(this.duration, this.pos + (this.playing ? Math.max(0, now - this.at) : 0))
    );
  }
  apply(m, now, roundTrip = 0) {
    const same = this.id === m.id;
    const prior = same ? this.read(now) : 0;
    const reported = Number.isFinite(m.position) && m.position >= 0;
    const repeated = same && m.position === this.lastReported;
    // A phone can keep reporting zero (or a stale position) while audio advances.
    // Never rewind to that sample on every poll. Resume normal sync on a fresh value.
    const frozen = repeated && (this.estimated || (this.playing && prior - m.position > 1750));
    this.estimated = !!m.bluetooth && (!reported || m.position === 0 || frozen);
    this.lastReported = m.position;
    const measured = m.position + (m.playing ? m.age + Math.min(roundTrip / 2, 850) : 0);
    const drift = measured - prior;
    const smooth = same && m.playing && this.playing && Math.abs(drift) < 1550;
    this.pos = this.estimated ? prior : smooth ? prior + drift * 0.1 : measured;
    this.at = now;
    this.playing = m.playing;
    this.id = m.id;
    this.unknownDuration = m.bluetooth && !m.duration;
    this.duration = this.unknownDuration ? 86400000 : m.duration;
  }
  align(row, now) {
    return Math.ceil(row.at - this.read(now));
  }
}

// A translation belongs to its provider's original line. Other providers may
// split the same verse differently, so never pair by array index or time alone.
const lineKey = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '');
const chinese = (s) => /\p{Script=Han}/u.test(s) && !/[\u3040-\u30ff\uac00-\ud7af]/u.test(s);
export function bilingualRows(lrc) {
  return parseLrc(lrc).map((row) => {
    const parts = row.words.split('\n');
    if (parts.length === 2 && !chinese(parts[0]) && chinese(parts[1]) && /\p{L}/u.test(parts[0])) {
      return { ...row, words: parts[0], translation: parts[1] };
    }
    return row;
  });
}

export function translationsFor(rows, original, translation) {
  if (!translation) return [];
  const byTime = new Map(parseLrc(translation).map((row) => [row.at, row.words]));
  const byText = new Map();
  for (const row of parseLrc(original)) {
    const words = byTime.get(row.at);
    const key = lineKey(row.words);
    if (!key || !words || !chinese(words) || key === lineKey(words)) continue;
    if (!byText.has(key)) byText.set(key, []);
    byText.get(key).push({ at: row.at, words });
  }
  return rows.map((row) => {
    const matches = byText.get(lineKey(row.words));
    if (!matches) return '';
    let distance = 5001,
      best = '';
    for (const match of matches) {
      const diff = Math.abs(match.at - row.at);
      if (diff < distance) {
        distance = diff;
        best = match.words;
      }
    }
    return best;
  });
}
