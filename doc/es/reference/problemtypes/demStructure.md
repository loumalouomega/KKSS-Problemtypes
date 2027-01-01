# Tipo de problema: Particles on a structure (DEM)

> Esta página es una traducción al español de la [versión en inglés](/reference/problemtypes/demStructure). El texto en inglés es la fuente de registro.

Generado desde la `ProblemtypeDeclaration` incorporada; ejecute `npm run docs:reference` tras cambiarla.

<!-- BEGIN GENERATED: problemtype-demStructure -->
**Partículas sobre una estructura (DEM)** (`demStructure`) — Partículas que golpean una estructura que se deforma, por ejemplo una barrera, la pared de una tolva o una placa de protección

- Etapa de análisis: `KratosMultiphysics.CoSimulationApplication.co_simulation_analysis`
- Model part raíz: `Structure`
- Archivo de materiales: `StructuralMaterials.json`
- Tamaños de dominio: 3

## Secciones

### Acoplamiento

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `timeStep` | Paso temporal | number | `0.00001` | s |  |
| `endTime` | Tiempo final | number | `0.01` | s |  |

### Partículas

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `p_gravity` | Gravedad [m/s²] | vector3 | `[0,0,-9.81]` | m/s² |  |
| `p_rotationOption` | Movimiento rotacional | bool | `true` |  |  |
| `p_translationalScheme` | Integración traslacional | enum | `"Symplectic_Euler"` |  | Symplectic_Euler, Forward_Euler, Taylor_Scheme, Velocity_Verlet, Newmark_Beta_Method |
| `p_rotationalScheme` | Integración rotacional | enum | `"Direct_Integration"` |  | Direct_Integration, Runge_Kutta, Quaternion_Integration |
| `p_globalDamping` | Amortiguamiento global | number | `0` |  |  |
| `p_virtualMassCoefficient` | Coeficiente de masa virtual | number | `1` |  |  |
| `p_rollingFrictionOption` | Modelo de fricción de rodado | bool | `false` |  |  |
| `p_cleanIndentationsOption` | Limpiar indentaciones | bool | `false` |  |  |
| `p_removeBallsInitiallyTouchingWalls` | Eliminar bolas que tocan paredes inicialmente | bool | `false` |  |  |
| `p_neighbourSearchFrequency` | Frecuencia de búsqueda de vecinos | int | `1` |  |  |
| `p_graphExportFreq` | Frecuencia de exportación de gráfico [s] | number | `0.001` | s |  |
| `p_searchTolerance` | Tolerancia de búsqueda | number | `0` |  |  |
| `p_contactLaw` | Ley constitutiva de contacto | enum | `"hertzViscousCoulomb"` |  | linearViscousCoulomb, linearSimpleCoulomb, hertzViscousCoulomb |
| `p_staticFriction` | Fricción estática | number | `0.5` |  |  |
| `p_dynamicFriction` | Fricción dinámica | number | `0.4` |  |  |
| `p_frictionDecay` | Decaimiento de fricción | number | `500` |  |  |
| `p_restitution` | Coeficiente de restitución | number | `0.2` |  |  |
| `p_rollingFriction` | Fricción de rodado | number | `0.01` |  |  |
| `p_rollingFrictionWithWalls` | Fricción de rodado con paredes | number | `0.01` |  |  |
| `p_severityOfWear` | Severidad de desgaste (esfera–pared) | number | `0.001` |  |  |
| `p_impactWearSeverity` | Severidad de desgaste por impacto (esfera–pared) | number | `0.001` |  |  |
| `p_brinellHardness` | Dureza Brinell (esfera–pared) | number | `200` |  |  |
| `p_outputFileType` | Tipo de archivo de resultados | enum | `"Binary"` |  | Binary, ASCII |
| `p_multifile` | Archivos de resultados | enum | `"multiple_files"` |  | multiple_files, single_file |
| `p_postVelocity` | Publicar velocidad | bool | `true` |  |  |
| `p_postDisplacement` | Publicar desplazamiento | bool | `false` |  |  |
| `p_postRadius` | Publicar radio | bool | `false` |  |  |
| `p_postAngularVelocity` | Publicar velocidad angular | bool | `false` |  |  |
| `p_postElasticForces` | Publicar fuerzas elásticas | bool | `false` |  |  |
| `p_postContactForces` | Publicar fuerzas de contacto | bool | `false` |  |  |
| `p_postRigidElementForces` | Publicar fuerzas de elemento rígido | bool | `false` |  |  |
| `p_postTotalForces` | Publicar fuerzas totales | bool | `false` |  |  |
| `p_postBoundingBox` | Publicar caja envolvente | bool | `false` |  |  |
| `p_postLocalContactForce` | Publicar fuerza de contacto local | bool | `false` |  |  |
| `p_postStressStrain` | Publicar tensión/deformación | bool | `false` |  |  |
| `p_postTangentialElasticForces` | Publicar fuerzas elásticas tangenciales | bool | `false` |  |  |
| `p_postShearStress` | Publicar tensión cortante | bool | `false` |  |  |
| `p_postPressure` | Publicar presión | bool | `false` |  |  |
| `p_postNonDimensionalVolumeWear` | Publicar desgaste volumétrico | bool | `false` |  |  |
| `p_postParticleMoment` | Publicar momento de partícula | bool | `false` |  |  |
| `p_postEulerAngles` | Publicar ángulos de Euler | bool | `false` |  |  |
| `p_postRollingResistanceMoment` | Publicar momento de resistencia al rodado | bool | `false` |  |  |
| `p_echoLevel` | Nivel de eco | int | `1` |  |  |

