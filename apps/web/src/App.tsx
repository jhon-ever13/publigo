import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Bell,
  Bookmark,
  Flame,
  MapPin,
  Menu,
  MessageCircle,
  Moon,
  Plus,
  Sun,
} from 'lucide-react';
import {
  type AdDTO,
  type AdType,
  type MatchAlertDTO,
  type UserDTO,
} from '@anunciaedge/shared';
import { api, buildWsUrl, getStoredToken, mediaUrl, SESSION_EXPIRED_EVENT, setStoredToken } from './lib/api.js';
import { AuthModal } from './components/AuthModal.js';
import { PublishModal } from './components/PublishModal.js';
import { AdDetailModal } from './components/AdDetailModal.js';
import { OrdersPage } from './components/MarketOrders.js';
import { ChatModal } from './components/ChatModal.js';
import { ChatsPage } from './components/ChatsPage.js';
import { DefaultAdCover } from './components/DefaultAdCover.js';
import { AdminDrawer } from './components/AdminDrawer.js';
import { AccountPage } from './components/AccountPage.js';
import { BoostPage } from './components/BoostPage.js';
import { CatalogToolbar } from './components/CatalogToolbar.js';
import { MyPublications } from './components/MyPublications.js';
import { AppSidebar, type AppSection } from './components/AppSidebar.js';
import { AdvertiserProfile } from './components/AdvertiserProfile.js';
import { SavedPage } from './components/SavedPage.js';
import { WhatsAppContact } from './components/WhatsAppContact.js';
import { catalogParams, emptyCatalogFilters, hasPriceOrOrder, loadContactPhone, publicAdContact, searchAllAds, storeContactPhone, type CatalogSearch } from './lib/marketplace.js';
import { useSavedMarketplace, useSavedSearchChecks } from './lib/savedMarketplace.js';
import { currentOwnerAd, isPublicAd, remainingTime, useServerTime } from './lib/publicationTime.js';
import { useThemePreference } from './lib/theme.js';

const catalogPageSize = 18;

