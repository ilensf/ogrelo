import { describe, expect, it } from 'vitest';
import { distanciaM, formatearDistancia } from '../src/lib/geo';
import { formatearTelefono, obtenerRestaurantes } from '../src/lib/datos';
import { textos } from '../src/i18n';

describe('geo', () => {
  it('distancia entre María Pita y la Torre de Hércules (~1,9 km)', () => {
    const d = distanciaM({ lat: 43.3709, lng: -8.3959 }, { lat: 43.3858, lng: -8.4065 });
    expect(d).toBeGreaterThan(1700);
    expect(d).toBeLessThan(2100);
  });
  it('formatearDistancia', () => {
    expect(formatearDistancia(3, 'es')).toBe('10 m');
    expect(formatearDistancia(347, 'gl')).toBe('350 m');
    expect(formatearDistancia(1234, 'es')).toBe('1,2 km');
    expect(formatearDistancia(12_400, 'gl')).toBe('12 km');
  });
});

describe('datos', () => {
  it('todos los restaurantes se resuelven en los dos idiomas', () => {
    for (const idioma of ['gl', 'es'] as const) {
      const rs = obtenerRestaurantes(idioma);
      expect(rs.length).toBeGreaterThan(0);
      for (const r of rs) expect(r.ciudadNombre).toBeTruthy();
    }
  });
  it('formatearTelefono', () => {
    expect(formatearTelefono('+34981907075')).toBe('981 90 70 75');
  });
});

describe('textos', () => {
  /** Recorre un objeto de textos y devuelve las rutas de sus claves. */
  const claves = (o: object, prefijo = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? claves(v, `${prefijo}${k}.`) : [`${prefijo}${k}`],
    );
  it('el gallego tiene las mismas claves que el castellano', () => {
    // `cocinas` solo se traduce al gallego: en castellano se usa la clave de los datos
    const sinCocinas = (l: string[]) => l.filter((k) => !k.startsWith('cocinas.')).sort();
    expect(sinCocinas(claves(textos('gl')))).toEqual(sinCocinas(claves(textos('es'))));
  });
  it('las listas del formulario tienen la misma longitud', () => {
    expect(textos('gl').correcciones.tipos.length).toBe(textos('es').correcciones.tipos.length);
  });
});
