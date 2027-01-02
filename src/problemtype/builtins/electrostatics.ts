/**
 * Built-in Electrostatics problemtype: the potential between electrodes, the
 * field strength, the charge on each electrode and their capacitances, with the
 * stationary convection-diffusion solver (see ../electrostatics.ts).
 */

import { asNum, asBool, defineProblemtype, dottedModelPart, fieldDefault } from "../api";
import { applyElectrostatics, ELECTROSTATICS_MODULE, electrostaticsPy, POTENTIAL, VACUUM_PERMITTIVITY } from "../electrostatics";
import { buildMaterials } from "../generate";
import { monitoredMainScript } from "../mainKratosTemplate";
import type { ConditionSpec, GenContext, JsonObject, JsonValue } from "../types";
import { linearSolverFields, linearSolverSettings, TOTAL } from "./common";

const nodal = (variable: string, constrained: boolean, value: string): JsonObject => ({
  python_module: "assign_scalar_variable_process",
  kratos_module: "KratosMultiphysics",
  process_name: "AssignScalarVariableProcess",
  Parameters: { model_part_name: "$path", variable_name: variable, constrained, value, interval: TOTAL },
});

const electrode: ConditionSpec = {
  id: "electrode",
  label: "Electrode",
  list: "constraints_process_list",
  target: "any",
  category: "constraints",
  icon: "ptConstraint",
  help: "A conductor held at one voltage. Use 0 V for ground. Parts that touch count as one electrode.",
  fields: [{ id: "voltage", label: "Voltage [V]", type: "number", default: 0, unit: "V" }],
  processTemplate: nodal("TEMPERATURE", true, "$field:voltage"),
};

const surfaceCharge: ConditionSpec = {
  id: "surfaceCharge",
  label: "Surface charge",
  list: "constraints_process_list",
  target: "surface",
  category: "loads",
  icon: "ptLoad",
  help: "Charge per area on a face. A face without a charge or an electrode lets no field through.",
  fields: [{ id: "value", label: "Charge density [C/m²]", type: "number", default: 0, unit: "C/m²" }],
  processTemplate: nodal("FACE_HEAT_FLUX", false, "$field:value"),
};

const bodyCharge: ConditionSpec = {
  id: "bodyCharge",
  label: "Body charge",
  list: "list_other_processes",
  target: "volume",
  category: "loads",
  icon: "ptLoad",
  help: "Charge per volume in a body.",
  fields: [{ id: "value", label: "Charge density [C/m³]", type: "number", default: 0, unit: "C/m³" }],
  processTemplate: {},
  noProcess: true,
};

const assigned = (ctx: GenContext, id: string) => ctx.assignments.filter((a) => a.conditionId === id);

