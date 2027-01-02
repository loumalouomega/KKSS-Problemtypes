/** Registers the portal, wind-tunnel, problemtype, case and material tools. */
import { portalCase, portalDefaults, type Portal } from "../problemtype/sections/portal";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  windTunnelPlanTool,
  windTunnelGenerate,
  problemtypeList,
  problemtypeDescribe,
  caseValidate,
  caseEstimateTimestep,
  caseWriteState,
  caseMaterialAssign,
  caseGenerate,
  caseRun,
  caseStatus,
  caseCompare,
  caseRunQuantity,
  caseConvergence,
  caseExportResults,
  caseOptimization,
  caseOptimizationCad,
  caseRom,
  caseMonitors,
  caseStop,
  materialPresetList,
  materialPresetImport,
} from "./caseTools";

type Reply = { content: { type: "text"; text: string }[]; isError?: boolean };
type Execution = { signal: AbortSignal; progress: (done: number, total: number, label: string) => void };
/** The wrappers and schemas `registerAllTools` builds once for every tool. */
export interface RegisterContext {
  run: (handler: (args: never) => Promise<object>) => (args: Record<string, unknown>) => Promise<Reply>;
  runCancellable: (handler: (args: never, execution: Execution) => Promise<object>) => (args: Record<string, unknown>, extra: unknown) => Promise<Reply>;
  plottingExecution: (extra: any) => Execution;
  meshPath: z.ZodString;
}

const WORKSPACE_DIRS = z
  .array(z.string())
  .optional()
  .describe(
    "Directories to scan for workspace-authored problemtypes (each dir's .kratos/problemtypes/*.{js,py} when present, else the dir itself). Built-ins are always included."
  );

export function registerPortal(server: McpServer): void {
  server.registerTool("industrial_portal", {
    description: "Build an industrial portal mesh and structural case in memory. Optional version 1 overrides include spatial, span, height, rise, ridge (1 for mono), bays, spacing, pinned, braced, snow, live and wind. SI lengths and kN/m². Returns parameters, MDPA and case JSON.",
    inputSchema: { overrides: z.object({}).passthrough().optional() },
  }, async ({ overrides }) => {
    try {
      const params = { ...portalDefaults, ...overrides } as Portal;
      const { mesh, state } = portalCase(params, defaultCaseState(structural.decl));
      return { content: [{ type: "text", text: JSON.stringify({ params, mesh, state }) }] };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: String(error) }] };
    }
  });
}

