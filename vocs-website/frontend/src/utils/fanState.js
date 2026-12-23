// The sensor box's two fans:
//   fan2 / GPIO 26 - Chamber 2 exhaust, blows out of the box
//   fan3 / GPIO 4  - Chamber 2 intake, pulls vapour in from Chamber 1
export const INSTALLED_FAN_COUNT = 2;

export function countActiveFans(fans) {
  return (fans?.fan2 ? 1 : 0) + (fans?.fan3 ? 1 : 0);
}

// Experiment stage for the exported data table. The trainer treats 1_BASELINE as clean air (0 ppm),
// so the fans-off hold with vapour inside must not be called a baseline.
export function experimentStage(fans) {
  if (fans?.fan2) return '3_PURGE';
  if (fans?.fan3) return '2_EXPOSURE';
  if (fans?.preset === 'STAGE3_STATIC_HOLD_OFF') return '2_EXPOSURE';
  return '1_BASELINE';
}
