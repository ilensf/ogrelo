<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Idioma } from '../i18n';
import { ahoraLocal, describirEstado, estadoAhora } from '../lib/horario';
import type { Cierre, Dia, Franja } from '../lib/tipos';

const props = defineProps<{ horario: Partial<Record<Dia, Franja[]>>; idioma: Idioma; cierres?: Cierre[] }>();
const ahora = ref<Date | null>(null);
let reloj: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  ahora.value = new Date();
  reloj = setInterval(() => (ahora.value = new Date()), 60_000);
  // Marca el día de hoy en la tabla de horario que pinta la página
  const hoy = ahoraLocal(ahora.value).dia;
  document.querySelector(`[data-dia="${hoy}"]`)?.classList.add('hoy');
});
onBeforeUnmount(() => clearInterval(reloj));

const estado = computed(() => (ahora.value ? estadoAhora(props.horario, ahora.value, props.cierres) : null));
const texto = computed(() => (estado.value && ahora.value ? describirEstado(estado.value, props.idioma, ahora.value, true) : ''));
const abierto = computed(() => !!estado.value?.abierto);
</script>

<template>
  <p class="estado" :class="{ abierto }" aria-live="polite">{{ texto }}</p>
</template>

<style scoped>
.estado {
  min-height: 1.5em;
  font-weight: 600;
  color: var(--tinta-suave);
}
.estado.abierto {
  color: var(--grelo);
}
</style>
