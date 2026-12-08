import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const payment = await db.payment.findUnique({
      where: { id },
      include: { entries: { select: { userId: true } }, entry: { select: { userId: true } } },
    });
    if (!payment || (payment.userId && payment.userId !== user.id) ||
        payment.entries.some((entry) => entry.userId !== user.id) ||
        (payment.entry && payment.entry.userId !== user.id) ||
        (!payment.userId && !payment.entries.some((entry) => entry.userId === user.id) && payment.entry?.userId !== user.id)) {
      return NextResponse.json({ error: "Cobrança não encontrada." }, { status: 404 });
    }

    return NextResponse.json({
      status: payment.status,
      ...(payment.provider === "SYNCPAY" && payment.pixCode ? { pixCode: payment.pixCode } : {}),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
