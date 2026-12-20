import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSampleTag,
  legacyTagFromNote,
  resolveSessionTag,
  SAMPLE_TAG_MAX_LEN,
} from '../src/utils/sampleTag.js';

describe('normalizeSampleTag', () => {
  it('keeps a user tag such as pilot', () => {
    assert.equal(normalizeSampleTag('  pilot  '), 'pilot');
  });
  it('drops legacy auto ids that older builds wrote into the box', () => {
    assert.equal(normalizeSampleTag('SMP-7'), '');
    assert.equal(normalizeSampleTag('SMP-2026-0842'), '');
  });
  it('treats empty and nullish as no tag', () => {
    assert.equal(normalizeSampleTag(''), '');
    assert.equal(normalizeSampleTag(null), '');
    assert.equal(normalizeSampleTag(undefined), '');
  });
  it('caps length', () => {
    assert.equal(normalizeSampleTag('x'.repeat(250)).length, SAMPLE_TAG_MAX_LEN);
  });
});

describe('legacyTagFromNote / resolveSessionTag', () => {
  it('reads the tag older builds prefixed into note', () => {
    assert.equal(legacyTagFromNote('[pilot] [AUTO-4STAGE] run 0'), 'pilot');
  });
  it('ignores the [AUTO-4STAGE] marker alone', () => {
    assert.equal(legacyTagFromNote('[AUTO-4STAGE] run 1'), '');
  });
  it('prefers the sample_tag column over the note', () => {
    assert.equal(resolveSessionTag({ sample_tag: 'pilot-b', note: '[pilot] x' }), 'pilot-b');
    assert.equal(resolveSessionTag({ sample_tag: null, note: '[pilot] x' }), 'pilot');
    assert.equal(resolveSessionTag({}), '');
  });
});
