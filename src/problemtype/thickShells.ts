import type { MdpaModel } from "../parser/types";
import { subModelPartNodeIds } from "../parser/subModelPartExtract";
import type { JsonValue, MaterialAssignment } from "./types";

/** Kratos' thick corotational shells take plane stress laws on triangles, and laws of the whole section on quadrilaterals. */
export function thickShellProblems(model: MdpaModel, values: Record<string, JsonValue>, materials: MaterialAssignment[]): string[] {
  if ((values.s_elementBase ?? values.elementBase) !== "ShellThickElementCorotational") return [];
  const has = (smpPath: string, corners: number): boolean => {
    const nodes = new Set(subModelPartNodeIds(model, smpPath) ?? []);
    return model.blocks.some((b) => {
      if (b.kind !== "Elements" || b.stride !== corners) return false;
      for (let i = 0; i < b.connectivity.length; i += corners) if (b.connectivity.subarray(i, i + corners).every((id) => nodes.has(id))) return true;
      return false;
    });
  };
  return materials.flatMap((m) => {
    const planeStress = m.lawId.endsWith("plane_stress");
    if (planeStress && has(m.smpPath, 4)) return [`"${m.smpPath}": thick shells on quadrilaterals need a shell law. Choose ReissnerMindlinShellElasticConstitutiveLaw or a laminate, or mesh the part with triangles.`];
    if ((m.lawId === "shell" || m.lawId === "laminate") && has(m.smpPath, 3)) return [`"${m.smpPath}": thick shells on triangles need a plane stress law. Choose LinearElasticPlaneStress2DLaw, mesh the part with quadrilaterals, or use the CS-DSG3 thick shell.`];
    return [];
  });
}
