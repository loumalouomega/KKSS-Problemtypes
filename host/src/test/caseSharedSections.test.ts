import { test } from "node:test";
import assert from "node:assert/strict";
import { analyse } from "../problemtype/sections/analysis";
import { readDxf } from "../problemtype/sections/dxf";
import { profile } from "../problemtype/sections/profile";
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
