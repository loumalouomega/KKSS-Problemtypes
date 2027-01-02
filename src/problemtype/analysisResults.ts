/** Reads the results a run writes beside its frames: load factors, loaded frequencies, charges, capacitances and currents. */

import * as fs from "node:fs";
import * as path from "node:path";

import { t } from "../parser/i18n/runtime";
import { EARTHQUAKE_MASS_SHARE, EARTHQUAKE_RESULTS, parseEarthquake, type EarthquakeResults } from "./earthquake";
import { ELECTROSTATICS_RESULTS, parseElectrostatics, siValue, type ElectrostaticResults } from "./electrostatics";
import { JOULE_RESULTS, jouleResistance, parseJoule, type JouleResults } from "./jouleHeating";
import { ENERGY_DRIFT_LIMIT, ENERGY_RESULTS, energyDrift, parseEnergy, percent, type EnergyBalance } from "./energyBalance";
import { PARTICLE_CONTACT_RESULTS, SEVERAL_FACES_LIMIT, parseParticleContact, type ParticleContactResults } from "./particleStructure";
import { RESTS_ON_RESULTS, parseRestsOn, type RestsOnResults } from "./restsOn";
import {
  BUCKLING_RESULTS,
  BucklingResults,
  LoadedFrequencies,
  PRELOAD_RESULTS,
  parseBucklingResults,
  parseLoadedFrequencies,
} from "./stability";

export interface AnalysisResults {
  buckling?: BucklingResults;
  earthquake?: EarthquakeResults;
  loadedFrequencies?: LoadedFrequencies;
  electrostatics?: ElectrostaticResults;
  jouleHeating?: JouleResults;
  restsOn?: RestsOnResults;
  energy?: EnergyBalance;
  particleContact?: ParticleContactResults;
}

/**
 * What a run wrote in the case folder. A file older
 * than the case's own settings belongs to an earlier version of the case and is
 * not returned.
 */
export function readAnalysisResults(caseDir: string): AnalysisResults | undefined {
  const read = (name: string): string | undefined => {
    try {
      const file = path.join(caseDir, name);
      const document = ["ProjectParameters.json", "ProjectParametersCoSim.json"].map((f) => path.join(caseDir, f)).find((f) => fs.existsSync(f));
      if (!document) return undefined;
      const settings = fs.statSync(document);
      return fs.statSync(file).mtimeMs >= settings.mtimeMs ? fs.readFileSync(file, "utf8") : undefined;
    } catch {
      return undefined;
    }
  };
  const parse = <T>(name: string, parser: (text: string) => T | undefined): T | undefined => {
    const text = read(name);
    return text === undefined ? undefined : parser(text);
  };
  const buckling = parse(BUCKLING_RESULTS, parseBucklingResults);
  const earthquake = parse(EARTHQUAKE_RESULTS, parseEarthquake);
  const loadedFrequencies = parse(PRELOAD_RESULTS, parseLoadedFrequencies);
  const electrostatics = parse(ELECTROSTATICS_RESULTS, parseElectrostatics);
  const jouleHeating = parse(JOULE_RESULTS, parseJoule);
  const restsOn = parse(RESTS_ON_RESULTS, parseRestsOn);
  const energy = parse(ENERGY_RESULTS, parseEnergy);
  const particleContact = parse(PARTICLE_CONTACT_RESULTS, parseParticleContact);
  if (!buckling && !earthquake && !loadedFrequencies && !electrostatics && !jouleHeating && !restsOn && !energy && !particleContact) return undefined;
  return {
    ...(buckling ? { buckling } : {}),
    ...(earthquake ? { earthquake } : {}),
    ...(loadedFrequencies ? { loadedFrequencies } : {}),
    ...(electrostatics ? { electrostatics } : {}),
    ...(jouleHeating ? { jouleHeating } : {}),
    ...(restsOn ? { restsOn } : {}),
    ...(energy ? { energy } : {}),
    ...(particleContact ? { particleContact } : {}),
  };
}

