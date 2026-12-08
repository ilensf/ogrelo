<script setup lang="ts" generic="V extends string | number">
// Desplegable con estilo propio (patrón ARIA «select-only combobox»).
// La lista nativa de <select> no admite estilos en Firefox ni Safari; esta sí.
// La lista se lleva a <body> para que no la recorte un panel con overflow.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId } from 'vue';

export interface OpcionDesplegable<T> {
  valor: T;
  etiqueta: string;
  deshabilitada?: boolean;
}

const props = defineProps<{
  opciones: OpcionDesplegable<V>[];
  etiqueta: string;
  /** La etiqueta solo la oyen los lectores de pantalla. */
  etiquetaOculta?: boolean;
  compacto?: boolean;
}>();
const modelo = defineModel<V>({ required: true });

const id = `desplegable-${useId()}`;
const abierto = ref(false);
const activo = ref(-1);
const montado = ref(false);
const boton = ref<HTMLButtonElement | null>(null);
const listaEl = ref<HTMLUListElement | null>(null);
const posicion = ref<Record<string, string>>({});

const indiceActual = computed(() => props.opciones.findIndex((o) => o.valor === modelo.value));
const textoActual = computed(() => props.opciones[indiceActual.value]?.etiqueta ?? '');

function colocar() {
  const r = boton.value?.getBoundingClientRect();
  if (!r) return;
  const margen = 8;
  const abajo = window.innerHeight - r.bottom - margen;
  const arriba = r.top - margen;
  const haciaArriba = abajo < 220 && arriba > abajo;
  const ancho = Math.max(r.width, 200);
  // Se alinea con el borde izquierdo del botón; si no cabe, con el derecho.
  let izquierda = r.left + ancho > window.innerWidth - margen ? r.right - ancho : r.left;
  izquierda = Math.max(margen, Math.min(izquierda, window.innerWidth - ancho - margen));
  posicion.value = {
    left: `${izquierda}px`,
    minWidth: `${r.width}px`,
    maxWidth: `calc(100vw - ${2 * margen}px)`,
    maxHeight: `${Math.min(360, (haciaArriba ? arriba : abajo) - 6)}px`,
    ...(haciaArriba ? { bottom: `${window.innerHeight - r.top + 6}px` } : { top: `${r.bottom + 6}px` }),
  };
}

function siguienteHabilitada(desde: number, paso: 1 | -1) {
  const n = props.opciones.length;
  for (let i = 1; i <= n; i++) {
    const j = desde + paso * i;
    if (j < 0 || j >= n) return desde;
    if (!props.opciones[j].deshabilitada) return j;
  }
  return desde;
}

async function abrir(destino = indiceActual.value) {
  if (abierto.value) return;
  colocar();
  abierto.value = true;
  activo.value = destino >= 0 && !props.opciones[destino]?.deshabilitada ? destino : siguienteHabilitada(-1, 1);
  await nextTick();
  verActivo();
}

function cerrar(devolverFoco = true) {
  if (!abierto.value) return;
  abierto.value = false;
  if (devolverFoco) boton.value?.focus();
}

function elegir(i: number) {
  const o = props.opciones[i];
  if (!o || o.deshabilitada) return;
  modelo.value = o.valor;
  cerrar();
}

function verActivo() {
  listaEl.value?.querySelector<HTMLElement>(`[data-i="${activo.value}"]`)?.scrollIntoView({ block: 'nearest' });
}

function mover(i: number) {
  activo.value = i;
  nextTick(verActivo);
}

// Escribir letras salta a la opción que empieza por ellas, como en <select>.
let busqueda = '';
let temporizador: ReturnType<typeof setTimeout> | undefined;
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
function buscarPorTeclas(letra: string) {
  busqueda += normalizar(letra);
  clearTimeout(temporizador);
  temporizador = setTimeout(() => (busqueda = ''), 600);
  const n = props.opciones.length;
  const desde = busqueda.length === 1 ? activo.value + 1 : activo.value;
  for (let k = 0; k < n; k++) {
    const i = (Math.max(desde, 0) + k) % n;
    const o = props.opciones[i];
    if (!o.deshabilitada && normalizar(o.etiqueta).startsWith(busqueda)) return i;
  }
  return -1;
}

function teclado(e: KeyboardEvent) {
  const { key } = e;
  if (!abierto.value) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
      e.preventDefault();
      abrir();
    } else if (key === 'Home' || key === 'End') {
      e.preventDefault();
      abrir(key === 'Home' ? siguienteHabilitada(-1, 1) : siguienteHabilitada(props.opciones.length, -1));
    } else if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = buscarPorTeclas(key);
      if (i >= 0) abrir(i);
    }
    return;
  }
  switch (key) {
    case 'ArrowDown':
      e.preventDefault();
      if (e.altKey) return;
      mover(siguienteHabilitada(activo.value, 1));
      break;
    case 'ArrowUp':
      e.preventDefault();
      if (e.altKey) return elegir(activo.value);
      mover(siguienteHabilitada(activo.value, -1));
      break;
    case 'Home':
      e.preventDefault();
      mover(siguienteHabilitada(-1, 1));
      break;
    case 'End':
      e.preventDefault();
      mover(siguienteHabilitada(props.opciones.length, -1));
      break;
    case 'PageDown':
      e.preventDefault();
      mover(Math.min(props.opciones.length - 1, activo.value + 8));
      break;
    case 'PageUp':
      e.preventDefault();
      mover(Math.max(0, activo.value - 8));
      break;
    case 'Enter':
    case ' ':
      e.preventDefault();
      elegir(activo.value);
      break;
    case 'Escape':
      // Solo cierra la lista, no el panel de filtros que la contiene.
      e.preventDefault();
      e.stopPropagation();
      cerrar();
      break;
    case 'Tab':
      elegir(activo.value);
      cerrar(false);
      break;
    default:
      if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const i = buscarPorTeclas(key);
        if (i >= 0) mover(i);
      }
  }
}

