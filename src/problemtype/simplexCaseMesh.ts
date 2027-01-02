/**
 * Triangles and tetrahedra for solvers that cannot use the other shapes.
 *
 * The 4-node and 8-node elements of the pinned ConvectionDiffusionApplication
 * integrate at a single point. Their stiffness has rank 2 of 3 and 3 of 7, so
 * checkerboard temperatures cost nothing: a steady case is singular, and Kratos
 * can still report it as finished with values of any size. Wedges and pyramids
 * have no diffusion element at all.
 *
 * Every cell is cut into cones from its lowest-numbered node over the faces that
 * do not touch it, and every face along the diagonal at its own lowest-numbered
 * node. Two neighbours therefore cut a shared face the same way, and so does a
 * boundary condition lying on it.
 *
 * Hanging nodes count as the highest. A coarse face is then cut along the same
 * diagonal as the four small faces on it, and the node in its middle is tied to
 * the two ends of that diagonal instead of the four corners, so both sides of the
 * border still have the same field.
 *
 * Pure module: no vscode / DOM imports. The input model is never mutated.
 */

import type { EntityBlock, EntityKind, FieldData, MdpaModel, SubModelPart } from "../parser/types";
import { VtkCellType as C } from "../parser/geometryMap";
import { writeHangingNodes, type HangingNode } from "../parser/hangingNodes";
import { knownTies, keyOf } from "../parser/refineTied";
import { findSubModelPart } from "../parser/subModelPartExtract";
import { hangingNodes } from "./hangingTies";

const FACES: Partial<Record<number, number[][]>> = {
  [C.HEXAHEDRON]: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
  [C.WEDGE]: [[0, 2, 1], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]],
  [C.PYRAMID]: [[0, 3, 2, 1], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]],
};

const SIDES = (type: number | undefined): number[][] => (type === C.QUAD ? [[0, 1, 2, 3]] : (type !== undefined && FACES[type]) || []);

type Rank = (id: number) => number;
const lowest = (ids: number[], rank: Rank): number => ids.reduce((a, b) => (rank(b) < rank(a) ? b : a), ids[0]);

/** A polygon turned so that it starts at its lowest-ranked node. */
function turn(face: number[], rank: Rank): number[] {
  const at = face.indexOf(lowest(face, rank));
  return [...face.slice(at), ...face.slice(0, at)];
}

/** A polygon as triangles that all start at its lowest-ranked node, same orientation. */
function fan(face: number[], rank: Rank): number[][] {
  const turned = turn(face, rank);
  return turned.slice(1, -1).map((id, k) => [turned[0], id, turned[k + 2]]);
}

/** The simplices of one cell, or undefined when its shape stays as it is. */
function cut(type: number | undefined, row: number[], rank: Rank): number[][] | undefined {
  if (type === C.QUAD) return fan(row, rank);
  const faces = type === undefined ? undefined : FACES[type];
  if (!faces) return undefined;
  const apex = lowest(row, rank);
  // Faces are listed with outward normals, so the reversed base makes a positive tetrahedron.
  return faces
    .map((face) => face.map((k) => row[k]))
    .filter((face) => !face.includes(apex))
    .flatMap((face) => fan(face, rank))
    .map(([a, b, c]) => [a, c, b, apex]);
}

/** Ties on a cut face, in the corners of the triangle the node lies on. */
function tiesOnCutFaces(model: MdpaModel, nodes: HangingNode[], rank: Rank): HangingNode[] {
  const wanted = new Map<string, number[] | undefined>(nodes.filter((n) => n.masters.length === 4).map((n) => [keyOf(n.masters), undefined]));
  const among = new Set(nodes.flatMap((n) => (n.masters.length === 4 ? n.masters : [])));
  if (wanted.size === 0) return nodes;
  for (const block of model.blocks) {
    const sides = SIDES(block.vtkCellType).filter((f) => f.length === 4);
    for (let c = 0; sides.length > 0 && c < block.count; c++) {
      for (const side of sides) {
        const face = side.map((k) => block.connectivity[c * block.stride + k]);
        if (!face.every((id) => among.has(id))) continue;
        const key = keyOf(face);
        if (wanted.has(key)) wanted.set(key, turn(face, rank));
      }
    }
  }
  return nodes.map((n) => {
    const face = wanted.get(keyOf(n.masters));
    if (!face) return n;
    const weight = (id: number): number => n.weights[n.masters.indexOf(id)];
    // Where the node lies on the face, from its bilinear weights; the cut runs from face[0] to face[2].
    const u = weight(face[1]) + weight(face[2]);
    const v = weight(face[2]) + weight(face[3]);
    const side = u >= v ? { id: face[1], w: u - v } : { id: face[3], w: v - u };
    const parts = [{ id: face[0], w: 1 - Math.max(u, v) }, side, { id: face[2], w: Math.min(u, v) }].filter((p) => p.w > 1e-9).sort((a, b) => a.id - b.id);
    return { ...n, masters: parts.map((p) => p.id), weights: parts.map((p) => p.w) };
  });
}

const KIND_OF: Record<Exclude<FieldData["kind"], "Nodal">, EntityKind> = { Elemental: "Elements", Conditional: "Conditions" };

