<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Mapa from './Mapa.vue';
import Desplegable from './Desplegable.vue';
import type { MargenMapa, PuntoMapa } from './Mapa.vue';
import { etiquetaCocina, textos, type Idioma } from '../i18n';
import { DIETAS, SERVICIOS, esTienda } from '../lib/etiquetas';
import { describirEstado, estadoAhora, type Estado } from '../lib/horario';
import { distanciaM, formatearDistancia, type Punto } from '../lib/geo';
import type { Dieta, RestauranteVista, Servicio } from '../lib/tipos';

const props = defineProps<{ restaurantes: RestauranteVista[]; base: string; idioma: Idioma }>();
const t = textos(props.idioma);

// Las tiendas veganas van aparte: «Comer» lista los restaurantes y «Comprar» las tiendas.
const modo = ref<'comer' | 'comprar'>('comer');
const hayTiendas = computed(() => props.restaurantes.some((r) => esTienda(r.dieta)));
const lista = computed(() => props.restaurantes.filter((r) => esTienda(r.dieta) === (modo.value === 'comprar')));

type Orden = 'recomendado' | 'cerca' | 'abierto' | 'nota' | 'nombre';
const ORDENES: Orden[] = ['recomendado', 'cerca', 'abierto', 'nota', 'nombre'];

// --- Filtros ---------------------------------------------------------------
const texto = ref('');
const dietas = ref<Dieta[]>([]);
const barrio = ref('');
const cocina = ref('');
const precioMax = ref<0 | 1 | 2 | 3>(0);
const servicios = ref<Servicio[]>([]);
const soloAbiertos = ref(false);

// --- Panel sobre el mapa ------------------------------------------------------
// En móvil el mapa ocupa la pantalla y la lista es una hoja que se arrastra desde abajo
// entre tres alturas: solo asoma, media pantalla o casi entera. En pantallas anchas,
// lista y mapa van lado a lado, sin hoja.
type AlturaHoja = 'baja' | 'media' | 'alta';
const ANCHO_ESCRITORIO = 960;
/** Lo que queda libre arriba para la cabecera flotante. */
const HUECO_CABECERA = 72;
const alturaHoja = ref<AlturaHoja>('media');
const ancho = ref(true);
const panel = ref<HTMLElement | null>(null);
const altoPanel = ref(0);
const altoVentana = ref(800);
/** Altura en px mientras se arrastra; null cuando no. */
const arrastre = ref<number | null>(null);

function alturasHoja(): Record<AlturaHoja, number> {
  const max = altoVentana.value - HUECO_CABECERA;
  return { baja: Math.min(122, max), media: Math.round(altoVentana.value * 0.5), alta: max };
}
const estiloPanel = computed(() => {
  if (ancho.value) return undefined;
  const h = arrastre.value ?? alturasHoja()[alturaHoja.value];
  return { height: `${h}px` };
});
const margenMapa = computed<MargenMapa>(() =>
  ancho.value
    ? { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 }
    : { arriba: HUECO_CABECERA, derecha: 0, abajo: altoPanel.value, izquierda: 0 },
);

