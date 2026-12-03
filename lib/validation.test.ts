import { deleteAccountSchema, drawSchema, profileSchema, raffleSchema, registerSchema } from "@/lib/validation";
import { MAX_AVATAR_BYTES, MAX_RAFFLE_IMAGE_BYTES, validateImageFile } from "@/lib/image-upload";

describe("server-side input validation", () => {
  it("accepts long passwords with special characters", () => {
    const result = registerSchema.safeParse({
      name: "Rafa",
      email: "RAFA@example.com",
      password: "A!very-secure password#2026",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe("rafa@example.com");
  });

  it("rejects passwords that are too short or too long", () => {
    expect(registerSchema.safeParse({ name: "Rafa", email: "rafa@example.com", password: "short!1" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "Rafa", email: "rafa@example.com", password: "x".repeat(129) }).success).toBe(false);
  });

  it("rejects invalid raffle limits", () => {
    const base = { title: "Chave de jogo", description: "Descrição suficiente para o sorteio.", prize: "Hollow Knight", platform: "STEAM", priceCents: 0, entryLimit: 50 };
    expect(raffleSchema.safeParse({ ...base, entryLimit: 501 }).success).toBe(false);
    expect(raffleSchema.safeParse({ ...base, platform: "UNLISTED" }).success).toBe(false);
  });

  it("accepts multiple curated platforms and preserves the single-platform legacy input", () => {
    const base = { title: "Chave de jogo", description: "Descrição suficiente para o sorteio.", prize: "Hollow Knight", priceCents: 0, entryLimit: 50 };
    expect(raffleSchema.safeParse({ ...base, platform: "STEAM", platforms: ["STEAM", "EPIC"] })).toMatchObject({
      success: true,
      data: { platform: "STEAM", platforms: ["STEAM", "EPIC"] },
    });
    expect(raffleSchema.safeParse({ ...base, platform: "EPIC" })).toMatchObject({
      success: true,
      data: { platform: "EPIC", platforms: ["EPIC"] },
    });
    expect(raffleSchema.safeParse({ ...base, platforms: ["STEAM", "UNLISTED"] }).success).toBe(false);
    expect(raffleSchema.safeParse({ ...base, platforms: [] }).success).toBe(false);
    expect(raffleSchema.safeParse({ ...base, platforms: ["STEAM", "STEAM"] }).success).toBe(false);
  });

  it("requires a number for fixed draws", () => {
    expect(drawSchema.safeParse({ mode: "fixed" }).success).toBe(false);
    expect(drawSchema.safeParse({ mode: "random" }).success).toBe(true);
  });

  it("validates optional profile details", () => {
    expect(profileSchema.safeParse({ name: "Rafa Silva", instagramHandle: "@rafa_games", xHandle: "" }).success).toBe(true);
    expect(profileSchema.safeParse({ name: "Rafa Silva", instagramHandle: "", xHandle: "@rafa_x" }).success).toBe(true);
    expect(profileSchema.safeParse({ name: "Rafa Silva", instagramHandle: "", xHandle: "" }).success).toBe(false);
    expect(profileSchema.safeParse({ name: "Rafa Silva", instagramHandle: "@bad handle", xHandle: "" }).success).toBe(false);
  });

  it("requires the current password to confirm account deletion", () => {
    expect(deleteAccountSchema.safeParse({ password: "my-current-password" }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: "" }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ password: "x".repeat(129) }).success).toBe(false);
  });

  it("validates uploaded image content, MIME, and size on the server", async () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, ...new Array(8).fill(0), 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    const valid = new File([png], "../../avatar.png", { type: "image/png" });
    await expect(validateImageFile(valid, MAX_AVATAR_BYTES)).resolves.toMatchObject({ mimeType: "image/png" });
    await expect(validateImageFile(new File([], "", { type: "application/octet-stream" }), MAX_AVATAR_BYTES)).resolves.toBeNull();
    await expect(validateImageFile(new File(["<svg/>"], "x.svg", { type: "image/png" }), MAX_AVATAR_BYTES)).rejects.toThrow("conteúdo");
    await expect(validateImageFile(new File([new Uint8Array(MAX_RAFFLE_IMAGE_BYTES + 1)], "huge.jpg", { type: "image/jpeg" }), MAX_RAFFLE_IMAGE_BYTES)).rejects.toThrow("5 MB");
    await expect(validateImageFile(new File([png], "misleading.jpg", { type: "image/jpeg" }), MAX_AVATAR_BYTES)).rejects.toThrow("não corresponde");
  });
});
