# Problemtype: Particles on a structure (DEM)

Generated from the built-in `ProblemtypeDeclaration`; run `npm run docs:reference` after changing it.

<!-- BEGIN GENERATED: problemtype-demStructure -->
**Particles on a structure (DEM)** (`demStructure`) — Particles that hit a structure which bends under them, for example a barrier, a hopper wall or a protective plate

- Analysis stage: `KratosMultiphysics.CoSimulationApplication.co_simulation_analysis`
- Root model part: `Structure`
- Materials file: `StructuralMaterials.json`
- Domain sizes: 3

## Sections

### Coupling

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `timeStep` | Time step | number | `0.00001` | s |  |
| `endTime` | End time | number | `0.01` | s |  |

### Particles

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `p_gravity` | Gravity [m/s²] | vector3 | `[0,0,-9.81]` | m/s² |  |
| `p_rotationOption` | Rotational motion | bool | `true` |  |  |
| `p_translationalScheme` | Translational integration | enum | `"Symplectic_Euler"` |  | Symplectic_Euler, Forward_Euler, Taylor_Scheme, Velocity_Verlet, Newmark_Beta_Method |
| `p_rotationalScheme` | Rotational integration | enum | `"Direct_Integration"` |  | Direct_Integration, Runge_Kutta, Quaternion_Integration |
| `p_globalDamping` | Global damping | number | `0` |  |  |
| `p_virtualMassCoefficient` | Virtual mass coefficient | number | `1` |  |  |
| `p_rollingFrictionOption` | Rolling friction model | bool | `false` |  |  |
| `p_cleanIndentationsOption` | Clean indentations | bool | `false` |  |  |
| `p_removeBallsInitiallyTouchingWalls` | Remove balls initially touching walls | bool | `false` |  |  |
| `p_neighbourSearchFrequency` | Neighbour search frequency | int | `1` |  |  |
| `p_graphExportFreq` | Graph export frequency [s] | number | `0.001` | s |  |
| `p_searchTolerance` | Search tolerance | number | `0` |  |  |
| `p_contactLaw` | Contact constitutive law | enum | `"hertzViscousCoulomb"` |  | linearViscousCoulomb, linearSimpleCoulomb, hertzViscousCoulomb |
| `p_staticFriction` | Static friction | number | `0.5` |  |  |
| `p_dynamicFriction` | Dynamic friction | number | `0.4` |  |  |
| `p_frictionDecay` | Friction decay | number | `500` |  |  |
| `p_restitution` | Coefficient of restitution | number | `0.2` |  |  |
| `p_rollingFriction` | Rolling friction | number | `0.01` |  |  |
| `p_rollingFrictionWithWalls` | Rolling friction with walls | number | `0.01` |  |  |
| `p_severityOfWear` | Wear severity (sphere–wall) | number | `0.001` |  |  |
| `p_impactWearSeverity` | Impact wear severity (sphere–wall) | number | `0.001` |  |  |
| `p_brinellHardness` | Brinell hardness (sphere–wall) | number | `200` |  |  |
| `p_outputFileType` | Result file type | enum | `"Binary"` |  | Binary, ASCII |
| `p_multifile` | Result files | enum | `"multiple_files"` |  | multiple_files, single_file |
| `p_postVelocity` | Post velocity | bool | `true` |  |  |
| `p_postDisplacement` | Post displacement | bool | `false` |  |  |
| `p_postRadius` | Post radius | bool | `false` |  |  |
| `p_postAngularVelocity` | Post angular velocity | bool | `false` |  |  |
| `p_postElasticForces` | Post elastic forces | bool | `false` |  |  |
| `p_postContactForces` | Post contact forces | bool | `false` |  |  |
| `p_postRigidElementForces` | Post rigid element forces | bool | `false` |  |  |
| `p_postTotalForces` | Post total forces | bool | `false` |  |  |
| `p_postBoundingBox` | Post bounding box | bool | `false` |  |  |
| `p_postLocalContactForce` | Post local contact force | bool | `false` |  |  |
| `p_postStressStrain` | Post stress/strain | bool | `false` |  |  |
| `p_postTangentialElasticForces` | Post tangential elastic forces | bool | `false` |  |  |
| `p_postShearStress` | Post shear stress | bool | `false` |  |  |
| `p_postPressure` | Post pressure | bool | `false` |  |  |
| `p_postNonDimensionalVolumeWear` | Post volume wear | bool | `false` |  |  |
| `p_postParticleMoment` | Post particle moment | bool | `false` |  |  |
| `p_postEulerAngles` | Post Euler angles | bool | `false` |  |  |
| `p_postRollingResistanceMoment` | Post rolling resistance moment | bool | `false` |  |  |
| `p_echoLevel` | Echo level | int | `1` |  |  |