/** The rows of a block for which `keep` holds. */
function rowsOf(block: EntityBlock, keep: (id: number) => boolean): EntityBlock {
  const at = Array.from(block.entityIds.keys()).filter((c) => keep(block.entityIds[c]));
  return {
    ...block,
    count: at.length,
    entityIds: Int32Array.from(at, (c) => block.entityIds[c]),
    ...(block.propertyIds ? { propertyIds: Int32Array.from(at, (c) => block.propertyIds![c]) } : {}),
    connectivity: Int32Array.from(at.flatMap((c) => Array.from(block.connectivity.subarray(c * block.stride, (c + 1) * block.stride)))),
  };
}

/** The faces of `paths` with four nodes as triangles. The cells and all other faces stay. */
export function splitFacesOf(model: MdpaModel, paths: readonly string[]): MdpaModel {
  const own = new Set(paths.flatMap((path) => Array.from(findSubModelPart(model, path)?.conditionIds ?? [])));
  const cutting = new Set<EntityBlock>();
  const blocks = model.blocks.flatMap((block) => {
    if (block.kind !== "Conditions" || block.vtkCellType !== C.QUAD || !block.entityIds.some((id) => own.has(id))) return [block];
    const [faces, rest] = [rowsOf(block, (id) => own.has(id)), rowsOf(block, (id) => !own.has(id))];
    cutting.add(faces);
    return rest.count > 0 ? [faces, rest] : [faces];
  });
  return splitToSimplices({ ...model, blocks }, (block) => cutting.has(block)).model;
}

/** Cuts the cells and faces of every block, or of those that `chosen` names. */
export function splitToSimplices(model: MdpaModel, chosen: (block: EntityBlock) => boolean = () => true): { model: MdpaModel; cells: number } {
  const children: Record<EntityKind, Map<number, number[]>> = { Elements: new Map(), Conditions: new Map(), Geometries: new Map() };
  let nextId = 0;
  for (const block of model.blocks) for (const id of block.entityIds) nextId = Math.max(nextId, id);
  let cells = 0;
  const hanging = hangingNodes(model);
  const top = model.nodeIds.reduce((a, b) => Math.max(a, b), 0);
  const slaves = new Set(hanging.map((n) => n.node));
  const rank: Rank = slaves.size > 0 ? (id) => (slaves.has(id) ? id + top : id) : (id) => id;
  const blocks = model.blocks.map((block): EntityBlock => {
    if (!chosen(block) || (block.vtkCellType !== C.QUAD && !FACES[block.vtkCellType as number])) return block;
    const rows: number[][] = [];
    const ids: number[] = [];
    const properties: number[] = [];
    for (let c = 0; c < block.count; c++) {
      const own: number[] = [];
      for (const simplex of cut(block.vtkCellType, Array.from(block.connectivity.subarray(c * block.stride, (c + 1) * block.stride)), rank)!) {
        const id = own.length === 0 ? block.entityIds[c] : ++nextId;
        own.push(id);
        ids.push(id);
        rows.push(simplex);
        if (block.propertyIds) properties.push(block.propertyIds[c]);
      }
      children[block.kind].set(block.entityIds[c], own);
      if (block.kind === "Elements") cells++;
    }
    const stride = block.vtkCellType === C.QUAD ? 3 : 4;
    return {
      ...block,
      name: block.name.replace(/\d+N$/, `${stride}N`),
      vtkCellType: stride === 3 ? C.TRIANGLE : C.TETRA,
      count: rows.length,
      stride,
      entityIds: Int32Array.from(ids),
      ...(block.propertyIds ? { propertyIds: Int32Array.from(properties) } : {}),
      connectivity: Int32Array.from(rows.flat()),
    };
  });
  if (Object.values(children).every((map) => map.size === 0)) return { model, cells: 0 };

  const replace = (ids: Int32Array, kind: EntityKind): Int32Array => Int32Array.from(Array.from(ids).flatMap((id) => children[kind].get(id) ?? [id]));
  const part = (p: SubModelPart): SubModelPart => ({
    ...p,
    elementIds: replace(p.elementIds, "Elements"),
    conditionIds: replace(p.conditionIds, "Conditions"),
    geometryIds: replace(p.geometryIds, "Geometries"),
    children: p.children.map(part),
  });
  const fields = model.fields.map((field): FieldData => {
    if (field.kind === "Nodal") return field;
    const own = children[KIND_OF[field.kind]];
    const rows = Array.from(field.ids).flatMap((id, i) => (own.get(id) ?? [id]).map((child) => ({ child, i })));
    const n = field.components;
    return {
      ...field,
      ids: Int32Array.from(rows.map((r) => r.child)),
      values: Float64Array.from(rows.flatMap((r) => Array.from(field.values.subarray(r.i * n, (r.i + 1) * n)))),
      ...(field.fixed ? { fixed: Uint8Array.from(rows.map((r) => field.fixed![r.i])) } : {}),
    };
  });
  const split = { ...model, blocks, fields, subModelParts: model.subModelParts.map(part) };
  const tied = tiesOnCutFaces(model, hanging, rank);
  return { model: tied === hanging ? split : writeHangingNodes(split, tied, knownTies(model).variables).model, cells };
}
