/**
 * Pressure on the edges of a 2D body.
 *
 * Kratos' line condition treats `POSITIVE_FACE_PRESSURE` unlike its surface
 * condition (measured on 10.4.3). A positive value pulls on an edge that runs
 * the way its element does, where an outward 3D face is pushed. And it is a
 * force per length of edge, so the thickness of the body is left out. Here a
 * positive pressure pushes on the body, and the value is in Pa, as in 3D.
 *
 * Pure module (no vscode/DOM/fs).
 */
import { findSubModelPart } from "../parser/subModelPartExtract";
import { cellCategory, cornerCount } from "../parser/writers/writerCommon";
import type { MdpaModel, SubModelPart } from "../parser/types";
import type { Assignment, ConditionSpec, JsonObject, MaterialAssignment, MaterialLawSpec } from "./types";

const isPressure = (c: ConditionSpec): boolean =>
  (c.processTemplate as { Parameters?: JsonObject } | undefined)?.Parameters?.variable_name === "POSITIVE_FACE_PRESSURE";

/** The parts that carry a pressure. */
export function pressureParts(conditions: ConditionSpec[], assignments: Pick<Assignment, "conditionId" | "smpPath">[]): string[] {
  const ids = new Set(conditions.filter(isPressure).map((c) => c.id));
  return [...new Set(assignments.filter((a) => ids.has(a.conditionId)).map((a) => a.smpPath))];
}

/** Ids of a part and everything below it. */
function idsOf(part: SubModelPart | undefined, kind: "elementIds" | "conditionIds", into = new Set<number>()): Set<number> {
  if (part) {
    for (const id of part[kind]) into.add(id);
    for (const child of part.children) idsOf(child, kind, into);
  }
  return into;
}

interface Side { element: number; from: number }

/** The plane elements on each edge, by its two end nodes, with the node each starts from. */
function elementSides(model: MdpaModel): (a: number, b: number) => Side[] {
  const sides = new Map<string, Side[]>();
  const key = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const block of model.blocks) {
    if (block.kind !== "Elements" || cellCategory(block.vtkCellType) !== "surface") continue;
    const corners = cornerCount(block.vtkCellType!);
    for (let c = 0; c < block.count; c++) {
      for (let i = 0; i < corners; i++) {
        const [a, b] = [block.connectivity[c * block.stride + i], block.connectivity[c * block.stride + ((i + 1) % corners)]];
        const side = { element: block.entityIds[c], from: a };
        const list = sides.get(key(a, b));
        if (list) list.push(side);
        else sides.set(key(a, b), [side]);
      }
    }
  }
  return (a, b) => sides.get(key(a, b)) ?? [];
}

const eachEdge = (model: MdpaModel, ids: Set<number>, visit: (block: number, at: number, a: number, b: number) => void): void => {
  model.blocks.forEach((block, index) => {
    if (block.kind !== "Conditions" || cellCategory(block.vtkCellType) !== "line") return;
    for (let c = 0; c < block.count; c++) {
      if (ids.has(block.entityIds[c])) visit(index, c * block.stride, block.connectivity[c * block.stride], block.connectivity[c * block.stride + 1]);
    }
  });
};

/**
 * Turns the edges under a pressure against their element, so a positive value
 * pushes on it. Contact reads the direction of its edges too, so those stay.
 */
export function orientPressureEdges(model: MdpaModel, paths: string[], contactPaths: string[] = []): { model: MdpaModel; turned: number; inside: number; touching: number } {
  const ids = new Set<number>();
  for (const path of paths) idsOf(findSubModelPart(model, path), "conditionIds", ids);
  const contact = new Set<number>();
  for (const path of contactPaths) idsOf(findSubModelPart(model, path), "conditionIds", contact);
  const all = ids.size;
  for (const id of contact) ids.delete(id);
  const touching = all - ids.size;
  if (ids.size === 0) return { model, turned: 0, inside: 0, touching };
  const sidesOf = elementSides(model);
  const changed = new Map<number, Int32Array>();
  let turned = 0, inside = 0;
  eachEdge(model, ids, (block, at, a, b) => {
    const sides = sidesOf(a, b);
    if (sides.length > 1) inside++;
    if (sides.length !== 1 || sides[0].from !== a) return;
    const nodes = changed.get(block) ?? Int32Array.from(model.blocks[block].connectivity);
    // A mid-side node, when there is one, comes third and keeps its place.
    nodes[at] = b;
    nodes[at + 1] = a;
    changed.set(block, nodes);
    turned++;
  });
  if (turned === 0) return { model, turned, inside, touching };
  return { model: { ...model, blocks: model.blocks.map((b, i) => (changed.has(i) ? { ...b, connectivity: changed.get(i)! } : b)) }, turned, inside, touching };
}

/** Under each part that carries a pressure, the parts whose material is behind its edges. */
export function pressureBodies(model: MdpaModel, paths: string[], materials: Pick<MaterialAssignment, "smpPath">[]): Record<string, string[]> {
  const bodyOf = new Map<number, string>();
  for (const { smpPath } of materials) {
    for (const id of idsOf(findSubModelPart(model, smpPath), "elementIds")) bodyOf.set(id, smpPath);
  }
  const sidesOf = elementSides(model);
  return Object.fromEntries(paths.map((path) => {
    const bodies = new Set<string>();
    eachEdge(model, idsOf(findSubModelPart(model, path), "conditionIds"), (_block, _at, a, b) => {
      for (const side of sidesOf(a, b)) {
        const body = bodyOf.get(side.element);
        if (body !== undefined) bodies.add(body);
      }
    });
    return [path, [...bodies]];
  }));
}

/** The thickness of the bodies under a pressure. Axisymmetric and 3D laws have none, which counts as 1. */
export function pressureThickness(where: string, bodies: string[], laws: MaterialLawSpec[], materials: MaterialAssignment[]): number {
  const found = new Set(bodies.map((body) => {
    const material = materials.filter((m) => m.smpPath === body).pop();
    const field = laws.find((l) => l.id === material?.lawId)?.variables.find((v) => v.id === "THICKNESS");
    return field ? Number(material!.values.THICKNESS ?? field.default ?? 1) : 1;
  }));
  if (found.size > 1) {
    throw new Error(`${where}: its edges belong to bodies of different thickness (${[...found].sort((x, y) => x - y).join(", ")} m). Put the edges of each body in a part of their own.`);
  }
  return [...found][0] ?? 1;
}

/**
 * The process with its pressure as a force per length of edge. `written` keeps
 * the two factors apart in the text, for parameter studies, which find the
 * values they vary in the document.
 */
export function applyPressureThickness(process: JsonObject, thickness: number, written: boolean): JsonObject {
  if (thickness === 1 && !written) return process;
  const params = process.Parameters as JsonObject;
  const value = params.value;
  const scaled = typeof value !== "number" ? `(${String(value)})*${thickness}` : written ? `${value}*${thickness}` : value * thickness;
  return { ...process, Parameters: { ...params, value: scaled } };
}
