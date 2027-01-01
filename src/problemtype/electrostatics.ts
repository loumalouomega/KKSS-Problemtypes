/**
 * Electrostatics on the stationary diffusion solver. The electric potential obeys
 * the steady heat equation with the permittivity in place of the conductivity, so
 * Kratos solves it as it is. The process below gives the charges to the solver,
 * finds the capacitances and writes every result under its electrical name.
 */

import type { JsonObject, JsonValue } from "./types";

/** Vacuum permittivity in F/m (CODATA 2018). */
export const VACUUM_PERMITTIVITY = 8.8541878128e-12;
export const ELECTROSTATICS_MODULE = "kkss_electrostatics";
/** Written in the run folder by an electrostatic run. */
export const ELECTROSTATICS_RESULTS = "kkss-electrostatics-v1.json";
export const POTENTIAL = "ELECTRIC_POTENTIAL";

export interface ElectrostaticResults {
  status: "ok" | "running" | "no_result";
  reason?: string;
  /** The charge on each electrode, in C, or in C per metre of depth when `perDepth` is set. */
  electrodes: { name: string; voltage: number; charge: number }[];
  /** Charge given to bodies and faces, in the same unit. */
  freeCharge: number;
  /** Stored energy in J (J/m when `perDepth` is set). */
  energy: number;
  /** Largest field strength at the centre of an element, in V/m. */
  maxField: { value: number; element: number; at: [number, number, number] } | undefined;
  /** Capacitance between each pair of electrodes in F (F/m when `perDepth` is set). */
  capacitances: { between: [string, string]; value: number }[];
  perDepth: boolean;
}

/** One process entry of a generated document, as far as this module reads it. */
type Entry = JsonObject & { python_module?: JsonValue; Parameters?: JsonObject };

/** Kratos's own names for what this problemtype calls by electrical names. */
const KRATOS_NAMES: Record<string, string> = { [POTENTIAL]: "TEMPERATURE" };

/** Replaces the VTK writers of a document by `module.process`, with the parameters `change` returns. */
export function replaceVtkOutput(document: JsonObject, module: string, process: string, change: (parameters: JsonObject) => JsonObject): JsonObject {
  const outputs = (document.output_processes ?? {}) as Record<string, JsonValue[]>;
  return Object.fromEntries(
    Object.entries(outputs).map(([group, list]) => [
      group,
      (list as Entry[]).map((entry) => {
        if (entry.python_module !== "vtk_output_process") return entry;
        const { kratos_module: _module, ...rest } = entry;
        return {
          ...rest,
          python_module: module,
          process_name: process,
          help: "This process writes postprocessing files for Paraview, with electrical names",
          Parameters: change(entry.Parameters ?? {}),
        };
      }),
    ])
  ) as JsonObject;
}

export interface ElectrostaticSetup {
  modelPartName: string;
  domainSize: 2 | 3;
  electrodes: { name: string; modelPart: string; voltage: number }[];
  /** Charge densities given to bodies, in C/m³. */
  bodyCharges: { modelPart: string; density: number }[];
  capacitances: boolean;
}

/** Number of solves: one per electrode at a unit voltage, then the case itself. */
export function electrostaticSolves(setup: Pick<ElectrostaticSetup, "electrodes" | "capacitances">): number {
  return setup.capacitances && setup.electrodes.length > 1 ? setup.electrodes.length + 1 : 1;
}