### Estructura

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `s_solverType` | Análisis | enum | `"dynamic"` |  | dynamic |
| `s_analysisType` | Linealidad | enum | `"linear"` |  | linear, non_linear |
| `s_elementBase` | Formulación del elemento | enum | `"SmallDisplacementElement"` |  | SmallDisplacementElement, SmallDisplacementBbarElement, SmallDisplacementMixedVolumetricStrainElement, SmallDisplacementMixedVolumetricStrainOssElement, SmallDisplacementMixedVolumetricStrainOssNonLinearElement, SmallDisplacementMixedStrainElement, TotalLagrangianElement, UpdatedLagrangianElement, TotalLagrangianMixedVolumetricStrainElement, TotalLagrangianQ1P0MixedElement, AxisymSmallDisplacementElement, AxisymTotalLagrangianElement, AxisymUpdatedLagrangianElement, SolidShellElementSprism, NonLinearTimoshenkoBeamElement, LinearTimoshenkoBeamElement, LinearTimoshenkoCurvedBeamElement, CrBeamElement, CrLinearBeamElement, LinearTrussElement, TotalLagrangianTrussElement, TrussElement, TrussLinearElement, CableElement, ShellThinElementCorotational, ShellThickElementCorotational, ShellThinElement, MITCThickShellElement, MITCThickShellCorotationalElement, CSDSG3ThickShellLinearElement, CSDSG3ThickShellCorotationalElement, MembraneElement, NodalConcentratedElement, NodalConcentratedDampedElement, LineMassElement, SurfaceMassElement, BushingElement, SpringDamperElement |
| `s_schemeType` | Esquema | enum | `"bossak"` |  | newmark, bossak |
| `s_timeIntegration` | Integración temporal | enum | `"implicit"` |  | implicit, explicit |
| `s_explicitScheme` | Esquema explícito | enum | `"central_differences"` |  | central_differences, multi_stage |
| `s_harmonicType` | Análisis armónico | enum | `"modal"` |  | modal, direct |
| `s_harmonicDamping` | Usar amortiguamiento efectivo del material | bool | `false` |  |  |
| `s_harmonicAssembleDamping` | Ensamblar matriz de amortiguamiento | bool | `false` |  |  |
| `s_convergenceCriterion` | Criterio de convergencia | enum | `"residual_criterion"` |  | residual_criterion, displacement_criterion, and_criterion, or_criterion |
| `s_residualRelTol` | Tol. rel. residual | number | `0.0001` |  |  |
| `s_residualAbsTol` | Tol. abs. residual | number | `1e-9` |  |  |
| `s_displacementRelTol` | Tol. rel. de desplazamiento | number | `0.0001` |  |  |
| `s_displacementAbsTol` | Tol. abs. de desplazamiento | number | `1e-9` |  |  |
| `s_maxIteration` | Iter. máx. | int | `10` |  |  |
| `s_lineSearch` | Búsqueda lineal | bool | `false` |  |  |
| `s_useOldStiffness` | Usar la rigidez vieja en la primera iteración | bool | `false` |  |  |
| `s_rayleighAlpha` | Rayleigh α (masa) | number | `0` |  |  |
| `s_rayleighBeta` | Rayleigh β (rigidez) | number | `0` |  |  |
| `s_eigenCount` | Número de autovalores | int | `5` |  |  |
| `s_eigenMaxIteration` | Iter. máx. | int | `1000` |  |  |
| `s_eigenTolerance` | Tolerancia | number | `0.000001` |  |  |
| `s_eigenSolver` | Solver de autovalores | enum | `"eigen_eigensystem"` |  | eigen_eigensystem, spectra_sym_g_eigs_shift, dense_eigensolver, power_iteration_eigenvalue_solver, power_iteration_highest_eigenvalue_solver |
| `s_eigenShift` | Shift σ (ω² units) | number | `1000000` |  |  |
| `s_eigenModalDecomposition` | Calcular descomposición modal | bool | `false` |  |  |
| `s_eigenNormalizeEigenvectors` | Normalizar autovectores con la matriz de masa | bool | `false` |  |  |
| `s_linearSolver` | Solver | enum | `"automatic"` |  | automatic, LinearSolversApplication.sparse_lu, cg, bicgstab, amgcl |
| `s_linearMaxIteration` | Iter. máx. | int | `200` |  |  |
| `s_linearTolerance` | Tolerancia | number | `1e-7` |  |  |
| `s_preconditioner` | Precondicionador | enum | `"none"` |  | none, diagonal, ilu, ilu0 |
| `s_echoLevel` | Nivel de eco | int | `1` |  |  |

