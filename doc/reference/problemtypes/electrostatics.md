# Problemtype: Electrostatics

Generated from the built-in `ProblemtypeDeclaration`; run `npm run docs:reference` after changing it.

<!-- BEGIN GENERATED: problemtype-electrostatics -->
**Electrostatics** (`electrostatics`) — Electric field, charge and capacitance between electrodes (ConvectionDiffusionApplication)

- Analysis stage: `KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis`
- Root model part: `ElectricModelPart`
- Materials file: `ElectrostaticMaterials.json`
- Domain sizes: 2, 3

## Sections

### Problem data

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `capacitances` | Capacitance between electrodes | bool | `true` |  |  |
| `linearSolver` | Solver | enum | `"automatic"` |  | automatic, LinearSolversApplication.sparse_lu, cg, bicgstab |
| `linearMaxIteration` | Max iterations | int | `200` |  |  |
| `linearTolerance` | Tolerance | number | `1e-7` |  |  |
| `preconditioner` | Preconditioner | enum | `"none"` |  | none, diagonal, ilu, ilu0 |
| `echoLevel` | Echo level | int | `0` |  |  |

## Conditions

### Insulating body (`parts`)

List: `list_other_processes`

### Electrode (`electrode`)

List: `constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `voltage` | Voltage [V] | number | `0` | V |  |

### Surface charge (`surfaceCharge`)

List: `constraints_process_list`

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Charge density [C/m²] | number | `0` | C/m² |  |

### Body charge (`bodyCharge`)

List: `list_other_processes` — marks a SubModelPart, emits no process

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `value` | Charge density [C/m³] | number | `0` | C/m³ |  |

## Material laws

### dielectric

Constitutive law: —

| Field | Label | Type | Default | Unit | Choices |
| --- | --- | --- | --- | --- | --- |
| `RELATIVE_PERMITTIVITY` | Relative permittivity | number | `1` |  |  |
<!-- END GENERATED: problemtype-electrostatics -->
