import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { netoLinea, parseTextoLiquidoProducto, type LpExtraido } from "./parser";

const suma = (lp: LpExtraido, f: (l: LpExtraido["lineas"][number]) => number) =>
  Math.round(lp.lineas.reduce((s, l) => s + f(l), 0) * 100) / 100;

// Texto real que extrae unpdf del PDF del LP (página 1: "Liquidación de
// fletes" de Aurorix; página 2: la CVLP; después, el comienzo de la primera
// carta de porte). Trae fechas "1/12/2026", una línea con "34,5" TN, CPE
// "PYME 3 16", el origen "LOS6 JURIES", importes del pie con un decimal y el
// total sin "$".
test("Aurorix A0002-00000263 (01/12/2026, 19 viajes)", () => {
  const texto = readFileSync(path.join(process.cwd(), "fixtures/lp/aurorix-A0002-00000263.txt"), "utf8");
  const lp = parseTextoLiquidoProducto(texto);

  assert.equal(lp.numero, "A0002-00000263");
  assert.equal(lp.fecha, "2026-12-01");
  assert.equal(lp.receptor_cuit, "20230271020");
  assert.equal(lp.emisor_cuit, "30719082323");
  assert.equal(lp.cae, "52483221601343");

  assert.equal(lp.lineas.length, 19);
  assert.equal(suma(lp, (l) => l.total), 38743230);
  assert.equal(suma(lp, (l) => l.comision), 3099458.4);
  assert.equal(suma(lp, netoLinea), 35643771.6);
  assert.equal(lp.neto_gravado, 35643771.6);
  assert.equal(lp.iva, 7485192.03);
  assert.equal(lp.total, 43128963.63);

  const pinto = lp.lineas.find((l) => l.ctg === "10136241344");
  assert.deepEqual(
    pinto && { kg: pinto.kg, tarifa: pinto.tarifa, total: pinto.total },
    { kg: 34500, tarifa: 60000, total: 2070000 }
  );
  const pyme = lp.lineas.find((l) => l.ctg === "10135986270");
  assert.equal(pyme?.total, 1990800);
  assert.ok(lp.lineas.some((l) => l.ctg === "10136436080"), "renglón con el origen 'LOS6 JURIES'");
});

// Los PDF de estos dos LP no están en el repositorio. Los textos se
// reconstruyeron con el formato de Aurorix y los datos que quedaron guardados
// (CTG, toneladas, tarifas, comisión del 8 %, neto, IVA y total). Cubren los
// casos de esos LP: fechas con dos dígitos, subtotal sin decimales (196) y el
// neto con un solo decimal que en el 209 se leyó como 16.047.
test("Aurorix A0002-00000196 (reconstruido): importes sin decimales", () => {
  const texto = [
    "CUENTA DE VENTA Y LIQUIDO PRODUCTO",
    "N° 00002 - 00000196 ORIGINAL",
    "FECHA 05/11/2026",
    "FECHA CTG CPE ORIGEN DESTINO TN. TARIFA TOTAL $",
    "29/10/2026 10135873463 PV3 111 POZO HERRERA GUARDIA ESCOLTA 34,78 65000 2.260.700,00",
    "29/10/2026 10135873464 PV3 112 POZO HERRERA GUARDIA ESCOLTA 34,54 65000 2.245.100,00",
    "C.A.I N°: 52393220745600",
    "IVA: RESPONSABLE INCRIPTO CUIT: 20230271020 COND. DE VENTA: REMITO N°",
    "SUSUB TOTAL",
    "$4.505.800,00",
    "COMISION SEGUN CONVENIO OTRAS SUB TOTAL IVA % TOTAL NETO A",
    "$360.464 $4.145.336 $870.520,56 $5.015.856,56",
    "Carta de Porte Electrónica",
    "30719082323 - AURORIX S.A.S.",
  ].join("\n");
  const lp = parseTextoLiquidoProducto(texto);

  assert.equal(lp.numero, "A0002-00000196");
  assert.equal(lp.fecha, "2026-11-05");
  assert.equal(lp.lineas.length, 2);
  assert.equal(lp.lineas[0].kg, 34780);
  assert.equal(suma(lp, (l) => l.total), 4505800);
  assert.equal(suma(lp, (l) => l.comision), 360464);
  assert.equal(lp.neto_gravado, 4145336);
  assert.equal(lp.iva, 870520.56);
  assert.equal(lp.total, 5015856.56);
});

test("Aurorix A0002-00000209 (reconstruido): neto con un decimal", () => {
  const renglones: [string, number, number, string][] = [
    ["10135891151", 33.32, 65000, "2.165.800,00"],
    ["10135903530", 35.13, 65000, "2.283.450,00"],
    ["10135934242", 34.89, 63000, "2.198.070,00"],
    ["10135934194", 34.19, 63000, "2.153.970,00"],
    ["10135934107", 33.45, 63000, "2.107.350,00"],
    ["10135934861", 33.51, 63000, "2.111.130,00"],
    ["10135933452", 34.88, 63000, "2.197.440,00"],
    ["10136005114", 34.25, 65000, "2.226.250,00"],
  ];
  const texto = [
    "CUENTA DE VENTA Y LIQUIDO PRODUCTO",
    "N° 00002 - 00000209 ORIGINAL",
    "FECHA 29/10/2026",
    "FECHA CTG CPE ORIGEN DESTINO TN. TARIFA TOTAL $",
    ...renglones.map(([ctg, tn, tarifa, total]) => `29/10/2026 ${ctg} PV3 150 LOS JURIES TIMBUES ${String(tn).replace(".", ",")} ${tarifa} ${total}`),
    "C.A.I N°: 52393220745634",
    "IVA: RESPONSABLE INCRIPTO CUIT: 20230271020 COND. DE VENTA: REMITO N°",
    "SUSUB TOTAL",
    "$17.443.460,00",
    "COMISION SEGUN CONVENIO OTRAS SUB TOTAL IVA % TOTAL NETO A",
    "$1.395.476,8 $16.047.983,2 $3.370.076,47 $19.418.059,67",
    "Carta de Porte Electrónica",
    "30719082323 - AURORIX S.A.S.",
  ].join("\n");
  const lp = parseTextoLiquidoProducto(texto);

  assert.equal(lp.numero, "A0002-00000209");
  assert.equal(lp.lineas.length, 8);
  assert.equal(suma(lp, (l) => l.total), 17443460);
  assert.equal(suma(lp, (l) => l.comision), 1395476.8);
  assert.equal(lp.neto_gravado, 16047983.2);
  assert.equal(lp.iva, 3370076.47);
  assert.equal(lp.total, 19418059.67);
});
