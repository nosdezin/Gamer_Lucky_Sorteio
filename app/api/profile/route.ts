import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { profileSchema } from "@/lib/validation";
import { isUploadTooLarge, MAX_AVATAR_BYTES, validateImageFile } from "@/lib/image-upload";

export async function PUT(request: NextRequest) {
  try {
    const user = await requireUser();
    if (isUploadTooLarge(request, MAX_AVATAR_BYTES)) {
      return NextResponse.json({ error: "A imagem deve ter no máximo 2 MB." }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: "Formulário inválido." }, { status: 400 });
    }

    const parsed = profileSchema.safeParse({
      name: form.get("name"),
      phone: form.get("phone"),
    });
    if (!parsed.success) return NextResponse.json({ error: "Confira nome e telefone." }, { status: 400 });

    const removeAvatar = form.get("removeAvatar") === "true";
    let image;
    try {
      image = await validateImageFile(form.get("avatar"), MAX_AVATAR_BYTES);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Arquivo de imagem inválido." }, { status: 400 });
    }
    if (removeAvatar && image) {
      return NextResponse.json({ error: "Escolha uma nova foto ou remova a atual, não as duas." }, { status: 400 });
    }

    const profile = await db.$transaction(async (transaction) => {
      const current = await transaction.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { avatarImageId: true },
      });
      const oldImageId = current.avatarImageId;
      const newImage = image
        ? await transaction.imageAsset.create({ data: image, select: { id: true } })
        : null;
      const updated = await transaction.user.update({
        where: { id: user.id },
        data: {
          ...parsed.data,
          ...(image || removeAvatar ? { avatarImageId: newImage?.id ?? null, avatarUrl: null } : {}),
        },
        select: { name: true, email: true, phone: true, avatarUrl: true, avatarImageId: true },
      });
      if (oldImageId && (image || removeAvatar)) {
        await transaction.imageAsset.delete({ where: { id: oldImageId } });
      }
      return updated;
    });
    return NextResponse.json({ user: profile });
  } catch (error) {
    return errorResponse(error);
  }
}
