/**
 * Stops a structural, heat or flow run whose iterative linear solver gave a wrong answer.
 *
 * Kratos goes on with whatever such a solver returns. Its CG and BiCGStab print
 * one warning when they run out of iterations and AMGCL prints none, so the run
 * ends as a success with stresses that can be several times wrong. The answer
 * itself tells: at a node that is not held, the forces or the heat must balance,
 * and the reaction Kratos writes there is what is left over.
 *
 * A flow is judged although it is nonlinear. Its criterion looks at how much the answer
 * changes, and a solver that stands still changes it little: every step counts as
 * converged. Steps that used up their iterations may leave more over, since Kratos says
 * so itself, but not more than the largest reaction. The fractional step leaves forces
 * over in solved steps too, the steady scheme judges the forces itself, and P2-P1 and
 * Quasi-static VMS that integrates in time itself have no reactions, so there only a flow
 * that is no longer a number stops the run.
 *
 * Any other nonlinear solve is left alone, because its own criterion judges the forces. So
 * is a linear one with radiation or with properties that follow the temperature,
 * where something is left over in every solved step.
 *
 * Pure: no vscode / DOM / fs.
 */
import { asNum } from "./api";
import { ELECTROSTATICS_MODULE } from "./electrostatics";
import type { CaseState, JsonObject, JsonValue } from "./types";

export const FORCE_BALANCE_MODULE = "kkss_force_balance";
const ITERATIVE = ["amgcl", "cg", "bicgstab"];
/** What may be left over, as a share of the largest reaction. */
const SHARE = 0.01;

const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** The cases that solve for a temperature, or for a potential in its place, and what has to balance in them. */
const FLOWING: Record<string, string> = { convectionDiffusion: "heat", jouleHeating: "heat", electrostatics: "charge" };

/** What the check of a case is about; undefined when a case type or its settings rule it out. */
export function balanced(id: string, state: Pick<CaseState, "assignments" | "materials">): string | undefined {
  if (id === "structural") return "force";
  if (id === "fluid") return "flow";
  const follows = state.assignments.some((a) => a.values.addRadiation === true) || state.materials.some((m) => Object.values(m.values).some((v) => isObject(v)));
  return follows ? undefined : FLOWING[id];
}

/**
 * How a flow is checked; undefined for a solver without such a check. A loose tolerance
 * stops the iteration early, and then a good solver leaves more over as well.
 */
function flowCheck(solver: JsonObject): JsonObject | undefined {
  const type = solver.solver_type, stokes = type === "monolithic_stokes";
  if (!stokes && type !== "Monolithic") return type === "FractionalStep" ? { share: 0, maximum_iterations: 0 } : undefined;
  // P2-P1 writes zeros, and Kratos stops when Quasi-static VMS has to compute them while it integrates in time itself.
  const noReactions = isObject(solver.formulation) && (solver.formulation.element_type === "p2p1" || solver.formulation.element_manages_time_integration === true);
  if (!stokes && (solver.time_scheme === "steady" || noReactions)) return { share: 0, maximum_iterations: 0 };
  // The Bossak scheme writes the reactions anyway, and the setting would change the force on slip walls.
  if (stokes || solver.time_scheme !== "bossak") solver.compute_reactions = true;
  const linear = isObject(solver.linear_solver_settings) ? asNum(solver.linear_solver_settings.tolerance, 0) : 0;
  const loosest = Math.max(linear, asNum(solver.relative_velocity_tolerance, 0), asNum(solver.relative_pressure_tolerance, 0));
  return { share: Math.max(SHARE, 2 * loosest), maximum_iterations: stokes ? 0 : asNum(solver.maximum_iterations, 0) };
}

/** Adds the check to a solver document, or to every stage of one that needs it. */
export function addForceBalance(document: JsonObject, modelPartName: string, what = "force"): boolean {
  const kinds = what === "force" ? ["static", "dynamic"] : ["stationary", "transient"];
  let added = false;
  const visit = (node: JsonValue): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!isObject(node)) return;
    const solver = node.solver_settings;
    if (isObject(solver) && isObject(node.processes) && what === "flow") {
      const check = flowCheck(solver);
      if (!check) return;
      // First, so that the walls and inlets have not let go of their nodes yet when it looks.
      ((node.processes.constraints_process_list ??= []) as JsonObject[]).unshift({ python_module: FORCE_BALANCE_MODULE, process_name: "FlowBalanceProcess", Parameters: { model_part_name: modelPartName, ...check } });
      added = true;
      return;
    }
    if (isObject(solver) && isObject(node.processes)) {
      // Kratos solves heat with AMGCL unless told otherwise, and structures with a direct solver.
      const linear = isObject(solver.linear_solver_settings) ? String(solver.linear_solver_settings.solver_type) : what === "force" ? "" : "amgcl";
      const tolerance = isObject(solver.linear_solver_settings) ? asNum(solver.linear_solver_settings.tolerance, 1e-6) : 1e-9;
      if (kinds.includes(String(solver.solver_type).toLowerCase()) && solver.analysis_type === "linear" && ITERATIVE.includes(linear)) {
        // Last, so that the supports of the step are already in place when it looks. Only
        // the electrostatics process comes later, because it reports the result of the step.
        const others = (node.processes.list_other_processes ??= []) as JsonObject[], reports = others.findIndex((p) => p.python_module === ELECTROSTATICS_MODULE);
        others.splice(reports < 0 ? others.length : reports, 0, {
          python_module: FORCE_BALANCE_MODULE,
          process_name: what === "force" ? "ForceBalanceProcess" : "HeatBalanceProcess",
          Parameters: { model_part_name: modelPartName, ...(what === "force" ? {} : { what, tolerance }) },
        });
        added = true;
      }
      return;
    }
    Object.values(node).forEach(visit);
  };
  visit(document);
  return added;
}

