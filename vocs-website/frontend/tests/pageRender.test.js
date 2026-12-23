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

  it('the telemetry card on Data Collection shows its live status', async () => {
    assert.match(await render('DataCollection'), /animate-ping|bg-emerald-500/);
  });
});
