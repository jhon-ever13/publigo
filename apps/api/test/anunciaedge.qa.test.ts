import { applyD1Migrations, env, SELF } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { calculateCtr, normalizeDistrict, type AdDTO, type AdQueueEvent, type UserDTO } from '@anunciaedge/shared';
import type { Bindings } from '../src/env.js';
import { resetRateLimitsForTests } from '../src/middleware/rateLimit.js';
import { resetLocalMetricsForTests } from '../src/services/metrics.js';
import { signHmacHex } from '../src/services/crypto.js';
import { issueJwt } from '../src/middleware/auth.js';
import { effectiveAdStatus, runAdLifecycle } from '../src/services/adLifecycle.js';
import { processAdModerationAndMatch } from '../src/queues/adModerationConsumer.js';
import { expireCampaignInD1 } from '../src/workflows/CampaignLifecycleWorkflow.js';
import { verifyGoogleIdToken } from '../src/services/googleAuth.js';

const testEnv = env as Bindings & { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] };

async function registerUser(opts: {
  name: string;
  email: string;
  role?: 'client' | 'mype';
  district?: string;
  turnstileToken?: string;
}) {
  return SELF.fetch('https://api.anunciaedge.local/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: opts.name,
      email: opts.email,
      password: 'PasswordSegura123!',
      role: opts.role ?? 'mype',
      district: opts.district ?? 'Huamanga',
      turnstileToken: opts.turnstileToken ?? 'test-turnstile-ok',
    }),
  });
}