let inicioY = 0;
let inicioAlto = 0;
let movido = false;
let ignorarClic = false;
function asaPulsada(e: PointerEvent) {
  if (ancho.value) return;
  inicioY = e.clientY;
  inicioAlto = panel.value?.offsetHeight ?? alturasHoja()[alturaHoja.value];
  movido = false;
  arrastre.value = inicioAlto;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function asaMovida(e: PointerEvent) {
  if (arrastre.value === null) return;
  const dy = inicioY - e.clientY;
  if (Math.abs(dy) > 6) movido = true;
  const a = alturasHoja();
  arrastre.value = Math.max(a.baja, Math.min(a.alta, inicioAlto + dy));
}
function asaSoltada() {
  if (arrastre.value === null) return;
  const h = arrastre.value;
  arrastre.value = null;
  if (!movido) return;
  ignorarClic = true;
  const a = alturasHoja();
  alturaHoja.value = (Object.keys(a) as AlturaHoja[]).reduce((m, k) => (Math.abs(a[k] - h) < Math.abs(a[m] - h) ? k : m), 'media');
}
/** Clic o teclado en el asa: sube un nivel, y desde arriba vuelve a media pantalla. */
function asaClic() {
  if (ignorarClic) {
    ignorarClic = false;
    return;
  }
  alturaHoja.value = alturaHoja.value === 'alta' ? 'media' : alturaHoja.value === 'media' ? 'alta' : 'media';
}
function medir() {
  ancho.value = matchMedia(`(min-width: ${ANCHO_ESCRITORIO}px)`).matches;
  altoVentana.value = panel.value?.parentElement?.clientHeight || innerHeight;
}
let observadorPanel: ResizeObserver | null = null;
/** Si el foco entra en la lista con la hoja bajada, se sube para que se vea. */
function subirSiBaja() {
  if (!ancho.value && alturaHoja.value === 'baja') alturaHoja.value = 'media';
}

// El panel de filtros se monta en <body>: el foco entra en él al abrirlo y vuelve al botón al cerrarlo.
const botonFiltros = ref<HTMLButtonElement | null>(null);
const hojaEl = ref<HTMLElement | null>(null);
const resaltado = ref<string | null>(null);
const hojaAbierta = ref(false);
/** En pantallas anchas el panel de filtros se abre bajo su botón, alineado a la derecha. */
const posicionHoja = ref<Record<string, string> | undefined>();
function alternarFiltros() {
  const b = botonFiltros.value;
  if (!hojaAbierta.value && ancho.value && b) {
    const r = b.getBoundingClientRect();
    posicionHoja.value = { top: `${r.bottom + scrollY + 8}px`, right: `${document.documentElement.clientWidth - r.right}px` };
  } else if (!ancho.value) {
    posicionHoja.value = undefined;
  }
  hojaAbierta.value = !hojaAbierta.value;
}
const orden = ref<Orden>('recomendado');
const enfoque = ref<{ id: string; n: number } | null>(null);

// --- Más cerca de mí ----------------------------------------------------------
// La ubicación se queda en el navegador: no va en la URL ni se envía a ningún sitio.
const ubicacion = ref<Punto | null>(null);
const avisoUbicacion = ref('');
let ordenPrevio: Orden = 'recomendado';
/** Si no hay ubicación, se vuelve al orden anterior dejando visible el motivo. */
let conservarAviso = false;
function renunciar(aviso: string) {
  conservarAviso = true;
  orden.value = ordenPrevio;
  avisoUbicacion.value = aviso;
}
function pedirUbicacion() {
  if (ubicacion.value) return;
  if (!('geolocation' in navigator)) return renunciar(t.directorio.ubicacion.noDisponible);
  avisoUbicacion.value = t.directorio.ubicacion.buscando;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      avisoUbicacion.value = '';
      ubicacion.value = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    },
    (err) => renunciar(err.code === err.PERMISSION_DENIED ? t.directorio.ubicacion.sinPermiso : t.directorio.ubicacion.fallo),
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
  );
}
const distancias = computed<Record<string, number>>(() => {
  const u = ubicacion.value;
  if (!u || orden.value !== 'cerca') return {};
  return Object.fromEntries(lista.value.filter((r) => r.coords).map((r) => [r.id, distanciaM(u, r.coords!)]));
});

// La hora solo se conoce en el navegador; hasta entonces no mostramos estado.
const ahora = ref<Date | null>(null);
let reloj: ReturnType<typeof setInterval> | undefined;

const conteoDieta = computed(() => {
  const c: Record<string, number> = {};
  for (const r of lista.value) c[r.dieta] = (c[r.dieta] ?? 0) + 1;
  return c;
});

const barrios = computed(() => {
  const m = new Map<string, string>();
  for (const r of lista.value) if (r.barrio && r.barrioNombre) m.set(r.barrio, r.barrioNombre);
  return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], props.idioma));
});
const variasCiudades = computed(() => new Set(lista.value.map((r) => r.ciudad)).size > 1);
const lugar = (r: RestauranteVista) => (variasCiudades.value ? r.ciudadNombre : (r.barrioNombre ?? r.ciudadNombre));
const dietasPresentes = computed(() => DIETAS.filter((x) => conteoDieta.value[x]));
const cocinas = computed(() =>
  [...new Set(lista.value.flatMap((r) => r.cocina))].sort((a, b) =>
    etiquetaCocina(t, a).localeCompare(etiquetaCocina(t, b), props.idioma),
  ),
);

