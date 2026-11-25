/**
 * The person a screen is keyed by. While a session has just ended and the screen is kept (the person already typed),
 * the last known username stays in the key, so the screen is not remounted and what was written survives; the same
 * person signing in again keeps the key too, a different one changes it (a fresh screen is right then).
 */
export function keyedUsername(current: string | undefined, last: string | undefined, keepScreen: boolean): string {
  if (current) return current;
  return keepScreen ? (last ?? "") : "";
}