export function registerWindTunnel(server: McpServer, { runCancellable }: RegisterContext): void {
  const windTunnelShape = {
    bodyPath: z.string().describe("The body surface: an STL, OBJ or PLY file (or any mesh with a surface), in its own unit"),
    unit: z.union([z.enum(["m", "cm", "mm", "in", "ft"]), z.number().positive()]).optional()
      .describe("The body file's length unit, or metres per unit. Default metres. A model in millimetres read as metres is the usual mistake: the plan reports the measured size"),
    rotation: z.array(z.number()).length(3).optional().describe("Euler angles in degrees (about x, then y, then z) turning the body so the flow runs along +X and up is +Z"),
    bodies: z.array(z.object({
      path: z.string().describe("The body surface file (STL, OBJ, PLY, or any mesh with a surface)"),
      unit: z.union([z.enum(["m", "cm", "mm", "in", "ft"]), z.number().positive()]).optional().describe("The body file's length unit, or metres per unit. Default metres"),
      rotation: z.array(z.number()).length(3).optional().describe("Euler angles in degrees (about x, then y, then z) turning the body so the flow runs along +X and up is +Z"),
      position: z.array(z.number()).length(3).optional().describe("Tunnel-frame position of the body centre in metres (default [0,0,0]). Bodies must not overlap or touch: a pair closer than twice the surface size is refused"),
      name: z.string().optional().describe("Label for the plan and report; the wall parts are Body_1…n regardless"),
    })).optional().describe("Several bodies instead of one: each is placed (unit, rotation, then position) and the tunnel is built around their union, with one wall part per body and per-body monitors. Either this or bodyPath"),
    tunnel: z.object({
      upstream: z.number().positive().optional().describe("Distance in front of the body, in body lengths (default 3)"),
      downstream: z.number().positive().optional().describe("Distance behind the body, in body lengths (default 6)"),
      side: z.number().positive().optional().describe("Distance to each side wall, in body widths (default 4)"),
      top: z.number().positive().optional().describe("Distance above the body, in body heights (default 5)"),
      bottom: z.number().positive().optional().describe("Distance below a free-air body, in body heights (default 5)"),
      ground: z.enum(["free", "slip", "noslip", "moving"]).optional().describe("free: no floor effect; slip/noslip/moving: a floor under the body (moving = moving ground at the stream speed)"),
      clearance: z.number().nonnegative().optional().describe("Gap between the lowest point of the body and the floor, in metres (ground modes other than free)"),
      halfModel: z.boolean().optional().describe("Mesh only y >= 0 and close the cut with a symmetry plane (the body must be symmetric about y = 0)"),
    }).optional(),
    flow: z.object({
      speed: z.number().positive().describe("Free-stream speed in m/s"),
      density: z.number().positive().optional().describe("kg/m³ (default air at 20 °C, 1.204)"),
      viscosity: z.number().positive().optional().describe("Dynamic viscosity in Pa·s (default air at 20 °C, 1.825e-5)"),
      turbulenceIntensity: z.number().min(0).max(1).optional().describe("Free-stream turbulence intensity as a fraction (default 0.01); sets the inlet and initial turbulence of a RANS case"),
      turbulence: z.enum(["none", "k_epsilon", "k_omega", "k_omega_sst"]).optional().describe("Turbulence model of the prepared case. none (default): the Fluid problemtype with a wall law. k_epsilon / k_omega / k_omega_sst: the Turbulent Flow (RANS) problemtype with the logarithmic wall function on the body (body-fitted mesh only; steady)"),
      turbulenceLength: z.number().positive().optional().describe("Turbulence length scale at the inlet in metres (default 1% of the body length); used by a RANS model"),
    }),
    mesh: z.object({
      mode: z.enum(["bodyFitted", "embedded"]).optional().describe("bodyFitted (default): carve the body out and build a wall layer. embedded: keep the surface unfitted and write the signed DISTANCE for the Embedded Fluid problemtype"),
      surfaceSize: z.number().positive().optional().describe("Cell size along the body wall in metres (default body length / 80)"),
      farSize: z.number().positive().optional().describe("Largest cell size in metres (default body length / 2)"),
      yPlus: z.number().positive().optional().describe("Target y+ of the first node row (default 50; 30–100 suits a wall function)"),
      firstHeight: z.number().positive().optional().describe("First node row height in metres; overrides the y+ estimate"),
      growth: z.number().min(1).optional().describe("Layer growth ratio (default 1.2)"),
      maxAspect: z.number().min(1).optional().describe("Largest along/across cell size ratio in the layer (default 50)"),
      fit: z.number().positive().optional().describe("Surface fit as a fraction of the body length (default 0.003)"),
      carveFactor: z.number().min(0.2).max(1).optional().describe("The carve uses cells this fraction of the surface size (default 0.7); smaller follows sharp edges better and costs more"),
      wakeLength: z.number().nonnegative().optional().describe("Wake refinement length behind the body, in body lengths (default 2; 0 = none)"),
      wakeSize: z.number().positive().optional().describe("Cell size in the wake in metres (default far size / 4)"),
      regions: z.array(z.union([
        z.object({ shape: z.literal("box"), min: z.array(z.number()).length(3), max: z.array(z.number()).length(3), size: z.number().positive(), growth: z.number().min(0).optional() }),
        z.object({ shape: z.literal("cone"), start: z.array(z.number()).length(3), end: z.array(z.number()).length(3), radiusStart: z.number().min(0), radiusEnd: z.number().min(0), size: z.number().positive(), growth: z.number().min(0).optional() }),
        z.object({ shape: z.literal("ellipsoid"), center: z.array(z.number()).length(3), radii: z.array(z.number()).length(3), size: z.number().positive(), growth: z.number().min(0).optional() }),
      ])).optional().describe("Extra refinement regions in tunnel metres (box, cone/frustum, ellipsoid), each size inside growing with the distance outside; any region replaces the wake box"),
      snap: z.boolean().optional().describe("Sobolev wall snap after the carve (default true): project the wall onto the surface and smooth it with the far-field pinned, keeping the largest clean sub-step; false keeps the carve as the wall"),
      maxTetrahedra: z.number().int().positive().optional().describe("Refuse a plan expecting more tetrahedra than this (default 3 000 000)"),
      sdfMaxTriangles: z.number().int().positive().optional().describe("A body with more triangles is simplified for the distance sampling only (default 300 000)"),
    }).optional(),
  };
  server.registerTool(
    "wind_tunnel_plan",
    {
      description:
        "PLAN a virtual wind tunnel around a body surface without meshing anything: the body as measured (size, area, frontal area, whether it is closed), the tunnel extents and blockage, the flat-plate boundary layer (Reynolds number, friction velocity, first-cell height for the target y+, layers), the sizes, an estimate of the tetrahedra, memory and time, the ordered steps, warnings and errors (a plan with errors cannot run). Read-only. Use it to tune the parameters before wind_tunnel_generate.",
      inputSchema: windTunnelShape,
    },
    runCancellable(windTunnelPlanTool)
  );
  server.registerTool(
    "wind_tunnel_generate",
    {
      description:
        "Build a virtual wind tunnel from a body surface in a few steps: a graded background lattice, distance-driven refinement (with a wake box), a level-set carve of the body, the named parts (Fluid, Body, Inlet, Outlet, Floor, Ceiling, SideLow/SideHigh or Symmetry), a stretched wall layer (MMG makes stretched tetrahedra, not prisms), hard mesh checks and a measured wall fit, then writes <stem>.mdpa, the placed <stem>_body.stl, <stem>.kratosvwt.json (parameters, report) and <stem>.kratoscase.json (the prepared Fluid — or Embedded Fluid — case: inlet, outlet, slip/no-slip walls, wall law, time stepping, force and coefficient monitors). With generateCase it also writes ProjectParameters.json, the materials file and MainKratos.py. Refuses to overwrite unless overwrite is true. Long: a few hundred thousand tetrahedra take about a minute, a few million many minutes; cancelling stops between steps. The flow is turbulent at wind-tunnel Reynolds numbers and no turbulence model is applied; the report says so.",
      inputSchema: {
        ...windTunnelShape,
        outputFolder: z.string().describe("Folder for the mesh, the body, the recipe and the case state (created if missing)"),
        stem: z.string().optional().describe("File stem (default \"tunnel\")"),
        overwrite: z.boolean().optional().describe("Replace existing files of that stem"),
        generateCase: z.boolean().optional().describe("Also write the solver files through case_generate"),
      },
    },
    runCancellable(windTunnelGenerate)
  );
}