export function App() {
  const now = useServerTime();
  const [user, setUser] = useState<UserDTO | null>(null);
  const [tab, setTab] = useState<AppSection>('explore');
  const { isDark, toggleLightDark } = useThemePreference();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [boostAdId, setBoostAdId] = useState('');
  const [ads, setAds] = useState<AdDTO[]>([]);
  const [myAds, setMyAds] = useState<AdDTO[]>([]);
  const [myAdsStatus, setMyAdsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const myAdsRequest = useRef(0);
  const catalogRequest = useRef(0);
  const detailRequest = useRef(0);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotal, setCatalogTotal] = useState(0);

  const [typeFilter, setTypeFilter] = useState<AdType | ''>('');
  const [filters, setFilters] = useState(emptyCatalogFilters);
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [semanticMode, setSemanticMode] = useState(false);

  const [alerts, setAlerts] = useState<MatchAlertDTO[]>([]);
  const [showAlerts, setShowAlerts] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [authPurpose, setAuthPurpose] = useState<'sign-in' | 'publish' | 'contact' | 'order' | null>(null);
  const [pendingOrders, setPendingOrders] = useState(0);
  const [orderRefresh, setOrderRefresh] = useState(0);
  useEffect(() => {
    if (!user) { setPendingOrders(0); return; }
    let current = true;
    let running = false;
    async function check() {
      if (document.hidden || running) return;
      running = true;
      try {
        const { data } = await api.pendingOrders();
        if (current) setPendingOrders(data.total);
      } catch { /* Conservar el último conteo hasta recuperar la conexión. */ }
      finally { running = false; }
    }
    void check();
    const timer = window.setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
    return () => { current = false; clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, [user?.id, orderRefresh]);
  const [pendingContact, setPendingContact] = useState<AdDTO | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminSection, setAdminSection] = useState<'overview' | 'moderation'>('overview');
  const [selectedAd, setSelectedAd] = useState<AdDTO | null>(null);
  const [chatAd, setChatAd] = useState<Pick<AdDTO, 'id' | 'title' | 'description' | 'userId'> | null>(null);
  const [chatPeer, setChatPeer] = useState<{ id: string; name?: string } | null>(null);
  const [advertiser, setAdvertiser] = useState<{ id: string; name: string } | null>(null);
  const saved = useSavedMarketplace(user?.id);
  const savedNews = useSavedSearchChecks(saved.searches, user?.id);
  const unreadSearches = saved.searches.filter(({ id }) => (savedNews.checks.get(id)?.count ?? 0) > 0).length;
  const previousMatchCounts = useRef<Map<string, number>>(new Map());
  const clientSearch = (semanticMode && appliedQuery.length >= 2) || hasPriceOrOrder(filters);
  const serverPage = clientSearch ? 1 : catalogPage;

  useEffect(() => {
    let current = true;
    let restored = false;

    async function restoreSession() {
      const token = getStoredToken();
      if (!token || restored) return;
      try {
        const { data } = await api.me();
        if (!current || getStoredToken() !== token) return;
        if (!data.user?.id) throw new Error('Respuesta de sesión inválida.');
        restored = true;
        setUser(data.user);
        setPhone(loadContactPhone(data.user.id));
      } catch {
        if (current && getStoredToken() === token) {
          setToast('No se pudo comprobar tu sesión. Vuelve a intentarlo cuando se restablezca la conexión.');
        }
      }
    }

    void restoreSession();
    window.addEventListener('online', restoreSession);
    return () => {
      current = false;
      window.removeEventListener('online', restoreSession);
    };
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
          setAlerts(Array.from(new Map(frame.alerts.map((alert) => [alert.id, alert])).values()));
        } else if (frame.type === 'alert') {
          setAlerts((prev) => [frame.alert, ...prev.filter((alert) => alert.id !== frame.alert.id)]);
          if (frame.alert.type === 'admin_pending_offer') {
            setToast(`Nueva oferta pendiente de aprobación: ${frame.alert.matchedTitle}`);
          } else if (frame.alert.type === 'admin_new_ad') {
            setToast(`Nuevo aviso publicado: ${frame.alert.matchedTitle}`);
          } else {
            setToast(`Nuevo match (${Math.round(frame.alert.score * 100)}%): ${frame.alert.matchedTitle}`);
          }
        }
      } catch {
        // Ignorar
      }
    };

    return () => ws.close();
  }, [user]);

  const loadCatalog = useCallback(async (background = false) => {
    const request = ++catalogRequest.current;
    if (!background) setLoading(true);
    setCatalogError('');
    try {
      const criteria = { query: appliedQuery, type: typeFilter, semantic: semanticMode, filters };
      if (clientSearch) {
        const items = await searchAllAds(criteria, () => request === catalogRequest.current);
        if (request === catalogRequest.current) {
          setAds(items);
          setCatalogTotal(items.length);
        }
        return;
      }
      const { data } = await api.listAds({ ...catalogParams(criteria), page: serverPage, limit: catalogPageSize });
      if (request !== catalogRequest.current) return;
      const lastPage = Math.max(1, Math.ceil(data.pagination.total / catalogPageSize));
      if (serverPage > lastPage) {
        setCatalogPage(lastPage);
        return;
      }
      setCatalogTotal(data.pagination.total);
      setAds(data.items);
    } catch (err) {
      if (request !== catalogRequest.current) return;
      setCatalogError(err instanceof Error ? err.message : 'No se pudieron cargar los avisos.');
    } finally {
      if (request === catalogRequest.current) setLoading(false);
    }
  }, [appliedQuery, clientSearch, filters, semanticMode, serverPage, typeFilter]);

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

  const expiredCatalogItem = ads.some((ad) => Date.parse(ad.expiresAt) <= now);
  const ownerItems = myAds.map((ad) => currentOwnerAd(ad, now));
  const ownerStateChanged = ownerItems.some((ad, index) => ad !== myAds[index]);
  useEffect(() => {
    if (tab === 'explore' && expiredCatalogItem) void loadCatalog(true);
  }, [expiredCatalogItem, tab, loadCatalog]);
  useEffect(() => {
    if (ownerStateChanged) void loadMine();
  }, [ownerStateChanged, loadMine]);

  useEffect(() => {
    function refresh() {
      if (document.hidden) return;
      if (tab === 'explore') void loadCatalog(true);
      if (user && ['mine', 'account', 'boost'].includes(tab)) void loadMine();
    }
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [tab, user, loadCatalog, loadMine]);

  useEffect(() => {
    // A page may stay open while a different publication becomes eligible.
    if (tab !== 'explore') return;
    const interval = window.setInterval(() => { if (!document.hidden) void loadCatalog(true); }, 60000);
    return () => window.clearInterval(interval);
  }, [tab, loadCatalog]);

  const publicDetailId = selectedAd && selectedAd.userId !== user?.id ? selectedAd.id : null;
  useEffect(() => {
    if (!publicDetailId) return;
    let current = true;
    const refresh = () => {
      if (document.hidden) return;
      void api.getAd(publicDetailId).then(({ data }) => {
        if (current) setSelectedAd(isPublicAd(data.ad) ? data.ad : null);
      }).catch(() => { if (current) setSelectedAd(null); });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => { current = false; document.removeEventListener('visibilitychange', refresh); };
  }, [publicDetailId]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query === appliedQuery) return;
    const timer = window.setTimeout(() => {
      setCatalogPage(1);
      setAppliedQuery(query);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery, appliedQuery]);

  useEffect(() => {
    if (tab === 'mine' || tab === 'account' || tab === 'boost') {
      void loadMine();
    }
  }, [tab, loadMine]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (savedNews.checks.size === 0) return;
    const next = new Map<string, number>();
    let hasNews = false;
    for (const { id } of saved.searches) {
      const count = savedNews.checks.get(id)?.count ?? 0;
      next.set(id, count);
      if (count > (previousMatchCounts.current.get(id) ?? 0)) hasNews = true;
    }
    previousMatchCounts.current = next;
    if (hasNews) setToast('Hay avisos nuevos en tus búsquedas guardadas.');
  }, [saved.searches, savedNews.checks]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const query = searchQuery.trim();
    if (query === appliedQuery && catalogPage === 1) void loadCatalog();
    else {
      setCatalogPage(1);
      setAppliedQuery(query);
    }
  }

  function changeSearchQuery(query: string) {
    setSearchQuery(query);
    if (!query.trim()) {
      setCatalogPage(1);
      setAppliedQuery('');
    }
  }

  function changeCatalogView(view: AdType | '') {
    goToSection('explore');
    setTypeFilter(view);
    setCatalogPage(1);
  }

  function openSavedSearch(search: CatalogSearch) {
    changeCatalogView(search.type);
    setSearchQuery(search.query);
    setAppliedQuery(search.query);
    setFilters(search.filters);
    setSemanticMode(search.semantic);
  }

  function goToSection(section: AppSection) {
    setShowAlerts(false);
    setTab(section);
    window.scrollTo(0, 0);
  }

  function startPublishing() {
    if (user) setPublishOpen(true);
    else setAuthPurpose('publish');
  }

  function startContact(ad: AdDTO) {
    if (!isPublicAd(ad)) { setToast('Este aviso ya no está disponible.'); return; }
    if (!user) {
      setPendingContact(ad);
      setAuthPurpose('contact');
      return;
    }
    if (ad.userId === user.id) return;
    setSelectedAd(null);
    setChatPeer(null);
    setChatAd(ad);
  }

  useEffect(() => {
    const sharedAdId = new URLSearchParams(window.location.search).get('ad');
    if (!sharedAdId) return;
    void api
      .getAd(sharedAdId)
      .then(({ data }) => {
        if (data.ad) setSelectedAd(data.ad);
      })
      .catch(() => {
        setToast('El aviso compartido ya no está disponible.');
      });
  }, []);

  async function openPublicAd(adId: string) {
    const request = ++detailRequest.current;
    try {
      const { data } = await api.getAd(adId);
      if (request !== detailRequest.current) return;
      if (!isPublicAd(data.ad)) throw new Error();
      setSelectedAd(data.ad);
      void api.recordEvent(data.ad.id, 'click', data.ad.district).catch(() => undefined);
    } catch {
      if (request !== detailRequest.current) return;
      setSelectedAd(null);
      setToast('Este aviso ya no está disponible.');
    }
  }

  function openCatalogAd(ad: AdDTO) { void openPublicAd(ad.id); }

  function openAlert(adId: string) {
    setShowAlerts(false);
    return openPublicAd(adId);
  }

  const clearSession = useCallback(() => {
    detailRequest.current++;
    myAdsRequest.current++;
    setStoredToken(null);
    setUser(null);
    setPhone('');
    setMyAds([]);
    setMyAdsStatus('loading');
    setShowAlerts(false);
    setMobileMenuOpen(false);
    setAuthPurpose(null);
    setPendingContact(null);
    setPublishOpen(false);
    setAdminOpen(false);
    setChatAd(null);
    setSelectedAd(null);
    setAdvertiser(null);
    setTab('explore');
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    function handleExpiration() {
      clearSession();
      setToast('Tu sesión venció. Vuelve a iniciar sesión para continuar.');
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpiration);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpiration);
  }, [clearSession]);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  async function saveProfile(profile: Pick<UserDTO, 'name' | 'district'>) {
    const currentToken = getStoredToken();
    const { data } = await api.updateProfile(profile);
    if (getStoredToken() !== currentToken) return;
    setStoredToken(data.token);
    setUser(data.user);
    setToast('Perfil actualizado.');
  }

  const currentAds = ads.filter((ad) => isPublicAd(ad, now));
  const othersAds = Array.from(new Map(currentAds.map((ad) => [ad.id, ad])).values()).filter((ad) => ad.userId !== user?.id);
  const totalForPagination = clientSearch ? othersAds.length : catalogTotal;
  const currentPage = Math.min(catalogPage, Math.max(1, Math.ceil(totalForPagination / catalogPageSize)));
  const displayedAds = clientSearch ? othersAds.slice((currentPage - 1) * catalogPageSize, currentPage * catalogPageSize) : othersAds;
  const accountArea = tab !== 'explore';
  const hasCatalogCriteria = Boolean(appliedQuery || typeFilter || filters.district || filters.category || filters.featured || hasPriceOrOrder(filters));

  return (
    <div className="min-h-dvh pb-12 lg:pl-60">
      <AppSidebar
        section={tab}
        catalogView={typeFilter}
        user={user}
        mobileOpen={mobileMenuOpen}
        onMobileClose={closeMobileMenu}
        onExplore={changeCatalogView}
        onAccount={() => user ? goToSection('account') : setAuthPurpose('sign-in')}
        onPublications={() => goToSection('mine')}
        onChats={() => goToSection('chats')}
        onOrders={() => goToSection('orders')}
        pendingOrders={pendingOrders}
        onSaved={() => goToSection('saved')}
        unreadSearches={unreadSearches}
        onPublish={startPublishing}
        onAdmin={() => {
          setAdminSection('overview');
          setAdminOpen(true);
        }}
      />
      <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur-md">
        <div className="relative mx-auto flex min-h-15 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Abrir menú"
              aria-expanded={mobileMenuOpen}
              aria-controls={mobileMenuOpen ? 'publigo-navigation' : undefined}
              onClick={() => { setShowAlerts(false); setMobileMenuOpen(true); }}
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-subtle text-ink transition hover:bg-raised active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 lg:hidden"
            >
              <Menu aria-hidden="true" className="size-5" />
            </button>
            <span className="flex min-w-0 items-center gap-2 lg:hidden">
              <img
                src="/logo.png"
                alt="Logo PubliGo"
                className="size-10 shrink-0 object-contain drop-shadow-xs"
              />
              <span className="truncate text-xl font-extrabold tracking-tight text-ink">
                Publi<span className="pg-brand-go text-[1.16em]">Go</span>
              </span>
            </span>
            {tab === 'explore' && (
              <span className="hidden text-sm font-bold tracking-tight text-ink lg:block">
                Explorar en Ayacucho
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(event) =>
                toggleLightDark({ clientX: event.clientX, clientY: event.clientY })
              }
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={isDark ? 'Modo claro' : 'Modo oscuro'}
              className="relative grid size-10 place-items-center overflow-hidden rounded-xl border border-line bg-subtle text-ink transition-all duration-200 hover:bg-raised active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-500"
            >
              <Sun
                aria-hidden="true"
                className={`size-4 text-amber-500 transition-all duration-300 ${
                  isDark ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'
                }`}
              />
              <Moon
                aria-hidden="true"
                className={`absolute size-4 text-slate-700 transition-all duration-300 ${
                  isDark ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'
                }`}
              />
            </button>

            <button type="button" onClick={startPublishing} className="pg-primary px-3.5 lg:hidden">
              <Plus aria-hidden="true" className="size-4" /> Publicar
            </button>
            {user && (
              <>
                <button
                  type="button"
                  onClick={() => setShowAlerts((v) => !v)}
                  className="relative grid size-10 place-items-center rounded-xl bg-subtle text-muted hover:bg-raised focus-visible:outline-2 focus-visible:outline-amber-700"
                  aria-label="Notificaciones en tiempo real"
                  aria-expanded={showAlerts}
                >
                  <Bell className="h-4 w-4" />
                  {alerts.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-success-soft px-1 text-[10px] font-bold text-success-ink ring-1 ring-success-line">
                      {alerts.length}
                    </span>
                  )}
                </button>
                {showAlerts && (
                  <div className="pg-surface absolute inset-x-4 top-full mt-2 p-4 text-ink shadow-xl sm:left-auto sm:right-6 sm:w-80">
                    <p className="mb-2 text-sm font-bold text-ink">
                      {user.role === 'admin' ? 'Notificaciones en tiempo real' : 'Alertas de coincidencias'}
                    </p>
                    {alerts.length === 0 ? (
                      <p className="text-xs text-quiet">Sin notificaciones recientes.</p>
                    ) : (
                      <div className="max-h-64 space-y-2 overflow-y-auto">
                        {alerts.map((a) => {
                          const isPendingOffer = a.type === 'admin_pending_offer';
                          const isAdminNewAd = a.type === 'admin_new_ad';
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                if (isPendingOffer && user.role === 'admin') {
                                  setShowAlerts(false);
                                  setAdminSection('moderation');
                                  setAdminOpen(true);
                                } else {
                                  void openAlert(a.matchedAdId);
                                }
                              }}
                              className="block w-full rounded-xl bg-canvas p-2.5 text-left text-xs hover:bg-match-soft focus-visible:outline-2 focus-visible:outline-violet-700"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="truncate font-semibold text-ink">{a.matchedTitle}</p>
                                {isPendingOffer && (
                                  <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                                    Por aprobar
                                  </span>
                                )}
                                {isAdminNewAd && (
                                  <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success-ink">
                                    Publicado
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-quiet">
                                {a.matchedType === 'offer' ? 'Oferta' : 'Aviso'} · {a.district}
                                {a.pricePen > 0 ? ` · S/ ${a.pricePen.toFixed(2)}` : ''}
                                {isPendingOffer || isAdminNewAd ? (
                                  <> · <span className="font-semibold text-ink">{a.authorName ?? 'Usuario'}</span></>
                                ) : (
                                  <>
                                    {' · '}
                                    <span className="font-bold text-match-ink">
                                      {Math.round(a.score * 100)}% de coincidencia
                                    </span>
                                  </>
                                )}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      {!accountArea && (
        <CatalogToolbar
          view={typeFilter}
          query={searchQuery}
          onQueryChange={changeSearchQuery}
          onSearch={handleSearchSubmit}
          semanticMode={semanticMode}
          onSemanticChange={() => {
            setCatalogPage(1);
            setSemanticMode((enabled) => !enabled);
          }}
          filters={filters}
          onFiltersChange={(next) => {
            setCatalogPage(1);
            setFilters(next);
          }}
          onSaveSearch={() => {
            if (!user) {
              setToast('Inicia sesión para guardar búsquedas y recibir avisos nuevos.');
              setAuthPurpose('sign-in');
              return;
            }
            saved.saveSearch({ query: searchQuery.trim(), type: typeFilter, semantic: semanticMode, filters });
            setToast('Búsqueda guardada en tu cuenta.');
          }}
        />
      )}

      {/* Toast flotante */}
      {toast && (
        <div role="status" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-strong px-4 py-3 text-xs font-medium text-on-strong shadow-xl">
          {toast}
        </div>
      )}

      {/* Listado de anuncios */}
      {tab === 'saved' ? (
        <SavedPage
          key={`saved:${user?.id ?? 'guest'}`}
          adIds={saved.ads}
          searches={saved.searches}
          checks={savedNews.checks}
          checking={savedNews.checking}
          onRefreshChecks={savedNews.refreshChecks}
          onOpenAd={openCatalogAd}
          onRemoveAd={saved.toggleAd}
          onOpenSearch={openSavedSearch}
          onRemoveSearch={saved.removeSearch}
          onMarkSeen={saved.markSearchSeen}
        />
      ) : tab === 'chats' && user ? (
        <ChatsPage
          onBack={() => goToSection('explore')}
          onOpenThread={(thread) => {
            setChatPeer({ id: thread.buyerId, name: thread.peerName });
            setChatAd({
              id: thread.adId,
              title: thread.adTitle,
              description: '',
              userId: thread.ownerId,
            });
          }}
        />
      ) : tab === 'orders' && user ? (
        <OrdersPage userId={user.id} onChange={() => { setOrderRefresh((n) => n + 1); void loadCatalog(); }} />
      ) : tab === 'boost' && user ? (
        <BoostPage ads={ownerItems} adsStatus={myAdsStatus} initialAdId={boostAdId} onRetryAds={() => void loadMine()} onBack={() => goToSection('account')} />
      ) : tab === 'account' && user ? (
        <AccountPage
          key={`account:${user.id}`}
          user={user}
          ads={ownerItems}
          adsStatus={myAdsStatus}
          phone={phone}
          onPhoneChange={(value) => {
            setPhone(value);
            const stored = storeContactPhone(user.id, value);
            setToast(stored ? 'Contacto actualizado.' : 'El navegador solo permite guardar el contacto durante esta sesión.');
          }}
          onOpenBoost={() => { setBoostAdId(''); goToSection('boost'); }}
          onExplore={() => goToSection('explore')}
          onOpenAds={() => goToSection('mine')}
          onLogout={clearSession}
          onRetryAds={() => void loadMine()}
          onSaveProfile={saveProfile}
          onAvatarUpdated={(updatedUser, message) => {
            setUser(updatedUser);
            setToast(message);
          }}
        />
      ) : tab === 'mine' && user ? (
        <MyPublications
          ads={ownerItems.filter((ad) => ad.userId === user.id)}
          status={myAdsStatus}
          onBack={() => goToSection('account')}
          onPublish={startPublishing}
          onRetry={() => void loadMine()}
          onStats={setSelectedAd}
          onUpdated={(ad) => {
            setMyAds((items) => items.map((item) => item.id === ad.id ? ad : item));
            void loadCatalog();
          }}
        />
      ) : <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="pg-surface overflow-hidden">
                <div className="aspect-video w-full animate-pulse bg-subtle motion-reduce:animate-none" />
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="flex gap-2">
                    <div className="h-5 w-16 animate-pulse rounded-full bg-subtle" />
                    <div className="h-5 w-24 animate-pulse rounded-full bg-subtle" />
                  </div>
                  <div className="h-5 w-4/5 animate-pulse rounded-lg bg-subtle" />
                  <div className="h-4 w-full animate-pulse rounded-lg bg-subtle" />
                  <div className="h-4 w-2/3 animate-pulse rounded-lg bg-subtle" />
                  <div className="flex items-center justify-between border-t border-line pt-3">
                    <div className="h-6 w-20 animate-pulse rounded-lg bg-subtle" />
                    <div className="h-9 w-24 animate-pulse rounded-xl bg-subtle" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : catalogError ? (
          <div role="alert" className="pg-surface p-5 text-sm text-muted">
            {catalogError}{' '}
            <button type="button" onClick={() => void loadCatalog()} className="font-bold underline">Reintentar</button>
          </div>
        ) : displayedAds.length === 0 ? (
          <div className="pg-surface border-dashed px-5 py-12 text-center">
            <p className="text-base font-bold text-ink">
              {currentAds.length > 0
                ? 'No hay avisos de otras personas en estos resultados.'
                : hasCatalogCriteria ? 'No encontramos avisos para esta búsqueda.' : 'Todavía no hay avisos disponibles.'}
            </p>
            {hasCatalogCriteria && (
              <>
                <p className="mt-1 text-sm text-muted">Prueba con otras palabras o vuelve a ver todos los avisos.</p>
                <button type="button" onClick={() => {
                  changeSearchQuery('');
                  setFilters(emptyCatalogFilters);
                  changeCatalogView('');
                }} className="mt-3 min-h-11 rounded-xl px-4 text-sm font-bold text-accent-ink underline hover:bg-accent-soft">
                  Ver todos los avisos
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {displayedAds.map((ad) => (
              <article
                key={ad.id}
                className={`pg-card group relative flex flex-col overflow-hidden focus-within:border-amber-500 ${
                  ad.isFeatured ? 'border-accent-line ring-1 ring-accent-line/70' : ''
                }`}
              >
                <div className="relative overflow-hidden">
                  {ad.mediaUrls[0] ? (
                    <img
                      src={mediaUrl(ad.mediaUrls[0])}
                      alt={ad.title}
                      loading="lazy"
                      className="aspect-video w-full bg-subtle object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  ) : (
                    <DefaultAdCover
                      type={ad.type}
                      category={ad.category}
                      district={ad.district}
                    />
                  )}
                  {ad.isFeatured && (
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-slate-950 shadow-md">
                      <Flame aria-hidden="true" className="size-3.5" /> Destacado
                    </span>
                  )}
                  {ad.pricePen > 0 && ad.mediaUrls[0] && (
                    <span className="absolute bottom-2.5 left-3 rounded-xl bg-slate-950/80 px-2.5 py-1 text-xs font-extrabold tabular-nums text-white shadow-sm backdrop-blur-xs">
                      S/ {ad.pricePen.toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col p-4 sm:p-5">
                  <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        ad.type === 'offer'
                          ? 'bg-accent-soft text-accent-ink'
                          : 'bg-success-soft text-success-ink'
                      }`}
                    >
                      {ad.type === 'offer' ? 'Oferta' : 'Aviso'}
                    </span>
                    <span className="truncate rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                      {ad.category}
                    </span>

                    {ad.similarityScore !== undefined && (
                      <span className="rounded-full bg-match-soft px-2 py-0.5 text-[10px] font-bold text-match-ink">
                        {Math.round(ad.similarityScore * 100)}% IA
                      </span>
                    )}
                  </div>

                  <h3 className="line-clamp-2 wrap-anywhere text-base font-extrabold leading-snug tracking-tight text-ink group-hover:text-accent-ink transition-colors">
                    {ad.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-2 wrap-anywhere text-sm leading-relaxed text-muted">
                    {publicAdContact(ad.description).description}
                  </p>
                  <p className="mb-3.5 mt-3 flex items-center gap-1.5 text-xs text-muted">
                    <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-accent-ink" />
                    <span className="truncate">
                      {ad.district}
                      {ad.locationReference ? ` · ${ad.locationReference}` : ''}
                    </span>
                  </p>

                  <div className="mt-auto flex items-end justify-between gap-2 border-t border-line pt-3">
                    <div className="min-w-0">
                      {ad.pricePen > 0 ? (
                        <p className="text-lg font-extrabold leading-tight tabular-nums text-ink">
                          S/ {ad.pricePen.toFixed(2)}
                        </p>
                      ) : (
                        <p className="text-xs font-bold text-muted">A consultar</p>
                      )}
                      <p className="mt-0.5 text-[11px] font-semibold text-accent-ink">
                        {remainingTime(ad.expiresAt, now)}
                      </p>
                    </div>
                    {ad.authorName && (
                      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                        <span
                          aria-hidden="true"
                          className="grid size-6 shrink-0 place-items-center rounded-full bg-subtle text-[10px] font-extrabold text-ink ring-1 ring-line"
                        >
                          {ad.authorName.trim().slice(0, 1).toUpperCase()}
                        </span>
                        <span className="max-w-28 truncate font-medium">{ad.authorName}</span>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <div className="relative z-10 flex flex-wrap gap-2">
                    <button type="button" onClick={() => startContact(ad)} aria-label={`Contactar por ${ad.title}`} className="pg-secondary min-h-10 px-3 text-xs font-bold">
                      <MessageCircle aria-hidden="true" className="size-4 text-accent-ink" /> Chat
                    </button>
                    <WhatsAppContact
                      ad={ad}
                      authenticated={Boolean(user)}
                      onRequireAuth={() => {
                        setToast('Inicia sesión para contactar por WhatsApp.');
                        setAuthPurpose('sign-in');
                      }}
                    />
                    </div>
                    <button
                      type="button"
                      onClick={() => openCatalogAd(ad)}
                      aria-label={`Ver detalle de ${ad.title}`}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-muted transition hover:bg-subtle hover:text-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-accent-ink"
                    >
                      Ver detalle <ArrowUpRight aria-hidden="true" className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(user) && saved.ads.includes(ad.id)}
                      aria-label={`Guardar aviso: ${ad.title}`}
                      onClick={() => {
                        if (!user) {
                          setToast('Inicia sesión para guardar tus avisos favoritos.');
                          setAuthPurpose('sign-in');
                          return;
                        }
                        saved.toggleAd(ad.id);
                      }}
                      className="relative z-10 ml-auto grid size-10 place-items-center rounded-xl border border-transparent text-muted transition-all hover:border-line hover:bg-subtle active:scale-95 aria-pressed:border-accent-line aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
                    >
                      <Bookmark aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
        {!loading && !catalogError && totalForPagination > catalogPageSize && (
          <nav aria-label="Páginas del catálogo" className="mt-6 flex flex-wrap items-center justify-between gap-2">
            <button type="button" disabled={currentPage === 1} onClick={() => setCatalogPage(currentPage - 1)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold disabled:opacity-50">Anterior</button>
            <span className="text-sm text-muted">Página {currentPage} de {Math.ceil(totalForPagination / catalogPageSize)}</span>
            <button type="button" disabled={currentPage * catalogPageSize >= totalForPagination} onClick={() => setCatalogPage(currentPage + 1)} className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 text-sm font-bold disabled:opacity-50">Siguiente</button>
          </nav>
        )}
      </main>}

      <AuthModal
        key={`auth:${authPurpose ?? 'closed'}`}
        open={authPurpose !== null}
        initialMode="login"
        onClose={() => {
          setAuthPurpose(null);
          setPendingContact(null);
        }}
        onAuthenticated={(account, contactPhone) => {
          setAuthPurpose(null);
          setPendingContact(null);
          setMyAds((prev) => (user?.id === account.id ? prev : []));
          setUser(account);
          if (contactPhone) storeContactPhone(account.id, contactPhone);
          setPhone(contactPhone || loadContactPhone(account.id));
          if (authPurpose === 'sign-in') goToSection('account');
          if (authPurpose === 'publish') setPublishOpen(true);
          if (authPurpose === 'contact' && pendingContact && isPublicAd(pendingContact) && pendingContact.userId !== account.id) {
            setSelectedAd(null);
            setChatAd(pendingContact);
          }
        }}
      />
      <PublishModal
        key={`publish:${user?.id ?? 'guest'}`}
        open={publishOpen}
        defaultDistrict={user?.district ?? 'Huamanga'}
        contactPhone={phone}
        authorName={user?.name}
        onClose={() => setPublishOpen(false)}
        onPublished={(msg) => {
          setToast(msg);
          void loadCatalog();
          void loadMine();
        }}
      />
      <AdDetailModal
        onOrderLogin={() => setAuthPurpose('order')}
        onOrderSent={() => { setSelectedAd(null); goToSection('orders'); setToast('Pedido enviado al anunciante.'); }}
        key={`detail:${selectedAd?.id ?? 'closed'}`}
        ad={selectedAd}
        currentUser={user}
        onClose={() => { detailRequest.current++; setSelectedAd(null); }}
        onOpenChat={startContact}
        onOpenRelated={openCatalogAd}
        onOpenAdvertiser={(ad) => setAdvertiser({ id: ad.userId, name: ad.authorName ?? 'Anunciante' })}
        onPromote={(adId) => {
          setSelectedAd(null);
          setBoostAdId(adId);
          goToSection('boost');
        }}
      />
      {advertiser && (
        <AdvertiserProfile key={`advertiser:${advertiser.id}`} author={advertiser} onClose={() => setAdvertiser(null)} onOpenAd={(ad) => {
          setAdvertiser(null);
          openCatalogAd(ad);
        }} />
      )}
      <ChatModal
        ad={chatAd}
        currentUser={user}
        peerId={chatPeer?.id}
        peerName={chatPeer?.name}
        onClose={() => {
          setChatAd(null);
          setChatPeer(null);
        }}
      />
      {adminOpen && user?.role === 'admin' && (
        <AdminDrawer
          currentUserId={user.id}
          initialSection={adminSection}
          onClose={() => setAdminOpen(false)}
          onReviewed={() => void loadCatalog()}
        />
      )}
    </div>
  );
}
