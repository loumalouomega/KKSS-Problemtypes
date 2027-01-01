/**
 * Particles on a flexible structure (roadmap item 145): the DEM and structural
 * solvers coupled once per step through CoSimulationApplication. The contact
 * surface is one part of the structure; its faces are also written as walls of
 * the particle solver with the same node numbers. Each step the walls take the
 * structure's displacement and velocity, the particles move, and their contact
 * forces are passed to the same nodes of the structure.
 *
 * Composed of the DEM and Structural Mechanics built-ins, like `cosim`:
 *   - ProjectParametersCoSim.json: the coupling;
 *   - ProjectParametersDEM.json, MaterialsDEM.json and `<stem>DEM*.mdpa`;
 *   - ProjectParametersCSM.json, StructuralMaterials.json and `<stem>_Structural.mdpa`;
 *   - kkss_particle_contact.py: records the contact and stops a run whose
 *     particles get through the surface.
 */

import { asNum, defineProblemtype } from "../api";
import { PARTICLE_CONTACT_MODULE, PARTICLE_CONTACT_RESULTS, particleContactPy } from "../particleStructure";
import type { Assignment, ConditionSpec, FieldSpec, GenContext, JsonObject, JsonValue, MaterialAssignment } from "../types";
import { prefixFields, prefixLawRules, unprefixValues } from "./common";
import { dem } from "./dem";
import {
  STRUCTURE_PARTS,
  STRUCTURE_PREFIX as S,
  dotted,
  own,
  participantDocument,
  regroup,
  stripPrefix,
  structConditions,
  structFields,
  structGroups,
} from "./participants";
import { STRUCTURAL_ELEMENT_NAMES, structural } from "./structural";

const P = "p_";
const PARTICLE_PARTS = `${P}particles`;
const CONTACT = "contactSurface";
const PRIMARY_DOCUMENT = "ProjectParametersCoSim.json";
const DEM_DOCUMENT = "ProjectParametersDEM.json";
const CSM_DOCUMENT = "ProjectParametersCSM.json";
const MAPPER = "same_nodes";
const WALL_LAW = "wallMaterial";

const DEM_SECTION = dem.decl.sections[0];
/** Both solvers share one time step and one output interval. */
const DEM_OMIT = ["maxTimeStep", "finalTime", "outputTimeStep"];
/** A search every 50 steps finds a moving wall too late; the Hertz law matches an elastic impact. */
const DEM_DEFAULTS: Record<string, JsonValue> = { neighbourSearchFrequency: 1, contactLaw: "hertzViscousCoulomb" };
const particleFields: FieldSpec[] = prefixFields(
  DEM_SECTION.fields.filter((f) => !DEM_OMIT.includes(f.id)).map((f) => (f.id in DEM_DEFAULTS ? { ...f, default: DEM_DEFAULTS[f.id] } : f)),
  P
);

/** An impact is always a motion in time, so the other analyses are not offered. */
const movingFields: FieldSpec[] = structFields.map((f) =>
  f.id === `${S}solverType` ? { ...f, default: "dynamic", options: f.options!.filter((o) => o.value === "dynamic"), advanced: true } : f
);

const particleConditions: ConditionSpec[] = dem.decl.conditions.map((c) => ({
  ...c,
  id: P + c.id,
  ...(c.id === "wall" ? { label: "Rigid wall", help: "Marks a surface that does not move, such as the ground beside the structure; assign a wall material to it." } : {}),
}));

const contactSurface: ConditionSpec = {
  id: CONTACT,
  label: "Particle contact surface",
  list: "list_other_processes",
  target: "surface",
  category: "constraints",
  icon: "ptCoupling",
  noProcess: true,
  help: "The faces of the structure that particles can hit: a shell part, or the outer faces of a solid. It needs no wall material. Particles touch a shell at its middle surface.",
  fields: [
    {
      id: "youngModulus",
      label: "Contact Young modulus [Pa]",
      type: "number",
      default: 0,
      min: 0,
      unit: "Pa",
      help: "Stiffness of the surface where a particle presses on it. 0 takes Young modulus and Poisson ratio from the structure's material.",
    },
    { id: "poissonRatio", label: "Contact Poisson ratio", type: "number", default: 0.3, min: 0, max: 0.5, help: "Used with a Contact Young modulus above 0." },
  ],
  processTemplate: {},
};