describe('AnunciaEdge — Pruebas Unitarias y Matriz Crítica QA (CP-01..CP-08)', () => {
  beforeAll(async () => {
    await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
  });

  beforeEach(() => {
    resetRateLimitsForTests();
    resetLocalMetricsForTests();
  });

  it('Unitarias: normalización de distritos de Ayacucho y cálculo de CTR', () => {
    expect(normalizeDistrict('jesus nazareno')).toBe('Jesús Nazareno');
    expect(normalizeDistrict('  andres   avelino caceres ')).toBe('Andrés Avelino Cáceres');
    expect(normalizeDistrict('Huamanga')).toBe('Huamanga');
    expect(normalizeDistrict('Distrito Inexistente')).toBeNull();

    expect(calculateCtr(500, 50)).toBe(10);
    expect(calculateCtr(0, 0)).toBe(0);
  });

  it('Usa el intervalo cerrado al inicio y abierto al fin, aun si el cron está retrasado', () => {
    const window = { status: 'pending', moderation_status: 'approved',
      starts_at: '2026-12-04T05:00:00.000Z', expires_at: '2026-12-04T06:00:00.000Z' } as const;
    expect(effectiveAdStatus(window, '2026-12-04T04:59:59.999Z')).toBe('scheduled');
    expect(effectiveAdStatus(window, window.starts_at)).toBe('active');
    expect(effectiveAdStatus(window, window.expires_at)).toBe('expired');
    expect(effectiveAdStatus({ ...window, status: 'paused' }, window.starts_at)).toBe('paused');
  });

  it('Programa en hora peruana, retira el aviso entre ejecuciones del cron y renueva una sola vez', async () => {
    const account = await registerUser({ name: 'Cultura Local', email: 'cultura-qa@ayacucho.pe' });
    const { token, user } = await account.json() as { token: string; user: UserDTO };
    const base = 'https://api.anunciaedge.local/api/ads';
    const change = (url: string, body: object, method = 'POST') => SELF.fetch(url, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const fields = { type: 'offer', title: 'Encuentro cultural Huamanga', description: 'Encuentro de narradores de la región.',
      category: 'Eventos y actividades', district: 'Huamanga', pricePen: 0 } as const;
    const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const start = date + 'T10:00:00-05:00';
    expect((await change(base, { ...fields, startsAt: start, expiresAt: start })).status).toBe(400);
    expect((await change(base, { ...fields, startsAt: date + 'T10:00:00', durationDays: 3 })).status).toBe(400);
    const created = await change(base, { ...fields, startsAt: start, durationDays: 3 });
    expect(created.status).toBe(201);
    expect(Date.parse(created.headers.get('X-Server-Time')!)).toBeGreaterThan(0);
    const { ad } = await created.json() as { ad: AdDTO };
    expect(ad.startsAt).toBe(date + 'T15:00:00.000Z');
    expect(Date.parse(ad.expiresAt) - Date.parse(ad.startsAt)).toBe(3 * 86400000);
    const url = base + '/' + ad.id;
    const other = await registerUser({ name: 'Otra cuenta', email: 'otro-cultura-qa@ayacucho.pe' });
    const { token: otherToken } = await other.json() as { token: string };
    expect((await SELF.fetch(url + '/history', { headers: { Authorization: `Bearer ${otherToken}` } })).status).toBe(403);
    const event = { ...fields, adId: ad.id, userId: user.id };
    expect((await processAdModerationAndMatch(testEnv, event)).status).toBe('scheduled');
    expect((await SELF.fetch(url)).status).toBe(404);
    const list = async () => (await (await SELF.fetch(base + '?q=Encuentro%20cultural')).json()) as {
      items: AdDTO[]; pagination: { total: number };
    };
    expect((await list()).pagination.total).toBe(0);

    const past = new Date(Date.now() - 86400000).toISOString();
    await testEnv.DB.prepare('UPDATE ads SET starts_at=? WHERE id=?').bind(past, ad.id).run();
    expect((await list()).items.map(item => item.id)).toContain(ad.id);
    await runAdLifecycle(testEnv);
    expect(await testEnv.DB.prepare('SELECT status FROM ads WHERE id=?').bind(ad.id).first('status')).toBe('active');
    expect((await change(url, { status: 'paused' }, 'PATCH')).status).toBe(200);
    expect((await processAdModerationAndMatch(testEnv, event)).status).toBe('paused');
    expect((await SELF.fetch(url)).status).toBe(404);
    expect((await change(url, { status: 'active' }, 'PATCH')).status).toBe(200);
    expect((await change(url, { title: 'Encuentro cultural actualizado' }, 'PATCH')).status).toBe(200);
    expect((await processAdModerationAndMatch(testEnv, event)).status).toBe('pending');
    expect((await SELF.fetch(url)).status).toBe(404);
    expect((await processAdModerationAndMatch(testEnv, { ...event, revision: 2 })).status).toBe('active');
    expect((await SELF.fetch(url)).status).toBe(200);

    const end = new Date(Date.now() - 1000).toISOString();
    await testEnv.DB.prepare('UPDATE ads SET expires_at=? WHERE id=?').bind(end, ad.id).run();
    expect((await SELF.fetch(url)).status).toBe(404);
    expect((await list()).pagination.total).toBe(0);
    const search = 'https://api.anunciaedge.local/api/search/semantic?q=Encuentro&district=Huamanga';
    const semantic = await (await SELF.fetch(search)).json() as { items: AdDTO[] };
    expect(semantic.items.map(item => item.id)).not.toContain(ad.id);
    expect((await SELF.fetch(base + '?district=Desconocido')).status).toBe(400);
    await runAdLifecycle(testEnv);
    await runAdLifecycle(testEnv);
    expect(await testEnv.DB.prepare('SELECT status FROM ads WHERE id=?').bind(ad.id).first('status')).toBe('expired');
    const renew = () => change(url + '/renew', { expectedExpiresAt: end, durationDays: 7 });
    const denied = await SELF.fetch(url + '/renew', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ expectedExpiresAt: end, durationDays: 7 }),
    });
    expect(denied.status).toBe(403);
    const results = await Promise.all([renew(), renew()]);
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    expect((await SELF.fetch(url)).status).toBe(200);
    expect((await SELF.fetch(url + '/history')).status).toBe(401);
    const history = await SELF.fetch(url + '/history', { headers: { Authorization: `Bearer ${token}` } });
    const { items } = await history.json() as { items: { eventType: string; previousExpiresAt: string | null }[] };
    expect(items.filter(item => item.eventType === 'expired')).toHaveLength(1);
    expect(items.filter(item => item.eventType === 'renewed' && item.previousExpiresAt === end)).toHaveLength(1);
    expect(items.map(item => item.eventType)).toEqual(expect.arrayContaining(['created', 'approved', 'paused', 'edited']));
    expect((await change('https://api.anunciaedge.local/api/orders/close/' + ad.id, { sold: false })).status).toBe(200);
    expect((await renew()).status).toBe(409);
  });

  it('Conserva en privado una publicación cuya moderación llega después del vencimiento', async () => {
    const source = 'https://api.anunciaedge.local/api/ads';
    const account = await registerUser({ name: 'Colectivo Local', email: 'caducado-qa@ayacucho.pe' });
    const { token, user } = await account.json() as { token: string; user: UserDTO };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const fields = { type: 'need', title: 'Comunicado del barrio', description: 'Convocamos a la reunión de vecinos.',
      district: 'Carmen Alto', category: 'Comunicados y anuncios generales' } as const;
    const created = await SELF.fetch(source, { method: 'POST', headers, body: JSON.stringify(fields) });
    const { ad } = await created.json() as { ad: AdDTO };
    const start = new Date(Date.now() - 86400000).toISOString();
    const end = new Date(Date.now() - 1000).toISOString();
    await testEnv.DB.prepare('UPDATE ads SET starts_at=?, expires_at=? WHERE id=?').bind(start, end, ad.id).run();
    const outcome = await processAdModerationAndMatch(testEnv, { ...fields, adId: ad.id, userId: user.id, pricePen: 0 });
    expect(outcome.status).toBe('expired');
    await runAdLifecycle(testEnv);
    const url = source + '/' + ad.id;
    expect((await SELF.fetch(url)).status).toBe(404);
    const owner = await (await SELF.fetch(url, { headers })).json() as { ad: AdDTO };
    expect(owner.ad).toMatchObject({ status: 'expired', moderationStatus: 'pending' });
    expect((await SELF.fetch(url + '/renew', { method: 'POST', headers,
      body: JSON.stringify({ expectedExpiresAt: end, durationDays: 7 }) })).status).toBe(409);
  });

  it('Guarda el nombre y distrito del perfil autenticado y conserva los datos de la cuenta', async () => {
    const registration = await registerUser({ name: 'Tienda Local', email: 'perfil@ayacucho.pe' });
    expect(registration.status).toBe(201);
    const original = (await registration.json()) as { user: UserDTO; token: string };
    const url = 'https://api.anunciaedge.local/api/auth/me';
    const patch = (body: object, token?: string) => SELF.fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const changes = { name: ' Taller Ayacucho ', district: 'jesus nazareno' };
    expect((await patch(changes)).status).toBe(401);
    expect((await patch({ ...changes, district: 'Distrito inexistente' }, original.token)).status).toBe(400);

    const response = await patch({ ...changes, role: 'admin' }, original.token);
    expect(response.status).toBe(200);
    const updated = (await response.json()) as { user: UserDTO; token: string };
    expect(updated.user).toEqual({ ...original.user, name: 'Taller Ayacucho', district: 'Jesús Nazareno' });

    const reloaded = await SELF.fetch(url, { headers: { Authorization: `Bearer ${updated.token}` } });
    expect(reloaded.status).toBe(200);
    expect(await reloaded.json()).toEqual({ user: updated.user });
  });

  it('CP-01 (RF-01 / RNF-04): Registro sin token válido de Turnstile devuelve 403 y no escribe en D1', async () => {
    const email = 'bot-bloqueado@ayacucho.pe';

    const resInvalid = await registerUser({
      name: 'Bot Spam',
      email,
      turnstileToken: 'invalid-token',
    });
    expect(resInvalid.status).toBe(403);

    const resMissing = await SELF.fetch('https://api.anunciaedge.local/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bot Sin Token',
        email,
        password: 'PasswordSegura123!',
        role: 'client',
        district: 'Huamanga',
      }),
    });
    expect(resMissing.status).toBe(403);

    const row = await testEnv.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first();
    expect(row).toBeNull();
  });

  it('CP-02 (RF-02 / RF-03): Publicación de oferta con 3 fotos JPG en Huamanga guarda en R2 y D1 pending', async () => {
    const reg = await registerUser({
      name: 'TecniHuamanga MYPE',
      email: 'cp02-mype@ayacucho.pe',
      role: 'mype',
      district: 'Huamanga',
    });
    expect(reg.status).toBe(201);
    const { token } = (await reg.json()) as { token: string };

    const formData = new FormData();
    formData.append('type', 'offer');
    formData.append('title', 'Reparación de laptops y cambio de SSD en Huamanga');
    formData.append(
      'description',
      'Servicio técnico garantizado a domicilio para estudiantes y oficinas en el centro de Huamanga.',
    );
    formData.append('category', 'Tecnología y Reparaciones');
    formData.append('district', 'Huamanga');
    formData.append('pricePen', '75');
    formData.append('turnstileToken', 'test-turnstile-ok');

    for (let i = 1; i <= 3; i++) {
      const fakeJpg = new File([new Uint8Array([0xff, 0xd8, 0xff, i])], `foto-${i}.jpg`, {
        type: 'image/jpeg',
      });
      formData.append('images', fakeJpg);
    }

    const res = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    expect(res.status).toBe(201);

    const body = (await res.json()) as {
      ad: { id: string; status: string; mediaKeys: string[]; mediaUrls: string[] };
      queued: boolean;
    };

    expect(body.queued).toBe(true);
    expect(body.ad.status).toBe('pending');
    expect(body.ad.mediaKeys).toHaveLength(3);

    // Las imágenes pendientes solo están disponibles para quien administra el aviso.
    for (const key of body.ad.mediaKeys) {
      const obj = await testEnv.MEDIA_BUCKET.get(key);
      expect(obj).not.toBeNull();
    }

    const mediaUrl = `https://api.anunciaedge.local${body.ad.mediaUrls[0]}`;
    expect((await SELF.fetch(mediaUrl)).status).toBe(404);
    const mediaRes = await SELF.fetch(mediaUrl, { headers: { Authorization: `Bearer ${token}` } });
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('Cache-Control')).toContain('no-store');
  });

  it('CP-03 (RF-04 / RNF-02): Texto fraudulento/spam es rechazado por consumidor IA y escalado a consola Admin Zero Trust', async () => {
    const reg = await registerUser({
      name: 'Cuenta Sospechosa',
      email: 'cp03-spam@ayacucho.pe',
      role: 'client',
    });
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    const createRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'offer',
        title: 'Gana dinero fácil y duplica tu dinero hoy',
        description:
          'Inversión garantizada 100% seguro sin riesgo, deposita antes por yape adelantado obligatorio.',
        category: 'Otros',
        district: 'Huamanga',
        pricePen: 100,
      }),
    });
    expect(createRes.status).toBe(201);
    const { ad } = (await createRes.json()) as { ad: { id: string } };

    const outcome = await processAdModerationAndMatch(testEnv, {
      adId: ad.id,
      userId: user.id,
      type: 'offer',
      title: 'Gana dinero fácil y duplica tu dinero hoy',
      description:
        'Inversión garantizada 100% seguro sin riesgo, deposita antes por yape adelantado obligatorio.',
      category: 'Otros',
      district: 'Huamanga',
      pricePen: 100,
    });

    expect(outcome.status).toBe('rejected');

    const dbAd = await testEnv.DB.prepare('SELECT status FROM ads WHERE id = ?')
      .bind(ad.id)
      .first<{ status: string }>();
    expect(dbAd?.status).toBe('rejected');

    // Sin Zero Trust / admin, /api/admin/moderation debe devolver 403
    const denied = await SELF.fetch('https://api.anunciaedge.local/api/admin/moderation', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(denied.status).toBe(403);

    // Un moderador autenticado puede revisar el aviso en el entorno local.
    const moderator = await issueJwt({ id: user.id, email: 'qa@local.pe', name: 'Moderación', role: 'admin', district: 'Huamanga' }, testEnv);
    const adminRes = await SELF.fetch('https://api.anunciaedge.local/api/admin/moderation?verdict=rejected', {
      headers: { Authorization: `Bearer ${moderator}` },
    });
    expect(adminRes.status).toBe(200);
    const { logs } = (await adminRes.json()) as { logs: Array<{ adId: string; verdict: string }> };
    expect(logs.some((l) => l.adId === ad.id && l.verdict === 'rejected')).toBe(true);
  });

  it('CP-04 (RF-05 / RF-06): Match semántico UNSCH / Jesús Nazareno supera umbral 0.75 y dispara alerta', async () => {
    const landlordReg = await registerUser({
      name: 'Residencial Nazareno',
      email: 'cp04-mype@ayacucho.pe',
      role: 'mype',
      district: 'Jesús Nazareno',
    });
    const landlord = (await landlordReg.json()) as { token: string; user: { id: string } };

    const studentReg = await registerUser({
      name: 'Estudiante UNSCH',
      email: 'cp04-cli@unsch.edu.pe',
      role: 'client',
      district: 'Jesús Nazareno',
    });
    const student = (await studentReg.json()) as { token: string; user: { id: string } };

    // 1. Crear y aprobar oferta: "Minidepa amoblado Jesús Nazareno"
    const offerPayload = {
      type: 'offer' as const,
      title: 'Minidepa amoblado Jesús Nazareno cerca a la UNSCH',
      description:
        'Alquiler de habitación y minidepartamento amoblado con internet wifi y baño propio para estudiantes universitarios.',
      category: 'Vivienda y Cuartos' as const,
      district: 'Jesús Nazareno' as const,
      pricePen: 420,
    };

    const offerRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${landlord.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(offerPayload),
    });
    const { ad: offerAd } = (await offerRes.json()) as { ad: { id: string } };

    await processAdModerationAndMatch(testEnv, {
      ...offerPayload,
      adId: offerAd.id,
      userId: landlord.user.id,
    } satisfies AdQueueEvent);

    // 2. Cliente publica necesidad: "Busco cuarto cerca a UNSCH"
    const needPayload = {
      type: 'need' as const,
      title: 'Busco cuarto cerca a UNSCH',
      description:
        'Estudiante busca habitación o minidepa económico con wifi en Jesús Nazareno para este semestre.',
      category: 'Vivienda y Cuartos' as const,
      district: 'Jesús Nazareno' as const,
      pricePen: 400,
    };

    const needRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${student.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(needPayload),
    });
    const { ad: needAd } = (await needRes.json()) as { ad: { id: string } };

    const outcome = await processAdModerationAndMatch(testEnv, {
      ...needPayload,
      adId: needAd.id,
      userId: student.user.id,
    } satisfies AdQueueEvent);

    expect(outcome.status).toBe('active');
    expect(outcome.matchesFound).toBeGreaterThanOrEqual(1);

    // Verificar persistencia del match en D1 con score >= 0.75
    const matchesRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/ads/${needAd.id}/matches`,
    );
    expect(matchesRes.status).toBe(200);
    const { matches } = (await matchesRes.json()) as {
      matches: Array<{ matchedAdId: string; score: number }>;
    };
    const found = matches.find((m) => m.matchedAdId === offerAd.id);
    expect(found).toBeDefined();
    expect(found!.score).toBeGreaterThanOrEqual(0.75);

    // Verificar alerta recibida en el Durable Object `UserAlertHub` del estudiante
    const alertsRes = await SELF.fetch('https://api.anunciaedge.local/api/alerts', {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    expect(alertsRes.status).toBe(200);
    const { alerts } = (await alertsRes.json()) as {
      alerts: Array<{ matchedAdId: string; score: number }>;
    };
    expect(alerts.some((a) => a.matchedAdId === offerAd.id && a.score >= 0.75)).toBe(true);

    // Verificar endpoint de búsqueda semántica híbrida `/api/search/semantic`
    const searchRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/search/semantic?q=${encodeURIComponent('cuarto cerca a la UNSCH')}&type=offer&district=${encodeURIComponent('Jesús Nazareno')}`,
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as { items: Array<{ id: string }> };
    expect(searchJson.items.some((i) => i.id === offerAd.id)).toBe(true);
  });

  it('CP-05 (RF-07 / RNF-05): Sala Durable Object conserva 20 mensajes en orden exacto en SQLite tras reconexión', async () => {
    const u1 = (await (
      await registerUser({ name: 'Vendedor MYPE', email: 'cp05-u1@ayacucho.pe', role: 'mype' })
    ).json()) as { token: string; user: { id: string } };
    const u2 = (await (
      await registerUser({ name: 'Comprador UNSCH', email: 'cp05-u2@ayacucho.pe', role: 'client' })
    ).json()) as { token: string; user: { id: string } };

    const adRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'offer',
        title: 'Servicio de mudanza rápida en Carmen Alto',
        description: 'Camioneta disponible para mudanzas universitarias y de departamentos.',
        category: 'Transporte y Mudanzas',
        district: 'Carmen Alto',
        pricePen: 90,
      }),
    });
    const { ad } = (await adRes.json()) as { ad: { id: string } };

    await testEnv.DB.prepare("UPDATE ads SET status='active', moderation_status='approved' WHERE id=?").bind(ad.id).run();
    const wsRes1 = await SELF.fetch(
      `https://api.anunciaedge.local/api/chat/${ad.id}/ws?token=${encodeURIComponent(u1.token)}`,
      { headers: { Upgrade: 'websocket' } },
    );
    const wsRes2 = await SELF.fetch(
      `https://api.anunciaedge.local/api/chat/${ad.id}/ws?token=${encodeURIComponent(u2.token)}`,
      { headers: { Upgrade: 'websocket' } },
    );

    expect(wsRes1.status).toBe(101);
    expect(wsRes2.status).toBe(101);

    const ws1 = wsRes1.webSocket!;
    const ws2 = wsRes2.webSocket!;
    ws1.accept();
    ws2.accept();

    const receivedByWs2: string[] = [];
    const donePromise = new Promise<void>((resolve) => {
      ws2.addEventListener('message', (evt) => {
        const parsed = JSON.parse(String(evt.data)) as {
          type: string;
          message?: { body: string };
        };
        if (parsed.type === 'message' && parsed.message) {
          receivedByWs2.push(parsed.message.body);
          if (receivedByWs2.length >= 20) resolve();
        }
      });
    });

    // Enviar 20 mensajes intercalados entre ambos usuarios
    for (let i = 1; i <= 20; i++) {
      const sender = i % 2 === 1 ? ws1 : ws2;
      sender.send(JSON.stringify({ body: `Mensaje #${i}` }));
    }

    await donePromise;
    ws1.close();
    ws2.close();

    // Reconectar y consultar historial SQLite persistido en el Durable Object
    const historyRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/chat/${ad.id}/history`,
      { headers: { Authorization: `Bearer ${u1.token}` } },
    );
    expect(historyRes.status).toBe(200);
    const { messages } = (await historyRes.json()) as { messages: Array<{ body: string }> };
    expect(messages).toHaveLength(20);
    expect(messages.map((m) => m.body)).toEqual(receivedByWs2);
  });

  it('CP-06 (RF-09 / RNF-02): Campaña destacada de 3 días activa is_featured=1 tras webhook HMAC y revierte a 0 al expirar', async () => {
    const reg = await registerUser({
      name: 'Restaurante Ayacucho',
      email: 'cp06-mype@ayacucho.pe',
      role: 'mype',
      district: 'San Juan Bautista',
    });
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    const adPayload = {
      type: 'offer' as const,
      title: 'Puca picante y chicharrón los domingos',
      description: 'Tradicional picantería en San Juan Bautista con delivery a todo Ayacucho.',
      category: 'Gastronomía y Delivery' as const,
      district: 'San Juan Bautista' as const,
      pricePen: 22,
    };
    const adRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(adPayload),
    });
    const { ad } = (await adRes.json()) as { ad: { id: string } };
    await processAdModerationAndMatch(testEnv, { ...adPayload, adId: ad.id, userId: user.id });

    // 1. Crear campaña de 3 días (con sleep abreviado en entorno test)
    const cmpRes = await SELF.fetch('https://api.anunciaedge.local/api/campaigns', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Test-Sleep': '1 second',
      },
      body: JSON.stringify({ adId: ad.id, daysDuration: 3 }),
    });
    expect(cmpRes.status).toBe(201);
    const { campaign } = (await cmpRes.json()) as {
      campaign: { id: string; amountPen: number; paymentStatus: string };
    };
    expect(campaign.paymentStatus).toBe('pending');

    // 2. Confirmar pago con webhook firmado HMAC-SHA256
    const webhookBody = JSON.stringify({
      paymentReference: 'YAPE-CP06-001',
      status: 'paid',
      amountPen: campaign.amountPen,
    });
    const sig = await signHmacHex(webhookBody, testEnv.WEBHOOK_SECRET!);

    const whRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/campaigns/${campaign.id}/webhook`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': sig,
        },
        body: webhookBody,
      },
    );
    expect(whRes.status).toBe(200);

    const activeRow = await testEnv.DB.prepare('SELECT is_featured FROM ads WHERE id = ?')
      .bind(ad.id)
      .first<{ is_featured: number }>();
    expect(activeRow?.is_featured).toBe(1);

    // 3. Verificar expiración idempotente tras `step.sleep`
    await expireCampaignInD1(testEnv, { campaignId: campaign.id, adId: ad.id });

    const expiredRow = await testEnv.DB.prepare('SELECT is_featured FROM ads WHERE id = ?')
      .bind(ad.id)
      .first<{ is_featured: number }>();
    expect(expiredRow?.is_featured).toBe(0);
  });

  it('CP-07 (RF-10 / RNF-01): 500 impresiones + 50 clics sin degradar la lectura del catálogo en D1 (< 150ms)', async () => {
    const reg = await registerUser({
      name: 'Tienda Centro',
      email: 'cp07-mype@ayacucho.pe',
      role: 'mype',
      district: 'Huamanga',
    });
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    const adPayload = {
      type: 'offer' as const,
      title: 'Impresiones y anillados frente a la UNSCH',
      description: 'Copias, ploteos de planos y empastado de tesis en Huamanga.',
      category: 'Educación y Clases' as const,
      district: 'Huamanga' as const,
      pricePen: 15,
    };
    const adRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(adPayload),
    });
    const { ad } = (await adRes.json()) as { ad: { id: string } };
    await processAdModerationAndMatch(testEnv, { ...adPayload, adId: ad.id, userId: user.id });

    // Disparar 500 impresiones y 50 clics en lotes concurrentes consumiendo cada body (buena práctica en workerd)
    const sendBatch = async (eventType: 'impression' | 'click', total: number) => {
      const batchSize = 25;
      for (let offset = 0; offset < total; offset += batchSize) {
        const count = Math.min(batchSize, total - offset);
        const batch = Array.from({ length: count }, async () => {
          const res = await SELF.fetch('https://api.anunciaedge.local/api/analytics/event', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ adId: ad.id, eventType, district: 'Huamanga' }),
          });
          await res.text();
          return res.status;
        });
        const statuses = await Promise.all(batch);
        expect(statuses.every((s) => s === 202)).toBe(true);
      }
    };

    await sendBatch('impression', 500);
    await sendBatch('click', 50);

    // Ambas lecturas revalidan vigencia en D1.
    const firstList = await SELF.fetch('https://api.anunciaedge.local/api/ads?district=Huamanga');
    expect(firstList.headers.get('X-Cache')).toBe('MISS');

    const t0 = performance.now();
    const secondList = await SELF.fetch('https://api.anunciaedge.local/api/ads?district=Huamanga');
    const elapsedMs = performance.now() - t0;

    expect(secondList.status).toBe(200);
    expect(secondList.headers.get('Cache-Control')).toContain('no-store');
    expect(elapsedMs).toBeLessThan(150);

    const metricsRes = await SELF.fetch(`https://api.anunciaedge.local/api/analytics/${ad.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(metricsRes.status).toBe(200);
    const { metrics } = (await metricsRes.json()) as {
      metrics: { impressions: number; clicks: number; ctr: number };
    };
    expect(metrics.impressions).toBeGreaterThanOrEqual(500);
    expect(metrics.clicks).toBe(50);
    expect(metrics.ctr).toBeGreaterThan(0);
  }, 90000);

  it('CP-08 (RNF-06): Exceso de peticiones a /api/ai/enhance devuelve 429 Too Many Requests', async () => {
    const reg = await registerUser({
      name: 'Usuario IA',
      email: 'cp08-ai@ayacucho.pe',
      role: 'mype',
    });
    const { token } = (await reg.json()) as { token: string };

    let lastStatus = 200;
    for (let i = 0; i < 6; i++) {
      const res = await SELF.fetch('https://api.anunciaedge.local/api/ai/enhance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '190.236.10.55',
        },
        body: JSON.stringify({
          type: 'offer',
          title: 'Vendo laptop usada buen estado',
          description: 'Laptop Core i5 con 16GB RAM y disco SSD en Huamanga.',
          district: 'Huamanga',
        }),
      });
      lastStatus = res.status;
      if (i < 5) {
        expect(res.status).toBe(200);
      }
    }

    expect(lastStatus).toBe(429);
  });

  it('CP-09 (Ubicación Google Maps): Guarda referencia y coordenadas desde Google Maps y rechaza URLs no oficiales', async () => {
    const reg = await registerUser({
      name: 'Organizador Ayacucho',
      email: 'cp09-maps@ayacucho.pe',
      role: 'mype',
      district: 'Huamanga',
    });
    const { token } = (await reg.json()) as { token: string };

    // URL externa no permitida debe devolver 400
    const badRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'need',
        title: 'Se busca personal para feria local en Huamanga',
        description: 'Convocatoria abierta para apoyo en stand durante el fin de semana.',
        category: 'Empleos y convocatorias',
        district: 'Huamanga',
        pricePen: 0,
        mapsUrl: 'https://sitio-falso.example.com/mapa',
      }),
    });
    expect(badRes.status).toBe(400);

    // URL oficial de Google Maps con @lat,lng guarda referencia y extrae coordenadas en D1
    const okRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'need',
        title: 'Convocatoria de ayudante de cocina en Huamanga',
        description: 'Turno mañana cerca al Mercado Central, pago diario puntual.',
        category: 'Empleos y convocatorias',
        district: 'Huamanga',
        pricePen: 45,
        locationReference: 'Frente a la puerta principal del Mercado Central',
        mapsUrl: 'https://www.google.com/maps/@-13.163141,-74.223564,17z',
      }),
    });
    expect(okRes.status).toBe(201);
    const { ad } = (await okRes.json()) as {
      ad: {
        locationReference?: string;
        locationLat?: number;
        locationLng?: number;
        mapsUrl?: string;
      };
    };
    expect(ad.locationReference).toBe('Frente a la puerta principal del Mercado Central');
    expect(ad.locationLat).toBeCloseTo(-13.163141, 4);
    expect(ad.locationLng).toBeCloseTo(-74.223564, 4);
    expect(ad.mapsUrl).toContain('google.com/maps');
  });

  it('CP-10 (Workers AI Draft): POST /api/ai/draft genera borrador estructurado y aplica Rate Limiting (429)', async () => {
    const reg = await registerUser({
      name: 'Creador IA',
      email: 'cp10-draft@ayacucho.pe',
      role: 'mype',
      district: 'Huamanga',
    });
    const { token } = (await reg.json()) as { token: string };

    const res = await SELF.fetch('https://api.anunciaedge.local/api/ai/draft', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '190.236.10.88',
      },
      body: JSON.stringify({
        prompt: 'Se busca mozo urgente en San Juan Bautista pago S/ 50 diarios referencia plaza principal por 7 días',
      }),
    });
    expect(res.status).toBe(200);
    const draft = (await res.json()) as {
      type: string;
      title: string;
      description: string;
      category: string;
      district: string;
      pricePen: number;
      durationDays: number;
      locationReference: string;
    };
    expect(draft.type).toBe('need');
    expect(draft.category).toBe('Empleos y convocatorias');
    expect(draft.district).toBe('San Juan Bautista');
    expect(draft.pricePen).toBe(50);
    expect(draft.durationDays).toBe(7);
    expect(draft.locationReference.toLowerCase()).toContain('plaza');
    expect(draft.title.length).toBeGreaterThanOrEqual(5);
    expect(draft.description.length).toBeGreaterThanOrEqual(15);

    // 5 solicitudes más deben disparar 429 en la 6ta total
    let lastStatus = 200;
    for (let i = 0; i < 5; i++) {
      const r = await SELF.fetch('https://api.anunciaedge.local/api/ai/draft', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '190.236.10.88',
        },
        body: JSON.stringify({ prompt: 'Feria artesanal en Huamanga este fin de semana' }),
      });
      await r.text();
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('CP-11 (Foto de perfil R2 + D1): Sube, sirve y elimina avatar del usuario autenticado', async () => {
    const reg = await registerUser({
      name: 'Perfil Profesional',
      email: 'cp11-avatar@ayacucho.pe',
      role: 'mype',
      district: 'Huamanga',
    });
    const { token } = (await reg.json()) as { token: string };

    const formData = new FormData();
    const fakeWebp = new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01])], 'avatar.webp', {
      type: 'image/webp',
    });
    formData.append('avatar', fakeWebp);

    const uploadRes = await SELF.fetch('https://api.anunciaedge.local/api/auth/me/avatar', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    expect(uploadRes.status).toBe(200);
    const { user: updated } = (await uploadRes.json()) as { user: { avatarUrl?: string } };
    expect(updated.avatarUrl).toMatch(/^\/api\/media\/avatars%2F/);

    // Verificar lectura pública cacheable desde R2
    const mediaRes = await SELF.fetch(`https://api.anunciaedge.local${updated.avatarUrl}`);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('Cache-Control')).toContain('immutable');
    await mediaRes.arrayBuffer();

    // Eliminar avatar y confirmar 404 posterior
    const delRes = await SELF.fetch('https://api.anunciaedge.local/api/auth/me/avatar', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(delRes.status).toBe(200);
    const { user: cleared } = (await delRes.json()) as { user: { avatarUrl?: string } };
    expect(cleared.avatarUrl).toBeUndefined();

    const afterDel = await SELF.fetch(`https://api.anunciaedge.local${updated.avatarUrl}`);
    expect(afterDel.status).toBe(404);
  });

  it('CP-12 (Admin Control Total): Listar cuentas, ver actividad, bloquear/desbloquear y eliminar en D1', async () => {
    const reg = await registerUser({
      name: 'Cuenta Auditada',
      email: 'cp12-user@ayacucho.pe',
      role: 'mype',
      district: 'Carmen Alto',
    });
    expect(reg.status).toBe(201);
    const { token, user } = (await reg.json()) as { token: string; user: { id: string } };

    // Crear un aviso para verificar visibilidad en actividad
    const adRes = await SELF.fetch('https://api.anunciaedge.local/api/ads', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'need',
        title: 'Aviso de prueba para auditoría de cuenta',
        description: 'Contenido válido para verificar el panel de actividad administrativa.',
        category: 'Comunicados y anuncios generales',
        district: 'Carmen Alto',
        pricePen: 0,
      }),
    });
    expect(adRes.status).toBe(201);

    const adminToken = await issueJwt(
      {
        id: 'usr-admin-cp12',
        email: 'admin-cp12@anunciaedge.pe',
        name: 'Admin CP12',
        role: 'admin',
        district: 'Huamanga',
      },
      testEnv,
    );
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    // 1. Listar cuentas
    const listRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/admin/users?q=${encodeURIComponent('cp12-user@ayacucho.pe')}`,
      { headers: adminHeaders },
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      items: Array<{ id: string; status: string; adsTotal: number }>;
      total: number;
    };
    expect(listData.total).toBe(1);
    expect(listData.items[0]?.id).toBe(user.id);
    expect(listData.items[0]?.adsTotal).toBe(1);

    // 2. Ver actividad detallada
    const actRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/admin/users/${user.id}/activity`,
      { headers: adminHeaders },
    );
    expect(actRes.status).toBe(200);
    const actData = (await actRes.json()) as {
      summary: { adsTotal: number };
      ads: Array<{ title: string }>;
    };
    expect(actData.summary.adsTotal).toBe(1);
    expect(actData.ads[0]?.title).toContain('auditoría de cuenta');

    // 3. Bloquear cuenta -> revoca acceso en /me y bloquea login
    const suspRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/admin/users/${user.id}/suspend`,
      { method: 'POST', headers: adminHeaders },
    );
    expect(suspRes.status).toBe(200);

    const blockedMe = await SELF.fetch('https://api.anunciaedge.local/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(blockedMe.status).toBe(403);

    const blockedLogin = await SELF.fetch('https://api.anunciaedge.local/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cp12-user@ayacucho.pe', password: 'PasswordSegura123!' }),
    });
    expect(blockedLogin.status).toBe(403);

    // 4. Desbloquear cuenta -> recupera acceso
    const reactRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/admin/users/${user.id}/reactivate`,
      { method: 'POST', headers: adminHeaders },
    );
    expect(reactRes.status).toBe(200);

    const okMe = await SELF.fetch('https://api.anunciaedge.local/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(okMe.status).toBe(200);

    // 5. Eliminar cuenta permanentemente
    const delRes = await SELF.fetch(`https://api.anunciaedge.local/api/admin/users/${user.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    expect(delRes.status).toBe(200);

    const deletedMe = await SELF.fetch('https://api.anunciaedge.local/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(deletedMe.status).toBe(401);
  });

  it('CP-13 (Reportes D1 + Chat 1-a-1 privado): Reporte retira aviso y terceros no acceden al chat privado', async () => {
    const owner = (await (
      await registerUser({ name: 'Dueño Aviso', email: 'cp13-owner@ayacucho.pe', role: 'mype' })
    ).json()) as { token: string; user: { id: string } };
    const buyer = (await (
      await registerUser({ name: 'Interesado 1', email: 'cp13-buyer@ayacucho.pe', role: 'client' })
    ).json()) as { token: string; user: { id: string } };
    const intruder = (await (
      await registerUser({ name: 'Tercero Ajeno', email: 'cp13-other@ayacucho.pe', role: 'client' })
    ).json()) as { token: string; user: { id: string } };

    const adPayload = {
      type: 'offer' as const,
      title: 'Clases particulares de matemáticas en Huamanga',
      description: 'Preparación para ingreso UNSCH con material incluido y horarios flexibles.',
      category: 'Educación y Clases' as const,
      district: 'Huamanga' as const,
      pricePen: 40,
    };
    const adRes = await SELF.fetch('https://api.anunciaedge.local/api/listings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(adPayload),
    });
    expect(adRes.status).toBe(201);
    const { ad } = (await adRes.json()) as { ad: { id: string } };
    await processAdModerationAndMatch(testEnv, { ...adPayload, adId: ad.id, userId: owner.user.id });

    // 1. Comprador abre chat privado 1-a-1 (?peer=buyer.id) -> 101 y aparece en /api/chat/threads
    const wsBuyer = await SELF.fetch(
      `https://api.anunciaedge.local/api/chat/${ad.id}/ws?peer=${encodeURIComponent(buyer.user.id)}&token=${encodeURIComponent(buyer.token)}`,
      { headers: { Upgrade: 'websocket' } },
    );
    expect(wsBuyer.status).toBe(101);
    wsBuyer.webSocket?.accept();
    wsBuyer.webSocket?.close();

    // Tercero intentando leer la sala 1-a-1 de buyer debe recibir 403 Forbidden
    const blockedHistory = await SELF.fetch(
      `https://api.anunciaedge.local/api/chat/${ad.id}/history?peer=${encodeURIComponent(buyer.user.id)}`,
      { headers: { Authorization: `Bearer ${intruder.token}` } },
    );
    expect(blockedHistory.status).toBe(403);

    // Dueño sí ve el hilo en su bandeja /api/chat/threads
    const threadsRes = await SELF.fetch('https://api.anunciaedge.local/api/chat/threads', {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    expect(threadsRes.status).toBe(200);
    const { threads } = (await threadsRes.json()) as { threads: Array<{ adId: string; buyerId: string }> };
    expect(threads.some((t) => t.adId === ad.id && t.buyerId === buyer.user.id)).toBe(true);

    // 2. Comprador reporta el aviso -> admin lo resuelve retirando el aviso del catálogo
    const repRes = await SELF.fetch(`https://api.anunciaedge.local/api/listings/${ad.id}/report`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'fraud', details: 'Información inconsistente en la publicación' }),
    });
    expect(repRes.status).toBe(201);
    const { id: reportId } = (await repRes.json()) as { id: string };

    await testEnv.DB.prepare(
      `INSERT OR IGNORE INTO users (id, name, email, password_hash, role, district)
       VALUES ('usr-admin-cp13', 'Admin CP13', 'admin-cp13@anunciaedge.pe', 'pbkdf2$100000$a$b', 'admin', 'Huamanga')`,
    ).run();

    const adminToken = await issueJwt(
      { id: 'usr-admin-cp13', email: 'admin-cp13@anunciaedge.pe', name: 'Admin CP13', role: 'admin', district: 'Huamanga' },
      testEnv,
    );
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const listRep = await SELF.fetch('https://api.anunciaedge.local/api/admin/reports?status=open', {
      headers: adminHeaders,
    });
    expect(listRep.status).toBe(200);
    const { items } = (await listRep.json()) as { items: Array<{ id: string }> };
    expect(items.some((r) => r.id === reportId)).toBe(true);

    const resolveRes = await SELF.fetch(
      `https://api.anunciaedge.local/api/admin/reports/${reportId}/resolve`,
      {
        method: 'POST',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reject_ad', note: 'Retirado tras verificación' }),
      },
    );
    expect(resolveRes.status).toBe(200);

    const publicAfter = await SELF.fetch(`https://api.anunciaedge.local/api/listings/${ad.id}`);
    expect(publicAfter.status).toBe(404);
  });

  it('CP-14 (Google OAuth 2.0): Verifica firma RS256 de ID Token y expone /api/auth/providers', async () => {
    const provRes = await SELF.fetch('https://api.anunciaedge.local/api/auth/providers');
    expect(provRes.status).toBe(200);
    const prov = (await provRes.json()) as { google: { enabled: boolean; clientId: string | null } };
    expect(typeof prov.google.enabled).toBe('boolean');

    // Generar par RS256 real con Web Crypto para validar verificación de firma
    const keyPair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;

    const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
      kid?: string;
    };
    publicJwk.kid = 'test-google-kid-1';

    const b64u = (input: string | Uint8Array) => {
      const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    };

    const now = Math.floor(Date.now() / 1000);
    const header = b64u(JSON.stringify({ alg: 'RS256', kid: 'test-google-kid-1', typ: 'JWT' }));
    const payload = b64u(
      JSON.stringify({
        iss: 'https://accounts.google.com',
        aud: 'test-client-id.apps.googleusercontent.com',
        sub: 'google-sub-12345',
        email: 'usuario.google@ayacucho.pe',
        email_verified: true,
        name: 'María Ayacucho',
        exp: now + 300,
      }),
    );
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      keyPair.privateKey,
      new TextEncoder().encode(`${header}.${payload}`),
    );
    const token = `${header}.${payload}.${b64u(new Uint8Array(sigBuf))}`;

    const verified = await verifyGoogleIdToken(token, 'test-client-id.apps.googleusercontent.com', {
      jwksProvider: async () => [publicJwk],
      nowSeconds: now,
    });
    expect(verified.email).toBe('usuario.google@ayacucho.pe');
    expect(verified.name).toBe('María Ayacucho');
    expect(verified.emailVerified).toBe(true);

    // Audiencia incorrecta debe fallar
    await expect(
      verifyGoogleIdToken(token, 'otro-client-id.apps.googleusercontent.com', {
        jwksProvider: async () => [publicJwk],
        nowSeconds: now,
      }),
    ).rejects.toThrow();

    // Token expirado debe fallar
    await expect(
      verifyGoogleIdToken(token, 'test-client-id.apps.googleusercontent.com', {
        jwksProvider: async () => [publicJwk],
        nowSeconds: now + 600,
      }),
    ).rejects.toThrow();
  });
});
