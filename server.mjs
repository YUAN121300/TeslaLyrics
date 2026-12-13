import http from 'node:http';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { timingSafeEqual, createHash } from 'node:crypto';
import { trackId, catalog } from './catalog.mjs';

const listen = process.env.LISTEN_ADDRESS || '127.0.0.1';
const bind = process.env.BIND_ADDRESS || listen;
const external = (process.env.PUBLIC_HOST || '').toLowerCase();
const secret = process.env.ACCESS_PASSWORD || '';
const port = Number(process.env.PORT || 8774);
const autoCatalog = process.env.LYRICS_SOURCES !== 'none' || process.env.COVER_ART !== 'false';
if (secret && secret.length < 16) throw Error('Use at least 16 characters for ACCESS_PASSWORD');
if ((external || bind !== '127.0.0.1') && !secret && process.env.ALLOW_PUBLIC !== 'true')
  throw Error('Set ACCESS_PASSWORD or explicitly opt into public access with ALLOW_PUBLIC=true.');
const digest = (s) => createHash('sha256').update(s).digest();
const expected = digest('Basic ' + Buffer.from('lyrics:' + secret).toString('base64'));
const files = new Set([
  'index.html',
  'app.js',
  'style.css',
  'sync.js',
  'demo.js',
  'cover.svg',
  'night.svg',
]);
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

function sample(query) {
  return new Promise((resolve) => {
    let data = '';
    const c = net.createConnection(process.env.MEDIA_SOCKET || '/run/lyrics/media.sock');
    c.on('connect', () => c.write(query + '\n'));
    c.setTimeout(18500, () => c.destroy());
    c.on('data', (d) => {
      data += d;
      if (data.length > 16000) c.destroy();
    });
    c.on('error', (e) =>
      resolve({ status: ['ENOENT', 'ECONNREFUSED'].includes(e.code) ? 'no_reader' : 'unavailable' })
    );
    c.on('close', () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({ status: 'unavailable' });
      }
    });
  });
}

function playback(m) {
  if (m?.status === 'idle' || m?.status === 'offline') return { status: 'idle' };
  if (m?.status === 'unknown_car') return { status: 'unknown_car' };
  const { title, artist, album, age, playing } = m || {};
  const bluetooth = m?.bluetooth === true;
  if (bluetooth && (typeof artist !== 'string' || !artist.trim())) return { status: 'idle' };
  let { duration, position } = m || {};
  if (bluetooth) {
    // A duration of zero indicates an unknown length, never a zero-length track.
    if (!Number.isFinite(duration) || duration <= 0 || duration >= 18000000) duration = 0;
    if (
      !Number.isFinite(position) ||
      position < 0 ||
      position >= 18000000 ||
      (duration && position > duration)
    )
      position = null;
  }
  if (
    m?.status !== 'ready' ||
    ![title, artist, album].every((v) => typeof v === 'string') ||
    !title.trim() ||
    (!bluetooth &&
      (![duration, position].every(Number.isFinite) || duration <= 0 || position < 0)) ||
    !Number.isFinite(age) ||
    age < 0 ||
    typeof playing !== 'boolean'
  )
    return { status: 'unavailable' };
  const song = { title, artist, album, duration, position, age, playing };
  if (bluetooth) song.bluetooth = true;
  const pollAfter = Number.isFinite(m.pollAfter) ? Math.max(0, Math.min(4000, m.pollAfter)) : 1800;
  return { status: 'ready', ...song, id: trackId(song), pollAfter };
}
const active = new Map(),
  pending = new Map();
function current(car) {
  if (!pending.has(car)) {
    const p = sample(car)
      .then(playback)
      .then((m) => {
        if (m.status === 'ready') {
          active.set(car, { song: m, expires: performance.now() + 25000 });
          if (autoCatalog) catalog(m);
        } else active.delete(car);
        return m;
      })
      .finally(() => pending.delete(car));
    pending.set(car, p);
  }
  return pending.get(car);
}
const isCurrent = (car, id) =>
  active.get(car)?.song.id === id && performance.now() < active.get(car).expires;

async function route(req, res) {
  const [path, search] = req.url.split('?'),
    params = new URLSearchParams(search);
  const send = (data, status = 200, type = 'application/json') => {
    res.writeHead(status, {
      'Content-Type': type + (type.startsWith('image/') ? '' : '; charset=utf-8'),
    });
    res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; base-uri 'none'; form-action 'none'"
  );
  const host = (req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  if (!host || (!net.isIP(host) && host !== 'localhost' && host !== external)) return send({}, 403);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send({}, 405);
  if (path === '/health') return send({ ok: true });
  if (secret && !timingSafeEqual(digest(req.headers.authorization || ''), expected)) {
    res.setHeader('WWW-Authenticate', 'Basic realm="TeslaLyrics", charset="UTF-8"');
    return send({}, 401);
  }
  if (req.headers['sec-fetch-site'] === 'cross-site' && path.startsWith('/api/'))
    return send({}, 403);
  const name = path === '/' ? 'index.html' : path.slice(1);
  if (files.has(name)) {
    let bytes = readFileSync(new URL('./docs/' + name, import.meta.url));
    if (name === 'index.html')
      bytes = Buffer.from(
        bytes
          .toString()
          .replace('data-mode="demo"', 'data-mode="live"')
          .replace("connect-src 'none'", "connect-src 'self'")
      );
    return send(bytes, 200, types[name.split('.').pop()]);
  }
  if (path === '/api/cars') {
    const result = await sample('cars');
    if (result?.status === 'cars' && Array.isArray(result.cars)) {
      const cars = result.cars
        .filter((c) => Number.isSafeInteger(c.id) && c.id > 0)
        .map((c) => ({ id: c.id, model: /^[3SYX]$/.test(c.model) ? c.model : '' }));
      return send({ status: 'cars', cars });
    }
    return send({
      status: ['no_reader', 'empty', 'ambiguous', 'missing', 'incompatible'].includes(
        result?.status
      )
        ? result.status
        : 'unavailable',
    });
  }
  const car = params.get('car');
  if (!/^[1-9]\d{0,8}$/.test(car)) return send({}, 404);
  if (path === '/api/now') {
    const start = performance.now(),
      m = await current(car);
    return send(m.status === 'ready' ? { ...m, wait: Math.round(performance.now() - start) } : m);
  }
  const match = path.match(/^\/api\/(lyrics|cover)\/([a-f0-9]{24})$/);
  if (match && isCurrent(car, match[2])) {
    const item = catalog(active.get(car).song);
    const result = await (match[1] === 'lyrics' ? item.choose(params.get('source')) : item.art);
    if (!isCurrent(car, match[2])) return send({}, 404);
    if (match[1] === 'lyrics') return send(result);
    if (result) return send(result.bytes, 200, result.type);
  }
  send({}, 404);
}
const server = http.createServer({ requestTimeout: 15000, headersTimeout: 12000 }, (req, res) =>
  route(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(503);
    res.end();
  })
);
server.listen(port, listen);