/** Adds the process and the renamed output to a stationary diffusion document. */
export function applyElectrostatics(document: JsonObject, setup: ElectrostaticSetup): JsonObject {
  const solves = electrostaticSolves(setup);
  const processes = (document.processes ?? {}) as Record<string, JsonValue[]>;
  const process: JsonObject = {
    python_module: ELECTROSTATICS_MODULE,
    process_name: "ElectrostaticsProcess",
    Parameters: {
      model_part_name: setup.modelPartName,
      electrodes: setup.electrodes.map((e) => ({ name: e.name, model_part_name: e.modelPart, voltage: e.voltage })),
      body_charges: setup.bodyCharges.map((c) => ({ model_part_name: c.modelPart, density: c.density })),
      solves,
      per_depth: setup.domainSize === 2,
      results_file: ELECTROSTATICS_RESULTS,
    },
  };
  const renamed = replaceVtkOutput(document, ELECTROSTATICS_MODULE, "ElectrostaticsOutput", (p) => ({
    ...p,
    output_control_type: "step",
    output_interval: 1,
    solves,
    nodal_solution_step_data_variables: [
      ...new Set(((p.nodal_solution_step_data_variables ?? []) as string[]).map((name) => KRATOS_NAMES[name] ?? name)),
    ],
    element_data_value_variables: ["TEMPERATURE_GRADIENT", "NODAL_AREA"],
  }));
  return {
    ...document,
    problem_data: { ...(document.problem_data as JsonObject), start_time: 0, end_time: solves - 0.5 },
    // Last, so that a unit-voltage solve overrides the values the case itself assigns.
    processes: { ...processes, list_other_processes: [...(processes.list_other_processes ?? []), process] },
    output_processes: renamed,
  };
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Reads the results file; values are returned only with status "ok". */
export function parseElectrostatics(text: string): ElectrostaticResults | undefined {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (typeof r !== "object" || r === null || r.version !== 1) return undefined;
  const rows = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : [];
  const electrodes = rows(r.electrodes).flatMap((e) =>
    typeof e.name === "string" && finite(e.voltage) && finite(e.charge) ? [{ name: e.name, voltage: e.voltage, charge: e.charge }] : []
  );
  const capacitances = rows(r.capacitances).flatMap((c) => {
    const [a, b] = Array.isArray(c.between) ? (c.between as unknown[]) : [];
    return typeof a === "string" && typeof b === "string" && finite(c.value) ? [{ between: [a, b] as [string, string], value: c.value }] : [];
  });
  const ok = r.status === "ok" && electrodes.length > 0 && finite(r.energy);
  const [field] = rows([r.max_field]);
  const at = Array.isArray(field?.at) ? (field.at as unknown[]).filter(finite) : [];
  return {
    status: ok ? "ok" : r.status === "running" ? "running" : "no_result",
    ...(typeof r.reason === "string" ? { reason: r.reason } : {}),
    electrodes: ok ? electrodes : [],
    freeCharge: ok && finite(r.free_charge) ? r.free_charge : 0,
    energy: ok ? (r.energy as number) : 0,
    maxField: ok && finite(field?.value) && finite(field?.element) && at.length === 3
      ? { value: field.value, element: field.element, at: at as [number, number, number] }
      : undefined,
    capacitances: ok ? capacitances : [],
    perDepth: r.per_depth === true,
  };
}

const PREFIXES: [number, string][] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];

/** A value with four figures and an SI prefix, e.g. 2.24e-11 F as "22.40 pF". */
export function siValue(value: number, unit: string): string {
  const size = Math.abs(value);
  if (size === 0) return `0 ${unit}`;
  const [scale, prefix] = PREFIXES.find(([s]) => size >= s * 0.99995) ?? PREFIXES[PREFIXES.length - 1];
  return `${Number((value / scale).toPrecision(4))} ${prefix}${unit}`;
}

/** A result writer that replaces Kratos's field names by the class's `names`; needs os, re and VtkOutputProcess. */
export const RENAMED_VTK_OUTPUT_PY = `
class RenamedVtkOutput(VtkOutputProcess):
    names = {}

    def __init__(self, model, settings):
        self.folder = settings["output_path"].GetString()
        self.renamed = set()
        super().__init__(model, settings)

    def PrintOutput(self):
        super().PrintOutput()
        for name in sorted(os.listdir(self.folder)):
            if not name.endswith(".vtk") or name in self.renamed:
                continue
            self.renamed.add(name)
            path = os.path.join(self.folder, name)
            with open(path, "rb") as file:
                text = file.read()
            text = re.sub(rb"(?m)^([A-Z0-9_]+)(?= \\d+ \\d+ )", lambda m: self.names.get(m[1], m[1]), text)
            with open(path, "wb") as file:
                file.write(text)
`;

