// The form and confirmation must use the same local New Year cutoff.
export const regularFrom = Date.parse('2027-01-01T00:00:00+01:00');
export const earlyRates = Object.freeze({ single: 65, both: 100 });
export const regularRates = Object.freeze({ single: 70, both: 109 });

export function campRates(now = Date.now()) {
  return now < regularFrom ? earlyRates : regularRates;
}