// Opciones de los desplegables
const opcionesBarrio = computed(() => [
  { valor: '', etiqueta: t.directorio.todosBarrios },
  ...barrios.value.map(([valor, etiqueta]) => ({ valor, etiqueta })),
]);
const opcionesCocina = computed(() => [
  { valor: '', etiqueta: t.directorio.cualquiera },
  ...cocinas.value.map((c) => ({ valor: c, etiqueta: etiquetaCocina(t, c) })),
]);
const opcionesPrecio: { valor: 0 | 1 | 2 | 3; etiqueta: string }[] = [
  { valor: 0, etiqueta: t.directorio.cualquiera },
  { valor: 1, etiqueta: t.directorio.soloEconomicos },
  { valor: 2, etiqueta: t.directorio.hastaMedio },
];
const opcionesOrden = computed(() =>
  ORDENES.map((k) => ({ valor: k, etiqueta: t.directorio.orden[k], deshabilitada: k === 'abierto' && !ahora.value })),
);

const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const estados = computed<Record<string, Estado>>(() => {
  if (!ahora.value) return {};
  const res: Record<string, Estado> = {};
  for (const r of lista.value) res[r.id] = estadoAhora(r.horario, ahora.value, r.cierres);
  return res;
});

const filtrados = computed(() => {
  const q = normalizar(texto.value.trim());
  return lista.value.filter((r) => {
    if (q) {
      const cocinas = r.cocina.flatMap((c) => [c, etiquetaCocina(t, c)]).join(' ');
      const pajar = normalizar([r.nombre, r.resumen, cocinas, r.destacados.join(' '), r.barrioNombre ?? '', r.ciudadNombre].join(' '));
      if (!pajar.includes(q)) return false;
    }
    if (dietas.value.length && !dietas.value.includes(r.dieta)) return false;
    if (barrio.value && r.barrio !== barrio.value) return false;
    if (cocina.value && !r.cocina.includes(cocina.value)) return false;
    if (precioMax.value && (!r.precio || r.precio > precioMax.value)) return false;
    if (servicios.value.some((s) => !r.servicios.includes(s))) return false;
    if (soloAbiertos.value && ahora.value && !estados.value[r.id]?.abierto) return false;
    return true;
  });
});

const puntuacion = (r: RestauranteVista) => {
  const v = r.valoraciones[0];
  return v ? v.nota / v.max : -1;
};
const visibles = computed(() => {
  const l = [...filtrados.value];
  if (orden.value === 'abierto' && ahora.value) l.sort((a, b) => Number(!!estados.value[b.id]?.abierto) - Number(!!estados.value[a.id]?.abierto));
  else if (orden.value === 'nota') l.sort((a, b) => puntuacion(b) - puntuacion(a));
  else if (orden.value === 'nombre') l.sort((a, b) => a.nombre.localeCompare(b.nombre, props.idioma));
  else if (orden.value === 'cerca' && ubicacion.value) {
    // Más cerca primero; los que no tienen ubicación, al final
    const d = distancias.value;
    l.sort((a, b) => (d[a.id] ?? Infinity) - (d[b.id] ?? Infinity));
  }
  return l;
});

const abiertosAhora = computed(() => Object.values(estados.value).filter((e) => e.abierto).length);

const puntos = computed<PuntoMapa[]>(() =>
  filtrados.value
    .filter((r) => r.coords)
    .map((r) => ({
      id: r.id,
      nombre: r.nombre,
      dieta: r.dieta,
      lat: r.coords!.lat,
      lng: r.coords!.lng,
      exactas: r.coords!.exactas,
      url: fichaUrl(r.id),
    })),
);
const sinUbicar = computed(() => filtrados.value.filter((r) => !r.coords).length);

const numExtras = computed(() => (barrio.value ? 1 : 0) + (cocina.value ? 1 : 0) + (precioMax.value ? 1 : 0) + servicios.value.length);

const hayFiltros = computed(
  () =>
    !!texto.value || dietas.value.length > 0 || !!barrio.value || !!cocina.value || precioMax.value > 0 ||
    servicios.value.length > 0 || soloAbiertos.value,
);

function limpiar() {
  texto.value = '';
  dietas.value = [];
  barrio.value = '';
  cocina.value = '';
  precioMax.value = 0;
  servicios.value = [];
  soloAbiertos.value = false;
}

function verEnMapa(id: string) {
  resaltado.value = id;
  if (!ancho.value) alturaHoja.value = 'baja';
  enfoque.value = { id, n: (enfoque.value?.n ?? 0) + 1 };
}

/** Desde el mapa: se marca el sitio y la lista se desplaza hasta él. */
function seleccionarDesdeMapa(id: string) {
  resaltado.value = id;
  document.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function alEscape(e: KeyboardEvent) {
  if (e.key === 'Escape') hojaAbierta.value = false;
}

function leerHash() {
  if (location.hash === '#mapa') alturaHoja.value = 'baja';
  else if (location.hash === '#directorio') alturaHoja.value = 'media';
}

function alternar<T>(lista: T[], v: T): T[] {
  return lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v];
}