## Condiciones

### Partículas (`p_particles`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `initialVelocity` | Velocidad inicial [m/s] | vector3 | `[0,0,0]` | m/s |  |

### Pared rígida (`p_wall`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

### Cúmulos (`p_clusters`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

### Entrada (`p_inlet`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `velocity` | Velocidad [m/s] | vector3 | `[0,-1,0]` | m/s |  |
| `radius` | Radio de partícula [m] | number | `0.05` | m |  |
| `particleCount` | Número de partículas | number | `1000` |  |  |
| `startTime` | Tiempo inicial [s] | number | `0` | s |  |
| `stopTime` | Tiempo de parada [s] | number | `1` | s |  |
| `maxRandDeviationAngle` | Ángulo máx. de desviación aleatoria [°] | number | `0` |  |  |
| `imposedMassFlow` | Flujo másico impuesto | bool | `false` |  |  |
| `distribution` | Distribución de probabilidad | enum | `"normal"` |  | normal, lognormal |
| `standardDeviation` | Desviación estándar | number | `0` |  |  |
| `denseInlet` | Entrada densa | bool | `false` |  |  |
| `rigidBodyMotion` | Movimiento de cuerpo rígido | bool | `false` |  |  |
| `clusterShape` | Inyectar cúmulos | enum | `""` |  | , singlespherecluster3D, beadcluster3D, capsulecluster3D, soybean3cluster3D, tetrahedral3D, linecluster3D, custom |
| `clusterFile` | Archivo de cúmulo (.clu) | string | `""` |  |  |

### Superficie de contacto de partículas (`contactSurface`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `youngModulus` | Módulo de Young del contacto [Pa] | number | `0` | Pa |  |
| `poissonRatio` | Coeficiente de Poisson del contacto | number | `0.3` |  |  |

### Cuerpo estructural (`s_parts`)

Lista: `list_other_processes`

### Desplazamiento (`s_displacement`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [m] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `true` |  |  |

### Rotación (`s_rotation`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [rad] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `true` |  |  |

### Presión (`s_pressure`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [Pa] | number | `0` |  |  |
| `constrained` | Fijo | bool | `true` |  |  |

### Deformación volumétrica (`s_volumetricStrain`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor | number | `0` |  |  |
| `constrained` | Fijo | bool | `true` |  |  |

### Velocidad inicial (`s_initialVelocity`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [m/s] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `false` |  |  |

### Aceleración inicial (`s_initialAcceleration`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [m/s²] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `false` |  |  |

### Velocidad angular (`s_angularVelocity`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [rad/s] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `false` |  |  |

### Aceleración angular (`s_angularAcceleration`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [rad/s²] | vector3 | `[0,0,0]` |  |  |
| `constrained` | Fijo | bool | `false` |  |  |

