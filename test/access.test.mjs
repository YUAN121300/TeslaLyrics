import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

test('basic access, vehicle isolation, field allowlist and stale media', async (t) => {
  const socket = mkdtempSync(tmpdir() + '/tl-') + '/sample.sock';
  const password = randomBytes(24).toString('hex');
  let online = true,
    phone = {};
  const source = createServer((c) =>
    c.once('data', (buf) => {
      const car = buf.toString().trim();
      const sample =
        car === 'cars'
          ? {
              status: 'cars',
              name: 'private',
              cars: [
                { id: 1, model: 'Y', extra: true },
                { id: 2, model: '3' },
              ],
            }
          : online
            ? {
                status: 'ready',
                title: 'Demo ' + car,
                artist: 'Band',
                album: 'Demo',
                position: 5000,
                duration: 90000,
                age: 10,
                playing: true,
                ...phone,
                extra: 'private',
              }
            : { status: 'offline' };
      c.end(JSON.stringify(sample));
    })
  );
  await new Promise((resolve) => source.listen(socket, resolve));
  const proc = spawn(process.execPath, ['server.mjs'], {
    env: {
      ...process.env,
      MEDIA_SOCKET: socket,
      PORT: '19865',
      ACCESS_PASSWORD: password,
      LISTEN_ADDRESS: '127.0.0.1',
      LYRICS_SOURCES: 'none',
      COVER_ART: 'false',
    },
  });
  t.after(() => {
    proc.kill();
    source.close();
  });
  const base = 'http://127.0.0.1:19865/';
  const headers = {
    authorization: 'Basic ' + Buffer.from('lyrics:' + password).toString('base64'),
  };
  const get = (path, options) => fetch(base + 'api/' + path, { headers, ...options });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(base + 'health');
      break;
    } catch {
      await delay(50);
    }
  }
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await get('cars', { headers: {} })).status, 401);
  assert.deepEqual(await (await get('cars')).json(), {
    status: 'cars',
    cars: [
      { id: 1, model: 'Y' },
      { id: 2, model: '3' },
    ],
  });
  assert.equal((await get('now?car=-1')).status, 404);
  const res = await get('now?car=1'),
    m = await res.json();
  assert.equal(res.status, 200);
  assert.equal(res.headers.has('set-cookie'), false);
  assert.deepEqual(Object.keys(m).sort(), [
    'age',
    'album',
    'artist',
    'duration',
    'id',
    'playing',
    'pollAfter',
    'position',
    'status',
    'title',
    'wait',
  ]);
  assert.equal(m.title, 'Demo 1');
  assert.equal((await get('now?car=1', { method: 'POST' })).status, 405);
  assert.equal((await get('lyrics/' + m.id + '?car=2')).status, 404);
  await get('now?car=2');
  assert.equal((await get('lyrics/' + m.id + '?car=1')).status, 200);
  phone = { bluetooth: true, duration: null, position: null, artist: ' ' };
  assert.deepEqual(await (await get('now?car=1')).json(), { status: 'idle' });
  phone.artist = 'Band';
  const bt = await (await get('now?car=1')).json();
  assert.equal(bt.bluetooth, true);
  assert.equal(bt.position, null);
  assert.equal(bt.duration, 0);
  assert.notEqual(bt.id, m.id);
  online = false;
  assert.deepEqual(await (await get('now?car=1')).json(), { status: 'idle' });
  assert.equal((await get('lyrics/' + m.id + '?car=1')).status, 404);
  assert.equal((await get('cover/' + m.id + '?car=1')).status, 404);
});
