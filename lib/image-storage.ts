import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { ValidatedImage } from "@/lib/image-upload";

export type ImageScope = "avatar" | "raffle";

const BUCKETS: Record<ImageScope, string> = {
  avatar: "gamer-lucky-avatars",
  raffle: "gamer-lucky-raffle-images",
};

function isSupabaseStorage() {
  return /^postgres(?:ql)?:/i.test(process.env.DATABASE_URL ?? "");
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórias para o Storage Supabase.");
  }
  return { url, serviceRoleKey };
}

function extensionForMimeType(mimeType: string) {
  switch (mimeType) {
    case "image/jpeg": return "jpg";
    case "image/png": return "png";
    case "image/webp": return "webp";
    default: throw new Error("Tipo de imagem não suportado.");
  }
}

function objectUrl(baseUrl: string, bucket: string, path: string) {
  return `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

async function supabaseRequest(url: string, key: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase Storage respondeu ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response;
}

export async function uploadStoredImage(image: ValidatedImage, scope: ImageScope) {
  const storagePath = `${randomUUID()}.${extensionForMimeType(image.mimeType)}`;
  if (isSupabaseStorage()) {
    const { url, serviceRoleKey } = getSupabaseConfig();
    await supabaseRequest(objectUrl(url, BUCKETS[scope], storagePath), serviceRoleKey, {
      method: "POST",
      headers: { "Content-Type": image.mimeType, "x-upsert": "false" },
      body: image.data,
    });
  }
  return storagePath;
}

export async function storeLocalImageData(
  transaction: Prisma.TransactionClient,
  imageAssetId: string,
  data: Uint8Array<ArrayBuffer>,
) {
  if (isSupabaseStorage()) return;
  await transaction.$executeRaw(
    Prisma.sql`UPDATE "ImageAsset" SET "data" = ${data} WHERE "id" = ${imageAssetId}`,
  );
}

export async function readStoredImage(imageAssetId: string, storagePath: string, scope: ImageScope) {
  if (isSupabaseStorage()) {
    const { url, serviceRoleKey } = getSupabaseConfig();
    const response = await supabaseRequest(objectUrl(url, BUCKETS[scope], storagePath), serviceRoleKey);
    return new Uint8Array(await response.arrayBuffer());
  }
  const rows = await db.$queryRaw<{ data: Uint8Array }[]>(
    Prisma.sql`SELECT "data" FROM "ImageAsset" WHERE "id" = ${imageAssetId}`,
  );
  const data = rows[0]?.data;
  if (!data) throw new Error("Imagem não encontrada no armazenamento local.");
  return new Uint8Array(data);
}

export async function deleteStoredImage(storagePath: string, scope: ImageScope) {
  if (!isSupabaseStorage()) return;
  const { url, serviceRoleKey } = getSupabaseConfig();
  await supabaseRequest(`${url}/storage/v1/object/${encodeURIComponent(BUCKETS[scope])}`, serviceRoleKey, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [storagePath] }),
  });
}