### Temperatura (`s_temperature`)

Lista: `structure_constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [K] | number | `293.15` |  |  |
| `constrained` | Fijo | bool | `false` |  |  |

### Muelle (`s_spring`)

Lista: `structure_loads_process_list` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `stiffness` | Rigidez [N/m] | vector3 | `[0,0,1000]` |  |  |
| `damping` | Razón de amortiguamiento | vector3 | `[0,0,0]` |  |  |
| `rotationalStiffness` | Rigidez rotacional [N·m/rad] | vector3 | `[0,0,0]` |  |  |
| `rotationalDamping` | Razón de amortiguamiento rotacional | vector3 | `[0,0,0]` |  |  |
| `partnerPart` | Parte compañera (en blanco = tierra) | smp |  |  |  |

### Masa puntual (`s_pointMass`)

Lista: `structure_loads_process_list` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `mass` | Masa por nodo [kg] | number | `1` | kg |  |
| `inertia` | Inercia rotacional [kg·m²] | number | `0` | kg·m² |  |

### Enlace rígido (`s_rigidLink`)

Lista: `structure_constraints_process_list` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `masterPart` | Parte master | smp |  |  |  |

### Simetría cíclica (`s_cyclicLink`)

Lista: `structure_constraints_process_list` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `masterPart` | Parte master | smp |  |  |  |
| `axis` | Eje de rotación | enum | `"z"` |  | x, y, z |
| `angle` | Ángulo del sector [deg] | number | `90` | ° |  |
| `tolerance` | Tolerancia de emparejamiento [m] | number | `0` | m |  |

### Carga centrífuga (`s_centrifugal`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `axis` | Eje de rotación | enum | `"z"` |  | x, y, z |
| `omega` | Velocidad angular [rad/s] | number | `0` | rad/s |  |

### Excitación de base (mesa vibradora) (`s_baseExcitation`)

Lista: `structure_loads_process_list` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `axis` | Eje de vibración | enum | `"z"` |  | x, y, z |
| `amplitude` | Amplitud | number | `0.5` |  |  |
| `amplitudeUnit` | Unidad de amplitud | enum | `"g"` |  | g, ms2 |
| `frequencyMin` | Frecuencia mín. [Hz] | number | `0` |  |  |
| `frequencyMax` | Frecuencia máx. [Hz] | number | `50` |  |  |
| `frequencyPoints` | Puntos de frecuencia | int | `51` |  |  |
| `density` | Densidad anulada [kg/m³] (0 = Properties) | number | `0` |  |  |

### Peso propio (`s_selfWeight`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [m/s²] | number | `9.81` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |

### Carga puntual (`s_pointLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |

### Momento puntual (`s_pointMoment`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N·m] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |

### Carga puntual imaginaria (`s_imaginaryPointLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |

### Carga móvil (`s_movingLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |
| `velocity` | Velocidad [m/s] | number | `1` |  |  |
| `motionDirection` | Dirección del movimiento | vector3 | `[1,0,0]` |  |  |
| `origin` | Origen [m] | vector3 | `[0,0,0]` |  |  |
| `motionType` | Tipo de movimiento | enum | `"base"` |  | base, total |

### Carga lineal (`s_lineLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N/m] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |
| `loadMode` | El módulo es | enum | `"distributed"` |  | distributed, total |

### Carga superficial (`s_surfaceLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `modulus` | Módulo [N/m²] | number | `0` |  |  |
| `direction` | Dirección | vector3 | `[0,0,-1]` |  |  |
| `loadMode` | El módulo es | enum | `"distributed"` |  | distributed, total |

### Remote force and moment (`s_remoteLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `point` | Point | vector3 | `[0,0,0]` |  |  |
| `force` | Force [N] | vector3 | `[0,0,0]` |  |  |
| `moment` | Moment [N·m] | vector3 | `[0,0,0]` |  |  |

### Bearing load (`s_bearingLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `force` | Force [N] | vector3 | `[0,0,0]` |  |  |
| `seat` | Cylinder | enum | `"hole"` |  | hole, shaft |

### Gear load (`s_gearLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `diameter` | Pitch diameter [m] | number | `0.1` |  |  |
| `torque` | Torque on the shaft [N·m] | number | `0` |  |  |
| `pressureAngle` | Pressure angle [deg] | number | `20` |  |  |
| `meshDirection` | Direction from the axis to the mesh point | vector3 | `[0,1,0]` |  |  |

