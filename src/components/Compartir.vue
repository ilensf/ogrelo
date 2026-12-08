<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { textos, type Idioma } from '../i18n';

/**
 * Botón «Compartir». En el móvil (y en los navegadores que lo admiten) abre el menú de compartir
 * del sistema; en el resto, un menú con copiar enlace, WhatsApp, Telegram y correo.
 */
const props = defineProps<{ url: string; titulo: string; texto: string; idioma: Idioma }>();
const t = textos(props.idioma).compartir;

const abierto = ref(false);
const aviso = ref('');
const raiz = ref<HTMLElement | null>(null);
let temporizador: ReturnType<typeof setTimeout> | undefined;

const mensaje = computed(() => `${props.texto} ${props.url}`);
const enlaces = computed(() => [
  { nombre: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(mensaje.value)}` },
  {
    nombre: 'Telegram',
    href: `https://t.me/share/url?url=${encodeURIComponent(props.url)}&text=${encodeURIComponent(props.texto)}`,
  },
  {
    nombre: t.correo,
    href: `mailto:?subject=${encodeURIComponent(props.titulo)}&body=${encodeURIComponent(mensaje.value)}`,
  },
]);

function avisar(texto: string) {
  aviso.value = texto;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => (aviso.value = ''), 2500);
}

async function compartir() {
  const datos = { title: props.titulo, text: props.texto, url: props.url };
  if (typeof navigator.share === 'function' && (navigator.canShare?.(datos) ?? true)) {
    try {
      await navigator.share(datos);
      return;
    } catch (e) {
      // Si la persona cierra el menú del sistema no hay que hacer nada; si falla, usamos el nuestro
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  abierto.value = !abierto.value;
}

async function copiar() {
  try {
    await navigator.clipboard.writeText(props.url);
    avisar(t.copiado);
  } catch {
    // Sin permiso de portapapeles: se deja el enlace seleccionado para copiarlo a mano
    window.prompt(t.copiarAMano, props.url);
  }
  abierto.value = false;
}

function alClicFuera(e: MouseEvent) {
  if (abierto.value && raiz.value && !raiz.value.contains(e.target as Node)) abierto.value = false;
}
function alTeclear(e: KeyboardEvent) {
  if (e.key === 'Escape' && abierto.value) {
    abierto.value = false;
    raiz.value?.querySelector<HTMLButtonElement>('.boton-compartir')?.focus();
  }
}
onMounted(() => {
  document.addEventListener('click', alClicFuera);
  document.addEventListener('keydown', alTeclear);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', alClicFuera);
  document.removeEventListener('keydown', alTeclear);
  clearTimeout(temporizador);
});
</script>

<template>
  <div ref="raiz" class="compartir">
    <button
      type="button"
      class="boton boton-compartir"
      :aria-expanded="abierto"
      aria-controls="menu-compartir"
      @click="compartir"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          fill="currentColor"
          d="M18 16.1c-.8 0-1.5.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3c0 .2 0 .5.1.7L8 9.8C7.5 9.3 6.8 9 6 9c-1.7 0-3 1.3-3 3s1.3 3 3 3c.8 0 1.5-.3 2-.8l7.1 4.2c-.1.2-.1.4-.1.6 0 1.6 1.3 2.9 2.9 2.9s2.9-1.3 2.9-2.9-1.2-2.9-2.8-2.9z"
        />
      </svg>
      {{ t.boton }}
    </button>
    <div v-show="abierto" id="menu-compartir" class="menu">
      <button type="button" class="opcion" @click="copiar">{{ t.copiar }}</button>
      <a v-for="e in enlaces" :key="e.nombre" class="opcion" :href="e.href" target="_blank" rel="noopener" @click="abierto = false">
        {{ e.nombre }}
      </a>
    </div>
    <span class="aviso" role="status" aria-live="polite">{{ aviso }}</span>
  </div>
</template>

<style scoped>
.compartir {
  position: relative;
  display: inline-flex;
}
.menu {
  position: absolute;
  z-index: 20;
  top: calc(100% + 6px);
  left: 0;
  min-width: 13rem;
  display: grid;
  padding: 0.35rem;
  background: var(--papel);
  border: 1.5px solid var(--linea);
  border-radius: var(--radio-s);
  box-shadow: var(--sombra);
}
.opcion {
  display: block;
  width: 100%;
  padding: 0.6em 0.8em;
  font: inherit;
  font-weight: 500;
  text-align: left;
  color: var(--tinta);
  text-decoration: none;
  background: none;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.opcion:hover,
.opcion:focus-visible {
  background: var(--acento-claro);
}
.aviso {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  white-space: nowrap;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--grelo);
  pointer-events: none;
}
</style>
