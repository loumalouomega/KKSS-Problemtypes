/**
 * Case settings from the conditions a CAD source file states about its Parts
 * (`parts[].stated` in the handoff: a FreeCAD load with its value and
 * direction). Pure. Each result is a suggestion the user applies, never a
 * setting; whatever has no faithful equivalent says why.
 */
import type { JsonValue, ProblemtypeDeclaration } from "./types";

export interface StatedQuantity {
  name: string;
  value: number | string | [number, number, number];
  unit?: string;
}
export interface StatedCondition {
  kind: string;
  values: StatedQuantity[];
  /** The source file's analysis it belongs to, when that file holds several. */
  analysis?: string;
}

export type StatedResult =
  | { conditionId: string; values: Record<string, JsonValue>; note?: string }
  | { reason: string };

/** `dim`: 2 for faces, 1 for edges, 0 for points. `nodeCount`: nodes of the SubModelPart. `lengthUnit`: of the exported mesh. */
export interface StatedTarget {
  dim: number;
  nodeCount: number;
  lengthUnit: string;
}

const same = (unit: string | undefined, ...accepted: string[]): boolean => accepted.includes(unit ?? "");
const tidy = (v: number): number => {
  const r = Number(v.toPrecision(12));
  return Math.abs(r) < 1e-12 ? 0 : r;
};

export function settingsForStated(stated: StatedCondition, target: StatedTarget, decl: ProblemtypeDeclaration): StatedResult {
  // Coupled problemtypes prefix their structural and thermal conditions.
  const has = (...ids: string[]): string | undefined =>
    ids.flatMap((id) => [id, `s_${id}`, `t_${id}`]).find((id) => decl.conditions.some((c) => c.id === id));
  const get = (name: string): StatedQuantity | undefined => stated.values.find((v) => v.name === name);
  const number = (name: string, ...units: string[]): number | undefined => {
    const q = get(name);
    return q && typeof q.value === "number" && same(q.unit, ...units) ? q.value : undefined;
  };
  const vector = (name: string): [number, number, number] | undefined => {
    const v = get(name)?.value;
    return Array.isArray(v) ? [tidy(v[0]), tidy(v[1]), tidy(v[2])] : undefined;
  };
  const none = { reason: `Problemtype "${decl.id}" has no condition for "${stated.kind}".` };
  const formula = stated.values.find((v) => typeof v.value === "string" && v.name !== "acts" && v.name !== "varies in time");
  if (formula) return { reason: `Its ${formula.name} is a formula ("${formula.value}") for another solver. Enter it yourself.` };
  const metres = target.lengthUnit === "m" ? undefined : {
    reason: `The mesh was exported in ${target.lengthUnit || "an unknown unit"}, and this value needs a mesh in metres. Export again in metres, or enter it yourself.`,
  };
  const time = get("varies in time");
  const note = time ? "It varies in time in the source file; only its size is carried." : undefined;
  const done = (conditionId: string, values: Record<string, JsonValue>, more?: string): StatedResult => {
    const notes = [note, more].filter(Boolean).join(" ");
    return { conditionId, values, ...(notes ? { note: notes } : {}) };
  };

  switch (stated.kind) {
    case "fixed support": {
      const id = has("displacement");
      return id ? done(id, { value: [0, 0, 0], constrained: true }) : none;
    }
    case "displacement": {
      const id = has("displacement");
      if (!id) return none;
      const value = ["x", "y", "z"].map((a) => number(`displacement ${a}`, "mm"));
      if (value.every((v) => v === undefined)) return { reason: "It holds rotations only." };
      if (metres && value.some((v) => v)) return metres;
      const turns = stated.values.some((v) => v.name.startsWith("rotation "));
      return done(id, { value: value.map((v) => (v === undefined ? null : tidy(v / 1000))), constrained: true }, turns ? "It also holds rotations, which are not carried." : undefined);
    }
    case "force": {
      const total = number("total force", "N");
      const direction = vector("direction");
      if (total === undefined || !direction || !direction.some((d) => d)) return { reason: "Its force or direction is missing." };
      const id = target.dim >= 2 ? has("surfaceLoad") : target.dim === 1 ? has("lineLoad") : has("pointLoad");
      if (!id) return none;
      if (metres) return metres;
      if (target.dim >= 1) return done(id, { modulus: total, direction, loadMode: "total" });
      if (!target.nodeCount) return { reason: "The mesh has no node on its points." };
      return done(id, { modulus: tidy(total / target.nodeCount), direction }, target.nodeCount > 1 ? `${total} N shared by ${target.nodeCount} points.` : undefined);
    }
    case "pressure": {
      const id = has("surfacePressure");
      const mpa = number("pressure", "MPa");
      if (!id) return none;
      if (mpa === undefined) return { reason: "Its pressure is missing." };
      return metres ?? done(id, { value: tidy(mpa * 1e6 * (get("acts")?.value === "away from the face" ? -1 : 1)) });
    }
    case "temperature": {
      const k = number("temperature", "K");
      // `structural` also has a "temperature", but as an initial value for expansion.
      const id = decl.id === "structural" ? undefined : has("temperature");
      return id && k !== undefined ? done(id, { value: k }) : none;
    }
    case "initial temperature": {
      const k = number("initial temperature", "K");
      const id = has("initialTemperature");
      return id && k !== undefined ? done(id, { value: k }) : none;
    }
    case "heat exchange": {
      const flux = number("heat flux", "W/m²"), film = number("film coefficient", "W/(m²·K)");
      const emissivity = number("radiates with emissivity", ""), ambient = number("ambient temperature", "K");
      if (flux !== undefined) {
        const id = has("faceHeatFlux");
        return id ? metres ?? done(id, { value: flux }) : none;
      }
      const id = has("thermalFace");
      if (!id || ambient === undefined || (film === undefined && emissivity === undefined)) return none;
      return metres ?? done(id, {
        ambientTemperature: ambient,
        ...(film !== undefined ? { addConvection: true, convectionCoefficient: film } : { addRadiation: true, emissivity: emissivity! }),
      });
    }
    case "contact":
      return { reason: "Set the pair up as a contact pair in the form." };
    default:
      return none;
  }
}

