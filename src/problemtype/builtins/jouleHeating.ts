/**
 * Built-in Resistive heating problemtype: the convection-diffusion problemtype
 * with electric terminals and electrical conductivities (see ../jouleHeating.ts).
 */

import { asNum, asStr, defineProblemtype, dottedModelPart, fieldDefault } from "../api";
import { buildMaterials } from "../generate";
import { applyJouleHeating, JOULE_MODULE, joulePy } from "../jouleHeating";
import { monitoredMainScript, withAnalysis } from "../mainKratosTemplate";
import type { Assignment, ConditionSpec, FieldSpec, GenContext, JsonObject, JsonValue } from "../types";
import { convectionDiffusion } from "./convectionDiffusion";

const base = convectionDiffusion.decl;
const problem = base.sections[0];
const TRANSIENT = { field: "solverType", equals: "transient" };

const terminal: ConditionSpec = {
  id: "terminal",
  label: "Electric terminal",
  list: "list_other_processes",
  target: "any",
  category: "constraints",
  icon: "ptConstraint",
  help: "Where the current enters or leaves a conductor. The whole part has one voltage. Use 0 V for ground.",
  fields: [
    { id: "drive", label: "Given", type: "enum", default: "voltage", options: [{ value: "voltage", label: "Voltage" }, { value: "current", label: "Current" }] },
    { id: "voltage", label: "Voltage [V]", type: "number", default: 0, unit: "V", temporal: true, visibleWhen: { field: "drive", equals: "voltage" } },
    {
      id: "current",
      label: "Current into the body [A]",
      type: "number",
      default: 0,
      unit: "A",
      temporal: true,
      visibleWhen: { field: "drive", equals: "current" },
      help: "Total current through this part. In 2D it is per metre of depth. A negative value leaves the body.",
    },
  ],
  processTemplate: {},
  noProcess: true,
};

const CONDUCTIVITY: FieldSpec = {
  id: "ELECTRICAL_CONDUCTIVITY",
  label: "Electrical conductivity [S/m]",
  type: "number",
  default: 0,
  min: 0,
  help: "At the reference temperature. 5.8e7 for copper, 3.5e7 for aluminium, 1.4e6 for stainless steel. 0 is an insulator, which carries heat only.",
};
const COEFFICIENT: FieldSpec = {
  id: "RESISTANCE_TEMPERATURE_COEFFICIENT",
  label: "Resistance temperature coefficient [1/K]",
  type: "number",
  default: 0,
  help: "The resistivity grows by this fraction per kelvin above the reference temperature. 0.0039 for copper. With 0 the current is solved once.",
};

const terminals = (ctx: GenContext): Assignment[] => ctx.assignments.filter((a) => a.conditionId === terminal.id);
const fieldOf = (a: Assignment, id: string): JsonValue => a.values[id] ?? fieldDefault(terminal.fields.find((f) => f.id === id)!);
const drive = (a: Assignment): "voltage" | "current" => (asStr(fieldOf(a, "drive"), "voltage") === "current" ? "current" : "voltage");
const steady = (ctx: GenContext): boolean => ctx.values.solverType === "stationary";

export const jouleHeating = defineProblemtype(
  {
    ...base,
    id: "jouleHeating",
    name: "Resistive (Joule) heating",
    description: "Heat from a direct current through conductors, steady or over time (ConvectionDiffusionApplication)",
    family: "electric",
    applications: ["ConvectionDiffusionApplication"],
    sections: [
      {
        ...problem,
        groups: [...problem.groups!, { id: "electric", label: "Electric current", icon: "ptSolver" }],
        fields: [
          ...problem.fields.map((f) => (f.group === "time" ? { ...f, visibleWhen: TRANSIENT } : f)),
          {
            id: "referenceTemperature",
            label: "Reference temperature [K]",
            type: "number",
            default: 293.15,
            min: 0,
            group: "electric",
            unit: "K",
            help: "The temperature at which the electrical conductivities are given. It matters only with a resistance temperature coefficient.",
          },
          { id: "couplingTolerance", label: "Temperature tolerance [K]", type: "number", default: 0.001, min: 0, group: "electric", unit: "K", advanced: true, help: "Current and temperature are solved in turn until no temperature changes by more than this." },
          { id: "couplingIterations", label: "Max rounds per step", type: "int", default: 50, min: 2, group: "electric", advanced: true },
        ],
      },
    ],
    // A contact layer has no electrical resistance to give.
    conditions: [...base.conditions.filter((c) => c.id !== "contactResistance"), terminal],
    materialLaws: base.materialLaws.map((law) => ({ ...law, variables: [...law.variables, CONDUCTIVITY, COEFFICIENT] })),
  },
  {
    mainScript: () => withAnalysis(monitoredMainScript("jouleHeating"), JOULE_MODULE, "JouleHeatingAnalysis", "The same analysis, with the current solved before each thermal solve."),
    solverSettings: (values, ctx) => convectionDiffusion.solverSettings(values, ctx),
    postProcess: async (document, ctx) =>
      applyJouleHeating(await convectionDiffusion.postProcess(document, ctx), {
        modelPartName: ctx.modelPartName,
        domainSize: ctx.domainSize,
        steady: steady(ctx),
        terminals: terminals(ctx).map((a) => ({
          name: a.smpPath,
          modelPart: dottedModelPart(ctx.modelPartName, a.smpPath),
          drive: drive(a),
          value: fieldOf(a, drive(a)),
        })),
        conductors: ctx.materials.map((m) => ({
          modelPart: dottedModelPart(ctx.modelPartName, m.smpPath),
          conductivity: asNum(m.values.ELECTRICAL_CONDUCTIVITY, 0),
          coefficient: asNum(m.values.RESISTANCE_TEMPERATURE_COEFFICIENT, 0),
        })),
        referenceTemperature: asNum(ctx.values.referenceTemperature, 293.15),
        tolerance: asNum(ctx.values.couplingTolerance, 0.001),
        maxIterations: asNum(ctx.values.couplingIterations, 50),
      }),
    extraFiles: async (ctx, materials) => [
      ...(await convectionDiffusion.extraFiles(ctx, materials)),
      { name: `${JOULE_MODULE}.py`, content: joulePy() },
    ],
    // The driver reads the electrical values; Kratos knows no variables for them.
    materialsDocument: (ctx, warnings) => {
      const document = buildMaterials(ctx, { materials: ctx.materials }, jouleHeating, warnings ?? []);
      for (const row of document.properties as { Material: { Variables: Record<string, JsonValue> } }[]) {
        const { ELECTRICAL_CONDUCTIVITY: _c, RESISTANCE_TEMPERATURE_COEFFICIENT: _a, ...rest } = row.Material.Variables;
        row.Material.Variables = rest;
      }
      return document;
    },
    validate: async (ctx) => {
      const problems = [...(await convectionDiffusion.validate(ctx))];
      const all = terminals(ctx);
      if (all.length < 2) problems.push("Assign at least two electric terminals, so that a current can flow from one to the other.");
      else if (all.every((a) => drive(a) === "current")) problems.push("Every electric terminal is given a current. Give at least one of them a voltage, for example 0 V.");
      if (!ctx.materials.some((m) => asNum(m.values.ELECTRICAL_CONDUCTIVITY, 0) > 0)) problems.push("No material conducts electricity. Give at least one of them an electrical conductivity.");
      if (!steady(ctx) && !ctx.assignments.some((a) => a.conditionId === "initialTemperature")) problems.push("Assign an initial temperature. Without one the run starts at 0 K.");
      return problems;
    },
  }
);
