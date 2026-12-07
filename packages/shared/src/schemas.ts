import { z } from 'zod';
import {
  AD_CATEGORIES,
  AD_TYPES,
  AYACUCHO_DISTRICTS,
  isValidGoogleMapsUrl,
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

export const googleAuthSchema = z.object({
  credential: z.string().min(20, 'Token de Google inválido'),
  role: z.enum(['client', 'mype']).default('client'),
  district: districtSchema.default('Huamanga'),
});

const instantSchema = z.string().datetime({ offset: true, message: 'Incluye la fecha, hora y zona horaria.' })
  .refine((v) => Number.isFinite(Date.parse(v)), 'Fecha inválida');
const durationDaysSchema = z.coerce.number().int().positive();

export const renewAdSchema = z.object({
  expectedExpiresAt: instantSchema,
  durationDays: durationDaysSchema,
});

const optionalCoord = (min: number, max: number) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce.number().min(min).max(max).optional(),
  );

const optionalMapsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => !v || isValidGoogleMapsUrl(v), {
    message: 'Ingresa un enlace válido de Google Maps (google.com/maps o maps.app.goo.gl).',
  })
  .optional();

const locationFields = {
  locationReference: z.string().trim().max(200, 'La referencia debe tener máximo 200 caracteres').optional(),
  locationLat: optionalCoord(-90, 90),
  locationLng: optionalCoord(-180, 180),
  mapsUrl: optionalMapsUrl,
};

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
  ...locationFields,
  turnstileToken: z.string().optional(),
}).refine((v) => !(v.expiresAt && v.durationDays !== undefined), {
  message: 'Elige una fecha de fin o una duración.', path: ['expiresAt'],
}).refine((v) => (v.locationLat === undefined) === (v.locationLng === undefined), {
  message: 'Latitud y longitud deben enviarse juntas.', path: ['locationLat'],
});

export const updateAdSchema = z.object({
  title: z.string().trim().min(5).max(120).optional(),
  description: z.string().trim().min(15).max(2000).optional(),
  category: z.enum(AD_CATEGORIES).optional(),
  district: districtSchema.optional(),
  pricePen: z.coerce.number().min(0).max(1_000_000).optional(),
  ...locationFields,
  status: z.enum(['active', 'paused']).optional(),
}).refine((v) => (v.locationLat === undefined) === (v.locationLng === undefined), {
  message: 'Latitud y longitud deben enviarse juntas.', path: ['locationLat'],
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
  locationReference: z.string().trim().max(200).optional(),
  turnstileToken: z.string().optional(),
});

export const draftAdSchema = z.object({
  prompt: z.string().trim().min(8, 'Describe brevemente lo que deseas anunciar (mín. 8 caracteres)').max(600),
  preferredType: z.enum(AD_TYPES).optional(),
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

export const createReportSchema = z.object({
  reason: z.enum(['fraud', 'inappropriate', 'duplicate', 'other']),
  details: z.string().trim().max(500).default(''),
}).refine((v) => v.reason !== 'other' || v.details.length >= 3, {
  message: 'Describe brevemente el problema (mínimo 3 caracteres).',
  path: ['details'],
});

export const resolveReportSchema = z.object({
  action: z.enum(['dismiss', 'reject_ad']),
  note: z.string().trim().max(500).optional(),
});