### Belt load (`s_beltLoad`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `diameter` | This pulley's diameter [m] | number | `0.1` |  |  |
| `otherDiameter` | Other pulley's diameter [m] | number | `0.1` |  |  |
| `centreDistance` | Centre distance [m] | number | `0.5` |  |  |
| `towards` | Direction to the other pulley | vector3 | `[0,1,0]` |  |  |
| `tightTension` | Tight side tension [N] | number | `0` |  |  |
| `slackTension` | Slack side tension [N] | number | `0` |  |  |
| `torqueSense` | Torque sense | enum | `"positive"` |  | positive, negative |

### Presión superficial (`s_surfacePressure`)

Lista: `structure_loads_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Valor [Pa] | number | `0` |  |  |

## Leyes de material

### sphereMaterial

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `PARTICLE_DENSITY` | Densidad de partícula [kg/m³] | number | `2500` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `1000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.2` |  |  |
| `PARTICLE_SPHERICITY` | Esfericidad de partícula | number | `1` |  |  |

### clusterMaterial

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `PARTICLE_DENSITY` | Densidad de partícula [kg/m³] | number | `2500` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `1000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.2` |  |  |
| `PARTICLE_SPHERICITY` | Esfericidad de partícula | number | `1` |  |  |
| `clusterShape` | Forma del cúmulo | enum | `"beadcluster3D"` |  | singlespherecluster3D, beadcluster3D, capsulecluster3D, soybean3cluster3D, tetrahedral3D, linecluster3D, custom |
| `clusterFile` | Archivo de cúmulo (.clu) | string | `""` |  |  |
| `breakableCluster` | Cúmulo rompible | bool | `false` |  |  |

### wallMaterial

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `100000000000000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.25` |  |  |
| `COMPUTE_WEAR` | Calcular desgaste | bool | `false` |  |  |

### linear_elastic_3d

Ley constitutiva: `LinearElastic3DLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### linear_elastic_plane_strain

Ley constitutiva: `LinearElasticPlaneStrain2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### linear_elastic_plane_stress

Ley constitutiva: `LinearElasticPlaneStress2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### linear_elastic_axisym

Ley constitutiva: `LinearElasticAxisym2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### thermal_elastic_3d

Ley constitutiva: `ThermalElasticIsotropic3D`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Expansión térmica [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Temperatura de referencia [K] | number | `293.15` | K |  |

### thermal_plane_strain

Ley constitutiva: `ThermalLinearPlaneStrain`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Expansión térmica [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Temperatura de referencia [K] | number | `293.15` | K |  |

### thermal_plane_stress

Ley constitutiva: `ThermalLinearPlaneStress`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |
| `THERMAL_EXPANSION_COEFFICIENT` | Expansión térmica [1/K] | number | `0.000012` | 1/K |  |
| `REFERENCE_TEMPERATURE` | Temperatura de referencia [K] | number | `293.15` | K |  |

### beam_2d

Ley constitutiva: `BeamConstitutiveLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `AREA_EFFECTIVE_Y` | Effective shear area Y [m²] | number | `0` | m² |  |
| `CROSS_AREA` | Área de sección [m²] | number | `1` | m² |  |
| `I33` | Inercia de flexión I33 [m⁴] | number | `1` | m⁴ |  |
| `steelGrade` | Steel grade (for the steel member check) | enum | `""` |  | , S235, S275, S355, S460 |

### beam_3d

