/**
 * Resistive (Joule) heating: a thermal case whose conductors carry a direct
 * current. The driver below solves the current in the conducting bodies, turns
 * its losses into the heat source of the thermal solve, and repeats both within
 * a step when a conductivity depends on the temperature.
 */

import { RENAMED_VTK_OUTPUT_PY, replaceVtkOutput } from "./electrostatics";
import type { JsonObject, JsonValue } from "./types";

export const JOULE_MODULE = "kkss_joule_heating";
/** Written in the run folder by a run with resistive heating. */
export const JOULE_RESULTS = "kkss-joule-v1.json";

export interface JouleResults {
  status: "ok" | "running" | "no_result";
  reason?: string;
  /** Time of the values below, in s; absent for a steady case. */
  time?: number;
  /** Current entering the body at each terminal in A, or in A per metre of depth when `perDepth` is set. */
  terminals: { name: string; voltage: number; current: number }[];
  /** Heat made by the current in W (W/m when `perDepth` is set). */
  power: number;
  /** Heat made since the start in J (J/m when `perDepth` is set); absent for a steady case. */
  energy?: number;
  /** Largest current density at the centre of an element, in A/m². */
  maxCurrentDensity: { value: number; at: [number, number, number] } | undefined;
  /** Hottest node of the run, in K, with its time for a transient case. */
  maxTemperature: { value: number; at: [number, number, number]; time?: number } | undefined;
  perDepth: boolean;
}

export interface JouleSetup {
  modelPartName: string;
  domainSize: 2 | 3;
  steady: boolean;
  /** `value` is in V or A, as a number or a function of t. */
  terminals: { name: string; modelPart: string; drive: "voltage" | "current"; value: JsonValue }[];
  /** In assignment order; a later one replaces an earlier one, as in Kratos. Conductivity in S/m. */
  conductors: { modelPart: string; conductivity: number; coefficient: number }[];
  referenceTemperature: number;
  tolerance: number;
  maxIterations: number;
}

/** Adds the electric part and the renamed output to a thermal document. */
export function applyJouleHeating(document: JsonObject, setup: JouleSetup): JsonObject {
  return {
    ...document,
    // A steady case needs one step, whatever the time settings say.
    ...(setup.steady
      ? {
          problem_data: { ...(document.problem_data as JsonObject), start_time: 0, end_time: 1 },
          solver_settings: { ...(document.solver_settings as JsonObject), time_stepping: { time_step: 1 } },
        }
      : {}),
    output_processes: replaceVtkOutput(document, JOULE_MODULE, "JouleOutput", (p) => ({
      ...p,
      ...(setup.steady ? { output_control_type: "step", output_interval: 1 } : {}),
      nodal_data_value_variables: ["PROJECTED_SCALAR1"],
      element_data_value_variables: ["TEMPERATURE_GRADIENT", "NODAL_AREA"],
    })),
    joule_heating: {
      model_part_name: setup.modelPartName,
      terminals: setup.terminals.map((t) => ({ name: t.name, model_part_name: t.modelPart, drive: t.drive, value: t.value })),
      conductors: setup.conductors.map((c) => ({ model_part_name: c.modelPart, conductivity: c.conductivity, coefficient: c.coefficient })),
      reference_temperature: setup.referenceTemperature,
      temperature_tolerance: setup.tolerance,
      max_iterations: setup.maxIterations,
      steady: setup.steady,
      per_depth: setup.domainSize === 2,
      results_file: JOULE_RESULTS,
    },
  };
}

