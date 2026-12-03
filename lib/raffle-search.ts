import { getRafflePlatforms, getRafflePlatformLabel } from "@/lib/raffle-platforms";

type SearchableRaffle = { title: string; prize: string; description?: string; platform?: string; platforms?: string };

function normalizeSearchText(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

export function matchesRaffleSearch(raffle: SearchableRaffle, query: string) {
  const search = normalizeSearchText(query);
  if (!search) return true;
  const platformLabels = getRafflePlatforms(raffle.platforms, raffle.platform).map(getRafflePlatformLabel);
  const haystack = normalizeSearchText([raffle.title, raffle.prize, raffle.description, ...platformLabels].filter(Boolean).join(" "));
  return search.split(/\s+/).every((term) => haystack.includes(term));
}
