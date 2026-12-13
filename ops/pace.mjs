// Set a start-to-start interval, never overlap requests or try to catch up after a delay.
export function nextRead(data, started, finished, failures, previous) {
  if (data.status === 'limited') return finished + 180000;
  if (data.status === 'offline') return finished + 20000;
  if (failures) return finished + Math.min(120000, 5000 * 2 ** failures);
  // A player can briefly drop its title between tracks. Don't enter the long idle wait yet.
  if (data.status === 'idle' && previous === 'ready') return finished + 1100;
  if (data.status !== 'ready') return finished + 8000;
  const remaining =
    data.duration > 0 && Number.isFinite(data.position) ? data.duration - data.position : Infinity;
  const interval = !data.playing ? 3800 : remaining >= 0 && remaining <= 6000 ? 1800 : 2400;
  return Math.max(finished + 850, started + interval);
}
