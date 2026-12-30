import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { STRUCTURAL_MAIN_KRATOS_PY } from "../problemtype/mainKratosTemplate";
import { beamDriver } from "../problemtype/sections/driver";
import { paths, readRun, stations } from "../sections/results";

function generate(elementBase: string, domainSize: 2 | 3, solverType = "static") {
  return beamDriver(STRUCTURAL_MAIN_KRATOS_PY, {
    domainSize,
    values: { elementBase, solverType },
    materials: [{ smpPath: "Beam", lawId: "beam", values: {} }],
  });
}

test("ordinary static CrLinear beams use local vectors at quarter stations", () => {
  assert.match(generate("CrLinearBeamElement", 2), /_beam_write\(self\._GetSolver/);
  assert.match(generate("CrLinearBeamElement", 2), /Mz sign reversed/);
  assert.match(generate("CrLinearBeamElement", 3), /0.25, 0.5, 0.75/);
  assert.doesNotMatch(generate("CrLinearBeamElement", 2, "dynamic"), /_beam_write/);
  assert.doesNotMatch(generate("CrBeamElement", 3), /_beam_write/);
  assert.doesNotMatch(generate("LinearTimoshenkoBeamElement", 2), /quarter points/);
});

test("only linear 3D Timoshenko normalizes the bending moment about local Y", () => {
  assert.match(generate("LinearTimoshenkoBeamElement", 3), /My sign reversed/);
  assert.doesNotMatch(generate("LinearTimoshenkoBeamElement", 2), /My sign reversed/);
  assert.doesNotMatch(generate("NonLinearTimoshenkoBeamElement", 3), /My sign reversed/);
  assert.doesNotMatch(generate("CrLinearBeamElement", 3), /My sign reversed/);
});

const python = process.env.KKSS_KRATOS_PYTHON;
for (const form of ["CrLinearBeamElement", "LinearTimoshenkoBeamElement"]) {
  for (const dim of [2, 3] as const) {
    const element = `${form}${dim}D2N`;
    test(`${element} diagram stations and signed point-load resultants`, { skip: !python }, () => {
      const cwd = mkdtempSync(join(tmpdir(), "beam-results-"));
      try {
        writeFileSync(join(cwd, "beam_output.py"), generate(form, dim));
        execFileSync(python!, ["-c", `
import sys
sys.path.insert(0, sys.argv[1])
from beam_releases import solve_model, K
from beam_output import _beam_start, _beam_write
_beam_start()
cases = [("Z", "cantilever"), ("Z", "simple")]
if "3D" in sys.argv[2]:
    cases.extend([("Y", "cantilever"), ("X", "cantilever")])
for axis, support in cases:
    model, part, *_ = solve_model(sys.argv[2], axis, None, False, K.SkylineLUFactorizationSolver, support)
    _beam_write(part)
`, resolve("scripts/verify-structural"), element], { cwd });
        const { frames, labels } = readRun(readFileSync(join(cwd, "beam-results.jsonl"), "utf8"));
        assert.equal(frames.length, dim === 3 ? 4 : 2);
        for (const [i, frame] of frames.entries()) {
          const rows = stations(paths(frame.members)[0]);
          assert.equal(rows.length, 6);
          const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, `${a} vs ${b}`);
          near(rows[0].t, form.startsWith("Cr") ? 0.25 : (1 - Math.sqrt(0.6)) / 2);
          if (i >= 2) {
            assert.deepEqual(labels, ["N", "Vy", "Vz", "T", "My", "Mz"]);
            for (const { station: x, values } of rows) {
              const expected = i === 2 ? [0, 0, -1000, 0, 1000 * (2 - x), 0] : [0, 0, 0, 1000, 0, 0];
              expected.forEach((v, j) => near(values[j], v));
            }
            const tip = rows[5].member.nodes[1];
            // F L² / (2 EI) about Y or T L / (GJ) about X.
            if (i === 2) near(tip.r[1], 2000 / (210e9 * 2e-6));
            else near(tip.r[0], 2000 / ((210e9 / 2.6) * 1e-6));
            continue;
          }
          // L = 2 m, F = 1000 N. Linear moment between concentrated loads.
          const moment = labels.indexOf("Mz");
          const [a, b] = rows;
          const slope = (b.values[moment] - a.values[moment]) / (b.station - a.station);
          const start = a.values[moment] - slope * a.station;
          near(start, i ? 0 : -2000);
          near(start + slope, i ? 500 : -1000);
          for (const { station: x, values } of rows) {
            near(values[1], i ? (x < 1 ? -500 : 500) : -1000);
            near(values[moment], i ? 500 * Math.min(x, 2 - x) : -1000 * (2 - x));
          }
        }
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    });
  }
}

test("only static CrLinear exports explicit end releases", () => {
  assert.match(generate("CrLinearBeamElement", 2), /for i in \(2, 5\)/);
  assert.match(generate("CrLinearBeamElement", 3), /for offset in \(0, 6\)/);
  assert.doesNotMatch(generate("LinearTimoshenkoBeamElement", 3), /releasedAxes/);
});

for (const dim of [2, 3] as const) {
  test(`CrLinear ${dim}D released-end diagrams match the propped cantilever`, { skip: !python }, () => {
    const cwd = mkdtempSync(join(tmpdir(), "beam-hinges-"));
    try {
      writeFileSync(join(cwd, "beam_output.py"), generate("CrLinearBeamElement", dim));
      const axes = dim === 2 ? ["Z"] : ["Z", "Y"];
      execFileSync(python!, ["-c", `
import sys
sys.path.insert(0, sys.argv[1])
from beam_releases import solve_model, K
from beam_output import _beam_start, _beam_write
_beam_start()
for axis in sys.argv[3:]:
    for end in (0, 1):
        model, part, *_ = solve_model(sys.argv[2], axis, end, True, K.SkylineLUFactorizationSolver)
        _beam_write(part)
`, resolve("scripts/verify-structural"), `CrLinearBeamElement${dim}D2N`, ...axes], { cwd });
      const { frames, labels } = readRun(readFileSync(join(cwd, "beam-results.jsonl"), "utf8"));
      assert.equal(frames.length, axes.length * 2);
      for (const [i, frame] of frames.entries()) {
        const axis = axes[Math.floor(i / 2)];
        const end = i % 2;
        const members = paths(frame.members)[0];
        const expected = ["", ""];
        expected[end] = axis.toLowerCase();
        assert.deepEqual(Reflect.get(members[end], "releasedAxes"), expected);
        assert.equal(Reflect.get(members[1 - end], "releasedAxes"), undefined);
        // F = 1000 N, L = 2 m. Check each element independently so a
        // moment jump at the load or a release on the wrong side fails.
        const moment = labels.indexOf("M" + axis.toLowerCase());
        assert.ok(moment >= 0);
        const sign = axis === "Z" ? 1 : -1;
        const joints = end === 0 ? [0, 312.5, -375] : [-375, 312.5, 0];
        for (const [j, member] of members.entries()) {
          const [a, b] = stations([member]);
          const slope = (b.values[moment] - a.values[moment]) / (b.t - a.t);
          for (const t of [0, 1]) {
            const value = a.values[moment] + (t - a.t) * slope;
            assert.ok(Math.abs(value - sign * joints[j + t]) < 1e-6, `M${axis} at joint ${j + t} = ${value}`);
          }
        }
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
}