### Structure

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `s_solverType` | Analysis | enum | `"dynamic"` |  | dynamic |
| `s_analysisType` | Linearity | enum | `"linear"` |  | linear, non_linear |
| `s_elementBase` | Element formulation | enum | `"SmallDisplacementElement"` |  | SmallDisplacementElement, SmallDisplacementBbarElement, SmallDisplacementMixedVolumetricStrainElement, SmallDisplacementMixedVolumetricStrainOssElement, SmallDisplacementMixedVolumetricStrainOssNonLinearElement, SmallDisplacementMixedStrainElement, TotalLagrangianElement, UpdatedLagrangianElement, TotalLagrangianMixedVolumetricStrainElement, TotalLagrangianQ1P0MixedElement, AxisymSmallDisplacementElement, AxisymTotalLagrangianElement, AxisymUpdatedLagrangianElement, SolidShellElementSprism, NonLinearTimoshenkoBeamElement, LinearTimoshenkoBeamElement, LinearTimoshenkoCurvedBeamElement, CrBeamElement, CrLinearBeamElement, LinearTrussElement, TotalLagrangianTrussElement, TrussElement, TrussLinearElement, CableElement, ShellThinElementCorotational, ShellThickElementCorotational, ShellThinElement, MITCThickShellElement, MITCThickShellCorotationalElement, CSDSG3ThickShellLinearElement, CSDSG3ThickShellCorotationalElement, MembraneElement, NodalConcentratedElement, NodalConcentratedDampedElement, LineMassElement, SurfaceMassElement, BushingElement, SpringDamperElement |
| `s_schemeType` | Scheme | enum | `"bossak"` |  | newmark, bossak |
| `s_timeIntegration` | Time integration | enum | `"implicit"` |  | implicit, explicit |
| `s_explicitScheme` | Explicit scheme | enum | `"central_differences"` |  | central_differences, multi_stage |
| `s_harmonicType` | Harmonic analysis | enum | `"modal"` |  | modal, direct |
| `s_harmonicDamping` | Use effective material damping | bool | `false` |  |  |
| `s_harmonicAssembleDamping` | Assemble damping matrix | bool | `false` |  |  |
| `s_convergenceCriterion` | Convergence criterion | enum | `"residual_criterion"` |  | residual_criterion, displacement_criterion, and_criterion, or_criterion |
| `s_residualRelTol` | Residual rel. tol. | number | `0.0001` |  |  |
| `s_residualAbsTol` | Residual abs. tol. | number | `1e-9` |  |  |
| `s_displacementRelTol` | Displacement rel. tol. | number | `0.0001` |  |  |
| `s_displacementAbsTol` | Displacement abs. tol. | number | `1e-9` |  |  |
| `s_maxIteration` | Max iterations | int | `10` |  |  |
| `s_lineSearch` | Line search | bool | `false` |  |  |
| `s_useOldStiffness` | Use old stiffness in first iteration | bool | `false` |  |  |
| `s_rayleighAlpha` | Rayleigh α (mass) | number | `0` |  |  |
| `s_rayleighBeta` | Rayleigh β (stiffness) | number | `0` |  |  |
| `s_eigenCount` | Number of eigenvalues | int | `5` |  |  |
| `s_eigenMaxIteration` | Max iterations | int | `1000` |  |  |
| `s_eigenTolerance` | Tolerance | number | `0.000001` |  |  |
| `s_eigenSolver` | Eigensolver | enum | `"eigen_eigensystem"` |  | eigen_eigensystem, spectra_sym_g_eigs_shift, dense_eigensolver, power_iteration_eigenvalue_solver, power_iteration_highest_eigenvalue_solver |
| `s_eigenShift` | Shift σ (ω² units) | number | `1000000` |  |  |
| `s_eigenModalDecomposition` | Compute modal decomposition | bool | `false` |  |  |
| `s_eigenNormalizeEigenvectors` | Normalize eigenvectors with mass matrix | bool | `false` |  |  |
| `s_linearSolver` | Solver | enum | `"automatic"` |  | automatic, LinearSolversApplication.sparse_lu, cg, bicgstab, amgcl |
| `s_linearMaxIteration` | Max iterations | int | `200` |  |  |
| `s_linearTolerance` | Tolerance | number | `1e-7` |  |  |
| `s_preconditioner` | Preconditioner | enum | `"none"` |  | none, diagonal, ilu, ilu0 |
| `s_echoLevel` | Echo level | int | `1` |  |  |

