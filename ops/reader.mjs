// This process has Docker privileges. No HTTP listener, no shell, no user-supplied commands.
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, rmSync, chmodSync } from 'node:fs';
import { promisify } from 'node:util';
import { nextRead } from './pace.mjs';

const exec = promisify(execFile);
const template = readFileSync(new URL('media.exs', import.meta.url), 'utf8');
const pinned = process.env.TESLAMATE_CONTAINER || '';
const locked = process.env.CAR_ID || '';
const validId = (s) => /^[1-9]\d{0,8}$/.test(String(s));
if ((pinned && !/^[\w][\w.-]{0,127}$/.test(pinned)) || (locked && !validId(locked)))
  throw Error('Invalid TESLAMATE_CONTAINER or CAR_ID');
async function docker(...args) {
  const { stdout } = await exec('docker', args, {
    timeout: 15000,
    maxBuffer: 65536,
    windowsHide: true,
  });
  return stdout.trim();
}
async function detect() {
  const containers = (await docker('ps', '--format', '{{.Names}}\t{{.Image}}'))
    .split('\n')
    .map((line) => line.split('\t'));
  const matches = containers.filter(([name, image]) =>
    pinned ? name === pinned : /(^|\/)teslamate\/teslamate(?:[:@]|$)/.test(image)
  );
  if (matches.length !== 1) return { status: matches.length ? 'ambiguous' : 'missing' };
  return { name: matches[0][0] };
}
async function rpc(name, id) {
  if (id !== 0 && !validId(id)) throw Error('Bad local ID');
  const result = await docker(
    'exec',
    '-e',
    'ERL_FLAGS=+S 1:1 +A 1 +SDio 1 +SDcpu 1',
    name,
    'bin/teslamate',
    'rpc',
    template
      .replace('__CAR_ID__', String(id))
      .replace('__ALLOW_BT__', String(process.env.ENABLE_BLUETOOTH === 'true'))
  );
  return JSON.parse(result.split('\n').at(-1));
}
let inventory,
  expires = 0,
  refreshing;
async function discover() {
  try {
    const found = await detect();
    if (!found.name) return found;
    const data = await rpc(found.name, 0);
    if (data.status !== 'cars' || !Array.isArray(data.cars)) return { status: 'incompatible' };
    const cars = data.cars
      .filter((c) => validId(c.id) && (!locked || String(c.id) === locked))
      .map((c) => ({
        id: Number(c.id),
        model: /^[3SYX]$/i.test(c.model) ? c.model.toUpperCase() : '',
      }));
    if (!cars.length) return { status: 'empty' };
    return { status: 'cars', name: found.name, cars };
  } catch {
    return { status: 'incompatible' };
  }
}
function list() {
  if (inventory && performance.now() < expires) return inventory;
  refreshing ??= discover()
    .then((data) => {
      inventory = data;
      expires = performance.now() + (data.cars ? 60000 : 10000);
      return data;
    })
    .finally(() => (refreshing = null));
  return refreshing;
}
const readings = new Map();
async function update(slot, name, id) {
  const started = performance.now();
  let data;
  try {
    data = await rpc(name, id);
  } catch {
    data = { status: 'unavailable' };
  }
  const end = performance.now();
  if (data.status === 'ready') {
    if (
      !data.bluetooth &&
      (!Number.isFinite(data.position) || !Number.isFinite(data.duration) || data.duration <= 0)
    )
      data = { status: 'idle' };
    else if (data.stamp && data.stamp === slot.value?.stamp) {
      if (end - slot.at < 12000) {
        slot.next = end + 4000;
        return;
      }
      data = { status: 'unavailable' };
    }
  }
  slot.failures = data.status === 'unavailable' ? slot.failures + 1 : 0;
  if (slot.failures) expires = 0;
  slot.at = end;
  slot.next = nextRead(data, started, end, slot.failures, slot.value?.status);
  slot.value = data;
}
async function read(query) {
  if (query !== 'cars' && !validId(query)) return { status: 'bad_request' };
  const { name, ...info } = await list();
  if (query === 'cars' || !name) return info;
  const id = Number(query);
  if (!info.cars.some((c) => c.id === id)) return { status: 'unknown_car' };
  const slot = readings.get(id) || { next: 0, failures: 0 };
  readings.set(id, slot);
  if (performance.now() >= slot.next)
    slot.pending ??= update(slot, name, id).finally(() => (slot.pending = null));
  await slot.pending;
  const { stamp, rtt, ...data } = slot.value,
    now = performance.now();
  return {
    ...data,
    pollAfter: Math.max(0, Math.ceil(slot.next - now)),
    age: Math.round(now - slot.at + Math.min((rtt || 0) / 2, 1000)),
  };
}
const socket = process.env.MEDIA_SOCKET || '/run/lyrics/media.sock';
rmSync(socket, { force: true });
const server = createServer((c) => {
  c.setTimeout(19000, () => c.destroy());
  c.on('error', () => {});
  let message = '';
  function receive(buffer) {
    message += buffer;
    if (message.length > 12) return c.destroy();
    if (!message.endsWith('\n')) return;
    c.off('data', receive);
    read(message.trim())
      .then((data) => c.end(JSON.stringify(data)))
      .catch(() => c.end('{"status":"unavailable"}'));
  }
  c.on('data', receive);
});
server.listen(socket, () => chmodSync(socket, 0o666));
