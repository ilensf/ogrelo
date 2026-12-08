import type { Cierre, Dia, Franja } from './tipos';
import { DIAS } from './etiquetas';
import { textos, type Idioma, type Textos } from '../i18n';

const aMin = (h: string) => {
  const [hh, mm] = h.split(':').map(Number);
  return hh * 60 + mm;
};

/** Hora local de Galicia, sea cual sea la zona del navegador. `fecha` va en formato AAAA-MM-DD. */
export function ahoraLocal(fecha = new Date()): { dia: Dia; minutos: number; fecha: string } {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  const parte = (t: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === t)!.value;
  const mapa: Record<string, Dia> = {
    Mon: 'lun', Tue: 'mar', Wed: 'mie', Thu: 'jue', Fri: 'vie', Sat: 'sab', Sun: 'dom',
  };
  return {
    dia: mapa[parte('weekday')],
    minutos: Number(parte('hour')) * 60 + Number(parte('minute')),
    fecha: `${parte('year')}-${parte('month')}-${parte('day')}`,
  };
}

/** Suma días a una fecha AAAA-MM-DD sin pasar por zonas horarias. */
export function sumarDias(fecha: string, n: number): string {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

function cierreEn(fecha: string, cierres: Cierre[] | undefined): Cierre | null {
  return cierres?.find((c) => c.desde <= fecha && fecha <= c.hasta) ?? null;
}

export type Estado =
  | { abierto: true; cierra: string }
  | {
      abierto: false;
      /** Hora de la próxima apertura, o null si no hay horario conocido. */
      abre: string | null;
      diaAbre: Dia | null;
      /** Días que faltan para esa apertura: 0 = hoy. */
      enDias: number | null;
      /** Cierre temporal en curso (vacaciones, obras). */
      cierre: Cierre | null;
    };

/** Hasta dónde se busca la próxima apertura: cubre cierres largos por vacaciones. */
const DIAS_BUSQUEDA = 60;

/** ¿Está abierto ahora? Tiene en cuenta franjas que cruzan la medianoche y cierres temporales. */
export function estadoAhora(horario: Partial<Record<Dia, Franja[]>>, fecha = new Date(), cierres?: Cierre[]): Estado {
  const { dia, minutos, fecha: hoy } = ahoraLocal(fecha);
  const iHoy = DIAS.indexOf(dia);
  const cierreHoy = cierreEn(hoy, cierres);

  if (!cierreHoy) {
    for (const [ini, fin] of horario[dia] ?? []) {
      const a = aMin(ini);
      const c = aMin(fin);
      const cruza = c <= a;
      if (minutos >= a && (cruza || minutos < c)) return { abierto: true, cierra: fin };
    }
  }
  // Franjas de ayer que se alargan pasada la medianoche (si ayer abrió)
  if (!cierreEn(sumarDias(hoy, -1), cierres)) {
    for (const [ini, fin] of horario[DIAS[(iHoy + 6) % 7]] ?? []) {
      const a = aMin(ini);
      const c = aMin(fin);
      if (c <= a && minutos < c) return { abierto: true, cierra: fin };
    }
  }

  // Próxima apertura. Llega hasta el mismo día de la semana que viene (i = 7): un local que
  // solo abre los lunes, visto un lunes después de cerrar, vuelve a abrir dentro de 7 días.
  const cerrado = { abierto: false as const, abre: null, diaAbre: null, enDias: null, cierre: cierreHoy };
  if (!DIAS.some((d) => horario[d]?.length)) return cerrado;
  for (let i = 0; i <= DIAS_BUSQUEDA; i++) {
    if (cierreEn(sumarDias(hoy, i), cierres)) continue;
    const d = DIAS[(iHoy + i) % 7];
    const franjas = [...(horario[d] ?? [])].sort((x, y) => aMin(x[0]) - aMin(y[0]));
    for (const [ini] of franjas) {
      if (i > 0 || aMin(ini) > minutos) return { ...cerrado, abre: ini, diaAbre: d, enDias: i };
    }
  }
  return cerrado;
}

/** «6 de enero» / «6 de xaneiro». */
export function fechaLarga(fecha: string, idioma: Idioma): string {
  return new Intl.DateTimeFormat(idioma, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${fecha}T12:00:00Z`),
  );
}

/** «noviembre de 2026» / «novembro de 2026», a partir de «2026-11». */
export function mesLargo(mes: string, idioma: Idioma): string {
  const [a, m] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat(idioma, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(a, m - 1, 15)),
  );
}

/** ¿Han pasado más de `meses` meses desde `mes` (AAAA-MM)? */
export function mesesDesde(mes: string, hoy = new Date()): number {
  const [a, m] = mes.split('-').map(Number);
  return (hoy.getUTCFullYear() - a) * 12 + (hoy.getUTCMonth() + 1 - m);
}

/**
 * Texto del estado para mostrar. `largo` es la versión de la ficha («Abierto ahora, cierra…»);
 * la corta, la de la lista («Abierto, cierra…»).
 */
export function describirEstado(e: Estado, idioma: Idioma, fecha = new Date(), largo = false): string {
  const t = textos(idioma);
  const h = t.horario;
  if (e.abierto) return largo ? h.abiertoAhora(e.cierra) : h.abierto(e.cierra);
  if (e.cierre) {
    const motivo = e.cierre.motivo ? t.motivosCierre[e.cierre.motivo] : null;
    return h.cerradoHasta(fechaLarga(e.cierre.hasta, idioma), motivo);
  }
  if (!e.abre || !e.diaAbre || e.enDias === null) return t.sinHorario;
  if (e.enDias === 0) return largo ? h.cerradoAhoraHoy(e.abre) : h.cerradoHoy(e.abre);
  if (e.enDias === 1) return h.cerradoManana(e.abre, largo);
  if (e.enDias < 7) {
    const dia = t.dias[e.diaAbre].toLowerCase();
    return largo ? h.cerradoAhoraDia(dia, e.abre) : h.cerradoDia(dia, e.abre);
  }
  return h.cerradoFecha(fechaLarga(sumarDias(ahoraLocal(fecha).fecha, e.enDias), idioma), e.abre, largo);
}

export function formatearFranjas(franjas: Franja[] | undefined, t: Textos): string {
  if (!franjas || franjas.length === 0) return t.horario.cerrado;
  return franjas.map(([a, c]) => `${a}–${c}`).join(t.horario.y);
}
