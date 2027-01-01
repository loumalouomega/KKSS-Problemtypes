import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { parseMdpa } from "../parser/mdpaParser";
import { turnedBeams, turnedBeamsPy } from "../problemtype/beamAxes";

const frame = parseMdpa(`Begin Properties 1
End Properties
Begin Nodes
1 0 0 0
2 2 0 0
3 2 3 0
4 2 0 3
5 -2 0 0
6 4 0 0
End Nodes
Begin Elements LinearTimoshenkoBeamElement3D2N
1 1 1 2
2 1 2 3
3 1 2 4
4 1 1 5
5 1 2 6
6 1 1 3
End Elements
Begin ElementalData LOCAL_AXIS_2
4 [3](0, 0, 1)
5 [3](0, 1, 1)
End ElementalData
`);

test("only members along global X keep the stiffness of the Kratos 3D Timoshenko beam", () => {
  const values = { elementBase: "LinearTimoshenkoBeamElement" };
  assert.deepEqual(turnedBeams(frame, values, 3), [2, 3, 5, 6]);
  assert.deepEqual(turnedBeams(frame, { s_elementBase: "LinearTimoshenkoBeamElement" }, 3), [2, 3, 5, 6]);
  assert.deepEqual(turnedBeams(frame, values, 2), []);
  assert.deepEqual(turnedBeams(frame, { elementBase: "CrLinearBeamElement" }, 3), []);
});

const python = process.env.KKSS_KRATOS_PYTHON;
test("Kratos 10.4 has the fault, and the run stops before it solves", { skip: !python }, () => {
  assert.throws(
    () => execFileSync(python!, ["-c", turnedBeamsPy([2, 3]) + 'print("solved")'], { encoding: "utf8", stdio: "pipe" }),
    (e: { status: number; stderr: string; stdout: string }) => e.status === 1 && /wrong stiffness unless they run along global X: 2 element\(s\), first 2\./.test(e.stderr) && !e.stdout.includes("solved"),
  );
});
