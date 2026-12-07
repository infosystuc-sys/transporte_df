import Anthropic from "@anthropic-ai/sdk";
import { canvasParaClaude, esPdf, LADO_LARGO_MAX_IA, renderizarPrimeraPagina } from "@/lib/cpe/render";
import { limpiarTextoIA } from "@/lib/ia/sanear";
import type { LineaLp, LpExtraido } from "./parser";

const numeroONull = { type: ["number", "null"] };
const textoONull = { type: ["string", "null"] };

const HERRAMIENTA_EXTRACCION = {
  name: "extraer_liquido_producto",
  description:
    "Extrae los datos de un Líquido Producto (comprobante cód. 060 de ARCA) con el que un cliente le liquida fletes de granos a una empresa de transporte.",
  input_schema: {
    type: "object" as const,
    properties: {
      numero: { ...textoONull, description: "Número del comprobante, ej. A0002-00007078." },
      fecha: { ...textoONull, description: "Fecha de emisión en formato yyyy-mm-dd." },
      emisor_cuit: { ...textoONull, description: "CUIT de quien emite el comprobante (encabezado), solo dígitos." },
      receptor_cuit: { ...textoONull, description: "CUIT del transportista al que se le liquida, solo dígitos." },
      cae: textoONull,
      lineas: {
        type: "array",
        description: "Una entrada por cada viaje (cada Carta de Porte) del detalle.",
        items: {
          type: "object",
          properties: {
            ctg: { type: "string", description: "Número de Carta de Porte / CTG de 11 dígitos." },
            kg: numeroONull,
            tarifa: { ...numeroONull, description: "Tarifa por tonelada." },
            km: numeroONull,
            total: { type: "number", description: "Importe del flete de esa línea, antes de descuentos." },
            comision: { type: "number", description: "Comisión por flete descontada en esa línea, en positivo (0 si no hay)." },
            otros_descuentos: { type: "number", description: "Otros descuentos de esa línea que no sean comisión, en positivo (0 si no hay)." },
          },
          required: ["ctg", "kg", "tarifa", "km", "total", "comision", "otros_descuentos"],
        },
      },
      neto_gravado: numeroONull,
      iva: numeroONull,
      total: numeroONull,
    },
    required: ["numero", "fecha", "emisor_cuit", "receptor_cuit", "cae", "lineas", "neto_gravado", "iva", "total"],
  },
};

/**
 * Tiempo máximo de la lectura con IA. La pantalla de carga tiene 60 s
 * (maxDuration): si la IA tarda más (un PDF largo), es mejor cortar acá y
 * mostrar un error claro que dejar al usuario sin respuesta.
 */
export const TIMEOUT_IA_MS = 45_000;

/**
 * Lo que se le manda a la IA. Un PDF va entero: el LP puede no estar en la
 * primera página (el de Aurorix trae primero su "Liquidación de fletes" y
 * después las cartas de porte). Una foto va como imagen.
 */
async function archivoParaClaude(buffer: Buffer): Promise<Anthropic.ContentBlockParam> {
  if (esPdf(buffer)) {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: buffer.toString("base64") } };
  }
  const imagen = canvasParaClaude(await renderizarPrimeraPagina(buffer, 2.5, LADO_LARGO_MAX_IA));
  return { type: "image", source: { type: "base64", media_type: imagen.media_type, data: imagen.data } };
}

/**
 * Fallback para un LP que el parser de texto no pudo leer (otro formato,
 * escaneado o foto). Devuelve null si no hay ANTHROPIC_API_KEY. Si la IA no
 * contesta en TIMEOUT_IA_MS, tira Anthropic.APIConnectionTimeoutError.
 */
export async function extraerLpConClaude(buffer: Buffer): Promise<LpExtraido | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  const archivo = await archivoParaClaude(buffer);

  const client = new Anthropic({ apiKey, timeout: TIMEOUT_IA_MS, maxRetries: 0 });
  const mensaje = await client.messages.create({
    model: "claude-opus-5",
    max_tokens: 4096,
    tools: [HERRAMIENTA_EXTRACCION],
    tool_choice: { type: "tool", name: "extraer_liquido_producto" },
    messages: [
      {
        role: "user",
        content: [
          archivo,
          {
            type: "text",
            text: "Este archivo es un Líquido Producto (cód. 060) con el que un cliente le liquida fletes de granos a un transportista. Si tiene varias páginas, puede traer además otros papeles (por ejemplo una \"Liquidación de fletes\" del cliente o las cartas de porte): leé solo el Líquido Producto (\"Cuenta de Venta y Líquido Producto\"), con su número, CAE y pie de totales, y no sumes viajes que figuren solo en los otros papeles. El detalle tiene una línea por viaje (propietario, producto, carta de porte o CTG, procedencia, destino, km, kg, tarifa, total) y, debajo de cada una, los descuentos de esa línea (por ejemplo \"Comisión por Flete\" en negativo). Completá una entrada de lineas por cada viaje, con sus descuentos en positivo. Los importes pueden venir con coma como separador de miles y punto decimal (1,054,800.00 = 1054800). Si un dato no está, poné null; no inventes valores.",
          },
        ],
      },
    ],
  });

  const uso = mensaje.content.find((b) => b.type === "tool_use");
  if (!uso || uso.type !== "tool_use") return null;
  const crudo = uso.input as LpExtraido;

  const digitos = (v: string | null) => limpiarTextoIA(v)?.replace(/[^0-9]/g, "") || null;
  const lineas: LineaLp[] = (crudo.lineas ?? [])
    .map((l) => ({ ...l, ctg: l.ctg.replace(/[^0-9]/g, ""), comision: l.comision ?? 0, otros_descuentos: l.otros_descuentos ?? 0 }))
    .filter((l) => l.ctg.length >= 10 && typeof l.total === "number");

  return {
    numero: limpiarTextoIA(crudo.numero),
    fecha: limpiarTextoIA(crudo.fecha),
    emisor_cuit: digitos(crudo.emisor_cuit),
    receptor_cuit: digitos(crudo.receptor_cuit),
    cae: limpiarTextoIA(crudo.cae),
    lineas,
    neto_gravado: crudo.neto_gravado,
    iva: crudo.iva,
    total: crudo.total,
  };
}
