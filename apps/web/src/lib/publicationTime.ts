import { useEffect, useState } from 'react';
import type { AdDTO } from '@anunciaedge/shared';

const peruFormat = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'medium', timeStyle: 'short',
});
let serverOffset = NaN;

export function synchronizeClock(header: string | null) {
  const timestamp = Date.parse(header ?? '');
  if (Number.isFinite(timestamp)) serverOffset = timestamp - performance.now();
}

export function serverNow() {
  return serverOffset + performance.now();
}

export function useServerTime() {
  const [, render] = useState(0);
  useEffect(() => {
    const tick = () => { if (!document.hidden) render((value) => value + 1); };
    const interval = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return serverNow();
}

export function isPublicAd(ad: AdDTO, now = serverNow()) {
  return ad.status === 'active' && ad.moderationStatus === 'approved' && !ad.closedByOwner &&
    Date.parse(ad.startsAt) <= now && now < Date.parse(ad.expiresAt);
}

export function formatPeruTime(instant: string) {
  return peruFormat.format(new Date(utcInstant(instant)));
}

export function utcInstant(instant: string) {
  return instant.includes('T') ? instant : instant.replace(' ', 'T') + 'Z';
}

export function currentOwnerAd(ad: AdDTO, now: number): AdDTO {
  if (ad.status === 'expired' || !Number.isFinite(now)) return ad;
  if (Date.parse(ad.expiresAt) <= now) return { ...ad, status: 'expired' };
  if (ad.status === 'scheduled' && ad.moderationStatus === 'approved' && Date.parse(ad.startsAt) <= now) {
    return { ...ad, status: 'active' };
  }
  return ad;
}

export function fromPeruInput(local: string) {
  // A datetime-local control contains wall time. Peru uses UTC-05:00.
  return new Date(local + '-05:00').toISOString();
}

export function remainingTime(instant: string, now: number) {
  if (!Number.isFinite(now)) return 'Sincronizando hora…';
  const seconds = Math.ceil((Date.parse(instant) - now) / 1000);
  if (seconds <= 0) return 'Vencido';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  if (days > 0) return `Quedan ${days} d ${hours} h`;
  if (hours > 0) return `Quedan ${hours} h ${minutes} min`;
  return `Quedan ${minutes} min ${seconds % 60} s`;
}
