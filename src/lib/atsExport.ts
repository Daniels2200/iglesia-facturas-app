import * as XLSX from "xlsx";
import {
  type Informante,
  type StoredAtsInvoice,
  TIPO_COMPROBANTE_LABELS,
  fmt,
} from "./atsTypes";

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildAtsXml(informante: Informante, invoices: StoredAtsInvoice[]): string {
  const compras = invoices
    .map((i) => {
      // Notas de venta (02) → retención 332 con base = baseNoGraIva (mismo valor)
      const airBlock =
        i.tipoComprobante === "02"
          ? `<air>
<detalleAir>
<codRetAir>332</codRetAir>
<baseImpAir>${fmt(i.baseNoGraIva)}</baseImpAir>
<porcentajeAir>0.00</porcentajeAir>
<valRetAir>0.00</valRetAir>
</detalleAir>
</air>`
          : `<air>
<detalleAir>
<codRetAir>332</codRetAir>
<baseImpAir>${fmt((i.baseImpGrav || 0) + (i.baseImponible || 0))}</baseImpAir>
<porcentajeAir>0.00</porcentajeAir>
<valRetAir>0.00</valRetAir>
</detalleAir>
</air>`;

      return `<detalleCompras>
<codSustento>02</codSustento>
<tpIdProv>${i.tpIdProv}</tpIdProv>
<idProv>${esc(i.idProv)}</idProv>
<tipoComprobante>${i.tipoComprobante}</tipoComprobante>
<parteRel>${i.parteRel}</parteRel>
<fechaRegistro>${i.fechaRegistro || i.fechaEmision}</fechaRegistro>
<establecimiento>${i.establecimiento}</establecimiento>
<puntoEmision>${i.puntoEmision}</puntoEmision>
<secuencial>${i.secuencial}</secuencial>
<fechaEmision>${i.fechaEmision}</fechaEmision>
<autorizacion>${esc(i.autorizacion)}</autorizacion>
<baseNoGraIva>${fmt(i.baseNoGraIva)}</baseNoGraIva>
<baseImponible>${fmt(i.baseImponible)}</baseImponible>
<baseImpGrav>${fmt(i.baseImpGrav)}</baseImpGrav>
<baseImpExe>${fmt(i.baseImpExe)}</baseImpExe>
<montoIce>${fmt(i.montoIce)}</montoIce>
<montoIva>${fmt(i.montoIva)}</montoIva>
<valRetBien10>0.00</valRetBien10>
<valRetServ20>0.00</valRetServ20>
<valorRetBienes>0.00</valorRetBienes>
<valRetServ50>0.00</valRetServ50>
<valorRetServicios>0.00</valorRetServicios>
<valRetServ100>0.00</valRetServ100>
<valorRetencionNc>0.00</valorRetencionNc>
<totbasesImpReemb>0.00</totbasesImpReemb>
<pagoExterior>
<pagoLocExt>01</pagoLocExt>
<paisEfecPago>NA</paisEfecPago>
<aplicConvDobTrib>NA</aplicConvDobTrib>
<pagExtSujRetNorLeg>NA</pagExtSujRetNorLeg>
</pagoExterior>
${airBlock}
</detalleCompras>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?><iva><TipoIDInformante>${informante.tipoId}</TipoIDInformante><IdInformante>${esc(informante.ruc)}</IdInformante><razonSocial>${esc(informante.razonSocial)}</razonSocial><Anio>${informante.anio}</Anio><Mes>${informante.mes}</Mes><totalVentas>0.00</totalVentas><codigoOperativo>IVA</codigoOperativo><compras>${compras}</compras></iva>`;
}

export function downloadFile(filename: string, content: string | Blob, mime = "application/xml") {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const nav = window.navigator as Navigator & {
    msSaveOrOpenBlob?: (blob: Blob, defaultName?: string) => boolean;
    canShare?: (data?: ShareData) => boolean;
  };

  // Legacy Edge/IE fallback.
  if (typeof nav.msSaveOrOpenBlob === "function") {
    nav.msSaveOrOpenBlob(blob, filename);
    return;
  }

  const userAgent = nav.userAgent || "";
  const isInAppBrowser = /FBAN|FBAV|Instagram|Line|MicroMessenger|Messenger/i.test(userAgent);
  const isTouchDevice = "ontouchstart" in window || nav.maxTouchPoints > 0;

  // Mobile webviews often block blob downloads, but allow sharing a file.
  if (isTouchDevice && typeof nav.share === "function") {
    const shareFile = new File([blob], filename, { type: mime });
    if (!nav.canShare || nav.canShare({ files: [shareFile] })) {
      nav.share({ files: [shareFile], title: filename }).catch(() => {
        // If user cancels share dialog, continue with download fallback below.
      });
      if (isInAppBrowser) return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  const supportsDownloadAttr = "download" in HTMLAnchorElement.prototype;
  // Safari and in-app browser fallback when `download` is ignored.
  if (!supportsDownloadAttr || isInAppBrowser) {
    window.open(url, "_blank", "noopener,noreferrer");
  }

  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function exportXmlAts(informante: Informante, invoices: StoredAtsInvoice[]) {
  const xml = buildAtsXml(informante, invoices);
  const filename = `AT-${informante.mes}${informante.anio}.xml`;
  downloadFile(filename, xml, "application/xml");
}

export function exportExcel(informante: Informante, invoices: StoredAtsInvoice[]) {
  const rows = invoices.map((i) => ({
    "Tipo Comprobante": `${i.tipoComprobante} - ${TIPO_COMPROBANTE_LABELS[i.tipoComprobante] || ""}`,
    "RUC/CI Proveedor": i.idProv,
    Proveedor: i.proveedorRazonSocial,
    "Fecha Emisión": i.fechaEmision,
    Establecimiento: i.establecimiento,
    "Pto. Emisión": i.puntoEmision,
    Secuencial: i.secuencial,
    Autorización: i.autorizacion,
    "Base 0%": i.baseImponible,
    "Base Grav. IVA": i.baseImpGrav,
    "Base Exenta": i.baseImpExe,
    "No Grava IVA": i.baseNoGraIva,
    ICE: i.montoIce,
    IVA: i.montoIva,
    Total: i.total,
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Compras ${informante.mes}-${informante.anio}`);

  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const blob = new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadFile(`Compras-${informante.mes}${informante.anio}.xlsx`, blob);
}
