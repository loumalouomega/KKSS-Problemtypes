/**
 * Regions a topology optimisation must keep solid or leave empty (roadmap item 156).
 *
 * Kratos' SIMP control has no such setting. Its filter can damp elements, but
 * that also slows the design around the region, and an element left out of the
 * design is no longer seen by the filter. The generated control holds the chosen
 * elements at the density of the lightest or heaviest material and gives them no
 * derivative, so the gradient of every other element stays exact.
 */
import type { MdpaModel } from "../parser/types";
import { elementMeasures } from "../parser/selectCells";
import { collectIds, findSubModelPart, subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { GenContext, JsonObject, JsonValue } from "./types";

export const DESIGN_REGIONS_MODULE = "kkss_design_regions";
export const SOLID_PARTS = "solidParts";
export const EMPTY_PARTS = "emptyParts";

const names = (v: JsonValue | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
const numbers = (v: JsonValue | undefined): number[] => (Array.isArray(v) ? v.map(Number).filter(Number.isFinite) : []);
export const hasDesignRegions = (values: Record<string, JsonValue>): boolean => names(values[SOLID_PARTS]).length + names(values[EMPTY_PARTS]).length > 0;

/** Turns a SIMP control's document into one that holds its regions. */
export function withDesignRegions(document: JsonObject, values: Record<string, JsonValue>, dotted: (part: string) => string): JsonObject {
  if (!hasDesignRegions(values)) return document;
  return {
    ...document,
    module: "",
    type: DESIGN_REGIONS_MODULE,
    settings: {
      ...(document.settings as JsonObject),
      solid_model_part_names: names(values[SOLID_PARTS]).map(dotted),
      empty_model_part_names: names(values[EMPTY_PARTS]).map(dotted),
    },
  };
}

const share = (part: number, whole: number): string => `${Number(((100 * part) / whole).toPrecision(3))}%`;

export interface DesignRegionsPlan {
  used: boolean;
  problems: string[];
  notes: string[];
}

export function planDesignRegions(model: MdpaModel, ctx: GenContext): DesignRegionsPlan {
  const plan: DesignRegionsPlan = { used: false, problems: [], notes: [] };
  const controls = (ctx.collections?.controls ?? []).filter((c) => c.type === "simp" && hasDesignRegions(c.values));
  if (controls.length === 0) return plan;
  plan.used = true;
  const elementsOf = (path: string): Set<number> => {
    const part = findSubModelPart(model, path);
    const sets = { elements: new Set<number>(), conditions: new Set<number>(), geometries: new Set<number>(), nodes: new Set<number>() };
    if (part) collectIds(part, sets);
    return sets.elements;
  };
  const size = elementSizes(model, ctx, elementsOf);
  const total = (ids: Iterable<number>): number => { let sum = 0; for (const id of ids) sum += size.get(id) ?? 0; return sum; };

  for (const control of controls) {
    const where = `Control "${control.name}"`;
    const design = new Set(control.parts.flatMap((p) => [...elementsOf(p)]));
    const held = { [SOLID_PARTS]: new Set<number>(), [EMPTY_PARTS]: new Set<number>() };
    for (const [field, what] of [[SOLID_PARTS, "stay solid"], [EMPTY_PARTS, "stay empty"]] as const) {
      for (const path of names(control.values[field])) {
        const ids = elementsOf(path);
        const outside = [...ids].filter((id) => !design.has(id)).length;
        if (ids.size === 0) plan.problems.push(`${where}: "${path}" has no elements to ${what}. Pick a SubModelPart with elements.`);
        else if (outside > 0) plan.problems.push(`${where}: ${outside} of the ${ids.size} elements of "${path}" are outside the design region, so they cannot ${what}.`);
        ids.forEach((id) => held[field].add(id));
      }
    }
    const solid = held[SOLID_PARTS], empty = held[EMPTY_PARTS];
    const both = [...solid].filter((id) => empty.has(id)).length;
    if (both > 0) plan.problems.push(`${where}: ${both} elements must stay both solid and empty.`);
    if (plan.problems.length > 0 || design.size === 0) continue;
    if (solid.size + empty.size >= design.size) {
      plan.problems.push(`${where}: the held regions cover the whole design region, so nothing can change.`);
      continue;
    }
    plan.problems.push(...onEmpty(model, ctx, empty, where, elementsOf));
    const whole = total(design);
    const parts = [solid.size > 0 ? `${share(total(solid), whole)} stays solid` : "", empty.size > 0 ? `${share(total(empty), whole)} stays empty` : ""].filter(Boolean).join(" and ");
    plan.notes.push(`${where}: ${parts}, so ${share(whole - total(solid) - total(empty), whole)} of the design region can change. A mass limit counts the held regions too.`);
    plan.problems.push(...massLimits(ctx, { design, solid, empty }, numbers(control.values.densities), where, total, elementsOf));
  }
  return plan;
}

/** Volume of every element: plane and shell parts times their thickness, bars times their area, as Kratos weighs them. */
function elementSizes(model: MdpaModel, ctx: GenContext, elementsOf: (path: string) => Set<number>): Map<number, number> {
  const { measure, dimension } = elementMeasures(model);
  const factor = new Map<number, number>();
  const property = dimension === 2 ? "THICKNESS" : dimension === 1 ? "CROSS_AREA" : undefined;
  if (property) {
    for (const m of ctx.materials) {
      const value = Number(m.values[property] ?? 1);
      for (const id of elementsOf(m.smpPath)) factor.set(id, Number.isFinite(value) ? value : 1);
    }
  }
  return new Map([...measure].map(([id, m]) => [id, m * (factor.get(id) ?? 1)]));
}

/** Loads and supports whose nodes touch nothing but empty elements. */
function onEmpty(model: MdpaModel, ctx: GenContext, empty: Set<number>, where: string, elementsOf: (path: string) => Set<number>): string[] {
  if (empty.size === 0) return [];
  const kept = new Set<number>(), hollow = new Set<number>();
  for (const b of model.blocks) {
    if (b.kind !== "Elements") continue;
    for (let c = 0; c < b.count; c++) {
      const nodes = empty.has(b.entityIds[c]) ? hollow : kept;
      for (let k = 0; k < b.stride; k++) nodes.add(b.connectivity[c * b.stride + k]);
    }
  }
  return ctx.assignments
    .filter((a) => a.conditionId !== "parts" && elementsOf(a.smpPath).size === 0)
    .filter((a) => [...(subModelPartNodeIds(model, a.smpPath) ?? [])].some((n) => hollow.has(n) && !kept.has(n)))
    .map((a) => `${where}: the load or support on "${a.smpPath}" acts inside a region that must stay empty. Move it, or make the region smaller.`);
}

/** Fixed mass limits the held regions alone already exceed. */
function massLimits(
  ctx: GenContext,
  sets: { design: Set<number>; solid: Set<number>; empty: Set<number> },
  densities: number[],
  where: string,
  total: (ids: Iterable<number>) => number,
  elementsOf: (path: string) => Set<number>
): string[] {
  const lightest = Math.min(...densities), heaviest = Math.max(...densities);
  const scaled = ctx.values.algorithmType === "algorithm_gradient_projection";
  const out: string[] = [];
  for (const c of ctx.collections?.constraints ?? []) {
    const response = ctx.collections?.responses?.find((r) => r.name === c.values.response);
    if (response?.type !== "mass" || c.values.refMode !== "value" || !["<=", "<", "="].includes(String(c.values.relation))) continue;
    // Only what the response weighs; a part it does not share with the design is left out of the sum.
    const weighed = response.parts.length > 0 ? new Set(response.parts.flatMap((p) => [...elementsOf(p)])) : undefined;
    const mine = [...sets.design].filter((id) => !weighed || weighed.has(id));
    const least = heaviest * total(mine.filter((id) => sets.solid.has(id))) + lightest * total(mine.filter((id) => !sets.solid.has(id)));
    const limit = Number(c.values.refValue) / (scaled ? Number(c.values.scaling) || 1 : 1);
    if (least > limit * (1 + 1e-9)) {
      out.push(`${where}: the mass limit "${c.name}" is ${Number(limit.toPrecision(4))}, but the solid regions alone already weigh ${Number(least.toPrecision(4))}.`);
    }
  }
  return out;
}

/** The control: Kratos' SIMP control with elements it may not change. */
export function designRegionsPy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: a SIMP control that keeps some
# elements solid and others empty. They are set after every update and get no
# derivative, so the optimizer sees that they cannot change.
import numpy

import KratosMultiphysics as Kratos
import KratosMultiphysics.OptimizationApplication as KratosOA
from KratosMultiphysics.OptimizationApplication.controls.material.simp_control import SimpControl
from KratosMultiphysics.OptimizationApplication.utilities.component_data_view import ComponentDataView


def Factory(model, parameters, optimization_problem):
    settings = parameters["settings"]
    parts = [settings[key].GetStringArray() for key in ("solid_model_part_names", "empty_model_part_names")]
    settings.RemoveValue("solid_model_part_names")
    settings.RemoveValue("empty_model_part_names")
    return DesignRegionsControl(parameters["name"].GetString(), model, settings, optimization_problem, *parts)


class DesignRegionsControl(SimpControl):
    def __init__(self, name, model, parameters, optimization_problem, solid, empty):
        super().__init__(name, model, parameters, optimization_problem)
        self.regions = ((solid, -1), (empty, 0))  # the heaviest and the lightest material
        self.held = None

    def _UpdateAndOutputFields(self, update):
        if self.held is None:
            ids = numpy.array([element.Id for element in self.model_part.Elements])
            self.held = []
            for names, material in self.regions:
                mine = [element.Id for name in names for element in self.model[name].Elements]
                self.held.append((numpy.isin(ids, mine), material))
        super()._UpdateAndOutputFields(update)
        data = ComponentDataView(self, self.optimization_problem).GetUnBufferedData()
        for variable, values in ((Kratos.DENSITY, self.materials.GetDensities()), (Kratos.YOUNG_MODULUS, self.materials.GetYoungModulus())):
            field = data[variable.Name()]
            for mask, material in self.held:
                field.data[mask] = values[material]
            KratosOA.TensorAdaptors.PropertiesVariableTensorAdaptor(field, variable, copy=False).StoreData()
        for mask, material in self.held:
            self.simp_physical_phi.data[mask] = self.materials.GetPhi()[material]
            self.d_density_d_phi.data[mask] = 0.0
            self.d_young_modulus_d_phi.data[mask] = 0.0
        data.SetValue(self.GetName(), self.simp_physical_phi.Clone(), overwrite=True)
        if self.output_all_fields:
            data.SetValue(f"dDENSITY_d{self.GetName()}", self.d_density_d_phi.Clone(), overwrite=True)
            data.SetValue(f"dYOUNG_MODULUS_d{self.GetName()}", self.d_young_modulus_d_phi.Clone(), overwrite=True)
`;
}
