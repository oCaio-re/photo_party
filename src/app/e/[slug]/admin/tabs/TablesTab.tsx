"use client";

import React, { useState } from "react";
import { Check } from "lucide-react";
import { TableCardsPrinter, TableItem } from "@/components/TableCardsPrinter";

interface TablesTabProps {
  slug: string;
  hostKey: string;
  eventTitle: string;
  tables: TableItem[];
  onTablesChange: (tables: TableItem[]) => void;
}

const MAX_TABLES = 100;

export function TablesTab({ slug, hostKey, eventTitle, tables, onTablesChange }: TablesTabProps) {
  const [targetCount, setTargetCount] = useState<string>(String(tables.length));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [syncedCount, setSyncedCount] = useState(tables.length);
  if (syncedCount !== tables.length) {
    setSyncedCount(tables.length);
    setTargetCount(String(tables.length));
  }

  const parsed = Number(targetCount);
  const isValid = targetCount.trim() !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_TABLES;
  const isUnchanged = isValid && parsed === tables.length;
  const removing = isValid ? Math.max(0, tables.length - parsed) : 0;
  const adding = isValid ? Math.max(0, parsed - tables.length) : 0;

  const handleSave = async () => {
    if (!isValid || isUnchanged) return;
    try {
      setIsSaving(true);
      setError(null);
      const res = await fetch(`/api/events/${slug}/tables?key=${hostKey}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ total: parsed }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.tables)) {
        onTablesChange(data.tables);
      } else {
        setError(data.error || "Não foi possível atualizar as mesas.");
      }
    } catch (err) {
      console.error("Error updating tables:", err);
      setError("Não foi possível atualizar as mesas.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-gray-100 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-gray-900">Número de Mesas</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Defina o total exato de mesas. Cada mesa recebe um QR Code individual. Atualmente:{" "}
              <span className="font-semibold text-gray-700">{tables.length}</span>.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSave();
            }}
            className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end"
          >
            <input
              type="number"
              min={0}
              max={MAX_TABLES}
              inputMode="numeric"
              aria-label="Total de mesas"
              value={targetCount}
              onChange={(e) => setTargetCount(e.target.value)}
              className="w-20 px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 text-xs text-center text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-marsala-ink"
            />
            <button
              type="submit"
              disabled={isSaving || !isValid || isUnchanged}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-marsala-ink hover:bg-marsala-ink-hover disabled:opacity-50 text-white px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSaving ? "Salvando..." : "Definir Mesas"}</span>
            </button>
          </form>
        </div>

        {!isValid && targetCount.trim() !== "" && (
          <p className="text-xs text-red-600">Informe um número inteiro entre 0 e {MAX_TABLES}.</p>
        )}
        {adding > 0 && (
          <p className="text-xs text-gray-500">
            {adding === 1 ? "1 nova mesa será criada." : `${adding} novas mesas serão criadas.`}
          </p>
        )}
        {removing > 0 && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            {removing === 1 ? "A última mesa será removida" : `As últimas ${removing} mesas serão removidas`} e
            os QR Codes já impressos delas deixarão de funcionar. As fotos enviadas continuam na galeria, mas
            perdem a indicação de mesa.
          </p>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      <TableCardsPrinter
        eventTitle={eventTitle}
        tables={tables}
      />
    </div>
  );
}