/** Tolerant read of `parts[].stated`. */
export function parseStated(raw: unknown): StatedCondition | undefined {
  const r = raw as { kind?: unknown; values?: unknown; analysis?: unknown } | null | undefined;
  if (!r || typeof r !== "object" || typeof r.kind !== "string" || !r.kind.trim()) return undefined;
  const values = (Array.isArray(r.values) ? r.values : []).flatMap((q: { name?: unknown; value?: unknown; unit?: unknown } | null): StatedQuantity[] => {
    const v = q?.value;
    const ok = (typeof v === "number" && Number.isFinite(v)) || typeof v === "string" || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && Number.isFinite(x)));
    return q && typeof q.name === "string" && ok ? [{ name: q.name, value: v as StatedQuantity["value"], ...(typeof q.unit === "string" ? { unit: q.unit } : {}) }] : [];
  });
  return { kind: r.kind.trim(), values, ...(typeof r.analysis === "string" && r.analysis ? { analysis: r.analysis } : {}) };
}

/** E.g. "force: total force 250 N, direction (0, 0, 1)". */
export function statedText(c: StatedCondition): string {
  const show = (v: StatedQuantity): string => {
    const name = v.name.startsWith(c.kind) ? v.name.slice(c.kind.length).trim() : v.name;
    return `${name} ${Array.isArray(v.value) ? `(${v.value.map((x) => Number(x.toPrecision(4))).join(", ")})` : v.value}${v.unit ? ` ${v.unit}` : ""}`.trim();
  };
  return c.values.length ? `${c.kind}: ${c.values.map(show).join(", ")}` : c.kind;
}
