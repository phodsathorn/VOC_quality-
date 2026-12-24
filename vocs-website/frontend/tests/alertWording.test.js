import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const root = new URL('..', import.meta.url).pathname;

describe('threshold alert wording', () => {
  let server;
  let format;
  before(async () => {
    server = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
    ({ formatAlertCondition: format } = await server.ssrLoadModule('/src/pages/alerts/IncidentDrawer.jsx'));
  });
  after(() => server.close());

  const show = (message, isThai) => format({ message }, { nowMs: 0, isThai });

  it('says below the limit for channels whose voltage falls as gas rises', () => {
    assert.equal(show('NH3 ต่ำกว่าเกณฑ์เตือน: 894 (เกณฑ์ 1000.0)', false), 'NH3 Below warning limit: 894 (Threshold 1000.0 mV)');
    assert.equal(show('MICS ต่ำกว่าเกณฑ์วิกฤต: 256 (เกณฑ์ 300.0)', false), 'MICS Below critical limit: 256 (Threshold 300.0 mV)');
    assert.equal(show('NH3 ต่ำกว่าเกณฑ์เตือน: 894 (เกณฑ์ 1000.0)', true), 'NH3 ต่ำกว่าเกณฑ์เตือน: 894 (เกณฑ์ 1000.0)');
  });

  it('keeps the wording for channels that rise', () => {
    assert.equal(show('TVOC สูงเกินปกติ: 203.0 (เกณฑ์ 200.0)', false), 'TVOC Elevated: 203.0 (Threshold 200.0 ppb)');
  });
});
