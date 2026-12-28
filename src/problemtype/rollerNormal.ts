import type { JsonValue } from "./types";

/** Shared by case generation and the condition overlay. */
export function rollerNormal(values: Record<string, JsonValue>, smpPath: string) {
  const mode = values.mode ?? "normal";
  if (mode !== "normal" && mode !== "radial" && mode !== "tangential") {
    throw new Error(`Unknown roller direction on "${smpPath}".`);
  }
  const number = (key: string) => {
    const v = values[key] ?? 0;
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`Invalid roller ${key} on "${smpPath}".`);
    return v;
  };
  const angle = (number("angle") % 360) * Math.PI / 180;
  const cx = number("centerX"), cy = number("centerY");
  return (x: number, y: number): [number, number] => {
    let nx = -Math.sin(angle), ny = Math.cos(angle);
    if (mode !== "normal") {
      const dx = x - cx, dy = y - cy;
      if (Math.fround(x) === Math.fround(cx) && Math.fround(y) === Math.fround(cy)) throw new Error(`A roller node on "${smpPath}" lies on the cylinder axis.`);
      [nx, ny] = mode === "radial" ? [dx, dy] : [-dy, dx];
    }
    const length = Math.hypot(nx, ny);
    if (!Number.isFinite(length)) throw new Error(`Invalid roller direction on "${smpPath}".`);
    return [nx / length, ny / length];
  };
}
