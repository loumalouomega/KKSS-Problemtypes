# Problemtypes roadmap

These open items moved from the [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/kkss.dev/doc/roadmap.md). IDs and acceptance tests are preserved. The [KKSS roadmap](https://github.com/loumalouomega/KKSS/blob/master/doc/roadmap.md) tracks the dependent studies and benchmarks.

Changes to the case format must preserve existing v1 cases. Check both CAD Parts and mesh SubModelParts. Geometry and result rendering stay with the viewers. Update the generated catalog, tests, English and Spanish guides and affected headless tools together.

| Item | Tier | Title | Effort | State |
|---|---|---|---|---|
| 122 | 2 | Supports in rotated or cylindrical axes | M | Delivered for Z axes and slopes, more cases open |

**Delivered.** [Hexahedra in the other flow cases](./guide/simulation.md#hexahedra-in-flow-cases): turbulent, two-fluid, embedded, free-surface, potential, reduced-order and coupled cases are cut into tetrahedra with the reason, where they stopped before. A plate under a channel carries its load within 1.2 % on hexahedra with both coupled problemtypes. The check of [shallow water](./guide/simulation.md#shallow-water) on quadrilaterals found that waves with slip walls grew without limit, that every case with an imposed flow stopped, and that an imposed level was taken for a depth. Families `hexahedra-*` and `shallow-water` of `verify-fluid` cover all of it.

**Delivered.** [Hexahedra in flow cases](./guide/simulation.md#hexahedra-in-flow-cases) run where Kratos has the element, and are cut into tetrahedra with the reason where it has not; before, every such case stopped when Kratos read it. Other faults in earlier cases came up with it. Slip walls carried the shear of the flow, which spoiled slow flow. Formulas with `log`, `-x^2` or `a^b^c` meant something else in Kratos than in the form's plot. The force on a wall read zero with the fractional step, and half with the elements that integrate in time themselves, also as the load on a structure. The weakly compressible, axisymmetric and P2-P1 elements stopped with the default time scheme, and **Embedded Fluid** dropped its monitors without saying so.

**Delivered.** [The force on a wall](./guide/simulation.md#forces-on-a-wall) in the remaining flow cases: Stokes, weakly compressible, axisymmetric, embedded and two-fluid flow give 1.25 N within 3 % in the channel of `verify-fluid`, also in a channel turned by 30 degrees. The half that was missing went to the slip sides beside the wall. The checks found more faults [where boundaries meet](./guide/simulation.md#where-boundaries-meet). Flow leaked out between slip walls in several parts, which is how every wind tunnel is set up. A structure carried the load of the fluid twice in 3D fluid-structure interaction, and the load of the step before with weak coupling. P2-P1 never started. A [pressure at an outlet](./guide/simulation.md#pressure-at-an-outlet) came out wrong with the fractional step, the axisymmetric element and turbulent flow, which Generate refuses now, and a hydrostatic outlet stopped most elements. **Two Fluids** never started on Kratos 10.4.3, which asks for that solver under a wrong name; the case supplies the name now. **Open:** the force in the turbulent fractional step, which Kratos does not compute.

**Delivered.** [Partly refined meshes](./guide/simulation.md#partly-refined-meshes) of hexahedra and quadrilaterals solve in structural cases of solids and in heat conduction, with the hanging nodes tied in what the case solves for. Every other case type refuses them. A cantilever of 472 cells gives the deflection of one of 640 within 0.1 %, and 248 cells give its stress near the clamp. The checks found faults in cases with rigid links and cyclic symmetry: wrong vibration frequencies or a crash, wrong movement in explicit runs, wrong forces at single supports, and rigid links that let beams and shells swing freely. **Open:** flow, shells and buckling, which Mesh lists as item 169.

**Delivered.** [Earthquake response](./guide/simulation.md#earthquake-response) from a response spectrum: peak movements, force on the ground and member forces, with a warning when the modes hold less than 90 % of the mass. The shares of the mass come from Kratos's own mass matrices, so beams, shells and solids are treated alike. Item `quake` of `verify-structural` covers one mass, a cantilever and a three-storey frame worked out by hand. **Open:** stresses in solids and shells, rigid floors through constraint equations, accidental torsion, and the mass missing beyond the last mode.

**Delivered.** [I, H and channel sections with a steel grade](./guide/simulation.md#showing-conditions-on-the-model-and-previewing-a-value) for beams, so that Mesh can check each member of a finished run to EN 1993-1-1. Item `steel` of `verify-structural` solves the column of Access Steel SX002a and gets 84 % with N_b,Rd = 1194 kN (printed: 84 % and 1193 kN), and two factored runs add up to the run with the factored loads. The checks showed that two loads of one kind on a part replaced each other, which is corrected, and that the straight 3D Timoshenko beam of Kratos 10.4.3 is right only along global X, which a case now refuses.

**Delivered (145).** [Particles on a structure](./guide/simulation.md#particles-on-a-structure): balls, rocks or grains that hit a shell or solid which bends. A steel ball on a steel plate rebounds with 0.421 m/s where a calculation without finite elements gives 0.424, and the peak force and deflection agree within 1.5 %. A particle that goes through the structure ends the run as failed. A particle aimed exactly at a mesh node gets too much force from Kratos, which the results point out.

**Delivered (129).** [Beam sections from dimensions](./guide/simulation.md#beam-section-preview) now follow the member axes in the integrated 3D view. The CAD frame regression covers a rolled rectangular tube split into two elements. Custom inertia-only sections still need an outline for an exact preview.

**Delivered.** [Flow runs whose linear solver gave up](./guide/simulation.md#linear-solver) stop and name the node where a force is left over, for the monolithic and Stokes solvers. Kratos judges a step by how much the flow changes, and a solver that stands still changes it little: a long channel ended as a success with the speed 98 % off. Every Fluid run also stops once its speed is no longer a number. Item `balance` of `verify-fluid` covers solved and unsolved cases of each element and solver.

**Delivered.** [Heat runs whose linear solver gave up](./guide/simulation.md#linear-solver) stop and name the node where heat is left over, also in resistive heating and electrostatics. Kratos ended such runs as a success: a conduction case cut off after ten iterations was 26 K off in a range of 84 K. Item `balance` of `verify-thermal` covers solved and unsolved cases, with and without supports. The check found that Conjugate gradients and BiCGStab returned 0 V everywhere in electrostatic cases; they are scaled now and give the right capacitance.

**Delivered.** [Time steps in transient heat cases](./guide/simulation.md#time-steps-in-transient-heat-cases): a choice between Crank-Nicolson and Backward Euler, which damps the swings that long steps leave after a sudden change. Generate warns when they can last until the end of the run and names a step that is short enough, from the cells and materials of the case. Item `steps` of `verify-thermal` covers both. **Open:** materials whose properties come from a table.

**Delivered.** [Eigenvalue solvers](./guide/simulation.md#choosing-the-eigenvalue-solver): three of the five choices never gave a result and are gone. *Dense* and both *Power iteration* choices were run with the settings they lacked: the first cannot run on a mesh, the second returns a wrong mode shape and the third a wrong frequency. The shifted solver started at 159 Hz and left out every lower mode without a message; it now starts at 0.16 Hz, and Generate names the limit. A part without supports is pointed to it. Item `eigen` of `verify-structural` compares both solvers.

**Delivered (154).** [Frequencies of a part under load](./guide/simulation.md#frequencies-of-a-part-under-load): an eigenvalue case can include the effect of its loads. A pinned steel beam gives 45.8, 55.3 and 33.8 Hz without load, under 30 MPa of tension and under 30 MPa of compression, each within 0.3 % of the closed form. Loads above the buckling load are reported instead of a frequency.

**Delivered (135).** [Resistive heating](./guide/simulation.md#resistive-heating): a thermal case can carry a direct current through its conductors, with a resistance that depends on temperature. FreeCAD's heated wire gives 351.09 K after 50 s, as calculated by hand.

**Delivered (160).** [Thermal meshes](./guide/simulation.md#thermal-and-electric-meshes) are now corrected in thermo-mechanical, buoyancy and conjugate heat transfer cases too. Layers of 50 : 1 and hexahedra follow the exact profile. Reduced-order cases cut hexahedra and warn about touching materials.

**Delivered (120).** [Buckling](./guide/simulation.md#buckling) of solids, shells and beams, now flat beam frames included. Item 120 of `verify-structural` gives 0.990 times the 43.28 kNm of FreeCAD's I-beam under a constant moment, and 0.9999 times the closed form for a swaying portal. The earlier factor of 16 came from Kratos: `CrBeamElement2D2N` adds the axial force to its sideways stiffness without dividing by the element's length. Cases use 3D beams held in the plane instead.

**Delivered (133).** [Keep flat](./guide/simulation.md#keep-a-face-flat) keeps a face plane in 3D linear statics. An inclined bar bent by a couple stays flat within 5 × 10⁻¹⁷ m, and the error against ML/EI falls from 1.54 % to 0.39 % on refinement.

**Delivered (162).** Edges in a 3D mesh no longer stop a run. Line loads act on them in structural cases; heat and flow cases leave them out and say so. Kratos has no two-node face condition, so such meshes failed when the run read them.

**Delivered (143).** [Installed solver settings](./guide/simulation.md#check-installed-solver-settings) are checked for contact and coupled solvers, CoSimulation coordinators and most processes. On Kratos 10.4.3 the audit of KKSS-Examples checks 74 solver and 330 process sections in 85 documents, where it checked 50 and 78 before. It finds every misspelt key planted in them and gives no false alarm, there or in 103 generated documents. The case panel shows the warnings when additional solver settings are given. Solvers of potential flow, RANS, GeoMechanics, DEM and MPM cases are still reported as not checked: those applications were not installed for this work.

**Delivered (121).** Bearing, gear and belt loads fit their cylinder and give exactly the intended force and torque. **Show conditions on model** draws the fitted axis and the force before the case is generated.

**Delivered (131).** [Hinged ends](./guide/simulation.md#hinged-member-ends) of beam members, for linear static cases with two-node CrLinear beams. A stiffness check of the whole frame refuses hinges that leave it loose and names a node that can move. Item 131 of `verify-structural` compares 2D and 3D beams with their closed solutions. Hinges in dynamic and nonlinear analyses stay out: the beams used there ignore them.

**Delivered (163).** [Pressure in a linear analysis](./guide/simulation.md#pressure-in-a-linear-analysis) keeps its direction. Kratos' plain load conditions turn a pressure with its face even when the analysis is linear, so earlier linear results with a surface pressure on a face that rotates are wrong. FreeCAD's pressed bracket moved 13 % too little. Found by comparing with CalculiX. **Open:** Kratos has no such condition for axisymmetric line loads, so a pressure on an axisymmetric body still turns.

**Delivered (165).** [Meshes from other programs](./guide/running-a-case.md#meshes-from-other-programs) can be solved directly. A case made from a MED, Gmsh, Abaqus or UNV mesh stopped when Kratos read it: faces were written as elements, file data as Kratos variables, and group names with spaces. The same bar in tension, read from Gmsh's files in all four formats, lengthens within 0.6 % of *pL/E*.

**Delivered (164).** [FreeCAD simulation set-ups](./guide/running-a-case.md#cad-handoff) arrive as suggested conditions with their values, and material cards with their own properties.

**Delivered (161).** [Axisymmetric bodies](./guide/simulation.md#axisymmetric-bodies): line loads and pressures now act on the whole circumference. They were applied without the factor 2πr, so earlier results with them are wrong. Found while preparing FreeCAD's stepped shaft as a benchmark.

**Delivered (156).** [Keep solid and Keep empty](./guide/optimization.md#keep-parts-of-a-topology-design-solid-or-empty) hold regions of a topology design at the heaviest or lightest material. The generated control sets them after each update and gives them no derivative. The filter's own damping would also slow the design beside a region, and an element left out of the design is no longer weighed by it. The check also repaired constrained runs, which stopped at the first iteration when their limits already held, and responses that were taken on the deformed mesh.

**Delivered (159).** A dynamic structural run can record its [energy balance](./guide/simulation.md#energy-balance-of-a-dynamic-run) and reports a drift of the total. The probe showed that implicit beam and shell runs in Kratos 10.4 gained energy; generated cases now [use lumped mass](./guide/simulation.md#beams-and-shells-in-dynamic-runs).

**Delivered (158).** [Rests on](./guide/simulation.md#supports-that-only-push) is a support that pushes but does not pull, with an optional gap. A run lists the nodes that still touch and the force on each floor.

**Delivered (155).** [Load steps](./guide/simulation.md) that fail can be solved again in shorter cuts, and a run that still fails reports the share of the load it reached. Contact cases and corotational beams are not covered. The check also repaired material laws that could not run with Kratos 10.4.3: kinematic plasticity, damage, plastic damage and J2. Element and law pairs that crash or give a wrong force are no longer offered.

## Analysis and case generation

### Vectorized CFD verification

The [standalone fluid strategy](./guide/simulation.md#vectorized-cfd-on-gpu-or-cpu) targets Kratos #14412. The converted upstream 10×10 cavity imported 200 triangles and 40 skin lines. The 10.4.3 native core lacks the geometry normals adaptor. On a matching build, run the cavity on OpenMP and CUDA with identical settings, compare pressure and velocity at matching times, and record the hardware and tolerances before publishing a performance comparison.

### Stop coupled and MPI runs whose linear solver gave up — S/M

**Now.** Kratos reports success when an iterative solver runs out of iterations. CG and BiCGStab print one warning, AMGCL prints nothing and reports zero iterations either way. Linear structural and heat runs on one machine check that the forces or the heat balance and stop if they do not (`forceBalance.ts`), and so do Fluid runs with the monolithic and Stokes solvers. Coupled, turbulent, embedded, two-fluid and MPI runs have no such check, and neither have linear heat runs with radiation or with properties that follow the temperature.

The fractional step cannot be checked in this way. In seven channel and obstacle flows, solved steps left 2 to 100 % of the largest reaction over. Inflow and outflow differed by up to 94 % in the first step, and still by 8 % in the last step of a long channel. Runs whose pressure solver gave up were often in the same range. Its pressure equation has to be judged by itself.

**Plan.** Coupled: run the check of each solver on its own model part, starting with Buoyancy and Conjugate Heat Transfer, which use the solvers of Fluid. The check has to know whether the flow used up its iterations, and there the heat solver may overwrite that number. MPI: sum the leftover forces over the ranks, and check the AMGCL settings that Trilinos uses on a quadratic mesh.

### Outlets under pressure in turbulent flow and with the fractional step — S/M

**Now.** Kratos holds the pressure at the nodes of the outlet, but leaves it out of the forces on its faces. The fractional step then gives several times the pressure inside, and turbulent flow runs to speeds of hundreds of metres per second. Generate [refuses](./guide/simulation.md#pressure-at-an-outlet) both. One outlet can be set to 0 instead, but two outlets with different pressures cannot be solved this way.

**Plan.** Add the missing force on the faces of the outlet in a generated process or condition, or solve with pressures relative to the outlet where there is only one and add the difference to the results.

**Done when:** the channel of `verify-fluid` with an outlet at 20 Pa passes with the fractional step, and a turbulent channel gives the same speeds with its outlet at 20 Pa as at 0 Pa.

### Outlet pressure on hexahedra — S

**Now.** A flow mesh of [hexahedra](./guide/simulation.md#hexahedra-in-flow-cases) is cut into tetrahedra when an outlet has a pressure other than zero, or a wall law is assigned, because Kratos' wall condition has no faces with four nodes.

**Plan.** Apply the outlet pressure as a load on the faces, if a core condition takes one. Wall laws stay on tetrahedra.

**Done when:** the channel with an outlet at 5 Pa keeps its hexahedra.

### Dispersive waves against sloping walls — S

**Now.** [Dispersive waves](./guide/simulation.md#shallow-water) need walls along x or y. Kratos sets the dispersion across a wall to zero only for a velocity component that is held, and a sloping wall ties the two components together.

**Plan.** Report it to Kratos with the basin of `verify-fluid`. Check whether a pass over the nodes between the iterations can do the same without a changed Kratos.

**Done when:** the wave in the basin turned by 30 degrees arrives on time with the Boussinesq solver.

### 122. Supports in rotated or cylindrical axes — M

**Delivered for linear static Cartesian cases.** The `rollerXY` condition blocks the direction normal to a slope or the radial or tangential direction about a Z axis. Mesh displays the blocked direction. The planner refuses overlapping displacement constraints and links, and undefined cylindrical directions.

**Verification.** KKSS runs `tools/tutorials/rollerSupport.mjs` with Kratos 10.4.3. The 30° block slides 0.25 mm with zero normal motion and a 500 N reaction at each support. The tangentially supported ring converges to the Lamé plane-stress displacement with maximum relative errors of 0.77% and 0.20% on successive meshes.

**Remaining scope.** Arbitrary 3D axes, moving frames and nonzero prescribed local displacements are outside this first implementation.

## Section geometry

- [x] Reuse the standalone viewer's profile, triangulation, DXF and results code in the assembled host. Keep assignment, solver generation and portal policy in Problemtypes.
- [x] Check an imported steel jacket with a hollow concrete core against the viewer and analytical area, axial and bending stiffness, and mass per length in SI (`caseSharedSections.test.ts`).
