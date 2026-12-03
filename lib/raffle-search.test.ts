import { matchesRaffleSearch } from "@/lib/raffle-search";

describe("raffle search", () => {
  const raffle = { title: "Sorteio especial", prize: "Hollow Knight: Silksong", description: "Chave para PC", platform: "STEAM" };

  it("finds a raffle by game or raffle title without case sensitivity", () => {
    expect(matchesRaffleSearch(raffle, "hollow knight")).toBe(true);
    expect(matchesRaffleSearch(raffle, "ESPECIAL")).toBe(true);
  });

  it("matches accent-insensitively and requires all search terms", () => {
    expect(matchesRaffleSearch({ ...raffle, prize: "Aventura Épica" }, "epica aventura")).toBe(true);
    expect(matchesRaffleSearch(raffle, "hollow epic")).toBe(false);
  });

  it("keeps all raffles visible for an empty query", () => {
    expect(matchesRaffleSearch(raffle, "  ")).toBe(true);
  });

  it("searches across all selected platform labels", () => {
    const multiPlatform = { ...raffle, platforms: '["STEAM","EPIC","GOG"]' };
    expect(matchesRaffleSearch(multiPlatform, "epic games")).toBe(true);
    expect(matchesRaffleSearch(multiPlatform, "gog")).toBe(true);
  });
});