function fuera(e: PointerEvent) {
  const objetivo = e.target as Node;
  if (!abierto.value || boton.value?.contains(objetivo) || listaEl.value?.contains(objetivo)) return;
  cerrar(false);
}
// Si se desplaza la página (no la propia lista), se recoloca; al cambiar el tamaño, se cierra.
function alDesplazar(e: Event) {
  if (abierto.value && !listaEl.value?.contains(e.target as Node)) colocar();
}
function alRedimensionar() {
  cerrar(false);
}

onMounted(() => {
  montado.value = true;
  document.addEventListener('pointerdown', fuera);
  window.addEventListener('scroll', alDesplazar, true);
  window.addEventListener('resize', alRedimensionar);
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', fuera);
  window.removeEventListener('scroll', alDesplazar, true);
  window.removeEventListener('resize', alRedimensionar);
  clearTimeout(temporizador);
});
</script>

<template>
  <div class="desplegable" :class="{ compacto }">
    <span :id="`${id}-etiqueta`" :class="etiquetaOculta ? 'visualmente-oculto' : 'desplegable-etiqueta'">{{ etiqueta }}</span>
    <button
      ref="boton"
      type="button"
      role="combobox"
      class="desplegable-boton"
      :aria-labelledby="`${id}-etiqueta`"
      aria-haspopup="listbox"
      :aria-expanded="abierto"
      :aria-controls="`${id}-lista`"
      :aria-activedescendant="abierto && activo >= 0 ? `${id}-op-${activo}` : undefined"
      @click="abierto ? cerrar() : abrir()"
      @keydown="teclado"
      @blur="(e) => !listaEl?.contains(e.relatedTarget as Node) && cerrar(false)"
    >
      <span class="desplegable-valor">{{ textoActual }}</span>
      <svg class="flecha" :class="{ girada: abierto }" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z" /></svg>
    </button>
    <Teleport v-if="montado" to="body">
      <ul
        v-show="abierto"
        :id="`${id}-lista`"
        ref="listaEl"
        role="listbox"
        class="desplegable-lista"
        :aria-labelledby="`${id}-etiqueta`"
        tabindex="-1"
        :style="posicion"
        @mousedown.prevent
      >
        <li
          v-for="(o, i) in opciones"
          :id="`${id}-op-${i}`"
          :key="String(o.valor)"
          :data-i="i"
          role="option"
          class="desplegable-opcion"
          :class="{ activa: i === activo }"
          :aria-selected="o.valor === modelo"
          :aria-disabled="o.deshabilitada || undefined"
          @click="elegir(i)"
          @pointermove="!o.deshabilitada && (activo = i)"
        >
          <span>{{ o.etiqueta }}</span>
          <svg v-if="o.valor === modelo" class="marca" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 12-12-1.4-1.4z" /></svg>
        </li>
      </ul>
    </Teleport>
  </div>
</template>

<style scoped>
.desplegable-etiqueta {
  display: block;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--tinta-suave);
  margin-bottom: 0.4rem;
}
.desplegable-boton {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
  width: 100%;
  min-height: 46px;
  padding: 0.4em 0.7em 0.4em 0.9em;
  font: inherit;
  text-align: left;
  color: var(--tinta);
  background: var(--granito);
  border: 1.5px solid var(--linea);
  border-radius: var(--radio-s);
  cursor: pointer;
  transition: border-color 0.15s;
}
.desplegable-boton:hover,
.desplegable-boton[aria-expanded='true'] {
  border-color: var(--acento);
}
.desplegable-boton:focus-visible {
  outline: 3px solid var(--acento);
  outline-offset: 2px;
}
.desplegable-valor {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.flecha {
  flex: none;
  color: var(--tinta-suave);
  transition: transform 0.15s;
}
.flecha.girada {
  transform: rotate(180deg);
}
.compacto .desplegable-boton {
  width: auto;
  min-height: 36px;
  padding: 0 0.45em 0 0.75em;
  font-size: 0.9rem;
  font-weight: 600;
  background: transparent;
}
.desplegable-lista {
  position: fixed;
  /* Por encima del panel de filtros (1200) */
  z-index: 1500;
  margin: 0;
  padding: 0.35rem;
  list-style: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  font-family: var(--fuente);
  font-size: 0.95rem;
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: var(--radio-s);
  box-shadow: var(--sombra);
  scrollbar-width: thin;
}
.desplegable-opcion {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.6em 0.8em;
  color: var(--tinta);
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
}
.desplegable-opcion.activa {
  background: var(--granito-hondo);
}
.desplegable-opcion[aria-selected='true'] {
  font-weight: 600;
  color: var(--acento);
}
.desplegable-opcion[aria-selected='true'].activa {
  background: var(--acento-claro);
}
.desplegable-opcion[aria-disabled='true'] {
  color: var(--tinta-suave);
  opacity: 0.55;
  cursor: not-allowed;
}
.marca {
  flex: none;
}
@media (prefers-reduced-motion: reduce) {
  .flecha,
  .desplegable-boton {
    transition: none;
  }
}
</style>
