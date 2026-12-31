/**
 * The generated still-air driver process (roadmap item 108).
 *
 * `ThermalFace` reads CONVECTION_COEFFICIENT from the element properties on
 * every assembly (pinned ConvectionDiffusionApplication), so a small process
 * written beside the case recomputes it between steps: it classifies the
 * part's faces at initialize (orientation class, area, and the characteristic
 * length of the connected surface each belongs to, whatever its mesh size),
 * then each step takes the part's mean temperature, evaluates the same
 * correlations as `src/parser/stillAir.ts` (embedded below from the same
 * table), and writes the area-weighted coefficient back to the properties.
 * One coefficient per property set: faces of a part share it, so the process
 * blends the classes by area — stated, not hidden.
 */

import { AIR_TABLE } from "../parser/stillAir";

export const STILL_AIR_MODULE = "kkss_still_air";
export const STILL_AIR_PROCESS = "StillAirProcess";

export function stillAirProcessPy(): string {
  const rows = AIR_TABLE.map((r) => `    [${r[0]}, ${r[1]}, ${r[2]}, ${r[3]}, ${r[4]}],`).join("\n");
  return `import math

import KratosMultiphysics

# Still-air convection (roadmap item 108): per-step update of the
# CONVECTION_COEFFICIENT property from the part's mean temperature.
# Correlations mirror src/parser/stillAir.ts exactly (same air table):
# vertical = Churchill-Chu with Ra*cos(tilt); horizontal hot-up
# 0.54 Ra^1/4 / 0.15 Ra^1/3; hot-down 0.52 Ra^1/4.
_AIR = [
${rows}
]


def _air_props(film):
    t = min(400.0, max(250.0, film))
    hi = 1
    while hi < len(_AIR) - 1 and _AIR[hi][0] < t:
        hi += 1
    lo = _AIR[hi - 1]
    up = _AIR[hi]
    f = 0.0 if up[0] == lo[0] else (t - lo[0]) / (up[0] - lo[0])
    mix = lambda a, b: a + (b - a) * f
    return mix(lo[1], up[1]), mix(lo[2], up[2]), mix(lo[3], up[3]), mix(lo[4], up[4])


def _nusselt(cls, ra, pr, tilt):
    if not ra > 0:
        return 0.0
    if cls == "vertical":
        ra_t = ra * math.cos(tilt)
        if not ra_t > 0:
            return 0.0
        return (0.825 + (0.387 * ra_t ** (1.0 / 6.0)) / (1.0 + (0.492 / pr) ** (9.0 / 16.0)) ** (8.0 / 27.0)) ** 2
    if cls == "horizontalUp":
        return 0.54 * ra ** 0.25 if ra < 1e7 else 0.15 * ra ** (1.0 / 3.0)
    return 0.52 * ra ** 0.25


def _face(points):
    """Area and unit normal of a planar face."""
    n = [0.0, 0.0, 0.0]
    for a, b in zip(points, points[1:] + points[:1]):
        u = [a[j] - points[0][j] for j in range(3)]
        v = [b[j] - points[0][j] for j in range(3)]
        n[0] += 0.5 * (u[1] * v[2] - u[2] * v[1])
        n[1] += 0.5 * (u[2] * v[0] - u[0] * v[2])
        n[2] += 0.5 * (u[0] * v[1] - u[1] * v[0])
    area = math.sqrt(sum(v * v for v in n))
    return area, [v / area for v in n] if area > 0 else n


def _surfaces(faces):
    """Faces joined over edges where the surface stays in one class and turns by less than 30 degrees."""
    edges = {}
    for i, face in enumerate(faces):
        points = face["points"]
        for a, b in zip(points, points[1:] + points[:1]):
            edges.setdefault((min(a, b), max(a, b)), []).append(i)
    smooth = math.cos(math.radians(30.0))
    owner = [None] * len(faces)
    surfaces = []
    neighbours = [set() for _ in faces]
    for sharing in edges.values():
        for i in sharing:
            for j in sharing:
                turn = sum(p * q for p, q in zip(faces[i]["normal"], faces[j]["normal"]))
                if i != j and faces[i]["class"] == faces[j]["class"] and turn > smooth:
                    neighbours[i].add(j)
    for start in range(len(faces)):
        if owner[start] is not None:
            continue
        owner[start] = len(surfaces)
        members, open_faces = [], [start]
        while open_faces:
            i = open_faces.pop()
            members.append(i)
            for j in neighbours[i]:
                if owner[j] is None:
                    owner[j] = len(surfaces)
                    open_faces.append(j)
        surfaces.append(members)
    rims = [0.0] * len(surfaces)
    for (a, b), sharing in edges.items():
        for s in {owner[i] for i in sharing}:
            if sum(owner[i] == s for i in sharing) == 1:
                rims[s] += math.dist(a, b)
    return list(zip(surfaces, rims))


class StillAirProcess(KratosMultiphysics.Process):
    def __init__(self, model, settings):
        KratosMultiphysics.Process.__init__(self)
        self.model_part = model[settings["model_part_name"].GetString()]
        self.ambient = settings["ambient_temperature"].GetDouble()
        gv = settings["gravity"].GetVector()
        self.gravity = [gv[0], gv[1], gv[2]]
        self.groups = {}

    def _classify(self):
        gl = math.sqrt(sum(v * v for v in self.gravity)) or 1.0
        up = [-v / gl for v in self.gravity]
        faces = []
        for cond in self.model_part.Conditions:
            geom = cond.GetGeometry()
            if len(geom) < 3:
                continue  # line faces have no area in 3D; skip
            points = [(geom[i].X, geom[i].Y, geom[i].Z) for i in range(len(geom))]
            area, normal = _face(points)
            if area <= 0:
                continue
            c = abs(sum(normal[j] * up[j] for j in range(3)))
            props = cond.Properties
            faces.append({
                "points": points, "area": area, "normal": normal, "props": props,
                "tilt": math.asin(min(1.0, c)),
                # "horizontal" is resolved per step from the temperature sign
                "class": "vertical" if c < math.cos(math.radians(15.0)) else "horizontal",
            })
        # The length in the correlations belongs to the whole surface, whatever its mesh:
        # its height when it is upright, else its area over its outline.
        for members, rim in _surfaces(faces):
            heights = [sum(p[j] * up[j] for j in range(3)) for i in members for p in faces[i]["points"]]
            area = sum(faces[i]["area"] for i in members)
            for i in members:
                f = faces[i]
                if f["class"] == "vertical":
                    char = max(heights) - min(heights)
                else:
                    char = area / rim if rim > 0 else math.sqrt(area)
                group = self.groups.setdefault(f["props"].Id, {"props": f["props"], "faces": []})
                group["faces"].append((f["area"], char, f["class"], f["tilt"], f["normal"], up))

    def ExecuteInitialize(self):
        self._classify()

    def ExecuteInitializeSolutionStep(self):
        temp = KratosMultiphysics.TEMPERATURE
        total = 0.0
        count = 0
        for node in self.model_part.Nodes:
            total += node.GetSolutionStepValue(temp)
            count += 1
        if count == 0:
            return
        t_mean = total / count
        film = 0.5 * (t_mean + self.ambient)
        nu, k_cond, alpha, pr = _air_props(film)
        beta = 1.0 / film
        gl = math.sqrt(sum(v * v for v in self.gravity)) or 9.81
        dt = t_mean - self.ambient
        for group in self.groups.values():
            weighted = 0.0
            area_sum = 0.0
            for area, char, cls, tilt, nrm, up in group["faces"]:
                if cls == "horizontal":
                    facing_up = (nrm[0] * up[0] + nrm[1] * up[1] + nrm[2] * up[2]) > 0
                    cls2 = "horizontalUp" if (dt > 0) == facing_up else "horizontalDown"
                else:
                    cls2 = cls
                ra = gl * beta * abs(dt) * char ** 3 / (nu * alpha) if char > 0 else 0.0
                h = _nusselt(cls2, ra, pr, tilt) * k_cond / char if char > 0 else 0.0
                weighted += area * h
                area_sum += area
            if area_sum > 0:
                props = group["props"]
                var = KratosMultiphysics.CONVECTION_COEFFICIENT
                if hasattr(props, "SetValue"):
                    props.SetValue(var, weighted / area_sum)
                else:
                    props[var] = weighted / area_sum


def Factory(settings, model):
    return StillAirProcess(model, settings["Parameters"])
`;
}
