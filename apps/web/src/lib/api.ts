import type {
  AdAnalyticsDTO,
  AdCategory,
  AdDraftDTO,
  AdDTO,
  AdMatchDTO,
  AdReportDTO,
  AdType,
  AyacuchoDistrict,
  CampaignDTO,
  ChatThreadDTO,
  MarketOrder,
  MatchAlertDTO,
  ModerationLogDTO,
  UserDTO,
} from '@anunciaedge/shared';
import { synchronizeClock } from './publicationTime.js';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
export function mediaUrl(path: string) {
  return API_BASE.replace(/\/$/, '') + path;
}
const TOKEN_STORAGE_KEY = 'anunciaedge_jwt';
export const SESSION_EXPIRED_EVENT = 'publigo:session-expired';
let sessionToken: string | null = null;
let useMemoryToken = false;

export function getStoredToken(): string | null {
  if (useMemoryToken) return sessionToken;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return sessionToken;
  }
}

export function setStoredToken(token: string | null): void {
  sessionToken = token;
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
    useMemoryToken = false;
  } catch {
    // La sesión puede seguir abierta en esta pestaña.
    useMemoryToken = true;
  }
}

export interface ApiResult<T> {
  data: T;
  cacheHeader: string | null;
}

export type AdminAccount = UserDTO & {
  status: 'active' | 'suspended';
  suspendedAt?: string | null;
  adsTotal?: number;
  activeAds?: number;
  ordersTotal?: number;
};
export type AccountAction = 'suspend' | 'reactivate' | 'delete' | 'recover';

export interface AdminUserActivity {
  account: AdminAccount;
  summary: {
    adsTotal: number;
    activeAds: number;
    rejectedAds: number;
    ordersTotal: number;
    campaignsTotal: number;
  };
  ads: Array<{
    id: string;
    type: AdType;
    title: string;
    category: string;
    district: string;
    pricePen: number;
    status: AdDTO['status'];
    moderationStatus: 'pending' | 'approved' | 'rejected';
    isFeatured: boolean;
    closedByOwner: boolean;
    sold: boolean;
    createdAt: string;
  }>;
  orders: Array<{
    id: string;
    adId: string;
    adTitle: string;
    roleInOrder: 'buyer' | 'seller';
    kind: string;
    amountPen: number;
    status: string;
    createdAt: string;
  }>;
  moderationLogs: Array<{
    id: string;
    adId: string;
    adTitle: string;
    verdict: string;
    reason: string;
    createdAt: string;
  }>;
  campaigns: Array<{
    id: string;
    adId: string;
    adTitle: string;
    daysDuration: number;
    amountPen: number;
    paymentStatus: string;
    createdAt: string;
  }>;
}

export interface PublicationEvent {
  id: number;
  eventType: string;
  status: AdDTO['status'];
  createdAt: string;
  startsAt: string;
  expiresAt: string;
  previousExpiresAt: string | null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store', ...init, headers });
  synchronizeClock(res.headers.get('X-Server-Time'));
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const isAuthAttempt = path === '/api/auth/login' || path === '/api/auth/register';
    const sessionRejected = res.status === 401 || (path === '/api/auth/me' && res.status === 404);
    if (!isAuthAttempt && sessionRejected && token && getStoredToken() === token) {
      setStoredToken(null);
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    const apiError = typeof json.error === 'string' ? json.error : null;
    const message =
      apiError ??
      (res.status === 500 && !text
        ? 'No se pudo conectar con la API local (puerto 8787). Ejecuta "npm run dev:api" en otra terminal.'
        : `Error HTTP ${res.status}`);
    throw new Error(message);
  }

  return {
    data: json as T,
    cacheHeader: res.headers.get('X-Cache'),
  };
}

export function buildWsUrl(path: string): string {
  const token = getStoredToken();
  const sep = path.includes('?') ? '&' : '?';
  const authPath = token ? `${path}${sep}token=${encodeURIComponent(token)}` : path;

  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/, 'ws');
    return `${wsBase}${authPath}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${authPath}`;
}

