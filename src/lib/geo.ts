import type { Idioma } from '../i18n';

export interface Punto {
  lat: number;
  lng: number;
}

/** Distancia en metros entre dos puntos (fórmula del haversine). */
export function distanciaM(a: Punto, b: Punto): number {
  const R = 6371000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** «350 m», «1,2 km», «12 km». */
export function formatearDistancia(m: number, idioma: Idioma): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return `${km.toLocaleString(idioma, { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}