const contacts = (ctx: GenContext): Assignment[] => ctx.assignments.filter((a) => a.conditionId === CONTACT);

/** The elastic constants a particle meets on one contact surface, or why there are none. */
function contactElasticity(ctx: GenContext, a: Assignment): { YOUNG_MODULUS: number; POISSON_RATIO: number } | string {
  const given = asNum(a.values.youngModulus, 0);
  if (given > 0) return { YOUNG_MODULUS: given, POISSON_RATIO: asNum(a.values.poissonRatio, 0.3) };
  const found = new Map<string, { YOUNG_MODULUS: number; POISSON_RATIO: number }>();
  let unknown = false;
  for (const m of ctx.domains?.structure.materials ?? []) {
    const law = structural.decl.materialLaws.find((l) => l.id === m.lawId);
    const value = (id: string): number => Number(m.values[id] ?? law?.variables.find((f) => f.id === id)?.default ?? Number.NaN);
    const pair = { YOUNG_MODULUS: value("YOUNG_MODULUS"), POISSON_RATIO: value("POISSON_RATIO") };
    if (pair.YOUNG_MODULUS > 0 && Number.isFinite(pair.POISSON_RATIO)) found.set(JSON.stringify(pair), pair);
    else unknown = true;
  }
  if (found.size === 1 && !unknown) return [...found.values()][0];
  return `Particle contact surface "${a.smpPath}": the structure has ${found.size > 1 ? "several materials" : "no material with one Young modulus and Poisson ratio"}. Enter its Contact Young modulus.`;
}

/** This case as the DEM problemtype sees it: contact surfaces are walls. */
function particleContext(ctx: GenContext): GenContext {
  const surfaces = contacts(ctx);
  const materials: MaterialAssignment[] = surfaces.flatMap((a) => {
    const elasticity = contactElasticity(ctx, a);
    return typeof elasticity === "string" ? [] : [{ smpPath: a.smpPath, lawId: WALL_LAW, values: { ...elasticity } }];
  });
  const time = asNum(ctx.values.timeStep, 1e-5);
  const every = asNum(ctx.output?.interval, 1);
  return {
    ...ctx,
    values: {
      ...unprefixValues(ctx.values, P),
      maxTimeStep: time,
      finalTime: asNum(ctx.values.endTime, 0.01),
      outputTimeStep: ctx.output?.controlType === "time" ? every : every * time,
    },
    assignments: [
      ...ctx.assignments.filter((a) => a.conditionId.startsWith(P)).map((a) => stripPrefix(a, P)),
      ...surfaces.map((a) => ({ conditionId: "wall", smpPath: a.smpPath, values: {} })),
    ],
    materials: [...(ctx.domains?.particles.materials ?? []), ...materials],
    materialsFileName: dem.decl.materialsFileName,
  };
}

