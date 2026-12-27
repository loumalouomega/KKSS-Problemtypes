import type { ProblemtypeDeclaration } from "./types";

/** Problems with a declaration's `couplingInterfaces`, for `validateDeclaration`. */
export function couplingInterfaceDeclarationProblems(decl: ProblemtypeDeclaration): string[] {
  const specs = decl.couplingInterfaces;
  if (specs === undefined) return [];
  if (!Array.isArray(specs)) return ["couplingInterfaces must be a list"];
  const out: string[] = [];
  const conditionIds = new Set(decl.conditions.map((c) => c.id));
  const owner = (id: string): string | undefined => decl.domains?.find((d) => d.conditionIds.includes(id))?.id;
  specs.forEach((s, i) => {
    if (typeof s?.label !== "string" || !Array.isArray(s.sides) || s.sides.length !== 2) {
      out.push(`couplingInterfaces[${i}]: expected {label, sides: [conditionId, conditionId]}`);
      return;
    }
    for (const id of s.sides) if (!conditionIds.has(id)) out.push(`couplingInterfaces[${i}]: unknown condition "${id}"`);
    if (decl.domains && owner(s.sides[0]) !== undefined && owner(s.sides[0]) === owner(s.sides[1])) {
      out.push(`couplingInterfaces[${i}]: both sides belong to domain "${owner(s.sides[0])}"`);
    }
  });
  return out;
}
