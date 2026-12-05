import {
  AD_CATEGORIES,
  AYACUCHO_DISTRICTS,
  normalizeDistrict,
  type AdCategory,
  type AdDraftDTO,
  type AdType,
  type AyacuchoDistrict,
} from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

export interface ModerationResult {
  approved: boolean;
  verdict: 'approved' | 'rejected' | 'flagged';
  reason: string;
  confidence: number;
}

export interface EnhanceCopyResult {
  improvedTitle: string;
  improvedDescription: string;
  suggestedTags: string[];
  engine: 'workers_ai' | 'local_fallback';
}

const FRAUD_AND_PROHIBITED_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /(gana\s+dinero\s+f[aá]cil|duplica\s+tu\s+dinero|pir[aá]mide|inversi[oó]n\s+garantizada|100%\s+seguro\s+sin\s+riesgo)/i,
    reason: 'Patrón de fraude financiero o esquema piramidal detectado',
  },
  {
    regex: /(deposita\s+antes|yape\s+adelantado\s+obligatorio|clave\s+de\s+tarjeta|cvv|clonaci[oó]n\s+de\s+tarjetas)/i,
    reason: 'Posible estafa o solicitud fraudulenta de pagos/credenciales',
  },
  {
    regex: /(armas\s+de\s+fuego|drogas\s+ilegales|documentos\s+falsos|certificados\s+bamba|estafa)/i,
    reason: 'Contenido prohibido por las políticas de seguridad de AnunciaEdge',
  },
  {
    regex: /(https?:\/\/\S+.*){3,}/i,
    reason: 'Exceso de enlaces externos sospechosos (spam)',
  },
];

function hasRepetitiveSpam(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  if (words.length < 6) return false;

  const counts = new Map<string, number>();
  for (const w of words) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  const maxFreq = Math.max(...counts.values());
  if (maxFreq / words.length >= 0.5 && maxFreq >= 4) {
    return true;
  }

  // Caracteres repetidos excesivamente (ej. "OFERTAAAAAAA!!!!!!!!!")
  if (/(.)\1{7,}/.test(text)) {
    return true;
  }

  return false;
}

/**
 * Moderación de contenido (RF-04, CP-03):
 * Combina reglas rápidas determinísticas + inferencia en Workers AI (`@cf/meta/llama-3.1-8b-instruct`).
 */
export async function moderateAdContent(
  env: Bindings,
  input: { title: string; description: string; category: string; district: string },
): Promise<ModerationResult> {
  const fullText = `${input.title} ${input.description}`;

  for (const rule of FRAUD_AND_PROHIBITED_PATTERNS) {
    if (rule.regex.test(fullText)) {
      return {
        approved: false,
        verdict: 'rejected',
        reason: rule.reason,
        confidence: 0.97,
      };
    }
  }

  if (hasRepetitiveSpam(fullText)) {
    return {
      approved: false,
      verdict: 'rejected',
      reason: 'Texto detectado como spam repetitivo de baja calidad',
      confidence: 0.93,
    };
  }

  if (env.AI && env.AI_MODE === 'cloudflare') {
    try {
      const response = (await env.AI.run('@cf/meta/llama-3.1-8b-instruct' as keyof AiModels, {
        messages: [
          {
            role: 'system',
            content:
              'Eres un moderador estricto para un portal de clasificados locales en Ayacucho, Perú. Responde SOLO con JSON válido: {"approved": boolean, "reason": string, "confidence": number}. Rechaza estafas, spam, contenido ilegal o engañoso.',
          },
          {
            role: 'user',
            content: `Título: ${input.title}\nDescripción: ${input.description}\nCategoría: ${input.category}\nDistrito: ${input.district}`,
          },
        ],
        max_tokens: 150,
      })) as { response?: string };

      if (response?.response) {
        const match = response.response.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            approved?: boolean;
            reason?: string;
            confidence?: number;
          };
            if (typeof parsed.approved !== 'boolean') throw new Error('Veredicto inválido');
            const approved = parsed.approved;
          return {
            approved,
            verdict: approved ? 'approved' : 'rejected',
              reason: typeof parsed.reason === 'string' ? parsed.reason : (approved ? 'Aprobado por Workers AI' : 'Rechazado por Workers AI'),
              confidence: typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
                ? Math.max(0, Math.min(1, parsed.confidence)) : 0.88,
          };
        }
      }
    } catch {
      // En modo remoto la cola volverá a intentar la revisión.
    }
  }

  if (env.AI_MODE === 'cloudflare') throw new Error('Moderación remota pendiente de reintento.');
  return {
    approved: true,
    verdict: 'approved',
    reason: 'Contenido válido conforme a las normas locales de AnunciaEdge',
    confidence: 0.92,
  };
}

