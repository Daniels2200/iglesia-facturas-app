// Tipos basados en el formato ATS del SRI Ecuador

export type TipoComprobante =
  | "01" // Factura
  | "02" // Nota de venta
  | "03" // Liquidación de compra
  | "04" // Nota de crédito
  | "05" // Nota de débito
  | "08" // Entrada a espectáculos
  | "09" // Tiquete máquina registradora
  | "11" // Pasajes aéreos
  | "12" // Documentos emitidos por instituciones financieras
  | "15" // Comprobante de pago de cuotas o aportes
  | "20" // Estado de cuenta
  | "21" // Comprobante de venta emitido por reembolso
  | "41" // Comprobante de venta emitido por reembolso (otros)
  | "47" // Nota de crédito por reembolso
  | "48"; // Nota de débito por reembolso

export const TIPO_COMPROBANTE_LABELS: Record<TipoComprobante, string> = {
  "01": "Factura",
  "02": "Nota de venta",
  "03": "Liquidación de compra",
  "04": "Nota de crédito",
  "05": "Nota de débito",
  "08": "Entrada a espectáculos",
  "09": "Tiquete máquina registradora",
  "11": "Pasajes aéreos",
  "12": "Doc. instituciones financieras",
  "15": "Comprobante de pago",
  "20": "Estado de cuenta",
  "21": "Reembolso",
  "41": "Reembolso (otros)",
  "47": "NC reembolso",
  "48": "ND reembolso",
};

export type TipoIdProveedor = "01" | "02" | "03"; // 01=RUC, 02=Cédula, 03=Pasaporte

export type AtsInvoice = {
  // Identificación del proveedor
  tpIdProv: TipoIdProveedor;
  idProv: string; // RUC o cédula
  proveedorRazonSocial: string;
  parteRel: "SI" | "NO";

  // Datos del comprobante
  tipoComprobante: TipoComprobante;
  establecimiento: string; // 3 dígitos
  puntoEmision: string; // 3 dígitos
  secuencial: string; // 9 dígitos
  autorizacion: string; // 10 / 37 / 49 dígitos
  fechaEmision: string; // dd/mm/yyyy
  fechaRegistro: string; // dd/mm/yyyy

  // Importes
  baseNoGraIva: number; // No grava IVA
  baseImponible: number; // 0%
  baseImpGrav: number; // Gravado con IVA
  baseImpExe: number; // Exento
  montoIce: number;
  montoIva: number;
  total: number; // Calculado para visualización
};

export type StoredAtsInvoice = AtsInvoice & {
  id: string;
  createdAt: string;
};

export type Informante = {
  tipoId: "R" | "C" | "P"; // R=RUC, C=Cédula, P=Pasaporte
  ruc: string;
  razonSocial: string;
  anio: string; // YYYY
  mes: string; // MM
};

export const DEFAULT_INFORMANTE: Informante = {
  tipoId: "R",
  ruc: "0691709965001",
  razonSocial: "IGLESIA EVANGELICA BELEN EL TROJE",
  anio: String(new Date().getFullYear()),
  mes: String(new Date().getMonth() + 1).padStart(2, "0"),
};

export const EMPTY_INVOICE: AtsInvoice = {
  tpIdProv: "01",
  idProv: "",
  proveedorRazonSocial: "",
  parteRel: "NO",
  tipoComprobante: "01",
  establecimiento: "001",
  puntoEmision: "001",
  secuencial: "",
  autorizacion: "",
  fechaEmision: "",
  fechaRegistro: "",
  baseNoGraIva: 0,
  baseImponible: 0,
  baseImpGrav: 0,
  baseImpExe: 0,
  montoIce: 0,
  montoIva: 0,
  total: 0,
};

export function calcularTotal(inv: AtsInvoice): number {
  return (
    (inv.baseNoGraIva || 0) +
    (inv.baseImponible || 0) +
    (inv.baseImpGrav || 0) +
    (inv.baseImpExe || 0) +
    (inv.montoIce || 0) +
    (inv.montoIva || 0)
  );
}

export function pad(n: string | number, len: number): string {
  return String(n).padStart(len, "0");
}

export function fmt(n: number | undefined): string {
  return (n ?? 0).toFixed(2);
}
