import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, lineAt, Clock } from '../docs/sync.js';
import { rank, trackId } from '../catalog.mjs';
test('multiple timestamps, offset, translated lines, credits and boundaries', () => {
  const rows = parseLrc(
    '[offset:+500]\n[00:01.20][00:30]相遇\n[00:05.678]夜风\n[00:05.678]Wind\n[00:02.3]词：样例\n[00:40]'
  );
  assert.deepEqual(rows, [
    { at: 700, words: '相遇' },
    { at: 5178, words: '夜风\nWind' },
    { at: 29500, words: '相遇' },
  ]);
  assert.deepEqual(
    [699, 700, 5177, 5178, 99999].map((x) => lineAt(rows, x)),
    [-1, 0, 0, 1, 2]
  );
});
const t = { id: 'one', position: 31000, duration: 294000, playing: true, age: 200 };
test('relative clock smoothing, pause, resume, real seeks and new track', () => {
  const c = new Clock();
  c.apply(t, 100, 200);
  assert.equal(c.read(1100), 32300);
  c.apply({ ...t, position: 33000 }, 2100, 200);
  assert.equal(c.read(2100), 33300);
  c.apply({ ...t, playing: false, position: 34000 }, 3000);
  assert.equal(c.read(25000), 34000);
  c.apply({ ...t, position: 34000 }, 26000);
  assert.equal(c.read(27000), 35200);
  c.apply({ ...t, position: 97000 }, 27500);
  assert.equal(c.read(27500), 97200);
  c.apply({ ...t, id: 'two', position: 0 }, 28000);
  assert.equal(c.read(28100), 300);
});
test('tap changes only lyric position and survives subsequent timestamps', () => {
  const rows = parseLrc('[00:01]a\n[00:43.47]b\n[00:50]c');
  const c = new Clock();
  c.apply(t, 123.7);
  let stamp = 203.1,
    shift = c.align(rows[1], stamp);
  assert.equal(lineAt(rows, c.read(stamp) + shift), 1);
  assert.equal(c.read(stamp), 31279.4);
  c.apply({ ...t, position: 35000 }, 4123.7);
  assert.equal(lineAt(rows, c.read(4123.7) + shift), 1);
  assert.equal(lineAt(rows, c.read(7223.7) + shift), 2);
});
test('match bonus track, reject live / artist / duration conflicts and isolate offsets by album', () => {
  const m = { title: '一路向北 (Bonus Track)', artist: '周杰伦', album: '专辑', duration: 294000 };
  const r = { trackName: '一路向北', duration: 294, artistName: '周杰伦' };
  assert.ok(rank(m, r) > 0);
  for (const alt of [{ artistName: '其他' }, { duration: 389 }, { trackName: '一路向北 (Live)' }])
    assert.equal(rank(m, { ...r, ...alt }), -1);
  assert.notEqual(trackId(m), trackId({ ...m, album: '其他' }));
});

import { lookups } from '../catalog.mjs';
import { nextRead } from '../ops/pace.mjs';
test('active cadence includes RPC time, near-end burst and backoff', () => {
  const t = { status: 'ready', playing: true, position: 30000, duration: 300000 };
  assert.equal(nextRead(t, 500, 1350, 0), 2900);
  assert.equal(nextRead({ ...t, position: 296000 }, 500, 1350, 0), 2300);
  assert.equal(nextRead(t, 500, 5500, 0), 6350);
  assert.equal(nextRead({ ...t, playing: false }, 500, 1350, 0), 4300);
  assert.equal(nextRead({ status: 'limited' }, 0, 800, 0), 180800);
  assert.equal(nextRead({ status: 'idle' }, 0, 900, 0, 'ready'), 2000);
  assert.equal(nextRead({ status: 'offline' }, 0, 800, 0), 20800);
  assert.equal(nextRead({ status: 'unavailable' }, 0, 800, 1), 10800);
});
test('first valid hit, explicit selection reuses pending lookups, failures isolated', async () => {
  let calls = 0,
    release;
  const slow = new Promise((resolve) => (release = resolve));
  const x = lookups(
    {},
    {
      netease: () => {
        calls++;
        return slow;
      },
      lrclib: async () => {
        throw Error('unavailable');
      },
      kugou: async () => 'first',
    }
  );
  assert.deepEqual(await x.first, { source: 'kugou', lrc: 'first' });
  assert.equal((await x.choose('lrclib')).lrc, '');
  release('second');
  assert.equal((await x.choose('netease')).lrc, 'second');
  assert.equal((await x.choose('not-a-provider')).lrc, 'first');
  assert.equal(calls, 1);
  assert.deepEqual(
    await lookups(
      {},
      {
        a: () => null,
        b: () => {
          throw Error();
        },
      }
    ).first,
    { source: '', lrc: '' }
  );
});
test('normalizes traditional text and featured credits, keeps different versions apart', () => {
  const song = { title: '聽媽媽的話 (feat. 合唱)', artist: '周杰倫', duration: 265000 };
  const hit = { trackName: '听妈妈的话', artistName: '周杰伦', duration: 264.8 };
  assert.ok(rank(song, hit) > 0);
  assert.ok(rank({ ...song, artist: 'Jay Chou' }, hit) > 0);
  assert.equal(rank(song, { ...hit, trackName: hit.trackName + ' (Live)' }), -1);
  assert.equal(rank(song, { ...hit, trackName: hit.trackName + ' (Remix)' }), -1);
});
