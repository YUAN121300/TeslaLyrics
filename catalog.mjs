import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseLrc } from './docs/sync.js';

export const trackId = (t) =>
  createHash('sha256')
    .update(JSON.stringify([t.title, t.artist, t.album, t.bluetooth ? 'bluetooth' : t.duration]))
    .digest('hex')
    .slice(0, 24);
// OpenCC 1.1.9 TSCharacters, Apache-2.0. Compare simplified text without changing displayed lyrics.
const dictionary = readFileSync(new URL('./data/TSCharacters.txt', import.meta.url), 'utf8');
const simplified = new Map(
  dictionary
    .trim()
    .split('\n')
    .map((row) => row.split(/[\t ]/).slice(0, 2))
);
const fold = (s) =>
  Array.from(String(s || '').normalize('NFKC'), (c) => simplified.get(c) || c).join('');
const clean = (s) =>
  fold(s)
    .replace(
      /\s*\((?:bonus track|explicit|album version|附赠曲目|feat\.?\s+[^)]+|ft\.?\s+[^)]+)\)\s*/gi,
      ' '
    )
    .trim();
const norm = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, '');
const primary = (s) => norm(fold(s).split(/[,、&]| feat\.? | featuring | ft\. /i)[0]);
const han = (s) => /\p{Script=Han}/u.test(s);
const aliases = new Map([
  ['jaychou', '周杰伦'],
  ['easonchan', '陈奕迅'],
  ['gem', '邓紫棋'],
  ['gem邓紫棋', '邓紫棋'],
  ['jjlin', '林俊杰'],
  ['五月天mayday', '五月天'],
  ['mayday', '五月天'],
]);
const artistKey = (s) => aliases.get(primary(s)) || primary(s);
export function rank(t, z, art = false) {
  if (!z.trackName || !z.artistName || !t.artist) return -1;
  const seconds = art ? z.trackTimeMillis / 1000 : z.duration;
  const diff = t.bluetooth && !t.duration ? 0 : Math.abs(seconds - t.duration / 1000);
  if (!Number.isFinite(diff) || diff > 5) return -1;
  const exact = norm(z.trackName) === norm(t.title);
  const artist = artistKey(t.artist) === artistKey(z.artistName);
  const album = norm(t.album) && norm(t.album) === norm(art ? z.collectionName : z.albumName);
  if (!exact) return -1;
  if (!artist && !(art && t.duration > 0 && han(t.artist) && han(z.artistName) && diff < 1.5))
    return -1;
  return 100 + (artist ? 18 : 0) + (album ? 12 : 0) + (z.syncedLyrics ? 10 : 0) - diff * 3;
}
const sorted = (t, rows) =>
  rows
    .map((row) => ({ row, score: rank(t, row) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.row);
async function json(base, params, signal = AbortSignal.timeout(4600)) {
  const r = await fetch(base + '?' + new URLSearchParams(params), {
    headers: { 'user-agent': 'TeslaLyrics/1.1 (https://github.com/YUAN121300/TeslaLyrics)' },
    signal,
    redirect: 'error',
  });
  if (!r.ok || Number(r.headers.get('content-length')) > 3000000) throw Error('provider');
  return r.json();
}
function synced(raw) {
  if (typeof raw !== 'string' || raw.length > 100000) return '';
  const lrc = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .trim();
  if (/纯音乐，请欣赏|此歌曲暂无歌词|暂无滚动歌词|暂无歌词，敬请期待/.test(lrc)) return '';
  const parsed = parseLrc(lrc);
  return parsed.length >= 2 && parsed.at(-1).at > 0 ? lrc : '';
}
function artistQuery(t) {
  const name = fold(t.artist)
    .split(/[,、]| feat\.? | featuring | ft\. /i)[0]
    .trim();
  return han(t.title) ? aliases.get(primary(name)) || name : name;
}
async function lrclib(t, signal) {
  const track_name = clean(t.title);
  for (const q of [{ track_name, artist_name: artistQuery(t) }, { track_name }]) {
    const rows = await json('https://lrclib.net/api/search', q, signal);
    for (const z of sorted(t, rows)) {
      const lrc = synced(z.syncedLyrics);
      if (lrc) return lrc;
    }
  }
}
async function netease(t, signal) {
  const data = await json(
    'https://music.163.com/api/search/get/web',
    {
      type: 1,
      offset: 0,
      limit: 15,
      s: artistQuery(t) + ' ' + clean(t.title),
    },
    signal
  );
  if (data.code !== 200) throw Error('search');
  const rows = (data.result?.songs || []).map((s) => ({
    trackName: s.name,
    artistName: s.artists?.[0]?.name,
    albumName: s.album?.name,
    duration: s.duration / 1000,
    id: s.id,
  }));
  for (const row of sorted(t, rows).slice(0, 2)) {
    if (!row.id) continue;
    const result = await json(
      'https://music.163.com/api/song/lyric',
      { os: 'pc', id: row.id, lv: -1, tv: -1, kv: -1 },
      signal
    );
    if (result.code !== 200) continue;
    const lrc = synced(result.lrc?.lyric);
    if (lrc) {
      const translation = synced(result.tlyric?.lyric);
      return translation ? { lrc, translation } : lrc;
    }
  }
}
async function kugou(t, signal) {
  const data = await json(
    'https://lyrics.kugou.com/search',
    {
      ver: 1,
      man: 'yes',
      client: 'pc',
      keyword: artistQuery(t) + ' - ' + clean(t.title),
      duration: t.duration,
    },
    signal
  );
  if (data.status !== 200) throw Error('search');
  const rows = (data.candidates || []).map((s) => ({
    trackName: s.song,
    artistName: s.singer,
    duration: s.duration / 1000,
    candidate: s,
  }));
  for (const { candidate } of sorted(t, rows).slice(0, 2)) {
    const { id, accesskey } = candidate;
    if (!id || !accesskey) continue;
    const result = await json(
      'https://lyrics.kugou.com/download',
      { ver: 1, client: 'pc', id, accesskey, fmt: 'lrc', charset: 'utf8' },
      signal
    );
    if (result.status !== 200 || typeof result.content !== 'string') continue;
    const lrc = synced(Buffer.from(result.content, 'base64').toString('utf8'));
    if (lrc) return lrc;
  }
}
const allowed = (process.env.LYRICS_SOURCES || 'lrclib,kugou,netease')
  .split(',')
  .map((s) => s.trim());
const providers = Object.fromEntries(
  Object.entries({ lrclib, kugou, netease }).filter(([id]) => allowed.includes(id))
);
export function lookups(t, sources = providers) {
  const tasks = new Map();
  const order = Object.keys(sources);
  const run = (source) => {
    if (!tasks.has(source)) {
      const promise = Promise.resolve()
        .then(() => sources[source](t, AbortSignal.timeout(5500)))
        .then((value) => {
          if (!value) return null;
          return typeof value === 'string' ? { lrc: value, source } : { ...value, source };
        })
        .catch(() => null);
      tasks.set(source, promise);
    }
    return tasks.get(source);
  };
  const first = Promise.any(
    order.map(async (source) => {
      const result = await run(source);
      if (!result) throw Error('no synced match');
      return result;
    })
  ).catch(() => ({ lrc: '', source: '' }));
  async function choose(source) {
    if (!order.includes(source)) return first;
    return (await run(source)) || { lrc: '', source: '' };
  }
  return { first, choose };
}
async function art(t) {
  for (const country of ['tw', 'us']) {
    const data = await json('https://itunes.apple.com/search', {
      term: clean(t.title) + ' ' + t.artist,
      country,
      entity: 'song',
      limit: 25,
    });
    const rows = data.results || [];
    const best = rows
      .filter((z) => rank(t, z, true) >= 0)
      .sort((a, b) => rank(t, b, true) - rank(t, a, true))[0];
    if (!best?.artworkUrl100) continue;
    const url = new URL(best.artworkUrl100.replace('100x100bb', '600x600bb'));
    if (url.protocol !== 'https:' || !/^is\d+(-ssl)?\.mzstatic\.com$/.test(url.hostname)) continue;
    const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6500) });
    if (!r.ok || !/^image\/(png|jpeg|webp)/.test(r.headers.get('content-type'))) continue;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length < 1500000) return { bytes: b, type: r.headers.get('content-type') };
  }
}
const cache = new Map();
export function catalog(t) {
  const id = trackId(t);
  if (cache.get(id)?.expires > Date.now()) return cache.get(id);
  const item = { expires: Date.now() + 3600000, ...lookups(t) };
  cache.set(id, item);
  if (cache.size > 36) cache.delete(cache.keys().next().value);
  item.first.then((v) => {
    if (!v.lrc) item.expires = Date.now() + 10000;
  });
  item.art = process.env.COVER_ART === 'false' ? Promise.resolve(null) : art(t).catch(() => null);
  return item;
}
