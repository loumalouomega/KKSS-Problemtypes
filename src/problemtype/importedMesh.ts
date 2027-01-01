/**
 * Makes a mesh read from another program's file usable by Kratos.
 *
 * MED, Gmsh, Abaqus and similar files differ from `.mdpa` in three ways that
 * each stop a run: they store faces as cells like any other, where Kratos wants
 * conditions; they carry bookkeeping arrays ("med_num", "gmsh:physical") that
 * are not Kratos variables; and their group names may hold spaces.
 *
 * Pure module: no vscode / DOM / vtk.js imports so it stays Node-testable.
 */

import { EntityBlock, MdpaModel, SubModelPart } from "../parser/types";
import type { CaseState, ProblemtypeDeclaration } from "./types";

/** Topological dimension by VTK cell type; an unknown type is treated as a volume, so it is never touched. */
const DIMENSION = new Map<number, number>([
  [1, 0], [2, 0],
  ...[3, 4, 21, 35].map((t) => [t, 1] as [number, number]),
  ...[5, 6, 7, 8, 9, 22, 23, 28, 30, 34, 36].map((t) => [t, 2] as [number, number]),
]);
const dimensionOf = (b: EntityBlock): number => DIMENSION.get(b.vtkCellType ?? -1) ?? 3;

const flat = (parts: readonly SubModelPart[]): SubModelPart[] => parts.flatMap((p) => [p, ...flat(p.children)]);

/**
 * The case mesh of a foreign file: cells below the mesh's highest dimension
 * become conditions (points only leave their nodes), and fields Kratos cannot
 * name are left out. Cells of a part that has a material and nothing larger
 * stay elements: they are the shells or beams of a mixed model.
 */
