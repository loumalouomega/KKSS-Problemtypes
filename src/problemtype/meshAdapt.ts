/**
 * Adapts a model's element/condition block type names to what a problemtype's
 * solver expects (`ResolvedMeshNaming`, from the declaration's meshNaming):
 * the target is the resolved kind's name for the block's shape — GiD's
 * `${base}${dim}D${nodes}N` for the usual base kind, a `{dim}`/`{nodes}`
 * substitution for a template, or the exact entry of a shape table. Renaming
 * is a pure string swap on EntityBlock.name — SubModelParts and field data
 * reference entities by id, never by block name.
 *
 * A shape table lists the only shapes a formulation has, so a block of any
 * other shape cannot be renamed without inventing a Kratos type that does not
 * exist: it is left untouched and reported in `problems`, which the caller
 * turns into a generation refusal (preflight shows it as an error).
 *
 * Pure module: no vscode / DOM / vtk.js imports so it stays Node-testable.
 */

import { EntityBlock, MdpaModel, SubModelPart } from "../parser/types";
import { ResolvedMeshKind, ResolvedMeshNaming } from "./types";
import { meshShapeKey, meshShapeList, meshTargetName } from "./meshNaming";

export interface BlockRename {
  kind: "Elements" | "Conditions";
  from: string;
  to: string;
}

/** A block the resolved naming has no name for, so it cannot be renamed. */
export interface MeshAdaptProblem {
  kind: "Elements" | "Conditions";
  block: string;
  /** The block's shape, e.g. "2D3N". */
  shape: string;
  /** One sentence for a Generate refusal bullet (see `planCaseMesh`). */
  message: string;
}

export interface MeshAdaptResult {
  model: MdpaModel;
  renames: BlockRename[];
  warnings: string[];
  /** Non-empty when a block cannot be named; the caller refuses generation then. */
  problems: MeshAdaptProblem[];
}

/** VTK's straight and quadratic edge. */
const LINE_CELLS = new Set([3, 21]);

/**
 * What edges beside the faces of a 3D mesh become, by the name its faces get.
 * Kratos has no `SurfaceLoadCondition3D2N`: a run stops when it reads the mesh.
 * Heat and flow act on faces only, so their edges are left out (null); the
 * solver would turn them into face conditions and crash.
 */
const EDGE_BASE: Record<string, string | null> = {
  SurfaceLoadCondition: "LineLoadCondition",
  SmallDisplacementSurfaceLoadCondition: "SmallDisplacementLineLoadCondition",
  SurfaceCondition: null,
  WallCondition: null,
};

const isEdgeBlock = (block: EntityBlock): boolean =>
  block.kind === "Conditions" && (block.stride === 2 || LINE_CELLS.has(block.vtkCellType ?? 0) || /^Line.*N$/.test(block.name));

/** The model without the edge conditions `kind` has no use for. Their nodes stay in the parts. */
function withoutEdges(model: MdpaModel, kind: ResolvedMeshKind | undefined): { model: MdpaModel; dropped: number } {
  const edges = EDGE_BASE[kind?.base ?? ""] === null ? model.blocks.filter(isEdgeBlock) : [];
  if (edges.length === 0) return { model, dropped: 0 };
  const nodesOf = new Map<number, Int32Array>();
  for (const b of edges) for (let i = 0; i < b.count; i++) nodesOf.set(b.entityIds[i], b.connectivity.subarray(i * b.stride, (i + 1) * b.stride));
  const strip = (part: SubModelPart): SubModelPart => {
    const children = part.children.map(strip);
    const gone = part.conditionIds.filter((id) => nodesOf.has(id));
    if (gone.length === 0) return { ...part, children };
    const nodeIds = new Set(part.nodeIds);
    for (const id of gone) for (const n of nodesOf.get(id)!) nodeIds.add(n);
    return { ...part, children, nodeIds: Int32Array.from(nodeIds), conditionIds: part.conditionIds.filter((id) => !nodesOf.has(id)) };
  };
  return { model: { ...model, blocks: model.blocks.filter((b) => !edges.includes(b)), subModelParts: model.subModelParts.map(strip) }, dropped: nodesOf.size };
}

function missingShapeProblem(block: EntityBlock, kind: ResolvedMeshKind, domainSize: 2 | 3): MeshAdaptProblem {
  const shape = meshShapeKey(domainSize, block.stride);
  const what = block.kind === "Elements" ? "Element" : "Condition";
  return {
    kind: block.kind as MeshAdaptProblem["kind"],
    block: block.name,
    shape,
    message:
      `${what} block "${block.name}" (${shape}) has no "${kind.source ?? "selected"}" variant — ` +
      `that formulation names ${meshShapeList(kind)} — so renaming it would invent a Kratos type.`,
  };
}

/**
 * Returns a model whose Elements/Conditions blocks carry the solver-expected
 * names (input never mutated; unchanged models are returned as-is).
 *
 * One-node blocks are special: a stride-1 element is a particle (an Exodus
 * SPHERE, a DEM sphere), a stride-1 condition a point condition
 * (PointLoadCondition3D1N) — names a particle solver or a load family owns, not
 * `${base}${dim}D1N` — so they are kept as is with a warning. A shape table that
 * declares a one-node element (a NodalConcentratedElement) lifts that guard for
 * the shapes it names.
 *
 * Two blocks may map to the same target name; Kratos concatenates repeated
 * `Begin <kind> <name>` blocks, and our parser merges them on re-parse.
 */
export function adaptMeshNames(
  source: MdpaModel,
  naming: ResolvedMeshNaming,
  domainSize: 2 | 3
): MeshAdaptResult {
  const renames: BlockRename[] = [];
  const warnings: string[] = [];
  const problems: MeshAdaptProblem[] = [];
  const { model, dropped } = domainSize === 3 ? withoutEdges(source, naming.conditions) : { model: source, dropped: 0 };
  if (dropped > 0) {
    warnings.push(`${dropped} edge condition(s) left out of the case mesh: this analysis acts on faces and volumes in 3D. Their nodes stay in their parts.`);
  }
  const blocks: EntityBlock[] = model.blocks.map((block) => {
    const kind = block.kind === "Elements" ? naming.elements : block.kind === "Conditions" ? naming.conditions : undefined;
    if (!kind) return block;
    if (block.stride === 1 && kind.shapes?.[meshShapeKey(domainSize, 1)] === undefined) {
      warnings.push(
        block.kind === "Conditions"
          ? `Point condition block "${block.name}" kept as-is (point condition names are load-specific).`
          : `Particle element block "${block.name}" kept as-is (one-node element names are solver-specific).`
      );
      return block;
    }
    const edge = domainSize === 3 && isEdgeBlock(block) ? EDGE_BASE[kind.base ?? ""] : undefined;
    const target = meshTargetName(edge ? { ...kind, base: edge } : kind, domainSize, block.stride);
    if (target === undefined) {
      problems.push(missingShapeProblem(block, kind, domainSize));
      return block;
    }
    if (block.name === target) return block;
    // kind is only set for Elements/Conditions, so this narrows safely.
    renames.push({ kind: block.kind as BlockRename["kind"], from: block.name, to: target });
    return { ...block, name: target };
  });
  if (renames.length === 0) return { model, renames, warnings, problems };
  return { model: { ...model, blocks }, renames, warnings, problems };
}