Ley constitutiva: `BeamConstitutiveLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `AREA_EFFECTIVE_Y` | Effective shear area Y [m²] | number | `0` | m² |  |
| `AREA_EFFECTIVE_Z` | Effective shear area Z [m²] | number | `0` | m² |  |
| `CROSS_AREA` | Área de sección [m²] | number | `1` | m² |  |
| `TORSIONAL_INERTIA` | Inercia torsional [m⁴] | number | `1` | m⁴ |  |
| `I22` | Inercia de flexión I22 [m⁴] | number | `1` | m⁴ |  |
| `I33` | Inercia de flexión I33 [m⁴] | number | `1` | m⁴ |  |
| `steelGrade` | Steel grade (for the steel member check) | enum | `""` |  | , S235, S275, S355, S460 |

### truss

Ley constitutiva: `TrussConstitutiveLaw`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `sectionShape` | Section | enum | `"custom"` |  | custom, rectangle, circle, pipe, ellipse, box, i, u |
| `sectionWidth` | Width b [m] | number | `0.1` | m |  |
| `sectionHeight` | Height h [m] | number | `0.1` | m |  |
| `sectionDiameter` | Outer diameter [m] | number | `0.1` | m |  |
| `sectionWall` | Wall or web thickness [m] | number | `0.005` | m |  |
| `sectionFlange` | Flange thickness [m] | number | `0.008` | m |  |
| `sectionRadius` | Root radius [m] | number | `0` | m |  |
| `CROSS_AREA` | Área de sección [m²] | number | `1` | m² |  |
| `TRUSS_PRESTRESS_PK2` | Pretensión [Pa] | number | `0` | Pa |  |

### shell

Ley constitutiva: `ReissnerMindlinShellElasticConstitutiveLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### membrane

Ley constitutiva: `LinearElasticPlaneStress2DLaw`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### laminate

Ley constitutiva: `ThicknessIntegratedCompositeConstitutiveLaw`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `plies` | Capas: grosor,ángulo,E1,E2,nu12,G12 por fila (separadas por ;) | string | `"0.001,0,135000000000,10000000000,0.3,5000000000"` |  |  |

### hyperelastic_3d

Ley constitutiva: `HyperElastic3DLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### hyperelastic_plane_strain

Ley constitutiva: `HyperElasticPlaneStrain2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### kirchhoff_3d

Ley constitutiva: `KirchhoffSaintVenant3DLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### kirchhoff_plane_strain

Ley constitutiva: `KirchhoffSaintVenantPlaneStrain2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |

### kirchhoff_plane_stress

