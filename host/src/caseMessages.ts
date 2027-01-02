/**
 * The problemtype, run and Flowgraph messages of a preview, answered the same
 * way by the MDPA and VTK editors and the empty preview. The session owns the
 * controller, so a preview with no file bound yet ignores them.
 */
import type { PreviewSession } from "./previewSession";
import type { PtAction } from "./ptController";
import type { CaseState } from "./problemtype/types";

const ACTIONS: Readonly<Record<string, PtAction>> = {
  ptGenerate: "generate",
  ptStop: "stop",
  ptRun: "run",
  ptOpenResults: "openResults",
};

/** Answers one webview message; false when it is not about a case. */
export function handleCaseMessage(session: PreviewSession, msg: { type?: string } & Record<string, unknown>): boolean {
  const pt = session.ptController;
  switch (msg?.type) {
    case "ptState":
      pt?.onState(msg.state as CaseState);
      return true;
    case "ptPreflightRequest":
      pt?.requestPreflight();
      return true;
    case "ptGenerate":
    case "ptStop":
    case "ptRun":
    case "ptOpenResults":
      pt?.dispatch(ACTIONS[msg.type]);
      return true;
    case "ptPresetSave":
      void pt?.savePreset(msg as unknown as { lawId: string; name: string; values: Record<string, number> });
      return true;
    case "ptPresetImport":
      void pt?.importPresets();
      return true;
    case "ptPresetExport":
      void pt?.exportPreset(String(msg.preset ?? ""));
      return true;
    case "ptRestartPick":
      void pt?.pickRestartRun();
      return true;
    case "ptTableImport":
      void pt?.importTableCsv(String(msg.key ?? ""));
      return true;
    case "ptPreviewTables":
      pt?.previewMaterialTables();
      return true;
    case "flowgraphStart":
      void session.startFlowgraph();
      return true;
    case "flowgraphStop":
      session.stopFlowgraph();
      return true;
    case "flowgraphExport":
      void pt?.applyExternalProjectParameters(String(msg.json ?? ""), {
        mainKratos: typeof msg.mainKratos === "string" ? msg.mainKratos : undefined,
        materials: Array.isArray(msg.materials) ? msg.materials : undefined,
      });
      return true;
    case "flowgraphPreflight":
      pt?.applyFlowgraphPreflight(msg.report as Parameters<typeof pt.applyFlowgraphPreflight>[0]);
      return true;
    case "flowgraphNotice":
      pt?.showFlowgraphNotice(String(msg.message ?? ""));
      return true;
    default:
      // The wind tunnel and portal generators, then the optimization panel.
      return msg !== undefined && msg !== null && (session.handleGeneratorMessage(msg) || session.handleOptimizationMessage(msg));
  }
}
