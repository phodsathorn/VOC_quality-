const hasPeak = (run) => (run?.sensors || []).some((s) => s?.peak != null && s.peak !== '' && s.peak !== '—');
const frameKey = (f) => `${f?.sample_id}|${f?.timestamp}`;

/** Runs recorded on this device win; every other run comes from the server. */
export function mergeRuns(local, server) {
  if (!Array.isArray(server) || server.length === 0) return local;
  const recordedHere = new Map(local.filter(hasPeak).map((r) => [r.runId, r]));
  const merged = server.map((r) => recordedHere.get(r.runId) ?? r);
  const known = new Set(server.map((r) => r.runId));
  return [...merged, ...local.filter((r) => hasPeak(r) && !known.has(r.runId))];
}

const liveId = (n) => `LIVE-${String(n).padStart(3, '0')}`;

/** Next free LIVE number: one above the highest in use. */
export function nextFrameId(frames) {
  return liveId(Math.max(0, ...frames.map((f) => Number(/^LIVE-(\d+)$/.exec(f?.sample_id ?? '')?.[1] ?? 0))) + 1);
}

/** Every frame from both sides once, newest first. A local frame whose id the server already uses gets the next free id. */
export function mergeFrames(local, server) {
  if (!Array.isArray(server)) return local;
  const known = new Set(server.map(frameKey));
  const merged = [...server];
  const ids = new Set(server.map((f) => f?.sample_id));
  for (const f of local.filter((x) => !known.has(frameKey(x))).reverse()) {
    const frame = ids.has(f.sample_id) ? { ...f, sample_id: nextFrameId([...merged, ...local]) } : f;
    ids.add(frame.sample_id);
    merged.push(frame);
  }
  return merged
    .sort((a, b) => String(b?.timestamp ?? '').localeCompare(String(a?.timestamp ?? '')));
}
