/**
 * The hour a person usually comes in (Abel, 2 December 2026): the daily notice reaches them when they are likely to
 * have time, not at an hour nobody chose. Learned on the device alone: it notes in which half hour of each weekday
 * Taller was open, for the last three weeks, and only the half hour that comes out is told to the Worker, never the
 * days. Nothing is counted against the person: no days in a row, no comparison (see `reminder.ts`).
 *
 * Pure: shared by the app and its tests.
 */

/** A half hour of the day, 0 (00:00) to 47 (23:30). */
export type Slot = number;

/** Per day (`2026-12-02`, in the person's zone), the half hour Taller was first opened in. Weekdays only. */
export type OpenLog = Record<string, Slot[]>;

/** Days kept: three weeks. */
export const LOG_DAYS = 21;
/** Days needed before the usual half hour is trusted over the hour chosen by hand. */
export const MIN_DAYS = 5;
/** The half hours a notice may come at: from 6:00 to 21:30. A usual hour at night is not one to be woken at. */
export const EARLIEST: Slot = 12;
export const LATEST: Slot = 43;

const DAY_MS = 24 * 3600 * 1000;

function parts(now: number, tz: string): { day: string; slot: Slot; weekend: boolean } {
  let zone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    zone = tz;
  } catch {
    /* an unknown zone: the clock's own */
  }
  const got = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(new Date(now))
      .map((p) => [p.type, p.value]),
  );
  const slot = (Number(got.hour) % 24) * 2 + (Number(got.minute) >= 30 ? 1 : 0);
  return { day: `${got.year}-${got.month}-${got.day}`, slot, weekend: got.weekday === "Sat" || got.weekday === "Sun" };
}

/** The half hour it is for the person, in their zone. */
export const slotIn = (now: number, tz: string): Slot => parts(now, tz).slot;

/**
 * The log with this moment noted, if it is the first of its day (a weekday only); days older than three weeks left
 * out. The first opening is when the person came in: later ones in the day say nothing of that.
 */
export function noteOpen(log: OpenLog, now: number, tz: string): OpenLog {
  const { day, slot, weekend } = parts(now, tz);
  const oldest = parts(now - (LOG_DAYS - 1) * DAY_MS, tz).day;
  const kept: OpenLog = {};
  for (const [d, slots] of Object.entries(log)) if (d >= oldest && Array.isArray(slots)) kept[d] = slots.filter((s) => Number.isInteger(s) && s >= 0 && s < 48);
  if (weekend) return kept;
  if (!kept[day]?.length) kept[day] = [slot];
  return kept;
}

/**
 * The half hour the person most often comes in (the first opening of each day), the earliest of a tie. Null while
 * it is not known: fewer than `MIN_DAYS` days, no half hour that came back on two days at least (comings at random
 * say no hour), or one outside 6:00–21:30. Then the hour chosen is used.
 */
export function usualSlot(log: OpenLog): Slot | null {
  const firsts = Object.values(log)
    .map((slots) => (Array.isArray(slots) ? slots[0] : undefined))
    .filter((s): s is number => Number.isInteger(s) && (s as number) >= 0 && (s as number) < 48);
  if (firsts.length < MIN_DAYS) return null;
  const count = new Array<number>(48).fill(0);
  for (const s of firsts) count[s]++;
  // Night half hours are not candidates at all: they must not win a tie over a day one.
  let best = EARLIEST;
  for (let s = EARLIEST + 1; s <= LATEST; s++) if (count[s] > count[best]) best = s;
  return count[best] >= 2 ? best : null;
}

/** «19:30» for a half hour. */
export const slotLabel = (slot: Slot): string => `${Math.floor(slot / 2)}:${slot % 2 ? "30" : "00"}`;
