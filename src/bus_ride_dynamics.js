// Subjective simulator calibration, not specifications for real vehicles.
// Take-up/release are pedal travel per second; acceleration limits are unloaded m/s².
const trim = (accel,take,release,brakeIn,brakeOut,regen,comfort,curve = 1.4) =>
  Object.freeze({accel,take,release,brakeIn,brakeOut,regen,comfort,curve});
export const BUS_RIDE_DYNAMICS = Object.freeze({
  b12: trim(1.62,2.4,3.9,4.1,5.3,.50,1.02),
  e12: trim(1.80,3.1,4.7,4.9,6.0,.74,.82),
  b10: trim(1.43,1.55,2.7,3.4,4.9,.12,1.18),
  city_electric_6m: trim(1.96,3.0,4.7,5.1,6.1,.52,.94,1.34),
  b8:  trim(1.90,2.8,4.6,5.2,6.2,.38,1.02,1.3),
  b18: trim(1.38,1.95,3.2,3.9,5.5,.55,1.04,1.55),
  t12: trim(1.52,1.9,3.8,3.7,5.0,.48,1.1),
  r10: trim(1.31,1.78,3.05,3.5,4.95,.36,1.19,1.53),
  d11: trim(1.35,1.95,3.3,3.8,5.4,.47,1.23,1.55),
  e10: trim(1.72,2.75,4.2,4.8,6.0,.62,.9),
  h12: trim(1.57,2.3,4.0,4.2,5.7,.46,1.04),
  c12: trim(1.60,1.95,3.5,3.4,5.2,.23,1.12),
});
