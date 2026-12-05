import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bookmark, Layers3, LogIn, Megaphone, MessageCircle, Monitor, Moon, Package, Plus, Shield, Sun, X } from 'lucide-react';
import type { AdType, UserDTO } from '@anunciaedge/shared';
import { useThemePreference, type ThemePreference } from '../lib/theme.js';

const catalogViews = [
  { id: '', label: 'Todos', icon: Layers3 },
  { id: 'offer', label: 'Ofertas', icon: Package },
  { id: 'need', label: 'Avisos', icon: Megaphone },
] as const;

export type AppSection = 'explore' | 'account' | 'mine' | 'boost' | 'saved' | 'orders' | 'chats';

interface SidebarProps {
  section: AppSection;
  catalogView: AdType | '';
  user: UserDTO | null;
  mobileOpen: boolean;
  onMobileClose: () => void;
  onExplore: (view: AdType | '') => void;
  onAccount: () => void;
  onPublications: () => void;
  onChats: () => void;
  onOrders: () => void;
  pendingOrders: number;
  onSaved: () => void;
  unreadSearches: number;
  onPublish: () => void;
  onAdmin: () => void;
}

const navItem = 'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold transition-all duration-150 hover:bg-raised active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink';
const selected = 'bg-accent-soft text-accent-ink shadow-2xs ring-1 ring-accent-line/60';
const idle = 'text-muted hover:text-ink';
const desktopQuery = '(min-width: 64rem)';
const appearances: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Oscuro', icon: Moon },
  { value: 'system', label: 'Auto', icon: Monitor },
];