function fichaUrl(id: string) {
  return `${props.base}restaurante/${id}/`;
}

function textoEstado(id: string): string {
  const e = estados.value[id];
  return e && ahora.value ? describirEstado(e, props.idioma, ahora.value) : '';
}

const nota = (r: RestauranteVista) => r.valoraciones[0];

// --- Filtros en la URL, para poder compartir una búsqueda --------------------
function leerUrl() {
  const p = new URLSearchParams(location.search);
  texto.value = p.get('q') ?? '';
  dietas.value = (p.get('dieta')?.split(',') ?? []).filter((d): d is Dieta => DIETAS.includes(d as Dieta));
  barrio.value = p.get('barrio') ?? '';
  cocina.value = p.get('cocina') ?? '';
  precioMax.value = (Number(p.get('precio')) || 0) as 0 | 1 | 2 | 3;
  servicios.value = (p.get('servicios')?.split(',').filter(Boolean) ?? []) as Servicio[];
  soloAbiertos.value = p.get('abierto') === '1';
  modo.value = p.get('tipo') === 'tiendas' && hayTiendas.value ? 'comprar' : 'comer';
  const o = p.get('orden') as Orden | null;
  // «Más cerca» no se restaura desde la URL: pediría la ubicación nada más entrar.
  orden.value = o && ORDENES.includes(o) && o !== 'cerca' ? o : 'recomendado';
}
function escribirUrl() {
  const p = new URLSearchParams();
  if (texto.value) p.set('q', texto.value);
  if (dietas.value.length) p.set('dieta', dietas.value.join(','));
  if (barrio.value) p.set('barrio', barrio.value);
  if (cocina.value) p.set('cocina', cocina.value);
  if (precioMax.value) p.set('precio', String(precioMax.value));
  if (servicios.value.length) p.set('servicios', servicios.value.join(','));
  if (soloAbiertos.value) p.set('abierto', '1');
  if (modo.value === 'comprar') p.set('tipo', 'tiendas');
  if (orden.value !== 'recomendado' && orden.value !== 'cerca') p.set('orden', orden.value);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

onMounted(() => {
  watch(hojaAbierta, async (abierta) => {
    await nextTick();
    if (abierta) hojaEl.value?.querySelector<HTMLElement>('.cerrar')?.focus();
    else botonFiltros.value?.focus();
  });
  medir();
  addEventListener('resize', medir);
  observadorPanel = new ResizeObserver(() => (altoPanel.value = panel.value?.offsetHeight ?? 0));
  if (panel.value) observadorPanel.observe(panel.value);
  leerUrl();
  leerHash();
  addEventListener('hashchange', leerHash);
  addEventListener('keydown', alEscape);
  ahora.value = new Date();
  reloj = setInterval(() => (ahora.value = new Date()), 60_000);
  // Al cambiar entre comer y comprar, los filtros de uno no valen para el otro.
  watch(modo, () => {
    dietas.value = [];
    barrio.value = '';
    cocina.value = '';
    precioMax.value = 0;
    resaltado.value = null;
  });
  watch([texto, dietas, barrio, cocina, precioMax, servicios, soloAbiertos, orden, modo], escribirUrl, { deep: true });
  watch(orden, (nuevo, viejo) => {
    if (nuevo === 'cerca') {
      ordenPrevio = viejo;
      pedirUbicacion();
    } else if (conservarAviso) {
      conservarAviso = false;
    } else {
      avisoUbicacion.value = '';
    }
  });
});
onBeforeUnmount(() => {
  removeEventListener('resize', medir);
  observadorPanel?.disconnect();
  clearInterval(reloj);
  removeEventListener('hashchange', leerHash);
  removeEventListener('keydown', alEscape);
});
</script>

<template>
  <section id="directorio" class="directorio" :data-altura="ancho ? undefined : alturaHoja">
    <div ref="panel" class="panel" :class="{ arrastrando: arrastre !== null }" :style="estiloPanel">
      <button
        type="button"
        class="asa"
        @pointerdown="asaPulsada"
        @pointermove="asaMovida"
        @pointerup="asaSoltada"
        @pointercancel="asaSoltada"
        @click="asaClic"
      >
        <span class="asa-barra" aria-hidden="true"></span>
        <span class="asa-texto">{{ alturaHoja === 'alta' ? t.directorio.hojaBajar : t.directorio.hojaSubir }}</span>
      </button>
      <!-- El buscador queda fijo arriba del panel: se ve aunque la hoja esté bajada -->
      <div class="panel-fijo">
        <div class="barra-fila">
          <form class="buscador" role="search" @submit.prevent>
            <svg class="lupa" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z" /></svg>
            <label>
              <span class="visualmente-oculto">{{ t.directorio.buscarEtiqueta }}</span>
              <input v-model="texto" type="search" :placeholder="t.directorio.buscarEjemplo" />
            </label>
          </form>
          <button
            ref="botonFiltros"
            type="button"
            class="boton-filtros"
            :aria-expanded="hojaAbierta"
            aria-controls="hoja-filtros"
            @click="alternarFiltros"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3 5h18v2H3V5zm4 6h10v2H7v-2zm3 6h4v2h-4v-2z" /></svg>
            {{ t.directorio.filtros }}
            <span v-if="numExtras" class="insignia">{{ numExtras }}</span>
          </button>
        </div>
      </div>
      <div class="desplazable" @focusin="subirSiBaja">
        <div class="panel-cabecera"><slot name="cabecera" /></div>
        <div class="barra">
          <div v-if="hayTiendas" class="chips" role="group" :aria-label="t.directorio.modo">
            <button type="button" class="chip" :aria-pressed="modo === 'comer'" @click="modo = 'comer'">{{ t.directorio.modoComer }}</button>
            <button type="button" class="chip" :aria-pressed="modo === 'comprar'" @click="modo = 'comprar'">{{ t.directorio.modoComprar }}</button>
          </div>

          <div v-if="dietasPresentes.length > 1" class="chips" role="group" :aria-label="t.directorio.tipoSitio">
            <button
              type="button"
              class="chip chip--abierto"
              :aria-pressed="soloAbiertos"
              :disabled="!ahora"
              @click="soloAbiertos = !soloAbiertos"
            >
              <span class="vivo" aria-hidden="true"></span>
              {{ t.directorio.abiertoAhora }}<span v-if="ahora" class="cuenta">{{ abiertosAhora }}</span>
            </button>
            <span class="separador" aria-hidden="true"></span>
            <button
              v-for="d in dietasPresentes"
              :key="d"
              type="button"
              class="chip chip--dieta"
              :class="`d-${d}`"
              :aria-pressed="dietas.includes(d)"
              :title="t.dietas[d].descripcion"
              @click="dietas = alternar(dietas, d)"
            >
              <span class="punto" aria-hidden="true"></span>
              {{ t.dietas[d].nombre }}
              <span class="cuenta">{{ conteoDieta[d] }}</span>
            </button>
          </div>

        </div>

        <div class="lista-cabecera">
          <p aria-live="polite">
            <strong>{{ filtrados.length }}</strong>
            {{ t.directorio.sitios(filtrados.length) }}<template v-if="hayFiltros && filtrados.length !== lista.length">{{ ` ${t.directorio.de} ${lista.length}` }}</template>
            <button v-if="hayFiltros" type="button" class="enlace" @click="limpiar">{{ t.directorio.quitar }}</button>
          </p>
          <Desplegable v-model="orden" class="orden" :etiqueta="t.directorio.ordenar" etiqueta-oculta compacto :opciones="opcionesOrden" />
        </div>
        <p v-if="avisoUbicacion" class="aviso-ubicacion" role="status">{{ avisoUbicacion }}</p>

        <ol class="lista">
          <li
            v-for="r in visibles"
            :key="r.id"
            class="fila"
            :class="[`d-${r.dieta}`, { 'fila--activa': resaltado === r.id }]"
            :data-id="r.id"
            @mouseenter="resaltado = r.id"
            @mouseleave="resaltado = null"
            @focusin="resaltado = r.id"
          >
            <a class="fila-enlace" :href="fichaUrl(r.id)">
              <span class="avatar" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 2C6 7 4 12 5.5 17c1 3.3 3.8 5 6.5 5s5.5-1.7 6.5-5C20 12 18 7 12 2z" /></svg>
              </span>
              <span class="fila-texto">
                <span class="fila-nombre">{{ r.nombre }}</span>
                <span class="fila-meta">
                  {{ r.cocina.map((c) => etiquetaCocina(t, c)).join(', ') }} · {{ lugar(r) }}
                  <span v-if="r.precio" :title="t.precios[r.precio]">· {{ '€'.repeat(r.precio) }}</span>
                </span>
                <span class="fila-pie">
                  <span class="etq">{{ t.dietas[r.dieta].corto }}</span>
                  <span v-if="distancias[r.id] !== undefined" class="distancia">{{ t.directorio.aDistancia(formatearDistancia(distancias[r.id], idioma)) }}</span>
                  <span
                    v-if="ahora"
                    class="estado"
                    :class="estados[r.id]?.abierto ? 'estado--abierto' : 'estado--cerrado'"
                  >{{ textoEstado(r.id) }}</span>
                </span>
              </span>
              <span v-if="nota(r)" class="nota-chip" :title="t.directorio.notaFuente(nota(r).fuente, nota(r).nota.toLocaleString(idioma), nota(r).max)">
                ★ {{ nota(r).nota.toLocaleString(idioma) }}
              </span>
            </a>
            <button v-if="r.coords" type="button" class="localizar" @click="verEnMapa(r.id)">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" /></svg>
              <span class="visualmente-oculto">{{ t.directorio.verEnMapa(r.nombre) }}</span>
            </button>
          </li>
          <li v-if="filtrados.length === 0" class="vacio">
            <p>{{ t.directorio.vacio }}</p>
            <button type="button" class="boton" @click="limpiar">{{ t.directorio.quitar }}</button>
          </li>
        </ol>
        <p v-if="sinUbicar" class="nota-mapa nota-mapa--movil">{{ t.directorio.sinUbicar(sinUbicar) }}</p>
        <slot name="pie" />
      </div>
    </div>

    <!-- El mapa va después de la lista: con el teclado se llega antes al buscador que a los marcadores -->
    <div id="mapa" class="panel-mapa">
      <Mapa :a-pantalla="!ancho" :leyenda="ancho" :margen="margenMapa" :puntos="puntos" :idioma="idioma" :resaltado="resaltado" :enfocar="enfoque" @seleccionar="seleccionarDesdeMapa" />
    </div>
    <p v-if="sinUbicar" class="nota-mapa nota-mapa--ancho">{{ t.directorio.sinUbicar(sinUbicar) }}</p>

    <Teleport v-if="hojaAbierta" to="body">
      <div class="telon" @click="hojaAbierta = false"></div>
      <div id="hoja-filtros" ref="hojaEl" class="hoja" :style="posicionHoja" role="dialog" :aria-label="t.directorio.masFiltros">
        <div class="hoja-cabecera">
          <h2>{{ t.directorio.filtros }}</h2>
          <button type="button" class="cerrar" :aria-label="t.directorio.cerrarFiltros" @click="hojaAbierta = false">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z" /></svg>
          </button>
        </div>
        <div class="fila-selects">
          <Desplegable v-if="barrios.length > 1" v-model="barrio" :etiqueta="t.directorio.barrio" :opciones="opcionesBarrio" />
          <Desplegable v-if="modo === 'comer'" v-model="cocina" :etiqueta="t.directorio.cocina" :opciones="opcionesCocina" />
          <Desplegable v-if="modo === 'comer'" v-model="precioMax" :etiqueta="t.directorio.precio" :opciones="opcionesPrecio" />
        </div>
        <fieldset class="grupo">
          <legend>{{ t.directorio.necesito }}</legend>
          <div class="chips">
            <button
              v-for="sv in SERVICIOS"
              :key="sv"
              type="button"
              class="chip"
              :aria-pressed="servicios.includes(sv)"
              @click="servicios = alternar(servicios, sv)"
            >
              {{ t.servicios[sv] }}
            </button>
          </div>
        </fieldset>
        <div class="hoja-pie">
          <button type="button" class="enlace" :disabled="!hayFiltros" @click="limpiar">{{ t.directorio.quitarTodos }}</button>
          <button type="button" class="boton boton--principal" @click="hojaAbierta = false">
            {{ t.directorio.ver(filtrados.length) }}
          </button>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.directorio {
  position: relative;
  height: 100%;
}

/* --- Mapa a toda la pantalla y panel encima --- */
.panel-mapa {
  position: absolute;
  inset: 0;
  z-index: 1;
}
/* En móvil, hoja que sube desde abajo; su altura la fija el script */
.panel {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  z-index: 2;
  background: var(--granito);
  border-radius: 24px 24px 0 0;
  box-shadow: 0 -6px 24px rgba(40, 35, 20, 0.16);
  transition: height 0.25s ease;
}
.panel.arrastrando {
  transition: none;
}
.asa {
  flex: none;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 4px;
  width: 100%;
  height: 46px;
  font: inherit;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--tinta-suave);
  padding: 0;
  background: none;
  border: 0;
  border-radius: 24px 24px 0 0;
  cursor: grab;
  touch-action: none;
}
.asa-barra {
  width: 44px;
  height: 5px;
  border-radius: 3px;
  background: var(--grelo-vacio);
}
.panel-fijo {
  flex: none;
  padding: 0 1rem 0.75rem;
}
.desplazable {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0 1rem 1.5rem;
  scrollbar-width: thin;
  scrollbar-color: var(--linea) transparent;
}
.nota-mapa--ancho {
  display: none;
}
/* En pantallas anchas, la disposición de siempre: buscador y filtros arriba, lista y mapa
   lado a lado. El panel y su zona desplazable se disuelven en la rejilla (display: contents). */
