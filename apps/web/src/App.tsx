import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bell,
  CloudLightning,
  Flame,
  MapPin,
  Plus,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import {
  type AdDTO,
  type AdType,
  type MatchAlertDTO,
  type UserDTO,
} from '@anunciaedge/shared';
import { api, buildWsUrl, getStoredToken, setStoredToken } from './lib/api.js';
import { AuthModal } from './components/AuthModal.js';
import { PublishModal } from './components/PublishModal.js';
import { AdDetailModal } from './components/AdDetailModal.js';
import { ChatModal } from './components/ChatModal.js';
import { AdminDrawer } from './components/AdminDrawer.js';
import { AccountPage } from './components/AccountPage.js';
import { BoostPage } from './components/BoostPage.js';
import { CatalogToolbar, type CatalogFilters } from './components/CatalogToolbar.js';

const emptyCatalogFilters: CatalogFilters = { district: '', category: '' };

export function App() {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [tab, setTab] = useState<'explore' | 'mine' | 'account' | 'boost'>('explore');
  const [phone, setPhone] = useState('');
  const [ads, setAds] = useState<AdDTO[]>([]);
  const [myAds, setMyAds] = useState<AdDTO[]>([]);
  const [myAdsStatus, setMyAdsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const myAdsRequest = useRef(0);
  const catalogRequest = useRef(0);
  const [cacheState, setCacheState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState<AdType | ''>('');
  const [filters, setFilters] = useState(emptyCatalogFilters);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [semanticMode, setSemanticMode] = useState(false);

  const [alerts, setAlerts] = useState<MatchAlertDTO[]>([]);
  const [showAlerts, setShowAlerts] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [authPurpose, setAuthPurpose] = useState<'sign-in' | 'mine' | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [selectedAd, setSelectedAd] = useState<AdDTO | null>(null);
  const [chatAd, setChatAd] = useState<AdDTO | null>(null);

  // Restaurar sesión JWT si existe
  useEffect(() => {
    if (!getStoredToken()) return;
    api
      .me()
      .then((res) => setUser(res.data.user))
      .catch(() => setStoredToken(null));
  }, []);

  // Conexión WebSocket al Durable Object `UserAlertHub` para alertas instantáneas de match (RF-08)
  useEffect(() => {
    if (!user) {
      setAlerts([]);
      return;
    }

    const ws = new WebSocket(buildWsUrl('/api/alerts/ws'));
    ws.onmessage = (evt) => {
      try {
        const frame = JSON.parse(String(evt.data)) as
          | { type: 'alerts_init'; alerts: MatchAlertDTO[] }
          | { type: 'alert'; alert: MatchAlertDTO };
        if (frame.type === 'alerts_init') {
          setAlerts(frame.alerts);
        } else if (frame.type === 'alert') {
          setAlerts((prev) => [frame.alert, ...prev]);
          setToast(`Nuevo match (${Math.round(frame.alert.score * 100)}%): ${frame.alert.matchedTitle}`);
        }
      } catch {
        // Ignorar
      }
    };

    return () => ws.close();
  }, [user]);

  const loadCatalog = useCallback(async () => {
    const request = ++catalogRequest.current;
    setLoading(true);
    try {
      const params = {
        type: typeFilter || undefined,
        district: filters.district || undefined,
        category: filters.category || undefined,
      };
      const res = semanticMode && appliedQuery.length >= 2
        ? await api.semanticSearch({ ...params, q: appliedQuery })
        : await api.listAds({ ...params, q: appliedQuery || undefined });
      if (request !== catalogRequest.current) return;
      setAds(res.data.items);
      setCacheState(res.cacheHeader ?? res.data.cache);
    } catch (err) {
      if (request !== catalogRequest.current) return;
      setToast(err instanceof Error ? err.message : 'Error al cargar catálogo');
    } finally {
      if (request === catalogRequest.current) setLoading(false);
    }
  }, [appliedQuery, filters, semanticMode, typeFilter]);

  const loadMine = useCallback(async () => {
    if (!user) return;
    const request = ++myAdsRequest.current;
    setMyAdsStatus('loading');
    try {
      const res = await api.myAds();
      if (request !== myAdsRequest.current) return;
      setMyAds(res.data.items);
      setMyAdsStatus('ready');
    } catch {
      if (request !== myAdsRequest.current) return;
      setMyAds([]);
      setMyAdsStatus('error');
    }
  }, [user]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query === appliedQuery) return;
    const timer = window.setTimeout(() => setAppliedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery, appliedQuery]);

  useEffect(() => {
    if (tab === 'mine' || tab === 'account') {
      void loadMine();
    }
  }, [tab, loadMine]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const query = searchQuery.trim();
    if (query === appliedQuery) void loadCatalog();
    else setAppliedQuery(query);
  }

  function changeSearchQuery(query: string) {
    setSearchQuery(query);
    if (!query.trim()) setAppliedQuery('');
  }

  function changeCatalogView(view: AdType | '' | 'mine') {
    if (view === 'mine') {
      if (user) setTab('mine');
      else setAuthPurpose('mine');
      return;
    }
    setTab('explore');
    setTypeFilter(view);
  }

  function handleLogout() {
    myAdsRequest.current++;
    setStoredToken(null);
    setUser(null);
    setPhone('');
    setMyAds([]);
    setMyAdsStatus('loading');
    setShowAlerts(false);
    setTab('explore');
    window.scrollTo(0, 0);
  }

  async function saveProfile(profile: Pick<UserDTO, 'name' | 'district'>) {
    const currentToken = getStoredToken();
    const { data } = await api.updateProfile(profile);
    if (getStoredToken() !== currentToken) return;
    setStoredToken(data.token);
    setUser(data.user);
    setToast('Perfil actualizado.');
  }

  const displayedAds = tab === 'explore' ? ads : myAds;
  const accountArea = tab === 'account' || tab === 'boost';
  const hasCatalogCriteria = Boolean(appliedQuery || typeFilter || filters.district || filters.category);

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      {/* Header Sticky Edge-First */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 font-black text-white shadow-sm">
              AE
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight">AnunciaEdge</h1>
                <span className="hidden items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-amber-300 sm:inline-flex">
                  <CloudLightning className="h-3 w-3" />
                  Cloudflare Edge {cacheState ? `· KV ${cacheState}` : ''}
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Publicidad bidireccional inteligente · Ayacucho, Perú
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAlerts((v) => !v)}
                  className="relative rounded-xl bg-slate-800 p-2 text-slate-200 hover:bg-slate-700"
                  aria-label="Alertas de coincidencia IA"
                  aria-expanded={showAlerts}
                >
                  <Bell className="h-4 w-4" />
                  {alerts.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
                      {alerts.length}
                    </span>
                  )}
                </button>
                {showAlerts && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl">
                    <p className="mb-2 text-xs font-bold text-slate-700">
                      Alertas semánticas en vivo (Durable Object)
                    </p>
                    {alerts.length === 0 ? (
                      <p className="text-xs text-slate-500">Sin coincidencias recientes.</p>
                    ) : (
                      <div className="max-h-64 space-y-2 overflow-y-auto">
                        {alerts.map((a) => (
                          <div key={a.id} className="rounded-xl bg-slate-50 p-2.5 text-xs">
                            <p className="font-semibold text-slate-900">{a.matchedTitle}</p>
                            <p className="text-[11px] text-slate-500">
                              {a.district} · S/ {a.pricePen.toFixed(2)} ·{' '}
                              <span className="font-bold text-violet-700">
                                {Math.round(a.score * 100)}% match
                              </span>
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => setAdminOpen(true)}
                aria-label="Administración"
                className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-2.5 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/30 sm:px-3"
              >
                <Shield className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Admin</span>
              </button>
            )}

            <button
              type="button"
              aria-label="Publicar"
              title="Publicar"
              onClick={() => {
                if (!user) {
                  setAuthPurpose('sign-in');
                  return;
                }
                setPublishOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-2.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 sm:px-3.5"
            >
              <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Publicar</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  setShowAlerts(false);
                  setTab('account');
                  window.scrollTo(0, 0);
                }}
                aria-label="Mi cuenta"
                title="Mi cuenta"
                aria-current={tab === 'account' ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold ${accountArea ? 'bg-amber-200 text-slate-950' : 'bg-slate-800 text-white hover:bg-slate-700'}`}
              >
                <UserIcon aria-hidden="true" className="h-4 w-4" />
                <span className="hidden min-[375px]:inline">Mi cuenta</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthPurpose('sign-in')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <UserIcon className="h-3.5 w-3.5" /> Ingresar
              </button>
            )}
          </div>
        </div>
      </header>

      {!accountArea && (
        <CatalogToolbar
          view={tab === 'mine' ? 'mine' : typeFilter}
          onViewChange={changeCatalogView}
          query={searchQuery}
          onQueryChange={changeSearchQuery}
          onSearch={handleSearchSubmit}
          semanticMode={semanticMode}
          onSemanticChange={() => setSemanticMode((enabled) => !enabled)}
          filters={filters}
          onFiltersChange={setFilters}
        />
      )}

      {/* Toast flotante */}
      {toast && (
        <div role="status" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-xl">
          {toast}
        </div>
      )}

      {/* Listado de anuncios */}
      {tab === 'boost' && user ? (
        <BoostPage onBack={() => {
          setTab('account');
          window.scrollTo(0, 0);
        }} />
      ) : tab === 'account' && user ? (
        <AccountPage
          key={user.id}
          user={user}
          ads={myAds}
          adsStatus={myAdsStatus}
          phone={phone}
          onPhoneChange={setPhone}
          onOpenBoost={() => {
            setTab('boost');
            window.scrollTo(0, 0);
          }}
          onExplore={() => {
            setTab('explore');
            window.scrollTo(0, 0);
          }}
          onOpenAds={() => {
            setTab('mine');
            window.scrollTo(0, 0);
          }}
          onPublish={() => setPublishOpen(true)}
          onLogout={handleLogout}
          onRetryAds={() => void loadMine()}
          onSaveProfile={saveProfile}
        />
      ) : <main className="mx-auto max-w-6xl px-4 py-6">
        {tab === 'mine' && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-slate-950">Mis avisos</h2>
            <button type="button" onClick={() => setPublishOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950 hover:bg-amber-300">
              <Plus aria-hidden="true" className="size-4" /> Publicar aviso
            </button>
          </div>
        )}
        {(tab === 'explore' ? loading : myAdsStatus === 'loading') ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-52 animate-pulse rounded-2xl bg-slate-200/70" />
            ))}
          </div>
        ) : tab === 'mine' && myAdsStatus === 'error' ? (
          <div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-700">
            No se pudieron cargar tus avisos.{' '}
            <button type="button" onClick={() => void loadMine()} className="font-bold underline">Reintentar</button>
          </div>
        ) : displayedAds.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center">
            <p className="text-sm font-semibold text-slate-700">
              {tab === 'mine'
                ? 'Aún no has publicado avisos.'
                : hasCatalogCriteria ? 'No encontramos avisos para esta búsqueda.' : 'Todavía no hay avisos disponibles.'}
            </p>
            {tab === 'explore' && hasCatalogCriteria && (
              <>
                <p className="mt-1 text-sm text-slate-600">Prueba con otras palabras o vuelve a ver todos los avisos.</p>
                <button type="button" onClick={() => {
                  changeSearchQuery('');
                  setFilters(emptyCatalogFilters);
                  changeCatalogView('');
                }} className="mt-2 min-h-11 rounded-xl px-3 text-sm font-bold text-amber-800 underline hover:bg-amber-50">
                  Ver todos los avisos
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {displayedAds.map((ad) => (
              <article
                key={ad.id}
                onClick={() => setSelectedAd(ad)}
                className={`group flex cursor-pointer flex-col justify-between rounded-2xl border bg-white p-4 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md ${
                  ad.isFeatured ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200'
                }`}
              >
                <div>
                  {ad.mediaUrls[0] && (
                    <img
                      src={ad.mediaUrls[0]}
                      alt={ad.title}
                      loading="lazy"
                      className="mb-3 h-40 w-full rounded-xl object-cover"
                    />
                  )}

                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${
                        ad.type === 'offer'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {ad.type === 'offer' ? 'OFREZCO' : 'NECESITO'}
                    </span>

                    {ad.isFeatured && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Flame className="h-3 w-3" /> Destacado
                      </span>
                    )}

                    {ad.similarityScore !== undefined && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-800">
                        {Math.round(ad.similarityScore * 100)}% IA
                      </span>
                    )}

                    {tab === 'mine' && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {ad.status}
                      </span>
                    )}
                  </div>

                  <h3 className="line-clamp-2 text-base font-bold text-slate-900 group-hover:text-amber-700">
                    {ad.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">{ad.description}</p>
                </div>

                <div className="mt-4 flex items-end justify-between border-t border-slate-100 pt-3">
                  <div>
                    <p className="text-lg font-extrabold text-slate-900">
                      S/ {ad.pricePen.toFixed(2)}
                    </p>
                    <p className="flex items-center gap-1 text-[11px] text-slate-500">
                      <MapPin className="h-3 w-3 text-amber-600" />
                      {ad.district} · {ad.category}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-amber-700">Ver detalle →</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>}

      <AuthModal
        key={authPurpose === 'mine' ? 'mine' : 'default'}
        open={authPurpose !== null}
        initialMode={authPurpose === 'mine' ? 'login' : 'register'}
        onClose={() => setAuthPurpose(null)}
        onAuthenticated={(account, contactPhone) => {
          setUser(account);
          setPhone(contactPhone);
          if (authPurpose === 'mine') setTab('mine');
        }}
      />
      <PublishModal
        open={publishOpen}
        defaultDistrict={user?.district ?? 'Huamanga'}
        contactPhone={phone}
        onClose={() => setPublishOpen(false)}
        onPublished={(msg) => {
          setToast(msg);
          void loadCatalog();
          void loadMine();
        }}
      />
      <AdDetailModal
        ad={selectedAd}
        currentUser={user}
        onClose={() => setSelectedAd(null)}
        onOpenChat={(ad) => {
          setSelectedAd(null);
          setChatAd(ad);
        }}
        onRequireAuth={() => {
          setSelectedAd(null);
          setAuthPurpose('sign-in');
        }}
        onRefreshCatalog={() => {
          void loadCatalog();
          void loadMine();
        }}
      />
      <ChatModal ad={chatAd} currentUser={user} onClose={() => setChatAd(null)} />
      <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} />
    </div>
  );
}
