import { parseLrc, bilingualRows, translationsFor, lineAt, Clock } from './sync.js';
import { examples, timeline } from './demo.js';
const standalone = document.documentElement.dataset.mode !== 'live';
let car = '',
  sampleIndex = 0;
function endpoint(path) {
  if (standalone || demo) throw Error('Local examples only');
  const url = new URL('./api/' + path, location.href);
  if (car) url.searchParams.set('car', car);
  return url;
}

const $ = (id) => document.getElementById(id);
const clock = new Clock(),
  sc = $('scroll'),
  lines = $('lines');
const intro = '•••';
let mode = '',
  demo = false,
  rows = [],
  current = -2,
  offset = 0,
  lastGood = 0;
let follow = true,
  cancel = 0,
  resumeTimer,
  toastTimer,
  artwork = '',
  pollTimer,
  sequence = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const now = () => performance.now();
const fmt = (ms) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
const delta = (v) =>
  v === 0 ? '自动' : (v > 0 ? '+' : '−') + (Math.abs(v) / 1000).toFixed(2) + ' 秒';
const key = () =>
  'align:' + clock.id + (lyricSource && lyricSource !== 'lrclib' ? ':' + lyricSource : '');
const saved = (k) => {
  try {
    return Number(localStorage.getItem(k)) || 0;
  } catch {
    return 0;
  }
};
async function api(path) {
  const r = await fetch(endpoint(path), {
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(21000),
  });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
function toast(s) {
  $('toast').textContent = s;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 2400);
}
function message(hint, desc, action = '', fn = null, example = false) {
  $('retry').hidden = true;
  $('view').hidden = true;
  $('message').hidden = false;
  $('headline').textContent = hint;
  $('hint').textContent = desc;
  $('action').hidden = !action;
  $('action').textContent = action;
  $('action').onclick = fn;
  $('demo').hidden = !example;
}
function cover(src) {
  if (artwork.startsWith('blob:')) URL.revokeObjectURL(artwork);
  artwork = src;
  $('cover').src = src;
  $('wash').style.backgroundImage = 'url("' + src + '")';
}
function stop() {
  generation++;
  clock.id = '';
  clock.playing = false;
  rows = [];
  current = -2;
  cancelAnimationFrame(cancel);
  document.body.classList.remove('playing', 'live');
  $('transport').hidden = true;
  $('leave').hidden = true;
  $('title').textContent = '随声';
  $('source').textContent = '随声';
  $('artist').textContent = 'Apple Music · 车载歌词';
  cover('./cover.svg');
  if ($('dialog').open) $('dialog').close();
}
function idle(status) {
  if (mode === status) return;
  mode = status;
  stop();
  const [h, s] = {
    idle: ['等待播放', '在车机 Apple Music 播放一首歌，歌词会自动出现。'],
    unavailable: ['正在重新连接', '暂时无法获取播放状态，稍后会自动重试。'],
    demo: ['跟着音乐，看见每一句', '播放示例，试试轻点歌词校准时间。'],
  }[status] || ['等待播放', '请打开车机 Apple Music。'];
  message(h, s, '', null, true);
}
function center(instant = false) {
  cancelAnimationFrame(cancel);
  const el = lines.children[current + 1];
  if (!el || !follow || $('view').hidden) return;
  const start = sc.scrollTop,
    target = Math.max(
      0,
      el.offsetTop + Math.min(el.offsetHeight, sc.clientHeight * 0.62) / 2 - sc.clientHeight * 0.443
    );
  const begin = now();
  function frame(t) {
    const p = Math.min(1, Math.max(0, (t - begin) / 540));
    sc.scrollTop = start + (target - start) * (1 - (1 - p) ** 4);
    if (p < 1) cancel = requestAnimationFrame(frame);
  }
  if (instant || reduced) sc.scrollTop = target;
  else cancel = requestAnimationFrame(frame);
}
function highlight(force = false, instant = false) {
  const idx = lineAt(rows, clock.read(now()) + offset);
  if (!force && idx === current) return;
  current = idx;
  for (let i = 0; i < lines.children.length; i++) {
    const d = Math.abs(i - 1 - idx),
      el = lines.children[i];
    el.classList.toggle('current', d === 0);
    el.classList.toggle('near', d === 1);
    if (!d) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  }
  center(instant);
}
function resume(centerNow = true) {
  clearTimeout(resumeTimer);
  follow = true;
  sc.classList.remove('browsing');
  $('resume').hidden = true;
  if (centerNow) center();
}
function browse() {
  cancelAnimationFrame(cancel);
  clearTimeout(resumeTimer);
  follow = false;
  sc.classList.add('browsing');
  $('resume').hidden = false;
  resumeTimer = setTimeout(() => resume(), 5500);
}
for (const ev of ['touchmove', 'wheel']) sc.addEventListener(ev, browse, { passive: true });
sc.addEventListener('pointerdown', () => cancelAnimationFrame(cancel));
sc.addEventListener('pointerup', () => {
  if (follow)
    setTimeout(() => {
      if (follow) center();
    }, 180);
});
$('resume').onclick = () => resume();
function adjust(value, notify = false) {
  offset = Math.max(-clock.duration, Math.min(clock.duration, Math.round(value)));
  if (!clock.estimated)
    try {
      if (offset) localStorage.setItem(key(), String(offset));
      else localStorage.removeItem(key());
    } catch {}
  $('delta').textContent = delta(offset);
  $('tuner').querySelector('span').textContent = offset ? delta(offset) : '校准';
  resume(false);
  highlight(true);
  if (
    !clock.estimated &&
    offset &&
    selection === 'auto' &&
    !$('picker').disabled &&
    Object.hasOwn(sourceNames, lyricSource)
  ) {
    selection = lyricSource;
    remember(clock.id, selection);
    refreshPicker();
  }
  if (notify) toast(offset ? '已对齐当前句  ·  ' + delta(offset) : '已恢复自动同步');
}
function render(lrc) {
  rows = bilingualRows(lrc);
  current = -2;
  if (!rows.length) {
    message(
      '暂时没有同步歌词',
      '三个来源都未返回匹配的时间轴。可以稍后重试，或导入这首歌的 LRC 文件。',
      '导入 LRC',
      importLrc
    );
    $('action').disabled = false;
    return;
  }
  lines.replaceChildren();
  for (const [i, row] of [{ words: intro }, ...rows].entries()) {
    const el = document.createElement('button');
    el.textContent = row.words;
    el.className = 'line';
    if (!i) {
      el.classList.add('intro');
      el.disabled = true;
      el.setAttribute('aria-label', '前奏');
    } else
      el.onclick = () => {
        if (!demo && now() - lastGood > 14000) return toast('等待车辆重新连接');
        adjust(clock.align(row, now()), true);
      };
    lines.append(el);
  }
  $('message').hidden = true;
  $('view').hidden = false;
  $('tuner').hidden = false;
  offset = Math.max(-clock.duration, Math.min(clock.duration, clock.estimated ? 0 : saved(key())));
  $('tuner').querySelector('span').textContent = offset ? delta(offset) : '校准';
  resume(false);
  highlight(true, true);
}
async function importLrc() {
  const input = document.createElement('input'),
    id = clock.id;
  input.type = 'file';
  input.accept = '.lrc,.txt';
  input.onchange = async () => {
    const f = input.files[0];
    if (!f || f.size > 180000) return toast('请选择小于 180 KB 的 LRC 文件');
    const lrc = await f.text();
    if (clock.id !== id) return;
    if (!parseLrc(lrc).length) return toast('未找到歌词时间标签');
    try {
      localStorage.setItem('local:' + id, lrc);
    } catch {}
    showLyrics({ lrc, source: 'local' }, 'auto');
  };
  input.click();
}
const sourceNames = { lrclib: 'LRCLIB', kugou: '酷狗音乐', netease: '网易云音乐' };
const lyricMemory = new Map();
let generation = 0,
  lyricSource = '',
  selection = 'auto',
  retryTimer;
