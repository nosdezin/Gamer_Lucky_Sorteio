import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { raffleSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const body: unknown = await request.json();
    const parsed = raffleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Confira os dados do sorteio." }, { status: 400 });
    const raffle = await db.raffle.create({ data: { ...parsed.data, imageUrl: parsed.data.imageUrl || null } });
    return NextResponse.json({ id: raffle.id }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
