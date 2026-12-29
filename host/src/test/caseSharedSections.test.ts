import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse } from "../problemtype/sections/analysis";
import { readDxf, writeDxf } from "../problemtype/sections/dxf";
import { sectionValues } from "../problemtype/sections/assignment";
import { concrete, profile, rectangle, steel, type Section } from "../problemtype/sections/profile";
import { stress } from "../problemtype/sections/results";
import { analyse as viewerAnalyse } from "../sections/analysis";
import { readDxf as viewerReadDxf } from "../sections/dxf";
import { profile as viewerProfile } from "../sections/profile";
import { stress as viewerStress } from "../sections/results";

test("the staged case and viewer share the section implementation", () => {
  assert.equal(analyse, viewerAnalyse);
  assert.equal(profile, viewerProfile);
  assert.equal(readDxf, viewerReadDxf);
  assert.equal(stress, viewerStress);
});

test("imported steel jacket and hollow concrete core retain section properties in SI", () => {
  const section: Section = {
    version: 1, name: "Jacket", size: 5, materials: [steel, concrete],
    regions: [
      { outline: rectangle(100, 100), holes: [rectangle(60, 60)], material: 0 },
      { outline: rectangle(60, 60), holes: [rectangle(20, 20)], material: 1 },
    ],
  };
  const imported = readDxf(writeDxf(section));
  assert.deepEqual(imported.regions, section.regions);
  // DXF carries only geometry. Restore the physical data before assignment.
  assert.deepEqual(imported.materials.map(m => m.E), [steel.E, steel.E]);
  imported.materials = [steel, concrete];
  imported.size = section.size;
  const result = analyse(imported);
  assert.deepEqual(result.properties, viewerAnalyse(section).properties);
  const values = sectionValues(imported, result);
  const close = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)), `${actual} vs ${expected}`);
  const EA = 6400 * steel.E + 3200 * concrete.E;
  const EI = ((100 ** 4 - 60 ** 4) * steel.E + (60 ** 4 - 20 ** 4) * concrete.E) / 12;
  close(values.CROSS_AREA, 9600e-6);
  close(values.CROSS_AREA * values.YOUNG_MODULUS, EA);
  close(values.I22 * values.YOUNG_MODULUS, EI * 1e-6);
  close(values.I33 * values.YOUNG_MODULUS, EI * 1e-6);
  close(values.DENSITY * values.CROSS_AREA, (6400 * steel.density + 3200 * concrete.density) * 1e-6);
  assert.deepEqual(JSON.parse(values.sectionDesign), imported);
});
