/** Reads the results a run writes beside its frames: load factors, loaded frequencies, charges and capacitances. */

import * as fs from "node:fs";
import * as path from "node:path";

import { t } from "../parser/i18n/runtime";
import { ELECTROSTATICS_RESULTS, parseElectrostatics, siValue, type ElectrostaticResults } from "./electrostatics";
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
  loadedFrequencies?: LoadedFrequencies;
  electrostatics?: ElectrostaticResults;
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
      const settings = fs.statSync(path.join(caseDir, "ProjectParameters.json"));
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
  const loadedFrequencies = parse(PRELOAD_RESULTS, parseLoadedFrequencies);
  const electrostatics = parse(ELECTROSTATICS_RESULTS, parseElectrostatics);
  if (!buckling && !loadedFrequencies && !electrostatics) return undefined;
  return { ...(buckling ? { buckling } : {}), ...(loadedFrequencies ? { loadedFrequencies } : {}), ...(electrostatics ? { electrostatics } : {}) };
}

/** The run's answer in one line per analysis, for the run list and the sidebar's status. */
export function analysisResultRows({ buckling, loadedFrequencies, electrostatics }: AnalysisResults): { label: string; ok: boolean }[] {
  const rows: { label: string; ok: boolean }[] = [];
  if (buckling?.status === "ok") {
    rows.push({ label: t("Buckles at {n} times the loads", { n: buckling.factors[0].toPrecision(4) }), ok: buckling.factors[0] >= 1 });
  } else if (buckling) {
    rows.push({ label: t("No buckling load: {reason}", { reason: buckling.reason ?? t("the run did not finish") }), ok: false });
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
  return rows;
}
