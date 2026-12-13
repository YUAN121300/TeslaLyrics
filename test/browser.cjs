const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function demo(b) {
  const errors = [],
    external = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await p.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (
      url.origin !== 'https://pages.example.org' ||
      !url.pathname.startsWith('/TeslaLyrics/') ||
      url.pathname.includes('/api/')
    ) {
      external.push(url.pathname);
      return r.abort();
    }
    const file = url.pathname.split('/').pop() || 'index.html';
    return r.fulfill({ path: path.resolve('docs', file) });
  });
  await p.goto('https://pages.example.org/TeslaLyrics/');
  await p.waitForSelector('.line.current', { timeout: 5000 });
  await p.mouse.move(1, 1);
  await p.waitForTimeout(500);
  if (process.env.CAPTURE) await p.screenshot({ path: 'screenshots/demo.png' });
  await p.click('#toggle');
  const pos = await p.locator('#elapsed').textContent();
  await p.locator('.current + .line').click();
  assert.notEqual(await p.locator('#tuner').innerText(), '校准');
  assert.equal(pos, await p.locator('#elapsed').textContent());
  await p.click('#tuner');
  await p.selectOption('#picker', 'kugou');
  await p.waitForFunction(() => document.querySelector('#delta').innerText === '自动');
  await p.click('#plus');
  await p.click('#done');
  assert.match(await p.locator('#tuner').innerText(), /0.50/);
  await p.click('#nextTrack');
  assert.equal(await p.locator('#title').innerText(), 'After the Last Train');
  assert.equal(await p.locator('#tuner').innerText(), '校准');
  await p.waitForSelector('.current .translation');
  assert.equal(await p.locator('.translation').count(), 12);
  await p.click('#translate');
  assert.equal(await p.locator('.translation:visible').count(), 0);
  await p.click('#previousTrack');
  assert.equal(await p.isVisible('#translate'), false);
  await p.click('#nextTrack');
  assert.equal(await p.locator('#translate').getAttribute('aria-pressed'), 'false');
  await p.click('#translate');
  await p.setViewportSize({ width: 393, height: 852 });
  await p.mouse.move(0, 0);
  await p.waitForTimeout(440);
  if (process.env.CAPTURE) await p.screenshot({ path: 'screenshots/mobile.png' });
  assert.ok(await p.evaluate(() => document.body.scrollWidth === innerWidth));
  await p.click('#toggle');
  const beforeTap = await p.locator('#elapsed').textContent();
  await p.locator('.current + .line .translation').click();
  assert.notEqual(await p.locator('#tuner').innerText(), '校准');
  assert.equal(await p.locator('#elapsed').textContent(), beforeTap);
  await p.click('#previousTrack');
  assert.match(await p.locator('#tuner').innerText(), /0.50/);
  await p.reload();
  await p.click('#tuner');
  await p.click('#reset');
  assert.equal(await p.locator('#tuner').innerText(), '校准');
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  console.log(
    'Static demo: subpath, local-only, calibration, sources, pause, track changes and mobile OK'
  );
}
async function live(b) {
  const proc = spawn(process.execPath, ['server.mjs'], {
    env: {
      ...process.env,
      PORT: '18965',
      LISTEN_ADDRESS: '127.0.0.1',
      ACCESS_PASSWORD: '',
      PUBLIC_HOST: '',
    },
  });
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 740 }, reducedMotion: 'reduce' });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const origin = 'http://127.0.0.1:18965/';
    for (let i = 0; i < 40; i++) {
      try {
        if ((await fetch(origin + 'health')).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    await p.route('**/api/cars', (r) =>
      r.fulfill({
        json: {
          status: 'cars',
          cars: [
            { id: 1, model: 'Y' },
            { id: 8, model: '3' },
          ],
        },
      })
    );
    let phone = null;
    await p.route('**/api/now*', (r) => {
      const car = new URL(r.request().url()).searchParams.get('car');
      return r.fulfill({
        json: {
          id: car.repeat(24),
          status: 'ready',
          position: 10000,
          age: 0,
          playing: false,
          duration: 50000,
          wait: 0,
          pollAfter: 700,
          title: '示例' + car,
          artist: '示例歌手',
          ...phone,
        },
      });
    });
    await p.route('**/api/lyrics/*', (r) =>
      r.fulfill({
        json: {
          source: 'netease',
          lrc: '[00:01]one\n[00:10]two\n[00:15]three',
          ...(phone && { translation: '[00:01]一\n[00:10]二\n[00:15]三' }),
        },
      })
    );
    await p.route('**/api/cover/*', (r) => r.fulfill({ status: 404 }));
    await p.goto(origin);
    await p.waitForSelector('.line.current', { timeout: 5000 });
    assert.equal(await p.locator('#title').innerText(), '示例1');
    await p.selectOption('#cars', '8');
    await p.waitForFunction(() => document.querySelector('#title').innerText === '示例8');
    await p.reload();
    await p.waitForSelector('.line.current');
    assert.equal(await p.locator('#cars').inputValue(), '8');
    assert.equal(await p.locator('.current').innerText(), 'two');
    await p.getByText('three').click();
    assert.match(await p.locator('#tuner').innerText(), /5.00/);
    phone = { id: 'b'.repeat(24), bluetooth: true, duration: 0, position: null, playing: true };
    await p.waitForSelector('#view:not([hidden]) .translation', { timeout: 4000 });
    assert.equal(await p.innerText('#source'), '蓝牙音频');
    assert.match(await p.innerText('#playstate'), /估算/);
    assert.ok(await p.isHidden('.track'));
    await p.locator('.translation').nth(2).click();
    assert.notEqual(await p.innerText('#tuner'), '校准');
    phone = { ...phone, position: 10000, duration: 20000, playing: false };
    await p.waitForFunction(
      () =>
        document.querySelector('#elapsed').innerText === '0:10' &&
        !document.querySelector('.track').hidden
    );
    assert.equal(await p.innerText('#tuner'), '校准');
    assert.equal(await p.innerText('.current .translation'), '二');
    assert.deepEqual(errors, []);
    console.log('Self-hosted UI: two cars, stored selection, timed lyrics and tap-to-sync OK');
  } finally {
    proc.kill();
  }
}
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await demo(b);
    await live(b);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
