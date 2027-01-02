import type { MdpaModel } from "../parser/types";
import type { JsonValue } from "./types";

type Vec = [number, number, number];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec | undefined => {
  const n = Math.hypot(...v);
  return n > 1e-9 ? [v[0] / n, v[1] / n, v[2] / n] : undefined;
};

/**
 * Elements that Kratos 10.4 solves with a wrong stiffness. Its 3D linear
 * Timoshenko beam rotates with the transpose of its rotation matrix, so only a
 * member along global X whose axes are not turned keeps its stiffness. The
 * others come out too soft or join their neighbours wrongly, without an error.
 */
export function turnedBeams(model: MdpaModel, values: Record<string, JsonValue>, domainSize: number): number[] {
  if (domainSize !== 3 || (values.s_elementBase ?? values.elementBase) !== "LinearTimoshenkoBeamElement") return [];
  const row = new Map<number, number>();
  model.nodeIds.forEach((id, i) => row.set(id, 3 * i));
  const given = new Map<number, Vec>();
  for (const f of model.fields) {
    if (f.kind === "Elemental" && f.variable === "LOCAL_AXIS_2" && f.components === 3) {
      f.ids.forEach((id, i) => given.set(id, [f.values[3 * i], f.values[3 * i + 1], f.values[3 * i + 2]]));
    }
  }
  const out: number[] = [];
  for (const b of model.blocks) {
    if (b.kind !== "Elements" || b.stride !== 2) continue;
    for (let i = 0; i < b.count; i++) {
      const p = row.get(b.connectivity[2 * i]), q = row.get(b.connectivity[2 * i + 1]);
      if (p === undefined || q === undefined) continue;
      const c = model.coords, x = unit([c[q] - c[p], c[q + 1] - c[p + 1], c[q + 2] - c[p + 2]]);
      if (!x) continue;
      // Axis 2 from the mesh, else global Y, or Z for a member along Y.
      const axis = given.get(b.entityIds[i]) ?? [0, 1, 0];
      const z = unit(cross(x, axis)) ?? unit(cross(x, [0, 0, 1])) ?? unit(cross(x, [0, 1, 0]))!;
      const t = [x, cross(z, x), z];
      const squared = (k: number): number => t[k][0] * t[0][k] + t[k][1] * t[1][k] + t[k][2] * t[2][k];
      // The stiffness survives a half turn about the member, and nothing else.
      if (squared(0) < 1 - 1e-6 || Math.abs(squared(1)) < 1 - 1e-6) out.push(b.entityIds[i]);
    }
  }
  return out;
}

const USE = "Use the element formulation “Beam small displacements (corotational)”";

export const turnedBeamsNote = (ids: number[]): string =>
  `${ids.length} of the beam elements (first ${ids[0]}) do not run along global X. Kratos 10.4 gives 3D “Beam small displacements (Timoshenko)” a wrong stiffness in other directions, so the run stops if your Kratos has this fault. ${USE}.`;

/** Asks the installed Kratos itself, so that a repaired version runs. */
export function turnedBeamsPy(ids: number[]): string {
  return `
def _kkss_beam_is_turned():
    import KratosMultiphysics as km
    import KratosMultiphysics.StructuralMechanicsApplication
    def var(name):
        return km.KratosGlobals.GetVariable(name)
    model = km.Model()
    part = model.CreateModelPart("BeamProbe")
    for name in ("DISPLACEMENT", "ROTATION", "REACTION", "REACTION_MOMENT", "VOLUME_ACCELERATION"):
        part.AddNodalSolutionStepVariable(var(name))
    part.CreateNewNode(1, 0.0, 0.0, 0.0)
    part.CreateNewNode(2, 0.0, 1.0, 0.0)
    section = part.CreateNewProperties(1)
    for name, value in (("YOUNG_MODULUS", 1.0), ("POISSON_RATIO", 0.3), ("DENSITY", 1.0), ("CROSS_AREA", 1.0), ("I22", 1e-4), ("I33", 1e-4), ("IT", 1e-4), ("AREA_EFFECTIVE_Y", 1.0), ("AREA_EFFECTIVE_Z", 1.0)):
        section.SetValue(var(name), value)
    section.SetValue(km.CONSTITUTIVE_LAW, km.KratosGlobals.GetConstitutiveLaw("TimoshenkoBeamElasticConstitutiveLaw3D").Clone())
    beam = part.CreateNewElement("LinearTimoshenkoBeamElement3D2N", 1, [1, 2], section)
    beam.Initialize(part.ProcessInfo)
    stiffness, load = km.Matrix(), km.Vector()
    beam.CalculateLocalSystem(stiffness, load, part.ProcessInfo)
    return abs(stiffness[7, 7] - 1.0) > 1e-6  # pulled along its axis, the beam answers with E A / L


if _kkss_beam_is_turned():
    raise SystemExit("This Kratos gives 3D linear Timoshenko beams a wrong stiffness unless they run along global X: ${ids.length} element(s), first ${ids[0]}. ${USE.replace(/[“”]/g, "'")}.")

`;
}
