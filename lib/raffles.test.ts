import type { Prisma } from "@prisma/client";
import { drawRaffle } from "@/lib/raffles";
import { chooseWinningNumber } from "@/lib/raffles";

describe("raffle number selection", () => {
  it("selects only numbers in the inclusive raffle range", () => {
    expect(chooseWinningNumber(25, () => 0)).toBe(1);
    expect(chooseWinningNumber(25, () => 24)).toBe(25);
  });
});

describe("transactional raffle finalization", () => {
  it("only finalizes an open raffle and records the paid participant for the chosen number", async () => {
    const transaction = {
      raffle: {
        findUnique: jest.fn().mockResolvedValue({ id: "raffle-1", status: "OPEN", entryLimit: 10 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: { findFirst: jest.fn().mockResolvedValue(null) },
      entry: { findFirst: jest.fn().mockResolvedValue({ userId: "user-1" }) },
    } as unknown as Prisma.TransactionClient;

    await expect(drawRaffle(transaction, "raffle-1", "fixed", 4)).resolves.toEqual({
      number: 4,
      winnerUserId: "user-1",
    });
    expect(transaction.raffle.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "raffle-1", status: "OPEN" } }),
    );
  });

  it("rejects a concurrent finalization that no longer finds an open raffle", async () => {
    const transaction = {
      raffle: {
        findUnique: jest.fn().mockResolvedValue({ id: "raffle-1", status: "OPEN", entryLimit: 10 }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      payment: { findFirst: jest.fn().mockResolvedValue(null) },
      entry: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as Prisma.TransactionClient;

    await expect(drawRaffle(transaction, "raffle-1", "fixed", 4)).rejects.toThrow("Sorteio não encontrado ou já finalizado.");
  });

  it("does not finalize while a payment refund is being reconciled", async () => {
    const transaction = {
      raffle: {
        findUnique: jest.fn().mockResolvedValue({ id: "raffle-1", status: "OPEN", entryLimit: 10 }),
        updateMany: jest.fn(),
      },
      payment: { findFirst: jest.fn().mockResolvedValue({ id: "payment-1" }) },
      entry: { findFirst: jest.fn() },
    } as unknown as Prisma.TransactionClient;
    await expect(drawRaffle(transaction, "raffle-1", "fixed", 4)).rejects.toThrow("reembolso");
    expect(transaction.raffle.updateMany).not.toHaveBeenCalled();
  });
});
