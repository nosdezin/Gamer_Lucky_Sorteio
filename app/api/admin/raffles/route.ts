import { after, NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { raffleSchema } from "@/lib/validation";
import { isUploadTooLarge, MAX_RAFFLE_IMAGE_BYTES, validateImageFile } from "@/lib/image-upload";
import { deleteStoredImage, storeLocalImageData, uploadStoredImage } from "@/lib/image-storage";
import { announceNewRaffle } from "@/lib/raffle-announcement";
import { isReservationCutoff } from "@/lib/reservation-schedule";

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

    let platforms: unknown = undefined;
    const rawPlatforms = form.get("platforms");
    if (typeof rawPlatforms === "string") {
      try {
        platforms = JSON.parse(rawPlatforms);
      } catch {
        return NextResponse.json({ error: "Seleção de plataformas inválida." }, { status: 400 });
      }
    }

    const body: unknown = {
      title: form.get("title"),
      description: form.get("description"),
      prize: form.get("prize"),
      platform: form.get("platform"),
      platforms,
      endsAt: form.get("endsAt") || null,
      priceCents: Number(form.get("priceCents")),
      entryLimit: Number(form.get("entryLimit")),
    };
    const parsed = raffleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Confira os dados do sorteio." }, { status: 400 });
    if (parsed.data.endsAt && parsed.data.endsAt.getTime() <= Date.now()) {
      return NextResponse.json({ error: "A data de encerramento precisa estar no futuro." }, { status: 400 });
    }
    if (parsed.data.endsAt && !isReservationCutoff(parsed.data.endsAt)) {
      return NextResponse.json({
        error: "O encerramento deve ser à meia-noite de Brasília (00:00, UTC-3) para coincidir com a limpeza diária de reservas.",
      }, { status: 400 });
    }

    let image;
    try {
      image = await validateImageFile(form.get("image"), MAX_RAFFLE_IMAGE_BYTES);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Arquivo de imagem inválido." }, { status: 400 });
    }

    const storagePath = image ? await uploadStoredImage(image, "raffle") : null;
    let raffle;
    try {
      raffle = await db.$transaction(async (transaction) => {
        const imageAsset = image && storagePath
          ? await transaction.imageAsset.create({
              data: { storagePath, mimeType: image.mimeType },
              select: { id: true },
            })
          : null;
        if (image && imageAsset) await storeLocalImageData(transaction, imageAsset.id, image.data);
        return transaction.raffle.create({
          data: {
            ...parsed.data,
            platforms: JSON.stringify(parsed.data.platforms),
            imageUrl: null,
            imageAssetId: imageAsset?.id ?? null,
          },
          select: { id: true, createdAt: true },
        });
      });
    } catch (error) {
      if (storagePath) {
        try {
          await deleteStoredImage(storagePath, "raffle");
        } catch (cleanupError) {
          console.error("Falha ao remover upload de imagem órfão após erro de banco de dados.", cleanupError);
        }
      }
      throw error;
    }
    after(async () => {
      try {
        await announceNewRaffle({
          id: raffle.id,
          title: parsed.data.title,
          prize: parsed.data.prize,
          platform: parsed.data.platform,
          platforms: JSON.stringify(parsed.data.platforms),
          priceCents: parsed.data.priceCents,
          createdAt: raffle.createdAt,
        });
      } catch {
        console.error("New raffle announcement job failed.", {
          raffleId: raffle.id,
          provider: process.env.EMAIL_PROVIDER ?? "unset",
        });
      }
    });
    return NextResponse.json({ id: raffle.id }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
