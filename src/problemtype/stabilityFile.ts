/** The `node:fs` half of the stability results (see stability.ts). */

import * as fs from "node:fs";
import * as path from "node:path";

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
