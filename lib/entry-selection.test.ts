import { calculateEntryTotal, toggleSelectedNumber } from "@/lib/entry-selection";
import { entrySchema } from "@/lib/validation";

describe("multi-number selection", () => {
  it("adds a number and removes it when selected again", () => {
    expect(toggleSelectedNumber([], 3)).toEqual([3]);
    expect(toggleSelectedNumber([1, 3], 3)).toEqual([1]);
  });

  it("keeps numbers ordered and calculates a single server-side total", () => {
    expect(toggleSelectedNumber([4], 2)).toEqual([2, 4]);
    expect(calculateEntryTotal(250, [2, 4])).toBe(500);
  });

  it("accepts legacy single-number requests and rejects duplicate or empty batches", () => {
    expect(entrySchema.parse({ number: 7 })).toEqual({ numbers: [7] });
    expect(entrySchema.parse({ numbers: [2, 7] })).toEqual({ numbers: [2, 7] });
    expect(entrySchema.safeParse({ numbers: [] }).success).toBe(false);
    expect(entrySchema.safeParse({ numbers: [2, 2] }).success).toBe(false);
  });
});
