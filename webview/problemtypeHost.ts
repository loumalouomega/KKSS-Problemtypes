// CAD's webview uses built-in declarations only. Mesh supplies translations,
// its icon set and FlowGraph lifecycle through the same module contract.
export type DirectionKind = "normal" | "edge";
export type PartDirection = { direction: [number, number, number] } | { reason: string };
export function t(english: string, vars?: Record<string, string | number>): string {
  return english.replace(/\{(\w+)\}/g, (key, name) => String(vars?.[name] ?? key));
}
export type ToolbarIconId = string;
export const TOOLBAR_ICONS: Record<string, string> = { problemtype: "&#9635;" };
export function hideFlowgraphPane(): void {}
