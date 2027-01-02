/**
 * The weight of the fluid above an outlet, written as a formula.
 *
 * Kratos adds it up from a density at the nodes, which Quasi-static VMS and most of the
 * other elements do not keep, and the run stops. It also reads the gravity one step late.
 * Generate knows the density, the gravity and the outlet, so the pressure becomes a
 * formula of the position: `value + ρ g (hTop + depth below the highest node)`.
 * Problemtypes whose density or gravity changes inside the run keep the setting of Kratos.
 *
 * Pure: no vscode / DOM / fs.
 */
import { subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { MdpaModel } from "../parser/types";
import { asNum } from "./api";
import type { Assignment, CaseState, JsonValue, ProblemtypeDeclaration } from "./types";

/** The problemtypes with one density and one gravity, with the prefix of their fluid fields. */
const PREFIXES: Record<string, string> = { fluid: "", romFluid: "", embeddedFluid: "", fsi: "f_", cosim: "f_" };

const num = (v: number): string => String(Number(v.toPrecision(12)));

/** The density of the fluid, or undefined when it is not one number. */
function densityOf(decl: ProblemtypeDeclaration, state: Pick<CaseState, "assignments" | "materials">, parts: string): number | undefined {
  const bodies = new Set(state.assignments.filter((a) => a.conditionId === parts).map((a) => a.smpPath));
  const found = new Set(state.materials.filter((m) => bodies.has(m.smpPath)).map((m) => {
    const field = decl.materialLaws.find((law) => law.id === m.lawId)?.variables.find((f) => f.id === "DENSITY");
    return asNum(m.values.DENSITY ?? field?.default, Number.NaN);
  }));
  const [density] = found;
  return found.size === 1 && density > 0 ? density : undefined;
}

/** The case with every hydrostatic outlet written as a formula, and what keeps one from it. */
export function writeHydrostaticOutlets(decl: ProblemtypeDeclaration, state: CaseState, values: Record<string, JsonValue>, model: MdpaModel): { state: CaseState; problems: string[] } {
  const prefix = PREFIXES[decl.id.replace(/_py$/, "")];
  const deep = (a: Assignment): boolean => a.conditionId === `${prefix}outlet` && a.values.hydrostatic === true;
  if (prefix === undefined || values[`${prefix}strategy`] === "vectorized" || !state.assignments.some(deep)) return { state, problems: [] };
  const problems: string[] = [];
  const gravity = asNum(values[`${prefix}gravityValue`], 0), towards = values[`${prefix}gravityDirection`];
  const direction = (Array.isArray(towards) ? towards : [0, -1, 0]).map((v) => asNum(v as JsonValue, 0)), length = Math.hypot(...direction);
  const density = densityOf(decl, state, `${prefix}parts`);
  const index = new Map(Array.from(model.nodeIds, (id, i) => [id, 3 * i]));
  const assignments = state.assignments.map((a): Assignment => {
    if (!deep(a)) return a;
    const plain: Assignment = { ...a, values: { ...a.values, hydrostatic: false } };
    if (gravity === 0 || length === 0) return plain;
    const named = `The hydrostatic outlet on "${a.smpPath}"`, value = a.values.value ?? 0;
    if (density === undefined) problems.push(`${named} needs one fluid material with a positive density.`);
    else if (typeof value === "object") problems.push(`${named} takes its pressure from a table or a field, and the weight of the fluid cannot be added to that. Write the pressure as a number or a formula.`);
    else {
      const weight = direction.map((d) => (density * gravity * d) / length);
      let highest = Infinity;
      for (const id of subModelPartNodeIds(model, a.smpPath) ?? []) {
        const at = index.get(id);
        if (at !== undefined) highest = Math.min(highest, weight.reduce((sum, w, axis) => sum + w * model.coords[at + axis], 0));
      }
      const level = density * gravity * asNum(a.values.hTop, 0) - (Number.isFinite(highest) ? highest : 0);
      const terms = weight.flatMap((w, axis) => (w === 0 ? [] : [`(${num(w)})*${"xyz"[axis]}`]));
      plain.values.value = [...(value === 0 || value === "" ? [] : [`(${String(value)})`]), `(${num(level)})`, ...terms].join(" + ");
    }
    return plain;
  });
  return { state: { ...state, assignments }, problems };
}