export function forceBalancePy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: stops the run when the
# iterative linear solver did not solve the equations. Kratos would go on with the
# wrong answer. What is left of the forces, or of the heat, at a node that is not
# held shows it.
import itertools

import numpy as np

import KratosMultiphysics as Kratos


def Factory(settings, model):
    parameters = settings["Parameters"]
    if parameters.Has("share"):
        return FlowBalanceProcess(model, parameters)
    return (HeatBalanceProcess if parameters.Has("what") else ForceBalanceProcess)(model, parameters)


class ForceBalanceProcess(Kratos.Process):
    PAIRS = [(getattr(Kratos, "DISPLACEMENT_" + axis), getattr(Kratos, "REACTION_" + axis)) for axis in "XYZ"]

    def __init__(self, model, settings):
        super().__init__()
        self.part = model[settings["model_part_name"].GetString()]
        self.held = [set() for _ in self.PAIRS]

    def ExecuteInitializeSolutionStep(self):
        # The supports let go of their nodes before the end of the step.
        self.held = [{node.Id for node in self.part.Nodes if node.IsFixed(variable)} for variable, _ in self.PAIRS]
        for tie in self.part.MasterSlaveConstraints:
            for dof in itertools.chain(tie.GetMasterDofsVector(), tie.GetSlaveDofsVector()):
                for held in self.held:
                    held.add(dof.Id())

    def ExecuteFinalizeSolutionStep(self):
        largest = left = 0.0
        where = None
        for (_, reaction), held in zip(self.PAIRS, self.held):
            for node in self.part.Nodes:
                force = abs(node.GetSolutionStepValue(reaction))
                if node.Id in held:
                    largest = max(largest, force)
                elif not force <= left:
                    left, where = force, node
        if where is not None and not self.balances(left, largest):
            raise RuntimeError(
                f"The linear solver did not solve this step: at node {where.Id} {self.leftover(left, largest)}. "
                "The results would be wrong. Choose the multigrid solver or Automatic, or allow more iterations."
            )

    def leftover(self, left, largest):
        return f"a force of {left:.3g} is left over, and the largest reaction is {largest:.3g}"

    def balances(self, left, largest):
        return left <= ${SHARE} * largest or left <= 1e-6 * self.stiffness_force()

    def sample(self):
        """About 200 elements from all over the part, each with its stiffness and what it leaves over."""
        for element in itertools.islice(self.part.Elements, 0, None, max(1, self.part.NumberOfElements() // 200)):
            stiffness, rest = Kratos.Matrix(), Kratos.Vector()
            element.CalculateLocalSystem(stiffness, rest, self.part.ProcessInfo)
            yield element.GetNodes(), max((abs(stiffness[i, i]) for i in range(stiffness.Size1())), default=0.0), rest

    def stiffness_force(self):
        """The forces it takes to move single nodes, for a part that is free to move and has no reactions."""
        force = 0.0
        for nodes, stiffness, _ in self.sample():
            force = max(force, stiffness * max(abs(node.GetSolutionStepValue(variable)) for node in nodes for variable, _ in self.PAIRS))
        return force


class HeatBalanceProcess(ForceBalanceProcess):
    PAIRS = [(Kratos.TEMPERATURE, Kratos.REACTION_FLUX)]

    def __init__(self, model, settings):
        super().__init__(model, settings)
        self.what = settings["what"].GetString()
        self.tolerance = settings["tolerance"].GetDouble()
        self.range = (0.0, 0.0)

    def temperatures(self):
        values = [node.GetSolutionStepValue(Kratos.TEMPERATURE) for node in self.part.Nodes]
        return min(values), max(values)

    def ExecuteInitializeSolutionStep(self):
        super().ExecuteInitializeSolutionStep()
        self.range = self.temperatures()

    def ExecuteFinalizeSolutionStep(self):
        # Nodes tied to an electrode are fixed by a process that comes after this one.
        self.held[0].update(node.Id for node in self.part.Nodes if node.IsFixed(Kratos.TEMPERATURE))
        super().ExecuteFinalizeSolutionStep()

    def leftover(self, left, largest):
        return f"{left:.3g} of the {self.what} is left over, and the largest amount at a support is {largest:.3g}"

    def balances(self, left, largest):
        if left <= ${SHARE} * largest:
            return True
        # Without supports: what passes through single elements. An even temperature passes
        # nothing on, and then the tolerance of the solver and rounding still leave a little.
        low, high = self.temperatures()
        change = max(high, self.range[1]) - min(low, self.range[0])
        error = max(1e-4, 100 * self.tolerance) * change + 1e-9 * max(abs(low), abs(high))
        through = stiffness = 0.0
        for _, own, rest in self.sample():
            through, stiffness = max(through, max(map(abs, rest), default=0.0)), max(stiffness, own)
        return left <= max(${SHARE} * through, error * stiffness)


class FlowBalanceProcess(Kratos.Process):
    """First in its list, so that the nodes it asks about are still fixed at the end of the step."""

    def __init__(self, model, settings):
        super().__init__()
        self.part = model[settings["model_part_name"].GetString()]
        self.share = settings["share"].GetDouble()
        self.iterations = settings["maximum_iterations"].GetInt()
        self.inside = np.zeros(0, bool)

    def values(self, variable):
        return np.array(Kratos.VariableUtils().GetSolutionStepValuesVector(self.part.Nodes, variable, 0, 3)).reshape(-1, 3)

    def node(self, place):
        return next(itertools.islice(self.part.Nodes, int(place), None)).Id

    def find_inside(self):
        """The nodes whose forces must balance by themselves. At a boundary Kratos leaves out the pressure from outside."""
        other = {node.Id for condition in self.part.Conditions for node in condition.GetNodes()}
        other.update(dof.Id() for tie in self.part.MasterSlaveConstraints for dof in itertools.chain(tie.GetMasterDofsVector(), tie.GetSlaveDofsVector()))
        self.inside = np.fromiter((node.Id not in other for node in self.part.Nodes), bool, self.part.NumberOfNodes())

    def ExecuteFinalizeSolutionStep(self):
        lost = ~np.isfinite(self.values(Kratos.VELOCITY)).all(axis=1)
        if lost.any():
            raise RuntimeError(
                f"The flow grew without limit, and the speed at node {self.node(lost.argmax())} is no longer a number. "
                "Use a smaller time step, or another linear solver or more iterations if its residual does not fall."
            )
        if self.share == 0.0:
            return
        if len(self.inside) != self.part.NumberOfNodes():
            self.find_inside()
        dimension = self.part.ProcessInfo[Kratos.DOMAIN_SIZE]
        forces = np.abs(self.values(Kratos.REACTION))[:, :dimension].max(axis=1)
        largest = forces[~self.inside].max(initial=0.0)
        rest = np.where(self.inside, forces, 0.0)
        # A step that used up its iterations leaves more over, and Kratos says so itself. But
        # when more is left over than anything holds, nothing in it was solved.
        used_up = 0 < self.iterations <= self.part.ProcessInfo[Kratos.NL_ITERATION_NUMBER]
        share = 1.0 if used_up else self.share
        if rest.max(initial=0.0) <= share * largest:
            return
        for place, node in enumerate(self.part.Nodes):
            if rest[place] > share * largest and any(node.IsFixed(speed) for speed in (Kratos.VELOCITY_X, Kratos.VELOCITY_Y, Kratos.VELOCITY_Z)):
                self.inside[place] = False
        largest = forces[~self.inside].max(initial=0.0)
        rest = np.where(self.inside, forces, 0.0)
        left = rest.max(initial=0.0)
        if left > share * max(largest, self.through(dimension)):
            raise RuntimeError(
                f"The linear solver did not solve this step: at node {self.node(rest.argmax())} a force of {left:.3g} is left over, "
                f"and the largest reaction is {largest:.3g}. "
                + ("" if used_up else "Kratos calls the step converged, because the flow hardly changed. ")
                + "The results would be wrong. Choose the multigrid solver or Automatic, allow more iterations, or use a smaller time step."
            )

    def through(self, dimension):
        """The largest force of about 400 elements from all over the part, for a flow that nothing holds."""
        force = 0.0
        for element in itertools.islice(self.part.Elements, 0, None, max(1, self.part.NumberOfElements() // 400)):
            for system in (element.CalculateLocalVelocityContribution, element.CalculateLocalSystem):
                matrix, rest = Kratos.Matrix(), Kratos.Vector()
                system(matrix, rest, self.part.ProcessInfo)
                force = max(force, max((abs(rest[i]) for i in range(rest.Size()) if i % (dimension + 1) < dimension), default=0.0))
        return force
`;
}
