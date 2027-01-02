import { test } from "node:test";
import assert from "node:assert/strict";

import { parseMdpa } from "../parser/mdpaParser";
import { findSubModelPart } from "../parser/subModelPartExtract";
import { generateCase } from "../problemtype/generate";
import { planCaseMesh } from "../problemtype/caseMesh";
import { defaultCaseState } from "../problemtype/api";
import { structural } from "../problemtype/builtins/structural";
import type { CaseState, JsonValue } from "../problemtype/types";

const TET = `Begin Properties 0
End Properties

Begin Nodes
1 0.0 0.0 0.0
2 1.0 0.0 0.0
3 0.0 1.0 0.0
4 0.0 0.0 1.0
End Nodes

Begin Elements Element3D4N
1 0 1 2 3 4
End Elements

Begin SubModelPart Parts
  Begin SubModelPart Solid
    Begin SubModelPartNodes
    1
    2
    3
    4
    End SubModelPartNodes
    Begin SubModelPartElements
    1
    End SubModelPartElements
  End SubModelPart
End SubModelPart

Begin SubModelPart Support
  Begin SubModelPartNodes
  1
  2
  3
  End SubModelPartNodes
End SubModelPart
`;

function stateFor(
  problem: Record<string, JsonValue>,
  loads: CaseState["assignments"] = [],
  lawId = "linear_elastic_3d"
): CaseState {
  const state = defaultCaseState(structural.decl);
  Object.assign(state.values.problem, problem);
  state.assignments = [{ conditionId: "parts", smpPath: "Parts/Solid", values: {} }, ...loads];
  state.materials = [{ smpPath: "Parts/Solid", lawId, values: {} }];
  return state;
}

const pointLoad = { conditionId: "pointLoad", smpPath: "Support", values: { modulus: 100, direction: [0, 0, -1] } };
const imaginaryLoad = { conditionId: "imaginaryPointLoad", smpPath: "Support", values: { modulus: 50, direction: [1, 0, 0] } };

test("explicit dynamics switches the integration method and the scheme", async () => {
  const out = await generateCase(
    structural,
    parseMdpa(TET),
    stateFor({ solverType: "dynamic", timeIntegration: "explicit", explicitScheme: "central_differences" }),
    "m"
  );
  const settings = JSON.parse(out.projectParameters).solver_settings;
  assert.equal(settings.solver_type, "Dynamic");
  assert.equal(settings.time_integration_method, "explicit");
  assert.equal(settings.scheme_type, "central_differences");
  const implicit = await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "dynamic" }), "m");
  const implicitSettings = JSON.parse(implicit.projectParameters).solver_settings;
  assert.equal(implicitSettings.time_integration_method, "implicit");
  assert.equal(implicitSettings.scheme_type, "bossak");
});

test("the eigensolver, modal decomposition and mass normalization are configurable", async () => {
  const eigen = { solverType: "eigen_value", eigenSolver: "spectra_sym_g_eigs_shift", eigenModalDecomposition: true, eigenNormalizeEigenvectors: true, eigenCount: 3 };
  const out = await generateCase(structural, parseMdpa(TET), stateFor(eigen), "m");
  const settings = JSON.parse(out.projectParameters).solver_settings;
  assert.equal(settings.solver_type, "eigen_value");
  assert.equal(settings.eigensolver_settings.solver_type, "spectra_sym_g_eigs_shift");
  assert.equal(settings.eigensolver_settings.number_of_eigenvalues, 3);
  // The shift solver rejects a tolerance key (not in its defaults) and takes
  // the shift instead.
  // The shift solver passes over every mode below the shift, so the default is
  // below the first frequency of a part, and Generate names the limit.
  assert.equal(settings.eigensolver_settings.shift, 1);
  assert.ok(out.warnings.some((w) => /only frequencies above its shift, here 0\.159 Hz/.test(w)), out.warnings.join("\n"));
  assert.ok(!("tolerance" in settings.eigensolver_settings));
  const shifted = await generateCase(structural, parseMdpa(TET), stateFor({ ...eigen, eigenShift: 250000000 }), "m");
  assert.equal(JSON.parse(shifted.projectParameters).solver_settings.eigensolver_settings.shift, 250000000);
  assert.ok(shifted.warnings.some((w) => /here 2520 Hz\. Lower ones are missing/.test(w)), shifted.warnings.join("\n"));
  const plainSolver = await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "eigen_value" }), "m");
  assert.ok(!plainSolver.warnings.some((w) => /above its shift/.test(w)), plainSolver.warnings.join("\n"));
  assert.equal(settings.compute_modal_decomposition, true);
  assert.equal(settings.normalize_eigenvectors_with_mass_matrix, true);
  assert.ok(out.applications.includes("LinearSolversApplication"));
  assert.ok(out.mainScript.includes("LinearSolversApplication"));
  const plain = await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "static" }), "m");
  assert.ok(!plain.applications.includes("LinearSolversApplication"));
});

