export const APP_TIMEZONE = "Europe/Istanbul";

export interface IstanbulDateTime {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (24-hour)
  minutes: number; // minutes since 00:00 (0..1439)
}

/**
 * Returns the current Date, honoring optional test clock override ONLY when
 * DORMDINE_ALLOW_TEST_CLOCK=1 is explicitly enabled for automated tests.
 */
export function getCurrentDate(nowOverride?: Date): Date {
  if (nowOverride) return nowOverride;
  if (
    typeof process !== "undefined" &&
    process.env?.DORMDINE_ALLOW_TEST_CLOCK === "1" &&
    process.env?.DORMDINE_NOW_ISO
  ) {
    const parsed = new Date(process.env.DORMDINE_NOW_ISO);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

/**
 * Computes YYYY-MM-DD date and HH:MM wall-clock time in Europe/Istanbul.
 */
export function getIstanbulDateTime(nowOverride?: Date): IstanbulDateTime {
  const now = getCurrentDate(nowOverride);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = part.value;
    }
  }

  const hourNum = Number(map.hour === "24" ? "0" : map.hour);
  const minuteNum = Number(map.minute);
  const hh = String(hourNum).padStart(2, "0");
  const mm = String(minuteNum).padStart(2, "0");

  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hh}:${mm}`,
    minutes: hourNum * 60 + minuteNum,
  };
}

export function getIstanbulToday(nowOverride?: Date): string {
  return getIstanbulDateTime(nowOverride).date;
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

/**
 * Returns true once the slot's end time has passed in Europe/Istanbul.
 * Boundary: at exact endTime (now >= endTime), the slot is considered ended.
 */
export function isSlotEnded(
  slotEndTime: string,
  slotDate: string,
  nowOverride?: Date
): boolean {
  const ist = getIstanbulDateTime(nowOverride);
  if (slotDate < ist.date) return true;
  if (slotDate > ist.date) return false;
  const endMinutes = parseTimeToMinutes(slotEndTime);
  if (endMinutes < 0) return false;
  return ist.minutes >= endMinutes;
}

/**
 * A reservation is expired if it is still marked "active" after its time slot ended
 * in Europe/Istanbul.
 */
export function isReservationExpired(
  reservation: { status: string; date: string; endTime: string },
  nowOverride?: Date
): boolean {
  if (reservation.status !== "active") return false;
  return isSlotEnded(reservation.endTime, reservation.date, nowOverride);
}

export type EffectiveReservationStatus =
  | "active"
  | "checked-in"
  | "cancelled"
  | "expired";

export function getEffectiveReservationStatus(
  reservation: { status: "active" | "checked-in" | "cancelled"; date: string; endTime: string },
  nowOverride?: Date
): EffectiveReservationStatus {
  if (reservation.status === "active" && isReservationExpired(reservation, nowOverride)) {
    return "expired";
  }
  return reservation.status;
}
