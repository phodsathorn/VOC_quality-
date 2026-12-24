import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { translations } from '../src/locales/index.js';
import { buildTrendPath, toTrendPoint } from '../src/utils/historyTrend.js';
import { loadSeenAlertIds, takeNewAlert } from '../src/utils/seenAlerts.js';
import { fetchOpenAlertCount, resolveAllConfirmText } from '../src/pages/alerts/resolveAll.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const subpaths = (d) => (d.match(/M /g) || []).length;

describe('history trend', () => {
  const path = (rows, key = 'tvocAvg') =>
    buildTrendPath(rows.map(toTrendPoint), (p) => p[key], (p) => p.timeMs / 3600000 % 1000, (v) => v);
  const row = (timestamp, extra) => ({ timestamp, tvoc_avg: 50, pm25_max: 10, ...extra });

  it('joins neighbouring hours and breaks where the box was offline', () => {
    assert.equal(subpaths(path([row('2026-12-24 08:00'), row('2026-12-24 09:00')])), 1);
    assert.equal(subpaths(path([row('2026-12-24 08:00'), row('2026-12-24 09:00'), row('2026-12-24 15:00')])), 2);
  });

  it('uses a one-day bucket for daily rows, also across a month end', () => {
    assert.equal(subpaths(path([row('2026-11-30'), row('2026-12-01')])), 1);
    assert.equal(subpaths(path([row('2026-12-01'), row('2026-12-04')])), 2);
  });

  it('breaks on a missing value instead of drawing 0', () => {
    const rows = [row('2026-12-24 08:00'), row('2026-12-24 09:00', { tvoc_avg: null }), row('2026-12-24 10:00')];
    assert.equal(toTrendPoint(rows[1]).tvocAvg, null);
    assert.equal(subpaths(path(rows)), 2);
  });

  it('keeps an impossible PM2.5 value for the table but out of the chart', () => {
    const p = toTrendPoint(row('2026-12-24 08:00', { pm25_max: 5000, pm25_max_in_range: 12 }));
    assert.deepEqual([p.pm25Raw, p.pm25OutOfRange, p.pm25Chart], [5000, true, 12]);
    assert.equal(toTrendPoint(row('2026-12-24 08:00', { pm25_max: 5000 })).pm25Chart, null);
    const edge = toTrendPoint(row('2026-12-24 08:00', { pm25_max: 1000 }));
    assert.deepEqual([edge.pm25OutOfRange, edge.pm25Chart], [false, 1000]);
  });

  it('shows Critical above Warning', () => {
    const level = (extra) => toTrendPoint(row('2026-12-24 08:00', extra)).level;
    assert.equal(level({ is_warning: true, is_critical: true }), 'Critical');
    assert.equal(level({ is_warning: true, is_critical: false }), 'Warning');
    assert.equal(level({ is_warning: false }), 'Normal');
  });
});

describe('alert pop-up', () => {
  const memory = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  };
  it('is not repeated after a reload, but a new alert still shows', () => {
    const storage = memory();
    const offline = { id: 7, level: 'High' };
    assert.equal(takeNewAlert([offline], loadSeenAlertIds(storage), storage), offline);
    const afterReload = loadSeenAlertIds(storage);
    assert.equal(takeNewAlert([offline], afterReload, storage), null);
    const critical = { id: 8, level: 'Critical' };
    assert.equal(takeNewAlert([offline, critical], afterReload, storage), critical);
  });

  it('sits at the bottom of the screen, away from the header', () => {
    const layout = read('../src/components/Layout.jsx');
    assert.match(layout, /fixed bottom-24 left-3 right-3/);
    assert.doesNotMatch(layout, /fixed top-20/);
  });
});

describe('resolve all alerts', () => {
  it('asks the API what resolve-all would close and names the count in both languages', async () => {
    const client = { get: async (path) => (path === '/api/alerts/resolve-all/count' ? { count: 12 } : { Warning: 99 }) };
    assert.equal(await fetchOpenAlertCount(client), 12);
    assert.equal(await fetchOpenAlertCount({ get: async () => { throw new Error('x'); } }), null);
    assert.match(resolveAllConfirmText(12, true), /12 รายการ/);
    assert.match(resolveAllConfirmText(12, false), /12 open alerts for your boxes\?/);
    assert.doesNotMatch(resolveAllConfirmText(null, false), /null/);
  });

  it('asks before it sends the request', () => {
    const page = read('../src/pages/Alerts.jsx');
    const body = page.slice(page.indexOf('async function handleResolveAllActive'));
    const ask = body.indexOf('window.confirm(');
    assert.ok(ask > 0 && ask < body.indexOf('/api/alerts/resolve-all'));
  });
});

