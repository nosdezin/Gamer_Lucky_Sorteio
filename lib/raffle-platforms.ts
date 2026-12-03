export const RAFFLE_PLATFORMS = [
  { value: "STEAM", label: "Steam" },
  { value: "EPIC", label: "Epic Games" },
  { value: "GOG", label: "GOG" },
  { value: "XBOX", label: "Xbox" },
  { value: "PLAYSTATION", label: "PlayStation" },
  { value: "NINTENDO", label: "Nintendo" },
  { value: "EA_APP", label: "EA app" },
  { value: "UBISOFT_CONNECT", label: "Ubisoft Connect" },
  { value: "BATTLE_NET", label: "Battle.net" },
  { value: "ITCH_IO", label: "itch.io" },
  { value: "OTHER", label: "Outra plataforma" },
] as const;

export type RafflePlatform = (typeof RAFFLE_PLATFORMS)[number]["value"];

const platformValues = new Set<string>(RAFFLE_PLATFORMS.map(({ value }) => value));

export function isRafflePlatform(value: unknown): value is RafflePlatform {
  return typeof value === "string" && platformValues.has(value);
}

export function getRafflePlatforms(platforms: string | null | undefined, legacyPlatform: string | null | undefined): RafflePlatform[] {
  if (platforms) {
    try {
      const parsed: unknown = JSON.parse(platforms);
      if (Array.isArray(parsed)) {
        const valid = [...new Set(parsed.filter(isRafflePlatform))];
        if (valid.length) return valid;
      }
    } catch {
      // Older records and malformed values use their legacy primary platform below.
    }
  }
  return [isRafflePlatform(legacyPlatform) ? legacyPlatform : "OTHER"];
}

export function getRafflePlatformLabel(value: string) {
  return RAFFLE_PLATFORMS.find((platform) => platform.value === value)?.label ?? "Steam";
}
