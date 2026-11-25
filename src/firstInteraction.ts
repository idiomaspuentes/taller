/**
 * Whether the person has touched or typed anything on this page load. The sign-in screen reads it: a session that
 * ends after that must not pull them away from what they were writing, and the "signed in as" line may fade.
 * Capture phase, so nothing in the page can stop the event before it is seen. No event data is read or kept.
 */

const EVENTS = ["pointerdown", "keydown", "beforeinput", "input"] as const;
/** The "signed in as" line stays at least this long, and until the first touch. */
export const SIGNED_IN_LINE_MS = 15_000;

let touched = false;
const watched = new WeakSet<EventTarget>();

export function watchFirstInteraction(target?: EventTarget): void {
  const t = target ?? (typeof window !== "undefined" ? window : undefined);
  if (!t || watched.has(t)) return;
  watched.add(t);
  const mark = () => {
    touched = true;
  };
  for (const name of EVENTS) t.addEventListener(name, mark, { capture: true, passive: true });
}

export const interactedThisLoad = (): boolean => touched;

/** False only once something was touched and the line has been up for its 15 s. */
export function signedInLineStays(hasTouched: boolean, elapsedMs: number): boolean {
  return !(hasTouched && elapsedMs >= SIGNED_IN_LINE_MS);
}

/** Tests only. */
export function resetFirstInteractionForTests(): void {
  touched = false;
}
