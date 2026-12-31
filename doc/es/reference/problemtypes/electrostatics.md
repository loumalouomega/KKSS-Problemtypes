# Tipo de problema: Electrostatics

> Esta página es una traducción al español de la [versión en inglés](/reference/problemtypes/electrostatics). El texto en inglés es la fuente de registro.

Generado desde la `ProblemtypeDeclaration` incorporada; ejecute `npm run docs:reference` tras cambiarla.

<!-- BEGIN GENERATED: problemtype-electrostatics -->
**Electrostática** (`electrostatics`) — Campo eléctrico, carga y capacidad entre electrodos (ConvectionDiffusionApplication)

- Etapa de análisis: `KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis`
- Model part raíz: `ElectricModelPart`
- Archivo de materiales: `ElectrostaticMaterials.json`
- Tamaños de dominio: 2, 3

## Secciones

### Datos del problema

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `capacitances` | Capacidad entre electrodos | bool | `true` |  |  |
| `linearSolver` | Solver | enum | `"automatic"` |  | automatic, LinearSolversApplication.sparse_lu, cg, bicgstab |
| `linearMaxIteration` | Iter. máx. | int | `200` |  |  |
| `linearTolerance` | Tolerancia | number | `1e-7` |  |  |
| `preconditioner` | Precondicionador | enum | `"none"` |  | none, diagonal, ilu, ilu0 |
| `echoLevel` | Nivel de eco | int | `0` |  |  |

## Condiciones

### Cuerpo aislante (`parts`)

Lista: `list_other_processes`

### Electrodo (`electrode`)

Lista: `constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `voltage` | Tensión [V] | number | `0` | V |  |

### Carga superficial (`surfaceCharge`)

Lista: `constraints_process_list`

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Densidad de carga [C/m²] | number | `0` | C/m² |  |

### Carga volumétrica (`bodyCharge`)

Lista: `list_other_processes` — marca un SubModelPart, no emite ningún proceso

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `value` | Densidad de carga [C/m³] | number | `0` | C/m³ |  |

## Leyes de material

### dielectric

Ley constitutiva: —

| Campo | Etiqueta | Tipo | Predeterminado | Unidad | Elecciones |
| --- | --- | --- | --- | --- | --- |
| `RELATIVE_PERMITTIVITY` | Permitividad relativa | number | `1` |  |  |
<!-- END GENERATED: problemtype-electrostatics -->
