/**
 * Loads of one kind on the same faces or nodes add up.
 *
 * Kratos's assign processes write their value into the condition (or, for
 * accelerations, into the node). Two loads that meet there replace each other:
 * only the last one in the list acts, and nothing says so. A small process
 * after each of them collects what it wrote; the last one writes the sum.
 *
 * A load counts while its interval is active, so loads that follow each other
 * in time still replace each other.
 *
 * Pure: no vscode / DOM / fs.
 */
import type { MdpaModel } from "../parser/types";
import { collectIds, findSubModelPart, subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { JsonObject, JsonValue } from "./types";

export const LOAD_SUMS_MODULE = "kkss_load_sums";

/** Assign processes that write into conditions, and into nodes. */
const TARGET: Record<string, "conditions" | "nodes"> = {
  assign_vector_by_direction_to_condition_process: "conditions",
  assign_vector_variable_to_conditions_process: "conditions",
  assign_scalar_variable_to_conditions_process: "conditions",
  assign_vector_by_direction_process: "nodes",
  assign_vector_variable_process: "nodes",
};
/** What a part carries more of when it gets two: forces, pressures and accelerations, never a temperature or a coefficient. */
const ADDITIVE = new Set([
  "POINT_LOAD", "POINT_LOAD_IMAGINARY", "POINT_MOMENT", "LINE_LOAD", "SURFACE_LOAD",
  "POSITIVE_FACE_PRESSURE", "NEGATIVE_FACE_PRESSURE", "VOLUME_ACCELERATION",
]);

interface Load { index: number; part: string; variable: string; target: "conditions" | "nodes"; interval: JsonValue }

/** Which of the two parts hold common conditions or nodes. */
function sharing(model: MdpaModel): (a: Load, b: Load) => boolean {
  const ids = new Map<string, Set<number>>();
  /** Dotted names start with the model part that holds the mesh. */
  const entities = (l: Load): Set<number> => {
    const key = `${l.target} ${l.part}`;
    let set = ids.get(key);
    if (!set) {
      const names = l.part.split(".");
      let path: string | undefined;
      for (let i = 1; i < names.length && !path; i++) if (findSubModelPart(model, names.slice(i).join("/"))) path = names.slice(i).join("/");
      set = new Set<number>();
      if (path && l.target === "nodes") set = new Set(subModelPartNodeIds(model, path) ?? []);
      else if (path) {
        const sets = { elements: new Set<number>(), conditions: set, geometries: new Set<number>(), nodes: new Set<number>() };
        collectIds(findSubModelPart(model, path)!, sets);
      }
      ids.set(key, set);
    }
    return set;
  };
  return (a, b) => {
    if (a.part === b.part) return true;
    const [small, large] = [entities(a), entities(b)].sort((p, q) => p.size - q.size);
    if (small.size === 0) return false;
    // Bodies that touch share the nodes between them, and each brings its own
    // acceleration. Only a body inside another gets both.
    if (a.target === "nodes") return [...small].every((id) => large.has(id));
    return [...small].some((id) => large.has(id));
  };
}

const together = (a: JsonValue, b: JsonValue): boolean => {
  const ends = (v: JsonValue): [number, number] => {
    const [from, to] = Array.isArray(v) ? v : [0, "End"];
    return [typeof from === "number" ? from : 0, typeof to === "number" ? to : Infinity];
  };
  const [p, q] = ends(a), [r, s] = ends(b);
  return p < s && r < q;
};

function sumList(list: JsonValue[], shares: (a: Load, b: Load) => boolean): number {
  const loads = list.flatMap((entry, index): Load[] => {
    const e = entry as { python_module?: string; Parameters?: JsonObject } | null, p = e?.Parameters;
    const target = TARGET[e?.python_module ?? ""];
    if (!p || !target || !ADDITIVE.has(String(p.variable_name)) || typeof p.model_part_name !== "string") return [];
    return [{ index, part: p.model_part_name, variable: String(p.variable_name), target, interval: p.interval ?? [0, "End"] }];
  });
  const groups: Load[][] = [];
  for (const load of loads) {
    const met = groups.filter((g) => g.some((o) => o.variable === load.variable && o.target === load.target && shares(o, load)));
    const group = [...met.flat(), load];
    for (const g of met) groups.splice(groups.indexOf(g), 1);
    groups.push(group);
  }
  const after = new Map<number, JsonObject>();
  for (const group of groups) {
    if (!group.some((a, i) => group.some((b, j) => j > i && together(a.interval, b.interval)))) continue;
    group.sort((a, b) => a.index - b.index);
    group.forEach((l, i) => after.set(l.index, {
      python_module: LOAD_SUMS_MODULE,
      process_name: "AddLoadProcess",
      Parameters: {
        model_part_name: l.part, variable_name: l.variable, entities: l.target, interval: l.interval,
        group: `${l.variable} ${group[0].index}`, first: i === 0, last: i === group.length - 1,
      },
    }));
  }
  for (const index of [...after.keys()].sort((a, b) => b - a)) list.splice(index + 1, 0, after.get(index)!);
  return after.size;
}

/** Adds the processes to every load list of a document, also inside its stages. True when there were loads to add. */
export function addLoadSums(document: JsonValue, model: MdpaModel): boolean {
  const shares = sharing(model);
  let added = 0;
  const walk = (value: JsonValue, key = ""): void => {
    if (Array.isArray(value)) {
      if (key.endsWith("loads_process_list")) added += sumList(value, shares);
      else value.forEach((v) => walk(v));
    } else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v as JsonValue, k);
  };
  walk(document);
  return added > 0;
}

export function loadSumsPy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: loads of one kind on the same
# faces or nodes add up. Kratos's own assign processes replace each other's value.
import KratosMultiphysics as Kratos


def Factory(settings, model):
    return AddLoadProcess(model, settings["Parameters"])


class AddLoadProcess(Kratos.Process):
    """Stands after one load and collects what it wrote; the last of a group writes the sum."""

    sums = {}

    def __init__(self, model, settings):
        super().__init__()
        self.interval = Kratos.IntervalUtility(settings)
        self.part = model[settings["model_part_name"].GetString()]
        self.variable = Kratos.KratosGlobals.GetVariable(settings["variable_name"].GetString())
        self.nodes = settings["entities"].GetString() == "nodes"
        # Stages and participants have model parts and sums of their own.
        self.key = (self.part.GetRootModelPart().FullName(), settings["group"].GetString())
        self.first = settings["first"].GetBool()
        self.last = settings["last"].GetBool()

    def ExecuteBeforeSolutionLoop(self):
        self.ExecuteInitializeSolutionStep()

    def ExecuteInitializeSolutionStep(self):
        if self.first:
            self.sums[self.key] = {}
        sums = self.sums[self.key]
        if self.interval.IsInInterval(self.part.ProcessInfo[Kratos.TIME]):
            for entity in self.part.Nodes if self.nodes else self.part.Conditions:
                value = entity.GetSolutionStepValue(self.variable) if self.nodes else entity.GetValue(self.variable)
                before = sums.get(entity.Id)
                # A copy: Kratos hands out a reference to the value of a node.
                sums[entity.Id] = (entity, value + before[1] if before else value * 1.0)
        if self.last:
            for entity, value in sums.values():
                if self.nodes:
                    entity.SetSolutionStepValue(self.variable, value)
                else:
                    entity.SetValue(self.variable, value)
`;
}