export function prepareImportedMesh(model: MdpaModel, decl: ProblemtypeDeclaration, state: CaseState): { model: MdpaModel; warnings: string[] } {
  const warnings: string[] = [];
  const unnamed = model.fields.filter((f) => !/^[A-Z][A-Z0-9_]*$/.test(f.variable));
  let fields = unnamed.length ? model.fields.filter((f) => !unnamed.includes(f)) : model.fields;
  if (unnamed.length) {
    warnings.push(`Left out of the case mesh, because Kratos has no such variables: ${[...new Set(unnamed.map((f) => f.variable))].join(", ")}.`);
  }
  const elements = model.blocks.filter((b) => b.kind === "Elements" && b.count > 0);
  const top = Math.max(0, ...elements.map(dimensionOf));
  // A particle problemtype names its walls itself.
  const low = decl.splitMeshFiles?.length ? [] : elements.filter((b) => dimensionOf(b) < top);

  const dims = new Map<number, number>();
  for (const b of elements) for (const id of b.entityIds) dims.set(id, dimensionOf(b));
  const withMaterial = new Set(state.materials.map((m) => m.smpPath));
  const kept = new Set<number>();
  for (const part of flat(model.subModelParts)) {
    if (!withMaterial.has(part.path)) continue;
    const own = flat([part]).flatMap((p) => [...p.elementIds]);
    const size = own.reduce((d, id) => Math.max(d, dims.get(id) ?? 0), 0);
    for (const id of own) if (dims.get(id) === size) kept.add(id);
  }

  let next = 1;
  for (const b of model.blocks) if (b.kind === "Conditions") for (const id of b.entityIds) next = Math.max(next, id + 1);
  const conditionOf = new Map<number, number>();
  const gone = new Set<number>();
  const blocks: EntityBlock[] = [];
  for (const b of model.blocks) {
    if (!low.includes(b)) { blocks.push(b); continue; }
    const stay: number[] = [];
    const move: number[] = [];
    for (let i = 0; i < b.count; i++) (kept.has(b.entityIds[i]) ? stay : move).push(i);
    const pick = (rows: number[]): EntityBlock => ({
      ...b,
      count: rows.length,
      entityIds: Int32Array.from(rows, (i) => b.entityIds[i]),
      connectivity: Int32Array.from(rows.flatMap((i) => [...b.connectivity.subarray(i * b.stride, (i + 1) * b.stride)])),
      ...(b.propertyIds ? { propertyIds: Int32Array.from(rows, (i) => b.propertyIds![i]) } : {}),
    });
    if (stay.length) blocks.push(pick(stay));
    if (!move.length) continue;
    const moved = pick(move);
    for (const id of moved.entityIds) gone.add(id);
    if (dimensionOf(b) === 0) continue;
    const ids = Int32Array.from(moved.entityIds, (id) => { conditionOf.set(id, next); return next++; });
    blocks.push({ ...moved, kind: "Conditions", entityIds: ids });
  }
  // Most of these files list a group's cells only, and a support needs its nodes.
  const nodeRows = { Elements: new Map<number, Int32Array>(), Conditions: new Map<number, Int32Array>() };
  for (const b of model.blocks) {
    if (b.kind !== "Elements" && b.kind !== "Conditions") continue;
    for (let i = 0; i < b.count; i++) nodeRows[b.kind].set(b.entityIds[i], b.connectivity.subarray(i * b.stride, (i + 1) * b.stride));
  }
  const sorted = (ids: Iterable<number>): Int32Array => Int32Array.from(new Set(ids)).sort();
  const follow = (part: SubModelPart): SubModelPart => {
    const nodes = new Set(part.nodeIds);
    for (const id of part.elementIds) for (const n of nodeRows.Elements.get(id) ?? []) nodes.add(n);
    for (const id of part.conditionIds) for (const n of nodeRows.Conditions.get(id) ?? []) nodes.add(n);
    return {
      ...part,
      children: part.children.map(follow),
      nodeIds: nodes.size === part.nodeIds.length ? part.nodeIds : sorted(nodes),
      elementIds: part.elementIds.filter((id) => !gone.has(id)),
      conditionIds: sorted([...part.conditionIds, ...Array.from(part.elementIds).flatMap((id) => conditionOf.get(id) ?? [])]),
    };
  };
  // Values on the moved cells would be keyed to elements that no longer exist.
  fields = fields.map((f) => {
    if (f.kind !== "Elemental") return f;
    const rows = Array.from(f.ids.keys()).filter((i) => !gone.has(f.ids[i]));
    if (rows.length === f.ids.length) return f;
    return { ...f, ids: Int32Array.from(rows, (i) => f.ids[i]), values: Float64Array.from(rows.flatMap((i) => [...f.values.subarray(i * f.components, (i + 1) * f.components)])) };
  });
  if (conditionOf.size) warnings.push(`${conditionOf.size} face or edge cell(s) of the imported mesh are written as conditions.`);
  return { model: { ...model, blocks, fields, subModelParts: model.subModelParts.map(follow) }, warnings };
}

/** A SubModelPart name as the `.mdpa` writer spells it: Kratos ends a name at the first space. */
export const kratosPartName = (name: string): string => name.trim().replace(/\s+/g, "_");

/**
 * The state with every part path spelled as the written mesh spells it. Any
 * string equal to such a path is one: contact pairs, monitors and partner parts
 * name parts too. Refuses two names that become one.
 */
export function withKratosPartNames<T>(model: MdpaModel, value: T): T {
  const paths = flat(model.subModelParts).map((p) => p.path);
  const spaced = new Map(paths.filter((p) => /\s/.test(p)).map((p) => [p, p.split("/").map(kratosPartName).join("/")]));
  if (spaced.size === 0) return value;
  const seen = new Map<string, string>();
  for (const p of paths) {
    const q = spaced.get(p) ?? p;
    if (seen.has(q)) throw new Error(`The groups "${seen.get(q)}" and "${p}" would both be called "${q}" in Kratos, which allows no spaces. Rename one of them.`);
    seen.set(q, p);
  }
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return spaced.get(v) ?? v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** The model with its parts named as `withKratosPartNames` names them in the state. */
export function renamedParts(model: MdpaModel): MdpaModel {
  if (!flat(model.subModelParts).map((p) => p.path).some((p) => /\s/.test(p))) return model;
  const walk = (p: SubModelPart): SubModelPart => ({ ...p, name: kratosPartName(p.name), path: p.path.split("/").map(kratosPartName).join("/"), children: p.children.map(walk) });
  return { ...model, subModelParts: model.subModelParts.map(walk) };
}