## Conditions

### Particles (`p_particles`)

List: `list_other_processes` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `initialVelocity` | Initial velocity [m/s] | vector3 | `[0,0,0]` | m/s |  |

### Rigid wall (`p_wall`)

List: `list_other_processes` — marks a SubModelPart, emits no process

### Clusters (`p_clusters`)

List: `list_other_processes` — marks a SubModelPart, emits no process

### Inlet (`p_inlet`)

List: `list_other_processes` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `velocity` | Velocity [m/s] | vector3 | `[0,-1,0]` | m/s |  |
| `radius` | Particle radius [m] | number | `0.05` | m |  |
| `particleCount` | Number of particles | number | `1000` |  |  |
| `startTime` | Start time [s] | number | `0` | s |  |
| `stopTime` | Stop time [s] | number | `1` | s |  |
| `maxRandDeviationAngle` | Max. random deviation angle [°] | number | `0` |  |  |
| `imposedMassFlow` | Imposed mass flow | bool | `false` |  |  |
| `distribution` | Probability distribution | enum | `"normal"` |  | normal, lognormal |
| `standardDeviation` | Standard deviation | number | `0` |  |  |
| `denseInlet` | Dense inlet | bool | `false` |  |  |
| `rigidBodyMotion` | Rigid body motion | bool | `false` |  |  |
| `clusterShape` | Inject clusters | enum | `""` |  | , singlespherecluster3D, beadcluster3D, capsulecluster3D, soybean3cluster3D, tetrahedral3D, linecluster3D, custom |
| `clusterFile` | Cluster file (.clu) | string | `""` |  |  |

### Particle contact surface (`contactSurface`)

List: `list_other_processes` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `youngModulus` | Contact Young modulus [Pa] | number | `0` | Pa |  |
| `poissonRatio` | Contact Poisson ratio | number | `0.3` |  |  |

### Structure body (`s_parts`)

List: `list_other_processes`

### Displacement (`s_displacement`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [m] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `true` |  |  |

### Rotation (`s_rotation`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [rad] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `true` |  |  |

### Pressure (`s_pressure`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [Pa] | number | `0` |  |  |
| `constrained` | Fixed | bool | `true` |  |  |

### Volumetric strain (`s_volumetricStrain`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value | number | `0` |  |  |
| `constrained` | Fixed | bool | `true` |  |  |

### Initial velocity (`s_initialVelocity`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [m/s] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `false` |  |  |

### Initial acceleration (`s_initialAcceleration`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [m/s²] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `false` |  |  |

### Angular velocity (`s_angularVelocity`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [rad/s] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `false` |  |  |

### Angular acceleration (`s_angularAcceleration`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [rad/s²] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fixed | bool | `false` |  |  |

### Temperature (`s_temperature`)

List: `structure_constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [K] | number | `293.15` |  |  |
| `constrained` | Fixed | bool | `false` |  |  |

### Spring (`s_spring`)

List: `structure_loads_process_list` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `stiffness` | Stiffness [N/m] | vector3 | `[0,0,1000]` |  |  |
| `damping` | Damping ratio | vector3 | `[0,0,0]` |  |  |
| `rotationalStiffness` | Rotational stiffness [N·m/rad] | vector3 | `[0,0,0]` |  |  |
| `rotationalDamping` | Rotational damping ratio | vector3 | `[0,0,0]` |  |  |
| `partnerPart` | Partner part (blank = ground) | smp |  |  |  |

### Point mass (`s_pointMass`)

List: `structure_loads_process_list` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `mass` | Mass per node [kg] | number | `1` | kg |  |
| `inertia` | Rotational inertia [kg·m²] | number | `0` | kg·m² |  |

### Rigid link (`s_rigidLink`)

List: `structure_constraints_process_list` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `masterPart` | Master part | smp |  |  |  |

### Cyclic symmetry (`s_cyclicLink`)

List: `structure_constraints_process_list` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `masterPart` | Master part | smp |  |  |  |
| `axis` | Rotation axis | enum | `"z"` |  | x, y, z |
| `angle` | Sector angle [deg] | number | `90` | ° |  |
| `tolerance` | Pairing tolerance [m] | number | `0` | m |  |

### Centrifugal load (`s_centrifugal`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `axis` | Rotation axis | enum | `"z"` |  | x, y, z |
| `omega` | Angular velocity [rad/s] | number | `0` | rad/s |  |

### Base excitation (shake table) (`s_baseExcitation`)

List: `structure_loads_process_list` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `axis` | Shaking axis | enum | `"z"` |  | x, y, z |
| `amplitude` | Amplitude | number | `0.5` |  |  |
| `amplitudeUnit` | Amplitude unit | enum | `"g"` |  | g, ms2 |
| `frequencyMin` | Frequency min [Hz] | number | `0` |  |  |
| `frequencyMax` | Frequency max [Hz] | number | `50` |  |  |
| `frequencyPoints` | Frequency points | int | `51` |  |  |
| `density` | Density override [kg/m³] (0 = Properties) | number | `0` |  |  |

### Self weight (`s_selfWeight`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [m/s²] | number | `9.81` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |

### Point load (`s_pointLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |

