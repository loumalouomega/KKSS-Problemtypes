# KKSS Problemtypes

Choose a built-in analysis in the CAD **Simulation** panel or start from an existing mesh in the [case editor](./guide/simulation.md).

## From CAD to Mesh

1. Name the body and boundary Parts. Assign materials and conditions and choose **Save simulation**.
2. Keep the `<model>.simulation.json` draft beside the CAD file and its Parts. Renames follow the saved Part IDs.
3. Export one MDPA with elements under a new name. The exporter checks region membership and preserves existing cases.
4. Open the exported mesh and [check and run the case](./guide/running-a-case.md).

## Examples

In KKSS, choose **Help → Examples → Example gallery**. The gallery includes [editable projects](https://github.com/loumalouomega/KKSS-Examples/tree/master/native). For projects that include `.kratos/problemtypes/example.js`, review the script and set that individual project folder as the project root before opening the mesh. Custom project scripts run in Mesh. The CAD panel lists built-in declarations.

## Reference

- [Structural mechanics](./reference/problemtypes/structural.md) and [contact](./guide/contact.md)
- [Coupled simulations](./guide/coupled-simulations.md)
- [Authoring problem types](./guide/problemtype-authoring.md)
- [Guía en español](./es/guide/simulation.md)
- [Shared solver roadmap](./problemtypes-roadmap.md)
