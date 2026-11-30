import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { db } from "@/lib/db";
import { deleteAccountSchema, profileSchema } from "@/lib/validation";
import { isUploadTooLarge, MAX_AVATAR_BYTES, validateImageFile } from "@/lib/image-upload";
import { deleteStoredImage, storeLocalImageData, uploadStoredImage } from "@/lib/image-storage";
import { verifyPassword } from "@/lib/password";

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
      instagramHandle: form.get("instagramHandle"),
      xHandle: form.get("xHandle"),
    });
    if (!parsed.success) return NextResponse.json({ error: "Preencha seu nome e pelo menos Instagram ou X." }, { status: 400 });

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

    const newStoragePath = image ? await uploadStoredImage(image, "avatar") : null;
    let oldStoragePath: string | null = null;
    let profile;
    try {
      profile = await db.$transaction(async (transaction) => {
        const current = await transaction.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { avatarImage: { select: { id: true, storagePath: true } } },
        });
        const oldImage = current.avatarImage;
        oldStoragePath = oldImage?.storagePath ?? null;
        const newImage = image && newStoragePath
          ? await transaction.imageAsset.create({
              data: { storagePath: newStoragePath, mimeType: image.mimeType },
              select: { id: true },
            })
          : null;
        if (image && newImage) await storeLocalImageData(transaction, newImage.id, image.data);
        const updated = await transaction.user.update({
          where: { id: user.id },
          data: {
            ...parsed.data,
            profileCompleted: true,
            ...(image || removeAvatar ? { avatarImageId: newImage?.id ?? null, avatarUrl: null } : {}),
          },
          select: { name: true, email: true, instagramHandle: true, xHandle: true, profileCompleted: true, avatarUrl: true, avatarImageId: true },
        });
        if (oldImage && (image || removeAvatar)) {
          await transaction.imageAsset.delete({ where: { id: oldImage.id } });
        }
        return updated;
      });
    } catch (error) {
      if (newStoragePath) {
        try {
          await deleteStoredImage(newStoragePath, "avatar");
        } catch (cleanupError) {
          console.error("Falha ao remover upload de avatar órfão após erro de banco de dados.", cleanupError);
        }
      }
      throw error;
    }

    if (oldStoragePath && (image || removeAvatar)) {
      try {
        await deleteStoredImage(oldStoragePath, "avatar");
      } catch (error) {
        console.error("Falha ao remover avatar substituído do Supabase Storage.", error);
      }
    }
    return NextResponse.json({ user: profile });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireUser();
    if (user.role !== "USER") {
      return NextResponse.json({ error: "Contas de administrador não podem ser excluídas por este fluxo." }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Confirme sua senha atual para excluir a conta." }, { status: 400 });
    }
    const parsed = deleteAccountSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Informe sua senha atual." }, { status: 400 });

    const account = await db.user.findUnique({
      where: { id: user.id },
      select: { role: true, passwordHash: true, avatarImage: { select: { id: true, storagePath: true } } },
    });
    if (!account || account.role !== "USER") {
      return NextResponse.json({ error: "Conta não disponível para exclusão." }, { status: 403 });
    }
    if (!(await verifyPassword(parsed.data.password, account.passwordHash))) {
      return NextResponse.json({ error: "A senha atual não confere." }, { status: 400 });
    }

    await db.$transaction(async (transaction) => {
      await transaction.user.delete({ where: { id: user.id } });
      if (account.avatarImage) {
        await transaction.imageAsset.delete({ where: { id: account.avatarImage.id } });
      }
    });

    if (account.avatarImage) {
      try {
        await deleteStoredImage(account.avatarImage.storagePath, "avatar");
      } catch (error) {
        console.error("Falha ao remover avatar após exclusão de conta.", error);
      }
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.delete("sorteio_session");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