### Point moment (`s_pointMoment`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N·m] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |

### Imaginary point load (`s_imaginaryPointLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |

### Moving load (`s_movingLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |
| `velocity` | Velocity [m/s] | number | `1` |  |  |
| `motionDirection` | Motion direction | vector3 | `[1,0,0]` |  |  |
| `origin` | Origin [m] | vector3 | `[0,0,0]` |  |  |
| `motionType` | Motion type | enum | `"base"` |  | base, total |

### Line load (`s_lineLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N/m] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |
| `loadMode` | Modulus is | enum | `"distributed"` |  | distributed, total |

### Surface load (`s_surfaceLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Modulus [N/m²] | number | `0` |  |  |
| `direction` | Direction | vector3 | `[0,0,-1]` |  |  |
| `loadMode` | Modulus is | enum | `"distributed"` |  | distributed, total |

### Remote force and moment (`s_remoteLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `point` | Point | vector3 | `[0,0,0]` |  |  |
| `force` | Force [N] | vector3 | `[0,0,0]` |  |  |
| `moment` | Moment [N·m] | vector3 | `[0,0,0]` |  |  |

### Bearing load (`s_bearingLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `force` | Force [N] | vector3 | `[0,0,0]` |  |  |
| `seat` | Cylinder | enum | `"hole"` |  | hole, shaft |

### Gear load (`s_gearLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `diameter` | Pitch diameter [m] | number | `0.1` |  |  |
| `torque` | Torque on the shaft [N·m] | number | `0` |  |  |
| `pressureAngle` | Pressure angle [deg] | number | `20` |  |  |
| `meshDirection` | Direction from the axis to the mesh point | vector3 | `[0,1,0]` |  |  |

### Belt load (`s_beltLoad`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `diameter` | This pulley's diameter [m] | number | `0.1` |  |  |
| `otherDiameter` | Other pulley's diameter [m] | number | `0.1` |  |  |
| `centreDistance` | Centre distance [m] | number | `0.5` |  |  |
| `towards` | Direction to the other pulley | vector3 | `[0,1,0]` |  |  |
| `tightTension` | Tight side tension [N] | number | `0` |  |  |
| `slackTension` | Slack side tension [N] | number | `0` |  |  |
| `torqueSense` | Torque sense | enum | `"positive"` |  | positive, negative |

### Surface pressure (`s_surfacePressure`)

List: `structure_loads_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Value [Pa] | number | `0` |  |  |

## Material laws

### sphereMaterial

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `PARTICLE_DENSITY` | Particle density [kg/m³] | number | `2500` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `1000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.2` |  |  |
| `PARTICLE_SPHERICITY` | Particle sphericity | number | `1` |  |  |

### clusterMaterial

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `PARTICLE_DENSITY` | Particle density [kg/m³] | number | `2500` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `1000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.2` |  |  |
| `PARTICLE_SPHERICITY` | Particle sphericity | number | `1` |  |  |
| `clusterShape` | Cluster shape | enum | `"beadcluster3D"` |  | singlespherecluster3D, beadcluster3D, capsulecluster3D, soybean3cluster3D, tetrahedral3D, linecluster3D, custom |
| `clusterFile` | Cluster file (.clu) | string | `""` |  |  |
| `breakableCluster` | Breakable cluster | bool | `false` |  |  |

### wallMaterial

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `100000000000000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.25` |  |  |
| `COMPUTE_WEAR` | Compute wear | bool | `false` |  |  |

### linear_elastic_3d

Constitutive law: `LinearElastic3DLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### linear_elastic_plane_strain

