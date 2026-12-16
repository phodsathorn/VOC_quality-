import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOfflineDuration,
  formatOfflineAlertMessage,
  getLiveOfflineSeconds,
  isOfflineAlert,
} from '../src/utils/offlineAlertFormat.js';

test('formatOfflineDuration formats seconds, minutes, hours, and days accurately without 0 min bug', () => {
  assert.equal(formatOfflineDuration(52, true), '52s');
  assert.equal(formatOfflineDuration(52, false), '52s');
  assert.equal(formatOfflineDuration(60, true), '1 นาที');
  assert.equal(formatOfflineDuration(75, true), '1 นาที 15 วินาที');
  assert.equal(formatOfflineDuration(75, false), '1m 15s');
  assert.equal(formatOfflineDuration(3720, true), '1 ชม. 2 นาที');
  assert.equal(formatOfflineDuration(3720, false), '1h 2m');
  assert.equal(formatOfflineDuration(93600, true), '1 วัน 2 ชม.');
  assert.equal(formatOfflineDuration(93600, false), '1d 2h');
});

test('resolved Thai offline duration translates นาที/วินาที cleanly without วิm corruption', () => {
  const alert = {
    id: 99,
    box_id: 'BOX-001',
    status: 'Resolved',
    message: '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 2 นาที 32 วินาที)',
  };
  assert.equal(
    formatOfflineAlertMessage(alert, { isThai: false }),
    '⚠️ Sensor Box BOX-001 disconnected (Offline for 2m 32s)'
  );
});

test('open offline alert ticks live from offline_since and translates cleanly to EN', () => {
  const since = '2026-12-01T13:00:00.000Z';
  const alert = {
    id: 10,
    box_id: 'BOX-001',
    status: 'Active',
    message: '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)',
    offline_since: since,
  };

  assert.equal(isOfflineAlert(alert), true);

  const at52s = Date.parse(since) + 52 * 1000;
  const at125s = Date.parse(since) + 125 * 1000;

  assert.equal(getLiveOfflineSeconds(alert, at52s), 52);
  assert.equal(getLiveOfflineSeconds(alert, at125s), 125);

  assert.equal(
    formatOfflineAlertMessage(alert, { nowMs: at52s, isThai: true }),
    '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)'
  );
  assert.equal(
    formatOfflineAlertMessage(alert, { nowMs: at125s, isThai: true }),
    '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 2 นาที 5 วินาที)'
  );
  assert.equal(
    formatOfflineAlertMessage(alert, { nowMs: at125s, isThai: false }),
    '⚠️ Sensor Box BOX-001 disconnected (Offline for 2m 5s)'
  );
});

test('open offline alert falls back to created_at + initial seconds when offline_since is absent', () => {
  const createdAt = '2026-12-01T13:00:52.000Z';
  const alert = {
    id: 11,
    box_id: 'BOX-001',
    status: 'Open',
    message: '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)',
    created_at: createdAt,
  };

  const thirtySecondsLater = Date.parse(createdAt) + 30 * 1000;
  assert.equal(getLiveOfflineSeconds(alert, thirtySecondsLater), 82);
  assert.equal(
    formatOfflineAlertMessage(alert, { nowMs: thirtySecondsLater, isThai: true }),
    '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 1 นาที 22 วินาที)'
  );
});

test('resolved offline alert does not keep ticking and formats 52s properly', () => {
  const since = '2026-12-01T13:00:00.000Z';
  const resolvedAlert = {
    id: 12,
    box_id: 'BOX-001',
    status: 'Resolved',
    message: '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)',
    offline_since: since,
  };

  const hoursLater = Date.parse(since) + 7200 * 1000;
  assert.equal(getLiveOfflineSeconds(resolvedAlert, hoursLater), null);
  assert.equal(
    formatOfflineAlertMessage(resolvedAlert, { nowMs: hoursLater, isThai: true }),
    '⚠️ กล่องตรวจจับ BOX-001 ขาดการเชื่อมต่อ (Offline นาน 52s)'
  );
  assert.equal(
    formatOfflineAlertMessage(resolvedAlert, { nowMs: hoursLater, isThai: false }),
    '⚠️ Sensor Box BOX-001 disconnected (Offline for 52s)'
  );
});
