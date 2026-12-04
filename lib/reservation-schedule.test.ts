import {
  getNextReservationCutoff,
  getReservationDeadline,
  isReservationCutoff,
  raffleEndDateInputToIso,
} from "@/lib/reservation-schedule";

describe("Hobby-compatible reservation schedule", () => {
  it("expires at the next midnight in Brasília, at most 24 hours after reservation", () => {
    const justBeforeCutoff = new Date("2026-12-03T02:59:00.000Z");
    expect(getNextReservationCutoff(justBeforeCutoff)).toEqual(new Date("2026-12-03T03:00:00.000Z"));

    const justAfterCutoff = new Date("2026-12-03T03:01:00.000Z");
    const deadline = getNextReservationCutoff(justAfterCutoff);
    expect(deadline).toEqual(new Date("2026-12-04T03:00:00.000Z"));
    expect(deadline.getTime() - justAfterCutoff.getTime()).toBeLessThan(24 * 60 * 60 * 1000);
  });

  it("uses the earlier raffle end date and requires its fixed daily cutoff", () => {
    const createdAt = new Date("2026-12-03T03:01:00.000Z");
    const endsAt = new Date("2026-12-03T06:00:00.000Z");
    expect(getReservationDeadline(createdAt, endsAt)).toEqual(endsAt);
    expect(isReservationCutoff(new Date("2026-12-04T03:00:00.000Z"))).toBe(true);
    expect(isReservationCutoff(new Date("2026-12-04T03:01:00.000Z"))).toBe(false);
  });

  it("normalizes the admin date to midnight Brasília regardless of the datetime input's time", () => {
    expect(raffleEndDateInputToIso("2026-12-10")).toBe("2026-12-10T03:00:00.000Z");
    expect(raffleEndDateInputToIso("2026-12-10T18:45")).toBe("2026-12-10T03:00:00.000Z");
    expect(raffleEndDateInputToIso("not-a-date")).toBeNull();
    expect(raffleEndDateInputToIso("2026-02-30")).toBeNull();
  });
});
