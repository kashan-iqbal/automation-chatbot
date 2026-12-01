import type { RoutineSchedule } from "@/lib/routine";

/**
 * Server-side schedule maths.
 *
 * The browser helper in `lib/routine.ts` works in the viewer's local time,
 * which is fine for a label but wrong for execution: a routine set to 09:00
 * America/New_York has to fire at 09:00 there whatever the server's clock is,
 * and has to keep firing at 09:00 across a DST change.
 *
 * Everything here therefore works in the routine's own IANA timezone and
 * returns absolute UTC instants.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;

const DAY_INDEX: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const MS_PER_DAY = 86_400_000;

type YMD = { year: number; month: number; day: number };

/** Falls back to UTC rather than throwing on a timezone Intl does not know. */
export function safeTimeZone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "UTC";

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return "UTC";
  }
}

/**
 * How far `timeZone` is from UTC at this instant, in milliseconds.
 *
 * Derived from Intl rather than a table, so DST and historical offset changes
 * are handled by the platform's own tz database.
 */
function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  const asIfUtc = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second")
  );

  // Seconds-resolution comparison: formatToParts has no milliseconds.
  return asIfUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Whether the clock in `timeZone` really reads this wall time at `instant`. */
function rendersAs(instant: number, wallClock: number, timeZone: string): boolean {
  return zoneOffsetMs(new Date(instant), timeZone) === wallClock - instant;
}

/**
 * The UTC instant at which the clock in `timeZone` reads this wall time.
 *
 * A first guess uses the offset at the wrong instant; that is only wrong near
 * a DST boundary, where the second pass gives the other candidate. Both
 * boundary cases then follow the usual convention:
 *
 * - the hour that DST skips never happens, so the routine rolls FORWARD to
 *   the moment the clocks jump to (02:30 becomes 03:30), rather than firing
 *   an hour early;
 * - the hour that DST repeats happens twice, and the routine takes the FIRST
 *   occurrence, so it runs once rather than twice.
 */
export function zonedTimeToUtc(
  { year, month, day }: YMD,
  hours: number,
  minutes: number,
  timeZone: string
): Date {
  const wallClock = Date.UTC(year, month - 1, day, hours, minutes);

  const firstOffset = zoneOffsetMs(new Date(wallClock), timeZone);
  const firstGuess = wallClock - firstOffset;
  const secondOffset = zoneOffsetMs(new Date(firstGuess), timeZone);

  const candidates =
    secondOffset === firstOffset
      ? [firstGuess]
      : [firstGuess, wallClock - secondOffset];

  const real = candidates.filter((instant) =>
    rendersAs(instant, wallClock, timeZone)
  );

  // Ambiguous: earliest real occurrence. Nonexistent: the later candidate is
  // where the clock lands after the jump.
  return new Date(real.length > 0 ? Math.min(...real) : Math.max(...candidates));
}

/** The calendar date showing in `timeZone` at this instant. */
export function dateInZone(date: Date, timeZone: string): YMD {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  return { year: read("year"), month: read("month"), day: read("day") };
}

const toUtcMidnight = ({ year, month, day }: YMD) =>
  Date.UTC(year, month - 1, day);

/** 0 = Sunday. A weekday belongs to the calendar date, not to any timezone. */
const weekdayOf = (ymd: YMD) => new Date(toUtcMidnight(ymd)).getUTCDay();

const exists = (ymd: YMD) =>
  new Date(toUtcMidnight(ymd)).getUTCDate() === ymd.day;

const addDays = (ymd: YMD, count: number): YMD => {
  const shifted = new Date(toUtcMidnight(ymd) + count * MS_PER_DAY);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
};

const addMonths = (ymd: YMD, count: number): YMD => {
  const total = (ymd.year * 12 + (ymd.month - 1)) + count;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
    day: ymd.day,
  };
};

const compare = (a: YMD, b: YMD) => toUtcMidnight(a) - toUtcMidnight(b);

/** Parsed schedule fields, or null when the routine cannot be scheduled. */
function readSchedule(schedule: RoutineSchedule) {
  if (!schedule?.startDate || !DATE_PATTERN.test(schedule.startDate)) {
    return null;
  }

  const time = TIME_PATTERN.exec(schedule.time ?? "");
  if (!time) return null;

  const hours = Number(time[1]);
  const minutes = Number(time[2]);
  if (hours > 23 || minutes > 59) return null;

  const [year, month, day] = schedule.startDate.split("-").map(Number);
  const start: YMD = { year, month, day };
  if (!exists(start)) return null;

  return {
    start,
    hours,
    minutes,
    timeZone: safeTimeZone(schedule.timezone),
    weekDays: new Set(
      (schedule.weekDays ?? [])
        .map((day) => DAY_INDEX[day])
        .filter((index): index is number => index !== undefined)
    ),
  };
}

/** How many candidate days to walk before giving up (a little over a year). */
const DAY_SEARCH_LIMIT = 400;
/** How many months to walk for a monthly routine. */
const MONTH_SEARCH_LIMIT = 120;

/**
 * The first moment this routine should run strictly after `after`.
 *
 * Returns null when the schedule cannot be read, or when it can never fire
 * again - a one-off whose moment has passed, or a day-of-month that does not
 * occur within the search window.
 */
export function computeNextRun(
  schedule: RoutineSchedule,
  after: Date = new Date()
): Date | null {
  const parsed = readSchedule(schedule);
  if (!parsed) return null;

  const { start, hours, minutes, timeZone, weekDays } = parsed;
  const at = (ymd: YMD) => zonedTimeToUtc(ymd, hours, minutes, timeZone);

  if (schedule.frequency === "once") {
    const instant = at(start);
    return instant > after ? instant : null;
  }

  if (schedule.frequency === "monthly") {
    // Anchored to the start date's day-of-month. Months without that day
    // (the 31st of February) are skipped rather than silently rolled over.
    let cursor = start;

    for (let step = 0; step < MONTH_SEARCH_LIMIT; step += 1) {
      if (exists(cursor)) {
        const instant = at(cursor);
        if (instant > after) return instant;
      }

      cursor = addMonths(cursor, 1);
    }

    return null;
  }

  // Start walking from the later of the start date and the day `after` falls
  // on in the routine's own timezone, so a long-running routine does not walk
  // from its original start date every time.
  const today = dateInZone(after, timeZone);
  let cursor = compare(today, start) > 0 ? today : start;

  for (let step = 0; step < DAY_SEARCH_LIMIT; step += 1) {
    const matches =
      weekDays.size > 0
        ? weekDays.has(weekdayOf(cursor))
        : schedule.frequency === "weekly"
          ? // No days named: repeat on the start date's weekday.
            (compare(cursor, start) / MS_PER_DAY) % 7 === 0
          : true;

    if (matches) {
      const instant = at(cursor);
      if (instant > after) return instant;
    }

    cursor = addDays(cursor, 1);
  }

  return null;
}
