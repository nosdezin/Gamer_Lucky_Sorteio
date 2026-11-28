jest.mock("@/lib/db", () => ({ db: { $queryRaw: jest.fn() } }));

import { db } from "@/lib/db";
import {
  deleteStoredImage,
  readStoredImage,
  storeLocalImageData,
  uploadStoredImage,
} from "@/lib/image-storage";
import type { ValidatedImage } from "@/lib/image-upload";
import type { Prisma } from "@prisma/client";

const image: ValidatedImage = {
  mimeType: "image/png",
  data: new Uint8Array([137, 80, 78, 71]),
};

describe("image storage providers", () => {
  const originalEnv = process.env;
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    process.env = { ...originalEnv };
    fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnv;
  });

  it("keeps local SQLite uploads in the database without calling remote storage", async () => {
    process.env.DATABASE_URL = "file:./dev.db";
    const storagePath = await uploadStoredImage(image, "avatar");
    const queryRaw = jest.mocked(db.$queryRaw);
    queryRaw.mockResolvedValueOnce([{ data: image.data }]);

    await expect(readStoredImage("asset-id", storagePath, "avatar")).resolves.toEqual(image.data);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it("uploads raffle images to the public Supabase bucket using a generated object name", async () => {
    process.env.DATABASE_URL = "postgresql://db.example/postgres";
    process.env.SUPABASE_URL = "https://project.supabase.co/";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-key";

    const path = await uploadStoredImage(image, "raffle");

    expect(path).toMatch(/^[0-9a-f-]+\.png$/i);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://project.supabase.co/storage/v1/object/gamer-lucky-raffle-images/${path}`,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer server-only-key",
          "Content-Type": "image/png",
          "x-upsert": "false",
        }),
      }),
    );
  });

  it("downloads private avatar objects and deletes replaced objects from their bucket", async () => {
    process.env.DATABASE_URL = "postgres://db.example/postgres";
    process.env.SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-key";
    fetchMock.mockResolvedValueOnce(new Response(image.data));
    await expect(readStoredImage("asset-id", "avatar.png", "avatar")).resolves.toEqual(image.data);

    await deleteStoredImage("avatar.png", "avatar");
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://project.supabase.co/storage/v1/object/gamer-lucky-avatars",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ prefixes: ["avatar.png"] }),
      }),
    );
  });

  it("writes upload bytes into SQLite transactionally", async () => {
    process.env.DATABASE_URL = "file:./dev.db";
    const executeRaw = jest.fn().mockResolvedValue(1);
    const transaction = { $executeRaw: executeRaw } as unknown as Prisma.TransactionClient;

    await storeLocalImageData(transaction, "asset-id", image.data);
    expect(executeRaw).toHaveBeenCalledTimes(1);
  });

  it("fails explicitly when Supabase storage credentials are missing", async () => {
    process.env.DATABASE_URL = "postgresql://db.example/postgres";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    await expect(uploadStoredImage(image, "avatar")).rejects.toThrow("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
