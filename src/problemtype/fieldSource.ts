/**
 * Initial conditions from a field, an expression or another mesh (roadmap item 58),
 * generalized to any condition value in item 92.
 *
 * Any scalar/vector3 assignment value may hold, instead of a
 * constant, three things:
 *  - (a) an expression in x, y, z — item 56's evaluator already passes a free
 *    x/y/z/t text through on temporal fields, and every initial value field is
 *    temporal, so this form needs no new code, only a pinning test;
 *  - (b) a nodal field of a result file on the SAME mesh (by node id), or
 *  - (c) a nodal field of a result on a DIFFERENT mesh, sampled pointwise at
 *    this mesh's nodes (the spatial compare's barycentric sampling, not the
 *    mass-preserving conservative remap — a linear field must reproduce
 *    exactly, which the smoothing conservative path does not).
 *
 * The state form is a marker object, like the time-table marker item 56 uses:
 * `{"fieldSource": {"file": "...", "field": "TEMPERATURE", "match": "same"}}`.
 * A vector3 value may hold one marker for the whole vector (the source field
 * must then be a 3-component vector) or a per-component marker; a mix of a
 * marker with constants in one vector is refused — the mesh NodalData the
 * generator writes is a whole field, not a per-component blend.
 *
 * The generator writes the sampled values as NodalData in the case's own
 * input (`<stem>_case.mdpa`, never the user's file) and leaves out the Assign
 * process, which could only write one value to every node. A value that process
 * would have held through the solve is held by the one of `heldField.ts`. Only
 * values Kratos reads at the nodes can come from a field, so a modulus, a speed
 * or a diameter is refused by name. The generator records the source file's hash
 * in the preparation record and never reads the source again at run time.
 *
 * Pure module: no vscode / DOM / fs imports. File loading and sampling live in
 * `fieldSourceResolve.ts` (which owns fs); this file validates the marker and
 * collects the usages a caller must resolve.
 */

import { enabledState } from "./enabled";
import type { Assignment, CaseState, ConditionSpec, FieldSpec, JsonValue, ProblemtypeDeclaration } from "./types";

/** Name of the process that holds a fixed value taken from a field (`heldField.ts`). Here, because the CAD editor cannot load that file. */
export const HELD_FIELD_MODULE = "kkss_held_field";

export type FieldSourceMatch = "same" | "spatial";

export interface FieldSourceSpec {
  /** Result file the field comes from, as stored (relative resolved against the case folder at generate time). */
  file: string;
  /** Nodal variable in the source file (e.g. TEMPERATURE, VELOCITY). */
  field: string;
  /** Component of a vector source when the target is scalar (0-based). Absent = whole field. */
  component?: number;
  /** `same` copies by node id; `spatial` samples at this mesh's nodes. */
  match: FieldSourceMatch;
  /** Refuse when more than this fraction of the part's nodes are uncovered (default 0.05). */
  maxUnmatchedFraction?: number;
}

