export const RESERVATION_CUTOFF_HOUR_UTC = 3;
export const RESERVATION_CRON_HOUR_UTC = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export function getNextReservationCutoff(createdAt: Date) {
  const cutoff = new Date(createdAt);
  cutoff.setUTCHours(RESERVATION_CUTOFF_HOUR_UTC, 0, 0, 0);
  if (cutoff.getTime() <= createdAt.getTime()) cutoff.setTime(cutoff.getTime() + DAY_MS);
  return cutoff;
}

export function getReservationDeadline(createdAt: Date, endsAt: Date | null) {
  return new Date(Math.min(
    getNextReservationCutoff(createdAt).getTime(),
    endsAt?.getTime() ?? Number.POSITIVE_INFINITY,
  ));
}

export function isReservationCutoff(value: Date) {
  return Number.isFinite(value.getTime()) &&
    value.getUTCHours() === RESERVATION_CUTOFF_HOUR_UTC &&
    value.getUTCMinutes() === 0 &&
    value.getUTCSeconds() === 0 &&
    value.getUTCMilliseconds() === 0;
}

export function raffleEndDateInputToIso(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$/.test(date)) return null;
  const datePart = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
  const endAt = new Date(`${datePart}T${String(RESERVATION_CUTOFF_HOUR_UTC).padStart(2, "0")}:00:00.000Z`);
  if (Number.isNaN(endAt.getTime()) || endAt.toISOString().slice(0, 10) !== datePart) return null;
  return endAt.toISOString();
}

export function formatBrasiliaDateTime(date: Date) {
  return date.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
}
