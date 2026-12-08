import { describe, expect, it } from 'vitest';
import { ahoraLocal, describirEstado, estadoAhora, formatearFranjas, mesLargo, mesesDesde, sumarDias } from '../src/lib/horario';
import { textos } from '../src/i18n';
import type { Dia, Franja } from '../src/lib/tipos';

/** Instante a partir de la hora de pared en Galicia. En diciembre, Madrid está en UTC+1. */
const invierno = (fechaHora: string) => new Date(`${fechaHora}:00+01:00`);
// 2026-12-07 es lunes
const LUN = '2026-12-07';

type Horario = Partial<Record<Dia, Franja[]>>;
const comidasYCenas: Horario = {
  lun: [['13:00', '16:00'], ['20:00', '23:30']],
  mar: [['13:00', '16:00'], ['20:00', '23:30']],
};
const diario: Horario = Object.fromEntries(
  (['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'] as Dia[]).map((d) => [d, [['13:00', '16:00']] as Franja[]]),
);

describe('ahoraLocal', () => {
  it('usa la hora de Madrid aunque el instante venga en UTC', () => {
    // 23:30 UTC del lunes = 00:30 del martes en Madrid
    expect(ahoraLocal(new Date('2026-12-07T23:30:00Z'))).toEqual({ dia: 'mar', minutos: 30, fecha: '2026-12-08' });
  });
  it('respeta el horario de verano', () => {
    expect(ahoraLocal(new Date('2027-07-05T12:00:00Z')).minutos).toBe(14 * 60);
  });
});

describe('estadoAhora', () => {
  it('abierto dentro de una franja', () => {
    expect(estadoAhora(comidasYCenas, invierno(`${LUN}T14:00`))).toEqual({ abierto: true, cierra: '16:00' });
  });

  it('la hora de cierre ya cuenta como cerrado', () => {
    expect(estadoAhora(comidasYCenas, invierno(`${LUN}T16:00`)).abierto).toBe(false);
  });

  it('entre comida y cena, abre hoy por la noche', () => {
    expect(estadoAhora(comidasYCenas, invierno(`${LUN}T17:00`))).toMatchObject({ abierto: false, abre: '20:00', diaAbre: 'lun', enDias: 0 });
  });

  it('franja que cruza la medianoche', () => {
    const bar: Horario = { vie: [['17:00', '02:30']] };
    expect(estadoAhora(bar, invierno('2026-12-12T01:00'))).toEqual({ abierto: true, cierra: '02:30' });
    expect(estadoAhora(bar, invierno('2026-12-12T03:00')).abierto).toBe(false);
  });

  it('domingo por la noche que cruza al lunes (cambio de semana)', () => {
    expect(estadoAhora({ dom: [['22:00', '01:00']] }, invierno('2026-12-14T00:30')).abierto).toBe(true);
  });

  it('cierre a medianoche (00:00) cuenta hasta el final del día', () => {
    const tarde: Horario = { lun: [['08:00', '00:00']] };
    expect(estadoAhora(tarde, invierno(`${LUN}T23:59`)).abierto).toBe(true);
    expect(estadoAhora(tarde, invierno('2026-12-08T00:01')).abierto).toBe(false);
  });

  it('un local que solo abre un día, visto ese día después de cerrar, abre dentro de 7 días', () => {
    expect(estadoAhora({ lun: [['13:00', '16:00']] }, invierno(`${LUN}T17:00`))).toMatchObject({
      abierto: false,
      abre: '13:00',
      diaAbre: 'lun',
      enDias: 7,
    });
  });

  it('sin horario: cerrado y sin próxima apertura', () => {
    expect(estadoAhora({}, invierno(`${LUN}T14:00`))).toMatchObject({ abierto: false, abre: null, enDias: null });
  });

  describe('cierres temporales', () => {
    it('cerrado en horario normal si hay un cierre ese día', () => {
      const cierres = [{ desde: LUN, hasta: '2026-12-10', motivo: 'vacaciones' as const }];
      expect(estadoAhora(diario, invierno(`${LUN}T14:00`), cierres)).toMatchObject({
        abierto: false,
        abre: '13:00',
        diaAbre: 'vie',
        enDias: 4,
        cierre: cierres[0],
      });
    });

    it('la franja nocturna del día anterior no cuenta si ese día estaba cerrado', () => {
      const bar: Horario = { dom: [['22:00', '02:00']], lun: [['22:00', '02:00']] };
      expect(estadoAhora(bar, invierno(`${LUN}T01:00`), [{ desde: '2026-12-06', hasta: '2026-12-06' }]).abierto).toBe(false);
    });

    it('un cierre largo se salta hasta la primera apertura tras él', () => {
      const e = estadoAhora(diario, invierno('2026-12-20T10:00'), [{ desde: '2026-12-20', hasta: '2027-01-06' }]);
      expect(e).toMatchObject({ abierto: false, enDias: 18, diaAbre: 'jue' });
    });

    it('cierres que ya pasaron no afectan', () => {
      expect(estadoAhora(diario, invierno(`${LUN}T14:00`), [{ desde: '2026-11-01', hasta: '2026-11-15' }]).abierto).toBe(true);
    });
  });
});

