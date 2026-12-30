import { describe, expect, it } from 'vitest';
import { CASES } from './movement-cases.js';
import { timetableOf } from './timetable.js';
import older from '../station/generated/rim-line-sonnet/st2/spec.json';

describe('timetableOf', () => {
  it('has nothing for a document that does not say how its product moves', () => {
    expect(timetableOf(older)).toBeNull();
  });

  it('says in plain words where the product goes and what holds it, step by step', () => {
    const rows = Object.fromEntries(timetableOf(CASES.printer()).map((row) => [row.id, row]));
    expect(rows['carrier-in']).toEqual({ id: 'carrier-in', start: 1.2, says: ['Work carrier (pallet) goes 1.6 m with the flow, moved by Rear belt and Front belt.', 'Held by Rear belt and Front belt.'] });
    expect(rows.locate.says).toEqual(['Work carrier (pallet) goes 8 mm up, moved by Lift-and-locate plate.', 'Held by Rear belt and Front belt, then by Lift-and-locate plate.']);
    expect(rows.rfid.says).toEqual(['Work carrier (pallet) stays where it is, held as before.']);
    expect(rows['install-motor-z'].says).toEqual(['Z motor assy goes from Kit tray to its place on Desktop FDM 3D printer (open-frame, i3 style), carried by Parallel gripper.']);
    expect(rows['screw-motor-z'].says).toEqual(['Work carrier (pallet) stays where it is, held as before.', 'Z motor assy is screwed here with Automatic screwdriver.']);
    expect(rows.release.says.at(-1)).toBe('Then: Carrier stop pin to “down”.');
    expect(rows['carrier-rise'].says).toEqual([]);
  });

  Object.keys(CASES).forEach((name) => it(`${name}: reads without a gap in the words`, () => {
    timetableOf(CASES[name]()).forEach(({ says }) => says.forEach((line) => expect(line).not.toMatch(/undefined|null|NaN| {2}|by \.|goes ,/)));
  }));
});
