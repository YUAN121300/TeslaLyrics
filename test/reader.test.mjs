import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
// A local substitute records only the requested numeric IDs, never production output.
test('auto-discovery, pinned car, invalid requests and coalescing', async (t) => {
  const root = mkdtempSync(tmpdir() + '/tl-reader-');
  const sock = root + '/test.sock';
  writeFileSync(
    root + '/docker',
    `#!/bin/sh
case "$1" in
 ps) printf 'test-1\\tteslamate/teslamate:latest\\n';;
 exec)
  case "$7" in
   *"selection = 0"*) echo '{"status":"cars","cars":[{"id":5,"model":"Y"},{"id":6,"model":"3"}]}' ;;
   *"selection = 5"*) echo 5 >> "$TEST_LOG"; echo '{"status":"ready","duration":12000,"position":1000,"playing":true,"title":"Demo","stamp":4,"rtt":100}' ;;
   *) exit 3;;
  esac;;
 *) exit 4;;
esac
`,
    { mode: 0o700 }
  );
  const proc = spawn(process.execPath, ['ops/reader.mjs'], {
    env: {
      ...process.env,
      PATH: root + ':' + process.env.PATH,
      TEST_LOG: root + '/count',
      MEDIA_SOCKET: sock,
      TESLAMATE_CONTAINER: '',
      CAR_ID: '5',
    },
  });
  t.after(() => proc.kill());
  function read(q) {
    return new Promise((resolve, reject) => {
      const c = createConnection(sock, () => c.write(q + '\n'));
      let s = '';
      c.on('data', (b) => (s += b));
      c.on('error', reject);
      c.on('end', () => resolve(JSON.parse(s)));
    });
  }
  for (let i = 0; i < 50; i++) {
    try {
      await read('cars');
      break;
    } catch {
      await delay(50);
    }
  }
  assert.deepEqual(await read('cars'), { status: 'cars', cars: [{ id: 5, model: 'Y' }] });
  assert.equal((await read('6')).status, 'unknown_car');
  assert.equal((await read('5+1')).status, 'bad_request');
  const samples = await Promise.all([read('5'), read('5'), read('5')]);
  assert.ok(samples.every((s) => s.status === 'ready' && s.age >= 50 && !('stamp' in s)));
  assert.equal(readFileSync(root + '/count', 'utf8'), '5\n');
});
