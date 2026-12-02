import { useEffect, useRef } from 'react';
import { Compass, Layers3, LogIn, Megaphone, Package, Plus, Search, Shield, UserRound, X } from 'lucide-react';
import type { AdType, UserDTO } from '@anunciaedge/shared';

const catalogViews = [
  { id: '', label: 'Todos', icon: Layers3 },
  { id: 'offer', label: 'Ofertas', icon: Package },
  { id: 'need', label: 'Solicitudes', icon: Search },
] as const;

export type AppSection = 'explore' | 'account' | 'mine' | 'boost';

interface SidebarProps {
  section: AppSection;
  catalogView: AdType | '';
  user: UserDTO | null;
  mobileOpen: boolean;
  onMobileClose: () => void;
  onExplore: (view: AdType | '') => void;
  onAccount: () => void;
  onPublications: () => void;
  onPublish: () => void;
  onAdmin: () => void;
}

const navItem = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300';
const selected = 'bg-white/10 text-white ring-1 ring-inset ring-white/15';
const idle = 'text-slate-200';

export function AppSidebar({
  section, catalogView, user, mobileOpen, onMobileClose, onExplore, onAccount, onPublications, onPublish, onAdmin,
}: SidebarProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const desktop = window.matchMedia('(min-width: 64rem)');
    function syncDialog() {
      if (!dialog) return;
      if (mobileOpen && !desktop.matches) {
        if (!dialog.open) dialog.showModal();
      } else if (dialog.open) {
        dialog.close();
      }
    }

    syncDialog();
    desktop.addEventListener('change', syncDialog);
    return () => desktop.removeEventListener('change', syncDialog);
  }, [mobileOpen]);

  function navigate(action: () => void) {
    if (dialogRef.current?.open) dialogRef.current.close();
    action();
  }

  function renderMenu(mobile: boolean) {
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-slate-950 px-4 pb-6 pt-5 text-white">
        <div className="mb-7 flex items-center justify-between gap-2 px-1">
          <button type="button" onClick={() => navigate(() => onExplore(''))} aria-label="PubliGo, explorar avisos" className="flex min-w-0 items-center gap-3 rounded-xl text-left">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-400 text-slate-950">
              <Megaphone aria-hidden="true" className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-xl font-extrabold tracking-tight">PubliGo</span>
              <span className="block text-xs font-medium text-slate-400">Ayacucho, Perú</span>
            </span>
          </button>
          {mobile && (
            <button type="button" autoFocus onClick={() => dialogRef.current?.close()} aria-label="Cerrar menú" className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-300 hover:bg-white/10">
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>

        <nav aria-label="Navegación principal" className="space-y-4">
          <button type="button" onClick={() => navigate(onPublish)} className="pg-primary w-full">
            <Plus aria-hidden="true" className="size-5" /> Publicar aviso
          </button>
          <div className="space-y-1">
            <button type="button" onClick={() => navigate(() => onExplore(''))} className={`${navItem} ${section === 'explore' ? selected : idle}`}>
              <Compass aria-hidden="true" className="size-5 shrink-0" /> Explorar
            </button>
            <ul className="ml-5 space-y-0.5 border-l border-slate-700 pl-3">
              {catalogViews.map(({ id, label, icon: Icon }) => {
                const active = section === 'explore' && catalogView === id;
                return (
                  <li key={id}>
                    <button type="button" onClick={() => navigate(() => onExplore(id))} aria-current={active ? 'page' : undefined}
                      className={`${navItem} ${active ? 'bg-amber-400/15 font-bold text-amber-200' : idle}`}>
                      <Icon aria-hidden="true" className="size-4 shrink-0" /> {label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="space-y-1 border-t border-slate-800 pt-4">
            <button type="button" onClick={() => navigate(onAccount)} aria-current={section === 'account' ? 'page' : undefined} className={`${navItem} ${section === 'account' || section === 'boost' ? selected : idle}`}>
              {user ? <UserRound aria-hidden="true" className="size-5 shrink-0" /> : <LogIn aria-hidden="true" className="size-5 shrink-0" />}
              {user ? 'Mi cuenta' : 'Iniciar sesión'}
            </button>
            {user && (
              <button type="button" onClick={() => navigate(onPublications)} aria-current={section === 'mine' ? 'page' : undefined} className={`${navItem} ${section === 'mine' ? selected : idle}`}>
                <Layers3 aria-hidden="true" className="size-5 shrink-0" /> Mis publicaciones
              </button>
            )}
            {user?.role === 'admin' && (
              <button type="button" onClick={() => navigate(onAdmin)} className={`${navItem} ${idle}`}>
                <Shield aria-hidden="true" className="size-5 shrink-0" /> Administración
              </button>
            )}
          </div>
        </nav>
      </div>
    );
  }

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-800 lg:block">{renderMenu(false)}</aside>
      <dialog
        id="publigo-navigation"
        ref={dialogRef}
        aria-label="Menú de PubliGo"
        onClose={onMobileClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialogRef.current?.close();
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[calc(100%_-_2rem)] max-w-80 border-0 p-0 backdrop:bg-slate-950/60 lg:hidden"
      >
        {renderMenu(true)}
      </dialog>
    </>
  );
}
