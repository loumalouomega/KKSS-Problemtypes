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
 * Pure module: no vscode / DOM imports. The input model is never mutated.
 */

import type { EntityBlock, EntityKind, FieldData, MdpaModel, SubModelPart } from "../parser/types";
import { VtkCellType as C } from "../parser/geometryMap";

const FACES: Partial<Record<number, number[][]>> = {
  [C.HEXAHEDRON]: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
  [C.WEDGE]: [[0, 2, 1], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]],
  [C.PYRAMID]: [[0, 3, 2, 1], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]],
};

/** A polygon as triangles that all start at its lowest-numbered node, same orientation. */
function fan(face: number[]): number[][] {
  const at = face.indexOf(Math.min(...face));
  const turned = [...face.slice(at), ...face.slice(0, at)];
  return turned.slice(1, -1).map((id, k) => [turned[0], id, turned[k + 2]]);
}

/** The simplices of one cell, or undefined when its shape stays as it is. */
function cut(type: number | undefined, row: number[]): number[][] | undefined {
  if (type === C.QUAD) return fan(row);
  const faces = type === undefined ? undefined : FACES[type];
  if (!faces) return undefined;
  const apex = Math.min(...row);
  // Faces are listed with outward normals, so the reversed base makes a positive tetrahedron.
  return faces
    .map((face) => face.map((k) => row[k]))
    .filter((face) => !face.includes(apex))
    .flatMap(fan)
    .map(([a, b, c]) => [a, c, b, apex]);
}

const KIND_OF: Record<Exclude<FieldData["kind"], "Nodal">, EntityKind> = { Elemental: "Elements", Conditional: "Conditions" };

export function splitToSimplices(model: MdpaModel): { model: MdpaModel; cells: number } {
  const children: Record<EntityKind, Map<number, number[]>> = { Elements: new Map(), Conditions: new Map(), Geometries: new Map() };
  let nextId = 0;
  for (const block of model.blocks) for (const id of block.entityIds) nextId = Math.max(nextId, id);
  let cells = 0;
  const blocks = model.blocks.map((block): EntityBlock => {
    if (block.vtkCellType !== C.QUAD && !FACES[block.vtkCellType as number]) return block;
    const rows: number[][] = [];
    const ids: number[] = [];
    const properties: number[] = [];
    for (let c = 0; c < block.count; c++) {
      const own: number[] = [];
      for (const simplex of cut(block.vtkCellType, Array.from(block.connectivity.subarray(c * block.stride, (c + 1) * block.stride)))!) {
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
  return { model: { ...model, blocks, fields, subModelParts: model.subModelParts.map(part) }, cells };
}