function refreshPicker() {
  $('sourceRow').hidden = !Object.hasOwn(sourceNames, lyricSource);
  $('picker').options[0].textContent =
    selection === 'auto' ? '自动 · ' + (sourceNames[lyricSource] || '') : '自动';
  $('picker').value = selection;
  $('picker').disabled = false;
  $('delta').textContent = delta(offset);
}
function preference(id) {
  try {
    const name = localStorage.getItem('provider:' + id);
    if (Object.hasOwn(sourceNames, name)) return name;
    if (!name && saved('align:' + id)) return 'lrclib';
  } catch {}
  return 'auto';
}
function remember(id, value) {
  try {
    localStorage.setItem('provider:' + id, value);
  } catch {}
}
async function lookup(id, source) {
  if (demo) {
    const selected = source === 'auto' ? 'lrclib' : source;
    return { source: selected, lrc: timeline(sampleIndex, selected) };
  }
  const key = id + ':' + source;
  const item = lyricMemory.get(key);
  if (item && item.expires > now()) return item.value;
  const result = await api('lyrics/' + id + (source === 'auto' ? '' : '?source=' + source));
  if (result.lrc) {
    result.source = result.source || 'lrclib';
    lyricMemory.set(key, { value: result, expires: now() + 3600000 });
    if (lyricMemory.size > 32) lyricMemory.delete(lyricMemory.keys().next().value);
  }
  return result;
}
const translateButton = $('translate');
let bilingual = !saved('lyrics:originalOnly');
function updateLanguage() {
  translateButton.setAttribute('aria-pressed', String(bilingual));
  lines.classList.toggle('bilingual', bilingual && !translateButton.hidden);
  center(true);
}
translateButton.onclick = () => {
  bilingual = !bilingual;
  try {
    localStorage.setItem('lyrics:originalOnly', bilingual ? '0' : '1');
  } catch {}
  updateLanguage();
};
function addTranslations(texts) {
  for (const [index, text] of texts.entries()) {
    if (!text) continue;
    const span = document.createElement('span');
    span.className = 'translation';
    span.lang = 'zh-CN';
    span.textContent = text;
    lines.children[index + 1].append(span);
    translateButton.hidden = false;
  }
  updateLanguage();
}

