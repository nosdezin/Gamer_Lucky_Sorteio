import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { drawSchema } from "@/lib/validation";
import { drawRaffle } from "@/lib/raffles";
import { expirePendingReservations } from "@/lib/reservations";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    await expirePendingReservations(new Date(), { raffleId: id });
    const body: unknown = await request.json();
    const parsed = drawSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Dados do sorteio inválidos." }, { status: 400 });
    const result = await db.$transaction(
      (transaction) => drawRaffle(transaction, id, parsed.data.mode, parsed.data.number),
      { isolationLevel: "Serializable" },
    );
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
