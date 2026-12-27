import * as path from "node:path";
import { meshStem } from "../parser/meshFormats";
export { parseCaseJson, serializeCase } from "./caseCodec";

// ---- sidecar paths ----------------------------------------------------------
//
// Every per-mesh sidecar is `<dir>/<stem>.<something>` next to the mesh. The
// case path used to be spelled out in three places (the MCP tools, the
// controller and the problem archive); these are the one authority, so a
// fourth sidecar cannot quietly disagree about where it lives.
//
// `node:path` is safe here: the webview imports only `problemtype/types`, never
// this module, so this cannot reach the browser bundle the way it would from
// `parser/operations.ts`.

/**
 * `<dir>/<stem>` for a mesh path — the stem every sidecar name is built on.
 *
 * Uses `meshStem`, not `path.basename(p, path.extname(p))`: the latter yields
 * `case.post` for `case.post.msh`, and the next sidecar would be
 * `case.post.kratoscase.json`. Case files attach to any mesh format, so the
 * helper must be right for every extension, not just `.mdpa`.
 */
function sidecarBase(meshFsPath: string): string {
  const resolved = path.resolve(meshFsPath);
  return path.join(path.dirname(resolved), meshStem(resolved));
}

/** The saved problemtype setup: `<stem>.kratoscase.json`. */
export function caseFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratoscase.json`;
}

/**
 * The saved view state: `<stem>.kratosview.json` (roadmap items 3–4).
 * Today it carries the user `layers` list and the additive `outline`
 * presentation key; item 3 will add camera/field/clip/layout keys alongside. One authority with the case/run
 * paths above so a fifth sidecar cannot quietly disagree about where it lives.
 */
export function viewFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosview.json`;
}

/**
 * The saved post-run monitors: `<stem>.kratosmonitors.json` (roadmap item 8).
 * Keyed by the case's mesh like every other sidecar, so a monitor belongs to
 * its case and switching the active case cannot redirect it.
 */
export function monitorsFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosmonitors.json`;
}

/** The solver-live monitor stream the generated driver appends beside the case. */
export function liveMonitorsFilePath(meshFsPath: string): string {
  return path.join(path.dirname(path.resolve(meshFsPath)), "kkss-live-monitors-v1.jsonl");
}

/** The latest run's status record: `<stem>.kratosrun.json`. */
export function runFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosrun.json`;
}

/**
 * The cooperative-stop sentinel: `<stem>.kratosstop`. Its content is the run id
 * it addresses, so a leftover from an earlier run can never stop a new one.
 */
export function stopFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosstop`;
}

/**
 * The launch context a tracked terminal run's driver reads (roadmap item 70):
 * a fixed name in the case folder because the driver knows neither the mesh
 * stem nor any environment the terminal did not inherit. Written by the
 * launcher before the terminal starts; claimed (read and deleted) by the
 * driver, which then maintains the run sidecar itself. At most one tracked
 * terminal run per folder — the launcher refuses a second — so one file
 * cannot mix two runs up.
 */
export function launchFilePath(caseDir: string): string {
  return path.join(caseDir, ".kratoslaunch.json");
}

/**
 * The rule-defined SubModelParts: `<stem>.kratosrules.json` (roadmap item 66).
 * Each entry keeps the selector beside the part it defines, so a remesh, a
 * refinement or a re-export from CAD can re-derive the membership instead of
 * invalidating it. Same stem rule as every other sidecar.
 */
export function ruleFilePath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosrules.json`;
}

/** Where a detached run tees its output: `<stem>.kratosrun.log`. */
export function runLogPath(meshFsPath: string): string {
  return `${sidecarBase(meshFsPath)}.kratosrun.log`;
}
