# Problemtypes roadmap

These open items moved from the [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/kkss.dev/doc/roadmap.md). IDs and acceptance tests are preserved. Start with section dimensions (129) and load steps (155). Reproduce the failed buckling probe (120) before changing any solver declarations. The [KKSS roadmap](https://github.com/loumalouomega/KKSS/blob/master/doc/roadmap.md) tracks the dependent studies and benchmarks.

Changes to the case format must preserve existing v1 cases. Check both CAD Parts and mesh SubModelParts. Geometry and result rendering stay with the viewers. Update the generated catalog, tests, English and Spanish guides and affected headless tools together.

| Item | Tier | Title | Effort | State |
|---|---|---|---|---|
| 120 | 2 | Linear buckling analysis | M | Ready |
| 121 | 2 | Bearing, gear and belt loads on cylinders | M | Ready |
| 122 | 2 | Supports in rotated or cylindrical axes | M | Needs probe |
| 128 | 2 | Electrostatics on the diffusion solver | M | Needs probe |
| 129 | 2 | Beam sections from dimensions | S | Ready |
| 131 | 2 | Hinged member ends | M | Static probe passed |
| 133 | 2 | Keep a face flat | S–M | Needs probe |
| 135 | 2 | Resistive (Joule) heating | M | Needs probe |
| 143 | 2 | Check settings against Kratos's own defaults | M | Needs probe |
| 145 | 2 | Particles hitting a flexible structure | L | Needs probe |
| 154 | 2 | Frequencies of a part under load | M | Needs probe |
| 155 | 2 | Apply a load in steps | S–M | Ready |
| 156 | 2 | Keep or empty regions in topology optimisation | M | Needs probe |
| 158 | 2 | Supports that only push | M | Needs probe |
| 159 | 2 | Energy balance of a dynamic run | M | Needs probe |

## Analysis and case generation

### 120. Linear buckling analysis — M

**State:** Ready · **Depends on:** — · **MCP:** a new solver type in the structural problemtype, so the case and run tools inherit it; load factors join the result tools.

**Why:** Kratos 10.4.3's StructuralMechanicsApplication wheel ships `structural_mechanics_prebuckling_solver.py` and its own analysis class, but `structural.ts` offers static, dynamic, eigenvalue and harmonic only. A slender part can pass a stress check and still buckle. FreeCAD ships three such worked examples.

**Tried on Kratos 10.4.3 (pip wheels), not working yet:** the solver crashes reading `use_block_builder`, which its own base class converts and removes; setting it again before the run gets past that. On a 1 m plane-stress column (`TotalLagrangianElement2D8N`, pinned or cantilever) the first eigen solve works, and the buckling solve then gives `nan` or meaningless eigenvalues with `eigen_eigensystem`, and fails in Spectra with `spectra_sym_g_eigs_shift`. Find a setup that reproduces Euler's load before writing any of the problemtype.

**What remains:**

- Offer a **Linear buckling** solver type and emit `solver_type: "prebuckling"`, `buckling_settings`, the eigensolver block and `problem_data.nsteps`, launched through `StructuralMechanicsPrebucklingAnalysis` rather than the usual analysis class.
- Read the load factors and mode shapes back, and label each factor as a multiplier on the applied load.
- Hide the end-time and time-step controls for this type: the solver uses `TIME` as its load factor and ignores them.

**Done when:** a pinned–pinned column agrees with Euler's π²EI/L² within 2% and approaches it on refinement; then FreeCAD's lateral-torsional beam agrees with its reference moment of 43.28 kNm. A pinned steel beam 1 m long and 20 mm deep is a quick extra case: Euler gives 65.80 MPa and 65.75 MPa with shear included, and ElmerStudio reports 65.72 MPa. A case with no compressive load, or a factor that has not converged, reports no result instead of a number. Every result states that imperfections and yielding are not included.

### 121. Bearing, gear and belt loads on cylinders — M

**State:** Ready · **Depends on:** — · **MCP:** new condition types appear in the existing problemtype tools.

**Why:** **Bearing load**, **Gear load** and **Belt load** now fit the cylinder, give exactly the intended force and torque on coarse and fine meshes (checked on a real run) and refuse a face that is not a cylinder.

**What remains:**

- Show the fitted axis in the view; today it is named in the generation notes.

**Done when:** the axis is visible on the model before the case is generated.

### 122. Supports in rotated or cylindrical axes — M

**State:** Needs probe · **Depends on:** — · **MCP:** fields on the displacement condition, so existing tools inherit them.

**Why:** Rollers on inclined faces, and holes free to turn but not to grow, need a support that is not aligned with X, Y, Z. FreeCAD offers both as `FemConstraintTransform`.

**What remains:**

- **Verified in Kratos 10.4.3** — Manual scalar equations can mix displacement components while preserving ordinary ties and SubModelPart membership. Rotated support generation and reaction checks remain open.

- **Probe:** on the pinned Kratos, tie components with the `LinearMasterSlaveConstraint` machinery in `constraintsDriver.ts` and confirm that reactions come back correctly.
- If it passes, let a displacement support choose global, rotated or cylindrical axes, and draw those axes at the region.
- Refuse a node that already takes part in a rigid, cyclic or contact link, because two ties on one node conflict.

**Done when:** a block on a 30° roller slides along the slope with zero movement normal to it, and a pressurised ring held only tangentially matches the Lamé solution. If the probe fails, the item records why and moves to Non-goals.

### 128. Electrostatics on the diffusion solver — M

**State:** Needs probe · **Depends on:** — · **MCP:** a new problemtype, inherited by the case tools.

**Why:** Steady heat conduction and electrostatics solve the same equation, so capacitance and field strength may be reachable with the shipped solver. FreeCAD's examples show the study type, which it runs through Elmer.

**What remains:**

- **Probe (S):** run the pinned stationary convection-diffusion solver with permittivity as conductivity and voltage as temperature on two concentric spheres.
- If it passes, add an **Electrostatics** problemtype with potential and charge conditions, relative permittivity per material and results named in electrical terms.
- Derive the electric field and capacitance from the stored energy. Magnetics and time-varying fields are excluded.

**Done when:** concentric spheres match 4πε·ab/(b−a), and two separate spheres (radius 100 mm, centres 600 mm apart) match the image-charge value of 6.68 × 10⁻¹² F that FreeCAD's example also quotes, both within 2% and improving on refinement. FreeCAD encloses its spheres in a 1 m sphere, so report the effect of that outer boundary separately. ElmerStudio's two-ball case tests the whole capacitance matrix against an exact series: for radius 0.5 m and centres 2 m apart, 5.043·ε₀ to ground and 1.692·ε₀ between the balls (in metres). No result, unit or report field still says temperature. If the solver cannot work at a permittivity near 10⁻¹¹ without scaling, the probe records the scaling needed.

### 129. Beam sections from dimensions — S

**State:** Ready · **Depends on:** — · **MCP:** a section field on the existing Properties and case tools.

**Why:** Shape dimensions, computed constants, the preflight warning for an untouched `1.0`, CAD-Preview handoff `sections` ingestion (`handoff.ts`, `handoffSuggestions.ts`), and `sectionProfilePolygon` in `beamSection.ts` are done.

**What remains:**

- Draw a beam at its true section shape in the 3D renderer using `sectionProfilePolygon`.

**Done when:** a case made from a CAD frame export carries each member's section without typing and renders its cross-section shape.

### 131. Hinged member ends — M

**State:** Static probe passed for two-node CrLinear beams · **Depends on:** item 130 to check the result · **MCP:** a release field on beam Properties or elements.

**Why:** Many real frames have pinned connections, but every beam joint here is rigid. The Kratos 10.4.3 wheel contains `CONDENSED_DOF_LIST`, which its beam element uses to release end rotations. No matching FreeCAD feature was found; the need comes from KKSS's building-frame proposal.

**What remains:**

- **Verified scope.** The [static probe](./guide/simulation.md#beam-end-releases) covers both ends and both bending directions in 3D, with Skyline LU and CG. Keep releases limited to the tested two-node CrLinear elements.
- Let the user release chosen rotations at either end of a member, and draw a hinge symbol there.
- Check for mechanisms before a run: a node where every member is released can spin freely.

**Done when:** a beam fixed at one end and hinged at the other carries zero moment at the hinge and matches the closed-form deflection. An unstable frame is refused by naming the free node, and an element type that ignores the setting is not offered it.

### 133. Keep a face flat — S–M

**State:** Needs probe · **Depends on:** item 122's probe · **MCP:** a new condition type in the existing problemtype tools.

**Why:** A cut through a longer part, or a face bolted to something stiff, should stay flat while remaining free to move and tilt. FreeCAD offers this as `FemConstraintPlaneRotation`. The rigid link here is stricter: it ties nodes one to one.

**What remains:**

- **Probe:** tie each node's normal movement to three reference nodes with `LinearMasterSlaveConstraint`, and check that it stands up to refinement.
- If it passes, offer **Keep flat** on planar SubModelParts, choosing three well-spaced reference nodes automatically.

**Done when:** a bar in bending keeps a flat end face to within rounding, and its tilt matches beam theory. A face that is not flat to begin with is refused with its measured deviation. The result states that this holds for small rotations only.

### 135. Resistive (Joule) heating — M

**State:** Needs probe · **Depends on:** item 128 · **MCP:** a coupled study in the existing case tools.

**Why:** Busbars, heaters and fuses heat up from the current they carry. If item 128 works, the same solver gives the current, and the heat it makes can feed the thermal case that already ships. FreeCAD's example quotes 351.09 K after 50 s for a heated wire (`equation_staticcurrent_elmer.py`).

**What remains:**

- **Probe:** solve steady current with electrical conductivity, compute the heat per volume from the field, and pass it to a transient thermal run as `HEAT_FLUX`.
- If it passes, offer it as a one-way coupled study, with a second pass when conductivity depends on temperature.

**Done when:** the total heat equals voltage times current within 1%, and FreeCAD's wire case is reproduced after its value has been checked by hand. Induced and alternating currents are refused as out of scope.

### 143. Check settings against Kratos's own defaults — M

**State:** Needs probe · **Depends on:** — · **MCP:** new findings in `case_validate`.

**Why:** A misspelt or outdated setting is found only when Kratos stops at start-up. Preflight checks the case, but not every name and type in `ProjectParameters.json`, and **Additional solver settings** accepts any JSON. SALOME's EFICAS shows the value of checking a parameter file against a catalogue while it is edited. Kratos already holds that catalogue: its solvers and processes publish default parameters. ElmerStudio goes one step further: a test builds every feature and study it offers and checks each keyword it writes against the solver's own list.

**What remains:**

- **Probe:** in the user's configured Python, read the defaults of the solver and processes used by each built-in case type. Count how many can be read without building a model.
- If most can, cache them per Kratos version and report unknown names, wrong types and settings that differ from the default.
- Show the closest known name beside an unknown one.

**Done when:** a misspelt setting in each built-in case type is reported before the run with its full path, and none of the shipped example cases produces a false error. When Kratos is not installed, or a class publishes no defaults, the report says **not checked**.

### 145. Particles hitting a flexible structure — L

**State:** Needs probe · **Depends on:** — · **MCP:** a new coupled case type in the existing problemtype tools.

**Why:** Rockfall nets, barriers and hoppers need particles and a deforming structure in one case. Particle cases here have rigid walls, and none of the coupled case types includes particles. KratosSalomePlugin lists two such examples, balls against a barrier and a rock falling into a cable net, but in the revision read both are empty placeholders.

**What remains:**

- **Probe:** find which released Kratos packages provide this coupling, and run the smallest case: one ball dropped on a clamped plate.
- If it passes, offer the coupled case with a particle part, a structural part and the contact surface between them.

**Done when:** the ball's rebound and the plate's peak deflection settle as the time step is reduced, and total momentum balances with the support reactions. A ball that passes through the plate is reported as a failure, not shown as a result.

### 154. Frequencies of a part under load — M

**State:** Needs probe · **Depends on:** — · **MCP:** a new option of the eigenvalue solver type, so the case and run tools inherit it.

**Why:** Tension raises the natural frequencies of a part and compression lowers them, down to zero when it buckles. Today the eigenvalue case always uses the unloaded part. A bolted plate, a cable or a spinning blade then gets the wrong frequencies.

**What remains:**

- **Probe:** Kratos's eigenvalue solver offers one scheme, and its source says a stability scheme could be added. On a pinned beam, test two routes: give the elements an initial stress, or solve the static load first and keep its state. See whether the frequencies move by the right amount.
- If one route works, add **Include the effect of a static load** to the eigenvalue case, with the load chosen from the existing conditions.
- Show the frequencies with and without the load side by side.

**Done when:** a pinned steel beam, 1 m long and 20 mm deep, gives 45.8 Hz without load, 55.2 Hz under 30 MPa of tension and 33.8 Hz under 30 MPa of compression, each within 1%. If the load is above the buckling load, the case reports that instead of a frequency.

### 155. Apply a load in steps — S–M

**State:** Ready · **Depends on:** — · **MCP:** a new setting of the structural case, inherited by the case tools.

**Why:** **Load steps** now ramps every load in equal steps (a cantilever at PL²/EI = 2 ends at 0.4935 L and 0.1606 L with 5, 10 and 20 steps). A static case used to apply the whole load at once, which often fails when the part bends far. A user can already write a load as a function of time and set the end time and step by hand, but must know that trick and repeat it for every load.

**What remains:**

- Automatic steps: Kratos 10.4.3 ships `structural_mechanics_load_stepping_analysis.py` with a step controller that shortens a failed step and tries again from the last good state. Check that analysis on a real run before relying on it. Tried on 2026-12-26 with a bar that fails in two fixed steps: the geometric step controller shortened the failed step and ran to the end, but every result had zero displacement, so it is not usable as shipped. The likely cause, not confirmed, is that the loads are lost when it reloads the model part after a failure. The convergence monitor also records no steps under that analysis.

**Done when:** a case whose full load fails in the chosen steps still finishes, or reports the share it reached.

### 156. Keep or empty regions in topology optimisation — M

**State:** Needs probe · **Depends on:** — · **MCP:** new settings of the optimisation case.

**Why:** An optimised bracket must keep the material around its bolt holes and leave room for the tool. The topology control only has a design region today, and the fields for damped parts are removed for it. SimWB offers both, as regions that stay solid or stay empty.

**What remains:**

- **Probe:** for regions that stay solid, compare two routes: leave the region out of the design, or use the filter's own damping, which Kratos accepts for element densities. Check that the region is still full after 30 iterations and that the filter does not thin it from the side.
- **Probe:** for regions that stay empty, start them at the lowest density and hold them there.
- If they pass, let the user pick SubModelParts for each, and take CAD-Preview's planned Part roles as a suggestion.
- Count both regions in the volume target, and show the volume that is really free to change.

**Done when:** a cantilever with a solid ring around a hole and an empty box ends with every ring element above 0.99 and every box element at the minimum density, and reaches its volume target. A support or load on an empty region is refused, and so is a target that the solid regions alone already exceed.

### 158. Supports that only push — M

**State:** Needs probe · **Depends on:** — · **MCP:** a new condition in the structural problemtype.

**Why:** A machine standing on the floor can lift off, but a fixed support also holds it down, and so does a spring. The result looks stiffer than it is and shows pulling forces that cannot exist. PrePoMax offers a **compression only** support. Here the only way is to mesh a floor and define contact with it.

**What remains:**

- **Probe:** make a thin rigid floor under the chosen face and use the contact that already ships. Measure the extra time and whether it converges when the part starts exactly on the floor.
- **Probe:** as the simpler choice, solve with springs, remove those that pull, and solve again until none change.
- Offer whichever is more reliable as **Rests on**, with an optional starting gap.
- Show which part of the face is still touching.

**Done when:** a beam on three equally spaced supports, loaded at the middle of the first span, carries half the load on each of the first two supports and none on the third. With ordinary supports the third would pull down with 3/32 of the load. A part that nothing else holds is reported before the run.

### 159. Energy balance of a dynamic run — M

**State:** Needs probe · **Depends on:** — · **MCP:** new series in the monitor tools.

**Why:** In a dynamic run, the energy put in must equal the energy stored, moving and lost. If the total grows by itself, the time step is too large, even when the picture looks reasonable. PrePoMax plots these curves for CalculiX.

**What remains:**

- **Probe:** Kratos registers kinetic, internal, external and strain energy as names. Find which structural elements really compute them, and in which output.
- For what is missing, work it out from the saved fields: kinetic energy from mass and velocity, and the work of the loads from force and movement. Say that saving few steps makes these values rough.
- Plot the parts and the total over time, with the drift as a share of the largest energy.

**Done when:** a beam released from a bent shape, without damping, keeps its total energy within 1% over ten swings. The same case with a time step 20 times larger shows a drift that the plot reports. Quantities that cannot be computed are listed as missing and are not drawn as zero, and no balance is claimed without them.
