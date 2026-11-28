export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const MAX_RAFFLE_IMAGE_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type ValidatedImage = {
  mimeType: string;
  data: Uint8Array<ArrayBuffer>;
};

function detectImageMimeType(input: Uint8Array) {
  const data = Buffer.from(input);
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return data.length >= 20 && data.subarray(-8, -4).toString("ascii") === "IEND" ? "image/png" : null;
  }
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9 ? "image/jpeg" : null;
  }
  if (
    data.length >= 16 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP" &&
    data.readUInt32LE(4) + 8 <= data.length
  ) {
    return "image/webp";
  }
  return null;
}

export async function validateImageFile(value: FormDataEntryValue | null, maxBytes: number): Promise<ValidatedImage | null> {
  if (value === null) return null;
  if (typeof value === "string") throw new Error("Envie um arquivo de imagem válido.");
  if (value.size === 0) return null;
  if (value.size > maxBytes) throw new Error(`A imagem deve ter no máximo ${Math.floor(maxBytes / (1024 * 1024))} MB.`);
  if (!ALLOWED_MIME_TYPES.has(value.type)) throw new Error("Use uma imagem PNG, JPG ou WebP.");

  const data = new Uint8Array(await value.arrayBuffer());
  const detectedMimeType = detectImageMimeType(data);
  if (!detectedMimeType || detectedMimeType !== value.type) {
    throw new Error("O conteúdo do arquivo não corresponde a uma imagem PNG, JPG ou WebP válida.");
  }
  return { mimeType: detectedMimeType, data };
}

export function isUploadTooLarge(request: Request, maxBytes: number) {
  const contentLength = Number(request.headers.get("content-length"));
  return Number.isFinite(contentLength) && contentLength > maxBytes + 64 * 1024;
}
