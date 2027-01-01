/**
 * What the CoSimulation problemtypes share: the structure as one participant
 * (its fields and conditions behind the `s_` prefix) and the solver document of
 * a participant, built by its own physics problemtype.
 */

import { defaultCaseState } from "../api";
import { buildProcesses, buildSolverDocument } from "../generate";
import type {
  Assignment,
  CaseState,
  ConditionSpec,
  DomainContext,
  FieldGroupSpec,
  GenContext,
  JsonObject,
  JsonValue,
  ProblemtypeRuntime,
} from "../types";
import { prefixFields, unprefixValues } from "./common";
import { STRUCTURAL_PROBLEM_SECTION, structural } from "./structural";

export const STRUCTURE_PREFIX = "s_";
export const STRUCTURE_PARTS = `${STRUCTURE_PREFIX}parts`;
const S = STRUCTURE_PREFIX;
const STRUCT_SECTION = STRUCTURAL_PROBLEM_SECTION;
const STRUCT_OMIT = ["startTime", "timeStep", "endTime", "loadSteps", "loadStepCuts"];

export const regroup = (groups: FieldGroupSpec[] | undefined, prefix: string, owner: string, omit: string[]): FieldGroupSpec[] =>
  (groups ?? []).filter((g) => !omit.includes(g.id)).map((g) => ({ ...g, id: prefix + g.id, label: `${owner} · ${g.label}` }));

export const structFields = prefixFields(STRUCT_SECTION.fields.filter((f) => !STRUCT_OMIT.includes(f.id) && f.group !== "time"), S);
export const structGroups = regroup(STRUCT_SECTION.groups, S, "Structure", ["time"]);

const structList = (cond: ConditionSpec): string =>
  cond.list === "loads_process_list" ? "structure_loads_process_list" : "structure_constraints_process_list";

export const structConditions: ConditionSpec[] = structural.decl.conditions.filter(c => !["rollerXY", "keepFlat", "restsOn", "memberHinges"].includes(c.id)).map((c) => ({
  ...c,
  id: S + c.id,
  label: c.id === "parts" ? "Structure body" : c.label,
  list: c.id === "parts" ? "list_other_processes" : structList(c),
  // The load-emission rules read the formulation field, which carries the prefix here.
  ...(c.emit?.formulationField ? { emit: { ...c.emit, formulationField: S + c.emit.formulationField } } : {}),
}));

export const own = (cond: ConditionSpec, prefix: string, base: ConditionSpec[]): ConditionSpec =>
  base.find((c) => c.id === cond.id.slice(prefix.length)) ?? cond;
export const stripPrefix = (a: Assignment, prefix: string): Assignment => ({ ...a, conditionId: a.conditionId.slice(prefix.length) });
export const dotted = (smp: string): string => smp.split("/").join(".");

/**
 * One participant's own solver document, built by its physics problemtype from
 * that participant's domain of this case. The interface marks are not processes
 * of the participant, so only its own conditions go in.
 */
export async function participantDocument(
  runtime: ProblemtypeRuntime,
  prefix: string,
  ctx: GenContext,
  domain: DomainContext,
  extra: Record<string, JsonValue>,
  nodalVariables: string[]
): Promise<JsonObject> {
  const assignments = domain.assignments.filter((a) => a.conditionId.startsWith(prefix)).map((a) => stripPrefix(a, prefix));
  const ownCtx: GenContext = { ...domain, values: { ...unprefixValues(ctx.values, prefix), ...extra }, assignments };
  const state: CaseState = {
    ...defaultCaseState(runtime.decl),
    assignments,
    output: { ...(ctx.output ?? defaultCaseState(runtime.decl).output), nodalVariables },
  };
  const processes = await buildProcesses(runtime, ownCtx, state, []);
  return buildSolverDocument(runtime, ownCtx, state, processes);
}
