/**
 * The left-dock panels that belong to a case: the optimization progress and the
 * virtual wind tunnel wizard. The viewer places and lists them; everything they
 * know comes from host messages.
 */
import { t } from "../src/parser/i18n/runtime";
import { optimizationSummaryToCsv } from "../src/problemtype/optimization/summaryLog";
import { buildWindTunnelRequest, defaultWindTunnelForm, planRequestOf, WIZARD_STEPS } from "../src/problemtype/windTunnel/form";
import { emptyOptimizationPanelState, renderOptimizationPanel, OptimizationPanelState } from "./optimizationPanel";
import { renderWindTunnelPanel } from "./windTunnelPanel";
import type { WindTunnelPanelState, WindTunnelPlanView, WindTunnelResultView } from "./windTunnelPanel";

export interface CaseDockHost {
  parent: HTMLElement;
  post(message: Record<string, unknown>): void;
  /** Hides every other left-dock panel. */
  closeOthers(action: string): void;
  saveView(): void;
  exportCsv(csv: string, suffix: string): void;
}

export interface CaseDocks {
  optimizationOpen(): boolean;
  showOptimization(): void;
  toggle(action: "optimizationProgress" | "windTunnel"): void;
  dismiss(action: "optimizationProgress" | "windTunnel"): void;
  /** Applies one host message; false when it belongs to another panel. */
  receive(msg: Record<string, unknown>): boolean;
}

function createPanel(parent: HTMLElement, id: string): HTMLElement {
  const panel = document.createElement("div");
  panel.id = id;
  panel.style.display = "none";
  parent.appendChild(panel);
  return panel;
}