test("a saved case that asks for an eigensolver without a usable result says what to choose", async () => {
  const retired = [
    ["dense_eigensolver", /"Dense" cannot run/],
    ["power_iteration_eigenvalue_solver", /"Power iteration" cannot be used: .*wrong mode shape/],
    ["power_iteration_highest_eigenvalue_solver", /far above the highest frequency/],
  ] as const;
  for (const [eigenSolver, why] of retired) {
    for (const solverType of ["eigen_value", "response_spectrum"]) {
      await assert.rejects(generateCase(structural, parseMdpa(TET), stateFor({ solverType, quakeAg: 2, eigenSolver }), "m"), (e: Error) => {
        assert.match(e.message, why);
        assert.match(e.message, /Choose "Eigensystem \(Spectra shift-invert\)"/);
        assert.match(e.message, /no case files were written/);
        return true;
      });
    }
    // Other analyses do not show the choice, so an old one must not stop them.
    await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "static", eigenSolver }), "m");
  }
  const offered = structural.decl.sections.flatMap((x) => x.fields).find((f) => f.id === "eigenSolver")?.options?.map((o) => o.value);
  assert.deepEqual(offered, ["eigen_eigensystem", "spectra_sym_g_eigs_shift"]);
});

test("a vibration case without supports names the eigensolver that can answer it", async () => {
  const free = /Nothing holds the part.*choose "Spectra shift-invert"/;
  const support = { conditionId: "displacement", smpPath: "Support", values: { value: [0, 0, 0], constrained: true } };
  const spring = { conditionId: "spring", smpPath: "Support", values: { stiffness: [1000, 1000, 1000] } };
  const warned = async (problem: Record<string, unknown>, more: Parameters<typeof stateFor>[1] = []) =>
    (await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "eigen_value", ...problem }, more), "m")).warnings.some((w) => free.test(w));
  assert.equal(await warned({}), true);
  assert.equal(await warned({}, [support]), false);
  assert.equal(await warned({}, [spring]), false);
  assert.equal(await warned({ eigenSolver: "spectra_sym_g_eigs_shift" }), false);
  assert.equal(await warned({ solverType: "static" }), false);
});

test("the modes of a harmonic analysis come from the solver that misses none, whatever an old case says", async () => {
  for (const eigenSolver of ["eigen_eigensystem", "spectra_sym_g_eigs_shift", "dense_eigensolver", "power_iteration_eigenvalue_solver", "power_iteration_highest_eigenvalue_solver"]) {
    const out = await generateCase(structural, parseMdpa(TET), stateFor({ solverType: "harmonic_analysis", harmonicType: "modal", eigenSolver }, [pointLoad]), "m");
    const settings = JSON.parse(out.projectParameters).stages.eigen.stage_settings.solver_settings.eigensolver_settings;
    assert.equal(settings.solver_type, "eigen_eigensystem");
    assert.equal(settings.number_of_eigenvalues, 20);
  }
});

test("harmonic modal superposes the eigenmodes for the regular loads", async () => {
  const out = await generateCase(
    structural,
    parseMdpa(TET),
    stateFor({ solverType: "harmonic_analysis", harmonicType: "modal" }, [pointLoad]),
    "m"
  );
  // A single-stage modal harmonic case composes an eigen_value pre-stage on
  // the shared model part (the modal strategy reads its modes from there),
  // so the document is multistage: eigen + harmonic, no top-level settings.
  const doc = JSON.parse(out.projectParameters);
  assert.deepEqual(Object.keys(doc.stages).sort(), ["eigen", "harmonic"]);
  assert.equal(doc.stages.eigen.stage_settings.solver_settings.solver_type, "eigen_value");
  assert.equal(doc.stages.eigen.stage_settings.solver_settings.normalize_eigenvectors_with_mass_matrix, true);
  const settings = doc.stages.harmonic.stage_settings.solver_settings;
  assert.equal(settings.solver_type, "harmonic_analysis");
  assert.equal(settings.harmonic_analysis_type, "modal");
  assert.deepEqual(settings.modal_harmonic_analysis_settings, { use_effective_material_damping: false });
  assert.equal(settings.direct_harmonic_analysis_settings, undefined);
  // The point load still goes through its emitted sibling.
  const loads = doc.stages.harmonic.stage_settings.processes.loads_process_list;
  assert.equal(loads[0].Parameters.model_part_name, "Structure.SupportPointLoad");
});

test("harmonic direct lists the real and imaginary load parts and needs its solver", async () => {
  const out = await generateCase(
    structural,
    parseMdpa(TET),
    stateFor({ solverType: "harmonic_analysis", harmonicType: "direct" }, [pointLoad, imaginaryLoad]),
    "m"
  );
  const settings = JSON.parse(out.projectParameters).solver_settings;
  assert.equal(settings.harmonic_analysis_type, "direct");
  assert.deepEqual(settings.direct_harmonic_analysis_settings, {
    assemble_damping_matrix: false,
    real_load_sub_model_part_list: ["Structure.SupportPointLoad"],
    imaginary_load_sub_model_part_list: ["Structure.SupportImaginaryPointLoad"],
    complex_linear_solver_settings: { solver_type: "pardiso_lu_complex" },
  });
  assert.ok(out.applications.includes("LinearSolversApplication"));
  await assert.rejects(
    generateCase(structural, parseMdpa(TET), stateFor({ solverType: "harmonic_analysis", harmonicType: "direct" }), "m"),
    /assembles its real load from point loads/
  );
});

test("imaginary point loads emit their own sibling", () => {
  const plan = planCaseMesh(
    structural,
    parseMdpa(TET),
    stateFor({ solverType: "harmonic_analysis", harmonicType: "direct" }, [imaginaryLoad]),
    "m",
    true
  );
  assert.ok(findSubModelPart(plan.caseModel, "SupportImaginaryPointLoad"));
  assert.ok(plan.caseModel.blocks.some((b) => b.name === "ImaginaryPointLoadCondition3D1N" && b.count === 3));
});
