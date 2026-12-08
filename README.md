# O Grelo: dónde comer vegetariano y vegano en Galicia

Directorio estático de restaurantes veganos, vegetarianos y con opciones vegetales de Galicia, hecho con
**Astro 7** y **islas de Vue 3**. Mapa con **Leaflet + OpenStreetMap** (sin claves de API).

Cada restaurante tiene: nivel de oferta vegetal, cocina, ciudad, precio, horario estructurado (con
«abierto ahora»), teléfono para reservar, web/carta si existen y su ubicación en el mapa. Donde hay
datos, también barrio, aparcamiento y paradas de bus cercanas.

## Desarrollo

```bash
pnpm install
pnpm dev           # http://localhost:4321
pnpm test          # tests de horario, textos y datos (Vitest)
pnpm build         # valida los datos y genera dist/
```

Vercel compila la rama `main` en cada push.

## Mantener los datos

- **`verificado`** (`"2026-11"`): mes en que se comprobaron horario, teléfono y precios. Actualízalo al
  revisar un local; pasados 6 meses, la ficha avisa de que puede haber cambiado. En los locales con
  `borrador: true` la ficha dice que los datos aún no están confirmados con el local.
- **`cierres`** (opcional): `[{ "desde": "2026-12-24", "hasta": "2027-01-06", "motivo": "vacaciones" }]`,
  fechas incluidas; `motivo` puede ser `vacaciones` u `obras`. Cuenta para «abierto ahora» y sale en la ficha.
- `pnpm data:validar` (también antes de cada build) para los errores; los avisos (cierres pasados, datos
  antiguos) no paran el build.

## Correcciones de los usuarios

`/correcciones/` (y `/es/correcciones/`) es un formulario que envía por Web3Forms: los mensajes llegan por
correo sin que la dirección aparezca en la web. La clave está en `src/config.ts`; con `null`, el formulario
y los enlaces «Avísanos» desaparecen. Cada ficha enlaza al formulario con el local ya elegido.
