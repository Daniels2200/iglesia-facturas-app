import {
  type AtsInvoice,
  type Informante,
  type StoredAtsInvoice,
  DEFAULT_INFORMANTE,
  calcularTotal,
} from "./atsTypes";

const KEY_INVOICES = "ats_invoices.v2";
const KEY_INFORMANTE = "ats_informante.v1";

function createInvoiceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  // Fallback for browsers/webviews without randomUUID support.
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function loadInvoices(): StoredAtsInvoice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY_INVOICES);
    if (!raw) return [];
    return JSON.parse(raw) as StoredAtsInvoice[];
  } catch {
    return [];
  }
}

export function saveInvoice(inv: AtsInvoice): StoredAtsInvoice {
  const stored: StoredAtsInvoice = {
    ...inv,
    total: calcularTotal(inv),
    id: createInvoiceId(),
    createdAt: new Date().toISOString(),
  };
  const all = loadInvoices();
  all.unshift(stored);
  window.localStorage.setItem(KEY_INVOICES, JSON.stringify(all));
  return stored;
}

export function deleteInvoice(id: string) {
  const all = loadInvoices().filter((i) => i.id !== id);
  window.localStorage.setItem(KEY_INVOICES, JSON.stringify(all));
}

export function loadInformante(): Informante {
  if (typeof window === "undefined") return DEFAULT_INFORMANTE;
  try {
    const raw = window.localStorage.getItem(KEY_INFORMANTE);
    if (!raw) return DEFAULT_INFORMANTE;
    return { ...DEFAULT_INFORMANTE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_INFORMANTE;
  }
}

export function saveInformante(inf: Informante) {
  window.localStorage.setItem(KEY_INFORMANTE, JSON.stringify(inf));
}

export function formatCurrency(n: number | undefined): string {
  if (n === undefined || n === null || Number.isNaN(n)) return "—";
  return `$ ${n.toFixed(2)}`;
}

export function filterByPeriod(
  invoices: StoredAtsInvoice[],
  anio: string,
  mes: string,
): StoredAtsInvoice[] {
  return invoices.filter((i) => {
    // fechaEmision en formato dd/mm/yyyy
    const parts = i.fechaEmision?.split("/");
    if (!parts || parts.length !== 3) return false;
    return parts[2] === anio && parts[1] === mes;
  });
}