Constitutive law: `LinearElasticPlaneStrain2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### linear_elastic_plane_stress

Constitutive law: `LinearElasticPlaneStress2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### linear_elastic_axisym

Constitutive law: `LinearElasticAxisym2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### thermal_elastic_3d

Constitutive law: `ThermalElasticIsotropic3D`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Thermal expansion [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Reference temperature [K] | number | `293.15` | K |  |

### thermal_plane_strain

Constitutive law: `ThermalLinearPlaneStrain`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Thermal expansion [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Reference temperature [K] | number | `293.15` | K |  |

### thermal_plane_stress

Constitutive law: `ThermalLinearPlaneStress`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Thermal expansion [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Reference temperature [K] | number | `293.15` | K |  |

### beam_2d

Constitutive law: `BeamConstitutiveLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `AREA_EFFECTIVE_Y` | Effective shear area Y [m²] | number | `0` | m² |  |
| `CROSS_AREA` | Cross area [m²] | number | `1` | m² |  |
| `I33` | Bending inertia I33 [m⁴] | number | `1` | m⁴ |  |
| `steelGrade` | Steel grade (for the steel member check) | enum | `""` |  | , S235, S275, S355, S460 |

### beam_3d

Constitutive law: `BeamConstitutiveLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `AREA_EFFECTIVE_Y` | Effective shear area Y [m²] | number | `0` | m² |  |
| `AREA_EFFECTIVE_Z` | Effective shear area Z [m²] | number | `0` | m² |  |
| `CROSS_AREA` | Cross area [m²] | number | `1` | m² |  |
| `TORSIONAL_INERTIA` | Torsional inertia [m⁴] | number | `1` | m⁴ |  |
| `I22` | Bending inertia I22 [m⁴] | number | `1` | m⁴ |  |
| `I33` | Bending inertia I33 [m⁴] | number | `1` | m⁴ |  |
| `steelGrade` | Steel grade (for the steel member check) | enum | `""` |  | , S235, S275, S355, S460 |

### truss

Constitutive law: `TrussConstitutiveLaw`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `CROSS_AREA` | Cross area [m²] | number | `1` | m² |  |
| `TRUSS_PRESTRESS_PK2` | Prestress [Pa] | number | `0` | Pa |  |

### shell

Constitutive law: `ReissnerMindlinShellElasticConstitutiveLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### membrane

Constitutive law: `LinearElasticPlaneStress2DLaw`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### laminate

Constitutive law: `ThicknessIntegratedCompositeConstitutiveLaw`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `plies` | Plies: thickness,angle,E1,E2,nu12,G12 per row (; separated) | string | `"0.001,0,135000000000,10000000000,0.3,5000000000"` |  |  |

### hyperelastic_3d

Constitutive law: `HyperElastic3DLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### hyperelastic_plane_strain

Constitutive law: `HyperElasticPlaneStrain2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### kirchhoff_3d

Constitutive law: `KirchhoffSaintVenant3DLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### kirchhoff_plane_strain

Constitutive law: `KirchhoffSaintVenantPlaneStrain2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |

### kirchhoff_plane_stress

