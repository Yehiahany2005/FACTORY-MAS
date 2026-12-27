/**
 * Whether a purchase is worth its price, from what the experiment runner worked out. Plain rule,
 * shared by the page and the Analyst's report, so both say the same of the same numbers.
 *
 *   worthOf({ price, contribution, payback }, limit) → { id, ok, text } or null without a price
 *     contribution  its gain a shift against the base case ({ mean, low }; low is null for an exact shift)
 *     payback       { shifts } or null when it gains nothing (sim/twinsim/experiment.py)
 *     limit         the most shifts it may take to pay back
 */
export const PAYBACK_LIMIT = 500;

export function worthOf({ price, contribution, payback }, limit = PAYBACK_LIMIT) {
  if (!price) return null;
  if (!payback || payback.shifts === null) return { id: 'never', ok: false, text: 'Never pays back' };
  // On random shifts a gain whose range reaches 0 may be luck: no payback can be promised on it.
  if (contribution?.low !== null && contribution?.low !== undefined && contribution.low <= 0) return { id: 'unclear', ok: false, text: 'Not clear: the gain may be luck' };
  if (payback.shifts <= limit) return { id: 'yes', ok: true, text: 'Worth it' };
  return { id: 'late', ok: false, text: 'Doesn\'t pay back in time' };
}
