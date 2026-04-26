import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Save } from "lucide-react";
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
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { loadInformante, saveInformante } from "@/lib/invoiceStorage";
import type { Informante } from "@/lib/atsTypes";

export const Route = createFileRoute("/ajustes")({
  component: Ajustes,
  head: () => ({
    meta: [{ title: "Ajustes — FacturaScan ATS" }],
  }),
});

function Ajustes() {
  const [data, setData] = useState<Informante>(loadInformante());

  const onSave = () => {
    if (!data.ruc || !data.razonSocial) {
      toast.error("RUC y razón social son obligatorios");
      return;
    }
    saveInformante(data);
    toast.success("Configuración guardada");
  };

  const years = Array.from({ length: 6 }, (_, i) => String(new Date().getFullYear() - 2 + i));
  const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));

  return (
    <div className="min-h-screen bg-background pb-24">
      <Toaster position="top-center" richColors />

      <header className="sticky top-0 z-10 backdrop-blur-md bg-background/80 border-b border-border">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="icon" aria-label="Volver">
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <h1 className="text-lg font-bold">Ajustes</h1>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-6 space-y-6">
        <Card className="p-5 space-y-4">
          <div>
            <h2 className="font-semibold">Datos del informante</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Aparecerán en el XML del Anexo Transaccional Simplificado (ATS).
            </p>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Tipo de identificación</Label>
            <Select
              value={data.tipoId}
              onValueChange={(v) => setData({ ...data, tipoId: v as Informante["tipoId"] })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="R">R — RUC</SelectItem>
                <SelectItem value="C">C — Cédula</SelectItem>
                <SelectItem value="P">P — Pasaporte</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">RUC / Identificación</Label>
            <Input
              value={data.ruc}
              onChange={(e) => setData({ ...data, ruc: e.target.value.replace(/\D/g, "") })}
              maxLength={13}
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Razón social</Label>
            <Input
              value={data.razonSocial}
              onChange={(e) => setData({ ...data, razonSocial: e.target.value.toUpperCase() })}
            />
          </div>

          <div>
            <h3 className="font-semibold text-sm mt-2">Período de declaración</h3>
            <p className="text-xs text-muted-foreground">Mes y año del ATS a generar.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Mes</Label>
              <Select value={data.mes} onValueChange={(v) => setData({ ...data, mes: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {months.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Año</Label>
              <Select value={data.anio} onValueChange={(v) => setData({ ...data, anio: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            onClick={onSave}
            className="w-full text-brand-foreground"
            style={{ background: "var(--gradient-brand)" }}
          >
            <Save className="mr-2 h-4 w-4" /> Guardar
          </Button>
        </Card>
      </main>
    </div>
  );
}