Constitutive law: `KirchhoffSaintVenantPlaneStress2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### plasticity_iso_3d

Constitutive law: `SmallStrainIsotropicPlasticityFactory`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |

### plasticity_iso_plane_strain

Constitutive law: `SmallStrainIsotropicPlasticityFactory`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |

### plasticity_iso_plane_stress

Constitutive law: `SmallStrainIsotropicPlasticityFactory`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### plasticity_kin_3d

Constitutive law: `SmallStrainKinematicPlasticity3DVonMisesVonMises`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Kinematic hardening type | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Kinematic hardening parameters | vector3 | `[1000000000,0,0]` |  |  |

### plasticity_kin_plane_stress

Constitutive law: `SmallStrainKinematicPlasticityPlaneStressVonMisesVonMises`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Kinematic hardening type | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Kinematic hardening parameters | vector3 | `[1000000000,0,0]` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### plasticity_finite_iso_3d

Constitutive law: `FiniteStrainIsotropicPlasticity3DVonMisesVonMises`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |

### plasticity_finite_iso_plane_stress

Constitutive law: `FiniteStrainIsotropicPlasticityPlaneStressVonMisesVonMises`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### plasticity_finite_kin_3d

Constitutive law: `FiniteStrainKinematicPlasticity3DVonMisesVonMises`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Kinematic hardening type | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Kinematic hardening parameters | vector3 | `[1000000000,0,0]` |  |  |

### plasticity_finite_kin_plane_stress

Constitutive law: `FiniteStrainKinematicPlasticityPlaneStressVonMisesVonMises`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Peak stress position | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Peak stress [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Kinematic hardening type | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Kinematic hardening parameters | vector3 | `[1000000000,0,0]` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### plasticity_j2_3d

Constitutive law: `SmallStrainJ2Plasticity3DLaw`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `5500000` | Pa |  |
| `ISOTROPIC_HARDENING_MODULUS` | Linear hardening modulus [Pa] | number | `0.12924` | Pa |  |
| `EXPONENTIAL_SATURATION_YIELD_STRESS` | Saturation stress [Pa] (0: none) | number | `0` | Pa |  |
| `HARDENING_EXPONENT` | Saturation exponent | number | `1` |  |  |

### plasticity_j2_plane_strain

Constitutive law: `SmallStrainJ2PlasticityPlaneStrain2DLaw`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `5500000` | Pa |  |
| `ISOTROPIC_HARDENING_MODULUS` | Linear hardening modulus [Pa] | number | `0.12924` | Pa |  |
| `EXPONENTIAL_SATURATION_YIELD_STRESS` | Saturation stress [Pa] (0: none) | number | `0` | Pa |  |
| `HARDENING_EXPONENT` | Saturation exponent | number | `1` |  |  |

### damage_iso_3d

Constitutive law: `SmallStrainIsotropicDamage3DVonMises`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Softening type | int | `0` |  |  |

### damage_iso_plane_strain

Constitutive law: `SmallStrainIsotropicDamagePlaneStrainVonMises`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Softening type | int | `0` |  |  |

### damage_iso_plane_stress

Constitutive law: `SmallStrainIsotropicDamagePlaneStressVonMises`, 2D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Softening type | int | `0` |  |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |

### damage_plastic_3d

Constitutive law: `AssociativePlasticDamageModel3DVonMises`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `YIELD_STRESS` | Yield stress [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Fracture energy [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Hardening curve | int | `0` |  |  |
| `PLASTIC_DAMAGE_PROPORTION` | Share of damage (0 to 1) | number | `0.5` |  |  |

### viscous_maxwell_3d

Constitutive law: `ViscousGeneralizedMaxwell3D`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `VISCOUS_PARAMETER` | Viscous parameter | number | `0.15` |  |  |
| `DELAY_TIME` | Delay time [s] | number | `100` | s |  |

### viscous_kelvin_3d

Constitutive law: `ViscousGeneralizedKelvin3D`, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Young modulus [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Poisson ratio | number | `0.29` |  |  |
| `DELAY_TIME` | Delay time [s] | number | `1` | s |  |

### point_mass

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `NODAL_MASS` | Point mass [kg] | number | `1` | kg |  |
| `NODAL_INERTIA` | Rotational inertia [kg·m²] | vector3 |  | kg·m² |  |
| `NODAL_DISPLACEMENT_STIFFNESS` | Spring stiffness [N/m] | vector3 |  | N/m |  |
| `NODAL_DAMPING_RATIO` | Damper coefficient [N·s/m] | vector3 |  | N·s/m |  |

### spring

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `NODAL_DISPLACEMENT_STIFFNESS` | Translational stiffness [N/m] | vector3 |  | N/m |  |
| `NODAL_ROTATIONAL_STIFFNESS` | Rotational stiffness [N·m/rad] | vector3 |  | N·m/rad |  |
| `NODAL_DAMPING_RATIO` | Translational damper [N·s/m] | vector3 |  | N·s/m |  |
| `NODAL_ROTATIONAL_DAMPING_RATIO` | Rotational damper [N·m·s/rad] | vector3 |  | N·m·s/rad |  |

### bushing

Constitutive law: —, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `NODAL_DISPLACEMENT_STIFFNESS` | Translational stiffness [N/m] | vector3 |  | N/m |  |
| `NODAL_ROTATIONAL_STIFFNESS` | Rotational stiffness [N·m/rad] | vector3 |  | N·m/rad |  |

### line_mass

Constitutive law: —, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `CROSS_AREA` | Cross area [m²] | number | `1` | m² |  |

### surface_mass

Constitutive law: —, 3D only

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Density [kg/m³] | number | `7850` | kg/m³ |  |
| `THICKNESS` | Thickness [m] | number | `1` | m |  |
<!-- END GENERATED: problemtype-demStructure -->