export function registerCaseTools(server: McpServer, { run, runCancellable, plottingExecution, meshPath }: RegisterContext): void {
  server.registerTool(
    "problemtype_list",
    {
      description:
        "List available Kratos problemtypes: the built-ins (single-physics solids, fluids and thermal; coupled FSI/CHT/buoyancy/thermo-mechanical/CoSimulation; the four ROM problemtypes that train reduced-order models with RomApplication; the Structural Optimization problemtype for OptimizationApplication; Flowgraph) plus workspace-authored .js/.py problemtypes, each with its family and domains; load failures are reported per entry.",
      inputSchema: { workspaceDirs: WORKSPACE_DIRS },
    },
    run(problemtypeList)
  );

  server.registerTool(
    "problemtype_describe",
    {
      description:
        "Full authoring spec of one problemtype: its section forms (field ids/types/defaults/enums), conditions (boundary conditions/loads with their parameters), material laws with each variable's unit, and output options — plus a default CaseState skeleton to edit and feed to case_write_state / case_generate. A material law's variable `unit` is what material_preset_list converts a preset's values into. `solverDocuments` lists the solver JSON documents this problemtype writes (primary first); their names are the keys of the state's `additionalSettings` map. `contactFormulations` (structural) lists the contact formulations CaseState.contact.pairs may take. `stages` (structural, fluid, convection-diffusion) describes CaseState.stages and the values a stage may switch. `temporalFields` lists, per condition, which fields take a Kratos function of x/y/z/t and which take a time table (`{\"table\": \"t,v; …\"}`); a function on an unlisted field is refused. `initialFromField` lists the initial-category conditions whose value also takes a field source (`{\"fieldSource\": {\"file\", \"field\", \"match\": \"same\"|\"spatial\"}}`, sampled into the case mesh's NodalData).",
      inputSchema: {
        problemtype: z.string().describe('Problemtype id, e.g. "structural" (see problemtype_list)'),
        workspaceDirs: WORKSPACE_DIRS,
      },
    },
    run(problemtypeDescribe)
  );

  server.registerTool(
    "case_validate",
    {
      description:
        "Preflight a case setup against a mesh and its problemtype declaration, as structured findings (severity error|warning|info, a stable code, and a target naming the SubModelPart/condition/law/Properties id/entities concerned). The core is a dry run of case_generate (nothing is written), so a report with no error — `ok: true` — is a case that generates; the converse does not hold, because preflight is stricter than Generate for a SubModelPart that is not in the mesh and a condition the problemtype does not declare (Generate skips both). On top of what Generate refuses on (material values, time stepping, coupled-domain interfaces, structural contact pairs, the problemtype's own checks) it reports computing parts without a material, materials off the computing parts, empty / wrong-kind / unused SubModelParts, rule-defined SubModelParts whose rule currently matches nothing (`rule-part-empty`, an error — the old ids are kept and the case refuses to generate), Properties ids the mesh does not define or never uses, and mesh-wide quality concerns (bad-band metrics, isolated nodes, inconsistently wound or zero-area surface faces; open shell boundaries are not reported). `issues` lists error messages only, `advisories` the warnings and info. `applications` lists the Kratos applications the case needs (the generated driver checks them before running); `checkInstall` asks the configured Python which of them it cannot import. `overrides` lists the paths the state's `additionalSettings` patch overrides (roadmap item 80), each with its document and set/remove action; a malformed patch is an `additional-settings-invalid` error and `ok` is false. Reads <stem>.kratoscase.json next to the mesh unless `state`/`casePath` is given. With `wavelength` (or `frequency` + `waveSpeed`) it also returns `wavelengthAdvice`, the largest element size h <= lambda/n that resolves the wave.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh (any supported format)"),
        problemtype: z.string().optional().describe("Problemtype id (default: the state's problemtypeId)"),
        state: z.record(z.string(), z.unknown()).optional().describe("Inline CaseState to validate"),
        casePath: z.string().optional().describe("Path to a .kratoscase.json file"),
        quality: z.boolean().optional().describe("Run the mesh-quality checks (default true)"),
        qualityMaxElements: z.number().int().positive().optional().describe("Skip the quality checks above this many cells (default 200000)"),
        checkInstall: z.boolean().optional().describe("Check missing applications and compare supported settings with installed Kratos defaults. See install.missingApplications and install.defaults, including unchecked paths."),
        python: z.string().optional().describe("Python executable for checkInstall (default python3 / python)"),
        installPath: z.string().optional().describe("Compiled Kratos build root for checkInstall (empty = pip-installed Kratos)"),
        extraEnv: z.record(z.string(), z.string()).optional().describe("Extra environment variables for checkInstall"),
        wavelength: z.number().positive().optional().describe("Wavelength for the resolution rule h <= lambda/n (mesh length unit); the reply gains `wavelengthAdvice`. Never inferred from the case"),
        frequency: z.number().positive().optional().describe("Frequency, with waveSpeed, to derive the wavelength lambda = waveSpeed / frequency (used when `wavelength` is absent)"),
        waveSpeed: z.number().positive().optional().describe("Wave speed in the same length unit per time unit as frequency"),
        pointsPerWavelength: z.number().positive().optional().describe("Points per wavelength n for the rule (default 5)"),
        workspaceDirs: WORKSPACE_DIRS,
      },
    },
    runCancellable(caseValidate)
  );

  server.registerTool(
    "case_estimate_timestep",
    {
      description:
        "Read-only convective time-step estimate dt = safety * Courant * h / |U| for a mesh, with the length basis used (mean edge of the smallest element, its shortest edge when that element is thin, or a bounding-box volume/diagonal fallback when the mesh has no measurable elements — each reported with its limitation), flow-through time and, given endTime/outputInterval, step count, output-frame count and a rough storage range. Also returns a suggested end time (a stated multiple of the flow-through time, default 5) with the counts it implies, and warns when the case's end time is far shorter or more than three times longer. Guidance, not a stability guarantee for implicit, diffusive or structural solvers; zero velocity or a mesh with no usable bounds returns available:false with a reason. Arguments default to the saved case's problem values; nothing is written — apply a chosen step with case_write_state.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh (any supported format)"),
        refVelocity: z.number().optional().describe("Reference velocity magnitude (mesh units per second)"),
        courant: z.number().positive().optional().describe("Target Courant number (default 1)"),
        safety: z.number().positive().optional().describe("Safety factor (default 0.9)"),
        endTime: z.number().positive().optional().describe("Simulation end time, for step/frame counts"),
        outputInterval: z.number().positive().optional().describe("Simulated time between output frames"),
        flowThroughs: z.number().positive().optional().describe("Stated multiple of the flow-through time the suggestion aims at (default 5)"),
      },
    },
    runCancellable(caseEstimateTimestep)
  );

  server.registerTool(
    "case_write_state",
    {
      description:
        "Write a CaseState to <stem>.kratoscase.json next to the mesh (the extension's Problemtype sidebar picks it up automatically). The state is normalized by the tolerant case parser; malformed pieces degrade to defaults with warnings. `additionalSettings` is an object of solver-document name → raw JSON text (roadmap item 80), merged last into that document with JSON Merge Patch rules; `problemtype_describe` lists the valid document names.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        state: z.record(z.string(), z.unknown())
          .describe("The CaseState (start from problemtype_describe's defaultState)"),
      },
    },
    run(caseWriteState)
  );

  server.registerTool(
    "case_generate",
    {
      description:
        "Generate the Kratos simulation files and versioned preparation evidence next to the mesh: ProjectParameters.json, the materials JSON, MainKratos.py and kkss-preparation-v1.json — mirroring the extension's Generate button, including solver mesh-name adaptation (writes <stem>_case.mdpa when block renames are needed; the original mesh stays untouched). A non-.mdpa mesh is always converted to <stem>_case.mdpa first, since the solver reads .mdpa. Uses <stem>.kratoscase.json unless `state`/`casePath` is given; with only `problemtype`, generates from that problemtype's defaults. A state's `additionalSettings` map is merged last into each named solver document (roadmap item 80), and the applied changes are returned as `additionalSettings` when anything changed.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh (any supported format)"),
        problemtype: z.string().optional()
          .describe("Problemtype id (default: the state's problemtypeId; required when no state exists)"),
        state: z.record(z.string(), z.unknown()).optional().describe("Inline CaseState"),
        casePath: z.string().optional().describe("Path to a .kratoscase.json file"),
        workspaceDirs: WORKSPACE_DIRS,
        applyHandoffSuggestions: z.boolean().optional().describe("Apply suggested condition and material assignments from <mesh>.handoff.json before generating (roadmap item 72)"),
        handoffAnalysis: z.string().optional().describe("With applyHandoffSuggestions: the analysis of the CAD source file to use, when it holds several (case_validate lists them in handoffSuggestions.analyses)"),
      },
    },
    runCancellable(caseGenerate)
  );

  server.registerTool(
    "case_material_assign",
    {
      description:
        "Fill one SubModelPart's material from a catalog preset or explicit values, and write <stem>.kratoscase.json. A preset is applied as a SNAPSHOT: the resolved numbers plus the row's source, version and reference conditions are copied into the case, so editing the library afterwards never rewrites this case. " +
        "A preset that quotes kinematic viscosity and density fills DYNAMIC_VISCOSITY as μ = ρ·ν, exactly once per application; conversions and derivations are reported in the reply. " +
        "One material per SubModelPart — an existing assignment for that part is replaced. Refuses a law the problemtype does not declare, a preset that does not declare that law, and a value that cannot mean anything (a non-positive density or viscosity); those are the same checks case_validate reports and case_generate refuses on.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to (any supported format)"),
        lawId: z.string().describe('Material law id from problemtype_describe, e.g. "newtonian_3d"'),
        smpPath: z.string().describe('Slash-separated SubModelPart path, e.g. "Parts/Fluid"'),
        preset: z.string().optional().describe("Catalog preset id or name (see material_preset_list)"),
        values: z.record(z.string(), z.number()).optional().describe("Explicit variable values instead of a preset, e.g. {DENSITY: 998.2}"),
        problemtype: z.string().optional().describe("Problemtype id (default: the state's problemtypeId; required when no state exists)"),
        state: z.record(z.string(), z.unknown()).optional().describe("Inline CaseState to update instead of the sidecar"),
        casePath: z.string().optional().describe("Path to a .kratoscase.json file to update"),
        workspaceDirs: WORKSPACE_DIRS,
      },
    },
    run(caseMaterialAssign)
  );

  server.registerTool(
    "material_preset_list",
    {
      description:
        "The material preset catalog: the rows shipped with the extension plus every workspace library file under <workspace>/.kratos/materials/*.json. Each entry carries the law ids it is compatible with, its values with their units, its reference conditions (temperature, pressure) and its source — a published property, a handbook table or your own measurement. " +
        'Filter with `law` to see what a given constitutive law can be filled from, or `preset` for one entry; `outputPath` writes the selection as an importable JSON file. Problems with library files are reported rather than hidden.',
      inputSchema: {
        preset: z.string().optional().describe("One preset id or name; omit for the whole catalog"),
        law: z.string().optional().describe("Only presets that declare compatibility with this material law id"),
        outputPath: z.string().optional().describe("Write the selection as a JSON preset file (importable with material_preset_import)"),
        workspaceDirs: WORKSPACE_DIRS,
      },
    },
    run(materialPresetList)
  );

  server.registerTool(
    "material_preset_import",
    {
      description:
        "Install a JSON preset file, or a FreeCAD .FCMat material card (units converted, inherited parent cards read from around it, author and licence kept), into the material library of the first listed workspace folder (.kratos/materials/<id>.json), where the extension's Materials form and material_preset_list pick it up. Validates every entry first: a row without a source, a non-numeric value or a malformed document is refused and nothing is written. Refuses to overwrite a different file with the same id.",
      inputSchema: {
        path: z.string().describe("Path to a JSON preset file (one object, or {version, presets:[…]}) or a .FCMat card"),
        workspaceDirs: WORKSPACE_DIRS,
        source: z.string().optional().describe("Where the values come from, for a .FCMat card that names no source"),
      },
    },
    run(materialPresetImport)
  );

  server.registerTool(
    "case_run",
    {
      description:
        "Start a Kratos solve for a mesh (generates the case files first unless generate:false). " +
        "Before launching it asks the configured Python whether it can import every Kratos application the case needs and refuses naming the missing ones; when that check cannot run the launch proceeds and the driver checks them itself (exit code 3). " +
        "The server never OWNS the run: its stdout is the JSON-RPC transport and it exits with its client, so the solver is always spawned DETACHED, with stdout and stderr appended to <stem>.kratosrun.log, and it survives this process by construction. " +
        "waitSeconds (default 10, 0 = return at once) is how long to block for the exit — one knob, not a wait flag plus a timeout. " +
        "Expiry is NOT a failure: it returns status \"running\" with the pid and the log path and the run continues, because there is no server-side timeout and the client's own request timeout is a number this process cannot observe. The absence of exitCode is what says the run has not ended. " +
        "Poll case_status afterwards — note it reports \"detached\" for the same live run, because it has only a pid and pids are reused, where case_run holds the handle and can honestly say \"running\". " +
        "Refuses to start over a run that may still be active unless force:true. " +
        "Optional guards arms automatic stops (wall-clock seconds, divergence factor, plateau window + tolerance), persisted in the sidecar so any adopting window enforces them; a guard stop reads cancelled with stopGuard naming the guard, never converged. " +
        "Once this process exits nothing can record how a detached run ended, and case_status will report it orphaned rather than invent an exit code.",
      inputSchema: {
        threads: z.number().int().positive().optional().describe("Verified Kratos thread count, applied before constructing the solver; recorded in the execution receipt."),
        meshPath: z.string().describe("Path to the mesh the case belongs to (any supported format)"),
        python: z
          .string()
          .optional()
          .describe("Python interpreter to run (default: python3, or python on Windows)"),
        installPath: z
          .string()
          .optional()
          .describe(
            "Kratos installation folder, or a source checkout whose build is under bin/<config>. Omit for a pip-installed Kratos, which needs no environment changes."
          ),
        extraEnv: z
          .record(z.string(), z.string())
          .optional()
          .describe("Extra environment variables for the solver process"),
        scriptName: z
          .string()
          .optional()
          .describe("Script to run in the case folder (default: the driver the case was generated with, MainKratos.py for a single-physics problemtype)"),
        waitSeconds: z
          .number()
          .optional()
          .describe("Seconds to wait for the exit before handing off (default 10, 0 = do not wait, max 600)"),
        generate: z
          .boolean()
          .optional()
          .describe(
            "Regenerate the case files first (default true). Skipping risks solving a stale ProjectParameters.json, which fails silently rather than loudly."
          ),
        force: z.boolean().optional().describe("Start even if a run may still be active"),
        problemtype: z.string().optional().describe("Problemtype id, when generating"),
        casePath: z.string().optional().describe("Case state file (default <stem>.kratoscase.json)"),
        workspaceDirs: WORKSPACE_DIRS,
        requestId: z.string().optional().describe("Stable queue request ID. Requires ownerId and runDirectory; retries never dispatch twice."),
        ownerId: z.string().optional().describe("Owner identity required for request lookup and cancellation."),
        runDirectory: z.string().optional().describe("Fresh isolated workspace for this run; mesh and case state are snapshotted here."),
        isolate: z.boolean().optional().describe("Plan a fresh per-run workspace from requestId instead of naming runDirectory: <case folder>/runs/<stem>-<requestId>. Requires requestId and ownerId; the requestId must also be usable as a folder name (letters, digits, . _ -, no colon); a retry with the same requestId finds the same workspace and never dispatches twice."),
        studyId: z.string().optional().describe("Study label recorded with the run in kkss-preparation-v1.json (isolated runs only)."),
        clonedFrom: z.string().optional().describe("requestId of an earlier run these settings were cloned from; recorded as a label. The earlier run's files are never touched."),
        guards: z.any().optional().describe("Optional automatic stops, persisted in the sidecar so any adopting window enforces them: { wallClockLimitSeconds (seconds from start), divergenceFactor (above 1: latest residual reaching this multiple of the best so far, or a step with no usable residual), plateau: { windowFrames (at least 2), tolerance (absolute, per monitor unit) } }. Each stops through the cooperative ladder and records stopGuard; a guard stop reads cancelled, never converged."),
      },
    },
    run(caseRun)
  );

  server.registerTool(
    "case_stop",
    {
      description:
        "Stop the latest Kratos run for a mesh, by the pid in its <stem>.kratosrun.json sidecar. " +
        "First writes the cooperative stop file (<stem>.kratosstop) that a case generated by this extension watches between solution steps, so the solver leaves its loop through the normal Finalize and every written result is complete — on every platform, Windows included. If it does not answer within the grace period (or the script predates the file), it escalates SIGINT then SIGTERM then SIGKILL, returning which rung worked (outcome / stopRung): SIGINT is what python turns into KeyboardInterrupt, so finalizers run and the last result file closes rather than truncating. Without the stop file Windows has no graceful rung — signals are not real, so it is an immediate terminate. " +
        "Records the stop before signalling so the run is reported cancelled rather than failed. A run started in the EDITOR is stopped too, but the editor owns its process handle and writes the final status, so it may still be recorded as failed — the Stop button in the Kratos Runs view gives the right label. " +
        "A run that has already ended is never signalled: pids are reused, so signalling one that is not verifiably the recorded run could hit an unrelated process.",
      inputSchema: {
        meshPath: z.string().optional().describe("Path to the mesh the case belongs to (legacy latest-run lookup)"),
        requestId: z.string().optional().describe("Stable execution request ID"),
        ownerId: z.string().optional().describe("Must match the recorded request owner; mismatches are refused"),
        runDirectory: z.string().optional().describe("Isolated run workspace holding the durable receipt"),
      },
    },
    run(caseStop)
  );

  server.registerTool(
    "case_status",
    {
      description:
        "Report the latest Kratos run for a mesh: its status, exit code, command, pid, and a vtk_output/ summary (file count and latest step). " +
        "For a static case with load steps, loadShare is the share of the load carried by the last good step (1 = all of it). " +
        "For a Buckling case, buckling lists the load factors (status ok) or says why there is none (status no_result): never report a factor without its scope. " +
        "For an Earthquake case, earthquake lists the modes with their share of the mass, and the peak force on the ground and movement per axis. Report a direction whose complete is false as incomplete, and never report a peak without the scope. " +
        "For an Eigenvalues case that includes the effect of the loads, loadedFrequencies lists the frequencies in Hz without and with them. " +
        "Reads the <stem>.kratosrun.json sidecar the extension writes, so an agent can see what a run started in the editor is doing — the MCP server cannot own a solver itself (its stdout is the JSON-RPC transport and it exits with its client). " +
        "Statuses are reconciled against the OS rather than repeated: a record still marked running whose process is gone reports \"orphaned\", and one whose pid is alive reports \"detached\" — never \"running\", because pids are reused so liveness is a maybe. " +
        "\"none\" means no run has ever been recorded for this mesh. " +
        "When run guards are armed (case_run guards), echoes them and reports which guard fired as stopGuard.",
      inputSchema: {
        meshPath: z.string().optional().describe("Path to the mesh the case belongs to (legacy latest-run lookup)"),
        requestId: z.string().optional().describe("Stable execution request ID"),
        ownerId: z.string().optional().describe("Must match the recorded request owner"),
        runDirectory: z.string().optional().describe("Isolated run workspace holding the durable receipt"),
      },
    },
    run(caseStatus)
  );

  server.registerTool(
    "case_run_quantity",
    {
      description:
        "A parameter sweep as a table: one saved-monitor definition (a history entity monitor, a point, a region reduction, or a strain gauge — the same JSON case_monitors takes) evaluated once per isolated run, one row per run with the case settings that DIFFER between the runs as columns (read from each run's kkss-preparation-v1.json, like case_compare). The value is the monitor's last evaluated frame. A run that is not terminal, has no receipt or wrote no frame is a row with a reason and no value. Read-only; .csv outputPath writes the table with the parameter columns first.",
      inputSchema: {
        runs: z.array(z.string()).min(1).describe("Run directories (or their .kkss-execution.json files)"),
        monitor: z.any().describe("A monitor definition: {id, name?, source:{type:'history'|'point'|'region'|'strainGauge', ...}}"),
        outputPath: z.string().optional().describe("Write the table as .csv"),
        plotParameter: z.string().optional().describe("Dotted path of a numeric case parameter (e.g. assignments.0.values.modulus), or \"auto\" for the first one: also returns `plot`, an inline plot recipe of the value against it (open it with plot_dataset or the Plots pane)"),
      },
    },
    runCancellable(caseRunQuantity)
  );

  server.registerTool(
    "case_compare",
    {
      description:
        "Compare two saved isolated runs of a case (or of cases sharing a source folder) without confusing them by file name. " +
        "Each side is a run directory (or its .kkss-execution.json): the comparison reads the execution receipt and the kkss-preparation-v1.json manifest that run wrote, so it is meaningful after a window reload and after switching the active case. " +
        "Reports: the identity each side records (requestId, ownerId, jobId, state), whether both describe the same source mesh bytes, problemtype, settings and CAD export revision, every differing setting as a dotted path with its two values, per-role artifact counts, artifacts that only one side has, outputs whose frozen revision differs (same name, different bytes), and paired outputs whose bytes neither side pinned a revision for (unverified, never reported as unchanged). " +
        "Refuses (comparable:false with problems) when a side is not a terminal isolated run, has no receipt, or both sides name the same directory: a live run's outputs are still changing and a legacy in-folder sidecar never recorded which bytes belonged to it. " +
        "Read-only: it never hashes today's outputs to upgrade a legacy receipt, and never starts, stops or rewrites anything.",
      inputSchema: {
        left: z.string().describe("First run directory, or the path of its .kkss-execution.json"),
        right: z.string().describe("Second run directory, or the path of its .kkss-execution.json"),
        quantity: z.any().optional().describe("Optional saved-monitor definition (same JSON as case_run_quantity's monitor) evaluated once on each side; the result gets a `quantity` table with one row per run"),
      },
    },
    runCancellable(caseCompare)
  );

  server.registerTool(
    "case_convergence",
    {
      description:
        "The solver convergence history of a case: per-step residual norm, convergence ratio, nonlinear iteration count and the solver's own converged flag, read from kkss-convergence-v2.jsonl beside the mesh (written by the generated MainKratos.py of the built-in problemtypes, including the FSI/CoSimulation coupling-iteration adapters and the generic user-defined JS/Python adapter `kkss.generic-convergence`). " +
        "Progress, completion, per-step convergence and the verdict are reported separately. The verdict is conservative: \"converged\" needs a completed run (an end record) whose evaluated steps all met the criterion; a run with no end record is \"incomplete\" however good its last residual; " +
        "an exception in the solve hook is \"solver-error\" — an unknown outcome, never proof of divergence; \"unavailable\" means no criterion was evaluated (a linear strategy) or nothing readable was written. When no file exists, `supported`/`adapter` and a reason distinguish a case whose adapter is unsupported (for example `case_optimization`) from a supported case that has not run yet. " +
        "A residual the solver did not publish is null, never 0, and its unit is undeclared (the norm depends on the criterion; see residualDefinition). A step counter that goes backwards starts a new segment (restarts). " +
        "`rows` is at most `limit` rows (default 200, max 10000), keeping the first, last and the not-converged/errored steps when it decimates; `outputPath` ending in .csv writes the full-resolution table. " +
        "Read-only: it never starts, stops or reconciles anything beyond reporting the run status the sidecar implies.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        limit: z.number().int().min(2).max(10000).optional().describe("Maximum rows returned (default 200)"),
        outputPath: z.string().optional().describe("Write the full history as .csv"),
      },
    },
    run(caseConvergence)
  );

  server.registerTool(
    "case_export_results",
    {
      description:
        "Convert a case's solver output (the VTK frames in vtk_output/) to other meshio++ formats. The solver always writes VTK; this is the post-run conversion. " +
        "A time series becomes ONE file for `.xdmf`/`.xmf` (a single static mesh) and `.pvd` (an index plus one file per step); every other format gets one file per step named after the frame. " +
        "An XDMF whose mesh changes between steps falls back to one file per step with a warning. `formats` defaults to the case's saved output.exportFormats; `folder` (default `converted`, relative to the case folder) must not be inside the solver output folder. " +
        "A format that cannot be written is reported under `skipped` with the reason and never stops the others. The extension runs the same conversion automatically when a run finishes.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        formats: z.array(z.string()).optional().describe('Extensions such as ".xdmf", ".pvd", ".exo", ".msh", ".med" (default: the case\'s saved exportFormats)'),
        folder: z.string().optional().describe("Output folder, absolute or relative to the case folder (default \"converted\")"),
      },
    },
    runCancellable(caseExportResults)
  );

  server.registerTool(
    "case_optimization",
    {
      description:
        "The progress of a Structural Optimization case (OptimizationApplication): the per-iteration summary the optimizer's ascii output process writes (the file named in the case's optimization_parameters.json, summary.csv by default), parsed with the reader the Kratos Runs row and the Optimization progress panel use. " +
        "Returns the problem formulation, the objective's current value and change from its initial value, each constraint's value and standardized value (satisfied when <= 0; unknown when the column is absent), and a verdict: finished, stopped (the cooperative stop finalizes the run), running, incomplete (no end-of-file marker: killed or crashed) or no-data. " +
        "`rows` is at most `limit` evenly spaced rows (default 200); `outputPath` ending in .csv writes every row. Read-only.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        limit: z.number().int().min(2).max(10000).optional().describe("Maximum rows returned (default 200)"),
        outputPath: z.string().optional().describe("Write the full summary as .csv"),
      },
    },
    run(caseOptimization)
  );

  server.registerTool(
    "case_optimization_cad",
    {
      description:
        "The optimized geometry of a Structural Optimization case (OptimizationApplication) as CAD (STEP): the latest finished design-field frame (the folder the case's optimization_parameters.json names, Optimization_Results/ by default) written through the .step pipeline — fitCad into a real B-rep on a closed triangle skin (the B-rep also written beside it as <stem>.cad.json), the faceted solid otherwise. " +
        "`shape` (default) writes the frame mesh — vertex morphing moves the nodes, so the frame IS the optimized geometry. `topology` contours `densityField` (required there; an Elemental field is averaged to the nodes) at `threshold` (a field value, default half of full material; always reported because it defines the solid) into the solid first. Refusals name the cause: no optimization case, no design fields (VTU output off), no frames yet, an unknown density field (the frame's scalars are listed), a threshold the field never crosses, or a mesh with no skinnable surface.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        mode: z.enum(["shape", "topology"]).optional().describe("Which solid to write (default shape)"),
        densityField: z.string().optional().describe("Topology only: the scalar field to contour (required there)"),
        threshold: z.number().optional().describe("Topology only: material at or above this field value (default: half of full material, taken from the case's materials file for DENSITY)"),
        thresholds: z.array(z.number()).optional().describe("Compare cuts instead of writing: one to six fractions of full material, e.g. [0.3, 0.5, 0.7]. Returns for each the volume kept, the number of loose pieces, the share left of every support and load region of the case, and the field value to pass as threshold to export it. Writes nothing; strength is not checked. Needs densityField."),
        fitCad: z
          .union([z.boolean(), z.record(z.string(), z.unknown())])
          .optional()
          .describe(
            "false = skip fitting, write the faceted solid. An object carries fitCad options: tolerance (number; <=0 automatic), exactEdges (bool), types (array of plane/sphere/cylinder/cone/torus), meshDeflection (number), maxDemotionRounds (int), freeform (bool), freeformDegree (3-8), freeformMaxControl (int), freeformSplit (bool), fillets (bool), threads (bool), and from meshio++ 17.13.0 the freeform pipeline: freeformMode (legacy|adaptive|network|auto; default legacy keeps every output as before), freeformParameterization (auto|projection|lscm|harmonic), extraordinaryVertex (g0|g1|g1x|g1xx), localRefine (knots|thb), freeformG1ToleranceDeg, freeformMaxControlPoints, layoutTargetPatchSize, layoutMaxValenceDeviation, resegmentRounds, layoutSnapToFeatures, validateBySurfaceSampling; refineSegmentation (bool; refine the patches before fitting) with refineTolerance (fraction of the bounding-box diagonal, kernel default 0.001); unknown keys are refused by the kernel. ADVICE for a rough or organic skin (an optimizer's output, a scan), where the defaults leave almost everything faceted: try {refineSegmentation: true, refineTolerance: 0.002} first — on a 22k-triangle optimized hook it took the faceted area from 94.7% to 41.9% in about three minutes, with the solid up to ~0.4% of the diagonal from the skin. The freeform modes are slower still (8-12x on a 3000-triangle copy of that skin, with a larger deviation) and can run for tens of minutes on a large one. The fit measures the solid against the skin it was fitted from by default (faceDeviation, meshio++ 17.11.0), and the export then states how far the solid lies from that skin and whether it came out closed; faceDeviation:false switches the measurement off."
          ),
        outputPath: z.string().optional().describe("Output .step file (default <case>_optimized.step in the case folder)"),
        excludeNewest: z.boolean().optional().describe("Drop the newest frame (a killed run can leave it half-written)"),
      },
    },
    run(caseOptimizationCad)
  );

  server.registerTool(
    "case_rom",
    {
      description:
        "The results of a ROM case (RomApplication): the number of modes from rom_data/RomParameters.json, the singular-value decay, the HROM element and condition ids (Kratos entity ids), the sampled parameters (RomSamples.json), the per-analysis progress the generated driver records and its end summary (stopped runs leave a partial database). " +
        "Lists are bounded by `limit` (default 200). Read-only.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        limit: z.number().int().min(2).max(10000).optional().describe("Maximum list lengths returned (default 200)"),
      },
    },
    run(caseRom)
  );

  server.registerTool(
    "case_monitors",
    {
      description:
        "Saved monitors of a case: named quantities stored in <stem>.kratosmonitors.json beside the mesh and evaluated over the case's SAVED result frames with the plotting library's own extraction, plus an optional solver-live stream written by the generated driver (`liveInterval` samples a monitor every Nth solver step independently of the VTK cadence). " +
        "A monitor is a point value at an entity (source.type \"history\": kind Nodal/Elemental/Conditional, entityId, variable), a Nodal field interpolated at fixed coordinates (source.type \"point\": variable, coordinates [x,y,z]; survives remeshing, a gap where the point is outside the mesh), a regional quantity (source.type \"region\": kind, variable, operation min|max|mean|sum|boundaryMean|boundaryIntegral|pressureForce|pressureMoment|flux|reactionMoment, optional submodelpart, component, orientation, referencePoint, thickness, pressureOffset, pressureDensity), or a virtual strain gauge (source.type \"strainGauge\": variable (Nodal displacement), coordinates [x,y,z], direction [x,y,z], exactly one of radius or gaugeLength; the uniform strain best fitting the region's displacements, with axial/principal strains, angle and fit error). " +
        "Optional `stride` thins the saved frames after the fact (every Nth, first and last always kept); optional `unit` is a label only and nothing is converted. " +
        "Actions: `list` (default), `set` (add or replace by id, validated), `remove` (by id), `evaluate` (all monitors, or `ids`). " +
        "Evaluation reads the case's CURRENT saved outputs and returns `live` (the solver-live stream, or `liveAvailable: false` with a reason): it makes no run-ownership claim (the runId is only a label from the latest-run sidecar), and when the latest run did not finish its newest saved frame is left out and `partial` is true. " +
        "The solver-live hook samples `history` monitors and region sources boundaryMean/boundaryIntegral/mean/min/max/sum; `point` and `strainGauge` monitors stay saved-frame sources and are reported as unsupported with a reason rather than given invented live values. " +
        "To evaluate a specific isolated run instead, pass `run` (the binding returned by plot_run_bind) and `resultPath` (the bound result file): the receipt and the source/companion content revisions are verified before and after the scan, a changed or substituted run fails, and `verifiedRun` is returned. " +
        "A field, entity, region or frame that is missing is a null gap, never 0; diagnostics say which. `rows` is at most `limit` per monitor (default 200); `outputPath` ending in .csv writes the full-resolution table for all evaluated monitors. " +
        "Only set/remove write the sidecar (never over a file this version cannot parse or that a newer version wrote); evaluate is read-only.",
      inputSchema: {
        meshPath: z.string().describe("Path to the mesh the case belongs to"),
        action: z.enum(["list", "set", "remove", "evaluate"]).optional().describe("Default list"),
        monitor: z.unknown().optional().describe("For set: {id, name?, source, stride?, unit?, note?}"),
        id: z.string().optional().describe("For remove (and a single-monitor evaluate)"),
        ids: z.array(z.string()).max(64).optional().describe("For evaluate: only these monitors"),
        limit: z.number().int().min(2).max(10000).optional().describe("Maximum rows per monitor (default 200)"),
        outputPath: z.string().optional().describe("Evaluate: write the full table as .csv"),
        run: z.object({ recordPath: z.string(), runId: z.string(), ownerId: z.string(), requestId: z.string(), receiptRevision: z.string(), sourceRevision: z.string() }).optional().describe("Evaluate against this verified isolated run (from plot_run_bind)"),
        resultPath: z.string().optional().describe("With run: the bound result file"),
      },
    },
    async (args, extra) => {
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify(await caseMonitors(args as never, plottingExecution(extra)), null, 2) }] };
      } catch (err) {
        return { content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }], isError: true };
      }
    }
  );
}
