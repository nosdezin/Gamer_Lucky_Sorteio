import { drawSchema, raffleSchema, registerSchema } from "@/lib/validation";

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

  it("rejects image URLs with executable schemes and invalid raffle limits", () => {
    const base = { title: "Sorteio legal", description: "Descrição suficiente para o sorteio.", prize: "Bicicleta", priceCents: 0, entryLimit: 50 };
    expect(raffleSchema.safeParse({ ...base, imageUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(raffleSchema.safeParse({ ...base, entryLimit: 501 }).success).toBe(false);
  });

  it("requires a number for fixed draws", () => {
    expect(drawSchema.safeParse({ mode: "fixed" }).success).toBe(false);
    expect(drawSchema.safeParse({ mode: "random" }).success).toBe(true);
  });
});