/** `kkss_electrostatics.py`, written beside an electrostatic case. */
export function electrostaticsPy(): string {
  return `# Generated by the Kratos MDPA Preview case generator: electrostatics on the steady
# diffusion solver. The unknown Kratos calls TEMPERATURE is the electric potential in
# V, CONDUCTIVITY is the permittivity in F/m, HEAT_FLUX a charge density in C/m3,
# FACE_HEAT_FLUX one in C/m2 and REACTION_FLUX the charge in C that holds an electrode at
# its voltage.
import json
import math
import os
import re

import numpy as np
import KratosMultiphysics
import KratosMultiphysics.ConvectionDiffusionApplication
from KratosMultiphysics.vtk_output_process import VtkOutputProcess

V = KratosMultiphysics.TEMPERATURE
CHARGE = KratosMultiphysics.REACTION_FLUX
BODY = KratosMultiphysics.HEAT_FLUX
FACE = KratosMultiphysics.FACE_HEAT_FLUX
FIELD = KratosMultiphysics.TEMPERATURE_GRADIENT
ENERGY = KratosMultiphysics.NODAL_AREA
NAMES = {
    b"TEMPERATURE": b"ELECTRIC_POTENTIAL",
    b"TEMPERATURE_GRADIENT": b"ELECTRIC_FIELD",
    b"NODAL_AREA": b"ELECTRIC_ENERGY_DENSITY",
}

${RENAMED_VTK_OUTPUT_PY}


def Factory(settings, model):
    kind = ElectrostaticsOutput if settings["process_name"].GetString() == "ElectrostaticsOutput" else ElectrostaticsProcess
    return kind(model, settings["Parameters"])


class NoResult(Exception):
    """The case has no meaningful answer; the message says why."""


class ElectrostaticsProcess(KratosMultiphysics.Process):
    def __init__(self, model, settings):
        super().__init__()
        self.model = model
        self.root = settings["model_part_name"].GetString()
        self.parts = [(e["name"].GetString(), e["model_part_name"].GetString(), e["voltage"].GetDouble()) for e in settings["electrodes"].values()]
        self.charges = [(c["model_part_name"].GetString(), c["density"].GetDouble()) for c in settings["body_charges"].values()]
        self.solves = settings["solves"].GetInt()
        self.report = {"version": 1, "status": "running", "per_depth": settings["per_depth"].GetBool()}
        self.file = settings["results_file"].GetString()
        self.solve = 0
        self.matrix = []
        self.Write()

    def Write(self):
        with open(self.file + ".tmp", "w") as out:
            json.dump(self.report, out, indent=1)
        os.replace(self.file + ".tmp", self.file)

    def Fail(self, reason):
        self.report.update(status="no_result", reason=reason)
        self.Write()
        raise NoResult(reason)

    def ExecuteInitialize(self):
        # Parts that touch are one conductor.
        groups = []
        for name, path, voltage in self.parts:
            nodes = {n.Id: n for n in self.model[path].Nodes}
            if not nodes:
                self.Fail(f'The electrode "{name}" has no nodes.')
            touching = [g for g in groups if not g[1].keys().isdisjoint(nodes)]
            merged = ([name], nodes, voltage)
            for g in touching:
                if abs(g[2] - voltage) > 1e-9 * max(1.0, abs(g[2]), abs(voltage)):
                    self.Fail(f'The electrodes "{" + ".join(g[0])}" and "{name}" touch each other, so they need the same voltage.')
                merged = (g[0] + merged[0], {**g[1], **merged[1]}, voltage)
                groups.remove(g)
            groups.append(merged)
        self.electrodes = [(" + ".join(names), list(nodes.values())) for names, nodes, _ in groups]
        self.voltages = [voltage for _, _, voltage in groups]
        self.JoinTiedNodes()
        self.ReadMesh()

    def JoinTiedNodes(self):
        # Where two materials meet, each has its own nodes, tied to those of the other. A tie
        # to an electrode becomes a node of the electrode, which then also gets its charge.
        root = self.model[self.root]
        electrode = {n.Id: k for k, (_, nodes) in enumerate(self.electrodes) for n in nodes}
        self.joined = []
        for tie in root.MasterSlaveConstraints:
            ends = [d.Id() for d in tie.GetSlaveDofsVector()] + [d.Id() for d in tie.GetMasterDofsVector()]
            k = next((electrode[i] for i in ends if i in electrode), None)
            if k is None:
                continue
            tie.Set(KratosMultiphysics.ACTIVE, False)
            for i in ends:
                if i not in electrode:
                    electrode[i] = k
                    self.electrodes[k][1].append(root.Nodes[i])
                    self.joined.append((root.Nodes[i], self.voltages[k]))

    def ReadMesh(self):
        part = self.model[self.root]
        if part.IsDistributed():
            self.Fail("Electrostatics runs in one process. Switch parallel MPI off.")
        self.nodes = list(part.Nodes)
        index = {n.Id: i for i, n in enumerate(self.nodes)}
        x = np.array([(n.X0, n.Y0, n.Z0) for n in self.nodes])
        self.elements = list(part.Elements)
        self.connect = np.array([[index[n.Id] for n in e.GetNodes()] for e in self.elements])
        self.permittivity = np.array([e.Properties[KratosMultiphysics.CONDUCTIVITY] for e in self.elements])
        self.size = np.array([e.GetGeometry().DomainSize() for e in self.elements])
        self.centre = x[self.connect].mean(axis=1)
        # Gradients of the shape functions, constant in a triangle or tetrahedron.
        dimension = part.ProcessInfo[KratosMultiphysics.DOMAIN_SIZE]
        corners = x[self.connect][:, :, :dimension]
        inverse = np.linalg.inv(np.swapaxes(corners[:, 1:] - corners[:, :1], 1, 2))
        self.gradient = np.concatenate([-inverse.sum(axis=1, keepdims=True), inverse], axis=1)
        # The solver reads charge densities at the nodes. The average weighted by element
        # size keeps the total charge of each body right.
        density = np.zeros(len(self.elements))
        position = {e.Id: i for i, e in enumerate(self.elements)}
        for path, value in self.charges:
            for e in self.model[path].Elements:
                density[position[e.Id]] = value
        around, charge = np.zeros(len(self.nodes)), np.zeros(len(self.nodes))
        np.add.at(around, self.connect, self.size[:, None])
        np.add.at(charge, self.connect, (self.size * density)[:, None])
        self.nodal_density = np.divide(charge, around, out=np.zeros_like(charge), where=around > 0)
        self.loaded = np.nonzero(self.nodal_density)[0]

    def ExecuteInitializeSolutionStep(self):
        self.solve += 1
        last = self.solve == self.solves
        for i in self.loaded:
            self.nodes[i].SetSolutionStepValue(BODY, self.nodal_density[i] if last else 0.0)
        for node, voltage in self.joined:
            node.Fix(V)
            node.SetSolutionStepValue(V, voltage)
        if last:
            return
        for k, (_, nodes) in enumerate(self.electrodes):
            for n in nodes:
                n.SetSolutionStepValue(V, 1.0 if k == self.solve - 1 else 0.0)
        for n in self.nodes:
            n.SetSolutionStepValue(FACE, 0.0)

    def ExecuteFinalizeSolutionStep(self):
        charges = [math.fsum(n.GetSolutionStepValue(CHARGE) for n in nodes) for _, nodes in self.electrodes]
        if self.solve > len(self.electrodes) and self.solve < self.solves:
            return  # Electrodes that touch were joined, so fewer solves are needed.
        if self.solve < self.solves:
            self.matrix.append(charges)
            return
        potential = np.array([n.GetSolutionStepValue(V) for n in self.nodes])
        if not (np.isfinite(potential).all() and np.isfinite(charges).all()):
            self.Fail("The solver returned no finite potential. Check that every body reaches an electrode.")
        gradient = np.einsum("en,end->ed", potential[self.connect], self.gradient)
        field = np.zeros((len(self.elements), 3))
        field[:, : gradient.shape[1]] = -gradient
        energy = 0.5 * self.permittivity * (gradient ** 2).sum(axis=1) * self.size
        for e, vector, density in zip(self.elements, field, energy / self.size):
            e.SetValue(FIELD, KratosMultiphysics.Array3(vector.tolist()))
            e.SetValue(ENERGY, float(density))
        strength = np.linalg.norm(field, axis=1)
        top = int(strength.argmax())
        names = [name for name, _ in self.electrodes]
        self.report.update(
            status="ok",
            electrodes=[{"name": n, "voltage": v, "charge": q} for n, v, q in zip(names, self.voltages, charges)],
            free_charge=-math.fsum(charges),
            energy=math.fsum(energy),
            max_field={"value": float(strength[top]), "element": self.elements[top].Id, "at": self.centre[top].tolist()},
            capacitances=[
                {"between": [names[i], names[j]], "value": -0.5 * (self.matrix[i][j] + self.matrix[j][i])}
                for i in range(len(self.matrix)) for j in range(i + 1, len(self.matrix))
            ],
        )
        self.Write()


class ElectrostaticsOutput(RenamedVtkOutput):
    """Writes the case itself, not the unit-voltage solves, under electrical names."""

    names = NAMES

    def __init__(self, model, settings):
        self.root = model[settings["model_part_name"].GetString()]
        self.solves = settings["solves"].GetInt()
        settings.RemoveValue("solves")
        super().__init__(model, settings)

    def IsOutputStep(self):
        return self.root.ProcessInfo[KratosMultiphysics.STEP] == self.solves
`;
}
