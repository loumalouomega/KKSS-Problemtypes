/**
 * Own nodes for each material where two materials meet.
 *
 * Every element of the pinned ConvectionDiffusionApplication reads the density,
 * conductivity and specific heat at its nodes, and the solver writes each
 * material onto the nodes of its part. A node shared by two materials therefore
 * holds the values of whichever came last, and one layer of elements beside the
 * interface computes with a mixture. Here the interface nodes are repeated once
 * per material and tied by TEMPERATURE equality constraints, so the temperature
 * stays continuous and every element sees its own material.
 *
 * Pure module: no vscode / DOM imports. The input model is never mutated.
 */

import type { ConstraintBlock, ConstraintRow } from "../parser/constraintsParser";
import type { EntityBlock, MdpaModel, SubModelPart } from "../parser/types";
import { collectIds, findSubModelPart, type IdSets } from "../parser/subModelPartExtract";

export interface MaterialInterfaceRequest {
  /** Parts that carry a material, in assignment order, with a key per distinct set of values. */
  materials: { smpPath: string; key: string }[];
  /** Parts that hold nodal values fixed. Their own nodes stay the masters of the ties. */
  fixedPaths: string[];
}

const idsOf = (part: SubModelPart): IdSets => {
  const sets: IdSets = { elements: new Set(), conditions: new Set(), geometries: new Set(), nodes: new Set() };
  collectIds(part, sets);
  return sets;
};

const rowNodes = (block: EntityBlock, row: number): number[] =>
  Array.from(block.connectivity.subarray(row * block.stride, (row + 1) * block.stride));

