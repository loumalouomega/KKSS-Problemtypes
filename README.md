# KKSS-Problemtypes

Shared Kratos case definitions, case generation and the declaration-driven editor for [KKSS](https://github.com/loumalouomega/KKSS), [CAD-Preview](https://github.com/loumalouomega/CAD-Preview) and [Kratos MDPA Preview](https://github.com/loumalouomega/VSCode-MDPA-Preview).

## Configure a case

In CAD, give the body and boundary regions unique Part names. Open **Simulation**, select a built-in problem type, assign regions, materials and conditions, then save. A local `<model>.simulation.json` contains the v1 case and stable Part IDs. The CAD document is unchanged. Export a single MDPA with elements to write the matching `<stem>.kratoscase.json`. A renamed Part follows its ID. Missing, empty or ambiguous regions block the case, and an existing Mesh case is preserved. Open Mesh for geometry checks, custom scripts, Flowgraph, solving and results.

- [Running a case](doc/guide/running-a-case.md) and [running simulations](doc/guide/simulation.md)
- [Authoring](doc/guide/problemtype-authoring.md) and [Python support](doc/guide/problemtype-python.md)
- [Built-in reference](doc/reference/problemtypes/) and [examples](example/problemtypes/)
- [Spanish guides](doc/es/guide/) and [reference](doc/es/reference/problemtypes/)
- [Open solver and case work](doc/roadmap.md)

## Development

Use Node 22.18+ or 24 for `npm test`. The standalone suite covers the CAD adapter and case codec without viewer dependencies. The registry lives in `src/problemtype/builtins`. CAD bundles its generated declaration-only catalog and the shared forms, with no solver or user scripts. Mesh supplies the full runtime, parser, test harness, icons and host APIs.

KKSS provides `problemtypes/` next to `mesh/` and `cad/`. For standalone development, clone this repository as `../problemtypes` from the Mesh checkout. Edit shared files here and run these commands from Mesh.

```sh
npm ci
npm run typecheck
npm run build:tests
node ../problemtypes/catalog.mjs .
npm test
```

If declarations change, review and commit the output of `node ../problemtypes/catalog.mjs . --write` after rebuilding the tests. The Mesh build stages the paths in `mesh-files.json` at their original relative locations to preserve TypeScript, VSIX, solver and VitePress resolution. Those host paths are ignored and regenerated. Edit originals here and restart watch after a change. The remaining guides and images referenced by the shared pages live in the Mesh documentation site.

Only KKSS pins this repository as a submodule. CAD and Mesh read the sibling checkout. In KKSS run `npm run problemtypes:check`. Source and tests were extracted from VSCode-MDPA-Preview at `523d4108` under the [AGPL](LICENSE).

## Documentation build

The Shared problem types workflow runs on pull requests and pushes to master and kkss.dev. It builds the English and Spanish guides with the pinned Mesh documentation dependencies, checks key HTML pages and uploads the rendered site as `problemtypes-docs`. See [workflow runs](https://github.com/loumalouomega/KKSS-Problemtypes/actions/workflows/ci.yml).