/**
 * Mejora de redacción publicitaria (RF-04, `/api/ai/enhance`).
 */
export async function enhanceAdCopy(
  env: Bindings,
  input: {
    type: AdType;
    title: string;
    description: string;
    category?: AdCategory;
    district?: AyacuchoDistrict;
    locationReference?: string;
  },
): Promise<EnhanceCopyResult> {
  const district = input.district ?? 'Huamanga';
  const typeLabel = input.type === 'offer' ? 'oferta local' : 'aviso local';
  const refLine = input.locationReference?.trim()
    ? `\nReferencia del lugar: ${input.locationReference.trim()}`
    : '';

  if (env.AI && env.AI_MODE === 'cloudflare') {
    try {
      const response = (await env.AI.run('@cf/meta/llama-3.1-8b-instruct' as keyof AiModels, {
        messages: [
          {
            role: 'system',
            content:
              'Eres un redactor publicitario experto en avisos y MYPES de Ayacucho, Perú. Mejora el título (máx 90 caracteres) y descripción (clara, atractiva y confiable) en español peruano. Devuelve SOLO JSON: {"improvedTitle": string, "improvedDescription": string, "suggestedTags": string[]}.',
          },
          {
            role: 'user',
            content: `Tipo: ${typeLabel}\nDistrito: ${district}\nCategoría: ${input.category ?? 'General'}${refLine}\nTítulo actual: ${input.title}\nDescripción actual: ${input.description}`,
          },
        ],
        max_tokens: 260,
      })) as { response?: string };

      if (response?.response) {
        const match = response.response.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            improvedTitle?: string;
            improvedDescription?: string;
            suggestedTags?: string[];
          };
          if (parsed.improvedTitle && parsed.improvedDescription) {
            return {
              improvedTitle: parsed.improvedTitle.slice(0, 120),
              improvedDescription: parsed.improvedDescription.slice(0, 2000),
              suggestedTags: Array.isArray(parsed.suggestedTags)
                ? parsed.suggestedTags.slice(0, 5)
                : [district, input.category ?? 'Ayacucho'],
              engine: 'workers_ai',
            };
          }
        }
      }
    } catch {
      // Fallback local
    }
  }

  const cleanTitle = input.title.trim().replace(/\s+/g, ' ');
  const capitalizedTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);
  const improvedTitle = capitalizedTitle.toLowerCase().includes(district.toLowerCase())
    ? capitalizedTitle
    : `${capitalizedTitle} en ${district}`;

  const cta =
    input.type === 'offer'
      ? `Atención rápida y garantizada en ${district}, Ayacucho. Escríbenos por el chat seguro de PubliGo para coordinar.`
      : `Aviso activo en ${district}, Ayacucho. Responde directamente por el chat seguro de PubliGo con tu disponibilidad o consulta.`;

  const refSuffix = input.locationReference?.trim()
    ? ` Punto de referencia: ${input.locationReference.trim()}.`
    : '';

  const improvedDescription = `${input.description.trim().replace(/\.?$/, '.')}${refSuffix} ${cta}`;

  return {
    improvedTitle: improvedTitle.slice(0, 120),
    improvedDescription: improvedDescription.slice(0, 2000),
    suggestedTags: [
      district,
      input.category ?? 'Ayacucho',
      input.type === 'offer' ? 'Oferta' : 'Aviso',
      'TratoDirecto',
    ],
    engine: 'local_fallback',
  };
}

function inferCategoryFromPrompt(text: string): AdCategory {
  const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/(empleo|trabajo|mozo|ayudante|convocatoria|personal|vacante|practicante|cajero|vendedor)/.test(normalized)) {
    return 'Empleos y convocatorias';
  }
  if (/(feria|evento|concierto|taller|charla|campana|festival|inauguracion|campeonato)/.test(normalized)) {
    return 'Eventos y actividades';
  }
  if (/(cuarto|habitacion|minidepa|departamento|alquiler|alquilo|arriendo|local comercial|casa)/.test(normalized)) {
    return 'Alquileres e inmuebles';
  }
  if (/(urgente|emergencia|perdido|extravio|mascota|se busca|comunicado urgente)/.test(normalized)) {
    return 'Avisos urgentes';
  }
  if (/(descuento|oferta|promocion|2x1|liquidacion|rebaja)/.test(normalized)) {
    return 'Promociones y descuentos';
  }
  if (/(comunicado|reunion|asamblea|corte de agua|aviso vecinal|junta)/.test(normalized)) {
    return 'Comunicados y anuncios generales';
  }
  if (/(laptop|pc|computadora|celular|tecnico|gasfitero|electricista|reparacion|mantenimiento)/.test(normalized)) {
    return 'Servicios profesionales y técnicos';
  }
  if (/(menu|comida|almuerzo|delivery|restaurante|puca|pollo|chicharron)/.test(normalized)) {
    return 'Gastronomía y Delivery';
  }
  if (/(clases|tutoria|profesor|academia|tesis|curso)/.test(normalized)) {
    return 'Educación y Clases';
  }
  if (/(mudanza|flete|transporte|camioneta|carga)/.test(normalized)) {
    return 'Transporte y Mudanzas';
  }
  return 'Comunicados y anuncios generales';
}