Ley constitutiva: `KirchhoffSaintVenantPlaneStress2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### plasticity_iso_3d

Ley constitutiva: `SmallStrainIsotropicPlasticityFactory`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |

### plasticity_iso_plane_strain

Ley constitutiva: `SmallStrainIsotropicPlasticityFactory`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |

### plasticity_iso_plane_stress

Ley constitutiva: `SmallStrainIsotropicPlasticityFactory`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### plasticity_kin_3d

Ley constitutiva: `SmallStrainKinematicPlasticity3DVonMisesVonMises`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Tipo de endurecimiento cinemático | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Parámetros de endurecimiento cinemático | vector3 | `[1000000000,0,0]` |  |  |

### plasticity_kin_plane_stress

Ley constitutiva: `SmallStrainKinematicPlasticityPlaneStressVonMisesVonMises`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Tipo de endurecimiento cinemático | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Parámetros de endurecimiento cinemático | vector3 | `[1000000000,0,0]` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### plasticity_finite_iso_3d

Ley constitutiva: `FiniteStrainIsotropicPlasticity3DVonMisesVonMises`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |

### plasticity_finite_iso_plane_stress

Ley constitutiva: `FiniteStrainIsotropicPlasticityPlaneStressVonMisesVonMises`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### plasticity_finite_kin_3d

Ley constitutiva: `FiniteStrainKinematicPlasticity3DVonMisesVonMises`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Tipo de endurecimiento cinemático | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Parámetros de endurecimiento cinemático | vector3 | `[1000000000,0,0]` |  |  |

### plasticity_finite_kin_plane_stress

Ley constitutiva: `FiniteStrainKinematicPlasticityPlaneStressVonMisesVonMises`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `MAXIMUM_STRESS_POSITION` | Posición de la tensión pico | number | `0.3` |  |  |
| `MAXIMUM_STRESS` | Tensión pico [Pa] | number | `2000000` | Pa |  |
| `KINEMATIC_HARDENING_TYPE` | Tipo de endurecimiento cinemático | int | `0` |  |  |
| `KINEMATIC_PLASTICITY_PARAMETERS` | Parámetros de endurecimiento cinemático | vector3 | `[1000000000,0,0]` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### plasticity_j2_3d

Ley constitutiva: `SmallStrainJ2Plasticity3DLaw`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `5500000` | Pa |  |
| `ISOTROPIC_HARDENING_MODULUS` | Módulo de endurecimiento lineal [Pa] | number | `0.12924` | Pa |  |
| `EXPONENTIAL_SATURATION_YIELD_STRESS` | Tensión de saturación [Pa] (0: ninguna) | number | `0` | Pa |  |
| `HARDENING_EXPONENT` | Exponente de saturación | number | `1` |  |  |

### plasticity_j2_plane_strain

Ley constitutiva: `SmallStrainJ2PlasticityPlaneStrain2DLaw`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `5500000` | Pa |  |
| `ISOTROPIC_HARDENING_MODULUS` | Módulo de endurecimiento lineal [Pa] | number | `0.12924` | Pa |  |
| `EXPONENTIAL_SATURATION_YIELD_STRESS` | Tensión de saturación [Pa] (0: ninguna) | number | `0` | Pa |  |
| `HARDENING_EXPONENT` | Exponente de saturación | number | `1` |  |  |

### damage_iso_3d

Ley constitutiva: `SmallStrainIsotropicDamage3DVonMises`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Tipo de ablandamiento | int | `0` |  |  |

### damage_iso_plane_strain

Ley constitutiva: `SmallStrainIsotropicDamagePlaneStrainVonMises`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Tipo de ablandamiento | int | `0` |  |  |

### damage_iso_plane_stress

Ley constitutiva: `SmallStrainIsotropicDamagePlaneStressVonMises`, 2D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `SOFTENING_TYPE` | Tipo de ablandamiento | int | `0` |  |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |

### damage_plastic_3d

Ley constitutiva: `AssociativePlasticDamageModel3DVonMises`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `YIELD_STRESS` | Tensión de fluencia [Pa] | number | `1000000` | Pa |  |
| `FRACTURE_ENERGY` | Energía de fractura [J/m²] | number | `100` | J/m² |  |
| `HARDENING_CURVE` | Curva de endurecimiento | int | `0` |  |  |
| `PLASTIC_DAMAGE_PROPORTION` | Parte de daño (0 a 1) | number | `0.5` |  |  |

### viscous_maxwell_3d

Ley constitutiva: `ViscousGeneralizedMaxwell3D`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `VISCOUS_PARAMETER` | Parámetro viscoso | number | `0.15` |  |  |
| `DELAY_TIME` | Tiempo de retardo [s] | number | `100` | s |  |

### viscous_kelvin_3d

Ley constitutiva: `ViscousGeneralizedKelvin3D`, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `YOUNG_MODULUS` | Módulo de Young [Pa] | number | `210000000000` | Pa |  |
| `POISSON_RATIO` | Coeficiente de Poisson | number | `0.29` |  |  |
| `DELAY_TIME` | Tiempo de retardo [s] | number | `1` | s |  |

### point_mass

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `NODAL_MASS` | Masa puntual [kg] | number | `1` | kg |  |
| `NODAL_INERTIA` | Inercia rotacional [kg·m²] | vector3 |  | kg·m² |  |
| `NODAL_DISPLACEMENT_STIFFNESS` | Rigidez del muelle [N/m] | vector3 |  | N/m |  |
| `NODAL_DAMPING_RATIO` | Coeficiente de amortiguador [N·s/m] | vector3 |  | N·s/m |  |

### spring

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `NODAL_DISPLACEMENT_STIFFNESS` | Rigidez traslacional [N/m] | vector3 |  | N/m |  |
| `NODAL_ROTATIONAL_STIFFNESS` | Rigidez rotacional [N·m/rad] | vector3 |  | N·m/rad |  |
| `NODAL_DAMPING_RATIO` | Amortiguador traslacional [N·s/m] | vector3 |  | N·s/m |  |
| `NODAL_ROTATIONAL_DAMPING_RATIO` | Amortiguador rotacional [N·m·s/rad] | vector3 |  | N·m·s/rad |  |

### bushing

Ley constitutiva: —, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `NODAL_DISPLACEMENT_STIFFNESS` | Rigidez traslacional [N/m] | vector3 |  | N/m |  |
| `NODAL_ROTATIONAL_STIFFNESS` | Rigidez rotacional [N·m/rad] | vector3 |  | N·m/rad |  |

### line_mass

Ley constitutiva: —, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `CROSS_AREA` | Área de sección [m²] | number | `1` | m² |  |

### surface_mass

Ley constitutiva: —, 3D solo

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `DENSITY` | Densidad [kg/m³] | number | `7850` | kg/m³ |  |
| `THICKNESS` | Grosor [m] | number | `1` | m |  |
<!-- END GENERATED: problemtype-demStructure -->
