// Missing AI results, and experiment tables that cannot be read from the server.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { evaluatePurgeReadiness } from '../src/utils/purgeReadiness.js';

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

describe('no AI result', () => {
  const root = new URL('..', import.meta.url).pathname;
  const store = new Map([['voc_auth_token', 'test'], ['voc_user_info', JSON.stringify({ username: 'test', role: 'admin' })]]);
  let server;
  let load;
  before(async () => {
    globalThis.localStorage = globalThis.sessionStorage = {
      getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
    };
    server = await createServer({
      root, configFile: `${root}/vite.config.js`, logLevel: 'error', appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
    });
    load = (p) => server.ssrLoadModule(p);
  });
  after(async () => { await server?.close(); });

  async function dashboard(lang, ai, isDeviceOnline = true) {
    store.set('voc_app_lang', lang);
    const { AuthProvider } = await load('/src/context/AuthContext.jsx');
    const { LanguageProvider } = await load('/src/context/LanguageContext.jsx');
    const { SettingsProvider } = await load('/src/context/SettingsContext.jsx');
    const { default: LiveContext } = await load('/src/context/LiveContext.jsx');
    const { default: Page } = await load('/src/pages/Dashboard.jsx');
    const value = {
      liveData: {
        is_online: isDeviceOnline, is_stale: !isDeviceOnline, recorded_at: '2026-12-24T08:06:51Z',
        environment: { temp: 27, rh: 61, tvoc: 74, eco2: 612, pm25: 9 }, sensors: { mq3: 376 },
        fans: {}, ai_detection: ai, compound_distribution: [],
      },
      alerts: [], devices: [], maintenance: null, isDeviceOnline, loading: false, error: null,
      lastUpdated: new Date(), refreshLive: async () => null,
    };
    return renderToString(h(MemoryRouter, null, [AuthProvider, LanguageProvider, SettingsProvider]
      .reduceRight((c, P) => h(P, null, c), h(LiveContext.Provider, { value }, h(Page))))).replaceAll('<!-- -->', '');
  }

  it('is named on the Dashboard in both languages, and only then', async () => {
    for (const [lang, text] of [['EN', 'AI result unavailable'], ['TH', 'ผล AI ใช้ไม่ได้ในขณะนี้']]) {
      assert.ok((await dashboard(lang, null)).includes(text), lang);
      assert.ok(!(await dashboard(lang, { prediction: 'AMBIENT', confidence: 91 })).includes(text), lang);
      assert.ok(!(await dashboard(lang, null, false)).includes(text), `${lang} offline`);
    }
  });

  it('never counts as clean air in the purge check', () => {
    const live = { sensors: { mq3: 300 }, environment: { tvoc: 20 } };
    const base = { mq3: 300, tvoc: 20 };
    for (const ai of [null, undefined, { prediction: null, confidence: null }]) {
      const r = evaluatePurgeReadiness({ ...live, ai_detection: ai }, base, { requireAiClean: true });
      assert.deepEqual([r.physicsCleanOk, r.aiAvailable, r.aiCleanOk, r.isReady], [true, false, false, false]);
    }
    const ok = evaluatePurgeReadiness({ ...live, ai_detection: { prediction: 'AMBIENT', confidence: 91 } }, base, { requireAiClean: true });
    assert.deepEqual([ok.aiAvailable, ok.isReady], [true, true]);
  });
});

describe('experiment tables', () => {
  const run = (runId, peak) => ({ runId, sensors: [{ id: '1. MQ-3', peak }] });

  it('a run recorded on this device wins and the others come from the server', async () => {
    const { mergeRuns } = await import('../src/utils/experimentMerge.js');
    const merged = mergeRuns([run('Run 1', null), run('Run 2', 900)], [run('Run 1', 500), run('Run 2', 700)]);
    assert.deepEqual(merged.map((r) => r.sensors[0].peak), [500, 900]);
    assert.equal(mergeRuns([run('Run 1', 5)], undefined)[0].sensors[0].peak, 5);
  });

  it('frames from the server are kept next to a frame recorded while it was unreachable', async () => {
    const { mergeFrames, nextFrameId } = await import('../src/utils/experimentMerge.js');
    const a = { sample_id: 'LIVE-001', timestamp: '2026-12-20T01:00:00Z' };
    const b = { sample_id: 'LIVE-001', timestamp: '2026-12-25T01:00:00Z' };
    // Both were numbered 001; the newer one gets a free number so no two samples share an id.
    assert.deepEqual(mergeFrames([b, a], [a]), [{ ...b, sample_id: 'LIVE-002' }, a]);
    assert.deepEqual(mergeFrames([b], undefined), [b]);
    assert.equal(nextFrameId([{ sample_id: 'LIVE-007' }, { sample_id: 'X' }]), 'LIVE-008');
  });

  it('are not sent before the stored ones were read, and the page says when they cannot be', () => {
    const page = read('pages/ExperimentPaperTables.jsx');
    const sync = page.slice(page.indexOf('async function syncExperimentTablesToBackend'));
    const guard = sync.indexOf('if (!serverReadyRef.current) return;');
    assert.ok(guard > 0 && guard < sync.indexOf('apiClient.put('));
    assert.match(page, /serverState\.phase === 'error' && \(\s*<div role="alert"/);
  });
});
