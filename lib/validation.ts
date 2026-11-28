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

const optionalPhoneSchema = z.string().trim().max(24).refine(
  (value) => value === "" || /^\+?[0-9\s().-]{7,20}$/.test(value),
  "Informe um telefone válido.",
).transform((value) => value || null);

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: optionalPhoneSchema,
});

export const raffleSchema = z.object({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(10).max(3000),
  prize: z.string().trim().min(2).max(160),
  platform: z.enum(["STEAM", "EPIC"]),
  priceCents: z.number().int().min(0).max(100_000_000),
  entryLimit: z.number().int().min(2).max(500),
});

export const entrySchema = z.object({
  number: z.number().int().min(1).max(500),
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
