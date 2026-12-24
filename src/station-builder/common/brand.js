// Factory MAS's badge for the top bar's medallion (src/brand/mark.js): the hexagonal factory cell
// with its three linked agents round the gear, and the name under it. It works harder while the crew works
// (body.ag-is-working, in agent.css): faster signals, a faster gear.
import { BRAND, badge } from '../../brand/mark.js';

export function emblem() {
  return badge({ label: BRAND, className: 'ag-emblem' });
}
