import { hashPassword, verifyPassword } from "@/lib/password";

describe("password storage", () => {
  it("verifies the full password, including special characters beyond bcrypt's truncation boundary", async () => {
    const password = `${"a".repeat(80)}!Secret#2026`;
    const hash = await hashPassword(password);
    expect(hash).not.toContain(password);
    await expect(verifyPassword(password, hash)).resolves.toBe(true);
    await expect(verifyPassword(`${"a".repeat(80)}!Secret#2027`, hash)).resolves.toBe(false);
  });

  it("rejects malformed or unsupported stored hashes", async () => {
    await expect(verifyPassword("password", "not-a-hash")).resolves.toBe(false);
  });
});
