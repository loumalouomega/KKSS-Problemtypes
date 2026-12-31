import { asNum } from "./api";
import type { JsonValue } from "./types";

/**
 * The J2 law hardens as yield + H a + (saturation - yield)(1 - exp(-n a)), a the
 * plastic strain. With a saturation stress, Kratos 10.4.3 stays elastic without a
 * message once the yield stress is a few hundred thousand or more, as it is in Pa.
 */
const J2_SATURATION_LIMIT = 2.5e5;
export function saturateJ2(variables: Record<string, JsonValue>): void {
  const yieldStress = asNum(variables.YIELD_STRESS, 0);
  const saturation = asNum(variables.EXPONENTIAL_SATURATION_YIELD_STRESS, 0);
  if (saturation === 0) variables.EXPONENTIAL_SATURATION_YIELD_STRESS = yieldStress;
  else if (saturation !== yieldStress && yieldStress > J2_SATURATION_LIMIT) {
    throw new Error("with a saturation stress, Kratos keeps this material elastic when stresses are in Pa. Set the saturation stress to 0 and use the linear hardening modulus, or build the case in mm, N and MPa.");
  }
}