/** The standard driver, running the analysis of `kkss_joule_heating.py`. */
export function jouleMainScript(standard: string): string {
  const line = "    analysis_stage_class = getattr(analysis_stage_module, analysis_stage_class_name)\n";
  return standard.replace(line, `${line}    # The same analysis, with the current solved before each thermal solve.\n    from ${JOULE_MODULE} import JouleHeatingAnalysis as analysis_stage_class\n`);
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Reads the results file; values are returned only with status "ok". */
export function parseJoule(text: string): JouleResults | undefined {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (typeof r !== "object" || r === null || r.version !== 1) return undefined;
  const terminals = (Array.isArray(r.terminals) ? (r.terminals as unknown[]) : []).flatMap((e) => {
    const t = (e ?? {}) as Record<string, unknown>;
    return typeof t.name === "string" && finite(t.voltage) && finite(t.current) ? [{ name: t.name, voltage: t.voltage, current: t.current }] : [];
  });
  const peak = (v: unknown): { value: number; at: [number, number, number]; time?: number } | undefined => {
    const p = (v ?? {}) as Record<string, unknown>;
    const at = Array.isArray(p.at) ? (p.at as unknown[]).filter(finite) : [];
    return finite(p.value) && at.length === 3
      ? { value: p.value, at: at as [number, number, number], ...(finite(p.time) ? { time: p.time } : {}) }
      : undefined;
  };
  const ok = r.status === "ok" && terminals.length > 0 && finite(r.power);
  return {
    status: ok ? "ok" : r.status === "running" ? "running" : "no_result",
    ...(typeof r.reason === "string" ? { reason: r.reason } : {}),
    ...(ok && finite(r.time) ? { time: r.time } : {}),
    terminals: ok ? terminals : [],
    power: ok ? (r.power as number) : 0,
    ...(ok && finite(r.energy) ? { energy: r.energy } : {}),
    maxCurrentDensity: ok ? peak(r.max_current_density) : undefined,
    maxTemperature: ok ? peak(r.max_temperature) : undefined,
    perDepth: r.per_depth === true,
  };
}

/** Voltage between the two terminals over the current, when there are two and a current flows. */
export function jouleResistance(results: JouleResults): number | undefined {
  const [a, b] = results.terminals;
  return results.terminals.length === 2 && a.current !== 0 ? (a.voltage - b.voltage) / a.current : undefined;
}

/** `kkss_joule_heating.py`, written beside a case with resistive heating. */
export function joulePy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: a thermal analysis whose heat
# source is the loss of a direct current. The current is solved on the conducting
# elements by the steady diffusion elements of Kratos, where TEMPERATURE is then the
# electric potential in V and CONDUCTIVITY the electrical conductivity.
import json
import math
import os
import re

import numpy as np
import KratosMultiphysics as KM
import KratosMultiphysics.ConvectionDiffusionApplication
from KratosMultiphysics import python_linear_solver_factory
from KratosMultiphysics.ConvectionDiffusionApplication.convection_diffusion_analysis import ConvectionDiffusionAnalysis
from KratosMultiphysics.vtk_output_process import VtkOutputProcess

T = KM.TEMPERATURE
HEAT = KM.HEAT_FLUX
POTENTIAL = KM.KratosGlobals.GetVariable("PROJECTED_SCALAR1")
CURRENT = KM.TEMPERATURE_GRADIENT
LOSS = KM.NODAL_AREA

${RENAMED_VTK_OUTPUT_PY}

class JouleOutput(RenamedVtkOutput):
    names = {b"PROJECTED_SCALAR1": b"ELECTRIC_POTENTIAL", b"TEMPERATURE_GRADIENT": b"CURRENT_DENSITY", b"NODAL_AREA": b"JOULE_HEAT"}


def Factory(settings, model):
    return JouleOutput(model, settings["Parameters"])


class NoResult(Exception):
    """The case has no meaningful answer; the message says why."""


class Conductors:
    """The current through the conducting elements, for terminals of given voltage or current."""

    def __init__(self, model, settings, fail):
        self.fail = fail
        part = model[settings["model_part_name"].GetString()]
        if part.IsDistributed():
            fail("Resistive heating runs in one process. Switch parallel MPI off.")
        self.dimension = part.ProcessInfo[KM.DOMAIN_SIZE]
        self.nodes = list(part.Nodes)
        index = {n.Id: i for i, n in enumerate(self.nodes)}
        self.x = np.array([(n.X0, n.Y0, n.Z0) for n in self.nodes])
        elements = list(part.Elements)
        position = {e.Id: i for i, e in enumerate(elements)}
        sigma, slope = np.zeros(len(elements)), np.zeros(len(elements))
        for c in settings["conductors"].values():
            for e in model[c["model_part_name"].GetString()].Elements:
                sigma[position[e.Id]] = c["conductivity"].GetDouble()
                slope[position[e.Id]] = c["coefficient"].GetDouble()
        self.reference = settings["reference_temperature"].GetDouble()
        # Heat is given at the nodes. The average weighted by element size keeps its total.
        self.around = np.zeros(len(self.nodes))
        for e in elements:
            ids = [index[n.Id] for n in e.GetNodes()]
            self.around[ids] += e.GetGeometry().DomainSize()

        # Bodies that touch, nodes tied where two materials meet, and the nodes of one terminal are connected.
        parent = list(range(len(self.nodes)))

        def find(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        def join(ids):
            first = find(ids[0])
            for i in ids[1:]:
                parent[find(i)] = first

        self.elements = [e for e, s in zip(elements, sigma) if s > 0]
        if not self.elements:
            fail("No body conducts electricity. Give at least one material an electrical conductivity.")
        keep = sigma > 0
        connect = np.array([[index[n.Id] for n in e.GetNodes()] for e in self.elements])
        inside = np.zeros(len(self.nodes), dtype=bool)
        inside[connect] = True
        for ids in connect.tolist():
            join(ids)
        ties = []
        for tie in part.MasterSlaveConstraints:
            slaves, masters = [[index[d.Id()] for d in dofs] for dofs in (tie.GetSlaveDofsVector(), tie.GetMasterDofsVector())]
            if len(slaves) == len(masters) == 1 and inside[slaves[0]] and inside[masters[0]] and np.allclose(self.x[slaves[0]], self.x[masters[0]]):
                ties.append((slaves[0], masters[0]))
                join([slaves[0], masters[0]])

        groups = []
        for t in settings["terminals"].values():
            name = t["name"].GetString()
            ids = {index[n.Id] for n in model[t["model_part_name"].GetString()].Nodes}
            ids = {i for i in ids if inside[i]}
            if not ids:
                fail(f'The terminal "{name}" does not touch a conducting body.')
            value = t["value"]
            drive = (t["drive"].GetString(), KM.GenericFunctionUtility(value.GetString() if value.IsString() else repr(value.GetDouble())))
            groups.append((name, ids, drive))
        for k, (name, ids, _) in enumerate(groups):
            for other, others, _ in groups[:k]:
                if ids & others:
                    fail(f'The terminals "{other}" and "{name}" touch each other. Give them parts that do not share nodes, or use one terminal.')
            join(sorted(ids))
        self.names = [g[0] for g in groups]
        self.drives = [g[2] for g in groups]

        # Only circuits with two terminals carry a current. Each needs one voltage as its reference.
        circuits = {}
        for k, (_, ids, _) in enumerate(groups):
            circuits.setdefault(find(min(ids)), []).append(k)
        for members in circuits.values():
            named = " and ".join(f'"{self.names[k]}"' for k in members)
            if len(members) < 2:
                fail(f"No current can flow through the terminal {named}: no conducting path leads from it to another terminal.")
            if all(self.drives[k][0] == "current" for k in members):
                fail(f"The terminals {named} are all given a current. Give one of them a voltage, for example 0 V.")
        self.circuits = [(root, members) for root, members in circuits.items()]
        live = np.array([find(ids[0]) in circuits for ids in connect.tolist()])
        self.elements = [e for e, l in zip(self.elements, live) if l]
        self.connect = connect[live]
        self.sigma, self.slope = sigma[keep][live], slope[keep][live]
        self.depends = bool(self.slope.any())
        self.size = np.array([e.GetGeometry().DomainSize() for e in self.elements])
        self.centre = self.x[self.connect].mean(axis=1)
        # Gradients of the shape functions, constant in a triangle or tetrahedron.
        corners = self.x[self.connect][:, :, : self.dimension]
        inverse = np.linalg.inv(np.swapaxes(corners[:, 1:] - corners[:, :1], 1, 2))
        self.gradient = np.concatenate([-inverse.sum(axis=1, keepdims=True), inverse], axis=1)
        self.circuit = np.full(len(self.nodes), -1)
        for c, (root, _) in enumerate(self.circuits):
            for i in np.unique(self.connect).tolist():
                if find(i) == root:
                    self.circuit[i] = c
        self.nodal_sigma, self.nodal_slope = np.zeros(len(self.nodes)), np.zeros(len(self.nodes))
        self.nodal_sigma[self.connect] = self.sigma[:, None]
        self.nodal_slope[self.connect] = self.slope[:, None]
        self.terminal = np.full(len(self.nodes), -1)
        for k, (_, ids, _) in enumerate(groups):
            self.terminal[list(ids)] = k
        # A node tied to a terminal belongs to it, and then needs no tie.
        for a, b in ties:
            k = max(self.terminal[a], self.terminal[b])
            if k >= 0:
                self.terminal[a] = self.terminal[b] = k
        self.shape = None
        self.CreateSolver(model, [(a, b) for a, b in ties if self.terminal[a] < 0 and self.circuit[a] >= 0])

    def CreateSolver(self, model, ties):
        part = model.CreateModelPart("KkssConductors")
        part.ProcessInfo[KM.DOMAIN_SIZE] = self.dimension
        settings = KM.ConvectionDiffusionSettings()
        settings.SetUnknownVariable(T)
        settings.SetDiffusionVariable(KM.CONDUCTIVITY)
        settings.SetVolumeSourceVariable(HEAT)
        part.ProcessInfo.SetValue(KM.CONVECTION_DIFFUSION_SETTINGS, settings)
        for variable in (T, KM.CONDUCTIVITY, HEAT):
            part.AddNodalSolutionStepVariable(variable)
        self.used = np.nonzero(self.circuit >= 0)[0].tolist()
        self.copy = {i: part.CreateNewNode(self.nodes[i].Id, *self.x[i]) for i in self.used}
        KM.VariableUtils().AddDof(T, part)
        properties = part.CreateNewProperties(0)
        name = f"LaplacianElement{self.dimension}D{self.dimension + 1}N"
        for e, ids in zip(self.elements, self.connect.tolist()):
            part.CreateNewElement(name, e.Id, [self.nodes[i].Id for i in ids], properties)
        for k, (a, b) in enumerate(ties):
            part.CreateNewMasterSlaveConstraint("LinearMasterSlaveConstraint", k + 1, self.copy[b], T, self.copy[a], T, 1.0, 0.0)
        for i in self.used:
            if self.terminal[i] >= 0:
                self.copy[i].Fix(T)
        linear = python_linear_solver_factory.ConstructSolver(KM.Parameters("""{
            "solver_type": "amgcl", "smoother_type": "ilu0", "krylov_type": "cg", "coarsening_type": "aggregation",
            "max_iteration": 1000, "tolerance": 1e-10, "scaling": false, "verbosity": 0 }"""))
        self.strategy = KM.ResidualBasedLinearStrategy(
            part, KM.ResidualBasedIncrementalUpdateStaticScheme(), KM.ResidualBasedBlockBuilderAndSolver(linear), False, False, False, False)
        self.strategy.SetEchoLevel(0)

    def SolveShapes(self, factor):
        """The potential for 1 V at each terminal and 0 V at the others, and the conductances."""
        scale = self.nodal_sigma.max()
        for i in self.used:
            self.copy[i].SetSolutionStepValue(KM.CONDUCTIVITY, self.nodal_sigma[i] * factor[i] / scale)
        self.shape = np.zeros((len(self.names), len(self.nodes)))
        for c, (_, members) in enumerate(self.circuits):
            here = self.circuit == c
            for k in members[1:]:
                for i in self.used:
                    if self.terminal[i] >= 0:
                        self.copy[i].SetSolutionStepValue(T, 1.0 if self.terminal[i] == k else 0.0)
                self.strategy.Solve()
                self.shape[k, self.used] = [self.copy[i].GetSolutionStepValue(T) for i in self.used]
            # The potentials of all terminals of a circuit add up to 1 V.
            self.shape[members[0], here] = 1.0 - self.shape[members[1:]][:, here].sum(axis=0)
        if not np.isfinite(self.shape).all():
            self.fail("The solver found no finite electric potential.")
        self.conductivity = self.sigma * factor[self.connect].mean(axis=1)
        self.field = -np.einsum("ken,end->ked", self.shape[:, self.connect], self.gradient)
        self.conductance = np.einsum("ied,jed,e->ij", self.field, self.field, self.conductivity * self.size)

    def Solve(self, temperature, time):
        """Heat per volume at the nodes. Without temperatures the conductivity is that at the reference."""
        if self.depends or self.shape is None:
            factor = np.ones(len(self.nodes))
            if self.depends and temperature is not None:
                change = 1.0 + self.nodal_slope * (temperature - self.reference)
                worst = np.where(self.circuit >= 0, change, 1.0)
                if not (np.isfinite(worst).all() and worst.min() > 0.05):
                    i = int(np.nanargmin(worst))
                    self.fail(f"The temperature reached {temperature[i]:.4g} K, where the resistance of the material would be {worst[i]:.3g} times its reference value. The coefficient does not hold that far.")
                factor = 1.0 / np.where(self.circuit >= 0, change, 1.0)
            self.SolveShapes(factor)
        given = np.array([f.CallFunction(0.0, 0.0, 0.0, time, 0.0, 0.0, 0.0) for _, f in self.drives])
        by_current = np.array([kind == "current" for kind, _ in self.drives])
        self.voltages = np.where(by_current, 0.0, given)
        if by_current.any():
            G = self.conductance
            rest = given[by_current] - G[by_current][:, ~by_current] @ given[~by_current]
            self.voltages[by_current] = np.linalg.solve(G[by_current][:, by_current], rest)
        self.currents = self.conductance @ self.voltages
        self.potential = self.voltages @ self.shape
        self.density = np.einsum("k,ked->ed", self.voltages, self.field) * self.conductivity[:, None]
        self.loss = (self.density ** 2).sum(axis=1) / self.conductivity
        self.power = math.fsum(self.loss * self.size)
        heat = np.zeros(len(self.nodes))
        np.add.at(heat, self.connect, (self.size * self.loss)[:, None])
        return np.divide(heat, self.around, out=np.zeros_like(heat), where=self.around > 0)

    def WriteFields(self):
        for i in self.used:
            self.nodes[i].SetValue(POTENTIAL, float(self.potential[i]))
        density = np.zeros((len(self.elements), 3))
        density[:, : self.dimension] = self.density
        for e, vector, loss in zip(self.elements, density.tolist(), self.loss.tolist()):
            e.SetValue(CURRENT, KM.Array3(vector))
            e.SetValue(LOSS, loss)


class JouleHeatingAnalysis(ConvectionDiffusionAnalysis):
    def __init__(self, model, parameters):
        self.joule = parameters["joule_heating"]
        self.steady = self.joule["steady"].GetBool()
        self.file = self.joule["results_file"].GetString()
        self.report = {"version": 1, "status": "running", "per_depth": self.joule["per_depth"].GetBool()}
        self.Report()
        super().__init__(model, parameters)

    def Report(self):
        with open(self.file + ".tmp", "w") as out:
            json.dump(self.report, out, indent=1)
        os.replace(self.file + ".tmp", self.file)

    def Fail(self, reason):
        self.report = {"version": 1, "status": "no_result", "reason": reason, "per_depth": self.report["per_depth"]}
        self.Report()
        raise NoResult(reason)

    def Initialize(self):
        super().Initialize()
        self.current = Conductors(self.model, self.joule, self.Fail)
        self.nodes = self.current.nodes
        self.given, self.total = np.zeros(len(self.nodes)), np.full(len(self.nodes), np.nan)
        self.previous = None
        self.energy = 0.0
        self.hottest = None
        # The heat at the start of a transient run, which the first step also uses.
        self.ReadGivenHeat()
        self.ApplyHeat(None if self.steady else self.Temperatures())
        self.current.WriteFields()

    def Temperatures(self):
        return np.array([n.GetSolutionStepValue(T) for n in self.nodes])

    def ReadGivenHeat(self):
        """Heat the case itself gives. Nodes that still hold our last total got no new value."""
        now = np.array([n.GetSolutionStepValue(HEAT) for n in self.nodes])
        self.given = np.where(now == self.total, self.given, now)

    def ApplyHeat(self, temperature):
        time = self.GetComputingModelPart().ProcessInfo[KM.TIME]
        self.total = self.given + self.current.Solve(temperature, time)
        for n, value in zip(self.nodes, self.total.tolist()):
            n.SetSolutionStepValue(HEAT, value)

    def InitializeSolutionStep(self):
        super().InitializeSolutionStep()
        self.ReadGivenHeat()

    def SolveSolutionStep(self):
        guess = None if self.steady else self.Temperatures()
        if not self.current.depends:
            self.ApplyHeat(guess)
            return super().SolveSolutionStep()
        tolerance, last, relax = self.joule["temperature_tolerance"].GetDouble(), None, 1.0
        for iteration in range(self.joule["max_iterations"].GetInt()):
            self.ApplyHeat(guess)
            converged = super().SolveSolutionStep()
            found = self.Temperatures()
            if not np.isfinite(found).all():
                self.Fail("The temperatures grew without limit. The current makes more heat than the case can carry away.")
            if guess is None:
                guess = found
                continue
            residual = found - guess
            if np.abs(residual).max() <= tolerance:
                return converged
            if last is not None:
                # Aitken: the step that would have cancelled the last change.
                change = residual - last
                relax = min(1.0, max(0.05, -relax * float(last @ change) / max(float(change @ change), 1e-300)))
            guess, last = guess + relax * residual, residual
        self.Fail(f"The current and the temperature did not settle in {iteration + 1} rounds; the last one still changed {np.abs(found - guess).max():.3g} K. The current may make more heat than the case can carry away.")

    def FinalizeSolutionStep(self):
        self.current.WriteFields()
        info = self.GetComputingModelPart().ProcessInfo
        time, power = info[KM.TIME], self.current.power
        if self.previous is not None:
            self.energy += 0.5 * (power + self.previous[1]) * (time - self.previous[0])
        self.previous = (time, power)
        temperature = self.Temperatures()
        top = int(temperature.argmax())
        if self.hottest is None or temperature[top] > self.hottest["value"]:
            self.hottest = {"value": float(temperature[top]), "at": self.current.x[top].tolist(), **({} if self.steady else {"time": time})}
        super().FinalizeSolutionStep()

    def InitializeEnergy(self):
        self.previous = (self.GetComputingModelPart().ProcessInfo[KM.TIME], self.current.power)

    def RunSolutionLoop(self):
        self.InitializeEnergy()
        super().RunSolutionLoop()

    def Finalize(self):
        super().Finalize()
        c = self.current
        if self.hottest is None or not math.isfinite(self.hottest["value"]):
            self.Fail("The run solved no step with finite temperatures.")
        strength = np.linalg.norm(c.density, axis=1)
        top = int(strength.argmax())
        self.report.update(
            status="ok",
            terminals=[{"name": n, "voltage": float(v), "current": float(i)} for n, v, i in zip(c.names, c.voltages, c.currents)],
            power=c.power,
            max_current_density={"value": float(strength[top]), "at": c.centre[top].tolist()},
            max_temperature=self.hottest,
            **({} if self.steady else {"time": self.previous[0], "energy": self.energy}),
        )
        self.Report()
`;
}