function inferDistrictFromPrompt(text: string, fallback: AyacuchoDistrict): AyacuchoDistrict {
  const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const d of AYACUCHO_DISTRICTS) {
    const clean = d.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (normalized.includes(clean)) return d;
  }
  if (normalized.includes('unsch') || normalized.includes('nazareno')) return 'Jesús Nazareno';
  if (normalized.includes('san juan')) return 'San Juan Bautista';
  if (normalized.includes('caceres') || normalized.includes('dorregaray')) return 'Andrés Avelino Cáceres';
  return fallback;
}

function inferTypeFromPrompt(text: string, preferred?: AdType): AdType {
  if (preferred) return preferred;
  const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/(busco|necesito|se busca|se necesita|convocatoria|comunicado|aviso|urgente|requiero|solicito|evento|feria)/.test(normalized)) {
    return 'need';
  }
  return 'offer';
}

function inferPriceFromPrompt(text: string): number {
  const match = /(?:s\/\.?\s*|soles\s*)(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s*soles/i.exec(text);
  if (!match) return 0;
  const raw = (match[1] ?? match[2] ?? '0').replace(',', '.');
  const val = Number(raw);
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

function inferDurationFromPrompt(text: string): number {
  const daysMatch = /(\d+)\s*d[ií]as?\b/i.exec(text);
  if (daysMatch) {
    const d = Number(daysMatch[1]);
    if (Number.isFinite(d) && d >= 1 && d <= 90) return d;
  }
  if (/(hoy|ma[ñn]ana|urgente)/i.test(text)) return 3;
  if (/(semana|fin de semana|s[aá]bado|domingo)/i.test(text)) return 7;
  return 15;
}

function inferLocationReferenceFromPrompt(text: string): string {
  const refMatch = /(?:referencia[:\s]+|frente\s+a\s+|cerca\s+(?:a|de)\s+|en\s+el\s+|en\s+la\s+|jr\.?\s+|av\.?\s+)([^,.;\n]{4,70})/i.exec(text);
  if (!refMatch) return '';
  return refMatch[0].replace(/^referencia[:\s]+/i, '').trim().slice(0, 120);
}

/**
 * Genera un borrador estructurado completo de anuncio/aviso con Cloudflare Workers AI (`POST /api/ai/draft`).
 */
export async function generateAdDraft(
  env: Bindings,
  input: { prompt: string; preferredType?: AdType; district?: AyacuchoDistrict },
): Promise<AdDraftDTO> {
  const fallbackDistrict: AyacuchoDistrict = input.district ?? 'Huamanga';
  const fallbackType = inferTypeFromPrompt(input.prompt, input.preferredType);
  const fallbackCategory = inferCategoryFromPrompt(input.prompt);
  const fallbackDist = inferDistrictFromPrompt(input.prompt, fallbackDistrict);
  const fallbackPrice = inferPriceFromPrompt(input.prompt);
  const fallbackDays = inferDurationFromPrompt(input.prompt);
  const fallbackRef = inferLocationReferenceFromPrompt(input.prompt);

  if (env.AI && env.AI_MODE === 'cloudflare') {
    try {
      const response = (await env.AI.run('@cf/meta/llama-3.1-8b-instruct' as keyof AiModels, {
        messages: [
          {
            role: 'system',
            content:
              `Eres el asistente de creación de avisos y ofertas de PubliGo en Ayacucho, Perú. ` +
              `A partir de la idea del usuario devuelve SOLO JSON válido con esta forma exacta: ` +
              `{"type":"offer"|"need","title":string,"description":string,"category":string,"district":string,"pricePen":number,"durationDays":number,"locationReference":string,"suggestedTags":string[]}. ` +
              `Usa "need" para avisos, convocatorias, empleos, urgencias, comunicados o búsquedas; usa "offer" para productos o servicios ofrecidos. ` +
              `Categorías válidas: ${AD_CATEGORIES.join(', ')}. Distritos válidos: ${AYACUCHO_DISTRICTS.join(', ')}. ` +
              `Si no hay precio, usa pricePen: 0. durationDays entre 1 y 30.`,
          },
          {
            role: 'user',
            content: `Idea: ${input.prompt}\nTipo preferido: ${input.preferredType ?? 'auto'}\nDistrito por defecto: ${fallbackDistrict}`,
          },
        ],
        max_tokens: 380,
      })) as { response?: string };

      if (response?.response) {
        const match = response.response.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as Partial<AdDraftDTO> & { district?: string; category?: string };
          const validDistrict = (parsed.district ? normalizeDistrict(parsed.district) : null) ?? fallbackDist;
          const validCategory = AD_CATEGORIES.includes(parsed.category as AdCategory)
            ? (parsed.category as AdCategory)
            : fallbackCategory;
          const validType: AdType =
            parsed.type === 'offer' || parsed.type === 'need' ? parsed.type : fallbackType;
          const validDays =
            typeof parsed.durationDays === 'number' && Number.isFinite(parsed.durationDays)
              ? Math.max(1, Math.min(90, Math.round(parsed.durationDays)))
              : fallbackDays;
          const validPrice =
            typeof parsed.pricePen === 'number' && Number.isFinite(parsed.pricePen) && parsed.pricePen >= 0
              ? parsed.pricePen
              : fallbackPrice;

          if (parsed.title && parsed.description) {
            return {
              type: validType,
              title: String(parsed.title).trim().slice(0, 120),
              description: String(parsed.description).trim().slice(0, 2000),
              category: validCategory,
              district: validDistrict,
              pricePen: validPrice,
              durationDays: validDays,
              locationReference: typeof parsed.locationReference === 'string'
                ? parsed.locationReference.trim().slice(0, 200)
                : fallbackRef,
              suggestedTags: Array.isArray(parsed.suggestedTags)
                ? parsed.suggestedTags.map(String).slice(0, 5)
                : [validDistrict, validCategory],
              engine: 'workers_ai',
            };
          }
        }
      }
    } catch {
      // Fallback local estructurado
    }
  }

  const cleaned = input.prompt.trim().replace(/\s+/g, ' ');
  const firstClause = cleaned.split(/[.\n]/)[0] ?? cleaned;
  const rawTitle = firstClause.charAt(0).toUpperCase() + firstClause.slice(1);
  const title = (
    rawTitle.length > 85 ? `${rawTitle.slice(0, 82).trimEnd()}…` : rawTitle
  ).slice(0, 120);

  const locationPart = fallbackRef ? ` Punto de referencia: ${fallbackRef}.` : '';
  const actionLine =
    fallbackType === 'offer'
      ? `Disponible en ${fallbackDist}, Ayacucho. Escríbenos por PubliGo para coordinar detalles.`
      : `Aviso vigente en ${fallbackDist}, Ayacucho. Si tienes información o disponibilidad, responde directamente por PubliGo.`;

  const description = `${cleaned.replace(/\.?$/, '.')}${locationPart} ${actionLine}`.slice(0, 2000);

  return {
    type: fallbackType,
    title: title.length >= 5 ? title : `${fallbackType === 'offer' ? 'Oferta' : 'Aviso'} en ${fallbackDist}`,
    description: description.length >= 15 ? description : `${description} Consulta por PubliGo.`,
    category: fallbackCategory,
    district: fallbackDist,
    pricePen: fallbackPrice,
    durationDays: fallbackDays,
    locationReference: fallbackRef,
    suggestedTags: [
      fallbackDist,
      fallbackCategory,
      fallbackType === 'offer' ? 'Oferta' : 'Aviso',
      'Ayacucho',
    ],
    engine: 'local_fallback',
  };
}

// =========================================================================
// Embeddings semánticos (Workers AI `@cf/baai/bge-m3` + motor semántico local)
// =========================================================================

const LOCAL_EMBEDDING_DIMS = 64;

/**
 * Grupos conceptuales de español regional (Ayacucho / UNSCH) para emparejamiento
 * semántico determinístico en modo local (`wrangler dev` / Vitest sin red).
 */
const SEMANTIC_CONCEPT_CLUSTERS: string[][] = [
  // 0: Vivienda / Cuartos / UNSCH / Alquiler
  [
    'cuarto', 'cuartos', 'habitacion', 'habitaciones', 'minidepa', 'minidepartamento',
    'departamento', 'depa', 'alquiler', 'alquilo', 'arriendo', 'amoblado', 'vivienda',
    'hospedaje', 'pension', 'residencial', 'bano', 'independiente',
  ],
  // 1: Zona Universitaria UNSCH / Jesús Nazareno
  [
    'unsch', 'universidad', 'universitaria', 'universitario', 'estudiante', 'estudiantes',
    'jesus', 'nazareno', 'ciudad', 'semestre', 'cerca',
  ],
  // 2: Computadoras / Laptops / Reparación técnica
  [
    'pc', 'computadora', 'computadoras', 'laptop', 'laptops', 'notebook', 'arreglar',
    'reparacion', 'reparar', 'mantenimiento', 'formateo', 'ssd', 'tecnico', 'soporte',
    'informatica', 'enciende', 'calienta', 'software', 'hardware',
  ],
  // 3: Gastronomía / Comida / Delivery Ayacucho
  [
    'comida', 'menu', 'almuerzo', 'almuerzos', 'puca', 'picante', 'picanteria',
    'restaurante', 'delivery', 'pollo', 'chicharron', 'criollo', 'cena', 'desayuno',
  ],
  // 4: Servicios del hogar (gasfitería, electricidad, albañilería)
  [
    'gasfitero', 'gasfiteria', 'plomero', 'electricista', 'electricidad', 'carpintero',
    'pintor', 'albanil', 'construccion', 'instalacion', 'fuga', 'agua', 'luz', 'techo',
  ],
  // 5: Clases / Tutorías / Academia
  [
    'clases', 'profesor', 'docente', 'tutoria', 'matematica', 'fisica', 'ingles',
    'tesis', 'asesoria', 'academia', 'reforzamiento', 'preparacion', 'examen',
  ],
  // 6: Transporte / Mudanzas / Fletes
  [
    'mudanza', 'mudanzas', 'flete', 'camioneta', 'camion', 'transporte', 'taxi',
    'carga', 'traslado', 'envio', 'encomienda', 'moto',
  ],
  // 7: Eventos / Fotografía / Video / Sonido
  [
    'evento', 'eventos', 'fotografia', 'fotos', 'video', 'filmacion', 'sonido',
    'dj', 'matrimonio', 'cumpleanos', 'graduacion', 'catering', 'torta',
  ],
  // 8: Salud / Bienestar / Belleza
  [
    'salud', 'medico', 'enfermera', 'odontologo', 'dentista', 'psicologo', 'masaje',
    'terapia', 'peluqueria', 'barberia', 'salon', 'manicure',
  ],
  // 9: Distritos específicos de Ayacucho
  ['huamanga', 'centro', 'plaza', 'ayacucho'],
  ['san', 'juan', 'bautista'],
  ['carmen', 'alto'],
  ['andres', 'avelino', 'caceres', 'dorregaray'],
  // 10: Urgencia / Domicilio / Internet
  ['urgente', 'hoy', 'rapido', 'inmediato', 'domicilio'],
  ['wifi', 'internet', 'fibra', 'optica', 'economico', 'barato'],
];

function tokenizeSpanish(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function hashTokenToBucket(token: string, start: number, span: number): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return start + (Math.abs(h) % span);
}

export function generateLocalSemanticVector(text: string): number[] {
  const vec = new Array<number>(LOCAL_EMBEDDING_DIMS).fill(0);
  const tokens = tokenizeSpanish(text);

  for (const token of tokens) {
    let matchedCluster = false;
    for (let c = 0; c < SEMANTIC_CONCEPT_CLUSTERS.length; c++) {
      if (SEMANTIC_CONCEPT_CLUSTERS[c]!.includes(token)) {
        // Ponderación alta en la dimensión semántica del concepto
        vec[c] = (vec[c] ?? 0) + 2.5;
        matchedCluster = true;
      }
    }
    if (!matchedCluster) {
      const bucket = hashTokenToBucket(token, SEMANTIC_CONCEPT_CLUSTERS.length, LOCAL_EMBEDDING_DIMS - SEMANTIC_CONCEPT_CLUSTERS.length);
      vec[bucket] = (vec[bucket] ?? 0) + 0.35;
    }
  }

  // Normalizar L2 para similitud coseno exacta
  let normSq = 0;
  for (const v of vec) normSq += v * v;
  const norm = Math.sqrt(normSq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export async function generateEmbedding(env: Bindings, text: string): Promise<number[]> {
  if (env.AI && env.AI_MODE === 'cloudflare') {
    try {
      const result = (await env.AI.run('@cf/baai/bge-m3' as keyof AiModels, {
        text: [text],
      })) as { data?: number[][] };
      if (result?.data && Array.isArray(result.data[0]) && result.data[0].length > 0) {
        return result.data[0];
      }
    } catch {
      // Fallback semántico local
    }
  }
  return generateLocalSemanticVector(text);
}
