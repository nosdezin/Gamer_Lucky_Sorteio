import { db } from "@/lib/db";
import { isEmailConfigured, sendBrandedEmail } from "@/lib/email";
import { announceNewRaffle, newRaffleEmail } from "@/lib/raffle-announcement";

jest.mock("@/lib/db", () => ({
  db: { user: { findMany: jest.fn() } },
}));

jest.mock("@/lib/email", () => ({
  isEmailConfigured: jest.fn(),
  sendBrandedEmail: jest.fn(),
}));

const userFindMany = db.user.findMany as jest.Mock;
const mockIsEmailConfigured = isEmailConfigured as jest.Mock;
const mockSendBrandedEmail = sendBrandedEmail as jest.Mock;

const raffle = {
  id: "raffle-1",
  title: "Lançamento especial",
  prize: "Jogo <novo>",
  platform: "STEAM",
  priceCents: 1590,
  createdAt: new Date("2026-11-29T12:00:00.000Z"),
};

describe("new raffle email notifications", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    userFindMany.mockReset();
    mockSendBrandedEmail.mockReset();
    mockIsEmailConfigured.mockReset();
    process.env.APP_URL = "https://gamerlucky.example";
    mockIsEmailConfigured.mockReturnValue(true);
    mockSendBrandedEmail.mockResolvedValue(undefined);
  });

  it("builds a branded announcement with escaped raffle content and the number price", () => {
    const email = newRaffleEmail({ ...raffle, prize: "<script>alert(1)</script>" }, "Player <3");

    expect(email.subject).toContain("Gamer Lucky");
    expect(email.html).toContain("GAMER LUCKY");
    expect(email.html).toContain("R$ 15,90");
    expect(email.html).toContain("https://gamerlucky.example/sorteios/raffle-1");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("Player &lt;3");
    expect(email.html).not.toContain("<script>");
    expect(newRaffleEmail({ ...raffle, prize: "Jogo\r\nBcc: other@example.com" }, "Player").subject).not.toMatch(/[\r\n]/);
  });

  it("lists all selected platform tags in new raffle announcements", () => {
    const email = newRaffleEmail({ ...raffle, platforms: '["STEAM","EPIC"]' }, "Player");
    expect(email.html).toContain("Steam · Epic Games");
  });

  it("sends a separate notification to each registered user without exposing other addresses", async () => {
    userFindMany.mockResolvedValueOnce([
      { id: "u1", name: "Player One", email: "one@example.com" },
      { id: "u2", name: "Player Two", email: "two@example.com" },
    ]).mockResolvedValueOnce([]);

    await announceNewRaffle(raffle);

    expect(userFindMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: expect.objectContaining({ role: "USER", createdAt: { lte: raffle.createdAt } }),
      take: 100,
      select: { id: true, name: true, email: true },
    }));
    expect(mockSendBrandedEmail).toHaveBeenCalledTimes(2);
    expect(mockSendBrandedEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: "one@example.com",
      html: expect.stringContaining("Olá, Player One!"),
    }));
    expect(mockSendBrandedEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: "two@example.com",
      html: expect.stringContaining("Olá, Player Two!"),
    }));
    expect(mockSendBrandedEmail.mock.calls[0][0].to).not.toContain("two@example.com");
  });

  it("logs failures without blocking the raffle workflow or logging recipient data", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    userFindMany.mockResolvedValueOnce([{ id: "u1", name: "Player", email: "private@example.com" }]).mockResolvedValueOnce([]);
    mockSendBrandedEmail.mockImplementationOnce(async () => {
      throw new Error("provider details");
    });

    await expect(announceNewRaffle(raffle)).resolves.toBeUndefined();
    expect(mockSendBrandedEmail).toHaveBeenCalledTimes(1);

    expect(log).toHaveBeenCalledWith("Some new raffle announcement emails failed.", expect.objectContaining({
      raffleId: raffle.id,
      failedCount: 1,
      sentCount: 0,
    }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("private@example.com");
    log.mockRestore();
  });

  it("skips notification dispatch when the configured email provider is unavailable", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    mockIsEmailConfigured.mockReturnValue(false);

    await announceNewRaffle(raffle);

    expect(userFindMany).not.toHaveBeenCalled();
    expect(mockSendBrandedEmail).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("email provider is not configured."), expect.any(Object));
    log.mockRestore();
  });
});
