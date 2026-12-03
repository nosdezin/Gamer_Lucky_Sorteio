import { getRafflePlatformLabel, getRafflePlatforms } from "@/lib/raffle-platforms";

describe("raffle platform tags", () => {
  it("reads multiple curated tags and labels them for display", () => {
    const platforms = getRafflePlatforms('["STEAM","EPIC","GOG"]', "STEAM");
    expect(platforms).toEqual(["STEAM", "EPIC", "GOG"]);
    expect(platforms.map(getRafflePlatformLabel)).toEqual(["Steam", "Epic Games", "GOG"]);
  });

  it("falls back to existing single-platform records and ignores unsupported stored tags", () => {
    expect(getRafflePlatforms(null, "EPIC")).toEqual(["EPIC"]);
    expect(getRafflePlatforms("not-json", "STEAM")).toEqual(["STEAM"]);
    expect(getRafflePlatforms('["UNLISTED"]', "STEAM")).toEqual(["STEAM"]);
    expect(getRafflePlatforms(null, "UNLISTED_LEGACY")).toEqual(["OTHER"]);
  });
});