export function AppSidebar({
  section, catalogView, user, mobileOpen, onMobileClose, onExplore, onAccount, onPublications, onChats, onSaved, unreadSearches, onPublish, onAdmin, onOrders, pendingOrders,
}: SidebarProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  const { preference, changeTheme } = useThemePreference();

  useEffect(() => {
    const breakpoint = window.matchMedia(desktopQuery);
    const sync = () => setDesktop(breakpoint.matches);
    breakpoint.addEventListener('change', sync);
    sync();
    return () => breakpoint.removeEventListener('change', sync);
  }, []);

  useLayoutEffect(() => {
    if (desktop && mobileOpen) onMobileClose();
    const dialog = dialogRef.current;
    if (!desktop && mobileOpen && dialog && !dialog.open) dialog.showModal();
  }, [desktop, mobileOpen, onMobileClose]);

  function closeMenu() {
    dialogRef.current?.close();
    onMobileClose();
  }

  function navigate(action: () => void) {
    if (mobileOpen) closeMenu();
    action();
  }

  function renderMenu(mobile: boolean) {
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-canvas px-3 pb-4 pt-4 text-ink">
        <div className="mb-5 flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => navigate(() => onExplore(''))}
            aria-label="PubliGo, explorar avisos"
            className="flex min-w-0 items-center gap-2.5 rounded-xl p-1 text-left transition hover:bg-subtle"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-xs font-black text-slate-950 shadow-sm">
              PG
            </span>
            <span className="min-w-0">
              <span className="block text-base font-extrabold tracking-tight text-ink">
                PubliGo<span className="text-amber-500">.</span>
              </span>
              <span className="block text-[11px] font-medium text-quiet">Ayacucho</span>
            </span>
          </button>
          {mobile && (
            <button type="button" autoFocus onClick={closeMenu} aria-label="Cerrar menú" className="pg-close">
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>

        <nav aria-label="Navegación principal" className="space-y-4">
          <button type="button" onClick={() => navigate(onPublish)} className="pg-primary w-full">
            <Plus aria-hidden="true" className="size-5" /> Publicar aviso
          </button>
          <div className="space-y-1">
            <p className="px-3 text-xs font-bold text-quiet">Explorar</p>
            <ul className="space-y-0.5">
              {catalogViews.map(({ id, label, icon: Icon }) => {
                const active = section === 'explore' && catalogView === id;
                return (
                  <li key={id}>
                    <button type="button" onClick={() => navigate(() => onExplore(id))} aria-current={active ? 'page' : undefined}
                      className={`${navItem} ${active ? selected : idle}`}>
                      <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="space-y-1.5 border-t border-line pt-3">
            <button type="button" onClick={() => navigate(onSaved)} aria-current={section === 'saved' ? 'page' : undefined} className={`${navItem} ${section === 'saved' ? selected : idle}`}>
              <Bookmark aria-hidden="true" className="size-5 shrink-0" /> Guardados
              {unreadSearches > 0 && <span aria-label={`${unreadSearches} búsquedas con avisos nuevos`} className="ml-auto rounded-md bg-accent-soft px-1.5 text-xs text-accent-ink">{unreadSearches}</span>}
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => navigate(onAccount)}
                aria-current={section === 'account' || section === 'boost' ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink ${
                  section === 'account' || section === 'boost'
                    ? 'border-amber-500/40 bg-accent-soft text-accent-ink'
                    : 'border-line bg-subtle/60 text-ink hover:bg-raised'
                }`}
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.name}
                    className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-line"
                  />
                ) : (
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-xs font-extrabold text-slate-950">
                    {user.name.trim().split(/\s+/u).slice(0, 2).map((p) => p[0] ?? '').join('').toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold">{user.name}</span>
                  <span className="block truncate text-[11px] text-muted">{user.district}</span>
                </span>
              </button>
            ) : (
              <button type="button" onClick={() => navigate(onAccount)} aria-current={section === 'account' ? 'page' : undefined} className={`${navItem} ${idle}`}>
                <LogIn aria-hidden="true" className="size-5 shrink-0" />
                Iniciar sesión
              </button>
            )}
            {user && (
              <button type="button" onClick={() => navigate(onPublications)} aria-current={section === 'mine' ? 'page' : undefined} className={`${navItem} ${section === 'mine' ? selected : idle}`}>
                <Layers3 aria-hidden="true" className="size-5 shrink-0" /> Mis publicaciones
              </button>
            )}
            {user && (
              <button type="button" onClick={() => navigate(onChats)} aria-current={section === 'chats' ? 'page' : undefined} className={`${navItem} ${section === 'chats' ? selected : idle}`}>
                <MessageCircle aria-hidden="true" className="size-5 shrink-0" /> Mensajes
              </button>
            )}
            {user && <button type="button" onClick={() => navigate(onOrders)} aria-current={section === 'orders' ? 'page' : undefined} className={`${navItem} ${section === 'orders' ? selected : idle}`}>
              <Package aria-hidden="true" className="size-5 shrink-0" /> Mis pedidos
              {pendingOrders > 0 && <span className="ml-auto rounded-md bg-accent-soft px-2 text-accent-ink" aria-label={`${pendingOrders} pedidos por revisar`}>{pendingOrders}</span>}
            </button>}
            {user?.role === 'admin' && (
              <button type="button" onClick={() => navigate(onAdmin)} className={`${navItem} ${idle}`}>
                <Shield aria-hidden="true" className="size-5 shrink-0" /> Administración
              </button>
            )}
          </div>
        </nav>
        <div className="mt-auto border-t border-line pt-3">
          <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-quiet">Apariencia</p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-subtle p-1">
            {appearances.map(({ value, label, icon: Icon }) => {
              const active = preference === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={(event) =>
                    changeTheme(value, { clientX: event.clientX, clientY: event.clientY })
                  }
                  className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold transition-all duration-200 ${
                    active
                      ? 'bg-surface text-ink shadow-xs ring-1 ring-line'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon
                    aria-hidden="true"
                    className={`size-3.5 transition-transform duration-300 ${active ? 'scale-110 text-amber-500' : ''}`}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (desktop) {
    return <aside className="fixed inset-y-0 left-0 z-30 w-60 border-r border-line">{renderMenu(false)}</aside>;
  }
  if (!mobileOpen) return null;

  return (
    <dialog
      id="publigo-navigation"
      ref={dialogRef}
      aria-label="Menú de PubliGo"
      onCancel={(event) => {
        event.preventDefault();
        closeMenu();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeMenu();
      }}
      className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[calc(100%_-_2rem)] max-w-80 border-0 p-0 backdrop:bg-black/60"
    >
      {renderMenu(true)}
    </dialog>
  );
}
