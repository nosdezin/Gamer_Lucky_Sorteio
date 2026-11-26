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

const safeImageUrl = z.string().url().max(2048).refine((value) => {
  const protocol = new URL(value).protocol;
  return protocol === "https:" || protocol === "http:";
}, "Use uma URL HTTP ou HTTPS.");

export const raffleSchema = z.object({
  title: z.string().trim().min(3).max(100),
  description: z.string().trim().min(10).max(3000),
  prize: z.string().trim().min(2).max(160),
  imageUrl: z.union([z.literal(""), safeImageUrl]).optional(),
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
