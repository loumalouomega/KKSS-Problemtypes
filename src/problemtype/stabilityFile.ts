/** The `node:fs` half of the stability results (see stability.ts). */

import * as fs from "node:fs";
import * as path from "node:path";

import { t } from "../parser/i18n/runtime";
import {
  BUCKLING_RESULTS,
  BucklingResults,
  LoadedFrequencies,
  PRELOAD_RESULTS,
  parseBucklingResults,
  parseLoadedFrequencies,
} from "./stability";

export interface StabilityResults {
  buckling?: BucklingResults;
  loadedFrequencies?: LoadedFrequencies;
}

/**
 * What a buckling or loaded-frequency run wrote in the case folder. A file older
 * than the case's own settings belongs to an earlier version of the case and is
 * not returned.
 */
export function readStability(caseDir: string): StabilityResults | undefined {
  const read = (name: string): string | undefined => {
    try {
      const file = path.join(caseDir, name);
      const settings = fs.statSync(path.join(caseDir, "ProjectParameters.json"));
      return fs.statSync(file).mtimeMs >= settings.mtimeMs ? fs.readFileSync(file, "utf8") : undefined;
    } catch {
      return undefined;
    }
  };
  const factors = read(BUCKLING_RESULTS);
  const frequencies = read(PRELOAD_RESULTS);
  const buckling = factors === undefined ? undefined : parseBucklingResults(factors);
  const loadedFrequencies = frequencies === undefined ? undefined : parseLoadedFrequencies(frequencies);
  return buckling || loadedFrequencies ? { ...(buckling ? { buckling } : {}), ...(loadedFrequencies ? { loadedFrequencies } : {}) } : undefined;
}

/** The run's answer in one line per analysis, for the run list and the sidebar's status. */
export function stabilityRunRows({ buckling, loadedFrequencies }: StabilityResults): { label: string; ok: boolean }[] {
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
  return rows;
}
