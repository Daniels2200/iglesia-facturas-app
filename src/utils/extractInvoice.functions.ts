import { createServerFn } from "@tanstack/react-start";

function parseRetryDelaySeconds(errorBody: unknown): number | null {
  const retryDelay = (errorBody as { error?: { details?: Array<{ retryDelay?: string }> } })?.error?.details?.find(
    (d) => typeof d?.retryDelay === "string",
  )?.retryDelay;
  if (!retryDelay) return null;
  const match = retryDelay.match(/^(\d+)s$/);
  return match ? Number(match[1]) : null;
}

async function listGenerateContentModels(apiKey: string): Promise<string[]> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
  if (!res.ok) return [];
  const json = (await res.json()) as {
    models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
  };

  return (json.models ?? [])
    .filter((m) => m.name && m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name as string);
}

function isModelCompatibleWithFileInput(modelName: string): boolean {
  // Exclude audio/text specialized models that reject image/pdf inline_data.
  return !/(tts|embedding|aqa|transcribe|speech)/i.test(modelName);
}

function toNumber(value: unknown): number {
  const raw = String(value ?? "").trim();
  if (!raw) return 0;
  const normalized = raw
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function extractDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function resolveAutorizacion(inv: Record<string, unknown>): string {
  const raw =
    inv.autorizacion ??
    inv.numeroAutorizacion ??
    inv.numAutorizacion ??
    inv.claveAcceso ??
    "";
  return extractDigits(raw);
}

function resolveIdProv(inv: Record<string, unknown>): string {
  const candidates = [
    inv.idProv,
    inv.ruc,
    inv.rucEmisor,
    inv.rucProveedor,
    inv.identificacionProveedor,
    inv.identificacionEmisor,
    inv.documentoProveedor,
  ];

  for (const candidate of candidates) {
    const digits = extractDigits(candidate);
    // Prefer RUC length (13), fallback to CI (10)
    if (digits.length === 13) return digits;
    if (digits.length === 10) return digits;
  }

  return "";
}

function resolveProveedorRazonSocial(inv: Record<string, unknown>): string {
  const candidates = [
    inv.proveedorRazonSocial,
    inv.razonSocial,
    inv.razonSocialEmisor,
    inv.nombreComercial,
    inv.proveedor,
    inv.emisor,
  ];

  for (const candidate of candidates) {
    const text = String(candidate ?? "").trim();
    if (text.length >= 3) return text;
  }

  return "";
}

function normalizeDate(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  const slash = raw.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (slash) {
    const dd = slash[1].padStart(2, "0");
    const mm = slash[2].padStart(2, "0");
    const yyyy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
    return `${dd}/${mm}/${yyyy}`;
  }

  const iso = raw.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (iso) {
    const dd = iso[3].padStart(2, "0");
    const mm = iso[2].padStart(2, "0");
    return `${dd}/${mm}/${iso[1]}`;
  }

  return raw;
}

function resolveNumeroComprobante(inv: Record<string, unknown>): {
  establecimiento: string;
  puntoEmision: string;
  secuencial: string;
} {
  const est = extractDigits(inv.establecimiento).slice(-3).padStart(3, "0");
  const pto = extractDigits(inv.puntoEmision).slice(-3).padStart(3, "0");
  const sec = extractDigits(inv.secuencial).slice(-9).padStart(9, "0");

  if (sec !== "000000000") {
    return { establecimiento: est || "001", puntoEmision: pto || "001", secuencial: sec };
  }

  const compoundRaw =
    inv.numeroComprobante ?? inv.numComprobante ?? inv.numero ?? inv.comprobante ?? inv.factura ?? "";
  const compoundDigits = extractDigits(compoundRaw);

  if (compoundDigits.length >= 15) {
    return {
      establecimiento: compoundDigits.slice(0, 3),
      puntoEmision: compoundDigits.slice(3, 6),
      secuencial: compoundDigits.slice(6, 15),
    };
  }

  return {
    establecimiento: est || "001",
    puntoEmision: pto || "001",
    secuencial: sec || "000000001",
  };
}

function pickInvoiceList(parsed: unknown): Record<string, unknown>[] {
  if (Array.isArray(parsed)) {
    return parsed.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
  }

  if (!parsed || typeof parsed !== "object") return [];
  const obj = parsed as Record<string, unknown>;
  const candidates = [obj.invoices, obj.facturas, obj.comprobantes, obj.items];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
    }
  }

  // Single invoice fallback.
  return [obj];
}