/** One pass per step: walls follow the structure, particles move, their forces load the structure. */
function couplingSettings(ctx: GenContext): JsonObject {
  const surfaces = contacts(ctx).map((a) => dotted(a.smpPath));
  const wall = (s: string): string => `RigidFacePart.${s}`;
  const face = (s: string): string => `${ctx.domains!.structure.modelPartName}.${s}`;
  const dataOf = (part: (s: string) => string, force: string): JsonObject =>
    Object.fromEntries(
      surfaces.flatMap((s, i) =>
        [["displacement", "DISPLACEMENT"], ["velocity", "VELOCITY"], ["force", force]].map(([name, variable]) => [
          `${name}_${i + 1}`,
          { model_part_name: part(s), variable_name: variable, dimension: 3 },
        ])
      )
    );
  const pull = (name: string, from: string, options: string[]): JsonObject => ({
    data: name,
    from_solver: from,
    from_solver_data: name,
    data_transfer_operator: MAPPER,
    data_transfer_operator_options: options,
  });
  const each = (names: string[], from: string, options: string[] = []): JsonObject[] =>
    surfaces.flatMap((_, i) => names.map((name) => pull(`${name}_${i + 1}`, from, options)));
  return {
    type: "coupled_solvers.gauss_seidel_weak",
    echo_level: 0,
    predictors: [],
    // Both sides have the same nodes, so every value goes to its own node unchanged.
    data_transfer_operators: { [MAPPER]: { type: "kratos_mapping", mapper_settings: { mapper_type: "nearest_neighbor" } } },
    coupling_operations: {
      contact: {
        type: PARTICLE_CONTACT_MODULE,
        particles: "particles",
        particles_model_part: dem.decl.modelPartName,
        structure: "structure",
        walls: surfaces.map(wall),
        surfaces: surfaces.map(face),
        results_file: PARTICLE_CONTACT_RESULTS,
        end_time: asNum(ctx.values.endTime, 0.01),
      },
    },
    coupling_sequence: [
      { name: "particles", input_data_list: each(["displacement", "velocity"], "structure"), output_data_list: [] },
      { name: "structure", input_data_list: each(["force"], "particles", ["use_transpose"]), output_data_list: [] },
    ],
    solvers: {
      particles: {
        type: "solver_wrappers.kratos.dem_wrapper",
        solver_wrapper_settings: { input_file: DEM_DOCUMENT, move_mesh_model_part: surfaces.map(wall) },
        data: dataOf(wall, "CONTACT_FORCES"),
      },
      structure: {
        type: "solver_wrappers.kratos.structural_mechanics_wrapper",
        solver_wrapper_settings: { input_file: CSM_DOCUMENT },
        data: dataOf(face, "POINT_LOAD"),
      },
    },
  };
}