describe('hardware texts match the firmware', () => {
  const guide = read('../src/pages/Guide.jsx');
  const firmware = read('../../../hardware/firmware/voc_esp32/voc_esp32.ino');

  it('names no ESP32-S3, MQTT, ESP-IDF or EPA Title V', () => {
    // t('mqttDesc') is only a key name, so leave the t() calls out
    const texts = [guide.replace(/\bt\('\w+'\)/g, ''), ...Object.values(translations.TH), ...Object.values(translations.EN)];
    assert.deepEqual(texts.filter((v) => /ESP32-S3|MQTT|ESP-IDF|Title V|1,000 ?(ms|มิลลิวินาที)|enose\/telemetry/i.test(v)), []);
  });

  it('gives the firmware send interval and payload field names', () => {
    const seconds = Number(/SEND_INTERVAL_MS = (\d+)/.exec(firmware)[1]) / 1000;
    assert.match(translations.EN.mqttDesc, new RegExp(`every ${seconds} seconds`));
    assert.match(translations.TH.mqttDesc, new RegExp(`ทุก ${seconds} วินาที`));
    const payload = JSON.parse(/jsonPayload = `([^`]+)`/.exec(guide)[1]);
    for (const key of Object.keys(payload)) assert.ok(firmware.includes(`doc["${key}"]`), key);
  });
});

describe('pages', () => {
  let server;
  let load;
  const store = new Map();
  before(async () => {
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    globalThis.sessionStorage = globalThis.localStorage;
    const root = new URL('..', import.meta.url).pathname;
    server = await createServer({
      root, configFile: `${root}/vite.config.js`, logLevel: 'error', appType: 'custom',
      server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
    });
    load = (p) => server.ssrLoadModule(p);
  });
  after(async () => { await server?.close(); });

  async function render(path, { lang = 'EN', isDeviceOnline = true, env = {} } = {}) {
    store.set('voc_app_lang', lang);
    const { AuthProvider } = await load('/src/context/AuthContext.jsx');
    const { LanguageProvider } = await load('/src/context/LanguageContext.jsx');
    const { SettingsProvider } = await load('/src/context/SettingsContext.jsx');
    const { default: LiveContext } = await load('/src/context/LiveContext.jsx');
    const { default: Page } = await load(path);
    const value = {
      liveData: {
        is_online: isDeviceOnline, is_stale: !isDeviceOnline, recorded_at: '2026-12-24T08:06:51Z',
        environment: { temp: 27.4, rh: 61, tvoc: 74, eco2: 612, pm25: 35, ...env }, sensors: { mq3: 376 }, fans: { fan2: true, fan3: false },
      },
      alerts: [], devices: [], maintenance: null, isDeviceOnline, loading: false, error: null,
      lastUpdated: new Date(), refreshLive: async () => null,
    };
    const inner = h(LiveContext.Provider, { value }, h(Page));
    return renderToString(h(MemoryRouter, null,
      [AuthProvider, LanguageProvider, SettingsProvider].reduceRight((c, P) => h(P, null, c), inner))).replaceAll('<!-- -->', '');
  }

  it('Dashboard and the guide show the same Thai AQI, labelled as an estimate', async () => {
    for (const [lang, level, estimate] of [['EN', 'Moderate', /estimate/i], ['TH', 'ปานกลาง', /ประมาณ/]]) {
      for (const page of ['Dashboard', 'AirQualityGuide']) {
        const html = await render(`/src/pages/${page}.jsx`, { lang });
        assert.match(html, />90</, `${page} ${lang}`);
        assert.ok(html.includes(level), `${page} ${lang}`);
        assert.match(html, estimate, `${page} ${lang}`);
      }
    }
  });

  it('a negative PM2.5 gives no AQI', async () => {
    assert.doesNotMatch(await render('/src/pages/AirQualityGuide.jsx', { env: { pm25: -1 } }), /border-t-\[#131b2e\]/);
  });

  it('Airflow shows the rig and claims no booth, duct line or stack reading', async () => {
    for (const lang of ['EN', 'TH']) {
      const html = await render('/src/pages/AirflowDiagram.jsx', { lang });
      assert.doesNotMatch(html, /Exhaust Stack|Transit Line|Factory ventilation|Booth 01|ปล่องระบายอากาศ|ท่อส่งลมไอเสีย|ค่า TVOC ในห้องพ่น/);
      const order = ['Chamber 1 (', lang === 'EN' ? 'Clear duct' : 'ท่อใส', 'Chamber 2 (', 'GPIO 4', 'GPIO 26'].map((x) => html.indexOf(x));
      assert.ok(order.every((v, i) => v > (order[i - 1] ?? 0)), `${lang} ${order}`);
    }
  });

  it('the fan panel shows no state while the box is offline', async () => {
    const { default: Fans } = await load('/src/pages/data-collection/FanRelayAccordion.jsx');
    const draw = (isFanStateKnown, isThai) => renderToString(h(Fans, {
      fans: { fan2: true, fan3: true, active_low: true }, handleSetFans() {}, isFanStateKnown, isThai,
      isUpdatingFans: false, setShowFanControls() {}, showFanControls: true, t: (k, f) => f ?? k,
    })).replaceAll('<!-- -->', '');
    assert.match(draw(true, false), /Exhaust Out: ON/);
    assert.match(draw(true, false), /bg-emerald-600 text-white/);
    const off = draw(false, false);
    assert.match(off, /Exhaust Out: —/);
    assert.match(off, />Unknown</);
    assert.doesNotMatch(off, />(ON|OFF)<|: (ON|OFF)<|animate-spin|bg-emerald-600|bg-\[#004ac6\] text-white/);
    assert.match(draw(false, true), /ไม่ทราบสถานะ/);
  });
});
