export type SimulationRequest = { type: "simulationLoad"; source: string; requestId: string } |
  { type: "simulationSave"; source: string; requestId: string; revision: string; draft: unknown };
export interface SimulationReply {
  type: "simulationLoaded"; requestId: string; revision?: string; draft?: unknown; error?: string; saved?: boolean;
}
export function simulationRequest(source: string, msg: SimulationRequest, parts: readonly unknown[]): SimulationReply;
export function exportSimulation(source: string, mesh: string, parts: readonly unknown[]): string | undefined;
