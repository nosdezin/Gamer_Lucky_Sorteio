import { z } from "zod";

const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(12).max(128);

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const requestPasswordResetSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/),
  password: passwordSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128),
});

const instagramSchema = z.string().trim().max(30).transform((value) => value.startsWith("@") ? value.slice(1) : value).refine(
  (value) => value === "" || /^[A-Za-z0-9._]{1,30}$/.test(value),
  "Informe um @ do Instagram válido.",
).transform((value) => value ? `@${value}` : null);

const xSchema = z.string().trim().max(16).transform((value) => value.startsWith("@") ? value.slice(1) : value).refine(
  (value) => value === "" || /^[A-Za-z0-9_]{1,15}$/.test(value),
  "Informe um @ do X válido.",
).transform((value) => value ? `@${value}` : null);

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  instagramHandle: instagramSchema,
  xHandle: xSchema,
}).superRefine((value, context) => {
  if (!value.instagramHandle && !value.xHandle) {
    context.addIssue({ code: "custom", path: ["instagramHandle"], message: "Preencha pelo menos Instagram ou X." });
  }
});

const rafflePlatformSchema = z.enum([
  "STEAM",
  "EPIC",
  "GOG",
  "XBOX",
  "PLAYSTATION",
  "NINTENDO",
  "EA_APP",
  "UBISOFT_CONNECT",
  "BATTLE_NET",
  "ITCH_IO",
  "OTHER",
]);

export const raffleSchema = z.object({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(10).max(3000),
  prize: z.string().trim().min(2).max(160),
  platform: rafflePlatformSchema.optional(),
  platforms: z.array(rafflePlatformSchema).min(1).max(10).optional(),
  endsAt: z.string().datetime().nullable().optional(),
  priceCents: z.number().int().min(0).max(100_000_000),
  entryLimit: z.number().int().min(2).max(500),
}).superRefine((value, context) => {
  if (!value.platforms?.length && !value.platform) {
    context.addIssue({ code: "custom", path: ["platforms"], message: "Selecione ao menos uma plataforma." });
  }
  if (value.platforms && new Set(value.platforms).size !== value.platforms.length) {
    context.addIssue({ code: "custom", path: ["platforms"], message: "Remova plataformas repetidas." });
  }
}).transform((value) => {
  const platforms = value.platforms ?? [value.platform ?? "STEAM"];
  const endsAt = value.endsAt ? new Date(value.endsAt) : null;
  return { ...value, platform: platforms[0], platforms, endsAt };
});

const entryNumberSchema = z.number().int().min(1).max(500);
export const entrySchema = z.union([
  z.object({ number: entryNumberSchema }).transform(({ number }) => ({ numbers: [number] })),
  z.object({ numbers: z.array(entryNumberSchema).min(1).max(500) }),
]).superRefine(({ numbers }, context) => {
  if (new Set(numbers).size !== numbers.length) {
    context.addIssue({ code: "custom", path: ["numbers"], message: "Remova números repetidos." });
  }
});

export const drawSchema = z.object({
  mode: z.enum(["random", "fixed"]),
  number: z.number().int().min(1).max(500).optional(),
}).superRefine((value, context) => {
  if (value.mode === "fixed" && value.number === undefined) {
    context.addIssue({ code: "custom", path: ["number"], message: "Informe o número sorteado." });
  }
});

export { emailSchema, passwordSchema };
