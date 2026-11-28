import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { raffleSchema } from "@/lib/validation";
import { isUploadTooLarge, MAX_RAFFLE_IMAGE_BYTES, validateImageFile } from "@/lib/image-upload";

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    if (isUploadTooLarge(request, MAX_RAFFLE_IMAGE_BYTES)) {
      return NextResponse.json({ error: "A imagem deve ter no máximo 5 MB." }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: "Formulário inválido." }, { status: 400 });
    }

    const body: unknown = {
      title: form.get("title"),
      description: form.get("description"),
      prize: form.get("prize"),
      platform: form.get("platform"),
      priceCents: Number(form.get("priceCents")),
      entryLimit: Number(form.get("entryLimit")),
    };
    const parsed = raffleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Confira os dados do sorteio." }, { status: 400 });

    let image;
    try {
      image = await validateImageFile(form.get("image"), MAX_RAFFLE_IMAGE_BYTES);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Arquivo de imagem inválido." }, { status: 400 });
    }

    const raffle = await db.$transaction(async (transaction) => {
      const imageAsset = image ? await transaction.imageAsset.create({ data: image, select: { id: true } }) : null;
      return transaction.raffle.create({
        data: {
          ...parsed.data,
          imageUrl: null,
          imageAssetId: imageAsset?.id ?? null,
        },
        select: { id: true },
      });
    });
    return NextResponse.json({ id: raffle.id }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