export function createCaseDocks(host: CaseDockHost): CaseDocks {
  const windTunnelPanelEl = createPanel(host.parent, "wind-tunnel-panel");
  const optimizationPanelEl = createPanel(host.parent, "optimization-panel");

  // --- Optimization progress -------------------------------------------------
  // Reads nothing itself: the host finds the optimization case this preview
  // belongs to and posts `optimizationProgress` (see src/optimizationProgressHost.ts),
  // again whenever a run's progress refreshes while the panel follows it.
  let optimizationVisible = false;
  let optimizationState: OptimizationPanelState = emptyOptimizationPanelState();

  function toggleOptimizationPanel(): void {
    if (optimizationVisible) hideOptimizationPanel();
    else showOptimizationPanel();
  }

  function showOptimizationPanel(): void {
    host.closeOthers("optimizationProgress");
    optimizationPanelEl.style.display = "";
    optimizationVisible = true;
    host.saveView();
    document.querySelector('[data-action="optimizationProgress"]')?.classList.add("active");
    renderOptimization();
    host.post({ type: "optimizationProgressRequest" });
  }

  /** Off screen only — the host keeps following until the explicit close. */
  function dismissOptimizationPanel(): void {
    optimizationPanelEl.style.display = "none";
    optimizationVisible = false;
    host.saveView();
    document.querySelector('[data-action="optimizationProgress"]')?.classList.remove("active");
  }

  function hideOptimizationPanel(): void {
    dismissOptimizationPanel();
    host.post({ type: "optimizationProgressStop" });
  }

  function renderOptimization(): void {
    renderOptimizationPanel(optimizationPanelEl, optimizationState, {
      onClose: hideOptimizationPanel,
      onRefresh: () => host.post({ type: "optimizationProgressRequest" }),
      onPlot: () => host.post({ type: "optimizationPlot" }),
      onDesignFields: () => host.post({ type: "optimizationDesignFields" }),
      onExport: () => host.exportCsv(optimizationSummaryToCsv(optimizationState), "optimization-summary"),
      onExportCad: () => host.post({ type: "optimizationExportCad" }),
    });
  }

  function applyOptimizationProgress(msg: Record<string, unknown>): void {
    optimizationState = {
      received: true,
      available: msg.available === true,
      caseName: typeof msg.caseName === "string" ? msg.caseName : undefined,
      reason: typeof msg.reason === "string" ? msg.reason : undefined,
      formulation: typeof msg.formulation === "string" ? msg.formulation : undefined,
      designFields: msg.designFields === true,
      summary: msg.summary as OptimizationPanelState["summary"],
      columns: Array.isArray(msg.columns) ? (msg.columns as string[]) : [],
      rows: Array.isArray(msg.rows) ? (msg.rows as OptimizationPanelState["rows"]) : [],
      totalRows: typeof msg.totalRows === "number" ? msg.totalRows : 0,
      warnings: Array.isArray(msg.warnings) ? (msg.warnings as string[]) : [],
    };
    if (optimizationVisible) renderOptimization();
  }

  // --- Virtual wind tunnel wizard -------------------------------------------
  // Nothing is computed here: the host plans and builds through the same
  // functions MCP `wind_tunnel_plan` / `wind_tunnel_generate` call (see
  // src/windTunnelHost.ts); the form and its validation are in
  // src/problemtype/windTunnel/form.ts. A newer plan supersedes an older one by
  // its sequence tag, and the build keeps running if the panel is only dismissed.
  let windTunnelVisible = false;
  let windTunnelSeq = 0;
  let windTunnelPlanTimer: ReturnType<typeof setTimeout> | undefined;
  let windTunnelBuildSeq = 0;
  let windTunnelState: WindTunnelPanelState = { form: defaultWindTunnelForm(), step: 0, planning: false, building: false };

  function toggleWindTunnelPanel(): void {
    if (windTunnelVisible) hideWindTunnelPanel();
    else showWindTunnelPanel();
  }

  function showWindTunnelPanel(): void {
    host.closeOthers("windTunnel");
    windTunnelPanelEl.style.display = "";
    windTunnelVisible = true;
    document.querySelector('[data-action="windTunnel"]')?.classList.add("active");
    renderWindTunnel();
    host.post({ type: "windTunnelHello" });
    if (windTunnelState.form.bodyPath) scheduleWindTunnelPlan(0);
  }

  /** Off screen only: the form, the plan and a running build stay. */
  function dismissWindTunnelPanel(): void {
    windTunnelPanelEl.style.display = "none";
    windTunnelVisible = false;
    document.querySelector('[data-action="windTunnel"]')?.classList.remove("active");
  }

  function hideWindTunnelPanel(): void {
    dismissWindTunnelPanel();
    if (windTunnelPlanTimer) clearTimeout(windTunnelPlanTimer);
  }

  function scheduleWindTunnelPlan(delay = 600): void {
    if (windTunnelPlanTimer) clearTimeout(windTunnelPlanTimer);
    windTunnelPlanTimer = setTimeout(requestWindTunnelPlan, delay);
  }

  function requestWindTunnelPlan(): void {
    const built = planRequestOf(windTunnelState.form);
    if (!built.ok) {
      // An incomplete form is not an error yet: the plan waits for a body and a speed.
      windTunnelState = { ...windTunnelState, planning: false, plan: undefined, planError: built.field === "bodyPath" ? undefined : built.error };
      if (windTunnelVisible) renderWindTunnel();
      return;
    }
    windTunnelSeq += 1;
    windTunnelState = { ...windTunnelState, planning: true, planError: undefined };
    host.post({ type: "windTunnelPlan", seq: windTunnelSeq, request: built.value });
    if (windTunnelVisible) renderWindTunnel();
  }

  function generateWindTunnel(): void {
    const built = buildWindTunnelRequest(windTunnelState.form);
    if (!built.ok) {
      windTunnelState = { ...windTunnelState, resultError: built.error, result: undefined };
      renderWindTunnel();
      return;
    }
    windTunnelBuildSeq += 1;
    windTunnelState = { ...windTunnelState, building: true, resultError: undefined, result: undefined, progress: { done: 0, total: 1, label: t("Starting…") } };
    renderWindTunnel();
    host.post({ type: "windTunnelRun", seq: windTunnelBuildSeq, request: built.value });
  }

  function renderWindTunnel(): void {
    renderWindTunnelPanel(windTunnelPanelEl, windTunnelState, {
      onClose: hideWindTunnelPanel,
      onStep: (index) => {
        windTunnelState = { ...windTunnelState, step: Math.max(0, Math.min(WIZARD_STEPS.length - 1, index)) };
        renderWindTunnel();
        if (windTunnelState.form.bodyPath) scheduleWindTunnelPlan(windTunnelState.plan ? 600 : 0);
      },
      onChange: () => scheduleWindTunnelPlan(),
      onPickBody: (index?: number) => host.post({ type: "windTunnelPickBody", ...(index === undefined ? {} : { index }) }),
      onPickFolder: () => host.post({ type: "windTunnelPickFolder", folder: windTunnelState.form.outputFolder || undefined }),
      onGenerate: generateWindTunnel,
      onCancel: () => host.post({ type: "windTunnelCancel" }),
      onOpen: (meshPath) => host.post({ type: "windTunnelOpen", path: meshPath }),
    });
  }

  function applyWindTunnelMessage(msg: Record<string, unknown>): void {
    const form = windTunnelState.form;
    switch (msg.type) {
      case "windTunnelState":
        // Offer the previewed surface and a folder beside it, but never over what the user typed.
        if (!form.bodyPath && typeof msg.bodyPath === "string") form.bodyPath = msg.bodyPath;
        if (!form.outputFolder && typeof msg.folder === "string") form.outputFolder = msg.folder;
        if (form.stem === "tunnel" && typeof msg.stem === "string" && msg.stem) form.stem = msg.stem;
        if (msg.building === true && !windTunnelState.building) windTunnelState = { ...windTunnelState, building: true };
        if (windTunnelVisible) renderWindTunnel();
        if (form.bodyPath) scheduleWindTunnelPlan(0);
        break;
      case "windTunnelBody":
        if (typeof msg.path === "string") {
          if (typeof msg.index === "number" && form.extraBodies[msg.index]) form.extraBodies[msg.index].bodyPath = msg.path;
          else form.bodyPath = msg.path;
          windTunnelState = { ...windTunnelState, plan: undefined };
          renderWindTunnel();
          scheduleWindTunnelPlan(0);
        }
        break;
      case "windTunnelFolder":
        if (typeof msg.path === "string") {
          form.outputFolder = msg.path;
          renderWindTunnel();
        }
        break;
      case "windTunnelPlanResult":
        if (msg.seq !== windTunnelSeq) return; // superseded
        windTunnelState = {
          ...windTunnelState,
          planning: false,
          plan: msg.plan ? (msg.plan as WindTunnelPlanView) : undefined,
          planError: typeof msg.message === "string" ? msg.message : undefined,
        };
        if (windTunnelVisible) renderWindTunnel();
        break;
      case "windTunnelProgress":
        if (msg.seq !== windTunnelBuildSeq) return;
        windTunnelState = {
          ...windTunnelState,
          progress: { done: Number(msg.done) || 0, total: Number(msg.total) || 1, label: typeof msg.label === "string" ? msg.label : "" },
        };
        if (windTunnelVisible) renderWindTunnel();
        break;
      case "windTunnelResult":
        if (msg.seq !== windTunnelBuildSeq) return;
        windTunnelState = {
          ...windTunnelState,
          building: false,
          progress: undefined,
          result: msg.result ? (msg.result as WindTunnelResultView) : undefined,
          resultError: msg.cancelled ? "Cancelled." : typeof msg.message === "string" ? `${msg.message}${/already exist/.test(msg.message) ? " Tick Overwrite to replace them." : ""}` : undefined,
        };
        if (windTunnelVisible) renderWindTunnel();
        break;
    }
  }

  return {
    optimizationOpen: () => optimizationVisible,
    showOptimization: showOptimizationPanel,
    toggle: (action) => (action === "windTunnel" ? toggleWindTunnelPanel() : toggleOptimizationPanel()),
    dismiss: (action) => (action === "windTunnel" ? dismissWindTunnelPanel() : dismissOptimizationPanel()),
    receive(msg) {
      if (msg.type === "optimizationProgress") applyOptimizationProgress(msg);
      else if (typeof msg.type === "string" && msg.type.startsWith("windTunnel")) applyWindTunnelMessage(msg);
      else return false;
      return true;
    },
  };
}
