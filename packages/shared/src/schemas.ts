import { z } from 'zod';
import {
  AD_CATEGORIES,
  AD_TYPES,
  AYACUCHO_DISTRICTS,
  normalizeDistrict,
} from './constants.js';

const districtSchema = z
  .string()
  .min(2)
  .transform((val, ctx) => {
    const normalized = normalizeDistrict(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Distrito no válido. Opciones: ${AYACUCHO_DISTRICTS.join(', ')}`,
      });
      return z.NEVER;
    }
    return normalized;
  });

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(80),
  email: z.string().trim().email('Correo electrónico inválido').toLowerCase(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(128),
  role: z.enum(['client', 'mype']).default('client'),
  district: districtSchema,
  turnstileToken: z.string().min(1, 'Token de Turnstile requerido'),
});

export const updateProfileSchema = registerSchema.pick({ name: true, district: true });

export const loginSchema = z.object({
  email: z.string().trim().email('Correo electrónico inválido').toLowerCase(),
  password: z.string().min(1, 'Contraseña requerida'),
  turnstileToken: z.string().optional(),
});

const instantSchema = z.string().datetime({ offset: true, message: 'Incluye la fecha, hora y zona horaria.' })
  .refine((v) => Number.isFinite(Date.parse(v)), 'Fecha inválida');
const durationDaysSchema = z.coerce.number().int().positive();

export const renewAdSchema = z.object({
  expectedExpiresAt: instantSchema,
  durationDays: durationDaysSchema,
});

export const createAdSchema = z.object({
  type: z.enum(AD_TYPES),
  title: z.string().trim().min(5, 'El título debe tener al menos 5 caracteres').max(120),
  description: z.string().trim().min(15, 'La descripción debe tener al menos 15 caracteres').max(2000),
  category: z.enum(AD_CATEGORIES),
  district: districtSchema,
  pricePen: z.coerce.number().min(0, 'El precio no puede ser negativo').max(1_000_000).default(0),
  startsAt: instantSchema.optional(),
  expiresAt: instantSchema.optional(),
  durationDays: durationDaysSchema.optional(),
  turnstileToken: z.string().optional(),
}).refine((v) => !(v.expiresAt && v.durationDays !== undefined), {
  message: 'Elige una fecha de fin o una duración.', path: ['expiresAt'],
});

export const updateAdSchema = z.object({
  title: z.string().trim().min(5).max(120).optional(),
  description: z.string().trim().min(15).max(2000).optional(),
  category: z.enum(AD_CATEGORIES).optional(),
  district: districtSchema.optional(),
  pricePen: z.coerce.number().min(0).max(1_000_000).optional(),
  status: z.enum(['active', 'paused']).optional(),
});

export const listAdsQuerySchema = z.object({
  type: z.enum(AD_TYPES).optional(),
  category: z.enum(AD_CATEGORIES).optional(),
  district: districtSchema.optional(),
  featured: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === 'true' || v === '1' ? true : undefined)),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const semanticSearchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Consulta demasiado corta').max(300),
  type: z.enum(AD_TYPES).optional(),
  district: districtSchema.optional(),
  category: z.enum(AD_CATEGORIES).optional(),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export const enhanceAdSchema = z.object({
  type: z.enum(AD_TYPES),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(2000),
  category: z.enum(AD_CATEGORIES).optional(),
  district: districtSchema.optional(),
  turnstileToken: z.string().optional(),
});

export const createCampaignSchema = z.object({
  adId: z.string().min(1),
  daysDuration: z.union([z.literal(3), z.literal(7), z.literal(15)]),
});

export const campaignWebhookSchema = z.object({
  paymentReference: z.string().min(3),
  status: z.enum(['paid', 'failed']),
  amountPen: z.number().positive(),
});

export const analyticsEventSchema = z.object({
  adId: z.string().min(1),
  eventType: z.enum(['impression', 'click', 'contact']),
  district: z.string().optional(),
});

export const moderationReviewSchema = z.object({
  revision: z.number().int().positive(),
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(3).max(500).optional(),
});

export const chatMessageSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});
