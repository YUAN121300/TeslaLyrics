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
    const prior = this.read(now);
    const measured = m.position + (m.playing ? m.age + Math.min(roundTrip / 2, 850) : 0);
    const drift = measured - prior;
    // Reject quantization jitter, but accept seeks, pauses and track changes immediately.
    const smooth = this.id === m.id && m.playing && this.playing && Math.abs(drift) < 1550;
    this.pos = smooth ? prior + drift * 0.1 : measured;
    this.at = now;
    this.playing = m.playing;
    this.id = m.id;
    this.duration = m.duration;
  }
  align(row, now) {
    return Math.ceil(row.at - this.read(now));
  }
}