describe('describirEstado', () => {
  const t = invierno(`${LUN}T17:00`);
  const cerrado = { abierto: false as const, cierre: null };

  it('castellano: corto y largo', () => {
    expect(describirEstado({ abierto: true, cierra: '16:00' }, 'es', t)).toBe('Abierto, cierra a las 16:00');
    expect(describirEstado({ abierto: true, cierra: '01:00' }, 'es', t, true)).toBe('Abierto ahora, cierra a la 01:00');
    expect(describirEstado({ ...cerrado, abre: '20:00', diaAbre: 'lun', enDias: 0 }, 'es', t)).toBe('Cerrado, abre a las 20:00');
    expect(describirEstado({ ...cerrado, abre: '13:00', diaAbre: 'mar', enDias: 1 }, 'es', t, true)).toBe(
      'Cerrado ahora, abre mañana a las 13:00',
    );
    expect(describirEstado({ ...cerrado, abre: '13:00', diaAbre: 'jue', enDias: 3 }, 'es', t)).toBe('Cerrado, abre el jueves a las 13:00');
    expect(describirEstado({ ...cerrado, abre: '13:00', diaAbre: 'lun', enDias: 7 }, 'es', t)).toBe(
      'Cerrado, abre el 14 de diciembre a las 13:00',
    );
  });

  it('gallego', () => {
    expect(describirEstado({ abierto: true, cierra: '16:00' }, 'gl', t)).toBe('Aberto, pecha ás 16:00');
    expect(describirEstado({ ...cerrado, abre: '13:00', diaAbre: 'mar', enDias: 1 }, 'gl', t)).toBe('Pechado, abre mañá ás 13:00');
    expect(describirEstado({ ...cerrado, abre: '13:00', diaAbre: 'lun', enDias: 7 }, 'gl', t)).toBe(
      'Pechado, abre o 14 de decembro ás 13:00',
    );
  });

  it('cierre temporal con motivo, en los dos idiomas', () => {
    const e = estadoAhora({ lun: [['13:00', '16:00']] }, t, [{ desde: LUN, hasta: '2027-01-06', motivo: 'vacaciones' }]);
    expect(describirEstado(e, 'es', t)).toBe('Cerrado por vacaciones hasta el 6 de enero');
    expect(describirEstado(e, 'gl', t)).toBe('Pechado por vacacións ata o 6 de xaneiro');
  });

  it('sin horario', () => {
    expect(describirEstado({ ...cerrado, abre: null, diaAbre: null, enDias: null }, 'es', t)).toBe(textos('es').sinHorario);
  });
});

describe('utilidades', () => {
  it('sumarDias cruza meses y años', () => {
    expect(sumarDias('2026-12-30', 3)).toBe('2027-01-02');
    expect(sumarDias('2027-03-01', -1)).toBe('2027-02-28');
  });
  it('mesLargo', () => {
    expect(mesLargo('2026-11', 'es')).toBe('noviembre de 2026');
    expect(mesLargo('2026-11', 'gl')).toBe('novembro de 2026');
  });
  it('mesesDesde', () => {
    expect(mesesDesde('2026-11', new Date('2027-05-15'))).toBe(6);
    expect(mesesDesde('2026-11', new Date('2027-06-15'))).toBe(7);
  });
  it('formatearFranjas', () => {
    expect(formatearFranjas(undefined, textos('gl'))).toBe('Pechado');
    expect(formatearFranjas([['13:00', '16:00'], ['20:00', '23:30']], textos('es'))).toBe('13:00–16:00 y 20:00–23:30');
  });
});