@media (min-width: 960px) {
  .directorio {
    display: grid;
    grid-template-columns: minmax(380px, 460px) minmax(0, 1fr);
    grid-template-rows: auto auto auto auto auto minmax(0, 1fr) auto;
    column-gap: 1rem;
  }
  .panel,
  .desplazable {
    display: contents;
  }
  .asa,
  .nota-mapa--movil {
    display: none;
  }
  .directorio .panel-cabecera {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  .directorio .panel-fijo {
    grid-column: 1 / -1;
    grid-row: 2;
    padding: 0;
  }
  .directorio .barra {
    grid-column: 1 / -1;
    grid-row: 3;
    margin-top: 0.6rem;
  }
  .directorio .lista-cabecera {
    grid-column: 1;
    grid-row: 4;
    margin-top: 0.75rem;
  }
  .directorio .aviso-ubicacion {
    grid-column: 1;
    grid-row: 5;
  }
  .directorio .lista {
    grid-column: 1;
    grid-row: 6;
    min-height: 0;
    overflow-y: auto;
    margin-top: 0.5rem;
    padding: 2px 4px 1rem 2px;
    align-content: start;
    scrollbar-width: thin;
    scrollbar-color: var(--linea) transparent;
    overscroll-behavior: contain;
  }
  .directorio .panel-mapa {
    position: relative;
    inset: auto;
    grid-column: 2;
    grid-row: 4 / 7;
    margin-top: 0.75rem;
    display: flex;
    flex-direction: column;
  }
  .directorio .panel-mapa > :first-child {
    flex: 1;
    min-height: 0;
  }
  .directorio .nota-mapa--ancho {
    display: block;
    grid-column: 2;
    grid-row: 7;
    margin-top: 0.4rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .panel {
    transition: none;
  }
}

/* --- Más cerca de mí --- */
.aviso-ubicacion {
  margin: 0 0 0.5rem;
  font-size: 0.88rem;
  color: var(--tinta-suave);
}
.distancia {
  font-weight: 600;
  color: var(--tinta);
}

/* --- Barra superior --- */
.barra {
  position: relative;
  display: grid;
  gap: 0.6rem;
}
.barra-fila {
  display: flex;
  gap: 0.5rem;
}
.buscador {
  position: relative;
  flex: 1;
}
.buscador label {
  display: block;
}
.lupa {
  position: absolute;
  left: 1rem;
  top: 50%;
  transform: translateY(-50%);
  color: var(--tinta-suave);
  pointer-events: none;
}
.buscador input {
  width: 100%;
  height: 50px;
  padding: 0 1em 0 2.9rem;
  font: inherit;
  font-size: 1rem;
  color: var(--tinta);
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: 999px;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.buscador input:focus {
  outline: none;
  border-color: var(--acento);
  box-shadow: 0 0 0 4px var(--acento-claro);
}
.boton-filtros {
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
  height: 50px;
  padding: 0 1.2em;
  font: inherit;
  font-weight: 600;
  color: var(--tinta);
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: 999px;
  cursor: pointer;
}
.boton-filtros:hover,
.boton-filtros[aria-expanded='true'] {
  border-color: var(--tinta);
}
.insignia {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  font-size: 0.78rem;
  color: var(--sobre-acento);
  background: var(--acento);
  border-radius: 999px;
}

.chips {
  display: flex;
  gap: 0.4rem;
  overflow-x: auto;
  scrollbar-width: none;
  padding-bottom: 2px;
}
.chips::-webkit-scrollbar {
  display: none;
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
  height: 40px;
  padding: 0 0.95em;
  font: inherit;
  font-size: 0.92rem;
  font-weight: 500;
  color: var(--tinta);
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.chip:hover:not(:disabled) {
  border-color: var(--tinta-suave);
}
.chip[aria-pressed='true'] {
  background: var(--tinta);
  color: var(--papel);
  border-color: var(--tinta);
}
.chip--dieta .punto {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--d-punto);
}
.chip--dieta[aria-pressed='true'] {
  background: var(--d-fondo);
  color: var(--d-texto);
  border-color: var(--d-punto);
}
.chip:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.cuenta {
  font-size: 0.8rem;
  opacity: 0.7;
}
.separador {
  flex: none;
  width: 1px;
  margin: 6px 0.2rem;
  background: var(--linea);
}
.vivo {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--grelo);
}

/* --- Panel de filtros avanzados --- */
.telon {
  position: fixed;
  inset: 0;
  z-index: 1100;
  background: rgba(25, 22, 15, 0.4);
}
.hoja {
  position: fixed;
  z-index: 1200;
  left: 0;
  right: 0;
  bottom: 0;
  max-height: 85dvh;
  overflow: auto;
  display: grid;
  gap: 1.1rem;
  padding: 1.25rem 1.25rem 1.5rem;
  background: var(--papel);
  border-radius: 24px 24px 0 0;
  box-shadow: var(--sombra-alta);
}
.hoja-cabecera {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.hoja-cabecera h2 {
  font-size: 1.3rem;
}
.cerrar {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  color: var(--tinta);
  background: var(--granito-hondo);
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}
.hoja-pie {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
@media (min-width: 960px) {
  .telon {
    background: transparent;
  }
  /* Bajo el botón de filtros; top y right los pone el script */
  .hoja {
    position: absolute;
    left: auto;
    bottom: auto;
    width: 440px;
    max-height: none;
    border: 1px solid var(--linea);
    border-radius: var(--radio);
  }
}
.grupo {
  border: 0;
  padding: 0;
  margin: 0;
}
legend {
  display: block;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--tinta-suave);
  margin-bottom: 0.4rem;
}
.hoja .chips {
  flex-wrap: wrap;
  overflow: visible;
}
.fila-selects {
  display: grid;
  gap: 0.75rem;
}
.enlace {
  padding: 0;
  margin-left: 0.6em;
  font: inherit;
  font-weight: 600;
  color: var(--acento);
  background: none;
  border: 0;
  text-decoration: underline;
  cursor: pointer;
}
.enlace:disabled {
  opacity: 0.4;
  cursor: default;
}
.hoja-pie .enlace {
  margin: 0;
}

.nota-mapa {
  font-size: 0.82rem;
  color: var(--tinta-suave);
}

/* --- Lista --- */
.lista-cabecera {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  color: var(--tinta-suave);
}
.lista-cabecera strong {
  color: var(--tinta);
}
.lista {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
}

.fila {
  position: relative;
  display: flex;
  align-items: stretch;
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: var(--radio);
  transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
}
.fila:hover,
.fila--activa {
  border-color: var(--d-punto);
  box-shadow: var(--sombra);
}
.fila-enlace {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.85rem;
  padding: 0.8rem 0.5rem 0.8rem 0.85rem;
  text-decoration: none;
  border-radius: var(--radio);
}
.avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: var(--d-texto);
  background: var(--d-fondo);
  border-radius: 14px;
}
.fila-texto {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}
.fila-nombre {
  font-size: 1.1rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}
.fila-meta {
  font-size: 0.86rem;
  color: var(--tinta-suave);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fila-pie {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.6rem;
  margin-top: 3px;
  font-size: 0.82rem;
  font-weight: 500;
}
.nota-chip {
  flex: none;
  align-self: flex-start;
  padding: 0.1em 0.55em;
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--tinta);
  background: var(--granito-hondo);
  border-radius: 999px;
}
.estado--abierto {
  color: var(--grelo);
  font-weight: 600;
}
.estado--cerrado {
  color: var(--tinta-suave);
}
.localizar {
  flex: none;
  align-self: center;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: 0.5rem;
  color: var(--tinta-suave);
  background: transparent;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}
.localizar:hover {
  color: var(--sobre-acento);
  background: var(--acento);
}
.vacio {
  padding: 2rem 1.25rem;
  background: var(--papel);
  border: 1.5px dashed var(--linea);
  border-radius: var(--radio);
  display: grid;
  gap: 1rem;
  justify-items: start;
}
</style>
