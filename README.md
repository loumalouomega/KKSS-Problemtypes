<div align="center">
  <img src="assets/logo.png" alt="Load arrows over a meshed cube above KKSS" width="96" height="96" />
  <h1>KKSS-Problemtypes</h1>
</div>

Shared Kratos case definitions, case generation and the declaration-driven editor for [KKSS](https://github.com/loumalouomega/KKSS), [CAD-Preview](https://github.com/loumalouomega/CAD-Preview) and [Kratos MDPA Preview](https://github.com/loumalouomega/VSCode-MDPA-Preview).

## Configure a case

In CAD, give the body and boundary regions unique Part names. Open **Simulation**, select a built-in problem type, assign regions, materials and conditions, then save. A local `<model>.simulation.json` contains the v1 case and stable Part IDs. The CAD document is unchanged. Export a single MDPA with elements to write the matching `<stem>.kratoscase.json`. A renamed Part follows its ID. Missing, empty or ambiguous regions block the case, and an existing Mesh case is preserved. Open Mesh for geometry checks, custom scripts, Flowgraph, solving and results.

- [Running a case](doc/guide/running-a-case.md) and [running simulations](doc/guide/simulation.md)
- [Authoring](doc/guide/problemtype-authoring.md) and [Python support](doc/guide/problemtype-python.md)
- [Built-in reference](doc/reference/problemtypes/) and [examples](example/problemtypes/)
- [Spanish guides](doc/es/guide/) and [reference](doc/es/reference/problemtypes/)
- [Open solver and case work](doc/roadmap.md)

## Development

Use Node 22.18+ or 24. Run `npm ci`, then `npm test`. The standalone suite covers the CAD adapter and case codec without viewer dependencies. The registry lives in `src/problemtype/builtins`. CAD bundles its generated declaration-only catalog and the shared forms, with no solver or user scripts. Mesh supplies the full runtime, parser, test harness, icons and host APIs.

KKSS pins this repository once, next to CAD and Mesh. CAD imports the shared adapters directly. Mesh remains a standalone viewer. From the parent of the three checkouts, run

```sh
node problemtypes/stage.mjs mesh
npm ci --prefix mesh-host
npm run typecheck --prefix mesh-host
npm run build:tests --prefix mesh-host
node problemtypes/catalog.mjs mesh-host
npm ci --prefix problemtypes
npm test --prefix problemtypes
```

The expression evaluator, run receipts and the Python companion probe come from `kkss-common`, which Mesh uses too. Pin the same version in `package.json` and `host/package.json`. CI bundles both CAD adapters.

The staging script assembles a disposable sibling directory named `mesh-host/`. It requires Git and works without repository metadata in the source tree. It applies `integration.patch` to shared entry points, adds the controllers, scripts, manifests, tests and assets in `host/`, then copies the sources listed in `mesh-files.json`. Edit the originals here and restage after changes. Keep standalone viewer changes in Mesh. A patch conflict means the viewer and integration revisions need reconciling before the build can proceed. Staging preserves installed dependencies and build outputs. Run a fresh install when the host lockfile changes.

For a declaration change, rebuild the tests, run `node problemtypes/catalog.mjs mesh-host --write`, and review the catalog diff. Source and tests were originally extracted from VSCode-MDPA-Preview under AGPL-3.0-or-later.

During staging, the section modules re-export the viewer’s profile, analysis, DXF and result functions from `src/sections/`. The standalone viewer has no dependency on Problemtypes. Its section worker and the host use the same pinned `kkss-common` package (MIT). Case-specific assignments and solver drivers remain here.

## Documentation build

The Shared problem types workflow runs on pull requests and pushes to master and kkss.dev. It builds the English and Spanish guides with the pinned Mesh documentation dependencies, checks key HTML pages and uploads the rendered site as `problemtypes-docs`. See [workflow runs](https://github.com/loumalouomega/KKSS-Problemtypes/actions/workflows/ci.yml).

## Check example settings

Activate the Python environment that contains Kratos, then run the audit **from the root of KKSS-Examples**. With both repositories checked out side by side, use Node 22.18 or newer.

```sh
cd KKSS-Examples
node ../KKSS-Problemtypes/scripts/verify-settings.mjs
```

The audit takes no arguments. It looks for the standard primary, CFD, CSM and CoSim parameter files under `benchmarks`, `examples`, `experimental` and `native`. It skips symbolic links. Each JSON line on standard output describes one document. The summary on standard error counts sections, including those Kratos could not check. It then plants a misspelt key in every checked section and expects a warning for each; `missed` counts those without one. The command exits unsuccessfully if it finds warnings, misses a planted key or checks no solver sections. With Kratos 10.4.3 it reports two true warnings, for `mesh_id` in the unmodified upstream beam eigenvalue case.
