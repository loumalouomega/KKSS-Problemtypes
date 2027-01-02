/** Reading a mesh's saved case, shared by the mesh and the case tools. */
import * as fs from "node:fs";
import { formulationRevolveAxis } from "../problemtype/revolveAxis";
import { CaseState } from "../problemtype/types";
import { BUILTIN_PROBLEMTYPES } from "../problemtype/builtins";
import { flattenValues } from "../problemtype/api";
import {
  caseFilePath,
  parseCaseJson,
} from "../problemtype/caseFile";

/** Normalizes an inline state object / case file into a CaseState (+ warnings). */
export function readState(args: {
  meshPath: string;
  state?: unknown;
  casePath?: string;
}): { state?: CaseState; warnings: string[]; from: string } {
  if (args.state !== undefined) {
    const parsed = parseCaseJson(JSON.stringify(args.state));
    return { state: parsed.state, warnings: parsed.warnings, from: "inline state" };
  }
  const casePath = args.casePath ?? caseFilePath(args.meshPath);
  let text: string;
  try {
    text = fs.readFileSync(casePath, "utf8");
  } catch {
    return { warnings: [], from: casePath };
  }
  const parsed = parseCaseJson(text);
  return { state: parsed.state, warnings: parsed.warnings, from: casePath };
}

/**
 * The revolution axis named by the mesh's saved case formulation, when the
 * caller did not pass one (roadmap item 44 tail): the axisymmetric
 * formulations above each imply their axis in Kratos' own sources (see
 * `formulationRevolveAxis`). `undefined` when there is no case file, the
 * problemtype is not a built-in, or the formulation is not axisymmetric —
 * the caller then keeps its plain reading, never a guessed axis.
 */
export function formulationDefaultRevolve(meshPath: string): "x" | "y" | undefined {
  const read = readState({ meshPath });
  const state = read.state;
  if (!state) return undefined;
  const runtime = BUILTIN_PROBLEMTYPES.find((r) => r.decl.id === state.problemtypeId);
  if (!runtime) return undefined;
  return formulationRevolveAxis(runtime.decl.id, flattenValues(runtime.decl, state));
}