export const api = {
  async privateImage(path: string, signal: AbortSignal) {
    const token = getStoredToken();
    if (!token || !path.startsWith('/api/media/')) throw new Error('Imagen privada no disponible.');
    const response = await fetch(mediaUrl(path), { signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error('Imagen privada no disponible.');
    return response.blob();
  },
  renewAd(ad: AdDTO, durationDays: number) {
    return request<{ ad: AdDTO }>(`/api/listings/${encodeURIComponent(ad.id)}/renew`, {
      method: 'POST', body: JSON.stringify({ expectedExpiresAt: ad.expiresAt, durationDays }),
    });
  },
  adHistory(id: string) {
    return request<{ items: PublicationEvent[] }>(`/api/listings/${encodeURIComponent(id)}/history`);
  },
  orders() {
    return request<{ items: MarketOrder[] }>('/api/orders');
  },
  pendingOrders() {
    return request<{ total: number }>('/api/orders/pending-count');
  },
  sendOrder(order: Pick<MarketOrder, 'adId' | 'kind' | 'method' | 'details'>) {
    return request('/api/orders', { method: 'POST', body: JSON.stringify(order) });
  },
  changeOrder(id: string, status: MarketOrder['status']) {
    return request(`/api/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  updateDelivery(id: string, note: string) {
    return request(`/api/orders/${encodeURIComponent(id)}/delivery`, { method: 'PATCH', body: JSON.stringify({ note }) });
  },
  closeListing(id: string, sold: boolean) {
    return request(`/api/orders/close/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ sold }) });
  },
  register(payload: {
    name: string;
    email: string;
    password: string;
    role: 'client' | 'mype';
    district: AyacuchoDistrict;
    turnstileToken: string;
  }) {
    return request<{ user: UserDTO; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return request<{ user: UserDTO; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  authProviders() {
    return request<{
      google: { enabled: boolean; clientId: string | null };
      turnstile?: { siteKey: string | null };
    }>('/api/auth/providers');
  },

  googleAuth(payload: {
    credential: string;
    role?: 'client' | 'mype';
    district?: AyacuchoDistrict;
  }) {
    return request<{ user: UserDTO; token: string; isNewUser: boolean }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me() {
    return request<{ user: UserDTO }>('/api/auth/me');
  },

  updateProfile(payload: Pick<UserDTO, 'name' | 'district'>) {
    return request<{ user: UserDTO; token: string }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  uploadAvatar(file: File) {
    const formData = new FormData();
    formData.append('avatar', file);
    return request<{ user: UserDTO }>('/api/auth/me/avatar', {
      method: 'POST',
      body: formData,
    });
  },

  deleteAvatar() {
    return request<{ user: UserDTO }>('/api/auth/me/avatar', {
      method: 'DELETE',
    });
  },

  listAds(params: {
    type?: AdType;
    category?: AdCategory;
    district?: AyacuchoDistrict;
    featured?: boolean;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const sp = new URLSearchParams();
    if (params.type) sp.set('type', params.type);
    if (params.category) sp.set('category', params.category);
    if (params.district) sp.set('district', params.district);
    if (params.featured) sp.set('featured', 'true');
    if (params.q) sp.set('q', params.q);
    if (params.page) sp.set('page', String(params.page));
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{
      items: AdDTO[];
      pagination: { page: number; limit: number; total: number };
      cache: 'HIT' | 'MISS';
    }>(`/api/listings${qs ? `?${qs}` : ''}`);
  },

  myAds() {
    return request<{ items: AdDTO[] }>('/api/listings/mine');
  },

  getAd(id: string) {
    return request<{ ad: AdDTO; cache: 'HIT' | 'MISS' }>(`/api/listings/${encodeURIComponent(id)}`);
  },

  getAdMatches(id: string) {
    return request<{ matches: AdMatchDTO[] }>(`/api/listings/${encodeURIComponent(id)}/matches`);
  },

  createAd(formData: FormData) {
    return request<{ ad: AdDTO; queued: boolean; message: string }>('/api/listings', {
      method: 'POST',
      body: formData,
    });
  },

  updateAd(
    id: string,
    changes: Partial<
      Pick<
        AdDTO,
        | 'title'
        | 'description'
        | 'category'
        | 'district'
        | 'pricePen'
        | 'locationReference'
        | 'locationLat'
        | 'locationLng'
        | 'mapsUrl'
      >
    > & {
      status?: 'active' | 'paused';
    },
  ) {
    return request<{ ad: AdDTO | null }>(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(changes),
    });
  },

  togglePauseAd(id: string) {
    return request<{ id: string; status: string }>(`/api/listings/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
    });
  },

  semanticSearch(params: {
    q: string;
    type?: AdType;
    district?: AyacuchoDistrict;
    category?: AdCategory;
  }) {
    const sp = new URLSearchParams({ q: params.q });
    if (params.type) sp.set('type', params.type);
    if (params.district) sp.set('district', params.district);
    if (params.category) sp.set('category', params.category);
    return request<{ query: string; items: AdDTO[]; cache: 'HIT' | 'MISS' }>(
      `/api/search/semantic?${sp.toString()}`,
    );
  },

  enhanceCopy(payload: {
    type: AdType;
    title: string;
    description: string;
    category?: AdCategory;
    district?: AyacuchoDistrict;
    locationReference?: string;
    turnstileToken?: string;
  }) {
    return request<{
      improvedTitle: string;
      improvedDescription: string;
      suggestedTags: string[];
      engine: string;
    }>('/api/ai/enhance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  draftAd(payload: {
    prompt: string;
    preferredType?: AdType;
    district?: AyacuchoDistrict;
    turnstileToken?: string;
  }) {
    return request<AdDraftDTO>('/api/ai/draft', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createCampaign(payload: { adId: string; daysDuration: 3 | 7 | 15 }) {
    return request<{
      campaign: CampaignDTO;
      paymentInstructions: { amountPen: number; reference: string; webhookEndpoint: string };
    }>('/api/promotions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  myCampaigns() {
    return request<{ items: CampaignDTO[] }>('/api/promotions/mine');
  },

  async adminAccounts(query: string, page: number, status?: '' | 'active' | 'suspended') {
    const params = new URLSearchParams({ q: query, page: String(page), limit: '20' });
    if (status) params.set('status', status);
    const result = await request<{ items: AdminAccount[]; total: number }>(`/api/admin/users?${params}`);
    if (!Array.isArray(result.data.items) || !Number.isInteger(result.data.total)) {
      throw new Error('El servicio de gestión de cuentas aún no está disponible.');
    }
    return result.data;
  },

  adminAccountActivity(id: string) {
    return request<AdminUserActivity>(`/api/admin/users/${encodeURIComponent(id)}/activity`);
  },

  async adminAccountAction(id: string, action: AccountAction) {
    const path = `/api/admin/users/${encodeURIComponent(id)}`;
    const result = action === 'delete'
      ? await request<{ ok: boolean }>(path, { method: 'DELETE' })
      : await request<{ ok: boolean }>(`${path}/${action}`, { method: 'POST' });
    if (result.data.ok !== true) throw new Error('El servidor no confirmó la operación.');
  },

  getAnalytics(adId: string) {
    return request<{ metrics: AdAnalyticsDTO }>(`/api/stats/${encodeURIComponent(adId)}`);
  },

  recordEvent(adId: string, eventType: 'impression' | 'click' | 'contact', district?: string) {
    return request<{ recorded: boolean }>('/api/stats/event', {
      method: 'POST',
      body: JSON.stringify({ adId, eventType, district }),
    });
  },

  getAlerts() {
    return request<{ alerts: MatchAlertDTO[] }>('/api/alerts');
  },

  chatThreads() {
    return request<{ threads: ChatThreadDTO[] }>('/api/chat/threads');
  },

  reportAd(adId: string, payload: { reason: 'fraud' | 'inappropriate' | 'duplicate' | 'other'; details: string }) {
    return request<{ id: string; status: string; message: string }>(
      `/api/listings/${encodeURIComponent(adId)}/report`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  adminReports(status?: '' | 'open' | 'resolved' | 'dismissed') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ items: AdReportDTO[] }>(`/api/admin/reports${qs}`);
  },

  adminResolveReport(id: string, payload: { action: 'dismiss' | 'reject_ad'; note?: string }) {
    return request<{ ok: boolean; id: string; status: string; adId: string }>(
      `/api/admin/reports/${encodeURIComponent(id)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  adminOverview() {
    return request<{
      usersTotal: number;
      adsByStatus: Array<{ status: string; total: number }>;
      paidCampaignsTotal: number;
      pendingEscalations: number;
      environment: string;
    }>('/api/admin/overview');
  },

  adminModerationLogs() {
    return request<{ logs: ModerationLogDTO[] }>('/api/admin/moderation');
  },

  adminReview(adId: string, decision: 'approve' | 'reject', revision: number, reason?: string) {
    return request<{ adId: string; status: string }>(
      `/api/admin/moderation/${encodeURIComponent(adId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, revision, reason }),
      },
    );
  },
};
