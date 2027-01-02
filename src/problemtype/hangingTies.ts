/**
 * Meshes with hanging nodes in a case.
 *
 * Refining part of a hexahedral or quadrilateral mesh leaves nodes on the edges
 * and faces of unsplit neighbours, tied to the corners there (the mesh's
 * `HangingNodes` part, see parser/refineTied.ts). Kratos takes such ties as
 * linear constraints, but only some of its solvers treat them right. Those listed
 * here reproduced a linear displacement or temperature on a partly refined block
 * with Kratos 10.4.3 (`verify-structural` and `verify-thermal`, item `hanging`).
 * Every other case type is refused rather than trusted.
 *
 * The mesh does not know what it will be used for, so its ties may name other
 * variables. The case mesh ties what the case solves for.
 *
 * Pure module: no vscode / DOM imports. The input model is never mutated.
 */
import { HANGING_PART, expandConstraintVariables, writeHangingNodes, type HangingNode } from "../parser/hangingNodes";
import { knownTies } from "../parser/refineTied";
import type { MdpaModel } from "../parser/types";
import { EXPLICIT_TIES } from "./tiedNodes";
import type { CaseState, JsonValue } from "./types";

/** Solids whose ties were checked. Their extra unknowns, such as the volumetric strain, need no continuity. */
const TIED_SOLIDS = new Set([
  "SmallDisplacementElement",
  "SmallDisplacementBbarElement",
  "SmallDisplacementMixedVolumetricStrainElement",
  "SmallDisplacementMixedStrainElement",
  "TotalLagrangianElement",
  "AxisymSmallDisplacementElement",
]);

/** How many nodes the mesh's `HangingNodes` part ties. */
export function hangingCount(model: MdpaModel): number {
  const own = new Set(model.subModelParts.find((p) => p.path === HANGING_PART)?.constraintIds ?? []);
  if (own.size === 0) return 0;
  const nodes = new Set<number>();
  for (const block of model.constraints ?? []) for (const row of block.rows) if (row.kind === "linear" && own.has(row.id)) row.slaveIds.forEach((id) => nodes.add(id));
  return nodes.size;
}

/** The hanging nodes as `writeHangingNodes` takes them. */
export function hangingNodes(model: MdpaModel): HangingNode[] {
  if (hangingCount(model) === 0) return [];
  const { middle, other } = knownTies(model);
  return [...middle, ...other].sort((a, b) => a.node - b.node).map((t) => ({ ...t, on: t.masters.length === 2 ? "edge" : "face" }));
}

interface CaseOfMesh {
  id: string;
  name: string;
  values: Record<string, JsonValue>;
  state: Pick<CaseState, "assignments" | "contact" | "parallel">;
}

/** Why this case cannot use hanging nodes, or the variable to tie. */
function tiedVariable({ id, name, values, state }: CaseOfMesh): { variable: string } | { reason: string } {
  const base = id.replace(/_py$/, "");
  if (state.parallel?.type === "mpi") return { reason: "MPI runs cannot use ties. Use threads instead." };
  if (base === "structural") {
    const element = String(values.elementBase ?? "");
    if (values.solverType === "dynamic" && values.timeIntegration === "explicit") return { reason: EXPLICIT_TIES };
    if (!["static", "dynamic", "eigen_value"].includes(String(values.solverType))) return { reason: "Only static, implicit dynamic and eigenvalue analyses were checked with them." };
    if (!TIED_SOLIDS.has(element)) return { reason: `The formulation "${element}" was not checked with them. Shells, beams and the remaining solid formulations need a mesh without hanging nodes.` };
    if (state.contact && state.contact.pairs.length > 0) return { reason: "Contact was not checked with them." };
    if (state.assignments.some((a) => a.conditionId === "restsOn")) return { reason: "A support that only pushes was not checked with them." };
    return { variable: "DISPLACEMENT" };
  }
  if (base === "convectionDiffusion") {
    if (state.assignments.some((a) => a.conditionId === "contactResistance")) return { reason: "A contact resistance was not checked with them." };
    return { variable: "TEMPERATURE" };
  }
  return { reason: `${name} was not checked with them.` };
}

/** The mesh with its hanging nodes tied in the unknowns of the case. Throws when the case type is not proven. */
export function tieHangingNodes(model: MdpaModel, of: CaseOfMesh): MdpaModel {
  const nodes = hangingNodes(model);
  if (nodes.length === 0) return model;
  const use = tiedVariable(of);
  if ("reason" in use) {
    throw new Error(
      `The mesh has ${nodes.length} hanging node(s), from refining only a part of it, so no case files were written. ${use.reason} ` +
        `Refine the whole mesh, or run Simplexify before refining a part.`
    );
  }
  const variables = expandConstraintVariables(model, [use.variable]);
  const tied = knownTies(model).variables;
  if (tied.length === variables.length && variables.every((v) => tied.includes(v))) return model;
  return writeHangingNodes(model, nodes, variables).model;
}