export const demStructure = defineProblemtype(
  {
    id: "demStructure",
    name: "Particles on a structure (DEM)",
    description: "Particles that hit a structure which bends under them, for example a barrier, a hopper wall or a protective plate",
    icon: "ptDem",
    family: "coupled",
    analysisStage: "KratosMultiphysics.CoSimulationApplication.co_simulation_analysis",
    applications: ["DEMApplication", "StructuralMechanicsApplication", "MappingApplication"],
    modelPartName: "Structure",
    materialsFileName: "StructuralMaterials.json",
    primaryDocumentName: PRIMARY_DOCUMENT,
    driverScriptName: "MainKratosCoSim.py",
    solverDocuments: [PRIMARY_DOCUMENT, DEM_DOCUMENT, CSM_DOCUMENT],
    driverTemplate: "cosim",
    partsCondition: PARTICLE_PARTS,
    domainSizes: [3],
    domains: [
      {
        id: "structure",
        label: "Structure",
        modelPartName: "Structure",
        mdpaSuffix: "Structural",
        materialsFileName: "StructuralMaterials.json",
        partsCondition: STRUCTURE_PARTS,
        conditionIds: [...structConditions.map((c) => c.id), CONTACT],
        required: [{ conditionId: CONTACT, message: `assign the faces that particles can hit as "${contactSurface.label}".` }],
        meshNaming: { elements: { field: "s_elementBase", names: STRUCTURAL_ELEMENT_NAMES }, conditions: { 2: "LineLoadCondition", 3: "SurfaceLoadCondition" } },
        // The contact forces arrive as POINT_LOAD, which only point conditions read.
        pointLoadInterface: { conditionId: CONTACT },
      },
      {
        id: "particles",
        label: "Particles",
        modelPartName: dem.decl.modelPartName,
        mdpaSuffix: "DEM",
        partsCondition: PARTICLE_PARTS,
        conditionIds: particleConditions.map((c) => c.id),
        splitMeshes: true,
      },
    ],
    splitMeshFiles: dem.decl.splitMeshFiles!.map((s) => ({
      ...s,
      conditionIds: [...s.conditionIds.map((id) => P + id), ...(s.id === "wallsMesh" ? [CONTACT] : [])],
    })),
    sections: [
      {
        id: "coupling",
        label: "Coupling",
        icon: "ptCoupling",
        groups: [{ id: "time", label: "Time", icon: "ptTime" }],
        fields: [
          {
            id: "timeStep",
            label: "Time step",
            type: "number",
            default: 1e-5,
            min: 0,
            group: "time",
            unit: "s",
            help: "Used by the particles and the structure. A contact should last at least 50 steps. Halve it and compare to see whether the result settles.",
          },
          { id: "endTime", label: "End time", type: "number", default: 0.01, min: 0, group: "time", unit: "s" },
        ],
      },
      {
        id: "particles",
        label: "Particles",
        icon: "ptDem",
        groups: regroup(DEM_SECTION.groups, P, "Particles", []),
        fields: particleFields,
      },
      { id: "structure", label: "Structure", icon: "ptStructural", groups: structGroups, fields: movingFields },
    ],
    conditions: [...particleConditions, contactSurface, ...structConditions],
    materialLaws: [
      ...dem.decl.materialLaws.map((l) => ({ ...l, domain: "particles" })),
      ...prefixLawRules(structural.decl.materialLaws, S).map((l) => ({ ...l, domain: "structure" })),
    ],
    output: structural.decl.output,
  },
  {
    validate: async (ctx) => {
      const problems = [...(await dem.validate(particleContext(ctx)))];
      const surfaces = contacts(ctx);
      for (const a of surfaces) {
        const elasticity = contactElasticity(ctx, a);
        if (typeof elasticity === "string") problems.push(elasticity);
        if (ctx.assignments.some((b) => b.conditionId === `${P}wall` && b.smpPath === a.smpPath)) {
          problems.push(`"${a.smpPath}" is both a rigid wall and a particle contact surface. Keep one of them.`);
        }
      }
      if (!(asNum(ctx.values.timeStep, 0) > 0)) problems.push("The time step must be larger than 0.");
      if (ctx.values.s_timeIntegration === "explicit") problems.push("Use implicit time integration for the structure.");
      return problems;
    },
    buildProcess: (cond, a, ctx) => (cond.id.startsWith(S) ? structural.buildProcess(own(cond, S, structural.decl.conditions), a, ctx) : undefined),
    solverSettings: (_v, ctx) => couplingSettings(ctx),
    postProcess: (pp, ctx) => ({
      problem_data: {
        problem_name: ctx.mdpaStem,
        parallel_type: "OpenMP",
        echo_level: 0,
        start_time: 0,
        end_time: asNum(ctx.values.endTime, 0.01),
      },
      solver_settings: pp.solver_settings,
    }),
    extraFiles: async (ctx) => {
      const particles = particleContext(ctx);
      const structure = await participantDocument(
        structural,
        S,
        ctx,
        ctx.domains!.structure,
        { startTime: 0, endTime: asNum(ctx.values.endTime, 0.01), timeStep: asNum(ctx.values.timeStep, 1e-5) },
        ctx.output?.nodalVariables ?? structural.decl.output.nodalDefaults
      );
      const json = (document: unknown): string => JSON.stringify(document, null, 4) + "\n";
      return [
        { name: DEM_DOCUMENT, content: json(await dem.postProcess({}, particles)) },
        { name: CSM_DOCUMENT, content: json(structure) },
        { name: dem.decl.materialsFileName, content: json(await dem.materialsDocument!(particles)) },
        { name: `${PARTICLE_CONTACT_MODULE}.py`, content: particleContactPy() },
        ...(await dem.extraFiles(particles, {})),
      ];
    },
  }
);