async function loadTranslations(result) {
  const target = rows;
  translateButton.hidden = true;
  lines.classList.remove('bilingual');
  if (!target.length) return;
  if (target.some((row) => row.translation)) {
    addTranslations(target.map((row) => row.translation));
    return;
  }
  if (demo || result.source === 'local') return;
  if (
    result.source !== 'netease' &&
    !target.some((row) => /[a-zA-Z\u3040-\u30ff\uac00-\ud7af]/u.test(row.words))
  )
    return;
  let paired = result;
  if (result.source !== 'netease') {
    // The server already started all configured providers. Don't block the first paint.
    try {
      paired = await lookup(clock.id, 'netease');
    } catch {
      return;
    }
    if (rows !== target) return;
  }
  if (!paired.translation) return;
  // Only an untouched automatic view may adopt a more complete bilingual edition.
  // A pinned source, tap calibration or manual scroll must retain its own clock.
  if (
    paired !== result &&
    selection === 'auto' &&
    !offset &&
    follow &&
    !$('dialog').open &&
    !$('picker').disabled
  ) {
    const candidates = parseLrc(paired.lrc);
    const available = translationsFor(candidates, paired.lrc, paired.translation);
    if (available.filter(Boolean).length >= Math.max(2, candidates.length * 0.4)) {
      showLyrics(paired, 'auto');
      return;
    }
  }
  addTranslations(translationsFor(target, paired.lrc, paired.translation));
}

