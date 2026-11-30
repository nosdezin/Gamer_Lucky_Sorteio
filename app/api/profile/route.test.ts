import { NextRequest } from "next/server";
import { DELETE } from "@/app/api/profile/route";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { deleteStoredImage } from "@/lib/image-storage";
import { verifyPassword } from "@/lib/password";

jest.mock("@/lib/auth", () => ({ requireUser: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock("@/lib/image-storage", () => ({
  deleteStoredImage: jest.fn(),
  storeLocalImageData: jest.fn(),
  uploadStoredImage: jest.fn(),
}));
jest.mock("@/lib/password", () => ({ verifyPassword: jest.fn() }));

const mockedDb = db as unknown as {
  user: { findUnique: jest.Mock };
  $transaction: jest.Mock;
};

function requestWithPassword(password = "correct-password") {
  return new NextRequest("http://localhost/api/profile", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
}

describe("DELETE /api/profile", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("does not allow administrator accounts to be deleted", async () => {
    jest.mocked(requireUser).mockResolvedValue({ id: "admin-id", role: "ADMIN" } as never);

    const response = await DELETE(requestWithPassword());

    expect(response.status).toBe(403);
    expect(mockedDb.user.findUnique).not.toHaveBeenCalled();
  });

  it("requires the current account password", async () => {
    jest.mocked(requireUser).mockResolvedValue({ id: "user-id", role: "USER" } as never);
    mockedDb.user.findUnique.mockResolvedValue({
      role: "USER",
      passwordHash: "stored-hash",
      avatarImage: null,
    });
    jest.mocked(verifyPassword).mockResolvedValue(false);

    const response = await DELETE(requestWithPassword());

    expect(response.status).toBe(400);
    expect(mockedDb.$transaction).not.toHaveBeenCalled();
  });

  it("deletes the authenticated user's account and avatar after password verification", async () => {
    jest.mocked(requireUser).mockResolvedValue({ id: "user-id", role: "USER" } as never);
    mockedDb.user.findUnique.mockResolvedValue({
      role: "USER",
      passwordHash: "stored-hash",
      avatarImage: { id: "avatar-id", storagePath: "avatar.png" },
    });
    jest.mocked(verifyPassword).mockResolvedValue(true);
    const transaction = {
      user: { delete: jest.fn().mockResolvedValue({}) },
      imageAsset: { delete: jest.fn().mockResolvedValue({}) },
    };
    mockedDb.$transaction.mockImplementation(async (callback) => callback(transaction));

    const response = await DELETE(requestWithPassword());

    expect(response.status).toBe(200);
    expect(transaction.user.delete).toHaveBeenCalledWith({ where: { id: "user-id" } });
    expect(transaction.imageAsset.delete).toHaveBeenCalledWith({ where: { id: "avatar-id" } });
    expect(deleteStoredImage).toHaveBeenCalledWith("avatar.png", "avatar");
    expect(response.headers.get("set-cookie")).toContain("sorteio_session");
  });
});
