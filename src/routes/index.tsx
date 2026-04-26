import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Loader2,
  Trash2,
  FileText,
  FileUp,
  Sparkles,
  Upload,
  Settings,
  Download,
  FileSpreadsheet,
} from "lucide-react";
import { extractInvoice } from "@/utils/extractInvoice.functions";
import {
  type AtsInvoice,
  type StoredAtsInvoice,
  type TipoComprobante,
  type TipoIdProveedor,
  DEFAULT_INFORMANTE,
  EMPTY_INVOICE,
  TIPO_COMPROBANTE_LABELS,
  calcularTotal,
} from "@/lib/atsTypes";
import {
  deleteInvoice,
  filterByPeriod,
  formatCurrency,
  loadInformante,
  loadInvoices,
  saveInvoice,
} from "@/lib/invoiceStorage";
import { exportExcel, exportXmlAts } from "@/lib/atsExport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "FacturaScan ATS — Captura facturas SRI Ecuador" },
      {
        name: "description",
        content:
          "Toma una foto a tus facturas y notas de venta y genera el XML del Anexo Transaccional Simplificado (ATS) del SRI Ecuador.",
      },
    ],
  }),
});

function Index() {
  const [invoices, setInvoices] = useState<StoredAtsInvoice[]>([]);
  const [informante, setInformante] = useState(DEFAULT_INFORMANTE);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [form, setForm] = useState<AtsInvoice>(EMPTY_INVOICE);
  const [hasExtraction, setHasExtraction] = useState(false);
  const [queue, setQueue] = useState<AtsInvoice[]>([]);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pdfRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInvoices(loadInvoices());
    setInformante(loadInformante());
  }, []);

  const periodInvoices = filterByPeriod(invoices, informante.anio, informante.mes);

  const normalizeExtracted = (aiData: Partial<AtsInvoice>): AtsInvoice => {
    const fechaRegistro = aiData.fechaEmision || "";
    let merged: AtsInvoice = { ...EMPTY_INVOICE, ...aiData, fechaRegistro };
    if (merged.tipoComprobante === "02") {
      const totalNV =
        (merged.baseNoGraIva || 0) +
        (merged.baseImponible || 0) +
        (merged.baseImpGrav || 0) +
        (merged.baseImpExe || 0) +
        (merged.montoIce || 0) +
        (merged.montoIva || 0);
      merged = {
        ...merged,
        baseNoGraIva: totalNV,
        baseImponible: 0,
        baseImpGrav: 0,
        baseImpExe: 0,
        montoIce: 0,
        montoIva: 0,
      };
    }
    return merged;
  };

  const onFile = async (file: File) => {
    const mime = (file.type || "").toLowerCase();
    const name = (file.name || "").toLowerCase();
    const looksLikeImage =
      mime.startsWith("image/") ||
      mime === "application/octet-stream" ||
      /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(name);
    const looksLikePdf = mime === "application/pdf" || /\.pdf$/i.test(name);

    if (!looksLikeImage && !looksLikePdf) {
      toast.error("Selecciona una imagen o PDF");
      return;
    }
    setLoading(true);
    setHasExtraction(false);
    setQueue([]);
    try {
      const payloads = looksLikePdf ? await pdfToPageImages(file) : [await fileToDataUrl(file)];
      setPreview(looksLikeImage ? payloads[0] : null);

      const extracted: AtsInvoice[] = [];
      for (const payload of payloads) {
        const dataUrlMime = payload.match(/^data:([^;]+);base64,/)?.[1] || "image/jpeg";
        const result = await extractInvoice({
          data: {
            fileDataUrl: payload,
            mimeType: dataUrlMime,
          },
        });
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        const normalized = (result.invoices ?? []).map((d) => normalizeExtracted(d as Partial<AtsInvoice>));
        if (normalized[0]) extracted.push(normalized[0]);
      }

      const list = extracted;
      if (list.length === 0) {
        toast.error("No se detectó ningún comprobante");
        return;
      }
      setForm(list[0]);
      setQueue(list.slice(1));
      setHasExtraction(true);
      if (list.length > 1) {
        toast.success(`${list.length} comprobantes detectados (1 por hoja). Revisa cada uno antes de guardar.`);
      } else {
        toast.success("Datos extraídos. Revisa antes de guardar.");
      }
    } catch (e) {
      console.error(e);
      toast.error("No se pudo procesar el archivo");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = () => {
    if (!form.idProv || !form.proveedorRazonSocial) {
      toast.error("Completa al menos RUC y razón social del proveedor");
      return;
    }
    const stored = saveInvoice(form);
    setInvoices((prev) => [stored, ...prev]);
    if (queue.length > 0) {
      const [next, ...rest] = queue;
      setForm(next);
      setQueue(rest);
      setHasExtraction(true);
      toast.success(`Guardado. Quedan ${queue.length + 1 - 1} por revisar.`);
    } else {
      setForm(EMPTY_INVOICE);
      setPreview(null);
      setHasExtraction(false);
      toast.success("Comprobante guardado");
    }
  };

  const handleSkip = () => {
    if (queue.length > 0) {
      const [next, ...rest] = queue;
      setForm(next);
      setQueue(rest);
      toast.message("Comprobante descartado");
    } else {
      setForm(EMPTY_INVOICE);
      setPreview(null);
      setHasExtraction(false);
    }
  };

  const handleDelete = (id: string) => {
    deleteInvoice(id);
    setInvoices((prev) => prev.filter((i) => i.id !== id));
  };

  const handleExportXml = () => {
    if (periodInvoices.length === 0) {
      toast.error("No hay comprobantes en el período seleccionado");
      return;
    }
    exportXmlAts(informante, periodInvoices);
    toast.success(`XML AT-${informante.mes}${informante.anio} generado`);
  };

  const handleExportExcel = () => {
    if (periodInvoices.length === 0) {
      toast.error("No hay comprobantes en el período seleccionado");
      return;
    }
    exportExcel(informante, periodInvoices);
    toast.success("Excel generado");
  };

  const totalPeriodo = periodInvoices.reduce((s, i) => s + (i.total || 0), 0);

  return (
    <div className="min-h-screen bg-background pb-24">
      <Toaster position="top-center" richColors />

      <header className="sticky top-0 z-10 backdrop-blur-md bg-background/80 border-b border-border">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center gap-3">
          <div
            className="h-10 w-10 rounded-xl flex items-center justify-center text-brand-foreground shrink-0"
            style={{ background: "var(--gradient-brand)" }}
          >
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold leading-tight truncate">FacturaScan ATS</h1>
            <p className="text-xs text-muted-foreground truncate">
              {informante.razonSocial} · {informante.mes}/{informante.anio}
            </p>
          </div>
          <Link to="/ajustes">
            <Button variant="ghost" size="icon" aria-label="Ajustes">
              <Settings className="h-5 w-5" />
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-6 space-y-6">
        {/* Capture card */}
        <Card
          className="overflow-hidden border-0 text-brand-foreground"
          style={{ background: "var(--gradient-brand)", boxShadow: "var(--shadow-card)" }}
        >
          <div className="p-6">
            <h2 className="text-xl font-semibold">Nuevo comprobante</h2>
            <p className="text-sm opacity-90 mt-1">
              Toma una foto a la factura o nota de venta. La IA detecta el tipo automáticamente.
            </p>

            {preview ? (
              <div className="mt-4 rounded-xl overflow-hidden bg-background/10 border border-white/20">
                <img
                  src={preview}
                  alt="Vista previa del comprobante"
                  className="w-full max-h-72 object-contain"
                />
              </div>
            ) : null}

            <div className="grid grid-cols-3 gap-3 mt-5">
              <div className="relative">
                <Button
                  size="lg"
                  variant="secondary"
                  className="w-full bg-white text-foreground hover:bg-white/90"
                  disabled={loading}
                  type="button"
                  aria-label="Cámara"
                >
                  <Camera className="h-5 w-5" />
                </Button>
                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple={false}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  onClick={(e) => {
                    (e.currentTarget as HTMLInputElement).value = "";
                  }}
                  onInput={(e) => {
                    const selected = (e.currentTarget as HTMLInputElement).files?.[0];
                    if (selected) void onFile(selected);
                  }}
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (!selected) {
                      toast.error("No se recibió la foto. Intenta de nuevo con Cámara o usa Galería.");
                      return;
                    }
                    void onFile(selected);
                  }}
                />
              </div>
              <Button
                size="lg"
                variant="secondary"
                className="bg-white/15 text-white hover:bg-white/25 border-0"
                disabled={loading}
                onClick={() => fileRef.current?.click()}
                aria-label="Galería"
              >
                <Upload className="h-5 w-5" />
              </Button>
              <Button
                size="lg"
                variant="secondary"
                className="bg-white/15 text-white hover:bg-white/25 border-0"
                disabled={loading}
                onClick={() => pdfRef.current?.click()}
                aria-label="Subir PDF"
              >
                <FileUp className="h-5 w-5" />
              </Button>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept="image/*,.heic,.heif,.pdf,application/pdf"
              multiple={false}
              className="hidden"
              onClick={(e) => {
                (e.currentTarget as HTMLInputElement).value = "";
              }}
              onChange={(e) => {
                const selected = e.target.files?.[0];
                if (selected) void onFile(selected);
              }}
            />
            <input
              ref={pdfRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple={false}
              className="hidden"
              onClick={(e) => {
                (e.currentTarget as HTMLInputElement).value = "";
              }}
              onChange={(e) => {
                const selected = e.target.files?.[0];
                if (!selected) return;
                void onFile(selected);
              }}
            />

            {loading && (
              <div className="mt-4 flex items-center gap-2 text-sm">
                <Loader2 className="h-4 w-4 animate-spin" />
                Analizando comprobante con IA…
              </div>
            )}
          </div>
        </Card>

        {/* Form */}
        {(hasExtraction || preview) && !loading && (
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold flex items-center gap-2">
                <FileText className="h-4 w-4" />
                Datos del comprobante
              </h3>
              {queue.length > 0 && (
                <span className="text-[10px] font-bold uppercase px-2 py-1 rounded bg-primary/10 text-primary">
                  +{queue.length} en cola
                </span>
              )}
            </div>

            <Section title="Tipo y proveedor">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Tipo de comprobante</Label>
                  <Select
                    value={form.tipoComprobante}
                    onValueChange={(v) => {
                      const tipo = v as TipoComprobante;
                      if (tipo === "02") {
                        const totalNV =
                          (form.baseNoGraIva || 0) +
                          (form.baseImponible || 0) +
                          (form.baseImpGrav || 0) +
                          (form.baseImpExe || 0) +
                          (form.montoIce || 0) +
                          (form.montoIva || 0);
                        setForm({
                          ...form,
                          tipoComprobante: tipo,
                          baseNoGraIva: totalNV,
                          baseImponible: 0,
                          baseImpGrav: 0,
                          baseImpExe: 0,
                          montoIce: 0,
                          montoIva: 0,
                        });
                      } else {
                        setForm({ ...form, tipoComprobante: tipo });
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(TIPO_COMPROBANTE_LABELS).map(([code, label]) => (
                        <SelectItem key={code} value={code}>
                          {code} — {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Tipo ID proveedor</Label>
                  <Select
                    value={form.tpIdProv}
                    onValueChange={(v) => setForm({ ...form, tpIdProv: v as TipoIdProveedor })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="01">01 — RUC</SelectItem>
                      <SelectItem value="02">02 — Cédula</SelectItem>
                      <SelectItem value="03">03 — Pasaporte</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Field
                label="RUC / Cédula proveedor"
                value={form.idProv}
                onChange={(v) => setForm({ ...form, idProv: v.replace(/\D/g, "") })}
              />
              <Field
                label="Razón social proveedor"
                value={form.proveedorRazonSocial}
                onChange={(v) => setForm({ ...form, proveedorRazonSocial: v })}
              />
            </Section>

            <Section title="Comprobante">
              <div className="grid grid-cols-3 gap-3">
                <Field
                  label="Estab."
                  value={form.establecimiento}
                  onChange={(v) =>
                    setForm({ ...form, establecimiento: v.replace(/\D/g, "").padStart(3, "0").slice(-3) })
                  }
                />
                <Field
                  label="Pto. Emis."
                  value={form.puntoEmision}
                  onChange={(v) =>
                    setForm({ ...form, puntoEmision: v.replace(/\D/g, "").padStart(3, "0").slice(-3) })
                  }
                />
                <Field
                  label="Secuencial"
                  value={form.secuencial}
                  onChange={(v) =>
                    setForm({ ...form, secuencial: v.replace(/\D/g, "").padStart(9, "0").slice(-9) })
                  }
                />
              </div>
              <Field
                label="Fecha emisión (dd/mm/aaaa)"
                value={form.fechaEmision}
                onChange={(v) => setForm({ ...form, fechaEmision: v, fechaRegistro: v })}
              />
              <Field
                label="Autorización"
                value={form.autorizacion}
                onChange={(v) => setForm({ ...form, autorizacion: v.replace(/\D/g, "") })}
              />
            </Section>

            <Section title="Importes">
              <div className="grid grid-cols-2 gap-3">
                <NumField
                  label="Base 0%"
                  value={form.baseImponible}
                  onChange={(v) => setForm({ ...form, baseImponible: v ?? 0 })}
                />
                <NumField
                  label="Base gravada IVA"
                  value={form.baseImpGrav}
                  onChange={(v) => setForm({ ...form, baseImpGrav: v ?? 0 })}
                />
                <NumField
                  label="Base exenta"
                  value={form.baseImpExe}
                  onChange={(v) => setForm({ ...form, baseImpExe: v ?? 0 })}
                />
                <NumField
                  label="No grava IVA"
                  value={form.baseNoGraIva}
                  onChange={(v) => setForm({ ...form, baseNoGraIva: v ?? 0 })}
                />
                <NumField
                  label="ICE"
                  value={form.montoIce}
                  onChange={(v) => setForm({ ...form, montoIce: v ?? 0 })}
                />
                <NumField
                  label="IVA"
                  value={form.montoIva}
                  onChange={(v) => setForm({ ...form, montoIva: v ?? 0 })}
                />
              </div>
              <div className="flex items-center justify-between bg-muted rounded-md px-3 py-2">
                <span className="text-sm font-medium">Total calculado</span>
                <span className="text-lg font-bold">{formatCurrency(calcularTotal(form))}</span>
              </div>
            </Section>

            <div className="flex gap-3 pt-2">
              <Button
                onClick={handleSave}
                className="flex-1 text-brand-foreground"
                style={{ background: "var(--gradient-brand)" }}
              >
                {queue.length > 0 ? "Guardar y siguiente" : "Guardar comprobante"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (queue.length > 0) {
                    handleSkip();
                  } else {
                    setForm(EMPTY_INVOICE);
                    setPreview(null);
                    setHasExtraction(false);
                    setQueue([]);
                  }
                }}
              >
                {queue.length > 0 ? "Omitir" : "Cancelar"}
              </Button>
            </div>
          </Card>
        )}

        {/* Period summary + export */}
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="font-semibold">
                Período {informante.mes}/{informante.anio}
              </h2>
              <p className="text-xs text-muted-foreground">
                {periodInvoices.length} comprobante(s) · Total {formatCurrency(totalPeriodo)}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Button onClick={handleExportXml} variant="default">
              <Download className="mr-2 h-4 w-4" />
              XML ATS
            </Button>
            <Button onClick={handleExportExcel} variant="outline">
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Excel
            </Button>
          </div>
        </Card>

        {/* List */}
        <section>
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="font-semibold">Comprobantes guardados</h2>
            <span className="text-xs text-muted-foreground">{invoices.length} en total</span>
          </div>

          {invoices.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Aún no has guardado ningún comprobante.
            </Card>
          ) : (
            <div className="space-y-2">
              {invoices.map((inv) => (
                <Card key={inv.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                        {TIPO_COMPROBANTE_LABELS[inv.tipoComprobante] || inv.tipoComprobante}
                      </span>
                      <p className="font-medium truncate">
                        {inv.proveedorRazonSocial || "Sin proveedor"}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground truncate mt-1">
                      {inv.fechaEmision || "—"} · {inv.establecimiento}-{inv.puntoEmision}-
                      {inv.secuencial} · RUC {inv.idProv}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{formatCurrency(inv.total)}</p>
                    <button
                      onClick={() => handleDelete(inv.id)}
                      className="text-xs text-muted-foreground hover:text-destructive inline-flex items-center gap-1 mt-1"
                    >
                      <Trash2 className="h-3 w-3" /> Eliminar
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function NumField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Input
        type="number"
        step="0.01"
        value={value ?? ""}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === "" ? undefined : Number(v));
        }}
      />
    </div>
  );
}

async function fileToDataUrl(file: File): Promise<string> {
  const mime = (file.type || "").toLowerCase();
  const isPdf = mime === "application/pdf" || /\.pdf$/i.test(file.name || "");
  if (isPdf) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  // Reduce large mobile photos to avoid request aborts on slower connections.
  if (file.size > 2_000_000) {
    try {
      const img = await loadImageFromFile(file);
      const maxSide = 1600;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.max(1, Math.round(img.naturalWidth * scale));
      const height = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        return canvas.toDataURL("image/jpeg", 0.82);
      }
    } catch {
      // Fallback to original file read.
    }
  }

  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function pdfToPageImages(file: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({
    data: arrayBuffer,
    // Avoid worker setup issues in embedded/mobile browsers.
    disableWorker: true,
  }).promise;
  const pages: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const context = canvas.getContext("2d");
    if (!context) continue;
    await page.render({ canvasContext: context, viewport }).promise;
    pages.push(canvas.toDataURL("image/jpeg", 0.92));
  }

  return pages;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

/**
 * Calcula la fecha de registro contable que cumpla las reglas del SRI:
 * - Debe pertenecer al período declarado (anio/mes del informante).
 * Estrategia:
 * 1. Si la fechaEmision (dd/mm/yyyy) ya cae dentro del período → la usamos.
 * 2. Si HOY cae dentro del período → usamos hoy.
 * 3. Si no, usamos el último día del mes/año del período.
 */
function computeFechaRegistro(
  fechaEmision: string | undefined,
  anio: string,
  mes: string,
): string {
  const periodoAnio = parseInt(anio, 10);
  const periodoMes = parseInt(mes, 10);

  // 1. fechaEmision dentro del período
  if (fechaEmision) {
    const parts = fechaEmision.split("/");
    if (parts.length === 3) {
      const eAnio = parseInt(parts[2], 10);
      const eMes = parseInt(parts[1], 10);
      if (eAnio === periodoAnio && eMes === periodoMes) {
        return fechaEmision;
      }
    }
  }

  // 2. Hoy dentro del período
  const today = new Date();
  if (today.getFullYear() === periodoAnio && today.getMonth() + 1 === periodoMes) {
    const dd = String(today.getDate()).padStart(2, "0");
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${today.getFullYear()}`;
  }

  // 3. Último día del período declarado
  const lastDay = new Date(periodoAnio, periodoMes, 0).getDate();
  return `${String(lastDay).padStart(2, "0")}/${String(periodoMes).padStart(2, "0")}/${periodoAnio}`;
}
