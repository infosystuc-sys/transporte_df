/** Alícuotas de IVA posibles en un LP: de 0 a 27 %. */
const ALICUOTA_MAX = 0.27;
const ALICUOTA_DEFECTO = 0.21;

const razonable = (iva: number, neto: number) => neto > 0 && iva / neto >= 0 && iva / neto <= ALICUOTA_MAX;

/**
 * Neto, IVA y alícuota con los que se guardan el LP y sus líneas (el IVA de
 * cada línea es su neto por la alícuota).
 *
 * Si el neto leído da una alícuota imposible, se leyó mal y se busca otro:
 * total - IVA o la suma de las líneas, el primero que dé una alícuota
 * posible. Pasó con el LP de Aurorix A0002-00000209: el neto se leyó como
 * 16.047,00 en vez de 16.047.983,20, la alícuota dio 210 en vez de 0,21 y
 * cada viaje quedó con un IVA unas 1.000 veces más grande.
 */
export function importesLp(
  lp: { neto_gravado: number | null; iva: number | null; total: number | null },
  sumaNetos: number
): { neto: number; iva: number; alicuota: number; corregido: boolean } {
  const neto = lp.neto_gravado ?? sumaNetos;
  const iva = lp.iva ?? neto * ALICUOTA_DEFECTO;
  if (neto > 0 && razonable(iva, neto)) return { neto, iva, alicuota: iva / neto, corregido: false };

  const candidatos = [lp.total != null && lp.iva != null ? lp.total - lp.iva : null, sumaNetos];
  for (const otro of candidatos) {
    if (otro != null && razonable(iva, otro)) return { neto: otro, iva, alicuota: iva / otro, corregido: true };
  }
  return { neto, iva, alicuota: ALICUOTA_DEFECTO, corregido: neto > 0 };
}
