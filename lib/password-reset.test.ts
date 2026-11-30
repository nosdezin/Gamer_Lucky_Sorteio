import {
  generatePasswordResetCode,
  hasPasswordResetExpired,
  hashPasswordResetValue,
  isPasswordResetRateLimited,
  PASSWORD_RESET_ATTEMPT_LIMIT,
  PASSWORD_RESET_EMAIL_LIMIT,
  PASSWORD_RESET_IP_LIMIT,
  verifyPasswordResetCode,
} from "@/lib/password-reset";

describe("password recovery code security", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET = "unit-test-secret-that-is-long-enough-to-use-here";
  });

  it("generates six-digit codes and persists a keyed hash rather than the code", () => {
    const code = generatePasswordResetCode();
    expect(code).toMatch(/^\d{6}$/);
    const digest = hashPasswordResetValue(code);
    expect(digest).not.toContain(code);
    expect(verifyPasswordResetCode(code, digest)).toBe(true);
    expect(verifyPasswordResetCode("000000", digest)).toBe(code === "000000");
  });

  it("rejects expired challenges and enforces send and attempt limits", () => {
    const now = new Date("2026-11-29T12:00:00Z");
    expect(hasPasswordResetExpired(new Date(now.getTime() - 1), now)).toBe(true);
    expect(hasPasswordResetExpired(new Date(now.getTime() + 1), now)).toBe(false);
    expect(isPasswordResetRateLimited(PASSWORD_RESET_EMAIL_LIMIT, PASSWORD_RESET_EMAIL_LIMIT)).toBe(true);
    expect(isPasswordResetRateLimited(PASSWORD_RESET_IP_LIMIT - 1, PASSWORD_RESET_IP_LIMIT)).toBe(false);
    expect(isPasswordResetRateLimited(PASSWORD_RESET_ATTEMPT_LIMIT, PASSWORD_RESET_ATTEMPT_LIMIT)).toBe(true);
  });
});