/** The run's answer in one line per analysis, for the run list and the sidebar's status. */
export function analysisResultRows({ buckling, earthquake, loadedFrequencies, electrostatics, jouleHeating, restsOn, energy, particleContact }: AnalysisResults): { label: string; ok: boolean }[] {
  const rows: { label: string; ok: boolean }[] = [];
  if (buckling?.status === "ok") {
    rows.push({ label: t("Buckles at {n} times the loads", { n: buckling.factors[0].toPrecision(4) }), ok: buckling.factors[0] >= 1 });
  } else if (buckling) {
    rows.push({ label: t("No buckling load: {reason}", { reason: buckling.reason ?? t("the run did not finish") }), ok: false });
  }
  if (earthquake?.status === "ok") {
    for (const d of earthquake.directions) {
      if (!d.complete) {
        rows.push({ label: t("Incomplete along {axis}: the modes hold {p} % of the mass and need {n} %. Ask for more modes", { axis: d.axis.toUpperCase(), p: (100 * d.share).toFixed(0), n: 100 * EARTHQUAKE_MASS_SHARE }), ok: false });
      }
    }
    for (const d of earthquake.directions) {
      const k = earthquake.axes.indexOf(d.axis);
      rows.push({ label: t("Along {axis}: {f} on the ground, moves by up to {d}", { axis: d.axis.toUpperCase(), f: siValue(earthquake.groundForce[k], "N"), d: siValue(earthquake.displacement[k].value, "m") }), ok: d.complete });
    }
  } else if (earthquake) {
    rows.push({ label: t("No earthquake response: {reason}", { reason: earthquake.reason ?? t("the run did not finish") }), ok: false });
  }
  if (loadedFrequencies) {
    const [a, b] = [loadedFrequencies.unloaded[0], loadedFrequencies.loaded[0]].map((f) => f.toPrecision(4));
    rows.push({ label: t("First frequency: {a} Hz without load, {b} Hz under load", { a, b }), ok: true });
  }
  if (electrostatics?.status === "ok") {
    // One pair is the usual capacitor; with more, the review lists them all.
    const [pair] = electrostatics.capacitances;
    if (electrostatics.capacitances.length === 1) {
      rows.push({ label: t("Capacitance: {c}", { c: siValue(pair.value, electrostatics.perDepth ? "F/m" : "F") }), ok: true });
    } else if (pair) {
      rows.push({ label: t("{n} capacitances between electrodes", { n: electrostatics.capacitances.length }), ok: true });
    }
    if (electrostatics.maxField) rows.push({ label: t("Largest field: {e}", { e: siValue(electrostatics.maxField.value, "V/m") }), ok: true });
  } else if (electrostatics) {
    rows.push({ label: t("No electric field: {reason}", { reason: electrostatics.reason ?? t("the run did not finish") }), ok: false });
  }
  if (jouleHeating?.status === "ok") {
    const resistance = jouleResistance(jouleHeating);
    if (resistance !== undefined) rows.push({ label: t("Resistance: {r}", { r: siValue(resistance, jouleHeating.perDepth ? "Ω·m" : "Ω") }), ok: true });
    rows.push({ label: t("Heat from the current: {p}", { p: siValue(jouleHeating.power, jouleHeating.perDepth ? "W/m" : "W") }), ok: true });
    if (jouleHeating.maxTemperature) rows.push({ label: t("Highest temperature: {v} K", { v: jouleHeating.maxTemperature.value.toPrecision(5) }), ok: true });
  } else if (jouleHeating) {
    rows.push({ label: t("No resistive heating: {reason}", { reason: jouleHeating.reason ?? t("the run did not finish") }), ok: false });
  }
  if (particleContact?.status === "ok") {
    const { maxForce, maxDisplacement } = particleContact;
    rows.push({ label: maxForce ? t("Largest contact force: {f}", { f: siValue(maxForce.value, "N") }) : t("No particle touched the structure"), ok: maxForce !== undefined });
    if (maxForce && maxDisplacement) rows.push({ label: t("Contact surface moves by up to {d}", { d: siValue(maxDisplacement.value, "m") }), ok: true });
    if (particleContact.severalFaces > SEVERAL_FACES_LIMIT) {
      rows.push({ label: t("Contact force too high: particles pressed on several faces at once. Aim beside the mesh nodes or use a finer mesh"), ok: false });
    }
  } else if (particleContact) {
    rows.push({ label: t("No result: {reason}", { reason: particleContact.reason ?? t("the run did not finish") }), ok: false });
  }
  if (restsOn?.reason) rows.push({ label: t("Rests on: {reason}", { reason: restsOn.reason }), ok: false });
  else {
    for (const s of restsOn?.steps[restsOn.steps.length - 1]?.supports ?? []) {
      rows.push({ label: t("Rests on {part}: {touching} of {nodes} nodes touch, {force}", { part: s.part, touching: s.touching, nodes: s.nodes, force: siValue(s.force, "N") }), ok: true });
    }
  }
  if (energy) {
    const drift = energyDrift(energy);
    if (drift !== undefined) {
      const ok = Math.abs(drift) <= ENERGY_DRIFT_LIMIT;
      rows.push({ label: ok ? t("Total energy changes by up to {p}", { p: percent(drift) }) : t("Total energy changes by up to {p}: try a smaller time step", { p: percent(drift) }), ok });
    } else if (energy.missing.length > 0) {
      rows.push({ label: t("No energy balance. Not computed: {what}", { what: energy.missing.join(", ") }), ok: false });
    }
  }
  return rows;
}
