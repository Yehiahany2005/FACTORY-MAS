import { describe, expect, it } from 'vitest';
import { loadLine } from '../sim/params.mjs';
import { notAsAsked } from './as-asked.mjs';

const rim = loadLine('src/station/generated/rim-line-sonnet');
const at = (line, index) => ({ entry: line.lineSpec.stations[index], spec: line.stationSpecs[line.lineSpec.stations[index].id] });
const inspection = {
  entry: { name: 'Rim inspection', does: 'A camera checks the machined rim for scratches.' },
  spec: { equipment: [{ id: 'Camera', name: 'Inspection camera' }, { id: 'Belt', name: 'Belt' }], process: { steps: [{ name: 'Camera checking the machined rim' }] } },
};

describe('the document of a new station beside what was asked', () => {
  it('sees an inspection station where a machining one was asked', () => {
    expect(notAsAsked('Add a second machining station after ST1', inspection)).toEqual([expect.stringMatching(/asked for machining.*"Rim inspection", a station for inspection/)]);
    expect(notAsAsked('Add an inspection station with a camera between ST1 and ST2', inspection)).toEqual([]);
  });

  it('misses machines, and how many', () => {
    expect(notAsAsked('Add an inspection station with a camera and a robot that turns the rim', inspection)).toEqual(['You asked for a robot: the document has none.']);
    expect(notAsAsked('Add an inspection station with two cameras', inspection)).toEqual(['You asked for 2 cameras: the document has 1.']);
  });

  it('says nothing of a station that is what was asked, by other words too', () => {
    expect(notAsAsked('A robot arm loads the rim into a CNC machine that drills the bolt holes', at(rim, 0))).toEqual([]);
    expect(notAsAsked('Spray the rim black in a closed booth, and check it with a camera', at(rim, 1))).toEqual([]);
    expect(notAsAsked('Add a painting station after the machining station', at(rim, 1))).toEqual([]);
  });

  it('agrees with every station of the kept lines about its own description', () => {
    ['rim-line-sonnet', 'bmx-bike-line-sonnet', 'miu-01-line-opus', 'dining-table-line-sonnet', 'car-paint-line-sonnet-3', 'bluetooth-speaker-line-opus', 'toy-car-line-sonnet'].forEach((slug) => {
      const line = loadLine(`src/station/generated/${slug}`);
      line.lineSpec.stations.forEach(({ code, does }, i) => expect([slug, code, notAsAsked(does, at(line, i))]).toEqual([slug, code, []]));
    });
  });
});