function pickFirstInvoice(parsed: unknown): Record<string, unknown> | null {
  const list = pickInvoiceList(parsed);
  return list.length > 0 ? list[0] : null;
}

function toPageNumber(value: unknown): number | null {
  const n = Number(String(value ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function pickOneInvoicePerPage(list: Record<string, unknown>[]): Record<string, unknown>[] {
  const usedPages = new Set<number>();
  const result: Record<string, unknown>[] = [];

  for (const inv of list) {
    const page =
      toPageNumber(inv.pagina) ??
      toPageNumber(inv.page) ??
      toPageNumber(inv.pageNumber) ??
      toPageNumber(inv.hoja);

    if (page === null) {
      result.push(inv);
      continue;
    }
    if (usedPages.has(page)) continue;
    usedPages.add(page);
    result.push(inv);
  }

  return result;
}

export const extractInvoice = createServerFn({ method: "POST" })
  .inputValidator((input: { fileDataUrl: string; mimeType?: string }) => {
    if (!input?.fileDataUrl) throw new Error("Archivo requerido");
    return input;
  })
  .handler(async ({ data }) => {
    const apiKey = process.env.GEMINI_API_KEY ?? process.env.VITE_GEMINI_API_KEY;
    if (!apiKey) {
      return { ok: false as const, error: "Falta GEMINI_API_KEY en variables de entorno." };
    }

    const base64Data = data.fileDataUrl.split(",")[1];
    const mimeType = data.mimeType || "image/jpeg";

    const promptData = {
      contents: [{
        parts: [
          {
            text:
              "Extrae los datos del comprobante ecuatoriano y responde SOLO JSON valido, sin markdown, sin texto adicional: " +
              '{ "invoices": [{ "tipoComprobante":"01|02", "idProv":"", "proveedorRazonSocial":"", "establecimiento":"001", "puntoEmision":"001", "secuencial":"000000001", "fechaEmision":"DD/MM/AAAA", "autorizacion":"", "baseNoGraIva":0, "baseImponible":0, "baseImpGrav":0, "baseImpExe":0, "montoIce":0, "montoIva":0 }] }. ' +
              'Reglas: si el documento dice "NOTA DE VENTA" usar tipoComprobante="02"; para tipo "02" poner el subtotal/total en baseNoGraIva y dejar baseImponible=0, baseImpGrav=0, baseImpExe=0, montoIce=0, montoIva=0. ' +
              "Extrae siempre numero de autorizacion (autorizacion), fecha de emision, RUC/CI y numero de comprobante. Si viene numero compuesto (001-001-000000123), separalo en establecimiento, puntoEmision y secuencial. " +
              "Es obligatorio llenar idProv (RUC/CI del emisor/proveedor) y proveedorRazonSocial. Si el archivo es PDF, analiza el contenido completo y devuelve como maximo 1 comprobante por cada hoja/pagina del PDF. Incluye el campo pagina (numero de hoja) en cada item.",
          },
          { inline_data: { mime_type: mimeType, data: base64Data } }
        ]
      }]
    };

    try {
      const availableModels = await listGenerateContentModels(apiKey);
      const preferredOrder = ["models/gemini-2.0-flash", "models/gemini-1.5-flash"];
      const compatibleModels = availableModels.filter(isModelCompatibleWithFileInput);
      const models = [
        ...preferredOrder.filter((name) => compatibleModels.includes(name)),
        ...compatibleModels.filter((name) => !preferredOrder.includes(name)),
      ];
      if (models.length === 0) {
        return { ok: false as const, error: "No hay modelos Gemini compatibles con imagen/PDF." };
      }

      let lastError: { status: number; body: unknown } | null = null;
      let textResponse = "";

      for (const model of models) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${model}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(promptData),
          },
        );

        const json = await res.json();

        if (res.ok) {
          textResponse = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
          if (textResponse) break;
        } else {
          lastError = { status: res.status, body: json };
          // 404 = modelo no disponible; 429 = cuota agotada en ese modelo.
          const message = String((json as { error?: { message?: string } })?.error?.message ?? "");
          const incompatibleInput = res.status === 400 && /modality is not enabled|INVALID_ARGUMENT/i.test(message);
          if (res.status === 404 || res.status === 429 || incompatibleInput) continue;
          console.error("Error de Google Gemini:", JSON.stringify(json));
          return { ok: false as const, error: `Error de Google Gemini (${res.status})` };
        }
      }

      if (!textResponse) {
        if (lastError) {
          console.error("Respuesta de error de Google:", JSON.stringify(lastError.body));
          if (lastError.status === 429) {
            const waitSeconds = parseRetryDelaySeconds(lastError.body);
            const waitText = waitSeconds ? ` Intenta de nuevo en ${waitSeconds}s.` : "";
            return { ok: false as const, error: `Cuota de Gemini agotada (429).${waitText}` };
          }
          return { ok: false as const, error: `Error de Google Gemini (${lastError.status})` };
        }
        return { ok: false as const, error: "La IA no devolvió contenido utilizable." };
      }

      const cleanJson = textResponse.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleanJson);

      const allRaw = pickInvoiceList(parsed);
      const selectedRaw =
        mimeType === "application/pdf"
          ? pickOneInvoicePerPage(allRaw)
          : (pickFirstInvoice(parsed) ? [pickFirstInvoice(parsed) as Record<string, unknown>] : []);
      if (selectedRaw.length === 0) {
        return { ok: true as const, invoices: [] };
      }

      const defaultIdProv =
        selectedRaw.map((raw) => resolveIdProv(raw)).find((v) => v.length === 13 || v.length === 10) ?? "";
      const defaultRazonSocial =
        selectedRaw.map((raw) => resolveProveedorRazonSocial(raw)).find((v) => v.length >= 3) ?? "";
      const invoices = selectedRaw.map((raw: Record<string, unknown>) => {
        const tipoRaw = String(raw.tipoComprobante ?? "01").replace(/\D/g, "");
        const tipoComprobante = tipoRaw.padStart(2, "0");
        const numero = resolveNumeroComprobante(raw);
        const fechaEmision = normalizeDate(raw.fechaEmision);
        const idProv = (resolveIdProv(raw) || defaultIdProv).slice(0, 13);
        const proveedorRazonSocial = resolveProveedorRazonSocial(raw) || defaultRazonSocial;
        const baseNoGraIva = toNumber(raw.baseNoGraIva);
        const baseImponible = toNumber(raw.baseImponible);
        const baseImpGrav = toNumber(raw.baseImpGrav);
        const baseImpExe = toNumber(raw.baseImpExe);
        const montoIce = toNumber(raw.montoIce);
        const montoIva = toNumber(raw.montoIva);

        if (tipoComprobante === "02") {
          const totalNV = baseNoGraIva + baseImponible + baseImpGrav + baseImpExe + montoIce + montoIva;
          return {
            ...raw,
            tipoComprobante: "02",
            idProv,
            proveedorRazonSocial,
            ...numero,
            fechaEmision,
            autorizacion: resolveAutorizacion(raw),
            baseNoGraIva: totalNV,
            baseImponible: 0,
            baseImpGrav: 0,
            baseImpExe: 0,
            montoIce: 0,
            montoIva: 0,
          };
        }

        return {
          ...raw,
          tipoComprobante,
          idProv,
          proveedorRazonSocial,
          ...numero,
          fechaEmision,
          autorizacion: resolveAutorizacion(raw),
          baseNoGraIva,
          baseImponible,
          baseImpGrav,
          baseImpExe,
          montoIce,
          montoIva,
        };
      });
      return { ok: true as const, invoices };

    } catch (e) {
      console.error("Error crítico:", e);
      return { ok: false as const, error: "Error al procesar la factura." };
    }
  });