function showLyrics(result, chosen) {
  lyricSource = result.source;
  selection = chosen;
  render(result.lrc);
  refreshPicker();
  loadTranslations(result);
}
$('picker').onchange = async () => {
  const id = clock.id,
    chosen = $('picker').value,
    rev = generation;
  $('picker').disabled = true;
  try {
    const result = await lookup(id, chosen);
    if (id !== clock.id || rev !== generation) return;
    if (!result.lrc) {
      toast('该来源暂未匹配，已保留原歌词');
      return;
    }
    remember(id, chosen);
    showLyrics(result, chosen);
  } catch {
    if (rev === generation) toast('暂时无法换源，已保留原歌词');
  } finally {
    if (rev === generation) refreshPicker();
  }
};
async function loadMusic(id, retry = false) {
  const rev = ++generation;
  clearTimeout(retryTimer);
  if (!retry)
    fetch(endpoint('cover/' + id), { signal: AbortSignal.timeout(18000) })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (blob && rev === generation && id === clock.id) cover(URL.createObjectURL(blob));
      })
      .catch(() => {});
  let local = '';
  try {
    local = localStorage.getItem('local:' + id);
  } catch {}
  if (local) return showLyrics({ lrc: local, source: 'local' }, 'auto');
  try {
    let choice = preference(id);
    let result = await lookup(id, choice);
    if (rev !== generation || id !== clock.id) return;
    if (!result.lrc && choice !== 'auto') {
      choice = 'auto';
      result = await lookup(id, choice);
    }
    if (rev !== generation || id !== clock.id) return;
    showLyrics(result, choice);
    if (!result.lrc) {
      $('retry').hidden = false;
      $('retry').disabled = true;
      retryTimer = setTimeout(() => {
        $('retry').disabled = false;
      }, 10500);
    }
  } catch {
    if (rev === generation && id === clock.id)
      message('歌词加载超时', '音乐会继续播放。', '重新加载', () => loadMusic(id, true));
  }
}
$('retry').onclick = () => {
  if (!clock.id) return;
  message('正在重新匹配歌词', '');
  loadMusic(clock.id, true);
};
function play(m, rtt, lrc) {
  const change = clock.id !== m.id;
  mode = 'live';
  lastGood = now();
  const wasEstimated = clock.estimated;
  clock.apply(m, lastGood, rtt);
  if (!change && wasEstimated && !clock.estimated && rows.length) {
    offset = saved(key());
    $('delta').textContent = delta(offset);
    $('tuner').querySelector('span').textContent = offset ? delta(offset) : '校准';
    highlight(true, true);
  }
  $('fill').parentElement.hidden = !!clock.unknownDuration;
  $('left').hidden = !!clock.unknownDuration;
  document.body.classList.toggle('playing', m.playing);
  $('playstate').textContent = !m.playing ? '已暂停' : clock.estimated ? '估算 · 点歌词对齐' : '';
  if (change) {
    if ($('dialog').open) $('dialog').close();
    rows = [];
    current = -2;
    document.body.classList.add('live');
    $('transport').hidden = false;
    $('title').textContent = m.title;
    $('artist').textContent = m.artist;
    $('cover').alt = m.album || '专辑封面';
    $('source').textContent = demo ? '随声 · 互动演示' : m.bluetooth ? '蓝牙音频' : 'Apple Music';
    $('leave').hidden = standalone || !demo;
    cover(demo ? './' + examples[sampleIndex].image : './cover.svg');
    message('正在匹配歌词', '');
    if (lrc) {
      generation++;
      const choice = preference(m.id);
      const provider = choice === 'auto' ? 'lrclib' : choice;
      showLyrics({ lrc: timeline(sampleIndex, provider), source: provider }, choice);
    } else loadMusic(m.id);
  }
  tick();
}
function tick() {
  if (!clock.id || document.hidden) return;
  const pos = clock.read(now());
  $('elapsed').textContent = fmt(pos);
  $('left').textContent = '−' + fmt(Math.max(0, clock.duration - pos));
  $('fill').style.transform = 'scaleX(' + pos / clock.duration + ')';
  if (rows.length) highlight();
  if (demo && pos >= clock.duration) {
    clock.at = now();
    clock.pos = 0;
    highlight(true, true);
  }
  if (!demo && now() - lastGood > 24500) {
    idle('unavailable');
  }
}
setInterval(tick, 80);
function schedule(ms) {
  clearTimeout(pollTimer);
  if (!document.hidden && !demo) pollTimer = setTimeout(refresh, ms);
}
async function selectVehicle(serial) {
  const r = await api('cars');
  if (serial !== sequence) return false;
  if (r.status !== 'cars' || !r.cars?.length) {
    const [title, hint] = {
      no_reader: [
        '尚未启用车辆读取',
        '可以先体验示例。连接实车时，请按安装说明启用 TeslaMate 读取服务。',
      ],
      missing: [
        '找不到 TeslaMate',
        '请确认 TeslaMate 已在同一台 Docker 主机运行，或配置 TESLAMATE_CONTAINER。',
      ],
      ambiguous: [
        '发现多个 TeslaMate 实例',
        '请在 .env 中用 TESLAMATE_CONTAINER 指定要连接的容器名。',
      ],
      empty: ['找不到可用车辆', '请检查 TeslaMate 登录状态与 CAR_ID 设置。'],
      incompatible: ['连接测试未通过', '请检查 Docker 权限、容器名称和 TeslaMate 版本。'],
    }[r.status] || ['连接暂不可用', '请检查读取服务是否运行。'];
    mode = 'setup';
    stop();
    message(
      title,
      hint,
      '重新检测',
      () => {
        clearTimeout(pollTimer);
        refresh();
      },
      true
    );
    return false;
  }
  const selector = $('cars');
  selector.replaceChildren(
    ...r.cars.map(
      (c) => new Option((c.model ? 'Model ' + c.model : '车辆') + ' · ' + c.id, String(c.id))
    )
  );
  let preferred = '';
  try {
    preferred = localStorage.getItem('car');
  } catch {}
  if (r.cars.some((c) => String(c.id) === preferred)) selector.value = preferred;
  selector.hidden = r.cars.length < 2;
  car = selector.value;
  return true;
}
$('cars').onchange = () => {
  car = $('cars').value;
  try {
    localStorage.setItem('car', car);
  } catch {}
  sequence++;
  clearTimeout(pollTimer);
  mode = '';
  stop();
  message('正在连接', '');
  refresh();
};
async function refresh() {
  if (document.hidden || demo) return;
  const serial = ++sequence;
  let wait = 2200;
  try {
    if (!car && !(await selectVehicle(serial))) {
      wait = 18000;
      return;
    }
    const start = now(),
      m = await api('now');
    if (serial !== sequence) return;
    if (m.status === 'unknown_car') {
      car = '';
      idle('unavailable');
      return;
    }
    if (m.status === 'ready') {
      const network = Math.max(0, now() - start - m.wait);
      play(m, network);
      // Reach the bridge just after its next sample is due. Old servers omit pollAfter.
      wait = Number.isFinite(m.pollAfter)
        ? Math.max(300, m.pollAfter - Math.min(network, 750) + 65)
        : 1800;
    } else if (m.status === 'unavailable' && clock.id && now() - lastGood < 24500) {
      $('playstate').textContent = '正在重连';
    } else {
      if (m.status === 'unavailable') car = '';
      wait = m.status === 'idle' && mode === 'live' ? 1150 : 4500;
      idle(m.status);
    }
  } catch (e) {
    if (serial !== sequence) return;
    if (!clock.id || now() - lastGood > 24500) idle('unavailable');
  } finally {
    if (serial === sequence) schedule(wait);
  }
}
function simulation(index, position = 16500) {
  clearTimeout(toastTimer);
  $('toast').hidden = true;
  demo = true;
  sequence++;
  clearTimeout(pollTimer);
  sampleIndex = (index + examples.length) % examples.length;
  const song = examples[sampleIndex];
  document.body.classList.add('example');
  $('controls').hidden = false;
  $('sampleNote').hidden = false;
  $('cars').hidden = true;
  play(
    {
      id: 'example-' + sampleIndex,
      title: song.title,
      artist: 'TeslaLyrics · 无声示例',
      duration: 61000,
      position,
      age: 0,
      playing: true,
    },
    0,
    true
  );
  updateToggle();
}
function updateToggle() {
  $('toggle').setAttribute('aria-label', clock.playing ? '暂停演示' : '继续演示');
  $('toggle')
    .querySelector('use')
    .setAttribute('href', clock.playing ? '#pause' : '#play');
}
$('toggle').onclick = () => {
  if (!demo) return;
  const time = now();
  clock.pos = clock.read(time);
  clock.at = time;
  clock.playing = !clock.playing;
  tick();
  document.body.classList.toggle('playing', clock.playing);
  $('playstate').textContent = clock.playing ? '' : '已暂停';
  updateToggle();
};
$('previousTrack').onclick = () => simulation(sampleIndex - 1);
$('nextTrack').onclick = () => simulation(sampleIndex + 1);
$('demo').onclick = () => simulation(0);
$('leave').onclick = () => {
  if (standalone) return;
  demo = false;
  car = '';
  document.body.classList.remove('example');
  $('controls').hidden = true;
  $('sampleNote').hidden = true;
  stop();
  mode = '';
  message('正在连接', '');
  refresh();
};
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast('此浏览器不支持全屏');
  }
};
if (!document.fullscreenEnabled) $('full').hidden = true;
$('tuner').onclick = () => {
  $('delta').textContent = delta(offset);
  $('dialog').showModal();
};
$('minus').onclick = () => adjust(offset - 500);
$('plus').onclick = () => adjust(offset + 500);
$('reset').onclick = () => {
  adjust(0, true);
  $('dialog').close();
};
$('done').onclick = $('closeBtn').onclick = () => $('dialog').close();
$('dialog').onclick = (e) => {
  if (e.target === $('dialog') && e.clientX < $('dialog').getBoundingClientRect().left)
    $('dialog').close();
};
window.addEventListener('resize', () => center(true));
document.addEventListener('visibilitychange', () => {
  sequence++;
  clearTimeout(pollTimer);
  if (!document.hidden) {
    if (!demo) refresh();
    center(true);
  }
});
$('repo').hidden = !standalone;
if (standalone) simulation(0);
else refresh();
