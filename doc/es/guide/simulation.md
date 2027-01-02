# Ejecutar simulaciones Kratos

> Esta página es una traducción al español de la [versión en inglés](/guide/simulation).

La sección **Problemtype** de la barra lateral convierte cualquier vista previa de malla en un constructor de casos: elija un tipo de problema de física, rellene los ajustes del solver, asigne condiciones de frontera y materiales a SubModelParts, y la extensión genera todo lo que una corrida de [Kratos Multiphysics](https://github.com/KratosMultiphysics/Kratos) necesita —luego lo lanza en un terminal integrado—. La malla no necesita ser un `.mdpa`: una malla en cualquier otro formato se convierte a una malla de caso `<name>_case.mdpa` al generar, ya que el solver lee `.mdpa`.

![La sección Problemtype: el tipo de problema Structural seleccionado, el formulario Problem data, asignaciones de condiciones (Body/Parts, un Displacement fijo, Self weight, una Surface pressure) y un material LinearElastic3DLaw vinculado a SubModelParts de la malla previsualizada, con las acciones Generate / Run / Open results debajo](https://raw.githubusercontent.com/loumalouomega/VSCode-MDPA-Preview/master/images/problemtype.png)

## Qué se genera

Hacer clic en **Generate case files** escribe tres archivos junto a la malla:

| Archivo | Contenido |
|---|---|
| `ProjectParameters.json` | El documento completo de parámetros Kratos: `analysis_stage`, `problem_data`, `solver_settings` (apuntando a su mdpa), `processes` (sus asignaciones de condiciones) y `output_processes` |
| `<Problemtype>Materials.json` | Una entrada `properties` por asignación de material (`model_part_name`, ley constitutiva, variables) |
| `MainKratos.py` | El lanzador genérico: lee el JSON, importa el módulo `analysis_stage` y ejecuta la simulación |

La salida siempre se configura a través del [`vtk_output_process`](https://github.com/KratosMultiphysics/Kratos/blob/master/kratos/python_scripts/vtk_output_process.py) de Kratos, así que los resultados aterrizan en una carpeta `vtk_output/` que esta extensión puede previsualizar directamente —incluida la [reproducción de series temporales](./timeline) que se extiende en vivo mientras el solver sigue escribiendo pasos—.

Sus elecciones de formulario se autoguardan a `<name>.kratoscase.json` junto al mdpa y se restauran la próxima vez que abra la vista previa. El archivo es JSON simple —confírmelo a control de versiones para compartir la preparación del caso—.

## Configurar la ubicación de Kratos

Abra **Settings → Extensions → Kratos MDPA Preview** (o busque `kratos.` en ajustes):

| Ajuste | Significado |
|---|---|
| `kratos.pythonPath` | Ejecutable de Python usado para ejecutar casos. Vacío = `python3` (`python` en Windows) |
| `kratos.installPath` | Raíz de una build de Kratos **compilada** (la carpeta que contiene `KratosMultiphysics/` y `libs/`, o un checkout fuente — véase abajo). Déjelo vacío para un Kratos instalado con pip |
| `kratos.extraEnv` | Variables de entorno extra para el terminal de ejecución, p. ej. `{"OMP_NUM_THREADS": "4"}` |
| `kratos.problemtypes.extraPaths` | Directorios escaneados en busca de [tipos de problema de usuario](/guide/problemtype-authoring) (en inglés) (predeterminado `.kratos/problemtypes`) |

Dos preparaciones comunes:

- **Kratos instalado con pip** (recomendado): `pip install KratosMultiphysics-all` en cualquier Python, apunte `kratos.pythonPath` a ese intérprete, deje `kratos.installPath` vacío.
- **Kratos compilado a medida**: ejecute **Kratos Case: Select Kratos Installation Folder…** desde la Paleta de comandos y elija o bien la raíz de instalación (el directorio que retiene `KratosMultiphysics/` y `libs/`) o su **checkout fuente** de Kratos —una build en árbol bajo `bin/Release` (o `RelWithDebInfo`/`Debug`/`FullDebug`) se detecta automáticamente—. El comando valida la disposición y escribe `kratos.installPath` (ajustes del espacio de trabajo cuando un espacio está abierto). El terminal de ejecución recibe entonces `PYTHONPATH` más la ruta de bibliotecas compartidas de la plataforma (`LD_LIBRARY_PATH` en Linux, `DYLD_LIBRARY_PATH` en macOS, `PATH` en Windows). Note que la System Integrity Protection de macOS despoja las variables `DYLD_*` para binarios protegidos —una instalación pip evita el problema por completo—.

### Varios cálculos a la vez

En Linux, cada cálculo fija `GOMP_SPINCOUNT` en `1000`. Los hilos sin trabajo se duermen entonces pronto, en vez de mantener ocupado el procesador. Sin este valor, dos cálculos a la vez se frenan entre sí: dos casos pequeños en cuatro núcleos tardaban 23 s cada uno, y con él tardan 3,2 s. Un cálculo solo mantiene su velocidad.

Para decidirlo usted, ponga `GOMP_SPINCOUNT` u `OMP_WAIT_POLICY` en `kratos.extraEnv` o en el entorno desde el que arranca VS Code o KKSS. En ese caso no se fija nada.

## Comprobar la configuración del solver instalado

Usa `case_validate` con `checkInstall: true` y el ejecutable de Python de la instalación de destino. La comprobación lee el documento principal y los archivos de solver complementarios declarados, incluidos los ajustes adicionales, sin iniciar el cálculo. Por ejemplo, para `solver_settings.max_iteraton` sugiere `max_iteration` si el solver publica esa clave.

Los avisos `solver-default` de `findings` no bloquean la generación. En `install.defaults`, `checked` enumera las secciones comprobadas y `different` las rutas con valores distintos de los predeterminados. Las rutas de `unchecked` quedan **sin comprobar**, también cuando Python o Kratos no están disponibles.

El panel del caso hace la misma comprobación cuando **Additional solver settings** contiene algo, y muestra sus avisos en **Preflight** antes de ejecutar el caso.

Se comprueban las claves directas de los solvers en serie, también los de contacto y los acoplados, de cada solver dentro de uno acoplado, del coordinador de CoSimulation con sus predictores, aceleradores, criterios de convergencia, operadores de transferencia y participantes, y de los procesos. Por ejemplo, la ruta `ProjectParametersCFD.json.solver_settings.fluid_solver_settings.echo_level` identifica al participante de fluido. Los tipos JSON se comparan cuando la clase publica sus valores predeterminados. La mayoría de los procesos los guarda en su constructor: se leen del código instalado, que nunca se ejecuta, y solo se comprueban sus claves. Quedan fuera los procesos compilados, los solvers MPI, las opciones más profundas y el contenido de las listas. La ausencia de avisos no garantiza que el caso se pueda ejecutar.

## Construir un caso

1. Abra la malla en su vista previa (`.mdpa` o cualquier otro formato de malla) y expanda la sección **Problemtype**.
2. Elija un tipo de problema del desplegable, agrupado por familia (véase [Tipos de problema incorporados](#built-in-problemtypes)).
3. Rellene las tarjetas del solver: la sección **Problem data** se divide en grupos colapsables (Time, Formulation, Solver, Convergence, Parallelism…), las opciones avanzadas se pliegan bajo *Advanced*, y una tarjeta conserva su estado abierto/cerrado mientras edita.
4. Bajo **Conditions**, elija una condición y un SubModelPart y pulse **+**:
   - Asigne la pseudocondición **Body / Parts** a su(s) SubModelPart(s) de dominio —marca el dominio de cálculo y no emite ningún proceso—.
   - Asigne conditions de frontera (desplazamiento, entrada, temperatura…) y cargas a SubModelParts de frontera. Cada asignación muestra sus campos de parámetro en línea; **×** la elimina.
5. Bajo **Materials**, asigne una ley constitutiva a cada SubModelPart Parts y ajuste sus variables —o elija un **material preset** y deje que rellene la fila (véase abajo)—.

El panel sigue el orden del árbol de datos de GiD, con un separador y un icono por etapa: encabezado (tipo de problema, descripción, chips de resumen), **Parts**, **Materials**, **Initial conditions**, **Boundary conditions**, **Loads**, las tarjetas de solución, **Additional settings** (último de la etapa de solución), **Output (VTK)** y las acciones **Generate / Run / Results**. Las condiciones se listan bajo su rama con un conteo, y el selector de condiciones las ofrece agrupadas del mismo modo.

## Parámetros y expresiones del caso

La tarjeta **Parameters** guarda valores nombrados en filas `name = expression` (por ejemplo `L = 2[m]`) con una vista previa en vivo del valor resuelto y su dimensión, y los persiste en la tabla `parameters` del archivo del caso. Cualquier campo numérico acepta una expresión sobre esos nombres (`L/2`) o un valor con unidad (`10[mm]`, `20[degC]`), incluido cada componente de un campo vectorial; un número simple sigue guardándose y restaurándose como número, y un nombre o dimensión incorrectos se informan en el campo. Los campos numéricos son entradas de texto sin flechas de incremento (se pide un teclado decimal en dispositivos táctiles), para que unidades, parámetros y expresiones quepan en el mismo control.

## Tipos de problema incorporados

Los incorporados siguen a [GiDInterface](https://github.com/KratosMultiphysics/GiDInterface) (base `36c552f`, véase [Sincronización con GiDInterface](./gidinterface-sync)).

| Familia | Tipos de problema |
|---|---|
| Sólidos y estructuras | **Structural Mechanics** — formulaciones de pequeño/grande desplazamiento, mixta, lámina, viga, cercha y cable; análisis estático, dinámico (Newmark/Bossak) y de autovalores; contacto de mortero y mesh tying (véase [Contacto](./contact)) |
| Partículas | **DEM (particles)** — esferas/círculos sembrados, paredes rígidas, inyectores de partículas y cúmulos preubicados; **MPM (material point)** — archivos divididos cuerpo/retícula, deslizamiento/cargas de partícula, fronteras de acoplamiento y de partícula, axisimétrico/UP y leyes lineal, hiperelástica, fluido, Mohr-Coulomb y Cam-Clay |
| Fluidos | **Fluid Dynamics** (QSVMS/DVMS/FIC/VMS heredado/débilmente compresible/axisimétrico/P2-P1 monolítico, Stokes y paso fraccionario; ley de pared, fronteras periódicas, fluidos no newtonianos Bingham y Herschel-Bulkley; monitores de fuerza, coeficientes aerodinámicos, coeficiente de presión e y+), **Compressible Fluid**, **Embedded Fluid**, **Turbulent Flow (RANS)** (k-epsilon, k-omega o k-omega SST con la función de pared), **Two Fluids** (una interfaz level set entre dos fluidos), **Free Surface** (level set basado en aristas), **Potential Flow**, **Shallow Water** (tres solvers) |
| Térmico | **Convection-Diffusion** |
| Eléctrico | **Electrostatics** — campo, carga y capacidad entre electrodos (véase [Electrostática](#electrostatica)); **Resistive (Joule) heating** — temperatura de conductores que llevan corriente continua (véase [Calentamiento resistivo](#calentamiento-resistivo)) |
| Física acoplada | **Buoyancy** (convección natural de Boussinesq), **Conjugate Heat Transfer** (fluido + sólido), **Thermo-Mechanical** (acoplamiento bidireccional conducción ⇄ deformación térmica sobre una malla compartida), **Fluid-Structure Interaction** (Dirichlet-Neumann particionado sobre una malla ALE), **Generic Coupling (CoSimulation)** (acoplamiento débil o fuerte de los solvers de fluido y estructural, ALE opcional), **Particles on a structure (DEM)** (véase [Partículas sobre una estructura](#particulas-sobre-una-estructura)) — véase [Simulaciones acopladas](./coupled-simulations) |
| Modelos de orden reducido | **ROM · Structural Mechanics**, **ROM · Convection-diffusion**, **ROM · Fluid Dynamics**, **ROM · Potential Flow** (el `RomManager` de RomApplication: base POD y HROM sobre un espacio de parámetros muestreado) — véase [Modelos de orden reducido](./reduced-order-models) |
| Optimización | **Structural Optimization** (OptimizationApplication: controles de material, grosor de lámina, forma por vertex morphing y topología SIMP; algoritmos de gradiente y proyección) — véase [Optimización estructural](./optimization) |
| Flujo de trabajo | Editor de nodos **Flowgraph** |

### Tipos de problema acoplados

Un tipo de problema acoplado tiene varios **domains** (por ejemplo *Fluid* y *Structure*). Cada dominio tiene su propia condición Parts, conditions, materiales y malla: Generate escribe un `ProjectParameters.json` más `<name>_Fluid.mdpa`, `<name>_Structural.mdpa`… cortados desde la malla que tiene abierta por los SubModelParts asignados a cada dominio, y un archivo de materiales por dominio. La interfaz entre las físicas se marca con una condición *interface* en cada lado (FSI: *FSI fluid interface* / *FSI structure interface*; Conjugate Heat Transfer: *Fluid thermal interface* / *Solid thermal interface*); Generate rechaza un caso al que le falten las partes de un dominio o cualquiera mitad de interfaz, nombrando qué corregir, y no escribe nada. Para FSI y CoSimulation los lados de interfaz deben también emparejarse uno a uno, portar celdas de frontera de la dimensión correcta y solaparse en el espacio; [Simulaciones acopladas](./coupled-simulations) lista cada comprobación, las opciones de CoSimulation y cómo las iteraciones de acoplamiento llegan al historial de convergencia. Thermo-Mechanical es la excepción: ambos dominios leen la única malla del caso compartida (el solver la clona en el model part térmico con nodos compartidos), no hay marcado de interfaz, y Generate rechaza por nombre una ley estructural no térmica porque desacoplaría silenciosamente la deformación térmica.

::: warning Cobertura de verificación con solver
Los arneses de fluido, estructural, térmico, contacto, FSI/CoSimulation acoplados, optimización/ROM, DEM/MPM y de flujos GiD ejecutan casos generados contra instalaciones reales de Kratos (`scripts/verify-*.mjs`, resumidos en las secciones de verificación de abajo y en `CHANGELOG.md`). Cada driver generado comprueba que las aplicaciones Kratos que el caso necesita pueden importarse antes de iniciar, y **Run** pregunta primero al Python configurado, rechazando con las aplicaciones faltantes nombradas; `case_validate` con `checkInstall: true` las informa antes de generar. Las apps Dam, GeoMechanics, PFEM y Stent de GiD no se proporcionan.
:::

## Presets de material

Un material preset es un **conjunto de valores de parámetro con una fuente**, no una ley constitutiva. La ley aún decide qué variables existen y en qué unidades; el preset suministra los números y dice de dónde vinieron, a qué condiciones de referencia.

El formulario Materials porta un **catálogo buscable**, filtrado a la ley constitutiva de la fila que está agregando. Alrededor de sesenta y cinco filas se distribuyen con la extensión, cada una con sus unidades, condiciones de referencia y una cita:

| Familia | Ajusta | Filas |
|---|---|---|
| Fluidos | `Newtonian3DLaw` / `2DLaw` | agua a 20/40/60/80 °C, agua de mar, glicerol, etanol, mercurio, aire seco a 0/20/40 °C |
| Sólidos estructurales | `LinearElastic3DLaw`, deformación plana, tensión plana | acero estructural, acero de refuerzo y acero inoxidable (Eurocódigos), fundición dúctil, aluminio (EN 1999, 6061-T6, 7075-T6, 2024-T3), Ti-6Al-4V, Inconel 718, cobre, magnesio AZ31B, hormigón C25/30 · C30/37 · C40/50, madera blanda C24 y madera laminada GL24h, vidrio sodo-cálcico, PMMA |
| Térmico | material de convección-difusión | agua, aire, aluminio, cobre, hierro, acero al carbono e inoxidable, titanio, níquel, latón, hormigón, vidrio |
| Rugosidad | Manning de aguas someras | acabados de hormigón, tierra excavada, corrientes naturales, hierba y cultivos de llanura aluvial (Chow, *Open-Channel Hydraulics*) |
| Predeterminados GiD de Kratos | todos los anteriores | los materiales que ofrece la [interfaz GiD de Kratos](https://github.com/KratosMultiphysics/GiDInterface) (acero, aluminio, hormigón de presa y suelo, arena, agua, aire, oro, hierba…), para casos que migran desde GiD |

Las filas estructurales se citan como las imprime su fuente (`E = 210 GPa`) y se convierten a Pa de la ley al aplicar. Una fila estructural porta **densidad, módulo de Young y coeficiente de Poisson solo**: el grosor de una ley plana pertenece al modelo y se deja en paz, y el límite elástico, el endurecimiento o la expansión térmica no son parte de una ley lineal-elástica, así que no se portan. Dos advertencias están escritas en las propias filas: la madera es ortotrópica y se ofrece solo como aproximación *isotrópica*, y los predeterminados GiD son los números tutorial del equipo de Kratos, no valores de manual (el acero ahí es 206,9 GPa, contra 210 GPa en EN 1993-1-1). Dos filas GiD se dejan fuera deliberadamente —goma, cuyo coeficiente de Poisson de 0,5 es singular para una ley lineal-elástica, y las entradas «Dirt»/«Sand» de GeoMechanics, que son copias de acero y aluminio—.

Elija un preset, elija una ley y un SubModelPart, y pulse **+**. Las filas de agua y aire a 20 °C citan viscosidad *cinemática* en lugar de dinámica, así que la extensión deriva **μ = ρ·ν** —la línea de estado muestra la multiplicación, y la fila de material se lee luego con el nombre, la fuente y las condiciones de referencia del preset—. Esto ocurre **exactamente una vez por aplicación**: aplicar el mismo preset de nuevo reemplaza el valor en lugar de componerlo, y un preset que cita μ directamente se usa tal como viene.

- **Un preset nombra las leyes que ajusta.** Se rechaza —no se aplica parcialmente— en una ley que no declara, así que una densidad de fluido nunca puede rellenar a medias un material estructural.
- **Las unidades convierten, o el preset no aplica.** `g/cm³`, `kg/L`, `cP`, `mPa·s`, `cSt`, `mm²/s`, `GPa`, `MPa`, `psi`, `mm` y más se reconocen en ambas direcciones. Un par que no es la misma cantidad física (una densidad en un campo de viscosidad) se rechaza con un motivo en lugar de dejarse pasar, y un valor cuya unidad no puede establecerse en ningún lado se acepta solo como coincidencia exacta.
- **Sus propias filas** viven como JSON en el espacio de trabajo —`.kratos/materials/*.json` por defecto, o donde apunte `kratos.materials.extraPaths`—. Un archivo retiene un preset o `{"version": 1, "presets": [ … ]}`. **import presets…** copia un archivo dentro; **save as preset** en una fila de material escribe uno desde los valores en pantalla; y una fila puede exportarse para compartir. Un archivo que no puede leerse se informa en el formulario en lugar de ignorarse silenciosamente, y una fila sin `source` se rechaza —una entrada de catálogo que no puede citar nada no es una entrada—.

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

- **Cada caso conserva una instantánea.** Aplicar un preset copia los valores resueltos más la fuente, versión y condiciones de referencia en `<mesh>.kratoscase.json`. Editar el material después cambia el caso, nunca la instantánea; editar o eliminar el archivo de biblioteca nunca reescribe un caso que ya lo usó. Cuando la fila de biblioteca ha cambiado desde entonces, el material dice qué variables difieren y ofrece una **re-apply** explícita —nunca ocurre sola—. `Save problem…` y el MCP `problem_pack` portan la instantánea con el caso, para que un problema compartido llegue con su procedencia intacta.
- **Un material que no puede significar nada no generará.** Una ley no declarada, un preset emparejado con una ley que no ajusta, y una densidad, viscosidad o módulo de Young no positivos se informan en la fila y los rechaza **Generate** (y `case_validate` headless), en lugar de escribirse para que Kratos falle sobre ellos. Un coeficiente de Poisson físicamente imposible permanece una advertencia.

6. Bajo **Output (VTK)**, elija el formato de archivo, la cadencia de salida y las variables nodales a escribir. Un caso estructural con pares de contacto ofrece los resultados de mortero (`AUGMENTED_NORMAL_CONTACT_PRESSURE`, `WEIGHTED_GAP`, …) como adiciones de un clic a la lista nodal (véase [Contacto](./contact)).
7. Si el solver necesita un ajuste que el formulario no ofrece, abra **Additional settings** —la última tarjeta de la etapa Solution— y escriba un objeto JSON para el documento al que pertenece (véase [Additional settings](#additional-settings)).
8. **Generate case files** —el `ProjectParameters.json` generado se abre para inspección—. Las advertencias (p. ej. una asignación que referencia un SubModelPart que ya no existe) aparecen como notificaciones.

**Preflight.** Bajo los botones Run, una tarjeta **Preflight** re-comprueba el caso mientras lo edita o mientras la malla cambia. Una corrida en seco de Generate suministra sus errores (así que un caso sin error genera), y encima lista, lo más severo primero:

- **Errors**: un SubModelPart que no está en la malla, una condición que el tipo de problema no declara, y todo lo que Generate rechaza (valores de material inutilizables, mal paso temporal, una interfaz de dominio acoplado faltante, un par u opción de contacto inutilizable).
- **Warnings**: una parte de cálculo sin material, un material que se sienta fuera de las partes de cálculo, un SubModelPart asignado que está vacío o no tiene ninguna de las entidades sobre las que actúa su condición, ids de Properties que la malla no define, y problemas de calidad de toda la malla (métricas de banda mala, caras de superficie devanadas inconsistentemente o de área cero).
- **Notes**: SubModelParts vacíos o sin uso, nodos aislados, Properties definidas-pero-sin-uso.

Una fila que nombra un SubModelPart es clicable y encuadra esa parte en la ventana gráfica. Las comprobaciones de calidad se omiten por encima de 50 000 celdas en la barra lateral (el panel Quality aún da el informe completo). Headless, `case_validate` devuelve los mismos hallazgos.

Una advertencia `condition-shared-nodes` (dos condiciones fijando la misma variable en nodos compartidos) también marca las dos tarjetas de asignación mismas: cada insignia nombra la otra condición y SubModelPart, las posiciones de ambos procesos en la lista de procesos generada, cuál gana (o que ambas fijan el mismo valor) y cuántos nodos comparten. Hacer clic en una insignia selecciona todos los nodos compartidos en la ventana gráfica. Las insignias se dibujan desde los datos del hallazgo tras renderizar las tarjetas, así que nunca interrumpen una edición, y el próximo informe tras corregir o eliminar una asignación las borra.

## Additional settings

La tarjeta **Additional settings**, colapsada al final de la etapa Solution, retiene una caja JSON cruda por documento del solver que el tipo de problema escribe: `ProjectParameters.json` para un tipo de problema de una sola física, y una caja por cada documento participante de uno acoplado (CoSimulation: `ProjectParametersCoSim.json`, `ProjectParametersCFD.json`, `ProjectParametersCSM.json`). Existe para lo que el formulario no declara —una opción de fábrica de solver lineal, un proceso que una versión más nueva de Kratos agregó, una bandera que el escritor GiD omite—.

- **El parche se fusiona al final.** Se aplica tras el formulario, las condiciones, los materiales, los ajustes de salida y cada hook del tipo de problema, con reglas de [JSON Merge Patch RFC 7386](https://www.rfc-editor.org/rfc/rfc7386): los objetos se fusionan clave por clave, un arreglo o escalar reemplaza lo que había, y `null` elimina una clave. Los archivos de materiales y el driver generado nunca se tocan.
- **El texto es el caso.** Un valor a medio escribir se guarda tal como se escribió en `<name>.kratoscase.json`, así que reabrir el caso muestra exactamente lo que se escribió. Una caja vacía no es una entrada: Generate produce un documento byte-idéntico a un caso sin la tarjeta, afirmado para cada incorporado.
- **Una caja mala rechaza Generate.** JSON inválido, un valor que no es un objeto, o las claves `__proto__`, `constructor` y `prototype` se informan en la caja con su línea y columna, y Generate no escribe nada hasta corregirlo. Una entrada que nombra un documento que el tipo de problema no escribe se rechaza con los nombres válidos listados.
- **Preflight lista lo que cambia el parche.** Cada ruta agregada es una fila de información (`Additional settings add \`solver_settings.echo_level\` = 0 to \`ProjectParameters.json\``); una ruta que el formulario ya escribe —incluida una que el parche elimina— es una advertencia, porque el parche gana. La fila nombra la ruta del documento, no el campo de la barra lateral, ya que el generador no conserva ningún mapa ruta-a-campo. `case_validate` devuelve las mismas rutas anuladas como `overrides`, una por documento y ruta con su acción `set`/`remove`.
- **Las aplicaciones se comprueban tras la fusión.** El escaneo de aplicaciones requeridas lee los documentos parcheados, así que un solver lineal o proceso que el parche nombra se comprueba por importación como uno que el formulario escribe. Una clave que Kratos mismo rechaza es el error del solver en tiempo de ejecución, no de Generate.
- **El parche es evidencia.** Es parte del estado del caso, así que `kkss-preparation-v1.json` lo registra bajo `settings` (y su hash en `settingsRevision`), `effectiveParameters` retiene el documento primario fusionado, y `case_compare` informa un parche cambiado como una diferencia de ajuste bajo `additionalSettings.<document>`.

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

Un tipo de problema acoplado declara sus documentos con `solverDocuments` (véase [Autorar tipos de problema](/guide/problemtype-authoring#coupled-problemtypes-domains) (en inglés)); un caso que nombra cualquier otro documento se rechaza en lugar de ignorarse silenciosamente.

## Tablas de materiales: graficar, arrastrar para editar, previsualizar

Una variable de ley que contiene una tabla (el texto `T,mu; …` de la viscosidad dependiente de la temperatura) se edita como una retícula **y** como un gráfico debajo de ella, con las propias variables de la tabla en los ejes. Ambas son una tabla: escribir en la retícula mueve los puntos, y arrastrar un punto reescribe la retícula y el caso guardado.

- **Arrastre** un punto para moverlo. La columna de entrada debe aumentar (Kratos interpola la tabla en orden), así que un punto se detiene antes de sus vecinos; la salida es libre. Los ejes se retienen quietos mientras arrastra y se reajustan cuando suelta.
- **Teclado**: tabule hasta un punto, luego las flechas lo desplazan (Shift para diez veces el paso) y **Delete** lo elimina. La lectura bajo el gráfico nombra los valores.
- **Doble clic** en espacio vacío dentro del gráfico para agregar un punto en esa posición, en orden de entrada. Un segundo punto en una entrada que ya tiene uno se rechaza, porque una tabla no puede dar dos salidas para una entrada.
- Una fila que no analiza permanece en la retícula, marcada, pero no se dibuja; con menos de dos filas dibujables el gráfico muestra una pista en lugar de un marco vacío. Los valores escritos de vuelta se redondean a seis cifras significativas para que un arrastre deje texto prolijo.

**Preview tables** (en el formulario Materials, cuando un material tiene una tabla) grafica cada tabla del caso en pantalla en el espacio de trabajo Scientific plots, antes de generar nada —zoom, hover y exportación PNG/CSV incluidos—. El comando **Kratos MDPA: Preview Material Tables** hace lo mismo para cualquier archivo JSON de materiales Kratos: ejecútelo desde la paleta sobre el archivo abierto (o elija uno), o haga clic derecho en un archivo `*material*.json` en el Explorador o editor. Las tablas que comparten una variable de entrada y una de salida comparten un gráfico, una línea por tabla; un archivo con varios pares de variables abre un gráfico cada uno (pregunta cuál cuando hay más de cuatro). Una tabla o fila mal formada se omite con una nota y nunca detiene a las demás, una tabla cuyas entradas no aumentan se dibuja tal como está y se marca, y no se afirma ninguna unidad porque un archivo de materiales no declara ninguna.

## Valores dependientes del tiempo: funciones y tablas

Un valor de frontera o un módulo de carga puede variar en el tiempo sin editar el JSON generado. Tres formas por campo, resueltas o pasadas en Generate (item 56):

- **Una constante**, como siempre —incluidas las unidades del item 27 (`10[mm]`) y los parámetros del caso (`L/2`)—.
- **Una función de `x`, `y`, `z`, `t`** en los campos que aceptan una (`temporalFields` de `problemtype_describe` los marca; el tooltip del formulario lo dice). Escríbala directamente en el campo — `2e3*t/10`, `0.1214*(1-cos(0.1*pi*t))` — y se pasa como la cadena que evalúa el propio analizador de Kratos, con los literales de unidad reescritos a la unidad del campo (`2[kN]*t` se vuelve `(2000)*t`). Una curvita bajo la entrada previsualiza la función sobre el tramo temporal del caso en `x = y = z = 0`, y Generate comprueba que sea finita en `t = 0` y al tiempo final (un instante singular es una advertencia, no un rechazo). Generate escribe la función como la lee Kratos, porque su analizador tiene otras reglas: allí `log(x)` es el logaritmo en base 10, `-x^2` es `(-x)^2`, `2^3^2` es `(2^3)^2`, y no existen `min`, `max`, `clamp` ni `round`. Así, `log(x)` se envía como `ln(x)` y `-x^2` como `(-(x^2))`, y la corrida usa la curva que usted ve. Una fórmula que ambos leen igual conserva su texto. Una función no puede referenciar los parámetros del caso —Kratos ve solo `x, y, z, t`— y un parámetro del caso nombrado `x`, `y`, `z` o `t` sombrea la variable del solver, resolviendo a una constante como cualquier otra.
- **Una tabla temporal** en los campos cuyo proceso lee una —los procesos de valor nodal (`AssignScalarVariableProcess` y la forma vectorial por componente): componentes de desplazamiento/rotación/velocidad inicial, temperatura fija, nivel de agua inicial, y demás—. El botón **Table…** del campo abre una retícula de filas `time,value` (la columna de valor en la unidad del campo, el tiempo en segundos) con el mismo gráfico de arrastrar-para-editar que usan las tablas de materiales; **Import CSV…** lee un archivo de dos columnas. La tabla se escribe como el valor `{name: "csv_table", filename, …}` de Kratos junto a un CSV generado, para que la carpeta del caso porte los datos y una corrida aislada la regenere en su propio espacio. Una columna temporal que no aumenta estrictamente se rechaza por fila; una tabla que termina antes que el caso advierte que Kratos retiene el último valor desde ahí.

Una corrida estructural estática real confirma ambas formas dependientes del tiempo: una carga puntual con módulo `1000*t` produce un historial de desplazamiento en la punta lineal en el tiempo, y un desplazamiento escrito como `csv_table` se lee desde su CSV generado y se sigue en cada paso.

No todo proceso acepta toda forma: los procesos de carga que Kratos impulsa a través de un módulo (`assign_vector_by_direction_to_condition_process`, la entrada fluida) aceptan una constante o una función pero **ninguna tabla**, y el proceso escalar de campo de Kratos (una presión o flujo sobre conditions) analiza solo una función. Una tabla escrita en tal campo se rechaza por nombre antes de generar nada, con el motivo. La carga móvil acepta una función para su velocidad de desplazamiento; su vector de carga se compone desde el módulo numérico y la dirección.

## Vista previa de la sección de una viga

En KKSS, abre el MDPA del pórtico junto con el archivo de transferencia de CAD y aplica las sugerencias de materiales estructurales. También puedes asignar un material de viga 2D o 3D a un SubModelPart. Elige un rectángulo, un tubo rectangular, una elipse, un círculo, un tubo circular, un perfil I o H o un perfil en U e introduce las dimensiones en metros. Los perfiles I, H y U tienen en cuenta su **Root radius**: con él, las constantes coinciden con EN 10365 con un error del 0,2 %. Con un **Steel grade**, las barras del cálculo terminado se comprueban según EN 1993-1-1 con **Steel check** en el diseñador de secciones o con `steel_member_check`.

En **Beams**, ajusta **Thickness** a **1** para ver el tamaño real. El eje local 2 corresponde a la altura y el 3 a la anchura. Gira la vista para comprobar el hueco del tubo. **Detail** cambia la discretización de las secciones curvas. La vista previa sigue los extremos visibles de la viga. La escala y la discretización no modifican los datos del cálculo.

Si se desconoce la forma, las dimensiones no son válidas o las asignaciones se solapan, el visor utiliza el perfil de la malla o el radio predeterminado. El área y las inercias por sí solas no definen el contorno de una sección personalizada.

## Condiciones iniciales desde un campo

Una condición inicial (`Initial temperature`, `Initial velocity`, … — `interval: INITIAL`) es constante por SubModelPart por defecto, y el reinicio del item 29 porta un estado entero o nada. El caso intermedio —una distribución de temperatura desde un resultado térmico previo, un campo de velocidad desde una malla más gruesa, una pretensión desde una fórmula— toma tres formas (antiguo item 58 del roadmap):

- **Una constante**, como antes, incluidas unidades y parámetros del caso.
- **Una expresión en `x`, `y`, `z`** (y `t`, leído en `t = 0`): cada campo inicial es `temporal`, así que el pasaje del item 56 aplica sin cambios —escriba `300+10*x` y viaja como la función Kratos que el solver analiza, con la misma comprobación de finitud—.
- **Una fuente de campo** `{"fieldSource": {"file", "field", "match": "same"|"spatial"}}` en el valor: un campo Nodal de un archivo de resultados. `same` copia por id de nodo (la misma malla); `spatial` lee el campo en los nodos de esta malla con las funciones de forma de los elementos de origen, así que los elementos cuadráticos conservan su curvatura. Un nodo que queda justo fuera, como en la cuerda de un borde curvo, toma el valor del elemento más cercano, y Generar dice cuántos lo hicieron. Un vector toma una fuente de vector entero; un escalar desde un vector nombra su `component`; `maxUnmatchedFraction` (predeterminado 0,05) rechaza una fuente que deja descubierta más de esa fracción de la parte, nombrando la fracción.

El botón **From field…** de la barra lateral en los valores iniciales abre el formulario de archivo/campo/coincidencia (**Constant…** lo revierte). En Generate los valores muestreados se escriben como NodalData en la propia entrada del caso (`<stem>_case.mdpa` se fuerza aun para una fuente `.mdpa`; el archivo del usuario nunca se toca), los procesos Assign de esas asignaciones se omiten, el SHA-256 de la fuente se une al registro de preparación (`fieldSources`) para que una fuente cambiada sea detectable, y la corrida nunca vuelve a leer la fuente. `case_validate` informa la cobertura por asignación; un archivo faltante, un campo desconocido (nombrando las variables Nodales disponibles) o una parte descubierta rechazan por nombre. Los tipos de problema acoplados se rechazan por ahora (una malla por dominio no tiene un único modelo de caso en el que escribir). La ruta de valores de frontera está verificada con una corrida fluido-estructura real: mapear el campo `PRESSURE` del resultado tutorial fluido del cilindro sobre una **Surface pressure** estructural escribe NodalData `POSITIVE_FACE_PRESSURE` (120/120 nodos de interfaz, sin proceso Assign de carga) y la suma de reacciones estructurales `(6.082829, -0.002195) N` coincide con la fuerza resultante en la interfaz fluida `(6.082821, -0.002196) N` hasta `1.3e-6`; desplazar la malla estructural fuera de la fuente hace que `case_generate` rechace `leaves 120/120 nodes uncovered (100.0% exceeds the allowed 5.0%)`. Una corrida térmica transitoria real (`scripts/verify-thermal/run.mjs`) confirma también la ruta del campo inicial: un caso arrancado desde el campo lineal `300 + 10*x` —como expresión y como fuente de campo espacial muestreada sobre una malla más fina de nueve nodos, con el proceso Assign omitido y el NodalData muestreado escrito en `case_case.mdpa`— informa ese campo exactamente en su primer fotograma de salida (un paso de 1e-9 s, antes de que la difusión lo mueva).

## Pandeo y frecuencias bajo carga

### Pandeo

Pon **Analysis** en **Buckling** para saber cuántas veces pueden crecer las cargas antes de que la pieza se vuelva inestable. Aplica las cargas como en un caso estático. El cálculo las aumenta todas a la vez, incluidos el peso propio y los movimientos impuestos, y da los factores de carga más bajos. Un factor de 3 significa que la pieza pandea a tres veces las cargas; por debajo de 1, pandea antes de alcanzarlas. Las formas de los modos se escriben en `EigenResults`, como los modos naturales.

**El factor no incluye imperfecciones ni plastificación**, así que una pieza real puede pandear antes.

Elige una formulación que siga la carga: **Solid total Lagrangian**, **Beam large displacements (corotational)**, o una lámina corotacional (fina, MITC o CS-DSG3). El material debe ser elástico lineal. Un pórtico plano pandea en su propio plano: el caso usa vigas 3D sujetas en ese plano, porque la rigidez de la viga 2D de Kratos es incorrecta bajo carga (`CrBeamElement2D2N`, 10.4.3). Modela el pórtico en 3D para saber si pandea fuera del plano. La generación rechaza otras formulaciones, el contacto, los enlaces rígidos, las cargas móviles y las cargas que ya dependen del tiempo. Si no existe un factor, por ejemplo porque las cargas solo tiran, el cálculo falla y explica el motivo. En ese caso nunca escribe un número.

El caso generado no usa el solver de prepandeo de Kratos. En Kratos 10.4.3 ese solver devolvía factores erróneos sin avisar cuando la carga invertida también podía pandear la pieza, como en el pandeo lateral con torsión. El caso sigue la forma cargada hasta el punto crítico, y acepta un factor solo cuando dos pasadas coinciden dentro del 1 %. Medido en 10.4.3: columnas de láminas, vigas y sólidos entre 0,9999 y 1,002 veces la carga de Euler, una columna en pie bajo su propio peso a 0,998 veces la solución analítica, una tira en voladizo de canto a 1,05 veces la fórmula de viga estrecha para el pandeo lateral, un pórtico plano a 0,9999 veces la solución analítica para el desplazamiento lateral, y la viga en I de 10 m de FreeCAD bajo momento constante a 0,990 veces su referencia de 43,28 kNm.

### Frecuencias de una pieza cargada

La tracción sube las frecuencias naturales y la compresión las baja. Con **Analysis** en **Eigenvalues**, activa **Include the effect of the loads** y aplica las cargas como siempre. El cálculo obtiene las frecuencias de la pieza sin carga, resuelve las cargas en diez pasos y vuelve a obtener las frecuencias con la forma cargada. El registro y la lista de ejecuciones muestran ambas. Un modo puede cambiar de lugar en la lista bajo carga, así que compara las formas antes de emparejar dos números. Hacen falta las mismas formulaciones y materiales que para el pandeo.

Si las cargas superan la carga de pandeo, el cálculo se detiene y lo dice. En una barra de acero biarticulada de 1 m de longitud y 20 mm de canto, la primera frecuencia fue 45,8 Hz sin carga, 55,3 Hz con 30 MPa de tracción y 33,8 Hz con 30 MPa de compresión, cada una dentro del 0,3 % de la solución analítica.

### Elegir el solver de autovalores

Los dos solvers de **Eigensolver** dan las mismas frecuencias y formas modales. Se diferencian en dónde empiezan.

| Eigensolver | Qué encuentra | Cuándo usarlo |
|---|---|---|
| **Eigensystem** | Los modos más bajos | Piezas con apoyos. Es la opción predeterminada. |
| **Spectra shift-invert** | Los modos más bajos por encima de **Shift σ** | Piezas sin apoyos y modos en un intervalo que elijas |

El desplazamiento es una frecuencia angular al cuadrado: en Hz es √σ / 2π. El valor predeterminado, 1, son 0,16 Hz. **Los modos por debajo se omiten sin ningún mensaje de Kratos**, así que Generate dice dónde empieza.

Una pieza que nada sujeta necesita el solver desplazado. El otro devuelve ceros y `nan`, también para los modos que doblan la pieza. Lo mismo ocurre si los apoyos la dejan deslizar o girar. Una barra de acero libre de 10 × 1 × 0,8 m da 42,2 Hz con el solver desplazado, y la fórmula para una barra esbelta da 41,5 Hz.

Los casos guardados con *Dense*, *Power iteration* o *Power iteration (highest)* se rechazan. Ninguno daba resultados, porque el caso omitía ajustes que Kratos necesita. Con esos ajustes, Kratos 10.4.3 sigue sin poder ejecutar el primero, devuelve una forma modal errónea con el segundo y una frecuencia errónea con el tercero.

## Respuesta sísmica

Pon **Analysis** en **Earthquake (response spectrum)** para obtener los mayores movimientos, la fuerza sobre el suelo y los esfuerzos de las vigas durante un terremoto. El cálculo obtiene los modos de vibración, lee el espectro en el periodo de cada modo y combina los modos. No avanza en el tiempo.

1. Da a cada parte su densidad y añade el peso que soporta la estructura como **Point mass**. Las cargas no tienen masa y este análisis las deja fuera; Generate dice cuáles.
2. Elige las direcciones. El eje vertical tiene su propio espectro, así que revisa **Vertical axis** si tu modelo no está de pie según Z (Y en 2D).
3. Elige el **Spectrum**. *EN 1998-1, design* y *elastic* trazan los espectros recomendados de EN 1998-1:2004 a partir del tipo de terreno y de la aceleración del suelo en roca. *Table* admite pares de periodo y aceleración, para un anejo nacional u otra norma.
4. Indica **Number of eigenvalues** y calcula.

La lista de ejecuciones muestra, para cada dirección, la fuerza sobre el suelo y el mayor movimiento. El registro y `kkss-earthquake-v1.json` listan además cada modo con su periodo y su parte de la masa. `vtk_output` contiene el máximo de `DISPLACEMENT` y `REACTION` en cada nodo, y `EigenResults` las formas de los modos. Los pórticos de **Beam small displacements (corotational)** escriben también los esfuerzos máximos en `beam-results.jsonl`.

**Los máximos no tienen signo y no actúan a la vez.** No los sumes tal cual a otro resultado. La comprobación de barras de acero de Mesh lo hace por ti: resuelve las cargas permanentes como caso estático, añade las dos ejecuciones y escribe una combinación como `G + 0.3*Q + E`. Cuenta los máximos con ambos signos.

**Una respuesta puede estar incompleta.** Los modos deben contener al menos el 90 % de la masa en cada dirección (EN 1998-1, 4.3.3.3.1). Si no es así, la lista de ejecuciones lo dice y pide más modos.

| Ajuste | Qué hace |
|---|---|
| **Behaviour factor q** | Divide las fuerzas, porque una estructura dúctil plastifica, y multiplica los movimientos (4.3.4). El sismo vertical usa como máximo 1,5. Con una tabla, escribe el factor por el que ya está dividida, o 1. |
| **Combine modes** | *CQC* cuenta también los modos de frecuencias cercanas, que alcanzan su máximo juntos. Una torre con la misma rigidez en ambos sentidos tiene esos pares, y *SRSS* da entonces una respuesta que depende de cómo los giró el solver. |
| **Combine directions** | La raíz de la suma de cuadrados, o el 100 % de una dirección con el 30 % de las otras. |

No se incluyen las cargas permanentes, la torsión accidental, los efectos de segundo orden ni las tensiones en sólidos y láminas. Se rechazan los enlaces rígidos y otras ecuaciones de restricción, y también las vigas Timoshenko, que no tienen masa en Kratos. No sustituye la comprobación de un ingeniero.

Comprobado en Kratos 10.4.3 con el elemento `quake` de `verify-structural`: una masa sobre una columna dentro del 0,01 % de la solución analítica, un voladizo uniforme con el 61,3, el 18,8 y el 6,5 % de su masa en los tres primeros modos, y un pórtico de tres plantas dentro del 0,03 % de la fuerza en la base y del movimiento de la cubierta calculados a mano.

## Mostrar conditions en el modelo, y previsualizar un valor

Antes de resolver, el alternador **Show conditions on model** de la tarjeta Conditions dibuja las condiciones asignadas: el eje ajustado y la fuerza de las cargas de cojinete, engranaje y correa, marcadores de apoyo en partes fijas, flechas para cargas puntuales/línea y presiones de superficie escaladas por magnitud, el punto de una fuerza remota con líneas hasta su cara y la fuerza en él, una flecha de gravedad, y marcadores de entrada/salida —nunca elegibles, ocultos si desactiva su SubModelPart, y fuera en cuanto el alternador se apaga (alternar no cambia ningún archivo del caso)—. El botón **Preview** de cada tarjeta de condición evalúa el valor que escribirá —constante, expresión en x/y/z/t, o tabla temporal— por nodo o por cara al tiempo final del caso y lo muestra como un campo de contorno derivado, para que el gradiente de una presión hidrostática (o una rampa que nunca llega) sea visible antes de una corrida. Solo visualización; la vista previa se descarta con el siguiente fotograma.

**Varias cargas en una parte.** Las cargas del mismo tipo sobre las mismas caras o los mismos puntos se suman: dos cargas superficiales, una presión en una cara y otra en la mitad, o la gravedad y una segunda aceleración en un cuerpo. Los procesos de Kratos se reemplazan unos a otros, así que solo actuaba la última de la lista. A los casos generados antes de esta corrección les faltan las demás cargas: genera y calcula de nuevo. Las cargas cuyos intervalos no se solapan siguen sucediéndose. Lo comprueba `scripts/verify-structural/run.mjs --item sums`.

**Pasos de carga.** Un caso estructural estático no lineal con **Load steps** mayor que 1 sube cada carga y cada movimiento impuesto desde cero hasta su valor completo en ese número de pasos iguales. Así, una pieza que se dobla mucho se resuelve pasando por las formas intermedias. Con los tiempos de inicio y fin por defecto, el tiempo de un resultado es la parte de la carga que lleva. Los valores que ya son funciones o tablas no cambian y se nombran en los avisos.

**Shorten failed load steps** resuelve de nuevo en tramos más cortos un paso que no converge, desde el último estado bueno y hasta 1/64 del paso. Los tramos quedan dentro del paso, así que los números de paso y los tiempos conservan su significado. Si también falla el tramo más corto, el cálculo se detiene e indica qué parte de la carga alcanzó; los resultados terminan en el último paso completo. Una tolerancia muy pequeña puede hacer fallar tramos cortos aunque nada ceda. No está disponible en casos de contacto, de orden reducido, paralelos o de varias etapas, ni con vigas corotacionales, y Generate lo indica.

**Leyes de material más allá del rango elástico.** Kratos 10.4.3 se cierra al crear las leyes de plasticidad cinemática y de daño con sus fábricas, así que los casos nombran ahora esas leyes directamente. La ley J2 endurece como σy + H·α + (S − σy)(1 − e^(−n·α)), donde α es la deformación plástica, H el módulo de endurecimiento lineal, S la tensión de saturación y n el exponente de saturación. Kratos sigue elástico sin avisar cuando se usa S con tensiones en Pa, así que Generate rechaza esa combinación. Pon S a 0 para un endurecimiento lineal, o trabaja en mm, N y MPa.

El selector de leyes omite las parejas de elemento y ley que cierran Kratos 10.4.3 o terminan con una fuerza errónea. En 2D, la ley J2 solo funciona con el elemento B-bar, el elemento B-bar solo con esa ley, y Q1P0 con ninguna. J2 no funciona con los elementos lagrangianos simples, la plasticidad de deformación finita no funciona con los elementos mixtos, y el elemento de deformación mixta no admite leyes hiperelásticas. Un caso guardado con una de esas parejas se rechaza en Generate y necesita otro elemento u otra ley.

## Mantener plana una cara

En un caso estático lineal 3D de mecánica estructural, crea un SubModelPart que contenga solo la cara extrema o la sección de corte. Asigna **Keep flat** en las condiciones. Selecciona al menos cuatro nodos, tres de ellos no alineados. La cara puede trasladarse, inclinarse y deformarse en su plano. Añade apoyos independientes para evitar el movimiento rígido del cuerpo.

Al generar el caso, tres nodos bien separados definen el plano de referencia. Los demás reciben una ecuación por nodo para el desplazamiento normal. Si la desviación supera una millonésima de la longitud de la base de referencia, se indican la desviación máxima y la tolerancia en unidades de la malla. Evita solapar la región con otras restricciones de desplazamiento, pares de contacto o enlaces.

**Solo para giros pequeños.** Las ecuaciones usan la normal inicial. Para caras oblicuas, ejecuta el caso con el proceso Python generado para que Kratos interprete correctamente cada componente del desplazamiento.

## Balance de energía de un cálculo dinámico

En un cálculo dinámico, la energía que aportan las cargas debe ser igual a la que se mueve, se almacena en la pieza y se pierde por amortiguamiento. Activa **Record the energy balance** en un caso estructural dinámico. El cálculo escribe entonces estas energías en cada paso en `kkss-energy-v1.csv`, y la lista de ejecuciones muestra cuánto cambia su total, como parte de la energía más grande. Un cambio superior al 5% se marca: usa un paso de tiempo menor. Bossak pierde algo de energía a propósito; Newmark no pierde nada en un cálculo lineal.

**Graficar balance de energía**, en el menú de la ejecución, dibuja las curvas. Lo que no se puede calcular se nombra y no se dibuja ningún total. Es el caso del amortiguamiento proporcional a la rigidez en vigas y láminas, y de los apoyos que se mueven en cálculos explícitos. Los casos de contacto, paralelos y de varias etapas no se registran.

## Vigas y láminas en cálculos dinámicos

Kratos 10.4 no actualiza las velocidades angulares en cálculos implícitos. Con su matriz de masa habitual, una viga que oscila gana energía en cada oscilación. Por eso los casos generados ponen la masa de vigas y láminas en sus nodos (`kkss_lumped_mass.py`), con lo que no falta nada. Usa suficientes elementos a lo largo de cada barra; diez dan la primera frecuencia con un error de alrededor del 1%. La inercia de rotación de **Point mass** y el amortiguamiento de rotación de **Spring** necesitan integración temporal explícita y se rechazan en otro caso.

Las vigas de Timoshenko para pequeños desplazamientos no tienen masa en Kratos. Los análisis dinámicos, de valores propios y armónicos las rechazan; usa **Beam small displacements (corotational)**.

En 3D, la viga recta de Timoshenko para pequeños desplazamientos también da resultados erróneos en Kratos 10.4.3 cuando la barra no sigue el eje X global sin giro propio: gira su rigidez al revés. El caso lo avisa al generarse, y el cálculo pregunta antes al Kratos instalado por una viga inclinada y se detiene si la respuesta sigue siendo incorrecta. Usa la viga corrotacional, que acierta en todas las direcciones probadas.

## Solver lineal

**Automatic** usa el solver por defecto de Kratos. En estructuras es un solver directo, que es exacto pero necesita gigabytes de memoria con una malla 3D fina. Elige ahí **Multigrid (AMGCL)**: resuelve las mismas ecuaciones en segundos. Sus opciones se escriben por completo, porque las que Kratos trae para este solver no resuelven sólidos cuadráticos o curvos y no lo avisan.

Kratos sigue adelante con lo que devuelva un solver iterativo, aunque se haya parado antes de tiempo. Por eso un cálculo estructural lineal con Multigrid, Conjugate gradients o BiCGStab comprueba que las fuerzas se equilibran en cada nodo sin sujetar. Si sobra más del 1% de la mayor reacción, el cálculo se detiene y nombra el nodo. Un cálculo no lineal tiene su propio criterio y no se comprueba así.

Los cálculos térmicos lineales se comprueban de la misma forma, y también los de calentamiento resistivo y electrostática. Ahí **Automatic** también es Multigrid, así que la mayoría lleva la comprobación. Compara el calor sobrante con la mayor cantidad en un apoyo o a través de un elemento. Los cálculos con radiación, o con propiedades que dependen de la temperatura, quedan fuera, porque en ellos un paso lineal deja siempre un resto aunque se haya resuelto. Los cálculos acoplados y MPI todavía no tienen esta comprobación.

Los cálculos de **Fluid** con el solver monolítico o el de Stokes también se comprueban. Kratos deja de iterar cuando el flujo apenas cambia, y un solver lineal que no avanza apenas lo cambia. En una prueba con un canal largo y AMGCL cortado tras una iteración, Kratos dio por convergidos todos los pasos con la velocidad desviada un 98%. La comprobación compara la fuerza sobrante en los nodos interiores del fluido con la mayor fuerza en su contorno, y detiene el cálculo por encima del 1%, o del doble de la tolerancia más amplia del caso si es mayor. Los pasos que agotan sus iteraciones no lineales pueden dejar un resto mayor, porque Kratos los marca como no convergidos; ahí el cálculo solo se detiene si sobra más que la mayor fuerza. Todo cálculo de Fluid se detiene además cuando la velocidad deja de ser un número. Con el paso fraccionado y el esquema estacionario esa es la única comprobación, porque ahí también sobran fuerzas en los pasos bien resueltos. Los cálculos turbulentos, embebidos y de dos fluidos no se comprueban.

En un flujo más lento que las tolerancias absolutas, Kratos acepta cada paso de inmediato. Pon **Abs. velocity tol.** y **Abs. pressure tol.** muy por debajo de la velocidad y la presión que esperas. Si no, un cálculo mal resuelto puede pasar la comprobación.

Los casos electrostáticos guardados con Conjugate gradients o BiCGStab deben generarse de nuevo. Kratos tomaba sus cargas, muy pequeñas, por ecuaciones ya resueltas y devolvía 0 V en todas partes. Ahora Generate hace que Kratos las escale, y ambos dan la misma capacidad que Multigrid.

Comprobado con Kratos 10.4.3 mediante `scripts/verify-structural/run.mjs --item solver`: en una barra a flexión de tetraedros cuadráticos, Multigrid y el solver directo coinciden con una diferencia del 0,0005% de la tensión máxima. El ítem `balance` de `scripts/verify-thermal/run.mjs` detiene casos de conducción limitados a cinco iteraciones y termina los que tienen suficientes, con apoyos o sin ellos. De los cálculos cortados antes de tiempo en un bloque y en una barra esbelta, el peor que aún pasó se desviaba 0,05 K en un intervalo de 84 K. El ítem `balance` de `scripts/verify-fluid/run.mjs` hace lo mismo con el flujo: doce casos resueltos terminan y cinco cortados se detienen. Otros ocho flujos, bien resueltos, dejaron como mucho un 0,1% con una tolerancia de 0,001. De sus cálculos cortados que Kratos dio por convergidos, el peor que aún pasó tenía la velocidad desviada un 3,5%, salvo en un flujo más lento que la tolerancia absoluta, donde fue un 67%.

## Tensión en los nodos

Kratos toma la tensión en un nodo, como `VON_MISES_STRESS`, como una media de los puntos de integración que lo rodean. Esos puntos están dentro de los elementos, así que una tensión que crece hacia un borde o un agujero sale demasiado baja allí. En una tira a flexión con dos elementos cuadráticos en su canto, el borde marca 14,0 MPa donde la tensión exacta es 21,0 MPa.

Por eso un caso estructural estático con elementos sólidos escribe también `RECOVERED_STRESS`, el tensor de tensiones completo en los nodos. Dentro de cada elemento, la tensión se extiende desde los puntos de integración hasta los nodos. Después se hace la media de los elementos de un mismo material. Donde se unen dos materiales se conserva el que tiene mayor tensión de von Mises. Elija `RECOVERED_STRESS` en el panel **Field** y, en él, **von Mises** u otra medida.

- **Output ▸ stress at the nodes** lo activa o lo desactiva. En un análisis dinámico está desactivado hasta que lo active.
- Los elementos cuadráticos son los que más ganan. Los triángulos y tetraedros lineales tienen una sola tensión en todo el elemento, así que no hay nada que extender: refínelos o use elementos cuadráticos.
- En una esquina entrante viva la tensión no tiene límite. Sigue creciendo al refinar la malla, se lea como se lea.
- En deformación plana, la ley elástica lineal incluye la tensión perpendicular al plano. El `VON_MISES_STRESS` de Kratos no la incluye y sale demasiado alto. Con otras leyes de deformación plana no se escribe `RECOVERED_STRESS`.
- En Kratos 10.4.3, el prisma de 15 nodos y la pirámide de 13 nodos no pueden seguir un desplazamiento cuadrático en todas las direcciones. Espere menos de ellos que de los demás elementos cuadráticos.

Comprobado con Kratos 10.4.3 mediante `scripts/verify-structural/run.mjs --item surface`: las tiras a flexión son exactas en todos los nodos, y NAFEMS LE1 con 96 elementos da 92,58 MPa frente a los 92,7 publicados. El valor propio de Kratos allí es 68,6.

### Ver de cerca un punto de tensión alta

Para resolver un pico de tensión sin una malla fina en todas partes, calcula primero la pieza entera y después solo la región alrededor del pico:

1. En la malla, usa **Recortar** sobre la región y elige conservar **recortar, con las caras del corte como parte** (operación `cutOut`). Los apoyos y las cargas de la región se mantienen, y las caras del corte pasan a ser el SubModelPart `Cut`.
2. Refina esa región redondeando sus caras curvas, y hazla cuadrática.
3. Añade un **Displacement** en `Cut` con **From field…**: el archivo de resultados del cálculo completo, `DISPLACEMENT` y `spatial`.

**La región conserva la deformación del primer cálculo.** Calcula la pieza entera con elementos cuadráticos. En una placa con un agujero, el pico queda entonces a menos del 0,2% del de una malla fina en todas partes. Tras cuadriláteros o hexaedros lineales queda un 2% por debajo, y tras tetraedros lineales un 5%. La tensión en las caras del corte debería ser igual en los dos cálculos. Si no lo es, toma una región más grande.

Comprobado con Kratos 10.4.3 mediante `scripts/verify-structural/run.mjs --item zoom`.

## Presión sobre un cuerpo 2D

Una **Surface pressure** sobre los bordes de un cuerpo plano está en pascales y, si es positiva, empuja el cuerpo, igual que sobre una cara 3D. El orden de los nodos del borde no importa. Kratos la lee como una fuerza por longitud de borde cuyo signo depende de ese orden. Por eso Generate multiplica el valor por el **Thickness** del cuerpo que hay detrás de los bordes y da la vuelta a los bordes que lo necesiten en la malla del caso. La malla original no cambia.

Los bordes de cuerpos con distinto espesor necesitan una parte para cada cuerpo; Generate rechaza una presión sobre una parte que los mezcle. Un borde que también pertenece a un par de contacto no se gira, y un aviso lo indica. Una **Line load** sigue estando en newtons por metro de borde.

Los casos generados antes de esta corrección no tenían en cuenta el espesor, y una presión podía tirar donde debía empujar. Si un caso 2D con presión tiene un espesor distinto de 1 m, o sus bordes se movieron al revés, genérelo y ejecútelo de nuevo. Quite el espesor o el signo menos que hubiera añadido a la presión para compensarlo. Los casos 3D no están afectados.

## Presión en un análisis lineal

Una presión conserva la dirección de la cara sin deformar cuando **Linearity** es **Linear**, como en CalculiX y en los cálculos a mano. En un análisis **Non-linear**, de pandeo o de frecuencias bajo carga, gira con la cara.

Los casos generados antes de esta corrección dejaban girar la presión también en los análisis lineales. Donde la cara presionada gira, sus desplazamientos y tensiones son erróneos, a veces mucho: genérelos y ejecútelos de nuevo. Una pieza curva de FreeCAD se movía 9,9 mm en lugar de 11,5 mm. No afecta a las caras que no giran ni a las cargas puntuales, de línea y de superficie.

Una presión sobre un cuerpo axisimétrico sigue girando con su línea, porque Kratos no tiene otra condición para ella. Importa donde la línea presionada gira. El ítem `pressure` de `verify-structural` comprueba que una presión en el extremo de una barra no cambia su flexión.

## Cuerpos axisimétricos

Un cuerpo de revolución (un eje, un tubo, un recipiente a presión) solo necesita media sección. Dibújela en el plano XY con el eje en Y y el radio en X, siempre con X ≥ 0. Elija una formulación de elemento **Axisymmetric** y la ley `linear_elastic_axisym`, y fije X a cero en el eje.

Las cargas actúan en toda la circunferencia:

- **Line load**: la línea barre una superficie, así que introduzca N/m². **Total force** es la fuerza en todo el anillo.
- **Point load**: una carga anular en N por metro de circunferencia. En el propio eje no tiene efecto.

Las reacciones son las del cuerpo completo. El ítem `axisymmetric` de `verify-structural` comprueba un tubo con las soluciones exactas. Los casos generados antes de corregir las cargas de línea las aplicaban sin la circunferencia: genérelos y ejecútelos de nuevo.

## Apoyos que solo empujan

Una máquina apoyada en el suelo puede levantarse, pero un apoyo fijo también la sujetaría hacia abajo. En un caso estructural estático, asigna **Rests on** a la cara que se apoya en el suelo. El suelo es rígido, empuja sin tirar y no tiene rozamiento, así que impide el deslizamiento de la pieza en otro sitio, por ejemplo fijando una dirección en unos pocos nodos. Generate rechaza una pieza que aún puede deslizar o girar.

La cara debe ser perpendicular a X, Y o Z. El lado del suelo se deduce de la forma de la pieza; para una línea de nodos o una lámina, elige **Side the floor is on**. **Gap at the start** deja una distancia que la pieza tiene que cerrar primero.

El solver repite cada paso hasta que el suelo no tira de ningún nodo y ninguno entra en él. La lista de ejecuciones muestra cuántos nodos de cada cara siguen tocando y la fuerza que soporta el suelo, y `kkss-rests-on-v1.json` guarda ambos datos de cada paso. En el resultado, `REACTION` es cero donde la cara se ha levantado. Si la pieza se separa de todos los suelos y nada más la sujeta, el cálculo se detiene con ese motivo. Los casos de contacto, paralelos, reiniciados y de varias etapas no pueden usar este apoyo.

## Extremos articulados

Las vigas que coinciden en un nodo quedan unidas rígidamente. Para convertir una unión en una articulación, asigna **Hinged ends** a una parte que contenga las barras, no sus nodos. Las barras transmiten entonces fuerzas en sus extremos, pero ningún momento flector. Los elementos alineados cuentan como una sola barra, así que solo giran sus dos extremos.

- **Which ends**: ambos, o el extremo con la X menor o mayor. En barras perpendiculares a X decide Y, y después Z.
- **Turns about**: ambos ejes de flexión, o solo el eje local Y o Z de la barra. Una articulación en torno a un eje sigue siendo rígida en torno al otro. En 2D solo hay uno.

**Show conditions on model** marca cada extremo que gira libremente. Generate rechaza un pórtico que las articulaciones dejan suelto e indica un nodo que puede moverse, por ejemplo uno cuyas barras están todas articuladas. Los pórticos con muelles, enlaces o partes sólidas se generan sin esa comprobación, y un aviso lo dice.

Las articulaciones necesitan la formulación **Beam small displacements (corotational)** en un análisis estático lineal, porque Kratos las ignora en sus otras vigas. El item 131 de `verify-structural` compara vigas en 2D y 3D con sus soluciones exactas.

## Apoyos deslizantes

En un caso estático lineal de mecánica estructural, asigna **Roller support (XY)** a un grupo de nodos. Con **Normal to slope**, introduce el ángulo de la pendiente en sentido antihorario desde +X. A 30°, el nodo se desliza por la pendiente y cumple `uy = tan(30°) ux`. Para un apoyo cilíndrico, indica el centro XY del eje paralelo a Z. **Radial** impide cambios de radio. **Tangential** permite que un anillo se dilate sin movimiento circunferencial.

Activa la visualización de condiciones para ver una línea corta en la dirección bloqueada. El apoyo deja libre Z. Restringe por separado los movimientos rígidos restantes. Evita solapar los nodos con otras restricciones y excluye los del eje en los modos cilíndricos. Usa elementos cartesianos y el proceso Python generado. La dirección se fija en la geometría inicial.

## Restricciones multipunto

En modo malla, abre **Ver → Restricciones multipunto…** o accede desde las condiciones de mecánica estructural. Si seleccionas nodos antes de abrir el editor, el primero será el esclavo y los demás serán maestros con pesos iguales. También puedes escribir los ID. Elige la variable esclava, añade una fila por grado de libertad maestro e indica los pesos con su signo y una constante opcional. Si dejas una variable maestra en blanco, se usará la esclava.

Por ejemplo, impón al desplazamiento X del nodo 3 la mitad del desplazamiento Y del nodo 1 menos el doble de su desplazamiento X más 3. Revisa la ecuación, elige un SubModelPart si procede y crea la restricción. Inspecciona los enlaces en la vista o despliega las restricciones existentes para buscar y borrar una por ID. Guarda el MDPA para conservar las ecuaciones independientemente del JSON del caso.

Usa grados de libertad disponibles en el solver. Si combinas variables, ejecuta el caso generado de mecánica estructural con su proceso Python. El lector MDPA de Kratos 10.4.3 puede asignar componentes maestros incorrectos al leer solo el MDPA.

## Muelles, masas puntuales, enlaces rígidos (estructural)

Tres condiciones sintetizan sus entidades Kratos en la malla del caso en Generate (roadmap item 95; la malla ordinaria rara vez las porta), cada una en una parte hermana junto a la asignada:

- **Spring**: rigidez (y amortiguación opcional, rigidez/amortiguación rotacional) por dirección. Con una **Partner part**, un `SpringDamperElement` por par de nodos (por orden; una discrepancia de conteo advierte y se detiene en el lado más corto). Sin una, los muelles corren a un nodo de tierra sintetizado fijado por una fila de NodalData `DISPLACEMENT`; la corrida estructural real confirma que su rigidez añadida coincide con la relación de muelles en paralelo y mantiene ese nodo de tierra en desplazamiento cero. Un muelle activa además GDL ROTATION en los ajustes del solver generados (con filas ROTATION fijas en tierra) porque `SpringDamperElement` de Kratos los comprueba aun con rigidez solo traslacional.
- **Point mass**: `NodalConcentratedElement` por nodo con `NODAL_MASS` (y `NODAL_INERTIA` opcional).
- **Rigid link**: cada nodo de la parte sigue al nodo de la parte master (mismo orden) como si los uniera una barra rígida, a través de filas `LinearMasterSlaveConstraint`. Las vigas y láminas giran también con el master: `u = u_m + θ_m × d` y `θ = θ_m`, para rotaciones pequeñas. Los sólidos no tienen rotación, así que ambos nodos reciben el mismo desplazamiento. El master debe ser una parte distinta; una corrida real confirma que una carga puntual aplicada a través de un hueco llega idéntica al nodo esclavizado y a su master. Generate asigna estas constantes de elemento mediante entradas `assign_*_variable_to_elements_process` de Kratos y reserva ids de propiedades por encima de los propios de los materiales, porque los elementos leen las constantes desde datos de elemento y no desde Properties.

Una condición **Centrifugal load** (item 98) escribe ω²·r sobre el eje elegido a través del origen como funciones por componente sobre `VOLUME_ACCELERATION`. La generación rechaza, por nombre: rigidez de muelle cero, masa no positiva, un enlace rígido cuyo master es la propia parte slave, y la integración temporal explícita de una malla con enlaces u otras ataduras, porque ahí Kratos 10.4.3 mueve mal los nodos atados. La rigidez de muelle a tierra, la respuesta dinámica de masa puntual y la carga de enlace rígido a través de un hueco están verificadas con corridas estructurales reales (`scripts/verify-structural/run.mjs`); la tensión del disco rotante también está verificada: una corona en tensión plana de 32×8 a ω = 10 rad/s lee tensión radial de primer anillo 107809 Pa frente a los 106159 Pa de la forma cerrada (1,55 % de error de malla) y tensiones circunferenciales dentro de 0,85 %.

La **simetría cíclica** (item 99) ata la cara de corte slave de un sector a su corte master rotado por el ángulo del sector sobre el eje elegido: los nodos se emparejan por posición rotada (dentro de la tolerancia declarada; cualquier nodo sin emparejar rechaza el enlace por nombre con el conteo), y las filas `LinearMasterSlaveConstraint` portan `u_slave = R·u_master` por componente —filas de rotación también en formulaciones con GDL ROTATION—. Autore el sector, luego abra su resultado con **Sector repeat** (antiguo item 24 del roadmap) para ver el anillo completo. La aplicación fijada no tiene un proceso cíclico dedicado; la corrida de tensión circunferencial del sector contra un anillo completo está verificada (`scripts/verify-structural/run.mjs`): un sector de 45° (1/8) bajo presión interna de 1000 Pa reproduce la tensión circunferencial por capa del anillo completo hasta `3.1e-8` relativo y la solución de Lamé dentro de 0,47 %. Un caso de autovalores da los modos con la misma forma en cada sector, y cada uno es un modo del anillo completo. Como el lector MDPA de Kratos 10.4.2 reconstruye las filas de restricción multi-master con variables mixtas con las variables master equivocadas, Generate escribe `kkss_linear_constraints.py` y un `LinearConstraintRepairProcess` que recrea las filas lineales exactas en initialize antes de que el solver ensamble; los bloques de una sola variable mantienen la ruta MDPA ordinaria.

**Amortiguación de Rayleigh y paso temporal (análisis dinámicos estructurales):** el ayudante **Compute α, β** del grupo dinámico toma dos frecuencias y una relación de amortiguación y rellena **Rayleigh α (mass)** y **Rayleigh β (stiffness)** con coeficientes exactos en ambas frecuencias (subamortiguado entre ellas, sobreamortiguado fuera). Un análisis dinámico también puede fijar una **Time-step table** de pares `time,dt`, escrita como `time_stepping.time_step_table` y que reemplaza el paso fijo; una corrida real de voladizo con Newmark confirma que un modo liberado decae con la relación de amortiguación suministrada al ayudante.

**Base excitation / shake table** (item 110): en los apoyos fijos, asigne **Base excitation** (eje, amplitud en g o m/s², rango de frecuencia y puntos). La generación emite cargas inerciales por nodo −m·a como valores `POINT_LOAD` en una parte hermana (masas lumped desde volúmenes de elemento × densidad —rechazadas por nombre sin una—) y convierte el rango de frecuencia en el paso temporal del barrido (la estrategia modal lee TIME como frecuencia; la etapa empieza un paso antes, `ω_min − Δω`, para que el primer paso resuelto de Kratos caiga en `frequencyMin` y se escriban los `points` fotogramas). El amortiguamiento debe fijarse (Rayleigh α/β) —los picos sin amortiguar son ilimitados y Generate rechaza—. Lea el barrido de vuelta con la herramienta `mesh_frequency_response` o el preset de gráfico `frequencyResponse`: desplazamiento/aceleración pico (y amplitud de von Mises con una disposición suministrada) contra frecuencia en ejes log-log, con anotación del autovalor más cercano. El solver fijado toma cargas de fuerza, no aceleraciones impuestas —la carga inercial *es* la ruta de autoría—. La corrida en voladizo está verificada (`scripts/verify-structural/run.mjs`): f1 = 10,8096 Hz con fracción de masa del primer modo de flexión 0,6150; con 2 % de amortiguamiento de Rayleigh el barrido de 120 fotogramas tiene pico en 10,8 Hz (dentro del paso de 0,1 Hz) con amplificación 25,35 frente a la teórica 25 (1,4 % de error), y el desplazamiento a 0,1 Hz 0,00033506 m coincide con la punta estática 0,00033427 m dentro de 0,23 %.

**Láminas laminadas** (item 96): el selector de material estructural gana **Laminate** (formulaciones lámina): una tabla de capas —una fila por capa, `thickness,angle,E1,E2,nu12,G12`, separadas por `;`— desde la que Generate escribe los vectores de capa de la ley compuesta (z desde la cara inferior, un ángulo de Euler por capa), el `THICKNESS` sumado, y una subpropiedad anisótropa por capa, con `sub_properties` junto a `Material` en el documento de materiales, `EULER_ANGLES`/`ISOTROPIC_ANISOTROPIC_YIELD_RATIO` y una ley de tensión plana anidada por capa, y un `POISSON_RATIO` de nivel superior desde la primera capa para la corrección de cortante de CSDSG3; una malla de lámina plana en z = 0 se resuelve como 3D, y los casos laminados omiten la extrapolación VTK predeterminada `VON_MISES_STRESS` (la ley compuesta fijada falla con un segmentation fault allí). La visualización del renderizador aún lee el grosor total (item 59). Una placa real de 4×4 quads planos `[0/90]s` bajo una carga de borde de 100 kN/m coincide con las deformaciones de plano medio de CLT hasta `1.6e-8` (εx) y `5.7e-8` (εy); cargada a Xt = 750 MPa, el índice de fallo de tensión máxima de la capa de 0° lee `1.00000002` (Tsai–Wu 1,123 y reserva 0,924 porque la restricción cruzada deja una tensión transversal de 14,4 MPa). Tras un cálculo, la op `plyFailure` (`mesh_transform`) deriva índices de tensión máxima y Tsai–Wu por capa más factores de reserva desde un campo tensorial de tensiones —resistencias siempre suministradas por capa, nunca inferidas.

**Partículas DEM** (antiguo item 69 del roadmap, incremento 2): el tipo de problema **DEM (particles)** autora un caso de elementos discretos en 3D (esferas) o 2D (círculos). Siembre una parte volumétrica con la operación `particleSeed` (o abra una malla que ya porte esferas/círculos y `RADIUS`), asígnele **Particles** con un material esfera, asigne a las partes de superficie/línea **Wall** con un material de pared (y elementos cúmulo preubicados de un nodo **Clusters** con un material de cúmulo cuya forma se elige desde la biblioteca incorporada de seis formas —o un archivo `.clu` personalizado propio, copiado junto al caso bajo su nombre de archivo—), y fije gravedad, paso temporal, ley de contacto y fricción/restitución una vez para cada par de materiales. Generate escribe el `ProjectParametersDEM.json` plano, el archivo de materiales DEM (materiales deduplicados, relaciones de pares, tabla de asignación), y los archivos de malla divididos que lee la etapa DEM: `<stem>DEM.mdpa` (esferas como `SphericParticle3D` con `RADIUS` nodal, o círculos como `CylinderParticle2D`; las celdas de fondo junto a las partículas sembradas se descartan), `<stem>DEM_FEM_boundary.mdpa` (superficies de pared como conditions `RigidFace*` o líneas 2D como `RigidEdge2D2N`), `<stem>DEM_Inlet.mdpa` (un nodo inyector por parte **Inlet** con su velocidad, radio, conteo de partículas, ventana temporal y distribución estampados como `SubModelPartData`; la parte necesita un material esfera, compartido con las esferas), y `<stem>DEM_Clusters.mdpa` (cúmulos preubicados como elementos `Cluster3D`). Una DEMApplication faltante se informa con `checkInstall` antes de generar, y el driver generado la comprueba antes de leer nada. Una entrada puede inyectar una esfera simple o una forma de cúmulo incorporada/personalizada (su `.clu` se escribe junto al caso; un archivo personalizado faltante rechaza la generación nombrando la ruta). Las partículas empiezan con la **Initial velocity** de su parte, si la tiene. La corrida de solver está verificada (`scripts/verify-dem-mpm/run.mjs`): esferas sembradas y círculos 2D sobre una pared, entradas simples/de cúmulo/personalizadas (conteo de partículas inyectadas 4 → 5) y cúmulos preubicados incorporados/personalizados terminan con salida 0 en Kratos 10.4.4, y los archivos GiD `.post.bin` escritos por el solver se leen de vuelta mediante el lector nativo (disposiciones de elemento `Sphere` y `Circle`, `VELOCITY`/`RADIUS` Nodales) con radios de cuatro partículas `0,08 m` y dispersión de velocidad `0,755 m/s` (una rebotada, tres cayendo). `scripts/screenshots/check-dem-particles.mjs` abre el resultado DEM capturado en el visor: las esferas se activan solas desde el campo `RADIUS` 4/4, el contorno `VELOCITY` `Z` del panel Field (`data: -0.491 … 0.510`) colorea las partículas en ambos extremos del mapa de colores, y el interruptor **By radius** del panel Spheres las pasa al coloreado por radio. Las partículas enlazadas/de daño aún no se autoran.

**Puntos materiales MPM** (antiguo item 69 del roadmap, incremento MPM 1): el tipo de problema **MPM (material point)** autora un caso de puntos materiales sobre una retícula de fondo. Asigne el cuerpo de material **Body** (sus elementos portan los nombres `MPMUpdatedLagrangian*`) con un material lineal-elástico, hiperelástico Neo-Hookean, fluido disp-Newtoniano, Mohr-Coulomb (perfectamente plástico o con ablandamiento, residuos por defecto los picos) o Borja Cam-Clay — todo con puerta por los modos axisimétrico/UP como el conjunto lineal — `MATERIAL_POINTS_PER_ELEMENT` fija cuántos puntos genera el solver dentro de cada elemento del cuerpo, así que no se necesita ningún paso de siembra de partículas—, asigne la malla de fondo **Grid**, y prescriba desplazamientos, fronteras de deslizamiento conformes (coeficiente de fricción + penalización tangencial, sin fricción en cero) y cargas de partículas en partes de retícula (las tres apuntan a la raíz `Background_Grid` y se cortan en el archivo de retícula). Generate escribe los dos archivos divididos que lee el solver (`<stem>_Body.mdpa`, leído en `Initial_MPM_Material`, cuyo nombre portan los materiales; `<stem>_Grid.mdpa`), el documento estándar con ajustes de importación de retícula/cuerpo, salidas `mpm_vtk_output_process` y la gravedad como su propia lista de procesos; `auxiliary_variables_list` porta `NORMAL` y `NODAL_AREA` (las condiciones de frontera de partículas la comprueban), y el proceso de deslizamiento porta su nombre `ApplyMPMSlipBoundaryProcess` para que el análisis agregue las variables de fricción. Las condiciones **Coupling Dirichlet/Neumann** se adhieren a las condiciones de una parte de interfaz de la retícula (el solver genera condiciones de puntos materiales bajo `MPM_Material.<part>` desde ellas; no se requiere una parte Body del mismo nombre) —imposición por penalización, Lagrange o Lagrange perturbado para Dirichlet, y solo los parámetros válidos del proceso (sin `interval`/`value` en Dirichlet de acoplamiento, sin `modulus`/`direction` en Neumann de acoplamiento)—. **Particle Dirichlet** impone la misma familia de parámetros directamente sobre los puntos dentro de una parte de retícula (el «deslizamiento» restringido es la frontera de deslizamiento basada en partículas); tanto ella como Dirichlet de acoplamiento usan por defecto un punto material por condición y rechazan por nombre un conteo o coeficiente de penalización no positivo. Dos modos de formulación completan el formulario: **Axisymmetric (2D)** (ley axisimétrica, nombres de elemento `Axisymmetry` en el cuerpo) y **Pressure dofs (UP)** (leyes hiperelásticas UP + estabilización `ppp`/`none`) —las leyes tienen puerta por modo, así que una asignación discrepante se rechaza por nombre; axisimétrico+UP juntos se rechazan (ninguna ley registrada)—. La corrida de aceptación del solver está verificada (`scripts/verify-dem-mpm/run.mjs`, 11/11 PASS en Kratos 10.4.4): documentos cuerpo/retícula y elasticidad lineal con salidas VTK MPM, deslizamiento con fricción + carga puntual de partícula, acoplamiento Dirichlet/Neumann, Dirichlet de partícula (deslizamiento), axisimétrico y UP, leyes hiperelástica, fluido, Mohr-Coulomb (perfecta/con ablandamiento) y Borja Cam-Clay terminan con salida 0, y la sonda de leyes diferidas registra Johnson–Cook como explícito-solamente en la aplicación MPM fijada y ninguna ley Hencky perfectamente plástica de von Mises registrada.

## Partículas sobre una estructura

**Particles on a structure (DEM)** sirve para rocas, bolas o granos que golpean algo que se deforma: una barrera, la pared de una tolva, una placa de protección. Las partículas se mueven como en un caso DEM y la estructura como en uno estructural; en cada paso intercambian posiciones y fuerzas de contacto. El solver de partículas por sí solo únicamente conoce paredes rígidas.

1. Siembre las partículas o abra una malla que ya las tenga. Asigne **Particles** con un material esfera, y dé una **Initial velocity** si ya se mueven al empezar.
2. Asigne **Structure body** con su material y sujétela con **Displacement**.
3. Asigne **Particle contact surface** a las caras que pueden recibir golpes: la propia lámina, o las caras exteriores de un sólido. El contacto toma el módulo de Young y el coeficiente de Poisson del material de la estructura. Si la estructura tiene varios materiales, indique los valores de la superficie.
4. Asigne **Rigid wall** a las superficies que no se mueven, como el suelo.
5. Fije el **Time step**. Lo usan ambos solvers. Un contacto debería durar al menos 50 pasos; repita con la mitad del paso para ver si el resultado se estabiliza.

La lista de ejecuciones y la barra lateral muestran la mayor fuerza de contacto y cuánto se movió la superficie. Las partículas se escriben en `<stem>_Post_Files` y la estructura en `vtk_output`, en los mismos instantes.

Si una partícula atraviesa la superficie, el cálculo termina como fallido e indica el lugar y el instante. Use entonces un paso de tiempo menor.

Kratos suma una fuerza de contacto completa por cada cara que presiona una partícula. Una partícula dirigida exactamente a un nodo de una superficie que se deforma presiona todas las caras que lo rodean: en el caso de abajo la fuerza máxima resulta 3,5 veces demasiado alta. Los resultados lo indican cuando ocurre en más de una décima parte de los contactos. Apunte junto al nodo o use una malla más fina.

Una partícula toca una lámina en su superficie media; no se añade la mitad del espesor. El caso es 3D y usa integración temporal implícita. No se incluyen el autocontacto de la estructura ni MPI.

`scripts/verify-particles/run.mjs` lanza una bola de acero de 4,1 kg a 2 m/s contra una placa de acero de 1 m × 1 m × 10 mm con los bordes articulados, y la compara con un cálculo sin elementos finitos (la ley de Hertz y los modos de vibración de la placa). Kratos 10.4.4 da un rebote de 0,421 m/s (se esperaba 0,424), una fuerza máxima de 10,74 kN (10,58) y una flecha de 2,401 mm (2,406). Entre un paso de tiempo de 40 µs y uno de 10 µs cambian en torno a un 0,3 %. La cantidad de movimiento que pierde la bola es la que recibe la placa, e iguala el cambio de la propia placa y el impulso de sus apoyos con una diferencia de alrededor del 1 %.

## Electrostática

**Electrostatics** calcula el campo eléctrico entre conductores, la carga de cada uno y la capacidad entre ellos.

1. Malla el aislante, incluido el aire que rodea las piezas. Da a cada región aislante su propia parte, asígnala como **Insulating body** e indica su permitividad relativa.
2. Asigna **Electrode** a la superficie de cada conductor con su tensión. Usa 0 V para tierra. Un conductor mallado puede ser un electrodo entero.
3. Añade **Surface charge** o **Body charge** si hay carga.

Una cara sin electrodo ni carga no deja pasar el campo, como un plano de simetría. Para representar el espacio abierto, aleja el contorno exterior varias veces el tamaño de las piezas y compara dos tamaños.

El cálculo escribe el potencial en V, el campo en V/m y la densidad de energía en J/m³. El panel muestra la capacidad y el campo máximo. `kkss-electrostatics-v1.json`, en la carpeta del cálculo, contiene la carga y la tensión de cada electrodo, la energía almacenada y la capacidad entre cada par. En 2D las cargas, la energía y las capacidades son por metro de profundidad.

Los electrodos que se tocan cuentan como un solo conductor. El cálculo se detiene si sus tensiones difieren. El campo en una arista viva crece al refinar la malla, así que redondea la arista antes de comparar su campo con una rigidez dieléctrica. No se cubren campos magnéticos ni campos variables en el tiempo. Para la corriente en un conductor, véase [Calentamiento resistivo](#calentamiento-resistivo).

## Calentamiento resistivo

**Resistive (Joule) heating** calcula cuánto se calientan barras, resistencias y cables por la corriente que llevan. Es el caso Convection-Diffusion con una parte eléctrica, así que todas las condiciones térmicas funcionan igual.

1. Asigna cada cuerpo como **Thermal body** con un material. Da a los conductores una **Electrical conductivity** en S/m. Déjala en 0 para el aislante, que entonces solo conduce calor.
2. Asigna **Electric terminal** donde la corriente entra y sale. Da a cada terminal una tensión o una corriente total. Al menos uno necesita una tensión, por ejemplo 0 V. En un caso transitorio ambas pueden ser funciones del tiempo como `10*t`.
3. Añade la refrigeración: temperaturas fijas, convección o radiación. Un caso transitorio necesita además una temperatura inicial.

Si la resistencia cambia con la temperatura, indica **Resistance temperature coefficient** (0,0039 por kelvin para el cobre) y la temperatura de referencia a la que vale la conductividad. El cálculo resuelve entonces la corriente y la temperatura por turnos hasta que coinciden. Una corriente que genera más calor del que el caso puede evacuar no tiene solución estacionaria, y el cálculo se detiene y lo indica.

El cálculo escribe el potencial en V, la densidad de corriente en A/m² y el calor en W/m³ junto a la temperatura. El panel muestra la resistencia, el calor y la temperatura máxima. `kkss-joule-v1.json`, en la carpeta del cálculo, contiene también la tensión y la corriente de cada terminal, la densidad de corriente máxima y, en un caso transitorio, la energía. En 2D las corrientes, el calor y la energía son por metro de profundidad. El potencial vale 0 en los cuerpos sin corriente.

Dos materiales que se tocan tienen un contacto eléctrico perfecto. No se cubren corrientes alternas ni inducidas, resistencia de contacto ni MPI.

## Pasos de tiempo en casos térmicos transitorios

**Time scheme** decide cómo avanza en el tiempo un caso térmico transitorio. Es un ajuste de los casos de transferencia de calor, de calentamiento resistivo y termo-mecánicos.

| Time scheme | Ventaja | Cuándo usarlo |
|---|---|---|
| **Crank-Nicolson (θ = 0.5)** | El más preciso de los dos con pasos cortos | Cuando importa la evolución. Es la opción predeterminada y lo que hace Kratos por sí solo. |
| **Backward Euler (θ = 1)** | Amortigua las oscilaciones con cualquier paso | Pasos largos, cambios bruscos y cálculos hacia un estado estacionario |

Con Crank-Nicolson y pasos largos para la celda más pequeña, las temperaturas oscilan alrededor del valor correcto después de un cambio brusco, en lugar de estabilizarse. Un bloque de 16 × 16 × 16 celdas cuyas caras se calentaron de golpe 100 K seguía hasta 0,12 K desviado después de 100 pasos así. Con Backward Euler había alcanzado exactamente su temperatura final.

Generate lee el tamaño de las celdas y los materiales, y avisa cuando esas oscilaciones pueden durar hasta el final del cálculo. El aviso indica una longitud de paso suficientemente corta. Los materiales cuya conductividad, densidad o calor específico sale de una tabla quedan fuera de esa comprobación.

## Convección de aire quieto (cara térmica)

El modo **Still air** de la condición de cara térmica (con Add ambient convection activado) reemplaza el coeficiente constante adivinado con correlaciones de convección natural (antiguo item 108 del roadmap): Churchill–Chu en caras verticales (Ra escalado por cos de inclinación), correlaciones de placa (0,54/0,15 caliente-arriba, 0,52 caliente-abajo) en las horizontales, propiedades del aire a la temperatura de película. Un proceso `kkss_still_air.py` generado junto al caso clasifica las caras de la parte y une las vecinas en superficies. La longitud característica es la de la superficie completa (A/P horizontal, altura a lo largo de la gravedad vertical), así que el resultado no depende del tamaño de la malla. Después mezcla las clases por área —un coeficiente por conjunto de propiedades, declarado— y actualiza `CONVECTION_COEFFICIENT` desde la temperatura media de la parte cada paso. El campo de coeficiente es el valor inicial. Una corrida estacionaria (`scripts/verify-thermal/run.mjs`) de la placa vertical de 100 × 100 × 2 mm a 5 W lee 342,41 K sin radiación y 322,02 K con emisividad 0,9, a menos de 0,003 K de un cálculo a mano de las mismas correlaciones; tumbada (girada 90°) lee los valores de correlación horizontal 330,97 K y 318,60 K. Una malla de 8 × 8 celdas da las mismas temperaturas con una diferencia menor de 0,002 K. **Thermal contact resistance** (antiguo item 109 del roadmap, ruta de capa fina —la aplicación fijada no tiene condition de contacto/mortero—): asigne **Contact resistance** a una parte con la parte compañera que toca, un grosor de capa y la resistencia en K·m²/W. La generación duplica la interfaz en las copias movidas de interfaz del compañero, los nodos inferiores de la capa (coincidentes con la interfaz de la parte asignada) y los nodos superiores de la capa (coincidentes con las copias del compañero); los elementos de capa usan sus propios nodos y una fila de material con conductividad k = grosor / resistencia, y restricciones de igualdad de TEMPERATURE atan cada nodo de capa al nodo del cuerpo adyacente para que los bloques conserven su propia conductividad nodal (los elementos Convection-Diffusion de Kratos leen CONDUCTIVITY desde los nodos, así que compartir nodos de interfaz untaría la conductividad de la capa en ambos bloques). Las partes que no comparten caras coincidentes se rechazan por nombre; una corrida estacionaria real de dos bloques en serie porta 2000,800 W/m² frente a ΔT/(L₁/k₁A + R/A + L₂/k₂A) = 2000,800 W/m² (`1.3e-6` relativo, temperaturas nodales analíticas hasta `2e-5 K`), y el caso conforme R = 0 reproduce la conducción lineal de contacto perfecto exactamente a la precisión de salida VTK (una capa de resistencia cero se rechaza por nombre).

## Termo-mecánico unidireccional (estructural)

Un caso estructural puede tomar una temperatura nodal y volverla deformación térmica (antiguo item 68 del roadmap, mitad unidireccional). Elija una ley de material **Thermal** — `ThermalElasticIsotropic3D`, `ThermalLinearPlaneStrain` o `ThermalLinearPlaneStress` (`ConstitutiveLawsApplication`), ofrecida para las mismas formulaciones sólido/lámina que las leyes elásticas— y fije **THERMAL_EXPANSION_COEFFICIENT** y **REFERENCE_TEMPERATURE** en la tarjeta de material. Asigne **Temperature** (rama Initial conditions): una constante, una expresión, o **From field…** un campo `TEMPERATURE` de un resultado térmico (el NodalData muestreado del item 92); el driver declara la variable `TEMPERATURE` antes de leer la malla (el solver estructural nunca la agrega). La ley resta α·(T − T_ref) de cada deformación normal en los puntos de Gauss (factor (1+ν) en deformación plana). Generate rechaza, por nombre: una ley térmica sin asignación de Temperature, un coeficiente de expansión negativo, y leyes térmicas bajo análisis de autovalores/armónicos. La mitad bidireccional es el tipo de problema **Thermo-Mechanical** (antiguo item 68 del roadmap): ambos dominios leen la única malla del caso compartida —el solver la clona en `ThermalModelPart` con nodos compartidos— con una ley Thermal en el lado estructural, y Generate rechaza por nombre una ley elástica plana porque desacoplaría silenciosamente la deformación térmica. Una corrida real de una barra de acero de cuatro elementos (`scripts/verify-thermal/run.mjs`) verifica ambas formas cerradas y el acoplamiento: la barra libre expande a αΔT = `1.2e-4` (error relativo de deformación `3.3e-8`) con tensión de von Mises `2.4e-7 Pa` (cero); la barra empotrada lee |σ| = EαΔT = 24 MPa con error relativo cero; una ley elástica plana en el tipo bidireccional se rechaza por nombre nombrando su THERMAL_EXPANSION_COEFFICIENT faltante; y el caso escalonado bidireccional preflighta limpio (0 errores, 0 avisos) y resuelve un campo lineal estacionario 300→400 K de malla compartida hasta `9e-5 K`, con su expansión media en la punta `0.00068193 m` coincidiendo con la integral analítica `0.00068220 m` dentro de 0,04 %.

## Tipos de elemento y la malla del caso

Los solvers Kratos esperan nombres concretos de bloque de elemento/condición en el mdpa, y su malla puede nombrarse para otra física (o venir de un mallador genérico). Cada tipo de problema declara lo que su solver necesita, y **Generate comprueba la malla**: cuando cualquier nombre de bloque difiere, una copia renombrada **`<name>_case.mdpa`** se escribe junto a la original (que permanece intacta) y `model_import_settings.input_filename` apunta a ella. Una notificación lista los renombres; los bloques `Properties` se preservan tal cual.

- **Structural** no tiene reemplazo de elemento del lado del solver, así que se requieren nombres concretos: el campo **Element formulation** elige una de las formulaciones sólido (lagrangiano pequeño/total/actualizado, mixta, OSS, Q1P0, SPRISM, axisimétrica), viga, cercha y cable, lámina y membrana, o masa discreta puntual/línea/superficie, muelle y buje, y cada una nombra exactamente las formas de bloque que Kratos registra para ella. El selector de **material law** solo ofrece las leyes escritas para la formulación elegida: lineal elástica (sólido 2D/3D, axisimétrica, viga, cercha y cable, lámina, membrana, masa puntual, muelle, buje, masa línea y superficie) más las leyes hiperelásticas, de plasticidad (isotrópica, cinemática, de deformación finita, J2), daño y viscosas de `ConstitutiveLawsApplication` para sólidos y láminas —las leyes de fábrica escriben sus claves `law_type`/`yield_surface`/`plastic_potential` y meten la aplicación en los requisitos del driver—. Generate rechaza un bloque de malla para el que la formulación no tiene elemento en lugar de inventar un tipo Kratos. Los bloques de condición superficie/línea se vuelven `SurfaceLoadCondition3D3N` / `LineLoadCondition2D2N`. **Las cargas puntuales, de momento y móviles** no necesitan bloques de condición en la malla: asignarlas reemite los nodos de la parte (o entidades línea) como bloques `PointLoadCondition` / `MovingLoadCondition` en un SubModelPart hermano al que apunta el proceso —una carga móvil viaja a lo largo de las líneas de la parte a su velocidad desde su origen—. Los **análisis** cubren dinámica estática, implícita y explícita (diferencias centrales o multi-etapa, sin solución de sistemas), autovalores (solver de autovalores elegible, descomposición modal opcional y normalización de masa —todo necesitando `LinearSolversApplication`—) y respuesta armónica: superposición modal para las cargas regulares, o una solución compleja directa sobre las partes de carga real (`Point load`) e imaginaria (`Imaginary point load`) asignadas (necesita `LinearSolversApplication` para `pardiso_lu_complex`)—.
- **Fluid** (y sus variantes), **Convection-Diffusion**, **Potential Flow** y **Shallow Water** reemplazan elementos internamente, así que sus mallas reciben nombres *genéricos* (`Element3D4N`, `WallCondition3D3N`, `SurfaceCondition3D3N`, `LineCondition2D2N`).
- Los bloques de condición puntuales (de un nodo) nunca se renombran —sus nombres son específicos de carga (p. ej. `PointLoadCondition3D1N`)—.

Si la malla ya coincide, no se hace copia y el caso apunta al mdpa original. (Esa condicional aplica solo a fuentes `.mdpa`: cualquier otro formato siempre se convierte, así que una fuente `.vtu` o `.msh` recibe un `<name>_case.mdpa` aun cuando ningún bloque necesitara renombrarse. Una malla convertida no porta `Properties` tal cual —como toda otra exportación de formato extranjero— y una fuente sin SubModelParts produce un caso sin nada a lo que adjuntar condiciones ni materiales, lo que Generate informa como una advertencia.)

### Mallas térmicas y eléctricas

Estos casos se resuelven siempre con triángulos o tetraedros. Generate divide cuadriláteros, hexaedros, cuñas y pirámides en la malla del caso, porque Kratos integra sus elementos de difusión de 4 y 8 nodos en un solo punto. Un caso estacionario con 30 × 30 hexaedros terminó sin error con temperaturas de ±3,5 × 10¹⁰ cuando la respuesta está entre 0 y 1.

Donde se tocan dos materiales, la malla del caso repite los nodos compartidos y une las copias. Kratos lee la conductividad en los nodos, así que un nodo compartido daría a ambos lados el valor de un solo material. Con nodos separados, dos capas con conductividades 50 : 1 siguen el perfil exacto. Estas uniones no funcionan con MPI. Los tipos de problema de orden reducido tampoco pueden usarlas, y Generate avisa cuando sus materiales se tocan.

Los casos de flotabilidad y de transferencia de calor conjugada aplican los mismos pasos a la malla del fluido y a la del sólido. En un caso **Thermo-Mechanical** la estructura conserva sus elementos, y `kkss_thermal_copy.py`, junto al caso, corrige la copia térmica de la malla al empezar el cálculo. Esa copia necesita elementos de primer orden.

### Hexaedros en casos de flujo

Una malla de flujo de hexaedros se resuelve tal cual con **Quasi-static VMS**, **FIC** y **Stokes**. Kratos no tiene hexaedros para sus otras formulaciones, y su condición de pared solo existe para triángulos. Por eso Generate corta las celdas en tetraedros en la malla del caso cuando:

- la formulación es otra, o **Element integrates in time** está activado;
- una salida tiene una presión distinta de cero, o hidrostática;
- hay asignada una ley de pared, y+ de pared, una frontera periódica o coeficientes aerodinámicos;
- la malla tiene más de una forma de celda.

Un aviso da el motivo. Las entradas, las paredes con y sin deslizamiento, las salidas a presión cero y la fuerza sobre una pared funcionan con hexaedros. Los cuadriláteros en 2D siguen la misma regla para la formulación y las formas de celda. Active **Orthogonal subscales** cuando el caudal de entrada y de salida de un tubo deba cuadrar bien: en la [T de tubos](https://github.com/loumalouomega/KKSS/blob/master/doc/guide/tutorial-pipe-tee.md) reduce la diferencia del 1,0 % al 0,2 % con la misma malla.

Los demás casos de flujo siguen los elementos que tiene Kratos:

| Caso | Hexaedros | Cuadriláteros |
|---|---|---|
| Flujo turbulento, de dos fluidos, embebido, de superficie libre y potencial | se cortan | se cortan |
| Flotabilidad y transferencia de calor conjugada | se cortan, como [toda malla térmica](#mallas-termicas-y-electricas) | se cortan |
| Flujo compresible | – | se conservan sin captura de choques y con **Entropy based**, se cortan con **Physics based** |
| Aguas someras | – | se conservan para **Linear waves** con BDF, si no se cortan |
| Fluido de un caso de orden reducido, fluido-estructura o CoSimulation | se cortan | como en Fluid |

En un caso acoplado la estructura conserva sus hexaedros. Para **Fluid-Structure Interaction** en 3D solo se cortan en triángulos las caras de su interfaz, porque Kratos las copia como triángulos. Ahí se rechazan las caras con nodos en medio de sus aristas, así que malle la estructura con celdas lineales.

Las familias `hexahedra` de `scripts/verify-fluid/run.mjs` resuelven un canal con solución conocida de cada una de estas formas, también con un flujo turbulento y con una placa debajo.

### Mallas refinadas en parte

**Refine** en Mesh puede dividir solo algunos hexaedros o cuadriláteros de una malla. Los nodos nuevos en las aristas y caras de los vecinos sin dividir son nodos colgantes, atados a las esquinas que los rodean. Generate ata lo que el caso resuelve: el desplazamiento en un caso estructural, la temperatura en uno térmico. No hay que elegir variables.

| Se acepta | Se rechaza |
|---|---|
| Sólidos estructurales (pequeños desplazamientos, B-bar, deformación mixta, lagrangiano total, axisimétrico de pequeños desplazamientos) en análisis estáticos, dinámicos implícitos y de autovalores | Láminas, vigas, lagrangiano actualizado, pandeo, frecuencias bajo carga, análisis armónico, sísmico y explícito, contacto, **Rests on** |
| Conducción de calor, estacionaria y transitoria, con varios materiales | Resistencia de contacto, casos acoplados, electrostática, flujo y todos los demás tipos de caso |

Nada se ejecuta con MPI si hay nodos colgantes. El rechazo dice el motivo; refine la malla completa o ejecute **Simplexify** antes de refinar una parte.

En los casos aceptados un desplazamiento o una temperatura lineal sale exacto a través del borde. Un caso térmico corta los hexaedros en tetraedros, así que Generate elige las diagonales de una cara gruesa para que coincidan con las caras pequeñas que tiene encima, y ata su nodo central a los dos extremos de esa diagonal. Con ataduras a las cuatro esquinas la temperatura se desviaba 0,16 K en un campo de 84 K.

**Fuerzas en un apoyo.** Kratos escribe en cada nodo solo las fuerzas de sus propios elementos, y parte de la fuerza de un apoyo queda entonces en los nodos atados a él. En un voladizo con dos celdas refinadas en el empotramiento, las reacciones sumadas en él eran un 34 % demasiado altas. `kkss_tied_reactions.py`, junto al caso, las lleva tras cada paso a los nodos a los que pertenecen. Hace lo mismo con los enlaces rígidos, la simetría cíclica y el flujo de calor por una cara a temperatura fija.

Comprobado con Kratos 10.4.3 mediante el ítem `hanging` de `scripts/verify-structural/run.mjs` y `scripts/verify-thermal/run.mjs`.

## Ejecutar y mirar resultados

**Run case** regenera los archivos y abre un terminal nombrado `Kratos: <case>` con el entorno configurado, ejecutando `python MainKratos.py` en el directorio del caso. La salida del solver se transmite en el terminal; `Ctrl+C` lo interrumpe.

**Open results** abre el primer archivo en `vtk_output/` con la vista previa VTK. Como la vista previa vigila su carpeta, la línea temporal crece automáticamente cuando el solver escribe más pasos —puede mirar la solución evolucionar mientras corre—.

Las tres acciones también están disponibles desde la Paleta de comandos: **Kratos Case: Generate Case Files**, **Kratos Case: Run Case**, **Kratos Case: Open Results**.

## Verificar los casos fluidos contra un solver

`scripts/verify-fluid/run.mjs` ejecuta un caso pequeño por familia fluida a través de la misma ruta `caseRun` que usa la barra lateral —generar, lanzar, `case_status`— e informa pasa/falla/omite por familia:

```
node scripts/verify-fluid/run.mjs --list
node scripts/verify-fluid/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

Las familias `hexahedra`, `slip`, `shallow-water` y `formulas` se comparan con soluciones exactas: un canal, una curva con una pared sin fricción, ondas en una cubeta y 15 fórmulas. Las demás son las formulaciones Fluid monolítica, de paso fraccionario, Stokes y débilmente compresible, los casos embebido y dos fluidos, los tres modelos de turbulencia RANS en un canal, y la esfera de túnel de viento sobre la malla del asistente. Cada una usa una malla diminuta y unos pocos pasos: una corrida de humo que prueba que el `ProjectParameters.json`, los materiales y `MainKratos.py` generados son aceptados y corren hasta completarse, no un benchmark de física. Una familia cuyas aplicaciones Kratos no están instaladas se omite con los nombres faltantes (salida 0); una familia que falla sale 1 con el log; sin Kratos en absoluto sale 2. El informe se escribe a `verify-fluid.json` en el directorio de salida.

Dos bugs ascendentes de Kratos salieron a través del arnés. BDF2 monolítico con un elemento clásico (QSVMS/DVMS/VMS/FIC simples) segfaulta Kratos de stock, así que el esquema temporal predeterminado de Fluid es Bossak (el predeterminado propio del solver de Kratos); la familia monolítica ejecuta QSVMS simple con Bossak, y la familia débilmente compresible (cuyo elemento integra en el tiempo) conserva BDF2. La opción BDF2 permanece exactamente como la usan las propias pruebas de Kratos, y una familia vigila el fallo. Kratos 10.4.3 pide su solver serial de dos fluidos con un nombre que no distribuye (`navier_stokes_two_fluid_solver`; solo existe el plural), así que todo caso **Two Fluids** terminaba al instante. El `MainKratos.py` de esos casos aporta ahora el nombre, y no hay que cambiar nada en Kratos.

**El y+ de pared necesita las reacciones del solver.** El monitor de y+ de pared se calcula desde la `REACTION` de la pared, así que un caso que lo asigna activa `compute_reactions` para el solver —sin ellas el proceso de y+ lee una variable que nadie escribió y la corrida muere en el primer paso temporal—. El propio y+ es una variable de **condición** en Kratos (se calcula por cara de pared, desde el elemento padre de esa cara), así que lo escribe una segunda salida VTK tipada por condición sobre la propia parte de la pared —un archivo junto a la salida volumétrica, que retiene las caras de la pared—. Pedir el y+ a la salida volumétrica como dato nodal escribe una columna de ceros, porque los nodos nunca lo portan. Un SubModelPart cuya lista de nodos no cubre los nodos que usan sus conditions hace que esa salida de condición estrelle Kratos, así que una parte de pared debe listar cada nodo que sus conditions tocan.

## Verificar los casos compresible, embebido, superficie libre, flotabilidad y calor conjugado

`scripts/verify-gid-flows/run.mjs` genera cada caso con `case_generate`, lo resuelve con una instalación real de Kratos y comprueba la física de los resultados escritos (verificado en Kratos 10.4.4):

| Familia | Qué se comprueba |
|---|---|
| Compressible Fluid (paso adaptativo y fijo) | una corriente libre uniforme permanece exactamente uniforme (densidad, velocidad, presión) |
| Compressible Fluid (sonido) | una onda de sonido pequeña en una caja cerrada de 1 m ha cambiado de extremo tras el tiempo `L / c`, con el 98 al 99 % de su altura, sobre triángulos y sobre cuadriláteros |
| Embedded Fluid | una esfera descrita solo por un campo `DISTANCE` acelera el flujo a su alrededor, con arrastre positivo y fuerza lateral despreciable |
| Free Surface | una columna de agua que colapsa por gravedad: el frente avanza y la columna baja |
| Buoyancy | una cavidad calentada diferencialmente forma un rollo de convección dentro de las temperaturas de pared |
| Conjugate Heat Transfer | la temperatura de la interfaz es continua y el sólido caliente calienta el fluido |

Tres cosas que mostraron estas corridas y que importan al preparar un caso propio:

- **Los dominios fluidos cerrados necesitan una referencia de presión.** Sin salida, la presión queda definida solo salvo una constante y Kratos escribe campos `NaN` aun saliendo con código 0. Generate avisa; asigne una *Outlet* (un nodo, valor 0) como referencia.
- **El signo de `DISTANCE` en Embedded Fluid.** Kratos lo lee negativo en el fluido, lo contrario de una distancia con signo al cuerpo. La opción **Distance sign** (por defecto: negativo dentro del cuerpo, como lo escribe `sdfDistance`) lo invierte en la malla del caso generada; elija *negativo en el fluido* si su malla ya sigue la convención de GiD.
- **Free Surface requiere compilar desde fuente.** `FreeSurfaceApplication` no se distribuye en ninguna rueda de PyPI y en 10.4.4 no compila sin parchear (`edge_data.h` y `edgebased_levelset*.h` reciben sus variables por referencia no constante). La familia se omite si la aplicación no puede importarse.

## Casos de GeoMechanics

Asigna **Soil** al cuerpo poroso, **Fixed displacement** a los apoyos y al menos una condición de presión de agua: uniforme (0 = drenado; las presiones de poro de Kratos son negativas en compresión), **Hydrostatic** bajo un nivel de agua, o una **Phreatic line**. Las cargas son una carga lineal (2D) o superficial (3D) sobre conditions de contorno, y **Excavated soil** quita una parte en una etapa adicional. Cada etapa es su propio archivo `ProjectParameters` y `MainKratos.py` los ejecuta en orden; la última escribe `vtk_output` y las anteriores `vtk_output_<etapa>`. Las conditions de carga se reordenan en la malla del caso para coincidir con el borde o cara de su elemento, como exige el solver.

Dos límites medidos: el procedimiento K0 necesita un suelo Mohr-Coulomb (con uno elástico lineal deja un sistema singular), y la aplicación no tiene ley Cam-Clay modificada propia. La presión de poro solo drena donde lo indiques: tras excavar, pon la condición de presión en una parte que sobreviva.

`scripts/verify-geomechanics/run.mjs` comprueba los casos con Kratos 10.4.4: consolidación de Terzaghi con RMSE de presión de poro 0.005 y asiento al 1 %, perfil lineal exacto de filtración estacionaria y levantamiento del fondo de una excavación tras una etapa K0.

## Verificar los casos estructurales contra un solver

`scripts/verify-structural/run.mjs` ejecuta casos estructurales generados a través de la misma ruta `caseRun` y comprueba los ítems de aceptación del roadmap:

```
node scripts/verify-structural/run.mjs --list
node scripts/verify-structural/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

El ítem 56 ejecuta una rampa estática de carga puntual y un desplazamiento `csv_table`; el ítem 89 resuelve un problema de autovalores de voladizo con autovectores normalizados por masa y lee su masa modal mediante `case_modes`; el ítem 92 mapea la presión del tutorial fluido del cilindro sobre una presión de superficie estructural y comprueba la fuerza resultante y el rechazo de fuente descubierta; el ítem 95 comprueba un muelle a tierra, una masa puntual, un enlace rígido a través de un hueco y dos vigas unidas por un enlace rígido frente a un cálculo a mano; el ítem 96 compara una placa plana `[0/90]s` laminada con CLT y comprueba que una capa a resistencia lee índice de fallo 1; el ítem 98 comprueba las tensiones radial y circunferencial de la corona rotante frente a la forma cerrada; el ítem 99 compara un sector cíclico de 45° con el anillo completo y la solución de Lamé, y sus modos de vibración con los del anillo; el ítem 103 libera un voladizo con una velocidad inicial y ajusta su relación de amortiguación desde los picos de desplazamiento de la punta; el ítem 107 comprueba el patch test de error de tensión, la interfaz de dos materiales y los refinamientos de placa con agujero; el ítem 110 ejecuta el barrido de mesa vibradora con 2 % de amortiguamiento y comprueba frecuencia de pico, amplificación y límite estático; el ítem 120 compara cargas de pandeo con soluciones analíticas y comprueba que una pieza en tracción no recibe un número; el ítem 154 compara las frecuencias de una barra en tracción y en compresión con la solución analítica; el ítem 155 compara los pasos de carga acortados con 60 pasos pequeños en láminas, sólidos, caucho y plasticidad, y comprueba que se informa de una carga que la barra no puede soportar; el ítem 158 comprueba los apoyos que solo empujan: una viga sobre tres apoyos lleva la mitad de la carga en cada uno de los dos primeros y nada en el tercero; el ítem 159 suelta sólidos, vigas y láminas desde una forma flexionada y comprueba que conservan su energía durante diez oscilaciones y que se informa de un paso de tiempo grueso; el ítem `axisymmetric` comprueba que las cargas de un tubo axisimétrico actúan en toda la circunferencia; el ítem `hanging` compara mallas refinadas en parte con mallas completas: desplazamientos lineales, caída libre, modos de vibración, flexión y fuerzas en los apoyos; el ítem `laws` somete a cortante un bloque de cada elemento sólido, con cada ley de material que se le ofrece, y compara la fuerza. Necesita `StructuralMechanicsApplication`, `LinearSolversApplication` y `FluidDynamicsApplication`, imprime PASS/FAIL por comprobación, escribe `verify-structural.json` en el directorio de salida, y sale con 2 cuando el entorno Kratos no es utilizable.

### Diagramas estáticos de vigas

Abre `beam-results.jsonl` en el diseñador de secciones. En vigas CrLinear de dos nodos con Kratos 10.4.3, FORCE y MOMENT se sitúan al 25 %, 50 % y 75 % de la longitud original. El exportador invierte el signo de Mz en 2D para coincidir con Timoshenko lineal. Vuelve a calcular los pórticos espaciales antiguos para corregir las posiciones.

Para una viga orientada hacia +X con carga puntual hacia abajo, Mz es negativo en el empotramiento izquierdo de un voladizo y positivo en el centro de una viga simplemente apoyada con carga central. El visor muestra las muestras sin extrapolarlas a los extremos.

En 3D, un voladizo orientado hacia +X con carga hacia −Z en la punta tiene Vz negativo y My positivo. El exportador de Timoshenko lineal invierte BENDING_MOMENT_Y de Kratos 10.4.3 para coincidir con CrLinear y la fórmula de tensiones. Vuelve a generar y ejecutar los casos anteriores de Timoshenko lineal 3D antes de interpretar My o las tensiones. Un par positivo produce T positivo y un giro según la regla de la mano derecha alrededor de +X.

### Rótulas en los extremos de vigas

Para vigas CrLinear estáticas de dos nodos, el controlador lee los giros de flexión liberados en `CONDENSED_DOF_LIST` de cada elemento. En `beam-results.jsonl`, el par opcional `releasedAxes` sigue el orden de los nodos. Por ejemplo, `["z", "yz"]` libera el giro local z al inicio y ambos giros de flexión al final. Una cadena vacía indica que no se ha registrado ninguna liberación en ese extremo. Los archivos antiguos carecen de esta información. Un momento nulo por sí solo no identifica una rótula.

El ensayo `caseBeamResults.test.js` aplica 1000 N en el centro de una luz de 2 m. Al extrapolar las muestras interiores de cada elemento se obtienen magnitudes de 0 N·m en la rótula, 312,5 N·m en el centro y 375 N·m en el empotramiento.

Ejecuta `python scripts/verify-structural/beam_releases.py` desde el repositorio de Problemtypes con Kratos Structural Mechanics 10.4.3. En un caso, asigna [Hinged ends](#extremos-articulados).

El ensayo usa dos elementos sobre X y una carga puntual P en el centro de una luz L. Mantiene fijos los giros nodales de los apoyos y cambia solo `CONDENSED_DOF_LIST` en el elemento. La rótula reduce la magnitud del momento de PL/8 a cero y aumenta la flecha central de PL³/(192 EI) a 7PL³/(768 EI).

Los índices empiezan en cero. En `CrLinearBeamElement2D2N` se usa 2 al inicio y 5 al final. En `CrLinearBeamElement3D2N` los giros en torno a los ejes locales 2 y 3 usan 4 y 5 al inicio, 10 y 11 al final. Se verificaron Skyline LU y gradiente conjugado. Los elementos de dos nodos `CrBeamElement` y `LinearTimoshenkoBeamElement` conservaron la respuesta empotrada en este ensayo estático lineal. No se verificaron estrategias dinámicas ni no lineales.

## Verificar los casos térmicos, termo-mecánicos y multi-etapa contra un solver

`scripts/verify-thermal/run.mjs` ejecuta casos térmicos, termo-mecánicos y multi-etapa generados a través de la misma ruta `caseRun` y comprueba los ítems de aceptación del roadmap:

```
node scripts/verify-thermal/run.mjs --list
node scripts/verify-thermal/run.mjs --install ~/src/Kratos/bin/Release --timeout 180
```

El antiguo ítem 57 del roadmap ejecuta una secuencia estructural de dos etapas (lineal y luego estática no lineal, comprobando ambas carpetas de salida, registros de convergencia etiquetados por etapa y desplazamiento en la punta coincidente), un calentamiento transitorio dividido en dos etapas de convección-difusión cuyos fotogramas coinciden exactamente con una referencia de una sola etapa, y el rechazo ordinario de preflight cuando un SubModelPart asignado se elimina de la malla. El antiguo ítem 58 ejecuta un caso térmico transitorio desde el campo lineal `300 + 10*x`, tanto como expresión como fuente de campo espacial muestreada sobre una malla más fina de nueve nodos, y comprueba que su primer fotograma de salida informa los mismos valores lineales. El antiguo ítem 68 resuelve las barras termo-elásticas libre y empotrada, comprueba el rechazo de la ley elástica plana por nombre, preflighta limpio el caso bidireccional de malla compartida y resuelve su campo estacionario 300→400 K y su expansión. El antiguo ítem 108 ejecuta la placa de 100 × 100 × 2 mm a 5 W vertical y tumbada, con y sin radiación, comparando su temperatura media y su h media con las correlaciones a mano (dentro de 0,1 K y 0,1 W/m²K). El antiguo ítem 109 resuelve dos bloques en serie con una capa de resistencia de contacto frente a la fórmula de conducción en serie y comprueba el límite conforme R = 0 de contacto perfecto y el rechazo de resistencia cero. Necesita `StructuralMechanicsApplication`, `ConvectionDiffusionApplication`, `LinearSolversApplication` y `ConstitutiveLawsApplication`, imprime PASS/FAIL por comprobación, escribe `verify-thermal.json` en el directorio de salida, y sale con 2 cuando el entorno Kratos no es utilizable.

El antiguo item 128 del roadmap comprueba **Electrostatics** en Kratos 10.4.3. Las esferas concéntricas coinciden con 4πε·ab/(b−a) con un error menor del 0,3 %. Placas con dos dieléctricos, un conductor mallado, una carga volumétrica y una carga superficial coinciden con sus fórmulas cerradas. Dos esferas de radio 100 mm con centros a 600 mm, comprobadas a mano con el contorno exterior a 4 m, dan 7,17, 6,80 y 6,77 pF en mallas cada vez más finas frente a 6,68 pF. Con el contorno exterior a solo 1 m, el mismo par da 6,46 pF si está aislado y 6,95 pF si está a tierra.

El antiguo item 135 del roadmap comprueba **Resistive (Joule) heating** en Kratos 10.4.3. El cable de acero aislado del ejemplo de FreeCAD lleva 2,387 A/mm² durante 50 s y alcanza 351,09 K, el valor que da J²t/(σρc). Un cable con los extremos refrigerados está σV²/8k más caliente en el centro. Un cable de cobre cuya resistencia crece con la temperatura se estabiliza a menos de un 0,01 % del balance a mano, con corriente dada y con tensión dada. Una corriente excesiva, un terminal sobre un aislante y un circuito abierto se rechazan indicando el motivo.

El antiguo item 160 del roadmap comprueba la conducción en los casos acoplados frente al perfil exacto. Los casos termo-mecánicos con hexaedros y con dos capas de 50 : 1 coinciden a menos de 0,0001 K, cuando antes se desviaban 1,4 K y 2,0 K. El fluido en reposo de un caso de flotabilidad coincide a menos de 0,04 K, y una pared de dos materiales junto a un fluido en reposo en un caso conjugado a menos de 0,02 K. La comprobación conjugada necesita `FSIApplication` y `MappingApplication`.

El ítem `hanging` calienta bloques refinados en parte. Una temperatura lineal es exacta en el caso estacionario, dos capas de 50 : 1 refinadas a cualquier lado siguen el perfil exacto, y el calor a través de una pared es correcto también en una cara con nodos colgantes.

El ítem `steps` calienta un bloque de 4.096 hexaedros con pasos de 1 s. Crank-Nicolson deja oscilaciones y el caso avisa de ellas, Backward Euler alcanza la temperatura lineal exacta, y Crank-Nicolson también, a menos de 0,001 K, con el paso que indica el aviso. Un caso termo-mecánico admite el mismo ajuste.

## Verificar casos de simetría, ALE, contacto y remallado adaptativo contra un solver

Cuatro scripts ejecutan estos casos generados a través de la misma ruta `caseRun`, imprimen PASS/FAIL por comprobación y escriben su informe `verify-*.json` en el directorio de salida:

```
node scripts/verify-symmetry/run.mjs --install ~/src/Kratos/bin/Release
node scripts/verify-fsi-ale/run.mjs --python <python> --mok-dir <carpeta del tutorial FSI Mok> --steps 3
node scripts/verify-contact/run.mjs --install ~/src/Kratos/bin/Release
node scripts/verify-adaptive/run.mjs --install ~/src/Kratos/bin/Release
```

El arnés de simetría (antiguo ítem 24 del roadmap) refleja dos veces un resultado de cuarto de placa y compara cada nodo compartido contra una corrida de placa completa: 81/81 nodos coinciden componente a componente con diferencia máxima 0, incluido el rango de `Ux` de signo opuesto `−4,76e-9…4,76e-9`; una tubería axisimétrica revolucionada conserva los campos escalares constantes en 12 capas (diferencia máxima 0), rota el desplazamiento a componentes radial/axial (error radial máximo `1,7e-18`, axial 0, circunferencial máximo `1,9e-10`) y mapea los 300 nodos copia a los nodos fuente 1–25. La comprobación de selección de copia en el navegador es `scripts/screenshots/check-mirror-view.mjs`. El arnés ALE (antiguo ítem 46 del roadmap) ejecuta la configuración tutorial FSI Mok durante tres pasos acoplados a fotogramas VTK del fluido, confirma `MESH_DISPLACEMENT` no nulo (`1,32e-6`), y `mesh_ale_quality` informa ningún elemento invertido en ninguno de los 3 fotogramas y peor calidad de forma relativa `0,999992` (`minMeasureRatio` `0,999975`) sobre 9795 elementos; necesita los assets del tutorial Mok de KKSS (`--mok-dir` o `KRATOS_MOK_FSI_DIR`). El arnés de contacto (antiguo ítem 55) y el adaptativo (antiguo ítem 67) ejecutan las comprobaciones de tying/Hertz y en forma de L descritas en sus guías: los bloques no coincidentes ligados igualan el desplazamiento de bloque único hasta 0,363 % (límite 2 %), semianchura Hertz ajustada 0,50332 frente a analítica 0,5 (0,664 %), y la forma en L adaptada de 54 a 405 elementos con objetivo 400, con razón de densidad en esquina 1,546, los seis SubModelParts de frontera conservados no vacíos, y el error global de la siguiente resolución cayendo de `4,76e-10` a `1,88e-10` (suma de indicadores `2,666e-9` a `2,632e-9`). Los scripts de simetría, contacto y adaptativo necesitan `StructuralMechanicsApplication` y `LinearSolversApplication` (`ContactStructuralMechanicsApplication` para contacto; la configuración FSI Mok también necesita `FSIApplication`, `FluidDynamicsApplication`, `MappingApplication` y `MeshMovingApplication`).

## Verificar casos de optimización y ROM contra un solver

`scripts/verify-optimization-rom/run.mjs` ejecuta la matriz de controles/ROM de optimización y los casos de aceptación de optimización de forma con movimiento de malla y ROM mejorado (`--item 18|77|all`):

```
node scripts/verify-optimization-rom/run.mjs --python <Python de optimización> \
  --rom-python <Python con RBF> --rom-env PYTHONPATH=<build> \
  --rom-env LD_LIBRARY_PATH=<mkl-libs>:<build>/libs --item all
```

El antiguo item 18 del roadmap (10/10 comprobaciones en Kratos 10.4.4): una corrida de optimización por control baja la energía de deformación del control de material `9,311305764e-3 → 9,187224437e-3` (4 filas, fotogramas `Structure.Solid_0_0.vtm` y serie), la masa del control de grosor `39,25 → 39,00686546` (filtro implícito + proyección sigmoidal adaptativa, penalización 1), la masa del control de forma `3925 → 2540,049134` (filtro lineal explícito radio 0,4, amortiguación `nearest_entity`/coseno sobre `Structure.Support` `[true,true,true]`, sin movimiento de malla) y la energía de deformación SIMP `9,49539942e-8 → 9,41857341e-8` (penalización densidad 1 / Young 3, 2 materiales); ROM + HROM estructural entrena 17 corridas con etapas `["ROM","HROM"]`, un modo, valor singular 1, HROM de 1 elemento/1 condición y pesos, `rom_data/*`, `vtk_output_ROM_Fit0` y restaura `StructuralMaterials.json` (módulo de Young `2.1e11`); los ROM térmico/fluido/flujo potencial restauran entradas sin cambios (`300`, `2`, `0.1`) con `rom_data/` y salidas VTK válidas (el flujo potencial usa un cuadrado de triángulos 2D con frontera cerrada); un **Stop** detiene limpiamente la optimización (salida 0, `[stop requested - finalizing]`, resumen bien formado) y el ROM (salida 0, `[stop requested - the ROM database is partial]`, resumen `stopped:true`, `runs:1`, `train:300`, `singularValues:false`, materiales restaurados). Las fixtures capturadas por el solver viven bajo `src/test/fixtures/optimization/` y `src/test/fixtures/rom/`, fijadas por `optimizationSummary.test.ts`, `romResults.test.ts` y `mcpOptimizationRom.test.ts`. La optimización de forma con el movimiento de similitud estructural de MeshMovingApplication termina con masa `3925 → 3576,084475 kg` y ningún fotograma de campo de diseño invertido a través de la serie de calidad de malla del antiguo item 46 (peor razón de forma `0,8887`, `minMeasureRatio` `0,7819`), mientras el mismo paso con movimiento solo de superficie de diseño invierte 6 elementos en el fotograma 2 (peor razón de forma `−1,123`); una importación bloqueada de `MeshMovingApplication` se rechaza por nombre. La corrida ROM RBF necesita una build actual de Kratos master con `rbf_enhanced_settings` (10.4.4 rechaza el bloque): un ROM estructural Galerkin RBF entrena 6 muestras (14 corridas, 6 gdl ROM) con `projectionStrategy: "galerkin_rbf"`, escribe `RightBasisMatrix.npy`/`SingularValuesVector.npy` y 6 carpetas de salida ROM, y registra `Table RBF created successfully.` y entrenamiento `RBF-PROM`; bloquear TensorFlow rechaza el entrenamiento ROM ANN por nombre. El script necesita `OptimizationApplication`, `MeshMovingApplication` y `StructuralMechanicsApplication` en el Python de optimización y `RomApplication` más `StructuralMechanicsApplication` en el Python ROM. Imprime PASS/FAIL por comprobación y escribe `verify-optimization-rom.json`.
## Verificar casos DEM y MPM contra un solver

`scripts/verify-dem-mpm/run.mjs` ejecuta cada incremento DEM y MPM entregado a través de `caseRun` contra Kratos 10.4.4 (necesita `DEMApplication` y `MPMApplication`):

```
node scripts/verify-dem-mpm/run.mjs --python <Python de Kratos> --timeout 180
```

Las 11 comprobaciones cubren `checkInstall` rechazando un Python sin `DEMApplication`/`MPMApplication` antes de generar sin escribir archivos; esferas DEM sembradas y círculos 2D sobre paredes rígidas leídos por el lector nativo GiD `.post.bin` con `VELOCITY` y `RADIUS` Nodal; entradas simples, de cúmulo incorporado y `.clu` personalizado; cúmulos preubicados incorporados/personalizados; documentos cuerpo/retícula MPM y elasticidad lineal con salidas `mpm_vtk_output_process`; frontera de deslizamiento (fricción) y carga puntual de partícula; acoplamiento de interfaz Dirichlet/Neumann con parámetros válidos del proceso; Dirichlet de partícula (deslizamiento), formulaciones axisimétrica y UP; leyes hiperelástica, fluido newtoniano, Mohr-Coulomb (perfecta y con ablandamiento) y Borja Cam-Clay; y la sonda de leyes diferidas (Johnson–Cook registrado pero explícito-solamente, ninguna ley Hencky perfectamente plástica de von Mises registrada, Borja/Mohr-Coulomb registrados). Cada comprobación de solver afirma código de salida 0 y sus detalles de archivos/resultados generados; el informe se escribe en `verify-dem-mpm.json`. La mitad de visor es `scripts/screenshots/check-dem-particles.mjs` sobre `src/test/fixtures/gid-post/dem_spheres.post.bin`: comprueba las esferas 4/4 autoactivadas desde `RADIUS`, el coloreado de contorno VELOCITY-Z, el cambio a By radius, ningún mensaje de edición y ningún error de página.

## Verificar casos acoplados FSI/CoSimulation y monitores vivos del solver

`scripts/verify-coupled/run.mjs` ejecuta el caso FSI Mok de pared y el mismo caso mediante CoSimulation débil y fuerte+ALE contra Kratos (necesita `FSIApplication`, `CoSimulationApplication`, `MappingApplication`, `MeshMovingApplication`, `FluidDynamicsApplication`, `StructuralMechanicsApplication` y `LinearSolversApplication`). Sus 5 comprobaciones pasan: FSI Mok termina 3 pasos acoplados con iteraciones de acoplamiento `[10,5,3]`, veredicto `converged` y residual final `5.6707e-9`; CoSimulation débil termina en 16,6 s con veredicto `unavailable`; CoSimulation fuerte+ALE termina con iteraciones `[1,3,2]` y residual `1.881e-6`; las filas de salida aisladas atribuyen tres archivos cada una a Fluid y Structure; y los seis recibos de resultados congelados se verifican. Los registros de convergencia acoplados se capturan como `src/test/fixtures/convergence/{fsi_mok,cosim_mok_weak,cosim_mok_strong}.jsonl` y se fijan en `coupledConvergenceFixtures.test.ts` y `coupledOutputs.test.ts`.

`scripts/verify-monitors-convergence/run.mjs` (3 comprobaciones) verifica los monitores vivos del solver y los adaptadores de convergencia: un caso térmico de 16×16 triángulos escribe su primera fila viva a 0,174 s antes de cualquier fotograma guardado (`vtkAtFirstLive: 0`), informa `liveAvailable: true` / `liveRows: 4` durante la corrida (`status: "detached"`, guardados no disponibles), y luego termina con 4 fotogramas guardados y 208 filas vivas (200 filas de historia a intervalo 1 + 8 filas de media superficial a intervalo 25), cuatro pasos compartidos por monitor coincidiendo con la evaluación de fotogramas guardados hasta diferencia relativa máxima `1.428e-12` (historia) y `1.4788e-11` (superficie), mientras un monitor de coordenada no soportado informa su razón en lugar de un valor; un tipo de problema JS de usuario recibe `kkss.generic-convergence` y una corrida real de Kratos converge en 3 pasos con 4 registros; los drivers Buoyancy y CHT portan `kkss.buoyancy-convergence`/`kkss.cht-convergence`; y un caso de optimización informa `available: false, supported: false` nombrando `case_optimization` y el adaptador no soportado. Las fixtures de convergencia reales de Kratos `kratos10.4.4_converged.jsonl`, `kratos10.4.4_not_converged.jsonl` y `kratos10.4.4_killed.jsonl` están fijadas en `convergence.test.ts`.

## Verificar casos MPI/Trilinos

`scripts/verify-mpi/run.mjs` comprueba la variante MPI generada sobre una build de Kratos habilitada para MPI con `MetisApplication` y `TrilinosApplication` (aceptación del antiguo roadmap item 32). Genera un voladizo estructural y un canal fluido desde los tipos integrados, ejecuta cada uno con la base OpenMP y con `mpiexec -n 2` / `-n 4`, y compara los máximos y el rango de componentes con signo del último fotograma de cada rango contra la base. La corrida registrada del 2026-12-19 pasa las seis comprobaciones con diferencia relativa máxima `0` frente a una tolerancia `1e-5`: desplazamiento máximo estructural `0.01374795147835294 m` con rango x `±0.0021660491 m`, y velocidad máxima del fluido `1.0001103 m/s` con rango de velocidad x `0.99996597–1.0001103 m/s`. Un solucionador solo serial `LinearSolversApplication.sparse_lu` se rechaza por nombre antes de escribir ningún archivo. El arnés necesita una build habilitada para MPI y sale con código `2` si `mpiexec` no puede importar `KratosMultiphysics.mpi`, `MetisApplication` o `TrilinosApplication`. CoSimIO con un participante no Kratos sigue fuera de alcance hasta que una fixture real lo demuestre; véase [Simulaciones acopladas](./coupled-simulations).

## Compañero opcional de Python para conjuntos de datos y campos predichos

La build WASM de meshio++ no puede escribir sus formatos exclusivos de Python (`.pmsh`, `.zarr`, `.usd`), transmitir conjuntos de datos de entrenamiento ni ejecutar inferencia sustituta. La extensión puede usar un entorno **opcional** de Python que tenga `meshioplusplus` (con `zarr>=3` para escribir `.zarr`/conjuntos zarr, `pyarrow` para conjuntos parquet, `usd-core` para USD, `h5py` para HDF5) mediante tres herramientas MCP y la sonda de capacidades. Nada se empaqueta y la ausencia nunca se anuncia como disponibilidad: seleccione el intérprete con el argumento `companionPython` de la herramienta, si no `$MDPA_PYTHON_COMPANION`, si no el predeterminado de la plataforma. `mesh_capabilities` informa la versión de Python, la versión de `meshioplusplus`, lectores/escritores exclusivos del compañero, disponibilidad por capacidad (PMSH/Zarr/USD, exportación de conjuntos) y `missingDependencies` con paquete, módulo de importación y texto de error (por ejemplo `h5py` / `ModuleNotFoundError: No module named 'h5py'`, o `zarr>=3` cuando solo hay zarr 2.x).

- **`companion_mesh_convert`** convierte una malla a través del compañero, incluidos `.pmsh`, `.zarr` y `.usd`/`.usda`/`.usdc` como entrada o salida. La entrada debe existir y la salida no, la salida no puede sobrescribir ni estar dentro de la entrada, y la respuesta informa conteos de malla, advertencias, bytes/archivos almacenados, tiempo transcurrido y RSS pico. Es una transformación de archivos, no una afirmación de propiedad de corrida.
- **`companion_export_dataset`** transmite `paths` explícitos, un `pattern` glob, o un `resultPath` de corrida (con una vinculación `run` opcional de `plot_run_bind`) a un conjunto `parquet`, `zarr` o `hdf5` usando `meshioplusplus.write_dataset`, que mantiene una malla viva cada vez. Con una vinculación de corrida verificada las revisiones de recibo/fuente/compañeros se verifican antes y después de exportar (y una post-verificación fallida elimina la salida); sin una, la propiedad es explícitamente `unverified`. Se rechaza una salida dentro del directorio de la corrida verificada o que sobrescriba cualquier fuente. La respuesta informa columnas, conteo/vista previa de entradas, ruta del manifiesto, almacenamiento, advertencias, tiempo transcurrido, RSS pico y `streaming: true`.
- **`companion_compare_prediction`** carga un campo predicho desde una ruta separada de malla/conjunto y lo compara con un campo de resultado del solver. La referencia se etiqueta `solver-output` y la predicción `predicted` (con `label: "predicted field (separate source; not solver output)"`); los campos se emparejan por ID de entidad, nunca por posición en el arreglo, y los huecos/entidades extra se informan en lugar de rellenarse con ceros. Las métricas son sesgo, MAE, RMSE, error absoluto máximo, L2 relativo y R² (nulo cuando no está definido, p. ej. referencia constante o norma cero), con muestras emparejadas acotadas. Los archivos predichos exclusivos del compañero (`.pmsh`/`.zarr`/`.usd`) se convierten a un `.vtu` temporal dentro de la herramienta, y las rutas de referencia y predicción deben ser distintas.

El límite de Python es una única solicitud JSON por stdin / respuesta con marcador por stdout por operación (`src/problemtype/companion.ts`); los fallos nombran las dependencias faltantes por paquete, y una operación nunca corre a través del runtime Pyodide del tipo de problema. La orquestación de entrenamiento y los runtimes alojados de Torch/CUDA quedan deliberadamente fuera de alcance.

## Notas

- Los `model_part_name` de procesos se derivan como `<RootModelPart>.<SubModelPart.Path.With.Dots>` —p. ej. asignar a `Parts/Solid` en el tipo de problema Structural produce `Structure.Parts.Solid`—.
- Los materiales usan `ReadMaterialsUtility` de Kratos, que asigna propiedades por SubModelPart —los `properties_id` en el archivo de materiales **no** necesitan coincidir con los ids de propiedad dentro del mdpa—.
- Los ajustes del solver reflejan lo que escribe la [interfaz GiD](https://github.com/KratosMultiphysics/GiDInterface) para los mismos problemas, así que los casos se comportan igual en ambos sentidos.
- ¿Necesita física que los incorporados no cubren? [Autore su propio tipo de problema](/guide/problemtype-authoring) (en inglés) en JavaScript o [Python](./problemtype-python). Puertos Python fieles de los cinco incorporados se distribuyen como ejemplos copiables en [`example/problemtypes/`](https://github.com/loumalouomega/VSCode-MDPA-Preview/tree/master/example/problemtypes).

## CFD vectorizada en GPU o CPU

En **Fluid Dynamics → Problem data → Strategy**, elige **Vectorized CFD (GPU / OpenMP, RK4)** para usar la [etapa semiexplícita de Kratos](https://github.com/KratosMultiphysics/Kratos/pull/14412). La estrategia predeterminada sigue siendo monolítica.

1. Usa versiones compatibles del núcleo de Kratos y de FluidDynamicsApplication con `VectorizedCFDStage` y el adaptador tensorial de normales. La versión 10.4.3 carece de ambos. Instala NumPy y SciPy en el entorno del solver. Para **GPU**, instala también PyAMG y una versión de CuPy compatible con CUDA. El controlador comprueba la disponibilidad de la GPU y nunca cambia de dispositivo automáticamente.
2. Usa triángulos lineales con bordes de dos nodos en 2D o tetraedros con caras triangulares en 3D. Asigna un fluido newtoniano de densidad y viscosidad dinámica positivas en la propiedad 1. Se admiten entrada, salida, paredes con o sin deslizamiento, restricciones y valores iniciales de velocidad y presión. En una cavidad cerrada fija la presión en un nodo.
3. Selecciona **GPU** o **CPU (OpenMP)**, y **float32** o **float64**. El paso temporal es un máximo. Los límites CFL y de Fourier pueden reducirlo. Configura la tolerancia de presión y el máximo de iteraciones en **Convergence**. Se desactiva la compresibilidad débil. Esta opción no admite MPI, reinicios, varias etapas ni análisis acoplados.
4. Genera el caso y ejecuta `python MainKratos.py` desde su carpeta. El controlador crea las geometrías de Kratos a partir de los elementos y condiciones del MDPA y los conserva para la salida VTK. Para comparar dispositivos usa carpetas separadas, la misma precisión y el mismo instante físico.

Desde el host Mesh compilado, ejecuta `node scripts/verify-fluid/run.mjs --family fluid-vectorized-openmp --python /ruta/a/python --keep`. Para CUDA usa `fluid-vectorized-gpu`. Ambos ensayos comprueban que los campos de velocidad y presión de VTK contienen valores finitos.

## Formulaciones fluidas, monitores y fronteras periódicas

El tipo de problema **Fluid Dynamics** expone cada formulación que construyen los solvers de `FluidDynamicsApplication`, cada una escribiendo solo las claves que esa formulación valida:

- Elementos **monolíticos**: VMS cuasiestático (opcionalmente integrando en el tiempo dentro del elemento), VMS dinámico, FIC (con su beta), el VMS heredado (con parámetros de ley de potencia Herschel-Bulkley para fluidos no newtonianos), débilmente compresible (con la velocidad del sonido), axisimétrico (solo 2D) y P2-P1 continuo. P2-P1 necesita triángulos o tetraedros de segundo orden, y ninguna pared deslizante ni ley de pared. Sin un solver lineal propio recibe uno directo, porque el predeterminado de Kratos se detiene antes de tiempo con él en 3D. Los tres últimos, y el VMS cuasiestático cuando integra en el tiempo dentro del elemento, corren siempre con BDF2, el esquema que Kratos tiene para ellos. Bossak toma su alpha; los predeterminados de Kratos (alpha −0,3, FIC beta 0,8) no se escriben.
- **Stokes** (monolítico, lineal, opcionalmente forzado estacionario) y **paso fraccionario** (orden temporal, condiciones de deslizamiento en la piel).
- **Leyes no newtonianas** en el formulario de material — `Bingham3DLaw`/`Bingham2DLaw` y `HerschelBulkley3DLaw` — ofrecidas a la estrategia monolítica.
- **Frontera periódica**: asígnela a la frontera slave, nombre el master y la traslación, y active *Periodic boundaries*; Generate rechaza un par dejado a medias. **La traslación corre desde el master al slave** (master + traslación = slave), para el proceso Fluid y el de RANS por igual. Generate lo comprueba en la malla: cada nodo slave debe tener un nodo master a esa distancia, y un par que no coincide se rechaza nombrando la parte, con una nota cuando invertir la dirección coincidiría. Esto importa porque Kratos no se queja: un par discrepante crea cero restricciones y la corrida termina como una solución ordinaria, no periódica.
- **Pared de deslizamiento**: no tiene fricción, el flujo pasa junto a ella con cortante cero. Generate desactiva la *slip tangential correction* de Kratos, que viene activada y devuelve a la pared el cortante del flujo. Con ella, un flujo lento junto a un plano de simetría tenía un gradiente de presión un 30 % demasiado bajo, y refinar la malla no ayudaba. El flujo rápido no cambia.
- **Monitores** (categoría *Other*): *Forces and moments on a body*, *Aerodynamic coefficients* (área de referencia, cuerda y presión dinámica), *Pressure coefficient* y *Wall y+*. Son procesos sobre la parte de pared y permanecen fuera de `skin_parts`; el coeficiente de presión (una variable nodal) se agrega automáticamente a la salida volumétrica, mientras el y+ de pared (una variable de condición, calculada por cara de pared) recibe su propia salida tipada por condición sobre la parte de la pared —un archivo junto a la salida volumétrica— y activa `compute_reactions`. Las fuerzas y los coeficientes también salen de las reacciones en la pared, así que lo activan donde el solver solo las escribe a petición. Vea en [Fuerzas sobre una pared](#fuerzas-sobre-una-pared) dónde son correctas.
- **Estadísticas en puntos de integración** (categoría *Other*, sobre el volumen fluido): muestrea una *Average*, *Variance* o *Third-order moment* de una variable en los puntos de integración a lo largo del tiempo y lo escribe a un archivo, con las claves exactas que valida `IntegrationPointStatisticsProcess` (`model_part_name`, `output_file_name`, `dimension`, `start_time`, `statistics`). Las entradas en una parte se fusionan en un único proceso; una varianza o momento de tercer orden necesita su media en la misma parte (un componente necesita la media del vector), una media vectorial necesita una etiqueta por componente (`VELOCITY` se etiqueta a sí misma), y un archivo y una hora de inicio se retienen por parte —cualquier otra cosa se rechaza en Generate con el motivo—. Deliberadamente no hay un monitor CFL: `ComputeCFLProcess` de Kratos solo implementa `Execute()`, que la etapa de análisis nunca llama, así que tal entrada no haría silenciosamente nada; el controlador adaptativo y la estimación de paso temporal de arriba cubren el número de Courant.
- **Viscosidad dependiente de la temperatura** (solo monolítico): las leyes *Temperature dependent* 2D/3D leen la viscosidad desde una tabla `TEMPERATURE`–`DYNAMIC_VISCOSITY` en el archivo de materiales (un par `T,mu` por `;`, al menos dos; el texto de la tabla no se escribe como variable). El formulario Materials edita la tabla como una retícula —una fila por par, filas mal formadas marcadas en el lugar— y una tabla mala se rechaza en Generate con el motivo. Fije la `TEMPERATURE` nodal con una *Initial temperature* (la ley lee el campo congelado —no se resuelve ninguna ecuación de energía, así que la temperatura no advecta—).

**Embedded Fluid** ofrece los cuatro elementos embebidos (continuo, débilmente compresible, Ausas y débilmente compresible discontinuo) a través del solver `Embedded`, con la propiedad de velocidad del sonido solo donde el elemento la lee. Kratos no tiene un interruptor dinámico-Smagorinsky en los ajustes del solver (la utilidad se llama desde scripts), así que la simulación de grandes remolinos aquí significa las subescalas dinámicas del elemento Dynamic VMS.

### Fuerzas sobre una pared

Las fuerzas, los momentos, los coeficientes aerodinámicos, el y+ de pared y la carga que un flujo pone sobre una estructura salen de las reacciones que Kratos escribe en los nodos de la pared. En un canal de fuerza conocida son correctas dentro del 3 % (`verify-fluid`, familias `hexahedra-*` y `edges-*`), con estas excepciones:

| Formulación | Fuerza sobre una pared |
|---|---|
| VMS cuasiestático, VMS dinámico, FIC, VMS clásico, paso fraccionario | Correcta |
| Stokes, débilmente compresible, axisimétrico, **Embedded Fluid** | Correcta donde la pared es **No-slip wall**. Generate la rechaza en otras paredes, porque la fuerza normal a ellas se pierde. Para un cuerpo embebido, use **Compute embedded drag** |
| VMS cuasiestático con **Element integrates in time**, P2-P1 | Ninguna, Generate la rechaza |
| Flujo turbulento | Correcta con el solver monolítico. Siempre cero con el paso fraccionario, que Generate rechaza |

El elemento **axisimétrico** da la fuerza sobre toda la circunferencia. **Two Fluids** sigue la regla de **Embedded Fluid**.

Cada nodo de la pared cuenta con toda su parte, así que la fuerza sobre un trozo de pared incluye media celda más allá de su borde. A lo largo de un borde con una pared deslizante, el y+ recoge también la presión de ese lado y sale demasiado alto; mire las caras alejadas de él.

**Fluid-Structure Interaction** y **CoSimulation** rechazan las formulaciones sin fuerza y el elemento axisimétrico. Una placa bajo un canal recibe su carga conocida dentro del 1 % con los dos.

### Donde se encuentran las fronteras

Kratos resuelve mal algunos flujos donde se encuentran dos fronteras. Generate agrega el proceso `kkss_flow_boundaries.py` a los casos que lo necesitan:

- **Paredes deslizantes en varias partes.** Cada parte escribía su propia dirección en los nodos que comparte con otra, y la última ganaba, así que el flujo se escapaba por el borde común. En un canal pequeño iba un 11 % más lento, y se daba la vuelta con 20 Pa en la salida. Los nodos compartidos reciben ahora la dirección que daría una sola parte.
- **Una pared sin deslizamiento junto a una pared deslizante o una salida.** La pared perdía la parte de la fuerza que actúa en los nodos comunes: hasta la mitad en una pared estrecha.

**Vuelva a correr estos casos si los resolvió antes:** flujo con dos o más partes deslizantes o con ley de pared que se tocan, como un túnel de viento; **CoSimulation** con acoplamiento débil, donde la estructura recibía la carga del paso anterior; y **Fluid-Structure Interaction** en 3D, donde la estructura cargaba dos veces con la fuerza del fluido.

### Presión en una salida

Una salida con una presión distinta de cero funciona con los elementos monolíticos y con Stokes. Generate la rechaza en lo demás: el elemento axisimétrico la ignora, el paso fraccionario da varias veces esa presión en el interior, y el flujo turbulento llega a velocidades absurdas. A un flujo incompresible solo lo mueven las diferencias de presión, así que ponga la salida a 0 y sume la presión a los resultados.

**Agregar contribución hidrostática** suma el peso del fluido que hay sobre cada punto: la densidad y la gravedad del caso por la profundidad, contada desde la *altura superior* sobre el nodo más alto de la salida. Generate la escribe como una fórmula, porque el proceso de Kratos busca una densidad en los nodos, que la mayoría de los elementos no guarda, y el cálculo se detenía ahí. Necesita un solo material fluido y una presión dada como número o fórmula.

## Aguas someras

**Shallow Water** calcula la profundidad del agua y su flujo sobre un lecho, en el plano de la malla. La topografía es la altura del lecho, y los niveles son alturas sobre el mismo cero. **Solution type** elige las ecuaciones: **Shallow water flow** para crecidas, ríos y resaltos, **Linear waves** para ondas pequeñas, y **Dispersive waves (Boussinesq)** para ondas cortas respecto a la profundidad.

| | Shallow water flow | Dispersive waves | Linear waves |
|---|---|---|---|
| Esquema temporal | BDF | BDF o Adams-Moulton | BDF o Crank-Nicolson |
| Flujo a través de un lado | **Imposed flow rate** | **Imposed velocity** | **Imposed velocity** |
| Paredes deslizantes | en cualquier dirección | solo según x o y | en cualquier dirección |

Generate se detiene cuando un caso usa el tipo de flujo equivocado a través de un lado, o paredes que el solver no puede sujetar. Con un esquema que el tipo de solución no tiene, el caso corre con BDF y un aviso lo dice.

**Imposed free surface** es un nivel, no una profundidad. La profundidad en ese lado es el nivel menos la altura del lecho.

::: warning Vuelva a correr los casos anteriores de aguas someras
- **Linear waves** y **Dispersive waves** con paredes deslizantes: Kratos gira el caudal en una pared, pero estos dos calculan la velocidad. Las ondas lineales crecían sin límite, y las dispersivas atravesaban las paredes. `kkss_shallow_boundaries.py`, junto al caso, mantiene ahora en cero la velocidad a través de la pared.
- **Shallow water flow** con paredes deslizantes en varias partes que se tocan: el agua se escapaba por las esquinas, [como en otros casos de flujo](#donde-se-encuentran-las-fronteras).
- **Imposed free surface** sobre un lecho que no está a altura cero: el nivel se tomaba por la profundidad, así que el agua en reposo empezaba a moverse.
- **Crank-Nicolson** y **BDF** para las ondas: la elección no llegaba a Kratos.

Los casos con un caudal o una velocidad impuestos se detenían en el primer paso, y ahora corren.
:::

La familia `shallow-water` de `scripts/verify-fluid/run.mjs` comprueba cada tipo de solución y esquema sobre cuadriláteros con Kratos 10.4.3. Una onda pequeña en una cubeta cerrada ha cambiado de extremo tras el tiempo `L / √(g h)`, con el 98 al 100 % de su altura. El agua que entra a la velocidad `u` sube el nivel tras el frente en `u √(h / g)`, con un 0,1 % de diferencia. El agua en reposo sobre un lecho inclinado sigue en reposo junto a un lado abierto.

## Flujo turbulento (RANS)

**Turbulent Flow (RANS)** ejecuta el solver `CoupledRANS` de `RANSApplication`: el solver de flujo incompresible (VMS/QSVMS monolítico o paso fraccionario) acoplado con un modelo de turbulencia de dos ecuaciones —**k-epsilon**, **k-omega** o **k-omega SST**— y la función de pared logarítmica. El Problem data agrega un grupo *Turbulence*: el modelo, la estabilización, cómo se encuentra la velocidad de fricción de pared, y la **velocidad, intensidad y escala de longitud** de corriente libre. Desde ellos el caso deriva la energía cinética turbulenta inicial `k = 1.5 (I U)²`, la disipación (`epsilon = Cmu^0.75 k^1.5 / l`, `omega = √k / (Cmu^0.25 l)`) y la viscosidad turbulenta, y da a cada *Inlet* los procesos coincidentes de intensidad y longitud de mezcla.

- **La pared.** Asigne **Wall (wall function)** a UN SubModelPart que contenga cada pared (la función de pared RANS se aplica una vez), y dé a esa parte el material **Wall function**, que porta la constante de suavidad que lee la función. La generación rechaza un caso sin pared, con más de una, o sin el material. Mantenga la primera fila de nodos en y+ 30–100.
- **Tiempo.** *Steady* (el predeterminado) itera pasos de pseudo-tiempo hasta que el solver informa convergencia; BDF2 y Bossak son transitorios.
- **Fronteras periódicas** usan el proceso periódico nodal exacto de RANS, que empareja los nodos de las dos fronteras uno por uno. Ambas partes se unen al model part de cálculo del solver. La formulación numera las condiciones periódicas que crea `k+1 … k+m` (k las condiciones de las partes de piel, m los nodos slave), así que los propios ids de condición de la malla no deben usar ese rango y el id mayor debe alcanzar `k+m`; en caso contrario la corrida se detiene con «a condition with the same Id already exists». Preflight advierte con el rango exacto (`periodic-condition-ids`); numerar primero las condiciones de piel y las facetas del par por encima de ellas basta.
- **Esquemas temporales** siguen al solver de flujo: monolítico toma *Steady* o *Bossak*, paso fraccionario toma *Steady* o *BDF2*; el otro emparejamiento se rechaza en Generate (Kratos lo rechaza al iniciar).
- Los monitores corporales del tipo de problema Fluid (fuerzas, coeficientes, y+) y la gravedad se portan.

## Dos fluidos

**Two Fluids** ejecuta el solver de dos fluidos de `FluidDynamicsApplication`: una interfaz que se mueve con el flujo es el cero del campo nodal **DISTANCE** (negativo es fluido 1, positivo es fluido 2). La malla debe portar ese campo, o la distancia se lee desde un archivo `.post.res`. Los materiales los fija el solver: las **dos primeras** asignaciones de material son fluido 1 y fluido 2, en ese orden, ambos sobre la parte fluida (la generación rechaza cualquier otra cosa). El grupo Interface fija la convección del level set (CFL, subpasos), la reinicialización, el suavizado y la modificación de distancia; el grupo de formulación agrega tensión superficial (el coeficiente es una propiedad del material), la fuente de masa y la corrección de momento. La **Two-fluids inlet** da a cada fluido su propia velocidad en una entrada, y la **Mass conservation check** informa el volumen que cada fluido gana o pierde y puede corregir la interfaz.

## Orientación de paso temporal (fluido)

La elección **Time stepping** del tipo de problema Fluid es **Fixed step** (la predeterminada) o **Adaptive (CFL)**, que escribe `automatic_time_step: true` con el número de Courant objetivo y el paso mínimo y máximo (sin `time_step`: el estimador de paso de Kratos rechaza claves fuera de sus predeterminados y arranca desde el mínimo). El esquema temporal monolítico es **Bossak** por defecto; BDF2 se ofrece pero Kratos de stock segfaulta en BDF2 con un elemento clásico (no integrado en el tiempo) —su esquema BDF2 lee coeficientes BDF que el solver solo calcula para elementos integrados en el tiempo—, así que prefiera Bossak o el QSVMS integrado en el tiempo ahí (bug ascendente de Kratos, verificado contra Kratos master). Las claves emitidas coinciden con los predeterminados de `NavierStokesMonolithicSolver` de `FluidDynamicsApplication` (`CFL_number`, `minimum_delta_time`, `maximum_delta_time`); un paso, número de Courant o cota no positivos, o un mínimo por encima del máximo se rechazan por **Generate** y los informa `case_validate`, y un paso fuera del intervalo adaptativo advierte que Kratos arranca en el mínimo y acota la estimación CFL dentro de él. Bajo el formulario, una línea de orientación muestra una estimación convectiva `dt ≈ safety × Courant × h / |U|` desde la malla y el campo **Reference velocity**, con la base de longitud usada, el tiempo de recorrido y, cuando se fijan un tiempo final y un intervalo de salida basado en tiempo, el conteo de pasos, el conteo de fotogramas de salida y un rango aproximado de almacenamiento. Cuando el elemento más pequeño es delgado, se usa su arista más corta y la línea lo dice; una malla sin elementos medibles recurre a volumen de caja envolvente (o diagonal) por nodo y lo dice, en lugar de inventar un tamaño de celda. La estimación es solo orientación: su paso introducido se compara con ella, nunca se reemplaza, y no es una garantía de estabilidad para solvers implícitos o difusivos. La velocidad de referencia se usa solo para la estimación y no se escribe en ProjectParameters.json. Headless, use `case_estimate_timestep`.
