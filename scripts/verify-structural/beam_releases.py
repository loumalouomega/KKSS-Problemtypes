"""Probe end rotation condensation on the Kratos Structural Mechanics wheel."""
import math
import KratosMultiphysics as K
import KratosMultiphysics.StructuralMechanicsApplication as S


def solve_model(element, axis, end, release, solver_type, support="fixed"):
    """Two equal elements along X. The release probe fixes both ends by default."""
    model = K.Model()
    mp = model.CreateModelPart("Beam")
    dim = 2 if "2D" in element else 3
    mp.ProcessInfo[K.DOMAIN_SIZE] = dim
    mp.SetBufferSize(2)
    for var in (K.DISPLACEMENT, K.ROTATION, K.REACTION, K.REACTION_MOMENT,
                K.VOLUME_ACCELERATION, S.POINT_LOAD, S.POINT_MOMENT):
        mp.AddNodalSolutionStepVariable(var)
    props = mp.CreateNewProperties(1)
    young, inertia, length, load = 210e9, 2e-6, 2., 1000.
    for var, value in [(K.YOUNG_MODULUS, young), (K.POISSON_RATIO, 0.3),
                       (K.DENSITY, 7850.), (S.CROSS_AREA, 0.001), (S.I22, inertia),
                       (S.I33, inertia), (S.TORSIONAL_INERTIA, 1e-6)]:
        props[var] = value
    if "Timoshenko" in element:
        props[K.KratosGlobals.GetVariable("IT")] = 1e-6
        props[S.AREA_EFFECTIVE_Y] = props[S.AREA_EFFECTIVE_Z] = 0.0008
        props[K.CONSTITUTIVE_LAW] = (
            S.TimoshenkoBeamElasticConstitutiveLaw() if dim == 2
            else K.KratosGlobals.GetConstitutiveLaw("TimoshenkoBeamElasticConstitutiveLaw3D").Clone()
        )
    for i in range(3):
        node = mp.CreateNewNode(i + 1, i * length / 2, 0., 0.)
        for field, reaction in [("DISPLACEMENT", "REACTION"), ("ROTATION", "REACTION_MOMENT")]:
            for component in "XYZ":
                dof = getattr(K, field + "_" + component)
                node.AddDof(dof, getattr(K, reaction + "_" + component))
                if support == "fixed":
                    restrained = i != 1
                elif support == "cantilever" and dim == 3:
                    restrained = i == 0
                else:
                    restrained = (dof in (K.DISPLACEMENT_Z, K.ROTATION_X, K.ROTATION_Y)
                                  or (i == 0 and (support == "cantilever" or field == "DISPLACEMENT"))
                                  or (i == 2 and support == "simple" and dof == K.DISPLACEMENT_Y))
                if restrained:
                    node.Fix(dof)
    for i in range(2):
        beam = mp.CreateNewElement(element, i + 1, [i + 1, i + 2], props)
        if i == end and release:
            index = (3 * end + 2) if dim == 2 else (6 * end + (4 if axis == "Y" else 5))
            beam.SetValue(S.CONDENSED_DOF_LIST, K.Vector([float(index)]))
    if axis == "X":
        torque = mp.CreateNewCondition("PointMomentCondition3D1N", 1, [3], props)
        torque.SetValue(S.POINT_MOMENT, K.Array3([load, 0., 0.]))
    else:
        node_id = 3 if support == "cantilever" else 2
        force = mp.CreateNewCondition(f"PointLoadCondition{dim}D1N", 1, [node_id], props)
        force.SetValue(S.POINT_LOAD, K.Array3([0., -load, 0.] if axis == "Z" else [0., 0., -load]))
    mp.CloneTimeStep(1.)
    strategy = K.ResidualBasedLinearStrategy(mp, K.ResidualBasedIncrementalUpdateStaticScheme(),
        K.ResidualBasedBlockBuilderAndSolver(solver_type()), True, False, False, False)
    strategy.Initialize()
    strategy.Check()
    strategy.Solve()
    return model, mp, young, inertia, length, load


def solve(element, axis, end, release, solver_type):
    model, mp, young, inertia, length, load = solve_model(element, axis, end, release, solver_type)
    moment = mp.Nodes[1 + 2 * end].GetSolutionStepValue(getattr(K, "REACTION_MOMENT_" + axis))
    displacement = mp.Nodes[2].GetSolutionStepValue(K.DISPLACEMENT_Y if axis == "Z" else K.DISPLACEMENT_Z)
    return abs(moment) / (load * length), -displacement * young * inertia / (load * length**3)


def check(label, actual, expected):
    for value, reference in zip(actual, expected):
        if not math.isclose(value, reference, rel_tol=1e-6, abs_tol=1e-10):
            raise AssertionError((label, actual, expected))


def verify():
    # Dimensionless support moment M/(PL) and midpoint deflection dEI/(PL³).
    # Clamping the nodal rotation prevents an ordinary free DOF from masking
    # a silently ignored element release. Only the element flag changes.
    solvers = {"Skyline LU": K.SkylineLUFactorizationSolver, "CG": lambda: K.CGSolver(1e-12, 100)}
    for solver, factory in solvers.items():
        for family in ("CrLinearBeamElement", "CrBeamElement", "LinearTimoshenkoBeamElement"):
            for dim in (2, 3):
                element = f"{family}{dim}D2N"
                for axis in ("Z" if dim == 2 else "YZ"):
                    for end in (0, 1):
                        label = (solver, element, axis, end)
                        fixed = solve(element, axis, end, False, factory)
                        released = solve(element, axis, end, True, factory)
                        # Timoshenko adds PL/(4GA_eff) to the bending deflection.
                        shear = 2.6 * 2e-6 / (4 * 0.0008 * 2**2) if "Timoshenko" in family else 0.
                        check(label, fixed, (1/8, 1/192 + shear))
                        expected = (0., 7/768) if family == "CrLinearBeamElement" else fixed
                        check(label, released, expected)
                print(solver, element, "released" if family == "CrLinearBeamElement" else "unchanged")


if __name__ == "__main__":
    verify()