export interface FieldSourceMarker {
  fieldSource: FieldSourceSpec & { [k: string]: JsonValue };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Whether a value holds a field-source marker (the state form). */
export function isFieldSourceValue(v: JsonValue | undefined): v is JsonValue & { fieldSource: unknown } {
  return isRecord(v) && "fieldSource" in v && isRecord((v as { fieldSource: unknown }).fieldSource);
}

/** Parses a marker into a spec, throwing the refusal naming what is wrong. */
export function parseFieldSource(v: JsonValue, where: string): FieldSourceSpec {
  if (!isFieldSourceValue(v)) throw new Error(`${where}: not a field source.`);
  const raw = (v as { fieldSource: Record<string, unknown> }).fieldSource;
  const file = typeof raw.file === "string" ? raw.file.trim() : "";
  if (!file) throw new Error(`${where}: the field source names no file.`);
  const field = typeof raw.field === "string" ? raw.field.trim() : "";
  if (!field) throw new Error(`${where}: the field source names no field.`);
  const match = raw.match === undefined ? "spatial" : raw.match;
  if (match !== "same" && match !== "spatial") {
    throw new Error(`${where}: match must be "same" or "spatial", not ${JSON.stringify(match)}.`);
  }
  let component: number | undefined;
  if (raw.component !== undefined) {
    const n = Number(raw.component);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${where}: component must be a non-negative integer.`);
    component = n;
  }
  let maxUnmatchedFraction: number | undefined;
  if (raw.maxUnmatchedFraction !== undefined) {
    const n = Number(raw.maxUnmatchedFraction);
    if (!Number.isFinite(n) || n < 0 || n > 1) {
      throw new Error(`${where}: maxUnmatchedFraction must be between 0 and 1.`);
    }
    maxUnmatchedFraction = n;
  }
  return { file, field, ...(component !== undefined ? { component } : {}), match, ...(maxUnmatchedFraction !== undefined ? { maxUnmatchedFraction } : {}) };
}

/** One initial value that must be sampled from a source file. */
export interface FieldSourceUse {
  conditionId: string;
  smpPath: string;
  /** Assignment field id holding the marker ("value", or "value[x/y/z]" for per-component). */
  fieldId: string;
  /** Index inside a vector3 array for a per-component marker; undefined for a whole value. */
  componentIndex?: number;
  /** Kratos variable the sampled values are written as (NodalData block). */
  targetVariable: string;
  /** Width the target value needs (1 scalar, 3 vector). */
  targetComponents: number;
  /** The case holds these values through the solve, so every node needs one. */
  held: boolean;
  /** The values start the solution instead of acting on it. */
  initial: boolean;
  spec: FieldSourceSpec;
  where: string;
}

function targetOf(cond: ConditionSpec): { variable: string } | undefined {
  const params = (cond.processTemplate as { Parameters?: Record<string, unknown> } | undefined)?.Parameters;
  const name = params?.variable_name;
  return typeof name === "string" && name ? { variable: name } : undefined;
}

/** Processes whose value Kratos reads at the nodes, with the kind of value each takes. */
const NODAL_VALUE: Record<string, FieldSpec["type"]> = {
  assign_scalar_variable_process: "number",
  assign_vector_variable_process: "vector3",
  // Surface pressures: the condition adds the pressure stored at its nodes.
  assign_scalar_variable_to_conditions_process: "number",
};

/** The field of a condition that may come from a nodal field; undefined when none can. */
export function fieldSourceField(cond: ConditionSpec): FieldSpec | undefined {
  const module = (cond.processTemplate as { python_module?: string } | undefined)?.python_module;
  const type = module === undefined ? undefined : NODAL_VALUE[module];
  return type && targetOf(cond) ? cond.fields.find((f) => f.id === "value" && f.type === type) : undefined;
}

/** What the template says about a parameter, with the assignment's own value for a `$field:`. */
function templateParameter(cond: ConditionSpec, values: Record<string, JsonValue>, name: string): JsonValue | undefined {
  const v = (cond.processTemplate as { Parameters?: Record<string, JsonValue> } | undefined)?.Parameters?.[name];
  if (typeof v !== "string" || !v.startsWith("$field:")) return v;
  const id = v.slice("$field:".length);
  return values[id] ?? cond.fields.find((f) => f.id === id)?.default;
}

/** True when the interval is the first instant only, as it is for initial conditions. */
const startsOnly = (interval: JsonValue | undefined): boolean => Array.isArray(interval) && interval[0] === interval[1];

/**
 * Whether the Assign process would hold the value through the solve: one flag,
 * or one per component of a vector. Kratos holds unless told not to.
 */
export function fieldSourceHold(cond: ConditionSpec, values: Record<string, JsonValue>): boolean | boolean[] {
  const module = (cond.processTemplate as { python_module?: string } | undefined)?.python_module;
  const vector = module === "assign_vector_variable_process";
  if ((!vector && module !== "assign_scalar_variable_process") || startsOnly(templateParameter(cond, values, "interval"))) return false;
  const c = templateParameter(cond, values, "constrained");
  if (!vector) return c !== false;
  return [0, 1, 2].map((i) => (Array.isArray(c) ? c[i] : c) !== false);
}

/**
 * Collects every field-source marker on assignments.
 * Refusals name the card: a whole-vector marker mixed with constants, or a
 * value Kratos does not read at the nodes. Malformed markers throw the same way
 * Generate refuses.
 */
export function collectFieldSources(decl: ProblemtypeDeclaration, state: CaseState): FieldSourceUse[] {
  const out: FieldSourceUse[] = [];
  const byId = new Map(decl.conditions.map((c) => [c.id, c]));
  for (const a of enabledState(state).assignments) {
    const cond = byId.get(a.conditionId);
    if (!cond) continue;
    const target = targetOf(cond);
    const valueField = fieldSourceField(cond);
    const usesMarker = (v: JsonValue | undefined): boolean => isFieldSourceValue(v) || (Array.isArray(v) && v.some((c) => isFieldSourceValue(c)));
    for (const f of cond.fields) {
      if (f !== valueField && usesMarker(a.values[f.id])) {
        throw new Error(`${cond.label} on ${a.smpPath}: ${f.label} is one value for the whole part, so it cannot come from a field.`);
      }
    }
    if (!target || !valueField) continue;
    const raw = a.values[valueField.id];
    const held = [fieldSourceHold(cond, a.values)].flat().some(Boolean);
    const initial = cond.category === "initial" || startsOnly(templateParameter(cond, a.values, "interval"));
    if (valueField.type === "vector3" && Array.isArray(raw)) {
      const markers = (raw as JsonValue[]).map((c, i) => (usesMarker(c) ? i : -1)).filter((i) => i >= 0);
      if (markers.length === 0) continue;
      if (markers.length < (raw as JsonValue[]).length) {
        throw new Error(
          `${cond.label} on ${a.smpPath}: a vector condition takes one field source for the whole vector, not a mix of field sources and constants.`
        );
      }
      for (const i of markers) {
        const where = `${cond.label} on ${a.smpPath}: ${valueField.label}[${"xyz"[i] ?? i}]`;
        out.push({
          conditionId: a.conditionId,
          smpPath: a.smpPath,
          fieldId: valueField.id,
          componentIndex: i,
          targetVariable: target.variable,
          targetComponents: 3,
          held,
          initial,
          spec: parseFieldSource((raw as JsonValue[])[i], where),
          where,
        });
      }
      continue;
    }
    if (!usesMarker(raw as JsonValue | undefined)) continue;
    const comps = valueField.type === "vector3" ? 3 : 1;
    const where = `${cond.label} on ${a.smpPath}: ${valueField.label}`;
    out.push({
      conditionId: a.conditionId,
      smpPath: a.smpPath,
      fieldId: valueField.id,
      targetVariable: target.variable,
      targetComponents: comps,
      held,
      initial,
      spec: parseFieldSource(raw as JsonValue, where),
      where,
    });
  }
  return out;
}

/** Whether an assignment's value is (wholly or partly) a field source. */
export function isFieldSourcedAssignment(cond: ConditionSpec, values: Record<string, JsonValue>): boolean {
  const vf = fieldSourceField(cond);
  if (!vf) return false;
  const raw = values[vf.id];
  if (isFieldSourceValue(raw as JsonValue | undefined)) return true;
  return Array.isArray(raw) && (raw as JsonValue[]).some((c) => isFieldSourceValue(c));
}