export const electrostatics = defineProblemtype(
  {
    id: "electrostatics",
    name: "Electrostatics",
    description: "Electric field, charge and capacitance between electrodes (ConvectionDiffusionApplication)",
    icon: "ptThermal",
    family: "electric",
    analysisStage: "KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis",
    modelPartName: "ElectricModelPart",
    materialsFileName: "ElectrostaticMaterials.json",
    domainSizes: [2, 3],
    caseMeshSimplices: true,
    caseMeshSplitMaterials: true,
    sections: [
      {
        id: "problem",
        label: "Problem data",
        groups: [
          { id: "analysis", label: "Analysis", icon: "ptSolver" },
          { id: "linear", label: "Linear solver", icon: "ptSolver", collapsed: true },
        ],
        fields: [
          {
            id: "capacitances",
            label: "Capacitance between electrodes",
            type: "bool",
            default: true,
            group: "analysis",
            help: "Solves once more for each electrode and reports the capacitance between each pair. In 2D the values are per metre of depth.",
          },
          ...linearSolverFields("linear"),
          { id: "echoLevel", label: "Echo level", type: "int", default: 0, min: 0, max: 3, advanced: true },
        ],
      },
    ],
    partsCondition: "parts",
    meshNaming: {
      elements: "Element",
      conditions: { 2: "LineCondition", 3: "SurfaceCondition" },
    },
    conditions: [
      {
        id: "parts",
        label: "Insulating body",
        list: "list_other_processes",
        target: "volume",
        fields: [],
        processTemplate: {},
        help: "Marks a SubModelPart as computing domain, including the air around the electrodes. Assign a material to it.",
      },
      electrode,
      surfaceCharge,
      bodyCharge,
    ],
    materialLaws: [
      {
        id: "dielectric",
        name: "",
        variables: [
          { id: "RELATIVE_PERMITTIVITY", label: "Relative permittivity", type: "number", default: 1, min: 1, help: "1 for vacuum and air, about 2.3 for polyethylene and 4 to 5 for glass-epoxy." },
        ],
      },
    ],
    output: { nodalDefaults: [POTENTIAL] },
  },
  {
    mainScript: () => monitoredMainScript("convectionDiffusion"),
    solverSettings: (v, ctx) => {
      const linear = linearSolverSettings(v);
      return {
        solver_type: "stationary",
        analysis_type: "linear",
        model_part_name: ctx.modelPartName,
        domain_size: ctx.domainSize,
        model_import_settings: { input_type: "mdpa", input_filename: ctx.mdpaStem },
        material_import_settings: { materials_filename: ctx.materialsFileName },
        echo_level: asNum(v.echoLevel, 0),
        compute_reactions: true,
        problem_domain_sub_model_part_list: ctx.partsModelParts,
        processes_sub_model_part_list: ctx.skinModelParts,
        time_stepping: { time_step: 1 },
        element_replace_settings: { element_name: "LaplacianElement", condition_name: "ThermalFace" },
        // The charges are so small that CG and BiCGStab take the unscaled equations for solved and return 0 V everywhere.
        ...(linear ? { linear_solver_settings: "scaling" in linear ? { ...linear, scaling: true } : linear } : {}),
      };
    },
    postProcess: (document, ctx) =>
      applyElectrostatics(document, {
        modelPartName: ctx.modelPartName,
        domainSize: ctx.domainSize,
        electrodes: assigned(ctx, "electrode").map((a) => ({
          name: a.smpPath,
          modelPart: dottedModelPart(ctx.modelPartName, a.smpPath),
          voltage: asNum(a.values.voltage ?? fieldDefault(electrode.fields[0]), 0),
        })),
        bodyCharges: assigned(ctx, "bodyCharge").map((a) => ({
          modelPart: dottedModelPart(ctx.modelPartName, a.smpPath),
          density: asNum(a.values.value ?? fieldDefault(bodyCharge.fields[0]), 0),
        })),
        capacitances: asBool(ctx.values.capacitances, true),
      }),
    extraFiles: () => [{ name: `${ELECTROSTATICS_MODULE}.py`, content: electrostaticsPy() }],
    // Kratos reads the permittivity where it reads a conductivity.
    materialsDocument: (ctx, warnings) => {
      const document = buildMaterials(ctx, { materials: ctx.materials }, electrostatics, warnings ?? []);
      for (const row of document.properties as { Material: { Variables: Record<string, JsonValue> } }[]) {
        const relative = asNum(row.Material.Variables.RELATIVE_PERMITTIVITY, 1);
        row.Material.Variables = { CONDUCTIVITY: relative * VACUUM_PERMITTIVITY };
      }
      return document;
    },
    validate: (ctx) => [
      ...(assigned(ctx, "electrode").length === 0 ? ["Assign at least one electrode. Without one the potential has no reference."] : []),
      ...ctx.materials
        .filter((m) => typeof m.values.RELATIVE_PERMITTIVITY === "number" && m.values.RELATIVE_PERMITTIVITY < 1)
        .map((m) => `"${m.smpPath}": a relative permittivity below 1 is not a real insulator.`),
    ],
  }
);
