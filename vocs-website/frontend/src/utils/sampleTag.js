// Sample tag helpers (user-entered run label such as "pilot-run1").
//
// The tag is the researcher's own label. It is stored in its own DB column
// (training_sessions.sample_tag) and must never be overwritten by the
// auto-increment DB session id. Old builds wrote "SMP-<id>" into the same
// input box and prefixed the tag into `note` as "[tag] "; the helpers below
// keep reading those legacy records.

export const SAMPLE_TAG_MAX_LEN = 100;

// Values that older builds auto-filled into the box. They are not user tags.
const LEGACY_AUTO_ID = /^SMP-(\d+|2026-0842)$/i;

export function normalizeSampleTag(value) {
  const tag = String(value ?? '').trim();
  if (!tag || LEGACY_AUTO_ID.test(tag)) return '';
  return tag.slice(0, SAMPLE_TAG_MAX_LEN);
}

// Reads "[pilot] [AUTO-4STAGE] ..." style notes written before the column existed.
export function legacyTagFromNote(note) {
  const match = /^\s*\[([^\]]+)\]/.exec(String(note ?? ''));
  if (!match) return '';
  const tag = match[1].trim();
  if (/^AUTO-/i.test(tag)) return '';
  return normalizeSampleTag(tag);
}

export function resolveSessionTag(session) {
  return normalizeSampleTag(session?.sample_tag) || legacyTagFromNote(session?.note);
}
