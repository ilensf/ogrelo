// Comprueba que restaurantes.json es coherente antes de compilar.
// Uso: npm run data:validar
import { readFileSync } from 'node:fs';

const leer = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const restaurantes = leer('../src/data/restaurantes.json');
const barrios = leer('../src/data/barrios.json');
const ciudades = leer('../src/data/ciudades.json');
const transporte = leer('../src/data/transporte.json');

const DIETAS = ['vegano', 'vegetariano', 'carta-vegana', 'buenas-opciones', 'alguna-opcion', 'tienda-vegana', 'tienda-opciones'];
const DIAS = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
const SERVICIOS = ['terraza', 'para-llevar', 'domicilio', 'pet-friendly', 'sin-gluten', 'accesible', 'wifi'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const MOTIVOS = ['vacaciones', 'obras'];
const MESES_PARA_REVISAR = 6; // igual que CONFIG.mesesParaRevisar en src/config.ts
// Distancia máxima al centro de su ciudad: detecta direcciones mal geocodificadas.
const RADIO_CIUDAD_KM = 8;

function distanciaKm(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const errores = [];
const avisos = [];
const ids = new Set();
const hoy = new Date();
const hoyIso = hoy.toISOString().slice(0, 10);
const aMin = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

/** Intervalos en minutos de la semana (0 = lunes 00:00), partiendo los que cruzan la medianoche. */
function intervalosSemana(horario) {
  const semana = 7 * 1440;
  const out = [];
  DIAS.forEach((d, i) => {
    for (const [ini, fin] of horario[d] ?? []) {
      const a = i * 1440 + aMin(ini);
      let c = i * 1440 + aMin(fin);
      if (c <= a) c += 1440;
      if (c > semana) out.push([a, semana, d], [0, c - semana, d]);
      else out.push([a, c, d]);
    }
  });
  return out.sort((x, y) => x[0] - y[0]);
}

for (const r of restaurantes) {
  const e = (msg) => errores.push(`${r.id ?? '(sin id)'}: ${msg}`);
  if (!/^[a-z0-9-]+$/.test(r.id ?? '')) e('id debe ser kebab-case');
  if (ids.has(r.id)) e('id repetido');
  ids.add(r.id);
  for (const campo of ['nombre', 'direccion', 'resumen']) if (!r[campo]) e(`falta ${campo}`);
  if (!DIETAS.includes(r.dieta)) e(`dieta desconocida "${r.dieta}"`);
  const ciudad = ciudades[r.ciudad];
  if (!ciudad) e(`ciudad desconocida "${r.ciudad}"`);
  if (r.barrio !== null && !barrios[r.barrio]) e(`barrio desconocido "${r.barrio}"`);
  if (![1, 2, 3, null].includes(r.precio)) e('precio debe ser 1, 2, 3 o null');
  if (r.telefono && !/^\+\d{11,12}$/.test(r.telefono)) e(`teléfono con formato raro: ${r.telefono}`);
  for (const url of [r.web, r.carta, r.enlaces?.happycow]) if (url && !/^https:\/\//.test(url)) e(`URL no https: ${url}`);
  for (const s of r.servicios ?? []) if (!SERVICIOS.includes(s)) e(`servicio desconocido "${s}"`);
  if (r.coords && ciudad && distanciaKm(r.coords, ciudad.centro) > RADIO_CIUDAD_KM) {
    e(`coordenadas a más de ${RADIO_CIUDAD_KM} km de ${ciudad.nombre}`);
  }
  let franjasValidas = true;
  for (const [dia, franjas] of Object.entries(r.horario ?? {})) {
    if (!DIAS.includes(dia)) e(`día desconocido "${dia}"`);
    for (const f of franjas)
      if (f.length !== 2 || !HORA.test(f[0]) || !HORA.test(f[1])) {
        e(`franja inválida en ${dia}: ${f}`);
        franjasValidas = false;
      }
  }
  if (franjasValidas) {
    const iv = intervalosSemana(r.horario ?? {});
    for (let i = 1; i < iv.length; i++) if (iv[i][0] < iv[i - 1][1]) e(`franjas solapadas (${iv[i - 1][2]} y ${iv[i][2]})`);
  }
  for (const c of r.cierres ?? []) {
    if (!FECHA.test(c.desde ?? '') || !FECHA.test(c.hasta ?? '')) e(`cierre con fechas inválidas: ${JSON.stringify(c)}`);
    else if (c.hasta < c.desde) e(`cierre que termina antes de empezar: ${c.desde} → ${c.hasta}`);
    else if (c.hasta < hoyIso) avisos.push(`${r.id}: cierre ya pasado (${c.desde} → ${c.hasta}), se puede borrar`);
    if (c.motivo !== undefined && !MOTIVOS.includes(c.motivo)) e(`motivo de cierre desconocido "${c.motivo}" (usa: ${MOTIVOS.join(', ')})`);
  }
  if (!MES.test(r.verificado ?? '')) e('falta `verificado` (AAAA-MM) o tiene mal formato');
  else {
    const [y, m] = r.verificado.split('-').map(Number);
    const meses = (hoy.getUTCFullYear() - y) * 12 + (hoy.getUTCMonth() + 1 - m);
    if (meses < 0) e(`verificado en el futuro (${r.verificado})`);
    else if (meses > MESES_PARA_REVISAR) avisos.push(`${r.id}: datos de hace ${meses} meses (${r.verificado}), toca revisarlos`);
  }
  for (const v of r.valoraciones ?? []) if (v.nota > v.max) e(`nota ${v.nota} mayor que el máximo ${v.max}`);
}

const sinCoords = restaurantes.filter((r) => !r.coords).map((r) => r.id);
const aprox = restaurantes.filter((r) => r.coords && !r.coords.exactas).length;
const borradores = restaurantes.filter((r) => r.borrador).map((r) => r.id);

// Traducciones al gallego: las que falten se muestran en castellano.
const gl = leer('../src/data/restaurantes.gl.json');
const sinGallego = restaurantes.filter((r) => !gl[r.id]?.resumen).map((r) => r.id);
const huerfanos = Object.keys(gl).filter((id) => !ids.has(id));
for (const id of huerfanos) errores.push(`${id}: traducción de un restaurante que no existe`);
for (const r of restaurantes) {
  if (gl[r.id] && (gl[r.id].destacados?.length ?? r.destacados.length) !== r.destacados.length) errores.push(`${r.id}: destacados con distinto número en gallego`);
}

// transporte.json se genera aparte: avisa si se ha quedado desfasado
for (const id of Object.keys(transporte.restaurantes ?? {}))
  if (!ids.has(id)) avisos.push(`transporte.json tiene «${id}», que ya no existe: vuelve a ejecutar data:transporte`);

if (errores.length) {
  console.error(`✗ ${errores.length} problema(s) en los datos:\n  ${errores.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ ${restaurantes.length} restaurantes válidos.`);
if (sinCoords.length) console.log(`  · Sin coordenadas (${sinCoords.length}): ${sinCoords.join(', ')}`);
if (aprox) console.log(`  · Con coordenadas aproximadas: ${aprox}. Ejecuta \`npm run data:geocodificar\` para afinarlas.`);
if (borradores.length) console.log(`  · Sin confirmar con el local (${borradores.length}): ${borradores.join(', ')}`);
if (sinGallego.length) console.log(`  · Sin traducir al gallego (${sinGallego.length}): ${sinGallego.join(', ')}`);
if (avisos.length) console.log(`  · Avisos:\n    ${avisos.join('\n    ')}`);
