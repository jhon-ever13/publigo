import { useEffect, useState } from 'react';
import { searchAllAds, type CatalogSearch } from './marketplace.js';

export interface SavedSearch {
  id: string;
  criteria: CatalogSearch;
  savedAt: number;
}

interface SavedItems {
  ads: string[];
  searches: SavedSearch[];
}

const key = 'publigo-saved-v1';
const emptySaved: SavedItems = { ads: [], searches: [] };
const emptyChecks = new Map<string, SavedSearchCheck | null>();

export interface SavedSearchCheck {
  count: number;
  checkedAt: number;
}

function readSaved(): Record<string, SavedItems> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return data as Record<string, SavedItems>;
  } catch {
    return {};
  }
}

export function useSavedMarketplace(userId?: string) {
  const scope = userId ? `user:${userId}` : 'guest';
  const [all, setAll] = useState(readSaved);
  const saved = all[scope] ?? emptySaved;

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(all));
    } catch {
      // Cuando el almacenamiento está bloqueado, los datos duran hasta recargar.
    }
  }, [all]);

  function update(change: (items: SavedItems) => SavedItems) {
    setAll((previous) => ({ ...previous, [scope]: change(previous[scope] ?? emptySaved) }));
  }

  return {
    ...saved,
    toggleAd(id: string) {
      update((items) => ({
        ...items,
        ads: items.ads.includes(id) ? items.ads.filter((adId) => adId !== id) : [id, ...items.ads],
      }));
    },
    saveSearch(criteria: CatalogSearch) {
      const id = JSON.stringify(criteria);
      const savedAt = Date.now();
      update((items) => ({
        ...items,
        searches: items.searches.some((item) => item.id === id)
          ? items.searches
          : [{ id, criteria, savedAt }, ...items.searches],
      }));
    },
    removeSearch(id: string) {
      update((items) => ({ ...items, searches: items.searches.filter((item) => item.id !== id) }));
    },
    markSearchSeen(id: string, checkedAt: number) {
      update((items) => ({
        ...items,
        searches: items.searches.map((item) => item.id === id ? { ...item, savedAt: Math.max(item.savedAt, checkedAt) } : item),
      }));
    },
  };
}

function creationTime(value: string) {
  return Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
}

export function useSavedSearchChecks(searches: SavedSearch[], userId?: string) {
  const [checks, setChecks] = useState(emptyChecks);
  const [checking, setChecking] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let current = true;
    let running = false;
    if (searches.length === 0) {
      setChecks(emptyChecks);
      setChecking(false);
      return;
    }

    async function check() {
      if (running || document.hidden) return;
      running = true;
      setChecking(true);
      const checkedAt = Date.now();
      const next = new Map<string, SavedSearchCheck | null>();
      for (const search of searches) {
        if (!current) return;
        try {
          const matches = await searchAllAds(search.criteria, () => current);
          const count = matches.filter((ad) => {
            const created = creationTime(ad.createdAt);
            return ad.userId !== userId && created > search.savedAt && created <= checkedAt;
          }).length;
          next.set(search.id, { count, checkedAt });
        } catch {
          next.set(search.id, null);
        }
      }
      if (current) {
        setChecks(next);
        setChecking(false);
      }
      running = false;
    }
    void check();
    const timer = window.setInterval(() => void check(), 300_000);
    const onVisible = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [searches, refresh, userId]);

  return { checks, checking, refreshChecks: () => setRefresh((value) => value + 1) };
}