export function splitMaterialInterfaces(model: MdpaModel, request: MaterialInterfaceRequest): { model: MdpaModel; nodes: number } {
  const unchanged = { model, nodes: 0 };
  if (new Set(request.materials.map((m) => m.key)).size < 2) return unchanged;

  // The material of each element: like Kratos, a later assignment replaces an earlier one.
  const materialOf = new Map<number, string>();
  for (const { smpPath, key } of request.materials) {
    const part = findSubModelPart(model, smpPath);
    if (part) for (const id of idsOf(part).elements) materialOf.set(id, key);
  }
  const fixedElements = new Set<number>();
  for (const smpPath of request.fixedPaths) {
    const part = findSubModelPart(model, smpPath);
    if (part) for (const id of idsOf(part).elements) fixedElements.add(id);
  }

  // Materials around each node, and which of them a fixed body holds.
  const around = new Map<number, Set<string>>();
  const held = new Map<number, Set<string>>();
  const note = (map: Map<number, Set<string>>, node: number, key: string): void => {
    const keys = map.get(node);
    if (keys) keys.add(key);
    else map.set(node, new Set([key]));
  };
  for (const block of model.blocks) {
    if (block.kind !== "Elements") continue;
    for (let c = 0; c < block.count; c++) {
      const key = materialOf.get(block.entityIds[c]);
      if (key === undefined) continue;
      for (const id of rowNodes(block, c)) {
        note(around, id, key);
        if (fixedElements.has(block.entityIds[c])) note(held, id, key);
      }
    }
  }
  // Kratos does not chain constraints, so the copies of a node that already
  // follows others (a hanging node) follow the same ones.
  const following = new Set<number>();
  for (const block of model.constraints ?? []) for (const row of block.rows) if (row.kind === "linear") row.slaveIds.forEach((id) => following.add(id));

  let nextNode = model.nodeIds.reduce((a, b) => Math.max(a, b), 0);
  /** Original node, then material, to the node that material uses. */
  const copies = new Map<number, Map<string, number>>();
  const originalOf: number[] = [];
  const newIds: number[] = [];
  for (const [node, keys] of around) {
    if (keys.size < 2) continue;
    // Code-unit order, not the locale's: it decides which material keeps the node.
    const order = [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const master = order.find((key) => held.get(node)?.has(key)) ?? order[0];
    const own = new Map<string, number>([[master, node]]);
    for (const key of order) {
      if (key === master) continue;
      own.set(key, ++nextNode);
      newIds.push(nextNode);
      originalOf.push(node);
    }
    copies.set(node, own);
  }
  if (copies.size === 0) return unchanged;

  // Elements take their material's node. Everything else (boundary conditions,
  // geometries) follows the element it lies on.
  const touching = new Map<number, { key: string; nodes: Set<number> }[]>();
  for (const block of model.blocks) {
    if (block.kind !== "Elements") continue;
    for (let c = 0; c < block.count; c++) {
      const key = materialOf.get(block.entityIds[c]);
      if (key === undefined) continue;
      const nodes = rowNodes(block, c);
      const entry = { key, nodes: new Set(nodes) };
      for (const id of nodes) {
        if (!copies.has(id)) continue;
        const list = touching.get(id);
        if (list) list.push(entry);
        else touching.set(id, [entry]);
      }
    }
  }
  const blocks = model.blocks.map((block) => {
    let connectivity: Int32Array | undefined;
    for (let c = 0; c < block.count; c++) {
      const nodes = rowNodes(block, c);
      const split = nodes.find((id) => copies.has(id));
      if (split === undefined) continue;
      const key =
        (block.kind === "Elements" ? materialOf.get(block.entityIds[c]) : undefined) ??
        touching.get(split)!.find((element) => nodes.every((id) => element.nodes.has(id)))?.key;
      if (key === undefined) continue;
      nodes.forEach((id, k) => {
        const own = copies.get(id)?.get(key);
        if (own === undefined || own === id) return;
        connectivity ??= Int32Array.from(block.connectivity);
        connectivity[c * block.stride + k] = own;
      });
    }
    return connectivity ? { ...block, connectivity } : block;
  });

  // A part with elements lists the nodes its elements use. A boundary part lists
  // every copy, so a value given there reaches both materials.
  const usedBy = new Map<number, number[]>();
  for (const block of blocks) {
    if (block.kind !== "Elements") continue;
    for (let c = 0; c < block.count; c++) usedBy.set(block.entityIds[c], rowNodes(block, c));
  }
  const materialParts = new Set(request.materials.map((m) => m.smpPath));
  const splitPart = (part: SubModelPart): SubModelPart => {
    const children = part.children.map(splitPart);
    const elements = idsOf(part).elements;
    const used = new Set<number>();
    for (const id of elements) for (const node of usedBy.get(id) ?? []) used.add(node);
    const nodes = new Set<number>();
    for (const id of part.nodeIds) {
      const own = copies.get(id);
      if (!own) {
        // Kratos writes a material onto every node its part lists. A node that only
        // another material uses, such as one hanging on this one's face, must not get it.
        if (elements.size === 0 || used.has(id) || !materialParts.has(part.path) || !around.has(id)) nodes.add(id);
        continue;
      }
      const all = [...own.values()];
      const kept = all.filter((copy) => used.has(copy));
      for (const copy of kept.length > 0 ? kept : all) nodes.add(copy);
    }
    // Only for lists that name nodes at all; a parent also holds its children's nodes.
    if (part.nodeIds.length > 0) for (const child of children) for (const id of child.nodeIds) nodes.add(id);
    return { ...part, nodeIds: Int32Array.from([...nodes].sort((a, b) => a - b)), children };
  };

  const rowOfNode = new Map<number, number>();
  model.nodeIds.forEach((id, i) => rowOfNode.set(id, i));
  const coords = new Float32Array(model.coords.length + 3 * newIds.length);
  coords.set(model.coords);
  originalOf.forEach((id, i) => {
    const at = 3 * rowOfNode.get(id)!;
    coords.set(model.coords.subarray(at, at + 3), model.coords.length + 3 * i);
  });

  const fields = model.fields.map((field) => {
    if (field.kind !== "Nodal") return field;
    const rows = new Map<number, number>();
    field.ids.forEach((id, i) => rows.set(id, i));
    const added = newIds.flatMap((id, i) => (rows.has(originalOf[i]) ? [{ id, row: rows.get(originalOf[i])! }] : []));
    if (added.length === 0) return field;
    const n = field.components;
    return {
      ...field,
      ids: Int32Array.from([...field.ids, ...added.map((a) => a.id)]),
      values: Float64Array.from([...field.values, ...added.flatMap((a) => Array.from(field.values.subarray(a.row * n, (a.row + 1) * n)))]),
      ...(field.fixed ? { fixed: Uint8Array.from([...field.fixed, ...added.map((a) => field.fixed![a.row])]) } : {}),
    };
  });

  let nextConstraint = 0;
  for (const block of model.constraints ?? []) for (const row of block.rows) if (row.kind === "linear") nextConstraint = Math.max(nextConstraint, row.id);
  const copiesOf = new Map<number, number[]>();
  newIds.forEach((id, i) => copiesOf.set(originalOf[i], [...(copiesOf.get(originalOf[i]) ?? []), id]));
  const constraints: ConstraintBlock[] = (model.constraints ?? []).map((block) => {
    const rows = block.rows.flatMap((row) =>
      row.kind === "linear" && row.slaveIds.length === 1
        ? (copiesOf.get(row.slaveIds[0]) ?? []).map((copy): ConstraintRow => ({ ...row, id: ++nextConstraint, slaveIds: [copy] }))
        : []
    );
    return rows.length > 0 ? { ...block, rows: [...block.rows, ...rows] } : block;
  });
  const ties: ConstraintRow[] = newIds.flatMap((id, i) => (following.has(originalOf[i]) ? [] : [{ kind: "linear" as const, id: ++nextConstraint, constant: 0, weights: [1], slaveIds: [id], masterIds: [originalOf[i]] }]));
  if (ties.length > 0) {
    const at = constraints.findIndex((b) => b.name === "LinearMasterSlaveConstraint" && b.variables.length === 2 && b.variables.every((v) => v === "TEMPERATURE"));
    if (at >= 0) constraints[at] = { ...constraints[at], rows: [...constraints[at].rows, ...ties] };
    else constraints.push({ name: "LinearMasterSlaveConstraint", variables: ["TEMPERATURE", "TEMPERATURE"], rows: ties });
  }

  return {
    model: {
      ...model,
      nodeCount: model.nodeCount + newIds.length,
      nodeIds: Int32Array.from([...model.nodeIds, ...newIds]),
      coords,
      blocks,
      fields,
      subModelParts: model.subModelParts.map(splitPart),
      constraints,
    },
    nodes: newIds.length,
  };
}
