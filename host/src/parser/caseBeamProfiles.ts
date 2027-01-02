/// <reference path="../sections/cdt.d.ts" />
import triangulate from "cdt2d";
import { sectionProfilePolygon, type SectionProfile } from "../problemtype/beamSection";
import type { MaterialAssignment } from "../problemtype/types";
import { findSubModelPart } from "./subModelPartExtract";
import type { MdpaModel, SubModelPart } from "./types";
import type { BeamDrawing, BeamLocalAxesResult } from "./render/sections";

/** Only dimensional beam assignments can replace a viewer profile. Never
 * guess the outline of a section given only its moments of inertia. */
export function caseBeamProfiles(model: MdpaModel, materials: MaterialAssignment[], resolution: number) {
  const profiles = new Map<number, SectionProfile | undefined>();
  for (const material of materials) {
    if (material.lawId !== "beam_2d" && material.lawId !== "beam_3d") continue;
    const part = findSubModelPart(model, material.smpPath);
    if (!part) continue;
    const profile = sectionProfilePolygon(material.values, resolution);
    const seen = new Set<number>();
    const visit = (p: SubModelPart): void => {
      for (const id of p.elementIds) {
        if (seen.has(id)) continue;
        seen.add(id);
        // Overlapping assignments are ambiguous. Leave them to the normal viewer.
        profiles.set(id, profiles.has(id) ? undefined : profile);
      }
      p.children.forEach(visit);
    };
    visit(part);
  }
  for (const [id, profile] of profiles) if (!profile) profiles.delete(id);
  return profiles;
}

/** Beam drawing and local axes walk the same valid line cells in block order.
 * Never match by element ID alone: conditions can reuse those IDs. */
export function matchBeamProfiles(profiles: ReturnType<typeof caseBeamProfiles>, frames: BeamLocalAxesResult, count: number) {
  const matched = new Map<number, SectionProfile>();
  if (frames.order.length !== count) return matched;
  frames.order.forEach(({ block, index }, i) => {
    const profile = block.kind === "Elements" && profiles.get(block.entityIds[index]);
    if (profile) matched.set(i, profile);
  });
  return matched;
}

function profileRadius(profile: SectionProfile): number {
  let radius = 0;
  for (const [y, z] of profile.outer) radius = Math.max(radius, Math.abs(y), Math.abs(z));
  return radius;
}

/** Keep the panel legend and geometry on the same half-extent scale. */
export function beamSizeRange(profiles: BeamDrawing["profiles"], matched: Map<number, SectionProfile>) {
  let radiusMin = Infinity, radiusMax = 0;
  profiles.forEach((p, i) => {
    const profile = matched.get(i);
    const r = profile ? profileRadius(profile) : Math.max(p.w, p.h) / 2;
    radiusMin = Math.min(radiusMin, r);
    radiusMax = Math.max(radiusMax, r);
  });
  return { radiusMin, radiusMax };
}

/** The triangles of a solid end, wound like its outline. */
function endCap(outline: SectionProfile["outer"]): [number, number, number][] {
  const turn = ([a, b, c]: number[]): number => {
    const [[y0, z0], [y1, z1], [y2, z2]] = [outline[a], outline[b], outline[c]];
    return (y1 - y0) * (z2 - z0) - (y2 - y0) * (z1 - z0);
  };
  const n = outline.length;
  if (outline.every((_, i) => turn([i, (i + 1) % n, (i + 2) % n]) >= 0)) return Array.from({ length: n - 2 }, (_, i) => [0, i + 1, i + 2]);
  const edges = outline.map((_, i): [number, number] => [i, (i + 1) % n]);
  return triangulate(outline, edges, { exterior: false }).map((t) => (turn(t) < 0 ? [t[0], t[2], t[1]] : t));
}

/** Sweep closed contours along each deformed chord. Hollow profiles have
 * paired rings, inward-facing walls and annular end caps. */
export function sweepBeamProfiles(
  drawing: BeamDrawing, frames: BeamLocalAxesResult, matched: Map<number, SectionProfile>, scale: number
) {
  let vertices = 0, triangles = 0;
  for (const { outer, inner } of matched.values()) {
    vertices += outer.length * (inner ? 4 : 2);
    triangles += inner ? 8 * outer.length : 4 * outer.length - 4;
  }
  const points = new Float32Array(3 * vertices);
  const polys = new Uint32Array(4 * triangles);
  const values = new Float32Array(vertices);
  let v = 0, p = 0;
  const triangle = (a: number, b: number, c: number) => {
    polys[p++] = 3; polys[p++] = a; polys[p++] = b; polys[p++] = c;
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    triangle(a, b, c);
    triangle(a, c, d);
  };
  for (const [i, profile] of matched) {
    const { outer, inner } = profile;
    const n = outer.length, start = v, end = v + n;
    const bore = v + 2 * n, exit = bore + n;
    const radius = profileRadius(profile);
    for (const ring of inner ? [outer, inner] : [outer]) {
      for (const side of [-0.5, 0.5]) {
        for (const [y, z] of ring) {
          for (let k = 0; k < 3; k++) {
            const j = 3 * i + k;
            points[3 * v + k] = drawing.centers[j] + side * drawing.axes[j]
              + scale * (y * frames.y[j] + z * frames.z[j]);
          }
          values[v++] = radius;
        }
      }
    }
    for (let a = 0; a < n; a++) {
      const b = (a + 1) % n;
      quad(start + a, start + b, end + b, end + a);
      if (inner) {
        quad(bore + b, bore + a, exit + a, exit + b);
        quad(start + b, start + a, bore + a, bore + b);
        quad(end + a, end + b, exit + b, exit + a);
      }
    }
    if (!inner) for (const [a, b, c] of endCap(outer)) {
      triangle(start + a, start + c, start + b);
      triangle(end + a, end + b, end + c);
    }
  }
  return { points, polys, pointScalars: { name: "radius", values } };
}
