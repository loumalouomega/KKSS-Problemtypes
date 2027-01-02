import { sectionRecord } from "../beamSection";
import { PEAK_RESPONSE } from "../earthquake";
import type { GenContext } from "../types";

// VTK cell averages lose the variation between integration points. Keep the
// native order and use right-handed local moments on the positive cut face. The header pins the profile to the solved run.
export function beamDriver(driver: string, ctx: Pick<GenContext, "domainSize" | "materials" | "values">) {
  const form = String(ctx.values.elementBase);
  const linear = form === "CrLinearBeamElement";
  const staticLinear = linear && ctx.values.solverType === "static";
  const peaks = linear && ctx.values[PEAK_RESPONSE] === true;
  if (!peaks && ((!staticLinear && !form.includes("Timoshenko") && !ctx.values.portal) || !["static", "dynamic"].includes(String(ctx.values.solverType)))) return driver;
  const nonlinear = form.startsWith("NonLinear"),
    d = ctx.domainSize;
  const sections = ctx.materials.map((m) => ({
    name: m.smpPath,
    design: m.values.sectionDesign ? JSON.parse(String(m.values.sectionDesign)) : null,
    ...sectionRecord(m.values),
    ...(typeof m.values.YOUNG_MODULUS === "number" ? { young: m.values.YOUNG_MODULUS } : {}),
  }));
  const header = JSON.stringify(JSON.stringify({ version: 1, form, dimension: d, sections }));
  const hook = peaks
    ? `
            self.kkss_members(_beam_frame, _BEAM_PATH)`
    : `
            _beam_write(self._GetSolver().GetComputingModelPart())`;
  // Kratos CrLinear reports FORCE and MOMENT at quarter stations, even
  // though GetIntegrationPoints returns the three Gauss coordinates.
  // For a -Z tip force along a +X cantilever, Kratos 10.4.3 linear
  // Timoshenko reports negative My. Section stress uses +My*z/Iyy.
  const normalizeMy = form === "LinearTimoshenkoBeamElement" && d === 3;
  const resultants = linear
    ? String.raw`force, moment = read("FORCE"), read("MOMENT")
            if len(force) != 3 or len(moment) != 3 or any(len(v) != 3 for v in force + moment):
                raise RuntimeError("Expected three FORCE and MOMENT vectors for element " + str(el.Id))
            a, b = [(n.X0, n.Y0, n.Z0) for n in nodes]
            points = [[x + t*(y-x) for x,y in zip(a,b)] for t in (0.25, 0.5, 0.75)]
            forces = ${d === 2 ? "[[v[0] for v in force], [v[1] for v in force], [-v[2] for v in moment]]" : "list(zip(*force)) + list(zip(*moment))"}
            source = "Kratos FORCE / MOMENT at quarter points${d === 2 ? " (Mz sign reversed)" : ""}"`
    : normalizeMy
      ? String.raw`forces = [read(name) for name in names]
            my = names.index("BENDING_MOMENT_Y")
            forces[my] = [-value for value in forces[my]]
            source = "Kratos (My sign reversed)"`
      : "forces = [read(name) for name in names]";
  // Only CrLinear bending rotations have been verified. A zero moment alone
  // says nothing about whether the element has a release at that end.
  const releaseData = staticLinear ? String.raw`
        if el.Has(condensed):
            indices = set(el.GetValue(condensed))
            axes = ${d === 2 ? '["z" if i in indices else "" for i in (2, 5)]' : '["".join(axis for i,axis in ((4,"y"), (5,"z")) if offset+i in indices) for offset in (0, 6)]'}
            if any(axes):
                frame["members"][-1]["releasedAxes"] = axes` : "";
  // Without an axis in the mesh, CrLinear takes the one the readers assume.
  // Linear Timoshenko takes global Y, or Z for a member along Y.
  const axisData = d === 2 ? "" : String.raw`
        if el.Has(local_axis):
            frame["members"][-1]["axis2"] = list(el.GetValue(local_axis))${normalizeMy ? String.raw`
        else:
            a, b = [(n.X0, n.Y0, n.Z0) for n in nodes]
            frame["members"][-1]["axis2"] = [0., 0., 1.] if abs(b[0]-a[0]) + abs(b[2]-a[2]) < 1e-6*abs(b[1]-a[1]) else [0., 1., 0.]` : ""}`;
  const helpers = String.raw`
_BEAM_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "beam-results.jsonl")
_BEAM_HEADER = json.loads(${header})

def _beam_start():
    km = KratosMultiphysics
    with open(_BEAM_PATH, "w", encoding="utf-8") as file:
        file.write(json.dumps(_BEAM_HEADER, allow_nan=False) + "\n")
    if _BEAM_HEADER["form"].startswith("NonLinear"):
        name = _BEAM_HEADER["form"] + str(_BEAM_HEADER["dimension"]) + "D2N"
        probe = km.Model()
        part = probe.CreateModelPart("BeamProbe")
        part.CreateNewNode(1, 0., 0., 0.)
        part.CreateNewNode(2, 1., 0., 0.)
        try:
            part.CreateNewElement(name, 1, [1,2], part.CreateNewProperties(1))
        except RuntimeError as err:
            raise RuntimeError(name + " is unavailable. Select a Kratos build with nonlinear Timoshenko beams or choose a linear formulation explicitly.") from err

def _beam_frame(part):
    km = KratosMultiphysics
    info = part.ProcessInfo${staticLinear ? '\n    condensed = km.KratosGlobals.GetVariable("CONDENSED_DOF_LIST")' : ""}${d === 3 ? '\n    local_axis = km.KratosGlobals.GetVariable("LOCAL_AXIS_2")' : ""}
    frame = {"step": int(info[km.STEP]), "time": float(info[km.TIME]), "members": []}
    for el in part.Elements:
        nodes = list(el.GetNodes())
        if len(nodes) != 2:
            continue
        def read(name):
            return list(el.CalculateOnIntegrationPoints(km.KratosGlobals.GetVariable(name), info))
        points = el.GetIntegrationPoints()
        names = ${d === 2 ? '["AXIAL_FORCE", "SHEAR_FORCE", "BENDING_MOMENT"]' : '["AXIAL_FORCE", "SHEAR_FORCE_Y", "SHEAR_FORCE_Z", "BENDING_MOMENT_X", "BENDING_MOMENT_Y", "BENDING_MOMENT_Z"]'}
        source = "Kratos"
        if ${nonlinear && d === 3 ? "True" : "False"}:
            def prop(key):
                return el.Properties[km.KratosGlobals.GetVariable(key)]
            E = prop("YOUNG_MODULUS")
            G = E / (2*(1+prop("POISSON_RATIO")))
            stiffness = [E*prop("CROSS_AREA"), G*prop("AREA_EFFECTIVE_Y"), G*prop("AREA_EFFECTIVE_Z"), G*prop("IT"), E*prop("I22"), E*prop("I33")]
            strains = ["AXIAL_STRAIN","SHEAR_STRAIN_Y","SHEAR_STRAIN_Z","BENDING_STRAIN_X","BENDING_STRAIN_Y","BENDING_STRAIN_Z"]
            forces = [[k*v for v in read(key)] for key,k in zip(strains,stiffness)]
            source = "Elastic recovery from Kratos generalized strains"
        else:
            ${resultants}
        if not points or len(forces) != len(names) or any(len(v)!=len(points) for v in forces):
            raise RuntimeError("Missing beam integration-point values for element " + str(el.Id))
        frame["members"].append({
            "element": el.Id, "property": el.Properties.Id, "source": source,
            "nodes": [{"id": n.Id, "x": [n.X0,n.Y0,n.Z0], "u": list(n.GetSolutionStepValue(km.DISPLACEMENT)),
                       "r": list(n.GetSolutionStepValue(km.ROTATION))} for n in nodes],
            "samples": [{"x":list(x), "values":[v[i] for v in forces]} for i,x in enumerate(points)]
        })${axisData}${releaseData}
    return frame

def _beam_write(part):
    frame = _beam_frame(part)
    if frame["members"]:
        with open(_BEAM_PATH, "a", encoding="utf-8") as file:
            file.write(json.dumps(frame,allow_nan=False)+"\n")

`;
  if (form.includes("Curved")) return driver;
  return driver
    .replace("def CreateAnalysisStageWithFlushInstance", () => helpers + "def CreateAnalysisStageWithFlushInstance")
    .replace(
      "    global_model = KratosMultiphysics.Model()",
      "    _beam_start()\n    global_model = KratosMultiphysics.Model()",
    )
    .replace("            super().FinalizeSolutionStep()", "            super().FinalizeSolutionStep()" + hook);
}
