import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { readStoredImage } from "@/lib/image-storage";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const image = await db.imageAsset.findUnique({
    where: { id },
    select: {
      id: true,
      mimeType: true,
      storagePath: true,
      avatarOwner: { select: { id: true } },
      raffleOwner: { select: { id: true } },
    },
  });
  if (!image) return new NextResponse(null, { status: 404 });
  if (!image.avatarOwner && !image.raffleOwner) return new NextResponse(null, { status: 404 });

  if (image.avatarOwner) {
    const user = await getCurrentUser();
    if (user?.id !== image.avatarOwner.id) return new NextResponse(null, { status: 404 });
  }

  const scope = image.avatarOwner ? "avatar" : "raffle";
  const data = await readStoredImage(image.id, image.storagePath, scope);
  return new NextResponse(Buffer.from(data), {
    headers: {
      "Content-Type": image.mimeType,
      "Content-Length": String(data.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": scope === "avatar" ? "private, no-store" : "public, max-age=31536000, immutable",
    },
  });
}
