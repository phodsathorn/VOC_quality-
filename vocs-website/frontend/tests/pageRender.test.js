// Renders every page once on the server so a missing prop or import fails here, not on the live site.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const root = new URL('..', import.meta.url).pathname;
const pages = readdirSync(new URL('../src/pages', import.meta.url))
  .filter((f) => f.endsWith('.jsx'))
  .map((f) => f.replace('.jsx', ''));

const store = new Map();
const storage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

describe('page render', () => {
  let server;
  let load;
  before(async () => {
    globalThis.localStorage = storage;
    globalThis.sessionStorage = storage;
    store.set('voc_auth_token', 'test');
    store.set('voc_user_info', JSON.stringify({ username: 'test', role: 'admin' }));
    server = await createServer({
      root,
      configFile: `${root}/vite.config.js`,
      logLevel: 'error',
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
    });
    load = (p) => server.ssrLoadModule(p);
  });
  after(async () => { await server?.close(); });

  async function render(name) {
    const { AuthProvider } = await load('/src/context/AuthContext.jsx');
    const { LanguageProvider } = await load('/src/context/LanguageContext.jsx');
    const { SettingsProvider } = await load('/src/context/SettingsContext.jsx');
    const { LiveProvider } = await load('/src/context/LiveContext.jsx');
    const { default: Page } = await load(`/src/pages/${name}.jsx`);
    const wrap = [AuthProvider, LanguageProvider, SettingsProvider, LiveProvider];
    return renderToString(h(MemoryRouter, null, wrap.reduceRight((child, P) => h(P, null, child), h(Page))));
  }

  for (const name of pages) {
    it(`${name} renders`, async () => {
      assert.ok((await render(name)).length > 0);
    });
  }

  it('the sensor drawer compares the reading with the limit that decides the status', async () => {
    const { LanguageProvider } = await load('/src/context/LanguageContext.jsx');
    const { default: Drawer } = await load('/src/pages/dashboard/TelemetryDrawer.jsx');
    const { buildProbe } = await load('/src/utils/probeStatus.js');
    const probe = (ppmVal, ppmThresh) => buildProbe({ id: 'NO2', raw: 2822, unit: 'mV', warn: 2990, crit: 3180, ppmVal, ppmThresh });
    const draw = (p, r0CapturedAt) => renderToString(h(LanguageProvider, null, h(Drawer, { isOpen: true, allProbes: [p], reading: {}, r0CapturedAt })));
    const none = draw(probe(null), null);
    assert.match(none, /2822 mV/);
    assert.match(none, /2990 mV/);
    assert.doesNotMatch(none, /0\.25 ppm/);
    assert.match(none, /Capture R0/);
    const dated = draw(probe('~0.21 ppm', '~0.32 ppm'), '2026-12-26T03:00:00Z');
    for (const [main, small] of [['~0.21 ppm', '2822 mV'], ['~0.32 ppm', '2990 mV']]) {
      assert.ok(dated.indexOf(main) > 0 && dated.indexOf(main) < dated.indexOf(small), `${main} comes before ${small}`);
    }
  });

  it('the telemetry card on Data Collection shows its live status', async () => {
    assert.match(await render('DataCollection'), /animate-ping|bg-emerald-500/);
  });

  const liveFrame = {
    is_online: true, is_stale: false, recorded_at: '2026-12-24T08:06:51Z',
    environment: { temp: 27.4, rh: 61, tvoc: 74, eco2: 612, pm25: 9 },
    sensors: { mq3: 376 }, fans: { fan2: true, fan3: false },
    ai_detection: { prediction: 'AMBIENT', confidence: 65.33 },
  };
  async function renderWithLive(path, isDeviceOnline, props = {}) {
    const { AuthProvider } = await load('/src/context/AuthContext.jsx');
    const { LanguageProvider } = await load('/src/context/LanguageContext.jsx');
    const { SettingsProvider } = await load('/src/context/SettingsContext.jsx');
    const { default: LiveContext } = await load('/src/context/LiveContext.jsx');
    const { default: Comp } = await load(path);
    const value = {
      liveData: { ...liveFrame, is_online: isDeviceOnline, is_stale: !isDeviceOnline },
      alerts: [], devices: [], maintenance: null, isDeviceOnline, loading: false, error: null,
      lastUpdated: new Date(), refreshLive: async () => null,
    };
    const inner = h(LiveContext.Provider, { value }, h(Comp, props));
    const html = renderToString(h(MemoryRouter, null,
      [AuthProvider, LanguageProvider, SettingsProvider].reduceRight((child, P) => h(P, null, child), inner)));
    return html.replaceAll('<!-- -->', '');
  }

  it('Dashboard gives no current status for old values while the box is offline', async () => {
    const on = await renderWithLive('/src/pages/Dashboard.jsx', true);
    assert.match(on, />(Nominal|ปกติ)</);
    assert.match(on, /\(1\/2 (active|ตัว)\)/);
    const off = await renderWithLive('/src/pages/Dashboard.jsx', false);
    assert.doesNotMatch(off, />(Nominal|ปกติ)</);
    assert.doesNotMatch(off, /\(1\/2 (active|ตัว)\)/);
    assert.match(off, /Status unknown|ไม่ทราบสถานะ/);
    assert.match(off, /Before offline: 65%|ผลก่อนออฟไลน์ 65%/);
  });

  it('Airflow does not call old values live while the box is offline', async () => {
    assert.match(await renderWithLive('/src/pages/AirflowDiagram.jsx', true), />(Live|ข้อมูลจริง)</);
    const off = await renderWithLive('/src/pages/AirflowDiagram.jsx', false);
    assert.doesNotMatch(off, />(Live|ข้อมูลจริง)</);
    assert.match(off, />(Stale|ข้อมูลค้าง)</);
  });

  it('Emissions shows no percentage without a stack measurement', async () => {
    const html = await render('EmissionsReport');
    assert.doesNotMatch(html, /100(<!-- -->)?%</);
    assert.match(html, /No stack measurement|ยังไม่มีผลตรวจวัดปล่อง/);
  });

  it('the sensor datasheet renders without R0 and shows no gate result', async () => {
    const { buildMqRows, EMPTY_BASELINE } = await load('/src/pages/data-collection/baseline.js');
    const { default: Accordion } = await load('/src/pages/data-collection/SensorDatasheetAccordion.jsx');
    const sensors = { mq3: 376, mq135: 540, mq2: 385, mq8: 540 };
    const draw = (baseline, isOnline) => renderToString(h(Accordion, {
      baselineData: baseline, mqRows: buildMqRows({ sensors, baseline, peaks: {}, isOnline }), isOnline, isThai: false,
      liveSen: sensors, peakData: { tvoc: 0, eco2: 0, pm25: 0, pm10: 0 }, curTemp: '—', curRh: '—',
      curTvoc: null, curEco2: null, curPm25: null, curPm10: null, showSensorDatasheet: true, t: (k, f) => f ?? k,
    }));
    const empty = draw(EMPTY_BASELINE, true);
    assert.doesNotMatch(empty, /PASS|Gate &lt; \d+ OK|Page 12/);
    assert.match(empty, /No R0 yet/);
    const captured = { ...EMPTY_BASELINE, ...sensors, capturedAt: '10:00' };
    assert.match(draw(captured, true), /PASS \(±0\.0%\)/);
    assert.match(draw(captured, true), /Page 12/);
    assert.doesNotMatch(draw(captured, false), /PASS/);
  });
});
