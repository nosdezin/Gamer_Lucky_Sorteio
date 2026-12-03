import { getRafflePlatformLabel, getRafflePlatforms } from "@/lib/raffle-platforms";

export function RafflePlatformBadges({
  platforms,
  platform,
}: {
  platforms?: string | null;
  platform: string;
}) {
  return (
    <span className="platform-badges" aria-label="Plataformas disponíveis">
      {getRafflePlatforms(platforms, platform).map((tag) => (
        <span className="platform-badge" key={tag}>{getRafflePlatformLabel(tag)}</span>
      ))}
    </span>
  );
}
