import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const image = await db.imageAsset.findUnique({
    where: { id },
    select: {
      data: true,
      mimeType: true,
      avatarOwner: { select: { id: true } },
      raffleOwner: { select: { id: true } },
    },
  });
  if (!image) return new NextResponse(null, { status: 404 });

  if (image.avatarOwner) {
    const user = await getCurrentUser();
    if (user?.id !== image.avatarOwner.id) return new NextResponse(null, { status: 404 });
  }

  return new NextResponse(Buffer.from(image.data), {
    headers: {
      "Content-Type": image.mimeType,
      "Content-Length": String(image.data.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": image.avatarOwner ? "private, no-store" : "public, max-age=31536000, immutable",
    },
  });
}
