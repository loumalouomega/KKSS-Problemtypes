# Running Kratos Simulations

The **Problemtype** sidebar section turns any mesh preview into a case builder: pick a physics problemtype, fill in the solver settings, assign boundary conditions and materials to SubModelParts, and the extension generates everything a [Kratos Multiphysics](https://github.com/KratosMultiphysics/Kratos) run needs — then launches it in an integrated terminal. The mesh need not be an `.mdpa`: a mesh in any other format is converted to a `<name>_case.mdpa` case mesh on Generate, since the solver reads `.mdpa`.

![The Problemtype section: the Structural problemtype selected, the Problem data form, condition assignments (Body/Parts, a fixed Displacement, Self weight, a Surface pressure) and a LinearElastic3DLaw material bound to SubModelParts of the previewed mesh, with the Generate / Run / Open results actions below](https://raw.githubusercontent.com/loumalouomega/VSCode-MDPA-Preview/master/images/problemtype.png)

## What gets generated

Clicking **Generate case files** writes three files next to the mesh:

| File | Contents |
|---|---|
| `ProjectParameters.json` | The full Kratos parameters document: `analysis_stage`, `problem_data`, `solver_settings` (pointing at your mdpa), `processes` (your condition assignments) and `output_processes` |
| `<Problemtype>Materials.json` | One `properties` entry per material assignment (`model_part_name`, constitutive law, variables) |
| `MainKratos.py` | The generic launcher: reads the JSON, imports the `analysis_stage` module and runs the simulation |

Output is always configured through Kratos' [`vtk_output_process`](https://github.com/KratosMultiphysics/Kratos/blob/master/kratos/python_scripts/vtk_output_process.py), so results land in a `vtk_output/` folder that this extension can preview directly — including [time-series playback](./timeline) that extends live while the solver is still writing steps.

Your form choices are auto-saved to `<name>.kratoscase.json` next to the mdpa and restored the next time you open the preview. The file is plain JSON — commit it to version control to share the case setup.

## Configure the Kratos location

Open **Settings → Extensions → Kratos MDPA Preview** (or search `kratos.` in settings):

| Setting | Meaning |
|---|---|
| `kratos.pythonPath` | Python executable used to run cases. Empty = `python3` (`python` on Windows) |
| `kratos.installPath` | Root of a **compiled** Kratos build (the folder containing `KratosMultiphysics/` and `libs/`, or a source checkout — see below). Leave empty for a pip-installed Kratos |
| `kratos.extraEnv` | Extra environment variables for the run terminal, e.g. `{"OMP_NUM_THREADS": "4"}` |
| `kratos.problemtypes.extraPaths` | Directories scanned for [user problemtypes](./problemtype-authoring) (default `.kratos/problemtypes`) |

Two common setups:

- **pip-installed Kratos** (recommended): `pip install KratosMultiphysics-all` into any Python, point `kratos.pythonPath` at that interpreter, leave `kratos.installPath` empty.
- **Custom-compiled Kratos**: run **Kratos Case: Select Kratos Installation Folder…** from the Command Palette and pick either the install root (the directory holding `KratosMultiphysics/` and `libs/`) or your Kratos **source checkout** — an in-tree build under `bin/Release` (or `RelWithDebInfo`/`Debug`/`FullDebug`) is detected automatically. The command validates the layout and writes `kratos.installPath` (workspace settings when a workspace is open). The run terminal then gets `PYTHONPATH` plus the platform's shared-library path (`LD_LIBRARY_PATH` on Linux, `DYLD_LIBRARY_PATH` on macOS, `PATH` on Windows). Note macOS System Integrity Protection strips `DYLD_*` variables for protected binaries — a pip install avoids the issue entirely.

### Several runs at once

On Linux, a run sets `GOMP_SPINCOUNT` to `1000`. Threads without work then go to sleep soon, instead of keeping the processor busy. Without it, two runs at once slow each other down: two small cases on four cores took 23 s each, and take 3.2 s with it. A single run keeps its speed.

To choose for yourself, set `GOMP_SPINCOUNT` or `OMP_WAIT_POLICY` in `kratos.extraEnv` or in the environment that VS Code or KKSS starts from. Nothing is set for you then.

## Check installed solver settings

Use `case_validate` with `checkInstall: true` and the Python executable for the target installation. The probe checks the primary document and declared solver companions, including **Additional solver settings**, without starting a solve or importing modules named by the case. For example, `solver_settings.max_iteraton` suggests `max_iteration` when the installed solver publishes that key.

Look for `solver-default` warnings in `findings`. They do not block generation. Under `install.defaults`, `checked` lists the sections compared and `different` lists paths with non-default values. A difference can be intentional. Treat `unchecked` paths as **not checked**, including when Python or Kratos is unavailable.

The case panel makes the same check when **Additional solver settings** holds something, and lists its warnings under **Preflight** before you run the case.

The check covers the direct keys of serial solvers, contact and coupled ones included, of every solver inside a coupled one, of a CoSimulation coordinator with its predictors, accelerators, convergence criteria, transfer operators and solver wrappers, and of processes. For example, a warning at `ProjectParametersCFD.json.solver_settings.fluid_solver_settings.echo_level` refers to the fluid participant. JSON types are compared where a class publishes its defaults. Most processes keep theirs in their constructor; those are read from the installed source, which is never run, and only their keys are checked. Compiled processes, MPI solvers, deeper options and the contents of lists remain unchecked. An empty warning list alone does not establish that the case will run.

## Build a case

1. Open the mesh in its preview (`.mdpa` or any other mesh format) and expand the **Problemtype** section.
2. Pick a problemtype from the dropdown, which is grouped by family (see [Built-in problemtypes](#built-in-problemtypes)).
3. Fill the solver cards: the **Problem data** section is split into collapsible groups (Time, Formulation, Solver, Convergence, Parallelism…), advanced options are folded under *Advanced*, and a card keeps its open/closed state while you edit.
4. Under **Conditions**, pick a condition and a SubModelPart and press **+**:
   - Assign the **Body / Parts** pseudo-condition to your domain SubModelPart(s) — it marks the computing domain and emits no process.
   - Assign boundary conditions (displacement, inlet, temperature…) and loads to boundary SubModelParts. Each assignment shows its parameter fields inline; **×** removes it.
5. Under **Materials**, assign a constitutive law to each Parts SubModelPart and adjust its variables — or pick a **material preset** and let it fill the row (see below).

The panel follows the order of GiD's data tree, with a separator and an icon for each stage: header (problemtype, description, summary chips), **Parts**, **Materials**, **Initial conditions**, **Boundary conditions**, **Loads**, the solution cards, **Additional settings** (last of the solution stage), **Output (VTK)** and the **Generate / Run / Results** actions. Conditions are listed under their branch with a count, and the condition picker offers them grouped the same way.

## Case parameters and expressions

The **Parameters** card holds named values as `name = expression` rows (for example `L = 2[m]`) with a live preview of the resolved value and its dimension, and saves them in the case file's `parameters` table. Any numeric field accepts an expression over those names (`L/2`) or a value with a unit (`10[mm]`, `20[degC]`), including each component of a vector field; a plain number is still stored and restored as a number, and a bad name or dimension is reported in the field. Numeric fields are text inputs with no spinner arrows (a decimal keypad is requested on touch devices), so units, parameters and expressions fit in the same control.

## Built-in problemtypes

The built-ins track [GiDInterface](https://github.com/KratosMultiphysics/GiDInterface) (baseline `36c552f`, see [Syncing with GiDInterface](./gidinterface-sync)).

| Family | Problemtypes |
|---|---|
| Solids & structures | **Structural Mechanics** — small/large displacement, mixed, shell, beam, truss and cable formulations; static, dynamic (Newmark/Bossak) and eigenvalue analysis; mortar contact and mesh tying (see [Contact](./contact)) |
| Porous media | **GeoMechanics (U-Pw)** — soil consolidation (FIC, equal or different order), steady seepage, K0 or self-weight initial stress and an excavation stage, linear elastic and Mohr-Coulomb soils |
| Particles | **DEM (particles)** — seeded spheres/circles, rigid walls, particle injectors and pre-placed clusters; **MPM (material point)** — body/grid split files, slip/particle loads, coupling and particle boundaries, axisymmetric/UP and linear, hyperelastic, fluid, Mohr-Coulomb and Cam-Clay laws |
| Fluids | **Fluid Dynamics** (monolithic QSVMS/DVMS/FIC/legacy VMS/weakly compressible/axisymmetric/P2-P1, Stokes and fractional step; wall law, periodic boundaries, non-Newtonian Bingham and Herschel-Bulkley fluids; force, aerodynamic-coefficient, pressure-coefficient and y+ monitors), **Compressible Fluid**, **Embedded Fluid**, **Turbulent Flow (RANS)** (k-epsilon, k-omega or k-omega SST with the wall function), **Two Fluids** (a level-set interface between two fluids), **Free Surface** (edge-based level set), **Potential Flow**, **Shallow Water** (three solvers) |
| Thermal | **Convection-Diffusion** |
| Electric | **Electrostatics** — field, charge and capacitance between electrodes (see [Electrostatics](#electrostatics)); **Resistive (Joule) heating** — temperature of conductors that carry a direct current (see [Resistive heating](#resistive-heating)) |
| Coupled physics | **Buoyancy** (Boussinesq natural convection), **Conjugate Heat Transfer** (fluid + solid), **Thermo-Mechanical** (two-way conduction ⇄ thermal strain on one shared mesh), **Fluid-Structure Interaction** (partitioned Dirichlet-Neumann over an ALE mesh), **Generic Coupling (CoSimulation)** (weak or strong coupling of the fluid and structural solvers, optional ALE), **Particles on a structure (DEM)** (see [Particles on a structure](#particles-on-a-structure)) — see [Coupled Simulations](./coupled-simulations) |
| Reduced-order models | **ROM · Structural Mechanics**, **ROM · Convection-diffusion**, **ROM · Fluid Dynamics**, **ROM · Potential Flow** (RomApplication's `RomManager`: POD basis and HROM over a sampled parameter space) — see [Reduced-Order Models](./reduced-order-models) |
| Optimization | **Structural Optimization** (OptimizationApplication: material, shell thickness, vertex-morphing shape and SIMP topology controls; gradient and projection algorithms) — see [Structural Optimization](./optimization) |
| Workflow | **Flowgraph** node editor |

### Coupled problemtypes

A coupled problemtype has several **domains** (for example *Fluid* and *Structure*). Each domain has its own Parts condition, conditions, materials and mesh: Generate writes one `ProjectParameters.json` plus `<name>_Fluid.mdpa`, `<name>_Structural.mdpa`… sliced from the mesh you have open by the SubModelParts you assigned to each domain, and one materials file per domain. The interface between the physics is marked with an *interface* condition on each side (FSI: *FSI fluid interface* / *FSI structure interface*; Conjugate Heat Transfer: *Fluid thermal interface* / *Solid thermal interface*); Generate refuses a case missing a domain's parts or either interface half, naming what to fix, and writes nothing. For FSI and CoSimulation the interface sides must also pair one-to-one, carry boundary cells of the right dimension and overlap in space; [Coupled Simulations](./coupled-simulations) lists every check, the CoSimulation options and how coupling iterations reach the convergence history. Thermo-Mechanical is the exception: both domains read the one shared case mesh (the solver clones it into the thermal model part on shared nodes), there is no interface marking, and Generate refuses a non-thermal structural law by name because it would silently decouple the thermal strain.

::: warning Solver verification coverage
The fluid, structural, thermal, contact, coupled FSI/CoSimulation, optimization/ROM, DEM/MPM and GiD-flow harnesses run generated cases against real Kratos installs (`scripts/verify-*.mjs`, summarized under the verification sections below and in `CHANGELOG.md`). Every generated driver checks that the Kratos applications the case needs can be imported before it starts, and **Run** asks the configured Python first, refusing with the missing applications named; `case_validate` with `checkInstall: true` reports them before generation. GiD's Dam, PFEM and Stent apps are not provided.
:::

## Material presets

A material preset is a **set of parameter values with a source**, not a constitutive law. The law still decides which variables exist and in which units; the preset supplies the numbers and says where they came from, at what reference conditions.

The Materials form carries a **searchable catalog**, filtered to the constitutive law of the row you are adding. About sixty-five rows ship with the extension, each with its units, reference conditions and a citation:

| Family | Fits | Rows |
|---|---|---|
| Fluids | `Newtonian3DLaw` / `2DLaw` | water at 20/40/60/80 °C, seawater, glycerol, ethanol, mercury, dry air at 0/20/40 °C |
| Structural solids | `LinearElastic3DLaw`, plane strain, plane stress | structural steel, reinforcing steel and stainless steel (Eurocodes), ductile iron, aluminium (EN 1999, 6061-T6, 7075-T6, 2024-T3), Ti-6Al-4V, Inconel 718, copper, magnesium AZ31B, concrete C25/30 · C30/37 · C40/50, softwood C24 and glulam GL24h, soda-lime glass, PMMA |
| Thermal | convection-diffusion material | water, air, aluminium, copper, iron, carbon and stainless steel, titanium, nickel, brass, concrete, glass |
| Roughness | shallow-water Manning | concrete finishes, excavated earth, natural streams, floodplain grass and crops (Chow, *Open-Channel Hydraulics*) |
| Kratos GiD defaults | all of the above | the materials the [Kratos GiD interface](https://github.com/KratosMultiphysics/GiDInterface) offers (steel, aluminium, dam concrete and soil, sand, water, air, gold, grass…), for cases moving over from GiD |

Structural rows are quoted the way their source prints them (`E = 210 GPa`) and converted to the law's Pa on apply. A structural row carries **density, Young's modulus and Poisson's ratio only**: the thickness of a plane law belongs to the model and is left alone, and yield stress, hardening or thermal expansion are not part of a linear-elastic law, so they are not carried. Two caveats are written into the rows themselves: timber is orthotropic and is offered only as an *isotropic* approximation, and the GiD defaults are the Kratos team's tutorial numbers, not handbook values (steel there is 206.9 GPa, against 210 GPa in EN 1993-1-1). Two GiD rows are left out on purpose — rubber, whose Poisson ratio of 0.5 is singular for a linear-elastic law, and the GeoMechanics "Dirt"/"Sand" entries, which are copies of steel and aluminium.

Choose a preset, choose a law and a SubModelPart, and press **+**. The water and air rows at 20 °C quote *kinematic* viscosity rather than dynamic, so the extension derives **μ = ρ·ν** — the status line shows the multiplication, and the material row then reads with the preset's name, source and reference conditions. This happens **exactly once per application**: applying the same preset again replaces the value rather than compounding it, and a preset that quotes μ directly is used as given.

- **A preset names the laws it fits.** It is refused — not partly applied — on a law it does not declare, so a fluid density can never half-fill a structural material.
- **Units convert, or the preset does not apply.** `g/cm³`, `kg/L`, `cP`, `mPa·s`, `cSt`, `mm²/s`, `GPa`, `MPa`, `psi`, `mm` and more are recognised in both directions. A pair that is not the same physical quantity (a density into a viscosity field) is refused with a reason rather than passed through, and a value whose unit cannot be established on either side is only accepted as an exact match.
- **Your own rows** live as JSON in the workspace — `.kratos/materials/*.json` by default, or wherever `kratos.materials.extraPaths` points. A file holds one preset or `{"version": 1, "presets": [ … ]}`. **import presets…** copies a file in; **save as preset** on a material row writes one out from the values on screen; and a row can be exported to share. A file that cannot be read is reported in the form rather than silently ignored, and a row with no `source` is rejected — a catalog entry that cannot cite anything is not an entry.
- **FreeCAD material cards** (`.FCMat`) import the same way. Density, elastic, thermal and viscosity values are converted to SI, parent cards are read from the folders around the chosen one, and the author and licence go into the preset. A card that names no source asks for one. Units the reader does not know and missing parents are reported.

```json
{
  "version": 1,
  "presets": [
    {
      "id": "engine-oil-40c",
      "name": "Engine oil (40 °C)",
      "laws": ["newtonian_3d"],
      "values": { "DENSITY": 876, "KINEMATIC_VISCOSITY": 1e-4 },
      "units": { "DENSITY": "kg/m³", "KINEMATIC_VISCOSITY": "m²/s" },
      "reference": { "temperature": 40, "temperatureUnit": "C" },
      "source": { "name": "ISO 3448 VG 100", "version": "1992" }
    }
  ]
}
```

- **Each case keeps a snapshot.** Applying a preset copies the resolved values plus the source, version and reference conditions into `<mesh>.kratoscase.json`. Editing the material afterwards changes the case, never the snapshot; editing or deleting the library file never rewrites a case that already used it. When the library row has since changed, the material says which variables differ and offers an explicit **re-apply** — it never happens on its own. `Save problem…` and the MCP `problem_pack` carry the snapshot with the case, so a shared problem arrives with its provenance intact.
- **A material that cannot mean anything will not generate.** An undeclared law, a preset paired with a law it does not fit, and a non-positive density, viscosity or Young's modulus are reported in the row and refused by **Generate** (and by `case_validate` headlessly), instead of being written out for Kratos to fail on. A physically impossible Poisson ratio stays a warning.

6. Under **Output (VTK)**, choose the file format, output cadence and the nodal variables to write. A structural case with contact pairs offers the mortar results (`AUGMENTED_NORMAL_CONTACT_PRESSURE`, `WEIGHTED_GAP`, …) as one-click additions to the nodal list (see [Contact](./contact)).
7. If the solver needs a setting the form does not offer, open **Additional settings** — the last card of the Solution stage — and write a JSON object for the document it belongs in (see [Additional settings](#additional-settings)).
8. **Generate case files** — the generated `ProjectParameters.json` opens for inspection. Warnings (e.g. an assignment referencing a SubModelPart that no longer exists) surface as notifications.

**Preflight.** Under the Run buttons, a **Preflight** card re-checks the case as you edit it or as the mesh changes. A dry run of Generate supplies its errors (so a case with no error generates), and on top it lists, most severe first:

- **Errors** — a SubModelPart that is not in the mesh, a condition the problemtype does not declare, and everything Generate refuses on (unusable material values, bad time stepping, a missing coupled-domain interface, an unusable contact pair or option).
- **Warnings** — a computing part with no material, a material that sits off the computing parts, an assigned SubModelPart that is empty or has none of the entities its condition acts on, Properties ids the mesh does not define, and mesh-wide quality problems (bad-band metrics, inconsistently wound or zero-area surface faces).
- **Notes** — empty or unused SubModelParts, isolated nodes, defined-but-unused Properties.

A row that names a SubModelPart is clickable and frames that part in the viewport. Quality checks are skipped above 50 000 cells in the sidebar (the Quality panel still gives the full report). Headlessly, `case_validate` returns the same findings.

A `condition-shared-nodes` warning (two conditions fixing the same variable on shared nodes) also marks the two assignment cards themselves: each badge names the other condition and SubModelPart, both processes' positions in the generated process list, which one wins (or that both fix the same value) and how many nodes they share. Clicking a badge selects all shared nodes in the viewport. The badges are drawn from the finding's data after the cards render, so they never interrupt an edit, and the next report after fixing or removing an assignment clears them.

## Additional settings

The **Additional settings** card, collapsed at the bottom of the Solution stage, holds one raw JSON box per solver document the problemtype writes: `ProjectParameters.json` for a single-physics problemtype, and one box for each participant document of a coupled one (CoSimulation: `ProjectParametersCoSim.json`, `ProjectParametersCFD.json`, `ProjectParametersCSM.json`). It exists for what the form does not declare — a linear-solver factory option, a process a newer Kratos version added, a flag the GiD writer omits.

- **The patch is merged last.** It is applied after the form, the conditions, the materials, the output settings and every problemtype hook, with [RFC 7386 JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7386) rules: objects merge key by key, an array or scalar replaces what was there, and `null` removes a key. The materials files and the generated driver are never touched.
- **The text is the case.** A half-typed value is stored as typed in `<name>.kratoscase.json`, so reopening the case shows exactly what was written. An empty box is not an entry: Generate produces a byte-identical document to a case without the card, asserted for every built-in.
- **A bad box refuses Generate.** Invalid JSON, a value that is not an object, or the keys `__proto__`, `constructor` and `prototype` are reported in the box with their line and column, and Generate writes nothing until it is fixed. An entry naming a document the problemtype does not write is refused with the valid names listed.
- **Preflight lists what the patch changes.** Each added path is an information row (`Additional settings add \`solver_settings.echo_level\` = 0 to \`ProjectParameters.json\``); a path the form already writes — including one the patch removes — is a warning, because the patch wins. The row names the document path, not the sidebar field, since the generator keeps no path-to-field map. `case_validate` returns the same overridden paths as `overrides`, one per document and path with its `set`/`remove` action.
- **Applications are checked after the merge.** The required-applications scan reads the patched documents, so a linear solver or process the patch names is import-checked like one the form writes. A key Kratos itself rejects is the solver's error at run time, not Generate's.
- **The patch is evidence.** It is part of the case state, so `kkss-preparation-v1.json` records it under `settings` (and its hash in `settingsRevision`), `effectiveParameters` holds the merged primary document, and `case_compare` reports a changed patch as a setting difference under `additionalSettings.<document>`.

```json
{
  "solver_settings": {
    "linear_solver_settings": {
      "solver_type": "amgcl",
      "tolerance": 1e-10
    }
  }
}
```

A coupled problemtype declares its documents with `solverDocuments` (see [Authoring Problemtypes](./problemtype-authoring#coupled-problemtypes-domains)); a case naming any other document is refused rather than silently ignored.

## Material tables: plot, drag to edit, preview

A law variable that holds a table (the temperature-dependent viscosity's `T,mu; …` text) edits as a grid **and** as a plot beneath it, with the table's own variables on the axes. The two are one table: typing in the grid moves the points, and dragging a point rewrites the grid and the saved case.

- **Drag** a point to move it. The input column must increase (Kratos interpolates the table in order), so a point stops before its neighbours; the output is free. The axes are held still while you drag and re-fit when you let go.
- **Keyboard**: tab to a point, then the arrow keys nudge it (Shift for ten times the step) and **Delete** removes it. The readout under the plot names the values.
- **Double-click** empty space inside the plot to add a point at that position, in input order. A second point at an input that already has one is refused, because a table cannot give two outputs for one input.
- A row that does not parse stays in the grid, flagged, but is not drawn; with fewer than two drawable rows the plot shows a hint instead of an empty frame. Values written back are rounded to six significant digits so a drag leaves tidy text.

**Preview tables** (on the Materials form, when a material has a table) plots every table of the case on screen in the Scientific plots workspace, before anything is generated — zoom, hover and PNG/CSV export included. The command **Kratos MDPA: Preview Material Tables** does the same for any Kratos materials JSON file: run it from the palette on the open file (or pick one), or right-click a `*material*.json` file in the Explorer or editor. Tables that share an input and output variable share a chart, one line per table; a file with several variable pairs opens one chart each (it asks which when there are more than four). A malformed table or row is skipped with a note and never stops the others, a table whose inputs do not increase is drawn as written and flagged, and no unit is claimed because a materials file declares none.

## Time-dependent values: functions and tables

A boundary value or load modulus can vary over time without editing the generated JSON. Three forms per field, resolved or passed through at Generate (item 56):

- **A constant**, as always — including item 27's units (`10[mm]`) and case parameters (`L/2`).
- **A function of `x`, `y`, `z`, `t`** on the fields that accept one (`problemtype_describe`'s `temporalFields` marks them; the form's tooltip says so). Type it straight into the field — `2e3*t/10`, `0.1214*(1-cos(0.1*pi*t))` — and it is passed through as the string Kratos' own parser evaluates, unit literals rewritten into the field's unit (`2[kN]*t` becomes `(2000)*t`). A small curve under the input previews the function over the case's time span at `x = y = z = 0`, and Generate checks it is finite at `t = 0` and at the end time (a singular instant is a warning, not a refusal). Generate writes the function the way Kratos reads it, because its parser has other rules: there `log(x)` is the base-10 logarithm, `-x^2` is `(-x)^2`, `2^3^2` is `(2^3)^2`, and `min`, `max`, `clamp` and `round` do not exist. So `log(x)` is sent as `ln(x)` and `-x^2` as `(-(x^2))`, and the run uses the curve you see. A formula both read the same way keeps its wording. A function may not reference the case parameters — Kratos sees only `x, y, z, t` — and a case parameter named `x`, `y`, `z` or `t` shadows the solver's variable, resolving to a constant like any other.
- **A time table** on the fields whose process reads one — the nodal value processes (`AssignScalarVariableProcess` and the per-component vector form): displacement/rotation/initial-velocity components, fixed temperature, initial water level, and the like. The field's **Table…** button opens a grid of `time,value` rows (the value column in the field's unit, time in seconds) with the same drag-to-edit plot the material tables use; **Import CSV…** reads a two-column file. The table is written as Kratos' `{name: "csv_table", filename, …}` value beside a generated CSV, so the case folder carries the data and an isolated run regenerates it in its own workspace. A time column that does not strictly increase is refused by row; a table that ends before the case warns that Kratos holds the last value from there.

A real structural static solve confirms both time-dependent forms: a point load with modulus `1000*t` produces a tip displacement history linear in time, and a displacement written as a `csv_table` is read from its generated CSV and followed at every step.

Every process does not take every form: the load processes Kratos drives through a modulus (`assign_vector_by_direction_to_condition_process`, the fluid inlet) take a constant or a function but **no table**, and Kratos' scalar field process (a pressure or flux on conditions) parses a function only. A table typed on such a field is refused by name before anything is generated, with the reason. The moving load takes a function for its travel velocity; its load vector is composed from the numeric modulus and direction.

## Beam section preview

In KKSS, open a frame MDPA with its CAD handoff beside it and apply the structural material suggestions. You can also assign a 2D or 3D beam material directly to a SubModelPart. Choose a rectangle, box, ellipse, circle, pipe, I or H section or channel and enter dimensions in metres.

Open **Beams** and set **Thickness** to **1** for true size. Local axis 2 follows the height and axis 3 the width. Rotate the view to check the bore of a pipe or box. **Detail** changes the tessellation of curved sections. The preview follows the displayed member endpoints. Neither the scale nor the tessellation changes the solver input.

If the shape is unknown, the dimensions are invalid or assignments overlap, the viewer uses the mesh profile or fallback radius. In particular, area and inertias alone cannot reconstruct a custom outline.

## Values from a field

An initial condition (`Initial temperature`, `Initial velocity`, … — `interval: INITIAL`) is constant per SubModelPart by default, and item 29's restart carries a whole state or nothing. The middle case — a temperature distribution from a previous thermal result, a velocity field from a coarser mesh, a prestress from a formula — takes three forms (former roadmap item 58):

- **A constant**, as before, including units and case parameters.
- **An expression in `x`, `y`, `z`** (and `t`, read at `t = 0`): every initial field is `temporal`, so item 56's pass-through applies unchanged — type `300+10*x` and it rides as the Kratos function the solver parses, with the same finiteness check.
- **A field source** `{"fieldSource": {"file", "field", "match": "same"|"spatial"}}` on the value: a Nodal field of a result file. `same` copies by node id (the same mesh); `spatial` reads the field at this mesh's nodes with the shape functions of the source's elements, so quadratic elements keep their curvature. A node that lies just outside, as on the chord of a curved edge, takes the value of the nearest element, and Generate says how many did. A vector takes one whole-vector source; a scalar from a vector names its `component`; `maxUnmatchedFraction` (default 0.05) refuses a source that leaves more of the part uncovered, naming the fraction.

**Fixed values and pressures can come from a field too**, such as a prescribed displacement, a fixed temperature or velocity, or a surface pressure:

- The run writes and holds each node's value at every step, like a typed value, and the value rises with load steps and with a buckling load. Every node of the part therefore needs a value in the source, whatever `maxUnmatchedFraction` says. With **Fixed** off, the values are only where the solution starts.
- A value that stands for the whole part cannot come from a field: a force, an inlet speed, a diameter. Generate refuses it by name.
- A surface pressure from a field does not rise with load steps. It acts in full from the first step, and Generate says so. Buckling and frequencies under load refuse it, because those analyses multiply every load.

The sidebar's **From field…** button opens the file/field/match form (**Constant…** reverses it). At Generate the sampled values are written as NodalData in the case's own input (`<stem>_case.mdpa` is forced even for an `.mdpa` source; the user's file is never touched), the processes that would assign one value to every node are omitted, the source SHA-256 joins the preparation record (`fieldSources`) so a changed source is detectable, and the run never reads the source again. `case_validate` reports per-assignment coverage; a missing file, an unknown field (naming the available Nodal variables) or an uncovered part refuses by name. Coupled problemtypes are refused for now (one mesh per domain has no single case model to write into). The boundary-value route is verified through a real fluid-to-structural solve: mapping the `PRESSURE` field of the cylinder fluid tutorial result onto a structural **Surface pressure** writes `POSITIVE_FACE_PRESSURE` NodalData (120/120 interface nodes, no Assign load process) and the structural reaction sum `(6.082829, -0.002195) N` matches the fluid interface resultant force `(6.082821, -0.002196) N` to `1.3e-6`; shifting the structural mesh off the source makes `case_generate` refuse `leaves 120/120 nodes uncovered (100.0% exceeds the allowed 5.0%)`. A real transient thermal solve (`scripts/verify-thermal/run.mjs`) confirms the initial-field route too: a case started from the linear field `300 + 10*x` — as an expression, and as a spatial field source sampled onto a nine-node finer mesh with the Assign process omitted and the sampled NodalData written into `case_case.mdpa` — reports that field exactly on its first output frame (a 1e-9 s step, before diffusion moves it).

## Buckling and frequencies under load

### Buckling

Set **Analysis** to **Buckling** to find how many times the applied loads can grow before the part becomes unstable. Apply the loads as for a static case. The run raises all of them together, self weight and prescribed movements included, and reports the lowest load factors. A factor of 3 means the part buckles at three times the loads; below 1 it buckles before they are reached. The mode shapes are written to `EigenResults`, like natural modes.

**The factor does not include imperfections or yielding**, so a real part can buckle earlier.

Pick a formulation that follows the load: **Solid total Lagrangian**, **Beam large displacements (corotational)**, or a corotational shell (thin, MITC or CS-DSG3). The material must be linear elastic. A flat beam frame buckles in its own plane: its case uses 3D beams held in the plane, because the stiffness of Kratos’s 2D one is wrong under load (`CrBeamElement2D2N`, 10.4.3). Model the frame in 3D to find out whether it buckles sideways. Generation refuses other formulations, contact, rigid links, moving loads, and loads that already depend on time. When no factor exists, for example because the loads only pull, the run fails and says why. It never writes a number in that case.

The generated case does not use Kratos's own prebuckling solver. On Kratos 10.4.3 that solver returned wrong factors without a message when the reversed load could buckle the part too, as in lateral-torsional buckling. The case follows the loaded shape up to the critical point instead, and accepts a factor only when two passes agree within 1 %. Measured on 10.4.3: columns of shells, beams and solids at 0.9999 to 1.002 times Euler's load, a standing column under its own weight at 0.998 times the closed form, a deep cantilever strip at 1.05 times the narrow-beam formula for twisting sideways, a flat portal frame at 0.9999 times the closed form for swaying, and FreeCAD’s 10 m I-beam under a constant moment at 0.990 times its reference of 43.28 kNm.

### Frequencies of a part under load

Tension raises natural frequencies and compression lowers them. With **Analysis** set to **Eigenvalues**, turn on **Include the effect of the loads** and apply the loads as usual. The run takes the frequencies of the unloaded part, solves the loads in ten steps, and takes the frequencies again from the loaded shape. The log and the run list show both. A mode can change place in the list under load, so compare the shapes before pairing two numbers. The same formulations and materials as for buckling are needed.

If the loads are above the buckling load, the run stops and says so. On a pinned steel bar 1 m long and 20 mm deep the first frequency came out at 45.8 Hz without load, 55.3 Hz under 30 MPa of tension and 33.8 Hz under 30 MPa of compression, each within 0.3 % of the closed form.

### Choosing the eigenvalue solver

Both solvers of **Eigensolver** give the same frequencies and mode shapes. They differ in where they start.

| Eigensolver | What it finds | When to use it |
|---|---|---|
| **Eigensystem** | The lowest modes | Parts with supports. This is the default. |
| **Spectra shift-invert** | The lowest modes above **Shift σ** | Parts without supports, and modes in a range you choose |

The shift is a squared angular frequency: in Hz it is √σ / 2π. The default of 1 is 0.16 Hz. **Modes below the shift are left out without a message from Kratos**, so Generate says where it starts.

A part that nothing holds needs the shifted solver. The other one returns zeros and `nan` for it, also for the modes that bend the part. The same happens to a part that its supports let slide or turn. A free steel bar of 10 × 1 × 0.8 m gives 42.2 Hz with the shifted solver, where the formula for a slender bar gives 41.5 Hz.

Cases saved with *Dense*, *Power iteration* or *Power iteration (highest)* are refused. None of them gave a result, because the case left out settings that Kratos needs. With those settings, Kratos 10.4.3 still cannot run the first, returns a wrong mode shape with the second and a wrong frequency with the third.

## Earthquake response

Set **Analysis** to **Earthquake (response spectrum)** to get the largest movements, the force on the ground and the forces in beams during an earthquake. The run finds the vibration modes, reads the spectrum at the period of each mode and combines the modes. Nothing is stepped through time.

1. Give every part its density, and add the weight that stands on the structure as **Point mass**. Loads have no mass and are left out of this analysis; Generate says which.
2. Choose the directions. The vertical axis has its own spectrum, so check **Vertical axis** when your model does not stand along Z (Y in 2D).
3. Choose the **Spectrum**. *EN 1998-1, design* and *elastic* draw the recommended spectra of EN 1998-1:2004 from the ground type and the ground acceleration on rock. *Table* takes pairs of period and acceleration, for a national annex or another code.
4. Set **Number of eigenvalues** and run.

The run list shows, for each direction, the force on the ground and the largest movement. The log and `kkss-earthquake-v1.json` also list every mode with its period and its share of the mass. `vtk_output` holds the peak of `DISPLACEMENT` and `REACTION` at every node, and `EigenResults` the shapes of the modes. Frames of **Beam small displacements (corotational)** also write the peak forces to `beam-results.jsonl`.

**Peaks have no sign and do not act at the same time.** Do not add them to another result as they are. Mesh's steel member check does it for you: solve the permanent loads as a static case, add both runs and enter a combination such as `G + 0.3*Q + E`. It counts the peaks with both signs.

**An answer can be incomplete.** The modes must hold at least 90 % of the mass in each direction (EN 1998-1, 4.3.3.3.1). If they do not, the run list says so and asks for more modes.

| Setting | What it does |
|---|---|
| **Behaviour factor q** | Divides the forces, because a ductile structure yields, and multiplies the movements (4.3.4). Vertical shaking uses at most 1.5. With a table, enter the factor the table was already divided by, or 1. |
| **Combine modes** | *CQC* also counts modes of close frequencies, which peak together. A tower with equal stiffness both ways has such pairs, and *SRSS* then gives an answer that depends on how the solver turned them. |
| **Combine directions** | The root of the sum of squares, or 100 % of one direction with 30 % of the others. |

Not included: permanent loads, accidental torsion, second-order effects, and stresses in solids and shells. Rigid links and other constraint equations are refused, and so are Timoshenko beams, which have no mass in Kratos. This does not replace an engineer's check.

Checked on Kratos 10.4.3 by item `quake` of `verify-structural`: one mass on a column within 0.01 % of the closed form, a uniform cantilever with 61.3, 18.8 and 6.5 % of its mass in the first three modes, and a three-storey frame within 0.03 % of the base force and roof movement worked out by hand.

## Showing conditions on the model, and previewing a value

**Beam and truss sections.** A beam or truss material takes a **Section**: a rectangle, circle, pipe, ellipse, box, I or H section or channel with its dimensions, from which the area, `I22`, `I33` and torsion constant are written. Local axis 2 is the height, so `I33` is the bending inertia in the x-y plane. The rectangle's torsion constant is a fit within 4 % and the box's is the thin-wall formula. I, H and channel sections count their **Root radius**: with it, the constants of rolled profiles agree within 0.2 % with EN 10365; without it, the corners are sharp. **Typed values** keeps the numbers you enter; the preflight warns while one is still 1.0.

Each condition has a checkbox that switches it off without deleting it: its values stay in the case file, the generated case leaves it out, and the preflight and preparation report list what is off.

**Free directions.** In a displacement or velocity constraint, an empty box leaves that direction free to move; `0` holds it.

**Steel grade.** Choose one on a beam material to check the members of the finished run to EN 1993-1-1. It changes nothing in the analysis. Open `beam-results.jsonl` in Section Designer and choose **Steel check**, or use `steel_member_check`.

**Several loads on one part.** Loads of the same kind on the same faces or points add up, such as two surface loads, a pressure on a face and another on half of it, or gravity and a second acceleration on one body. Kratos's own processes replace each other there, so only the last one in the list acted. Cases generated before this was corrected lack the other loads: generate and run them again. Loads whose intervals do not overlap still follow each other. Checked by `scripts/verify-structural/run.mjs --item sums`.

**Shell materials.** The thin shell elements take the plane stress laws, and the thick ones (MITC, CS-DSG3) take the **Shell** and laminate laws. A laminate is solved in one step and only as a linear static case, because Kratos adds its deflection again on every further step.

**Load directions from the mesh.** A load with a direction has **Face normal**, **Edge** and **Reverse** buttons under it. They take the outward normal of the assigned part when it is flat, or its line when it is a straight edge; a curved part is refused with the angle its faces spread over. The preflight warns if a later mesh turns that face.

**Remote force and moment.** For a load that acts through something not modelled, such as a lever or a motor, give the point, the force and the moment about that point. The face gets a load that varies linearly over it with exactly that resultant, and stays free to deform. A face of a single condition or a strip of them cannot carry every moment, and generation refuses it. Checked on a twisted elliptical bar (1 kN·m, half-axes 100 and 50 mm): at mid-length the peak shear stress was 2.41 MPa with 3,456 hexahedra and 2.48 MPa with 27,648, against 2.55 MPa analytically.

**Bearing, gear and belt loads.** Assign them to a cylindrical face; its axis and radius are fitted from the mesh. **Show conditions on model** draws the axis and the force before you generate the case, and generating it reports both. **Bearing load** spreads a force over the loaded half with a cosine pressure. **Gear load** and **Belt load** take the drive's dimensions and apply the force and torque it puts on the shaft. A face that is not a cylinder is refused.

**Load steps.** A static non-linear structural case with **Load steps** above 1 raises every load and prescribed movement from zero to its full value in that many equal steps, so a part that bends far is solved through the shapes in between. With the default start and end times, a result's time is the share of the load it carries. Values that are already functions or tables are left as they are and named in the generation warnings.

**Shorten failed load steps** solves a step that does not converge again in shorter cuts, from the last good state, down to 1/64 of the step. The cuts stay inside the step, so step numbers and result times keep their meaning. If the shortest cut fails too, the run stops and reports the share of the load it reached; the results end at the last complete step. A very small tolerance can make short cuts fail although nothing gives way. Contact, reduced-order, parallel and multi-stage cases and corotational beams do not offer this, and Generate says so.

**Material laws beyond the elastic range.** Kratos 10.4.3 crashes when it builds the kinematic plasticity and damage laws through their factories, so cases now name these laws directly. The J2 law hardens as σy + H·α + (S − σy)(1 − e^(−n·α)), where α is the plastic strain, H the linear hardening modulus, S the saturation stress and n the saturation exponent. Kratos stays elastic without a message when S is used with stresses in Pa, so Generate refuses that combination. Set S to 0 for linear hardening, or work in mm, N and MPa.

The law picker leaves out element and law pairs that crash Kratos 10.4.3 or finish with a wrong force. In 2D, the J2 law works only with the B-bar element, the B-bar element only with that law, and Q1P0 with none. J2 does not work with the plain Lagrangian elements, finite-strain plasticity does not work with the mixed elements, and the mixed strain element takes no hyperelastic law. A saved case with such a pair is refused at Generate and needs another element or law.

Before solving, the Conditions card's **Show conditions on model** toggle draws the assigned conditions: support markers on fixed parts, arrows for point/line loads and surface pressures scaled by magnitude, the point of a remote force with lines to its face and the force there, a gravity arrow, and inlet/outlet markers — never pickable, hidden when you turn their SubModelPart off, and gone the moment the toggle is off (toggling changes no case file). Each condition card's **Preview** button evaluates the value it will write — constant, expression in x/y/z/t, or time table — per node or per face at the case end time and shows it as a derived contour field, so a hydrostatic pressure's gradient (or a ramp that never arrives) is visible before a run. Display only; the preview is dropped with the next frame.

## Keep a face flat

For a 3D linear static **Structural Mechanics** case, create a SubModelPart containing only the end face or cut section. Assign **Keep flat** under **Conditions**. Select at least four nodes, including three that span a triangle. The face can translate, tilt and stretch in its plane. Provide separate supports to prevent rigid motion of the body.

At generation, three well-spaced nodes define the reference plane. Each remaining node gets one equation for its displacement normal to the plane. If the face is warped by more than one millionth of the reference baseline length, generation reports the maximum deviation and tolerance in mesh units. Keep the region clear of other displacement constraints, contact pairs and links.

**Small rotations only.** The equations use the initial normal. For oblique faces run the generated case with its accompanying Python process so Kratos reads each displacement component correctly.

## Energy balance of a dynamic run

In a dynamic run, the energy put in by the loads must equal the energy that moves, is stored in the part and is lost to damping. Turn on **Record the energy balance** in a dynamic structural case. The run then writes these energies at every step to `kkss-energy-v1.csv`, and the run list shows by how much their total changes, as a share of the largest energy. A change above 5% is marked: use a smaller time step. Bossak loses a little energy on purpose, Newmark loses none in a linear run.

**Plot Energy Balance** in the run's menu draws the curves. Something that cannot be computed is named and no total is drawn. This is the case for damping proportional to stiffness in beams and shells, and for supports that move in explicit runs. Contact, parallel and multi-stage cases are not recorded.

## Beams and shells in dynamic runs

Kratos 10.4 does not update angular velocities in implicit runs. With its usual mass matrix, a swinging beam then gains energy at every swing. Generated cases therefore put the mass of beams and shells on their nodes (`kkss_lumped_mass.py`), which leaves nothing out. Use enough elements along a member; ten give the first frequency within about 1%. A rotational inertia on a **Point mass** and rotational damping on a **Spring** need explicit time integration and are refused otherwise.

Timoshenko beams for small displacements have no mass in Kratos. Dynamic, eigenvalue and harmonic analyses refuse them; use **Beam small displacements (corotational)**.

In 3D, the straight Timoshenko beam for small displacements is also wrong in Kratos 10.4.3 wherever a member does not run along global X without a roll: it turns its stiffness the wrong way. A case with such members says so when it is generated, and the run first asks the installed Kratos for the answer of one tilted beam and stops if it is still wrong. Use the corotational beam, whose results are right in every direction tested.

## Linear solver

**Automatic** takes Kratos's default. For structures that is a direct solver, which is exact but needs gigabytes of memory on a fine 3D mesh. Choose **Multigrid (AMGCL)** there: it solves the same equations in seconds. Its settings are written out, because Kratos's own for this solver do not solve quadratic or curved solids and do not say so.

Kratos carries on with whatever an iterative solver returns, even when it stopped early. A linear structural run with Multigrid, Conjugate gradients or BiCGStab therefore checks that the forces balance at every node that is not held. If more than 1% of the largest reaction is left over, the run stops and names the node. A nonlinear run has its own criterion and is not checked this way.

Linear heat runs are checked in the same way, and so are resistive heating and electrostatics. There **Automatic** is Multigrid too, so most such runs have the check. It compares the heat left over with the largest amount at a support or through an element. Runs with radiation, or with properties that follow the temperature, are left out, because a linear step leaves something over there even when it was solved. Coupled and MPI runs have no such check yet.

**Fluid** runs with the monolithic or the Stokes solver are checked too. Kratos stops iterating when the flow hardly changes, and a linear solver that stands still changes it hardly at all. In a test on a long channel, with AMGCL cut off after one iteration, Kratos called every step converged with the speed 98% off. The check compares the force left over at nodes inside the fluid with the largest force at its boundary, and stops the run above 1%, or above twice the loosest tolerance of the case if that is more. Steps that use up their nonlinear iterations may leave more over, because Kratos reports them as not converged; there the run stops only when more is left over than the largest force. Every Fluid run also stops when the speed is no longer a number. With the fractional step and the steady scheme that is the only check, because solved steps leave forces over there as well. Turbulent, embedded and two-fluid runs are not checked.

In a flow slower than the absolute tolerances, Kratos accepts every step at once. Set **Abs. velocity tol.** and **Abs. pressure tol.** well below the speed and the pressure you expect. Otherwise a poorly solved run can pass the check.

Electrostatic cases saved with Conjugate gradients or BiCGStab need to be generated again. Kratos took their very small charges for solved equations and returned 0 V everywhere. Generate now has Kratos scale them, and both give the same capacitance as Multigrid.

Checked with Kratos 10.4.3 by `scripts/verify-structural/run.mjs --item solver`: on a bent bar of quadratic tetrahedra, Multigrid and the direct solver agree to 0.0005% of the highest stress. Item `balance` of `scripts/verify-thermal/run.mjs` stops conduction cases limited to five iterations, and ends those with enough of them, with or without supports. Of the runs cut short on a block and on a slender bar, the worst that still passed was 0.05 K off in a range of 84 K. Item `balance` of `scripts/verify-fluid/run.mjs` does the same for flow: twelve solved cases end, and five that were cut off stop. Eight other flows, solved properly, left at most 0.1% over at a tolerance of 0.001. Of their cut-off runs that Kratos called converged, the worst that still passed had the speed 3.5% off, apart from a flow slower than the absolute tolerance, where it was 67% off.

## Stress at the nodes

Kratos takes the stress at a node, such as `VON_MISES_STRESS`, as an average over the integration points around it. Those points lie inside the elements, so a stress that rises towards an edge or a hole reads too low there. On a strip in bending with two quadratic elements through its depth, the edge reads 14.0 MPa where the exact stress is 21.0 MPa.

A static structural case with solid elements therefore also writes `RECOVERED_STRESS`, the whole stress tensor at the nodes. Inside each element the stress is extended from the integration points to the nodes. It is then averaged over the elements of one material. Where two materials meet, the one with the higher von Mises stress is kept. Pick `RECOVERED_STRESS` in the **Field** panel and choose **von Mises** or another measure of it.

- **Output ▸ stress at the nodes** switches it on or off. In a dynamic analysis it is off until you switch it on.
- Quadratic elements gain the most. Linear triangles and tetrahedra have one stress for the whole element, so there is nothing to extend: refine them or use quadratic elements.
- At a sharp inner corner the stress has no limit. It keeps rising as you refine the mesh, with any way of reading it.
- In plane strain the stress across the plane is included for the linear elastic law. Kratos's own `VON_MISES_STRESS` leaves it out and reads too high. With other plane strain laws `RECOVERED_STRESS` is not written.
- In Kratos 10.4.3 the 15-node prism and the 13-node pyramid cannot follow a quadratic displacement in every direction. Expect less from them than from the other quadratic elements.

Checked with Kratos 10.4.3 by `scripts/verify-structural/run.mjs --item surface`: bent strips are exact at every node, and NAFEMS LE1 with 96 elements gives 92.58 MPa against the published 92.7. Kratos's own value there is 68.6.

### A closer look at a hot spot

To resolve a stress peak without a fine mesh everywhere, solve the whole part first, then only the region around the peak:

1. In the mesh, use **Crop** on the region with **keep** set to **cut out, cut faces as a part** (operation `cutOut`). Supports and loads in the region stay, and the cut faces become the SubModelPart `Cut`.
2. Refine that region, rounding its curved faces, and make it quadratic.
3. Add a **Displacement** on `Cut` with **From field…**: the result file of the whole run, `DISPLACEMENT`, and `spatial`.

**The region keeps the deflection of the first run.** Solve the whole part with quadratic elements. On a plate with a hole the peak is then within 0.2% of a mesh that is fine everywhere. After linear quadrilaterals or hexahedra it stays 2% low, and after linear tetrahedra 5%. The stress on the cut faces should be the same in both runs. If it is not, take a larger region.

Checked with Kratos 10.4.3 by `scripts/verify-structural/run.mjs --item zoom`.

## Pressure on a 2D body

A **Surface pressure** on the edges of a plane body is in pascals and pushes on the body when it is positive, as it does on a 3D face. The order of an edge's nodes does not matter. Kratos itself reads it as a force per length of edge whose sign depends on that order. Generate therefore multiplies the value by the **Thickness** of the body behind the edges and turns edges around in the case mesh where needed. Your own mesh is not changed.

Edges of bodies with different thickness need one part per body; Generate refuses a pressure on a part that mixes them. An edge that also belongs to a contact pair is not turned, and a warning says so. A **Line load** is still in newtons per metre of edge.

Cases generated before this was corrected left out the thickness, and a pressure could pull where it should push. If a 2D case with a pressure has a thickness other than 1 m, or its edges moved the wrong way, generate it and run it again. Remove any thickness or minus sign you added to the pressure to make up for it. 3D cases are not affected.

## Pressure in a linear analysis

A pressure keeps the direction of the undeformed face when **Linearity** is **Linear**, as in CalculiX and in hand calculations. In a **Non-linear** analysis, a buckling analysis and a frequency analysis under load, it turns with the face.

Cases generated before this was corrected let the pressure turn in linear analyses too. Where the pressed face rotates, their displacements and stresses are wrong, sometimes by a lot: generate and run them again. A bracket of FreeCAD's moved 9.9 mm instead of 11.5 mm. Faces that do not rotate, and point, line and surface loads, are not affected.

A pressure on an axisymmetric body still turns with its line, because Kratos has no other condition for it. This matters where the pressed line rotates. The `pressure` item of `verify-structural` checks that a pressure on the end of a bar does not change its bending.

## Axisymmetric bodies

A body of revolution (a shaft, a pipe, a pressure vessel) needs only half its section. Draw it in the XY plane with the axis on Y and the radius along X, all at X ≥ 0. Choose an **Axisymmetric** element formulation and the `linear_elastic_axisym` law, and hold X at zero on the axis.

Loads act on the whole circumference:

- **Line load**: the line sweeps a surface, so enter N/m². **Total force** is the force on the whole ring.
- **Point load**: a ring load in N per metre of circumference. On the axis itself it has no effect.

Reactions are those of the full body. The `axisymmetric` item of `verify-structural` checks a pipe against the closed solutions. Cases generated before line loads were corrected applied them without the circumference: generate and run them again.

## Supports that only push

A machine standing on the floor can lift off, but a fixed support would also hold it down. In a static structural case, assign **Rests on** to the face that stands on the floor. The floor is rigid, pushes without pulling and has no friction, so hold the part against sliding somewhere else, for example by fixing one direction at a few nodes. Generate refuses a part that can still slide or turn.

The face must lie across X, Y or Z. Its floor is found from the shape of the part; for a line of nodes or a shell, choose **Side the floor is on**. **Gap at the start** leaves a distance that the part first has to close.

The solver repeats each step until no node is pulled and none goes into the floor. The run list shows how many nodes of each face still touch and the force the floor carries, and `kkss-rests-on-v1.json` holds both for every step. In the result, `REACTION` is zero where the face has lifted. A part that lifts off every floor, with nothing else to hold it, stops the run with that reason. Contact, parallel, restarted and multi-stage cases cannot use this support.

## Hinged member ends

Beams that meet at a node are joined rigidly. To make a connection a hinge, assign **Hinged ends** to a part that holds the members, not to their nodes. The members then pass on forces at their ends but no bending moment. Elements in line count as one member, so only its two ends turn.

- **Which ends**: both, or the end with the lower or higher X. Members across X are ordered by Y, then by Z.
- **Turns about**: both bending axes, or the member's local Y or Z alone. A hinge about one axis stays stiff about the other. In 2D there is only one.

**Show conditions on model** marks every end that turns freely. Generate refuses a frame that the hinges leave loose and names a node that can move, for example one whose members are all hinged. Frames with springs, links or solid parts are generated without that check, and a warning says so.

Hinges need the formulation **Beam small displacements (corotational)** in a linear static analysis, because Kratos ignores them on its other beams. Item 131 of `verify-structural` compares beams in 2D and 3D with their closed solutions.

## Roller supports

For a linear static Structural Mechanics case, assign **Roller support (XY)** to a node group. Pick **Normal to slope** and enter the slope angle counterclockwise from +X. At 30°, a node can slide along the slope and must satisfy `uy = tan(30°) ux`. For a cylindrical support, enter the XY centre of the Z axis. **Radial** prevents changes in radius. **Tangential** lets a ring expand while preventing circumferential motion.

Turn on **Show conditions on model** to see a short line through each sampled support in the blocked direction. The condition leaves Z free. Restrain remaining rigid motion separately. Keep the selected nodes clear of other displacement constraints and links, and exclude nodes on the cylinder axis for cylindrical directions. Use Cartesian elements with the generated Python process. The direction is fixed in the initial geometry.

## Multi-point constraints

In Mesh mode, choose **View → Multi-point constraints…** or open the editor from **Structural Mechanics → Conditions**. Select nodes first to use the first node as the slave and the others as equally weighted masters. You can also enter IDs directly. Set the slave variable, add one row per master degree of freedom and enter signed weights and an optional constant. A blank master variable inherits the slave variable.

For example, set node 3's X displacement to half of node 1's Y displacement minus twice its X displacement plus 3. Check the equation preview, optionally select an existing SubModelPart and choose **Create constraint**. Inspect the links in the viewport or expand **Existing constraints** to find and delete a row by ID. Save the MDPA to persist the equations independently of the case JSON.

Use degrees of freedom available in your solver. For mixed variables, run the generated Structural Mechanics case with its accompanying Python process. The [Kratos MDPA reader](https://github.com/KratosMultiphysics/Kratos/blob/master/kratos/sources/model_part_io.cpp#L2421) in 10.4.3 can assign the wrong master components when reading the MDPA alone.

## Springs, point masses, rigid links (structural)

Three conditions synthesize their Kratos entities into the case mesh at Generate (roadmap item 95; the ordinary mesh rarely carries them), each into a sibling part beside the assigned one:

- **Spring** — stiffness (and optional damping, rotational stiffness/damping) per direction. With a **Partner part**, one `SpringDamperElement` per node pair (by order; a count mismatch warns and stops at the shorter side). Without one, springs run to a synthesized ground node fixed by a `DISPLACEMENT` NodalData row; the real structural solve confirms its added stiffness matches the parallel-spring relation and keeps that ground node at zero displacement. A spring also enables ROTATION DOFs in the generated solver settings (with fixed ground ROTATION rows) because Kratos' `SpringDamperElement` checks them even for translation-only stiffness.
- **Point mass** — `NodalConcentratedElement` per node with `NODAL_MASS` (and optional `NODAL_INERTIA`).
- **Rigid link** — each node of the part follows the master part's node (same order) as if a stiff bar joined them, through `LinearMasterSlaveConstraint` rows. Beams and shells turn with the master too: `u = u_m + θ_m × d` and `θ = θ_m`, for small rotations. Solids have no rotation, so both nodes get the same displacement. The master must be a different part; a real solve confirms a point load applied across a gap reaches the slaved node and its master identically. Generate assigns these element constants through Kratos' `assign_*_variable_to_elements_process` entries and reserves property ids above the materials' own, since the elements read the constants from element data rather than Properties.

A **Centrifugal load** condition (item 98) writes ω²·r about the chosen axis through the origin as per-component functions on `VOLUME_ACCELERATION`. Generation refuses, by name: zero spring stiffness, non-positive mass, a rigid link whose master is the slave part itself, and explicit time integration of a mesh with links or other ties, because Kratos 10.4.3 moves tied nodes wrongly there. The spring-to-ground stiffness, point-mass dynamic response and rigid-link load across a gap are verified through real structural solves (`scripts/verify-structural/run.mjs`); the rotating-disc stress is verified too: a 32×8 plane-stress annulus at ω = 10 rad/s reads first-ring radial stress 107809 Pa against the 106159 Pa closed form (1.55 % mesh error) and hoop stresses within 0.85 %.

**Cyclic symmetry** (item 99) ties a sector's slave cut face to its master cut rotated by the sector angle about the chosen axis: nodes pair by rotated position (within the stated tolerance; any unmatched node refuses the link by name with the count), and `LinearMasterSlaveConstraint` rows carry `u_slave = R·u_master` per component — rotation rows too on ROTATION-dof formulations. Author the sector, then open its result with **Sector repeat** (former roadmap item 24) to see the full ring. The pinned application has no dedicated cyclic process; the sector hoop-stress run against a full ring is verified (`scripts/verify-structural/run.mjs`): a 45° (1/8) sector under 1000 Pa inner pressure reproduces the full ring's layer hoop stress to `3.1e-8` relative and the Lamé solution within 0.47 %. An eigenvalue case gives the modes with the same shape in every sector, and each is a mode of the full ring. Because Kratos 10.4.2's MDPA reader reconstructs mixed-variable multi-master constraint rows with the wrong master variables, Generate writes `kkss_linear_constraints.py` and a `LinearConstraintRepairProcess` that recreates the exact linear rows at initialize before the solver assembles them; same-variable blocks keep the ordinary MDPA path.

**Rayleigh damping and time stepping (structural dynamic analyses):** the dynamic group's **Compute α, β** helper takes two frequencies and a damping ratio and fills **Rayleigh α (mass)** and **Rayleigh β (stiffness)** with coefficients exact at both frequencies (under-damped between, over-damped outside). A dynamic analysis may also set a **Time-step table** of `time,dt` pairs, written as `time_stepping.time_step_table` and replacing the fixed step; a real Newmark cantilever solve confirms a released mode decays at the damping ratio supplied to the helper.

**Base excitation / shake table** (item 110): on the fixed supports, assign **Base excitation** (axis, amplitude in g or m/s², frequency range and points). Generation emits per-node inertial loads −m·a as `POINT_LOAD` values on a sibling part (lumped masses from element volumes × density — refused by name without one) and turns the frequency range into the sweep's time stepping (the modal strategy reads TIME as frequency; the stage starts one step early, `ω_min − Δω`, so Kratos's first solved step lands on `frequencyMin` and all `points` frames are written). Damping must be set (Rayleigh α/β) — undamped peaks are unbounded and Generate refuses. Read the sweep back with the `mesh_frequency_response` tool or the `frequencyResponse` plot preset: peak displacement/acceleration (and von Mises amplitude with a supplied layout) against frequency on log–log axes, with nearest-eigenvalue annotation. The pinned solver takes force loads, not imposed accelerations — the inertial load *is* the authoring route. The cantilever run is verified (`scripts/verify-structural/run.mjs`): f1 = 10.8096 Hz with first-bending mass fraction 0.6150; with 2 % Rayleigh damping the 120-frame sweep peaks at 10.8 Hz (within the 0.1 Hz step) with amplification 25.35 against the theoretical 25 (1.4 % error), and the 0.1 Hz displacement 0.00033506 m matches the static tip 0.00033427 m within 0.23 %.

**Laminate shells** (item 96): the structural material picker gains **Laminate** (shell formulations): a ply table — one row per ply, `thickness,angle,E1,E2,nu12,G12`, separated by `;` — from which Generate writes the composite law's layer vectors (z from the bottom face, one Euler angle per ply), the summed `THICKNESS`, and one anisotropic sub-property per ply, with `sub_properties` beside `Material` in the materials document, `EULER_ANGLES`/`ISOTROPIC_ANISOTROPIC_YIELD_RATIO` and a nested plane-stress law per ply, and a top-level `POISSON_RATIO` from the first ply for CSDSG3's shear correction; a flat z = 0 shell mesh resolves as 3D, and laminate cases omit the default `VON_MISES_STRESS` VTK extrapolation (the pinned composite law segfaults there). Renderer display still reads the total thickness (item 59). A real 4×4 flat quad `[0/90]s` plate under 100 kN/m edge load matches CLT mid-plane strains to `1.6e-8` (εx) and `5.7e-8` (εy); loaded to Xt = 750 MPa, the 0° ply's maximum-stress failure index reads `1.00000002` (Tsai–Wu 1.123 and reserve 0.924 because the cross-ply constraint leaves a 14.4 MPa transverse stress). After a solve, the `plyFailure` op (`mesh_transform`) derives per-ply max-stress and Tsai–Wu indices plus reserve factors from a stress tensor field — strengths always supplied per ply, never inferred.

**DEM particles** (former roadmap item 69, increment 2): the **DEM (particles)** problemtype authors a discrete-element case in 3D (spheres) or 2D (circles). Seed a volume part with the `particleSeed` operation (or open a mesh that already carries spheres/circles and `RADIUS`), assign it **Particles** with a sphere material, assign surface/line parts **Wall** with a wall material (and pre-placed one-node cluster elements **Clusters** with a cluster material whose shape is picked from the six-shape built-in library — or a custom `.clu` file of your own, copied beside the case under its file name), and set gravity, time stepping, the contact law and friction/restitution once for every material pair. Generate writes the flat `ProjectParametersDEM.json`, the DEM materials file (deduplicated materials, pair relations, assignation table), and the split mesh files the DEM stage reads: `<stem>DEM.mdpa` (spheres as `SphericParticle3D` with nodal `RADIUS`, or circles as `CylinderParticle2D`; background cells beside seeded particles are dropped), `<stem>DEM_FEM_boundary.mdpa` (wall surfaces as `RigidFace*` conditions or 2D lines as `RigidEdge2D2N`), `<stem>DEM_Inlet.mdpa` (one injector node per **Inlet** part with its velocity, radius, particle count, time window and distribution stamped as `SubModelPartData`; the part needs a sphere material, shared with the spheres), and `<stem>DEM_Clusters.mdpa` (pre-placed clusters as `Cluster3D` elements). A missing DEMApplication is reported by `checkInstall` before generation, and the generated driver checks it before reading anything. An inlet can inject a single sphere or a built-in/custom cluster shape (its `.clu` is written beside the case; a missing custom file refuses generation naming the path). Particles start with the **Initial velocity** of their part, if it has one. The solver run is verified (`scripts/verify-dem-mpm/run.mjs`): seeded spheres and 2D circles over a wall, plain/cluster/custom inlets (injected particle count 4 → 5), and pre-placed built-in/custom clusters all finish with exit 0 on Kratos 10.4.4, and the solver-written GiD `.post.bin` files read back through the native reader (`Sphere` and `Circle` element layouts, Nodal `VELOCITY`/`RADIUS`) with four particles' radii `0.08 m` and a velocity spread `0.755 m/s` (one bounced, three falling). `scripts/screenshots/check-dem-particles.mjs` opens the captured DEM result in the viewer: spheres auto-enable from the 4/4 `RADIUS` field, the Field panel's `VELOCITY` `Z` contour (`data: -0.491 … 0.510`) colours the particles across both colormap ends, and the Spheres panel's **By radius** toggle switches them to the radius colouring. Bonded/damage particles are not yet authored.

**MPM material points** (former roadmap item 69, MPM increment 1): the **MPM (material point)** problemtype authors a material-point case on a background grid. Assign the material body **Body** (its elements carry the `MPMUpdatedLagrangian*` names) with a linear-elastic, hyperelastic Neo-Hookean, disp-Newtonian fluid, Mohr-Coulomb (perfectly plastic or strain-softening, residual parameters defaulting to the peaks) or Borja Cam-Clay material — all gated by the axisymmetric/UP modes like the linear set — `MATERIAL_POINTS_PER_ELEMENT` sets how many points the solver generates inside each body element, so no particle seeding step is needed — assign the background mesh **Grid**, and prescribe displacements, conforming slip boundaries (friction coefficient + tangential penalty, frictionless at zero) and particle loads on grid parts (all three target the `Background_Grid` root and slice into the grid file). Generate writes the two split files the solver reads (`<stem>_Body.mdpa`, read into `Initial_MPM_Material`, whose name the materials carry; `<stem>_Grid.mdpa`), the standard document with grid/body import settings, `mpm_vtk_output_process` outputs and gravity as its own process list; `auxiliary_variables_list` carries `NORMAL` and `NODAL_AREA` (the particle boundary conditions check it), and the slip process carries its `ApplyMPMSlipBoundaryProcess` process name so the analysis adds the friction variables. **Coupling Dirichlet/Neumann** conditions attach to the conditions of a grid interface part (the solver generates material point conditions under `MPM_Material.<part>` from them; no same-named Body part is required) — penalty, Lagrange or perturbed-Lagrange imposition for Dirichlet, and the process-valid parameters only (no `interval`/`value` for coupling Dirichlet, no `modulus`/`direction` for coupling Neumann). **Particle Dirichlet** imposes the same parameter family directly on the points inside a grid part (constrained "slip" is the particle-based slip boundary); both it and coupling Dirichlet default to one material point per condition and refuse a non-positive count or penalty coefficient by name. Two formulation modes complete the form: **Axisymmetric (2D)** (axisymmetric law, `Axisymmetry` element names on the body) and **Pressure dofs (UP)** (hyperelastic UP laws + `ppp`/`none` stabilization) — laws gate by mode, so a mismatched assignment is refused by name; axisymmetric+UP together is refused (no registered law). The solver acceptance run is verified (`scripts/verify-dem-mpm/run.mjs`, 11/11 PASS on Kratos 10.4.4): body/grid documents and linear elasticity with MPM VTK outputs, slip friction + particle point load, coupling Dirichlet/Neumann, particle Dirichlet (slip), axisymmetric and UP, hyperelastic, fluid, Mohr-Coulomb (perfect/softening) and Borja Cam-Clay laws all finish with exit 0, and the deferred-law probe records Johnson–Cook as explicit-only in the pinned MPM application and no registered Hencky perfect-plastic von Mises law.

## Particles on a structure

**Particles on a structure (DEM)** is for rocks, balls or grains that hit something which bends: a barrier, a hopper wall, a protective plate. The particles move as in a DEM case, the structure as in a structural one, and each step they exchange positions and contact forces. The particle solver on its own only knows rigid walls.

1. Seed the particles, or open a mesh that has them. Assign **Particles** with a sphere material, and give them an **Initial velocity** if they already move when the run starts.
2. Assign **Structure body** with its material and hold it with **Displacement**.
3. Assign **Particle contact surface** to the faces that can be hit: the shell part itself, or the outer faces of a solid. The contact takes Young modulus and Poisson ratio from the structure's material. If the structure has several materials, enter the values of the surface.
4. Assign **Rigid wall** to surfaces that do not move, such as the ground.
5. Set the **Time step**. Both solvers use it. A contact should last at least 50 steps; run again with half the step to see whether the result settles.

The run list and the sidebar show the largest contact force and how far the surface moved. The particles are written to `<stem>_Post_Files`, the structure to `vtk_output`, at the same times.

A particle that goes through the surface ends the run as failed, with the place and the time. Use a smaller time step then.

Kratos adds a full contact force for every face a particle presses on. A particle aimed exactly at a mesh node of a surface that bends presses on all faces around it: in the case below the peak force is then 3.5 times too high. The results say so when this happens in more than a tenth of the contacts. Aim beside the node or use a finer mesh.

A particle touches a shell at its middle surface; half the thickness is not added. The case is 3D and uses implicit time integration. Self-contact of the structure and MPI are not included.

`scripts/verify-particles/run.mjs` drops a 4.1 kg steel ball at 2 m/s on a steel plate of 1 m × 1 m × 10 mm with pinned edges, and compares it with a calculation without finite elements (the Hertz law and the vibration modes of the plate). Kratos 10.4.4 gives a rebound of 0.421 m/s (expected 0.424), a peak force of 10.74 kN (10.58) and a deflection of 2.401 mm (2.406). From a time step of 40 µs to 10 µs these change by about 0.3 %. The momentum the ball loses is what the plate receives, and equals the change of the plate's own momentum and the impulse of its supports to about 1 %.

## Electrostatics

**Electrostatics** computes the electric field between conductors, the charge on each and the capacitance between them.

1. Mesh the insulation, including the air around the parts. Give each insulating region its own part, assign it as **Insulating body** and set its relative permittivity.
2. Assign **Electrode** to the surface of each conductor with its voltage. Use 0 V for ground. A meshed conductor can be an electrode as a whole.
3. Add a **Surface charge** or **Body charge** if there is one.

A face with no electrode and no charge lets no field through, like a symmetry plane. To represent open space, put the outer boundary several times the size of the parts away and compare two sizes.

The run writes the potential in V, the field in V/m and the energy density in J/m³. The panel shows the capacitance and the largest field. `kkss-electrostatics-v1.json` in the run folder holds the charge and voltage of every electrode, the stored energy and the capacitance between each pair. In 2D the charges, energy and capacitances are per metre of depth.

Electrodes that touch count as one conductor. The run stops if their voltages differ. Fields at sharp edges grow as the mesh is refined, so round an edge before comparing its field with a breakdown strength. Magnetic fields and time-varying fields are not covered. For the current through a conductor, see [Resistive heating](#resistive-heating).

## Resistive heating

**Resistive (Joule) heating** computes how warm busbars, heaters and wires get from the current they carry. It is the Convection-Diffusion case with an electric part, so all thermal conditions work as before.

1. Assign every body as **Thermal body** with a material. Give conductors an **Electrical conductivity** in S/m. Leave it at 0 for insulation, which then carries heat only.
2. Assign **Electric terminal** where the current enters and leaves. Give each terminal a voltage or a total current. At least one needs a voltage, for example 0 V. In a transient case both can be functions of time such as `10*t`.
3. Add the cooling: fixed temperatures, convection or radiation. A transient case also needs an initial temperature.

If the resistance changes with temperature, set the **Resistance temperature coefficient** (0.0039 per kelvin for copper) and the reference temperature at which the conductivity holds. The run then solves current and temperature in turn until they agree. A current that makes more heat than the case can carry away has no steady answer, and the run stops and says so.

The run writes the potential in V, the current density in A/m² and the heat in W/m³ beside the temperature. The panel shows the resistance, the heat and the highest temperature. `kkss-joule-v1.json` in the run folder also holds the voltage and current of every terminal, the largest current density and, for a transient case, the energy. In 2D currents, heat and energy are per metre of depth. The potential reads 0 in bodies without current.

Two materials that touch are in perfect electrical contact. Alternating and induced currents, contact resistance and MPI are not covered.

## Time steps in transient heat cases

**Time scheme** decides how a transient heat case steps through time. It is a setting of heat transfer, resistive heating and thermo-mechanical cases.

| Time scheme | Strength | When to use it |
|---|---|---|
| **Crank-Nicolson (θ = 0.5)** | The more accurate of the two with short steps | When the history matters. This is the default, and what Kratos does on its own. |
| **Backward Euler (θ = 1)** | Damps swings at any step length | Long steps, sudden changes, and runs towards a steady state |

With Crank-Nicolson and steps that are long for the smallest cell, temperatures after a sudden change swing around the right value instead of settling. A block of 16 × 16 × 16 cells whose faces were heated at once by 100 K was still up to 0.12 K off after 100 such steps. With Backward Euler it had reached its final temperature exactly.

Generate reads the cell sizes and the materials, and warns when such swings can last until the end of the run. The warning names a step length that is short enough. Materials with a conductivity, density or specific heat from a table are left out of that check.

## Still-air convection (thermal face)

The thermal face condition's **Still air** mode (with Add ambient convection on) replaces the guessed constant coefficient with natural-convection correlations (former roadmap item 108): Churchill–Chu on vertical faces (Ra scaled by cos tilt), plate correlations (0.54/0.15 hot-up, 0.52 hot-down) on horizontal ones, air properties at the film temperature. A generated `kkss_still_air.py` process beside the case classifies the part's faces and joins neighbours into surfaces. The characteristic length is that of the whole surface (A/P horizontal, height along gravity vertical), so the result does not depend on the mesh size. It then blends the classes by area — one coefficient per property set, stated — and updates `CONVECTION_COEFFICIENT` from the part's mean temperature each step. The coefficient field is the initial value. A stationary solve (`scripts/verify-thermal/run.mjs`) of the 100 × 100 × 2 mm vertical plate at 5 W reads 342.41 K without radiation and 322.02 K with emissivity 0.9, within 0.003 K of a hand calculation of the same correlations; laid flat (tilted 90°) it reads the horizontal-correlation values 330.97 K and 318.60 K. A mesh of 8 × 8 cells gives the same temperatures within 0.002 K. **Thermal contact resistance** (former roadmap item 109, thin-layer route — the pinned application has no contact/mortar condition): assign **Contact resistance** to one part with the touching partner part, a layer thickness and the resistance in K·m²/W. Generation duplicates the interface into the partner's moved interface copies, the layer's bottom nodes (coincident with the assigned part's interface) and the layer's top nodes (coincident with the partner's copies); the layer elements use their own nodes and a material row with conductivity k = thickness / resistance, and TEMPERATURE equality constraints tie each layer node to the adjacent body's node so the blocks keep their own nodal conductivity (Kratos' Convection-Diffusion elements read CONDUCTIVITY from nodes, so sharing interface nodes would smear the layer conductivity into both blocks). Parts that share no coincident faces are refused by name; a real stationary solve of two blocks in series carries 2000.800 W/m² against ΔT/(L₁/k₁A + R/A + L₂/k₂A) = 2000.800 W/m² (`1.3e-6` relative, analytic node temperatures to `2e-5 K`), and the R = 0 conforming case reproduces linear perfect-contact conduction exactly at VTK output precision (a zero-resistance layer is refused by name).

## Thermo-mechanical one-way (structural)

A structural case can take a nodal temperature and turn it into thermal strain (former roadmap item 68, one-way half). Pick a **Thermal** material law — `ThermalElasticIsotropic3D`, `ThermalLinearPlaneStrain` or `ThermalLinearPlaneStress` (`ConstitutiveLawsApplication`), offered for the same solid/shell formulations as the elastic laws — and set **THERMAL_EXPANSION_COEFFICIENT** and **REFERENCE_TEMPERATURE** in the material card. Assign **Temperature** (Initial conditions branch): a constant, an expression, or **From field…** a `TEMPERATURE` field of a thermal result (item 92's sampled NodalData); the driver declares the `TEMPERATURE` variable before the mesh is read (the structural solver never adds it). The law subtracts α·(T − T_ref) from every normal strain at the Gauss points ((1+ν) factor in plane strain). Generate refuses, by name: a thermal law with no Temperature assignment, a negative expansion coefficient, and thermal laws under eigenvalue/harmonic analyses. The two-way half is the **Thermo-Mechanical** problemtype (former roadmap item 68): both domains read the one shared case mesh — the solver clones it into `ThermalModelPart` on shared nodes — with a Thermal law on the structure side, and Generate refuses a plain elastic law by name because it would silently decouple the thermal strain. A real solve of a four-element steel bar (`scripts/verify-thermal/run.mjs`) verifies both closed forms and the coupling: the free bar expands at αΔT = `1.2e-4` (relative strain error `3.3e-8`) with von Mises stress `2.4e-7 Pa` (zero); the clamped bar reads |σ| = EαΔT = 24 MPa with zero relative error; a plain elastic law on the two-way problemtype is refused by name naming its missing THERMAL_EXPANSION_COEFFICIENT; and the two-way staggered case preflights clean (0 errors, 0 warnings) and solves a shared-mesh steady 300→400 K linear field to `9e-5 K`, its mean tip expansion `0.00068193 m` matching the analytic integral `0.00068220 m` within 0.04 %.

## Element types and the case mesh

Kratos solvers expect specific element/condition block names in the mdpa, and your mesh may be named for different physics (or come from a generic mesher). Each problemtype declares what its solver needs, and **Generate checks the mesh**: when any block name differs, a renamed copy **`<name>_case.mdpa`** is written next to the original (which stays untouched) and `model_import_settings.input_filename` points at it. A notification lists the renames; `Properties` blocks are preserved verbatim.

- **Structural** has no solver-side element replacement, so concrete names are required: the **Element formulation** field picks one of the solid (small/total/updated Lagrangian, mixed, OSS, Q1P0, SPRISM, axisymmetric), beam, truss and cable, shell and membrane, or discrete point/line/surface-mass, spring and bushing formulations, and each names exactly the block shapes Kratos registers for it. The **material law** picker only offers the laws written for the chosen formulation: linear elastic (2D/3D solid, axisymmetric, beam, truss and cable, shell, membrane, point mass, spring, bushing, line and surface mass) plus the `ConstitutiveLawsApplication` hyperelastic, plasticity (isotropic, kinematic, finite-strain, J2), damage and viscous laws for solids and shells — factory laws write their `law_type`/`yield_surface`/`plastic_potential` keys and pull the application into the driver's requirements. Generate refuses a mesh block the formulation has no element for instead of inventing a Kratos type. Surface/line condition blocks become `SurfaceLoadCondition3D3N` / `LineLoadCondition2D2N`. **Point, moment and moving loads** need no condition blocks in the mesh: assigning them re-emits the part's nodes (or line entities) as `PointLoadCondition` / `MovingLoadCondition` blocks in a sibling SubModelPart that the process targets — a moving load travels along the part's lines at its velocity from its origin. **Analyses** cover static, implicit and explicit dynamics (central-differences or multi-stage, no system solve), eigenvalues (choosable eigensolver, optional modal decomposition and mass normalization — all needing `LinearSolversApplication`) and harmonic response: modal superposition for the regular loads, or a direct complex solve over the assigned real (`Point load`) and imaginary (`Imaginary point load`) load parts (needs `LinearSolversApplication` for `pardiso_lu_complex`).
- **Fluid** (and its variants), **Convection-Diffusion**, **Potential Flow** and **Shallow Water** solvers replace elements internally, so their meshes get *generic* names (`Element3D4N`, `WallCondition3D3N`, `SurfaceCondition3D3N`, `LineCondition2D2N`).
- Point (single-node) condition blocks are never renamed — their names are load-specific (e.g. `PointLoadCondition3D1N`).

If the mesh already matches, no copy is made and the case points at the original mdpa. (That conditional applies to `.mdpa` sources only: any other format is always converted, so a `.vtu` or `.msh` source gets a `<name>_case.mdpa` even when no block needed renaming. A converted mesh carries no verbatim `Properties` — like every other foreign-format export — and a source with no SubModelParts produces a case with nothing to attach conditions or materials to, which Generate reports as a warning.)

### Thermal and electric meshes

These cases always solve on triangles or tetrahedra. Generate cuts quadrilaterals, hexahedra, wedges and pyramids in the case mesh, because Kratos integrates its 4-node and 8-node diffusion elements at a single point. A steady case on 30 × 30 hexahedra ended normally with temperatures of ±3.5 × 10¹⁰ where the answer lies between 0 and 1.

Where two materials touch, the case mesh repeats the shared nodes and ties the copies together. Kratos reads the conductivity at the nodes, so a shared node would give both sides the value of one material. With separate nodes, two layers with conductivities 50 : 1 follow the exact profile. These ties do not run under MPI. The reduced-order problemtypes cannot use them either, and Generate warns when their materials touch.

Buoyancy and conjugate heat transfer cases use the same steps for the fluid and the solid mesh. In a **Thermo-Mechanical** case the structure keeps its own elements, and `kkss_thermal_copy.py` beside the case corrects the thermal copy of the mesh when the run starts. That copy needs first-order elements.

### Hexahedra in flow cases

A flow mesh of hexahedra is solved as it is with **Quasi-static VMS**, **FIC** and **Stokes**. Kratos has no hexahedra for its other formulations, and its wall condition exists for triangles only. Generate therefore cuts the cells into tetrahedra in the case mesh when:

- the formulation is another one, or **Element integrates in time** is on;
- an outlet has a pressure other than zero, or a hydrostatic one;
- a wall law, wall y+, a periodic boundary or aerodynamic coefficients are assigned;
- the mesh has more than one cell shape.

A warning names the reason. Inlets, walls with and without slip, outlets at zero pressure, and the force on a wall work on hexahedra. Quadrilaterals in 2D follow the same rule for the formulation and the cell shapes. Turn on **Orthogonal subscales** when the flow in and out of a pipe has to balance closely: in the [pipe tee](https://github.com/loumalouomega/KKSS/blob/master/doc/guide/tutorial-pipe-tee.md) it takes the difference from 1.0 % to 0.2 % on the same mesh.

The other flow cases follow the elements that Kratos has:

| Case | Hexahedra | Quadrilaterals |
|---|---|---|
| Turbulent, two-fluid, embedded, free-surface and potential flow | cut | cut |
| Buoyancy and conjugate heat transfer | cut, like [every thermal mesh](#thermal-and-electric-meshes) | cut |
| Compressible flow | – | kept without shock capturing and with **Entropy based**, cut with **Physics based** |
| Shallow water | – | kept for **Linear waves** with BDF, cut otherwise |
| Fluid of a reduced-order, fluid-structure or CoSimulation case | cut | as in Fluid |

In a coupled case the structure keeps its hexahedra. For **Fluid-Structure Interaction** in 3D only the faces of its interface are cut into triangles, because Kratos copies them as triangles. Faces with nodes in the middle of their edges are refused there, so mesh the structure with linear cells.

The `hexahedra` families of `scripts/verify-fluid/run.mjs` solve a channel with a known answer in each of these ways, also with a turbulent flow and with a plate under it.

### Partly refined meshes

**Refine** in Mesh can split only some hexahedra or quadrilaterals of a mesh. The new nodes on the edges and faces of their unsplit neighbours are hanging nodes, tied to the corners there. Generate ties what the case solves for: displacement in a structural case, temperature in a thermal one. You do not choose the variables.

| Accepted | Refused |
|---|---|
| Structural solids (small displacement, B-bar, mixed strain, total Lagrangian, axisymmetric small displacement) in static, implicit dynamic and eigenvalue analyses | Shells, beams, updated Lagrangian, buckling, frequencies under load, harmonic, earthquake and explicit analyses, contact, **Rests on** |
| Heat conduction, steady and transient, with several materials | Contact resistance, coupled cases, electrostatics, flow and every other case type |

Nothing runs under MPI with hanging nodes. The refusal names the reason; refine the whole mesh instead, or run **Simplexify** before refining a part.

In the accepted cases a linear displacement or temperature comes out exact across the border. A thermal case cuts the hexahedra into tetrahedra, so Generate picks the diagonals of a coarse face to match the small faces on it, and ties its middle node to the two ends of that diagonal. With ties to all four corners the temperature was off by 0.16 K in a field of 84 K.

**Forces at a support.** Kratos writes at each node only the forces of its own elements, and part of a support's force then stands at the nodes tied to it. For a cantilever with two cells refined at its clamp, the reactions added up over the clamp were 34 % too high. `kkss_tied_reactions.py` beside the case moves them to the nodes they belong to after each step. It does the same for rigid links and cyclic symmetry, and for the heat flow through a fixed face.

Checked with Kratos 10.4.3 by item `hanging` of `scripts/verify-structural/run.mjs` and `scripts/verify-thermal/run.mjs`.

## Run and watch results

**Run case** re-generates the files and opens a terminal named `Kratos: <case>` with the configured environment, running `python MainKratos.py` in the case directory. The solver's output streams in the terminal; `Ctrl+C` interrupts it.

**Open results** opens the first file in `vtk_output/` with the VTK preview. Because the preview watches its folder, the timeline grows automatically as the solver writes more steps — you can watch the solution evolve while it runs.

All three actions are also available from the Command Palette: **Kratos Case: Generate Case Files**, **Kratos Case: Run Case**, **Kratos Case: Open Results**.

## Verifying the fluid cases against a solver

`scripts/verify-fluid/run.mjs` runs one small case per fluid family through the same `caseRun` path the sidebar uses — generate, launch, `case_status` — and reports pass/fail/skip per family:

```
node scripts/verify-fluid/run.mjs --list
node scripts/verify-fluid/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

The `hexahedra`, `slip`, `shallow-water` and `formulas` families compare with exact answers: a channel, a bend with a wall without friction, waves in a basin, and 15 formulas. The others are the monolithic, fractional-step, Stokes and weakly compressible Fluid formulations, the embedded and two-fluids cases, the three RANS turbulence models on a channel, and the wind-tunnel sphere on the wizard's mesh. Each of these uses a tiny mesh and a few steps: a smoke run proving the generated `ProjectParameters.json`, materials and `MainKratos.py` are accepted and run to completion, not a physics benchmark. A family whose Kratos applications are not installed is skipped with the missing names (exit 0); a family that fails exits 1 with the log; no Kratos at all exits 2. The report is written to `verify-fluid.json` in the output directory.

Two upstream Kratos bugs surfaced through the harness. Monolithic BDF2 with a classic element (plain QSVMS/DVMS/VMS/FIC) segfaults stock Kratos, so the Fluid default time scheme is Bossak (Kratos' own solver default); the monolithic family runs plain QSVMS with Bossak, and the weakly compressible family (whose element integrates in time) keeps BDF2. The BDF2 option stays exactly what Kratos' own tests use, and a family watches the crash. The serial two-fluid solver of Kratos 10.4.3 is asked for under a name that Kratos does not ship (`navier_stokes_two_fluid_solver`; only the plural exists), so every **Two Fluids** case ended at once. The `MainKratos.py` of such a case now supplies the name, and nothing has to be changed in Kratos.

**The wall y+ needs the solver's reactions.** The wall y+ monitor is computed from the wall's `REACTION`, so a case that assigns it turns `compute_reactions` on for the solver — without them the y+ process reads a variable nobody wrote and the run dies in the first time step. The y+ itself is a **condition** variable in Kratos (it is computed per wall face, from that face's parent element), so it is written by a second, condition-typed VTK output on the wall's own part — a file beside the volume output, holding the wall's faces. Asking the volume output for the y+ as nodal data writes a column of zeros, because the nodes never carry it. A SubModelPart whose node list does not cover the nodes its conditions use makes that condition output crash Kratos, so a wall part must list every node its conditions touch.

## Verifying the compressible, embedded, free-surface, buoyancy and conjugate-heat cases

`scripts/verify-gid-flows/run.mjs` generates each case through `case_generate`, solves it with a real Kratos install and checks physics on the written results (verified on Kratos 10.4.4):

| Family | What is checked |
|---|---|
| Compressible Fluid (adaptive and fixed step) | a uniform free stream stays exactly uniform (density, velocity, pressure) |
| Compressible Fluid (sound) | a small sound wave in a closed box of 1 m has changed ends after the time `L / c`, with 98 to 99 % of its height, on triangles and on quadrilaterals |
| Embedded Fluid | a sphere given only by a `DISTANCE` field accelerates the flow around it, has positive drag and negligible lateral force |
| Free Surface | a water column collapsing under gravity: the front advances and the column sinks |
| Buoyancy | a differentially heated cavity forms one convection roll within the wall temperatures |
| Conjugate Heat Transfer | the interface temperature is continuous and the hot solid warms the fluid |

Three things these runs showed, which matter when you set up your own case:

- **Closed flow domains need a pressure reference.** With no outlet the pressure is defined only up to a constant and Kratos writes `NaN` fields while still exiting 0. Generation warns; assign an *Outlet* (one node, value 0) to set the reference.
- **Embedded Fluid's `DISTANCE` sign.** Kratos reads it as negative in the fluid, the opposite of a signed distance to the body. The **Distance sign** option (default: negative inside the body, as `sdfDistance` writes it) flips it in the generated case mesh; choose *negative in the fluid* if your mesh already follows the GiD convention.
- **Free Surface needs a source build.** `FreeSurfaceApplication` ships in no PyPI wheel, and at 10.4.4 it does not compile unpatched (`edge_data.h` and `edgebased_levelset*.h` take their Variables by non-const reference). The family is skipped when the application cannot be imported.

## GeoMechanics cases

Assign **Soil** to the porous body, **Fixed displacement** to the supports, and at least one water-pressure condition: uniform (0 = drained; Kratos pore pressures are negative in compression), **Hydrostatic** below a water level, or a **Phreatic line**. Loads are a line load (2D) or surface load (3D) on boundary conditions, and **Excavated soil** removes a part in an extra stage. Each stage is its own `ProjectParameters` file and `MainKratos.py` runs them in order; the last stage writes `vtk_output`, the earlier ones `vtk_output_<stage>`. Load conditions are reordered in the case mesh to match their element's edge or face, which the solver requires.

Two limits, both measured: the K0 procedure needs a Mohr-Coulomb soil (on a linear elastic one it leaves a singular system), and the application has no Modified Cam-Clay law of its own. Pore pressure is only drained where you say so: after an excavation, give the pressure condition to a part that survives it.

`scripts/verify-geomechanics/run.mjs` checks the cases against Kratos 10.4.4: Terzaghi consolidation within 0.005 pore-pressure RMSE and 1 % settlement, an exact linear steady seepage profile, and heave of an excavation floor after a K0 stage.

## Verifying the structural cases against a solver

`scripts/verify-structural/run.mjs` runs generated structural cases through the same `caseRun` path and checks the roadmap acceptance items:

```
node scripts/verify-structural/run.mjs --list
node scripts/verify-structural/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

Item 56 runs a static point-load ramp and a `csv_table` displacement; item 89 solves a cantilever eigenvalue problem with mass-normalised eigenvectors and reads its modal mass through `case_modes`; item 92 maps the fluid cylinder tutorial's pressure onto a structural surface pressure and checks the resultant force and the uncovered-source refusal; item 95 checks a spring to ground, a point mass, a rigid link across a gap, and two beams joined by a rigid link against a calculation by hand; item 96 matches a flat `[0/90]s` laminate plate to CLT and checks a ply at strength reads failure index 1; item 98 checks the rotating annulus radial and hoop stresses against the closed form; item 99 compares a 45° cyclic sector with the full ring and the Lamé solution, and its vibration modes with those of the ring; item 103 releases a cantilever with an initial velocity and fits its damping ratio from the tip-displacement peaks; item 107 checks the stress-error patch test, two-material interface and plate-with-hole refinements; item 110 runs the 2 % damped shake-table sweep and checks its peak frequency, amplification and static limit; item 120 compares buckling loads with closed forms and checks that a part in tension gets no number; item 154 compares the frequencies of a bar under tension and compression with the closed form; item 155 compares shortened load steps with 60 small ones for shells, solids, rubber and plastic, and checks that a load the bar cannot carry is reported; item 158 checks supports that only push: a beam on three supports carries half the load on each of the first two and none on the third; item 159 lets solids, beams and shells go from a bent shape and checks that they keep their energy over ten swings, and that a coarse time step is reported; item `axisymmetric` checks that the loads of an axisymmetric pipe act on the whole circumference; item `hanging` solves partly refined meshes against whole ones: linear displacements, free fall, vibration modes, bending and support forces; item `laws` shears one block of every solid element past yield, with every material law offered for it, and compares the force. It needs `StructuralMechanicsApplication`, `LinearSolversApplication` and `FluidDynamicsApplication`, prints PASS/FAIL per check, writes `verify-structural.json` to the output directory, and exits 2 when the Kratos environment is unusable.

### Static beam diagrams

Open the generated `beam-results.jsonl` in Section Designer. For two-node CrLinear beams in Kratos 10.4.3, the exporter places local FORCE and MOMENT at 25%, 50% and 75% of the original length. It reverses the 2D Mz sign to match linear Timoshenko results. Re-run older spatial portal cases to correct the stored stations.

For a beam along +X with a downward point load, a cantilever has negative Mz at its left clamp. A simply supported beam has positive Mz under a central load and local Vy changes from negative to positive. The viewer stops at the outermost samples. To check the analytical end values, set `KKSS_KRATOS_PYTHON` to a Python executable with StructuralMechanicsApplication when running the staged `caseBeamResults.test.js` test. It extrapolates within each unloaded span.

In 3D, a cantilever along +X loaded toward −Z at its tip has negative Vz and positive My. The linear Timoshenko exporter reverses Kratos 10.4.3's BENDING_MOMENT_Y to match CrLinear and the section stress formula. Regenerate and rerun older 3D linear Timoshenko cases before interpreting My or stress. The sample source identifies the reversal. A positive tip torque gives positive T and a right-handed twist about +X.

### Beam end releases

For static two-node CrLinear beams, the generated driver saves the bending rotations listed in each element’s `CONDENSED_DOF_LIST`. A member with a release has an optional `releasedAxes` pair in `beam-results.jsonl`, in connectivity order. For example, `["z", "yz"]` releases local z at the first node and both bending rotations at the second. An empty string indicates no reported bending release at that end. Older files lack this information. A zero moment alone does not identify a hinge.

The staged `caseBeamResults.test.js` test also checks each released end of a 2 m span with a central 1000 N load. Extrapolating the interior samples on each element gives moment magnitudes of 0 N·m at the hinge, 312.5 N·m at midspan and 375 N·m at the fixed support. The exporter keeps the measured stations.

Run `python scripts/verify-structural/beam_releases.py` from the Problemtypes checkout with Kratos Structural Mechanics 10.4.3. This is a solver check. In a case, assign [Hinged ends](#hinged-member-ends).

For two linear corotational elements along X under a central point load P, the test keeps both nodal end rotations fixed and changes only the element’s `CONDENSED_DOF_LIST`. A successful release changes the end moment magnitude from PL/8 to zero and the midpoint deflection from PL³/(192 EI) to 7PL³/(768 EI), where L is the full span.

The zero-based indices for `CrLinearBeamElement2D2N` are 2 at the start and 5 at the end. For `CrLinearBeamElement3D2N`, rotations about local axes 2 and 3 use 4 and 5 at the start, 10 and 11 at the end. Both Skyline LU and conjugate gradient passed. The two-node `CrBeamElement` and `LinearTimoshenkoBeamElement` kept their fixed-end response in this linear static test. The result does not cover dynamics or nonlinear solution strategies.

## Verifying the thermal, thermo-mechanical and multi-stage cases against a solver

`scripts/verify-thermal/run.mjs` runs generated thermal, thermo-mechanical and multi-stage cases through the same `caseRun` path and checks the roadmap acceptance items:

```
node scripts/verify-thermal/run.mjs --list
node scripts/verify-thermal/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

Former roadmap item 57 runs a two-stage structural sequence (linear then non-linear static, checking both output folders, stage-labelled convergence records and matching tip displacement), a transient heat-up split across two convection-diffusion stages whose frames match a single-stage reference exactly, and the ordinary preflight refusal when an assigned SubModelPart is removed from the mesh. Former roadmap item 58 runs a transient thermal case from the linear field `300 + 10*x`, both as an expression and as a spatial field source sampled onto a finer nine-node mesh, and checks that the first output frame reports the same linear values. Former roadmap item 68 solves the free and clamped thermal-elastic bars, checks the plain-elastic refusal by name, preflights the two-way shared-mesh case clean and solves its steady 300→400 K field and expansion. Former roadmap item 108 runs the 100 × 100 × 2 mm plate at 5 W vertical and laid flat, with and without radiation, comparing its mean temperature and mean h with the hand correlations (within 0.1 K and 0.1 W/m²K). Former roadmap item 109 solves two blocks in series with a contact-resistance layer against the series-conduction formula and checks the R = 0 conforming perfect-contact limit and the zero-resistance refusal. It needs `StructuralMechanicsApplication`, `ConvectionDiffusionApplication`, `LinearSolversApplication` and `ConstitutiveLawsApplication`, prints PASS/FAIL per check, writes `verify-thermal.json` to the output directory, and exits 2 when the Kratos environment is unusable.

Former roadmap item 128 checks **Electrostatics** on Kratos 10.4.3. Concentric spheres match 4πε·ab/(b−a) within 0.3 %. Plates with two dielectrics, a meshed conductor, a body charge and a face charge match their closed forms. Two spheres of radius 100 mm with centres 600 mm apart, checked by hand with the outer boundary 4 m away, give 7.17, 6.80 and 6.77 pF on finer and finer meshes against 6.68 pF. With the outer boundary only 1 m away the same pair reads 6.46 pF when that boundary is insulated and 6.95 pF when it is grounded.

Former roadmap item 135 checks **Resistive (Joule) heating** on Kratos 10.4.3. The insulated steel wire of FreeCAD's Joule heating example carries 2.387 A/mm² for 50 s and reaches 351.09 K, the value J²t/(σρc) gives. A wire with cooled ends is σV²/8k warmer in the middle. A copper wire whose resistance grows with temperature settles within 0.01 % of the hand balance, for a given current and for a given voltage. An excessive current, a terminal on an insulator and an open circuit are refused with the reason.

Former roadmap item 160 checks conduction in the coupled cases against the exact profile. Thermo-mechanical cases on hexahedra and with two layers of 50 : 1 agree within 0.0001 K, where they were 1.4 K and 2.0 K off before. Still fluid in a buoyancy case agrees within 0.04 K, and a two-material wall beside still fluid in a conjugate case within 0.02 K. The conjugate check needs `FSIApplication` and `MappingApplication`.

Item `hanging` heats partly refined blocks. A linear temperature is exact in the steady case, two layers of 50 : 1 refined on either side follow the exact profile, and the heat through a wall is right on a face with hanging nodes too.

Item `steps` heats a block of 4,096 hexahedra in steps of 1 s. Crank-Nicolson leaves swings and the case warns of them, Backward Euler reaches the exact linear temperature, and so does Crank-Nicolson, within 0.001 K, with the step that the warning names. A thermo-mechanical case takes the same setting.

## Verifying symmetry, ALE, contact and adaptive remeshing cases against a solver

Four scripts run these generated cases through the same `caseRun` path, print PASS/FAIL per check and write their `verify-*.json` report to the output directory:

```
node scripts/verify-symmetry/run.mjs --install ~/src/Kratos/bin/Release
node scripts/verify-fsi-ale/run.mjs --python <python> --mok-dir <Mok FSI tutorial folder> --steps 3
node scripts/verify-contact/run.mjs --install ~/src/Kratos/bin/Release
node scripts/verify-adaptive/run.mjs --install ~/src/Kratos/bin/Release
```

The symmetry harness (former roadmap item 24) mirrors a quarter-plate result twice and compares every shared node against a full-plate solve: 81/81 nodes match component by component with max difference 0, including the opposite-sign `Ux` range `−4.76e-9…4.76e-9`; a revolved axisymmetric pipe keeps scalar fields constant across 12 layers (max difference 0), rotates displacement into radial/axial components (max radial error `1.7e-18`, axial 0, max hoop `1.9e-10`) and maps all 300 copy nodes to source nodes 1–25. The browser copy-pick check is `scripts/screenshots/check-mirror-view.mjs`. The ALE harness (former roadmap item 46) runs the Mok FSI tutorial setup for three coupled steps to fluid VTK frames, confirms non-zero `MESH_DISPLACEMENT` (`1.32e-6`), and `mesh_ale_quality` reports no inverted element in any of the 3 frames and worst relative shape quality `0.999992` (`minMeasureRatio` `0.999975`) on 9795 elements; it needs the Mok tutorial assets from KKSS (`--mok-dir` or `KRATOS_MOK_FSI_DIR`). The contact harness (former roadmap item 55) and the adaptive harness (former roadmap item 67) run the mesh-tying/Hertz and L-shape checks described in their guides: the tied non-matching blocks match the single-block displacement to 0.363 % (limit 2 %), Hertz fitted half-width 0.50332 vs analytic 0.5 (0.664 %), and the L-shape adapted from 54 to 405 elements at target 400, with corner density ratio 1.546, all six boundary SubModelParts preserved non-empty, and the next solve's global error falling from `4.76e-10` to `1.88e-10` (indicator sum `2.666e-9` to `2.632e-9`). The symmetry, contact and adaptive scripts need `StructuralMechanicsApplication` and `LinearSolversApplication` (`ContactStructuralMechanicsApplication` for contact; the Mok FSI setup also needs `FSIApplication`, `FluidDynamicsApplication`, `MappingApplication` and `MeshMovingApplication`).

## Verifying optimization and ROM cases against a solver

`scripts/verify-optimization-rom/run.mjs` runs the optimization control/ROM matrix and the shape-optimization mesh-motion and enhanced-ROM acceptance cases (`--item 18|77|all`):

```
node scripts/verify-optimization-rom/run.mjs --python <optimization Python> \
  --rom-python <RBF-enabled Python> --rom-env PYTHONPATH=<build> \
  --rom-env LD_LIBRARY_PATH=<mkl-libs>:<build>/libs --item all
```

Former roadmap item 18 (10/10 checks on Kratos 10.4.4): one optimization run per control lowers material control strain energy `9.311305764e-3 → 9.187224437e-3` (4 rows, `Structure.Solid_0_0.vtm` frames and series), thickness control mass `39.25 → 39.00686546` (implicit filter + adaptive sigmoidal projection, penalty 1), shape control mass `3925 → 2540.049134` (explicit linear filter radius 0.4, `nearest_entity`/cosine damping on `Structure.Support` `[true,true,true]`, mesh motion none) and SIMP strain energy `9.49539942e-8 → 9.41857341e-8` (density penalty 1 / Young penalty 3, 2 materials); structural ROM + HROM trains 17 runs with stages `["ROM","HROM"]`, one mode, singular value 1, HROM element/condition 1 each and weights, `rom_data/*`, `vtk_output_ROM_Fit0` and restores `StructuralMaterials.json` (Young modulus `2.1e11`); thermal/fluid/potential-flow ROMs restore unchanged inputs (`300`, `2`, `0.1`) with valid `rom_data/` and VTK outputs (potential flow uses a closed-boundary 2D triangle square); a **Stop** request stops optimization cleanly (exit 0, `[stop requested - finalizing]`, well-formed summary) and ROM cleanly (exit 0, `[stop requested - the ROM database is partial]`, summary `stopped:true`, `runs:1`, `train:300`, `singularValues:false`, materials restored). Solver-captured fixtures live under `src/test/fixtures/optimization/` and `src/test/fixtures/rom/`, pinned by `optimizationSummary.test.ts`, `romResults.test.ts` and `mcpOptimizationRom.test.ts`. The shape optimization with MeshMovingApplication's structural-similarity motion finishes with mass `3925 → 3576.084475 kg` and no inverted design-field frame through the former item 46 mesh-quality series (worst shape ratio `0.8887`, `minMeasureRatio` `0.7819`), while the same step with design-surface-only motion inverts 6 elements in frame 2 (worst shape ratio `−1.123`); a blocked import of `MeshMovingApplication` is refused by name. The RBF ROM run requires a current Kratos master build with `rbf_enhanced_settings` (10.4.4 rejects the block): an RBF-enhanced Galerkin structural ROM trains 6 samples (14 runs, 6 ROM dofs) with `projectionStrategy: "galerkin_rbf"`, writes `RightBasisMatrix.npy`/`SingularValuesVector.npy` and 6 ROM output folders, and logs `Table RBF created successfully.` and `RBF-PROM` training; blocking TensorFlow refuses ANN-enhanced ROM training by name. The script needs `OptimizationApplication`, `MeshMovingApplication` and `StructuralMechanicsApplication` on the optimization Python and `RomApplication` plus `StructuralMechanicsApplication` on the ROM Python. It prints PASS/FAIL per check and writes `verify-optimization-rom.json`.

## Verifying DEM and MPM cases against a solver

`scripts/verify-dem-mpm/run.mjs` runs every delivered DEM and MPM increment through `caseRun` against Kratos 10.4.4 (needs `DEMApplication` and `MPMApplication`):

```
node scripts/verify-dem-mpm/run.mjs --python <Kratos Python> --timeout 180
```

The 11 checks cover `checkInstall` refusing a Python without `DEMApplication`/`MPMApplication` before generation with no files written; DEM seeded spheres and 2D circles over rigid walls parsed through the native GiD `.post.bin` reader with `VELOCITY` and Nodal `RADIUS`; plain, built-in cluster and custom `.clu` inlets; pre-placed built-in/custom clusters; MPM body/grid documents and linear elasticity with `mpm_vtk_output_process` outputs; slip boundary (friction) and particle point load; coupling interface Dirichlet/Neumann with process-valid parameters; particle Dirichlet (slip), axisymmetric and UP formulations; hyperelastic, Newtonian fluid, Mohr-Coulomb (perfect and softening) and Borja Cam-Clay laws; and the deferred-law probe (Johnson–Cook registered but explicit-only, no registered Hencky perfect-plastic von Mises law, Borja/Mohr-Coulomb registered). Every solver check asserts exit code 0 and its generated-file/result details; the report is written to `verify-dem-mpm.json`. The viewer half is `scripts/screenshots/check-dem-particles.mjs` over `src/test/fixtures/gid-post/dem_spheres.post.bin`: it checks the auto-enabled 4/4 `RADIUS` spheres, VELOCITY-Z contour colouring, By-radius switch, no edit message and no page error.

## Verifying MPI/Trilinos cases

`scripts/verify-mpi/run.mjs` checks the generated MPI variant on an MPI-enabled Kratos build carrying `MetisApplication` and `TrilinosApplication` (the former roadmap item 32 acceptance):

```sh
node scripts/verify-mpi/run.mjs --python /usr/bin/python3 \
  --mpiexec /usr/bin/mpiexec \
  --env PYTHONPATH=/path/to/kratos-mpi \
  --env LD_LIBRARY_PATH=/path/to/kratos/libs:/path/to/trilinos/lib
```

It generates a structural cantilever and a fluid channel from the built-ins, runs each as the OpenMP baseline and under `mpiexec -n 2` and `-n 4`, and compares each rank's final-frame nodal maxima and signed component range against the baseline. The recorded 2026-12-19 run passes all six checks with max relative difference `0` against tolerance `1e-5`: structural max displacement `0.01374795147835294 m` with x range `±0.0021660491 m`, fluid max speed `1.0001103 m/s` with x-velocity range `0.99996597–1.0001103 m/s`. A serial-only `LinearSolversApplication.sparse_lu` choice is refused by name before any case file is written. The harness needs an MPI-enabled build (a pip OpenMP build alone is not enough) and exits `2` with the import error when `mpiexec` cannot import `KratosMultiphysics.mpi`, `MetisApplication` or `TrilinosApplication`. CoSimIO with a non-Kratos participant remains a non-goal until a real fixture proves it; see [Coupled simulations](./coupled-simulations).

## Verifying coupled FSI/CoSimulation cases and solver-live monitors

`scripts/verify-coupled/run.mjs` runs the FSI Mok wall case and the same case through CoSimulation weak and strong+ALE against Kratos (needs `FSIApplication`, `CoSimulationApplication`, `MappingApplication`, `MeshMovingApplication`, `FluidDynamicsApplication`, `StructuralMechanicsApplication` and `LinearSolversApplication`). Its 5 checks pass: FSI Mok finishes 3 coupled steps with coupling iterations `[10,5,3]`, verdict `converged` and final residual `5.6707e-9`; CoSimulation weak finishes in 16.6 s with verdict `unavailable`; CoSimulation strong+ALE finishes with iterations `[1,3,2]` and residual `1.881e-6`; the isolated run output rows attribute three files each to Fluid and Structure; and all six frozen result receipts verify. Coupled convergence records are captured as `src/test/fixtures/convergence/{fsi_mok,cosim_mok_weak,cosim_mok_strong}.jsonl` and pinned by `coupledConvergenceFixtures.test.ts` and `coupledOutputs.test.ts`.

`scripts/verify-monitors-convergence/run.mjs` (3 checks) verifies solver-live monitors and convergence adapters: a thermal 16×16-triangle case writes its first live row at 0.174 s before any saved frame (`vtkAtFirstLive: 0`), reports `liveAvailable: true` / `liveRows: 4` while running (`status: "detached"`, saved unavailable), then finishes with 4 saved frames and 208 live rows (200 history rows at interval 1 + 8 surface-mean rows at interval 25), four shared steps per monitor matching saved-frame evaluation to max relative difference `1.428e-12` (history) and `1.4788e-11` (surface), while an unsupported coordinate monitor reports its reason instead of a value; a user-defined JS problemtype gets `kkss.generic-convergence` and a real Kratos run converges in 3 steps with 4 records; Buoyancy and CHT drivers carry `kkss.buoyancy-convergence`/`kkss.cht-convergence`; and an optimization case reports `available: false, supported: false` naming `case_optimization` and the unsupported adapter. Real Kratos convergence fixtures `kratos10.4.4_converged.jsonl`, `kratos10.4.4_not_converged.jsonl` and `kratos10.4.4_killed.jsonl` are pinned in `convergence.test.ts`.

## Optional Python companion for datasets and predicted fields

The WASM meshio++ build cannot write its Python-only formats (`.pmsh`, `.zarr`, `.usd`), stream training datasets, or run surrogate inference. The extension can use an **optional** Python environment that has `meshioplusplus` (with `zarr>=3` for writing `.zarr`/zarr datasets, `pyarrow` for parquet datasets, `usd-core` for USD, `h5py` for HDF5) through three MCP tools and the capability probe. Nothing is bundled and absence is never advertised as availability: select the interpreter with the tool's `companionPython` argument, else `$MDPA_PYTHON_COMPANION`, else the platform default. `mesh_capabilities` reports the Python version, `meshioplusplus` version, companion-only readers/writers, per-capability availability (PMSH/Zarr/USD, dataset export) and `missingDependencies` with package, import module and error text (for example `h5py` / `ModuleNotFoundError: No module named 'h5py'`, or `zarr>=3` when only zarr 2.x is installed).

- **`companion_mesh_convert`** converts a mesh through the companion, including to and from `.pmsh`, `.zarr` and `.usd`/`.usda`/`.usdc`. Input and output must exist/not exist respectively, the output cannot overwrite or be inside the input, and the reply reports mesh counts, warnings, storage bytes/files, elapsed time and peak RSS. It is a file transformation, not a run-ownership claim.
- **`companion_export_dataset`** streams explicit `paths`, a glob `pattern`, or a run `resultPath` (with an optional `run` binding from `plot_run_bind`) into a `parquet`, `zarr` or `hdf5` dataset using `meshioplusplus.write_dataset`, which keeps one mesh alive at a time. With a verified run binding the receipt/source/companion revisions are verified before and after export (and a failed post-check removes the output); without one ownership is explicitly `unverified`. Output inside the verified run directory or overwriting any source is refused. The reply reports columns, entry count/preview, manifest path, storage, warnings, elapsed time, peak RSS and `streaming: true`.
- **`companion_compare_prediction`** loads a predicted field from a separate mesh/dataset path and compares it with a solver result field. The reference is labelled `solver-output` and the prediction `predicted` (with `label: "predicted field (separate source; not solver output)"`); fields are matched by entity ID, never by array position, and gaps/extra entities are reported rather than zero-filled. Metrics are bias, MAE, RMSE, max absolute error, relative L2 and R² (null when undefined, e.g. constant reference or zero norm), with bounded matched samples. Companion-only predicted files (`.pmsh`/`.zarr`/`.usd`) are converted to a temporary `.vtu` inside the tool, and the reference and prediction paths must be distinct.

The Python boundary is a single stdin JSON request / stdout marker reply per operation (`src/problemtype/companion.ts`); failures name missing dependencies by package, and an operation never runs through the problemtype Pyodide runtime. Training orchestration and hosted Torch/CUDA runtimes are deliberately out of scope.

## Notes

- Process `model_part_name`s are derived as `<RootModelPart>.<SubModelPart.Path.With.Dots>` — e.g. assigning to `Parts/Solid` in the Structural problemtype produces `Structure.Parts.Solid`.
- Materials use Kratos' `ReadMaterialsUtility`, which assigns properties per SubModelPart — the `properties_id`s in the materials file do **not** need to match the property ids inside the mdpa.
- Solver settings mirror what the [GiD interface](https://github.com/KratosMultiphysics/GiDInterface) writes for the same problems, so cases behave the same either way.
- Need physics the built-ins don't cover? [Author your own problemtype](./problemtype-authoring) in JavaScript or [Python](./problemtype-python). Faithful Python ports of all five built-ins ship as copyable examples in [`example/problemtypes/`](https://github.com/loumalouomega/VSCode-MDPA-Preview/tree/master/example/problemtypes).

## Vectorized CFD on GPU or CPU

In **Fluid Dynamics → Problem data → Strategy**, select **Vectorized CFD (GPU / OpenMP, RK4)**. This runs the semi-explicit [Kratos vectorized stage](https://github.com/KratosMultiphysics/Kratos/pull/14412). The default fluid strategy remains monolithic.

1. Choose a matching Kratos core and FluidDynamicsApplication build containing `VectorizedCFDStage` and the geometry normals tensor adaptor. The 10.4.3 wheel lacks them. Install NumPy and SciPy in the solver environment. For **GPU**, also install PyAMG and a CuPy build compatible with the machine’s CUDA runtime. The generated driver checks for a visible CUDA device and never switches backends automatically.
2. Use linear triangles with two-node boundary lines in 2D or tetrahedra with triangular faces in 3D. Assign one Newtonian fluid with positive density and dynamic viscosity. The stage takes these constants from property 1. Use inlet, outlet, no-slip, slip, velocity or pressure constraints and initial velocity or pressure. For a closed cavity, fix pressure at one node.
3. Choose **GPU** or **CPU (OpenMP)** and **float32** or **float64**. Time step is an upper bound. CFL and Fourier limits can shorten it. Set pressure tolerance and maximum iterations under **Convergence**. This incompressible configuration disables weak compressibility. MPI, restart, multiple stages and coupled strategies are outside this mode.
4. Generate the case and run `python MainKratos.py` from its directory with the selected interpreter. The driver creates Kratos geometries from the MDPA elements and boundary conditions while retaining both for output. Use the generated driver even when launching externally. A generic analysis-stage launcher misses this conversion. Inspect velocity and pressure in the VTK timeline.

From the compiled Mesh host, run `node scripts/verify-fluid/run.mjs --family fluid-vectorized-openmp --python /path/to/python --keep` for a short smoke test. Use `fluid-vectorized-gpu` for CUDA. Both checks read velocity and pressure back from VTK and reject missing or non-finite fields. These families require explicit selection.

To compare devices, generate separate case folders with the same precision and numerical limits. Compare fields at matching physical times because the solver adjusts the step size.

## Fluid formulations, monitors and periodic boundaries

The **Fluid Dynamics** problemtype exposes every formulation `FluidDynamicsApplication`'s solvers build, each writing only the keys that formulation validates:

- **Monolithic** elements: Quasi-static VMS (optionally integrating in time inside the element), Dynamic VMS, FIC (with its beta), the legacy VMS (with Herschel-Bulkley power-law parameters for non-Newtonian fluids), weakly compressible (with the speed of sound), axisymmetric (2D only) and P2-P1 continuous. P2-P1 needs second-order triangles or tetrahedra, and no slip wall or wall law. Without a linear solver of your own it gets a direct one, because Kratos' default stops early on it in 3D. The last three, and Quasi-static VMS when it integrates in time inside the element, always run with BDF2, the scheme Kratos has for them. Bossak takes its alpha; Kratos' defaults (alpha −0.3, FIC beta 0.8) are not written.
- **Stokes** (monolithic, linear, optionally forced steady) and **Fractional step** (time order, slip conditions on the skin).
- **Non-Newtonian laws** in the material form — `Bingham3DLaw`/`Bingham2DLaw` and `HerschelBulkley3DLaw` — offered to the monolithic strategy.
- **Slip wall** has no friction: the flow passes along it with zero shear. Generate switches off Kratos' *slip tangential correction*, which is on by default and puts the shear of the flow back on the wall. With it, slow flow along a plane of symmetry had a pressure gradient 30 % too low, and refining the mesh did not help. Fast flow is the same either way.
- **Periodic boundary**: assign it to the slave boundary, name the master and the translation, and turn on *Periodic boundaries*; Generate refuses a pair left half set up. **The translation runs from the master to the slave** (master + translation = slave), for the Fluid and the RANS process alike. Generate checks it on the mesh: every slave node must have a master node at that distance, and a pair that does not match is refused naming the part, with a note when reversing the direction would match. This matters because Kratos does not complain: a mismatched pair creates zero constraints and the run finishes as an ordinary, unperiodic solve.
- **Monitors** (category *Other*): *Forces and moments on a body*, *Aerodynamic coefficients* (reference area, chord and dynamic pressure), *Pressure coefficient* and *Wall y+*. They are processes on the wall part and stay out of `skin_parts`; the pressure coefficient (a nodal variable) is added to the volume output automatically, while the wall y+ (a condition variable, computed per wall face) gets its own condition-typed output on the wall's part — a file beside the volume output — and turns `compute_reactions` on. Forces and coefficients come from the reactions at the wall too, so they turn it on where the solver writes them only on request. See [Forces on a wall](#forces-on-a-wall) for where they are right.
- **Integration-point statistics** (category *Other*, on the fluid volume): samples an *Average*, *Variance* or *Third-order moment* of a variable at the integration points over time and writes it to a file, with the exact keys `IntegrationPointStatisticsProcess` validates (`model_part_name`, `output_file_name`, `dimension`, `start_time`, `statistics`). Entries on one part merge into a single process; a variance or third-order moment needs its average on the same part (a component needs the vector's average), a vector average needs one tag per component (`VELOCITY` tags itself), and one file and start time hold per part — anything else is refused at Generate with the reason. There is deliberately no CFL monitor: Kratos' `ComputeCFLProcess` only implements `Execute()`, which the analysis stage never calls, so such an entry would silently do nothing; the adaptive controller and the time-step estimate above cover the Courant number.
- **Temperature-dependent viscosity** (monolithic only): the *Temperature dependent* 2D/3D laws read the viscosity from a `TEMPERATURE`–`DYNAMIC_VISCOSITY` table in the materials file (one `T,mu` pair per `;`, at least two; the table text is not written as a variable). The Materials form edits the table as a grid — one row per pair, malformed rows flagged in place — and a bad table is refused at Generate with the reason. Set the nodal `TEMPERATURE` with an *Initial temperature* (the law reads the frozen field — no energy equation is solved, so the temperature does not advect).

**Embedded Fluid** offers all four embedded elements (continuous, weakly compressible, Ausas and discontinuous weakly compressible) through the `Embedded` solver, with the speed-of-sound property only where the element reads it. Kratos has no dynamic-Smagorinsky switch in the solver settings (the utility is called from scripts), so large-eddy simulation here means the Dynamic VMS element's dynamic subscales.

### Forces on a wall

Forces, moments, aerodynamic coefficients, the wall y+ and the load that a flow puts on a structure all come from the reactions that Kratos writes at the nodes of the wall. In a channel where the force is known they are right within 3 % (`verify-fluid`, families `hexahedra-*` and `edges-*`), with these exceptions:

| Formulation | Force on a wall |
|---|---|
| Quasi-static VMS, Dynamic VMS, FIC, classic VMS, fractional step | Right |
| Stokes, weakly compressible, axisymmetric, **Embedded Fluid** | Right where the wall is a **No-slip wall**. Generate refuses it on other walls, because the force across them is lost. For an embedded body, use **Compute embedded drag** |
| Quasi-static VMS with **Element integrates in time**, P2-P1 | None, refused by Generate |
| Turbulent flow | Right with the monolithic solver. Always zero with the fractional step, which Generate refuses |

The **axisymmetric** element gives the force on the whole circumference. **Two Fluids** follows the rule of **Embedded Fluid**.

Every node of the wall counts with its whole share, so the force on a part of a wall includes half a cell past its edge. Along an edge with a slip wall, the y+ also picks up the pressure on that side and reads too high; look at the faces away from it.

**Fluid-Structure Interaction** and **CoSimulation** refuse the formulations without a force, and the axisymmetric element. A plate under a channel carries its known load within 1 % with both.

### Where boundaries meet

Kratos gets some flows wrong where two boundaries meet. Generate adds the process `kkss_flow_boundaries.py` to the cases that need it:

- **Slip walls in several parts.** Each part wrote its own direction at the nodes it shares with another, and the last one won, so the flow leaked out along the common edge. In a small channel it was 11 % too slow, and turned around with 20 Pa at the outlet. The shared nodes now get the direction that one single part would give.
- **A no-slip wall beside a slip wall or an outlet.** The wall lost the part of the force that acts at their common nodes: up to half of it on a narrow wall.

**Run these cases again if you solved them before:** flow with two or more slip or wall-law parts that touch, such as a wind tunnel; **CoSimulation** with weak coupling, where the structure got the load of the step before; and **Fluid-Structure Interaction** in 3D, where the structure carried the load of the fluid twice.

### Pressure at an outlet

An outlet with a pressure other than zero works with the monolithic elements and Stokes. Generate refuses it elsewhere: the axisymmetric element ignores it, the fractional step gives several times that pressure inside, and turbulent flow runs to wild speeds. Only differences of pressure drive an incompressible flow, so set the outlet to 0 and add the pressure to the results.

**Add hydrostatic contribution** adds the weight of the fluid above each point: the density and gravity of the case times the depth, counted from *Top height* above the highest node of the outlet. Generate writes it as a formula, because the process of Kratos looks for a density at the nodes, which most elements do not keep, and the run stopped there. It needs one fluid material, and a pressure given as a number or a formula.

## Shallow water

**Shallow Water** solves for the depth of the water and its flow over a bed, in the plane of the mesh. The topography is the height of the bed, and levels are heights above the same zero. **Solution type** chooses the equations: **Shallow water flow** for floods, rivers and bores, **Linear waves** for small waves, and **Dispersive waves (Boussinesq)** for waves that are short next to the depth.

| | Shallow water flow | Dispersive waves | Linear waves |
|---|---|---|---|
| Time scheme | BDF | BDF or Adams-Moulton | BDF or Crank-Nicolson |
| Flow through a side | **Imposed flow rate** | **Imposed velocity** | **Imposed velocity** |
| Slip walls | any direction | along x or y only | any direction |

Generate stops when a case uses the wrong kind of flow through a side, or walls that the solver cannot hold. With a scheme that the solution type does not have, the case runs with BDF and a warning says so.

**Imposed free surface** is a level, not a depth. The depth at that side is the level minus the height of the bed.

::: warning Run earlier shallow water cases again
- **Linear waves** and **Dispersive waves** with slip walls: Kratos turns the flow rate at a wall, but these two solve for the velocity. Linear waves grew without limit, and dispersive waves went through the walls. `kkss_shallow_boundaries.py` beside the case now holds the velocity across the wall at zero.
- **Shallow water flow** with slip walls in several parts that touch: the water leaked out at the corners, [as in other flow cases](#where-boundaries-meet).
- **Imposed free surface** over a bed that is not at height zero: the level was taken for the depth, so water at rest started to move.
- **Crank-Nicolson** and **BDF** for the waves: the choice did not reach Kratos.

Cases with an imposed flow rate or velocity stopped in the first step, and run now.
:::

Family `shallow-water` of `scripts/verify-fluid/run.mjs` checks every solution type and scheme on quadrilaterals with Kratos 10.4.3. A small wave in a closed basin has changed ends after the time `L / √(g h)`, with 98 to 100 % of its height. Water let in at the speed `u` raises the level behind the front by `u √(h / g)`, within 0.1 %. Water at rest over a sloping bed stays at rest beside an open side.

## Turbulent flow (RANS)

**Turbulent Flow (RANS)** runs the `RANSApplication`'s `CoupledRANS` solver: the incompressible flow solver (monolithic VMS/QSVMS or fractional step) coupled with a two-equation turbulence model — **k-epsilon**, **k-omega** or **k-omega SST** — and the logarithmic wall function. The Problem data adds a *Turbulence* group: the model, the stabilization, how the wall friction velocity is found, and the free-stream **speed, intensity and length scale**. From those the case derives the initial turbulent kinetic energy `k = 1.5 (I U)²`, the dissipation (`epsilon = Cmu^0.75 k^1.5 / l`, `omega = √k / (Cmu^0.25 l)`) and the eddy viscosity, and gives every *Inlet* the matching intensity and mixing-length processes.

- **The wall.** Assign **Wall (wall function)** to ONE SubModelPart that holds every wall (the RANS wall function is applied once), and give that part the **Wall function** material, which carries the smoothness constant the function reads. Generation refuses a case with no wall, with more than one, or without the material. Keep the first node row at y+ 30–100.
- **Time.** *Steady* (the default) iterates pseudo-time steps until the solver reports convergence; BDF2 and Bossak are transient.
- **Periodic boundaries** use RANS's exact nodal periodic process, which pairs the nodes of the two boundaries one for one. Both parts join the solver's computing model part. The formulation numbers the periodic conditions it creates `k+1 … k+m` (k the conditions of the skin parts, m the slave nodes), so the mesh's own condition ids must not use that range and the largest id must reach `k+m`; otherwise the run stops with "a condition with the same Id already exists". Preflight warns with the exact range (`periodic-condition-ids`); numbering the skin conditions first and the pair's facets above them is enough.
- **Time schemes** follow the flow solver: monolithic takes *Steady* or *Bossak*, fractional step takes *Steady* or *BDF2*; the other pairing is refused at Generate (Kratos rejects it at start).
- The Fluid problemtype's body monitors (forces, coefficients, y+) and gravity carry over.

## Two fluids

**Two Fluids** runs `FluidDynamicsApplication`'s two-fluids solver: an interface that moves with the flow is the zero of the nodal **DISTANCE** field (negative is fluid 1, positive is fluid 2). The mesh must carry that field, or the distance is read from a `.post.res` file. The materials are fixed by the solver: the **first two** material assignments are fluid 1 and fluid 2, in that order, both on the fluid part (generation refuses anything else). The Interface group sets the level-set convection (CFL, sub-steps), the re-initialization, the smoothing and the distance modification; the formulation group adds surface tension (the coefficient is a material property), the mass source and the momentum correction. The **Two-fluids inlet** gives each fluid its own velocity on one inlet, and the **Mass conservation check** reports the volume each fluid gains or loses and can correct the interface.

## Time stepping guidance (fluid)

The Fluid problemtype's **Time stepping** choice is **Fixed step** (the default) or **Adaptive (CFL)**, which writes `automatic_time_step: true` with the target Courant number and the minimum and maximum step (no `time_step`: Kratos' step estimator rejects keys outside its defaults and starts from the minimum). The monolithic time scheme is **Bossak** by default; BDF2 is offered but stock Kratos segfaults on BDF2 with a classic (non-time-integrated) element — its BDF2 scheme reads BDF coefficients the solver only computes for time-integrated elements — so prefer Bossak or the time-integrated QSVMS there (upstream Kratos bug, verified against Kratos master). The emitted keys match Kratos `FluidDynamicsApplication`'s `NavierStokesMonolithicSolver` defaults (`CFL_number`, `minimum_delta_time`, `maximum_delta_time`); a non-positive step, Courant number or bound, or a minimum above the maximum is refused by **Generate** and reported by `case_validate`, and a step outside the adaptive interval warns that Kratos starts at the minimum and clamps the CFL estimate into it. Under the form, a guidance line shows a convective estimate `dt ≈ safety × Courant × h / |U|` from the mesh and the **Reference velocity** field, with the length basis used, the flow-through time and, when an end time and time-based output interval are set, the step count, output-frame count and a rough storage range. When the smallest element is thin, its shortest edge is used and the line says so; a mesh with no measurable elements falls back to bounding-box volume (or diagonal) per node and says so, rather than inventing a cell size. The estimate is guidance only: your entered step is compared with it, never replaced, and it is not a stability guarantee for implicit or diffusive solvers. The reference velocity is used only for the estimate and is not written to ProjectParameters.json. Headlessly, use `case_estimate_timestep`.
