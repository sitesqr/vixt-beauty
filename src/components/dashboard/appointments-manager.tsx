"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X, CalendarDays, Loader2, EyeOff, Scissors, PackageMinus, ChevronDown } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn, formatCurrency, formatDateTime } from "@/lib/utils";

type Appt = {
  id: string; startAt: string; endAt: string; status: string;
  serviceName: string; servicePriceCents: number; clientName: string;
  clientPhone: string | null; professionalName: string; notes: string | null;
  rescheduleRequestedAt: string | null;
};

type Product = { id: string; name: string; quantity: number };
type Consumption = { id: string; productId: string; productName: string; quantity: number; consumedByName: string; createdAt: string };
type Consumptions = Record<string, Consumption[]>;

const filters = [
  { key: "ALL", label: "Todos" },
  { key: "PENDING", label: "Pendentes" },
  { key: "CONFIRMED", label: "Confirmados" },
  { key: "COMPLETED", label: "Concluídos" },
  { key: "CANCELLED", label: "Cancelados" },
  { key: "RESCHEDULE_REQUESTED", label: "Remarcação" },
];

const statusStyle: Record<string, string> = {
  PENDING: "bg-amber-500/10 text-champagne-400",
  CONFIRMED: "bg-emerald-500/10 text-emerald-400",
  COMPLETED: "bg-rose-500/10 text-rose-400",
  CANCELLED: "bg-red-500/10 text-red-400",
  NO_SHOW: "bg-red-500/10 text-red-400",
  RESCHEDULE_REQUESTED: "bg-violet-500/10 text-violet-400",
};
const statusLabel: Record<string, string> = {
  PENDING: "Pendente", CONFIRMED: "Confirmado", COMPLETED: "Concluído",
  CANCELLED: "Cancelado", NO_SHOW: "Não compareceu", RESCHEDULE_REQUESTED: "Remarcação",
};

export function AppointmentsManager({ initial, products = [], initialConsumptions = {} }: {
  initial: Appt[];
  products?: Product[];
  initialConsumptions?: Consumptions;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = useState(initial);
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [openStock, setOpenStock] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Record<string, string>>({});
  const [consumptions, setConsumptions] = useState<Consumptions>(initialConsumptions);
  const [localProducts, setLocalProducts] = useState(products);

  async function act(id: string, action: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/appointments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error?.message || "Erro");
      const status = j.data?.status as string | undefined;
      toast(status === "COMPLETED" ? "Atendimento finalizado! Não esqueça de descontar o insumo abaixo." : "Atualizado com sucesso");
      setItems((p) => p.map((a) => a.id === id ? { ...a, status: status || a.status, rescheduleRequestedAt: null } : a));
      if (status === "COMPLETED") setOpenStock(id);
      router.refresh();
    } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(null); }
  }

  async function consume(id: string) {
    const productId = selectedProduct[id] || localProducts.find((p) => p.quantity > 0)?.id || localProducts[0]?.id;
    if (!productId) { toast("Cadastre um produto no estoque primeiro", "error"); return; }
    setBusy(id);
    try {
      const res = await fetch(`/api/appointments/${id}/consumption`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity: 1 }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error?.message || "Erro ao descontar");
      const c = j.data.consumption as Consumption;
      setConsumptions((prev) => ({ ...prev, [id]: [...(prev[id] || []), c] }));
      if (j.data.product) {
        setLocalProducts((prev) => prev.map((p) => p.id === j.data.product.id ? { ...p, quantity: j.data.product.quantity } : p));
      }
      toast(`1 ${c.productName} descontado(a) do estoque por ${c.consumedByName}.`);
      router.refresh();
    } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(null); }
  }

  const shown = filter === "ALL" ? items : items.filter((a) => a.status === filter);

  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2">
        {filters.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)} className={cn("rounded-xl border px-3.5 py-2 text-xs font-medium transition", filter === f.key ? "border-rose-500 bg-rose-500/10 text-rose-300" : "border-white/10 text-rose-100/60 hover:text-white")}>
            {f.label}
            <span className="ml-1.5 opacity-60">{f.key === "ALL" ? items.length : items.filter((a) => a.status === f.key).length}</span>
          </button>
        ))}
      </div>

      <div className="vixt-card overflow-hidden">
        {shown.length === 0 ? (
          <div className="p-12 text-center text-rose-100/45"><CalendarDays className="mx-auto mb-3 h-8 w-8 opacity-40" />Nenhum agendamento neste filtro.</div>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {shown.map((a) => {
              const used = consumptions[a.id] || [];
              const usedIds = new Set(used.map((c) => c.productId));
              const available = localProducts.filter((p) => p.quantity > 0 && !usedIds.has(p.id));
              const chosen = selectedProduct[a.id] || available[0]?.id || "";
              const isStockOpen = openStock === a.id;
              return (
                <div key={a.id} className="flex flex-col gap-4 p-4 transition hover:bg-white/[0.02] sm:flex-row sm:items-center">
                  <div className="flex w-full items-center gap-3 sm:w-44 sm:shrink-0">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-500/10 text-rose-400"><CalendarDays className="h-5 w-5" /></div>
                    <div>
                      <p className="text-sm font-semibold text-white">{formatDateTime(a.startAt)}</p>
                      <p className="text-[11px] text-rose-100/45">até {new Date(a.endAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</p>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-white">{a.serviceName} <span className="font-normal text-rose-100/45">· {a.professionalName}</span></p>
                    <p className="text-xs text-rose-100/60">{a.clientName} {a.clientPhone && <span className="text-rose-100/40">· {a.clientPhone}</span>}</p>
                    {a.notes && <p className="mt-1 truncate text-[11px] text-rose-100/40">Obs: {a.notes}</p>}
                  </div>
                  <span className="font-semibold text-rose-300 sm:w-20 sm:text-right">{formatCurrency(a.servicePriceCents)}</span>
                  <span className={cn("vixt-badge w-fit sm:w-28 sm:justify-center", statusStyle[a.status])}>{statusLabel[a.status] || a.status}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {busy === a.id ? <Loader2 className="h-5 w-5 animate-spin text-rose-400" /> : (
                      <>
                        {a.status === "PENDING" && <button onClick={() => act(a.id, "CONFIRM")} title="Confirmar" className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"><Check className="h-4 w-4" /></button>}
                        {["PENDING", "CONFIRMED", "RESCHEDULE_REQUESTED"].includes(a.status) && (
                          <>
                            <button onClick={() => act(a.id, "COMPLETE")} title="Concluir atendimento" className="grid h-8 w-8 place-items-center rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20"><Scissors className="h-4 w-4" /></button>
                            <button onClick={() => act(a.id, "CANCEL")} title="Cancelar" className="grid h-8 w-8 place-items-center rounded-lg bg-red-500/10 text-red-400 hover:bg-red-500/20"><X className="h-4 w-4" /></button>
                            <button onClick={() => act(a.id, "NO_SHOW")} title="Não compareceu" className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-rose-100/60 hover:bg-white/10"><EyeOff className="h-4 w-4" /></button>
                          </>
                        )}
                        {a.status === "COMPLETED" && (
                          <button
                            onClick={() => setOpenStock(isStockOpen ? null : a.id)}
                            title="Descontar insumo usado no atendimento"
                            className={cn("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition", isStockOpen ? "bg-amber-500/15 text-amber-300" : "bg-white/5 text-rose-100/70 hover:bg-white/10")}
                          >
                            <PackageMinus className="h-4 w-4" /> Insumo
                            {used.length > 0 && <span className="rounded-full bg-emerald-500/15 px-1.5 text-[10px] text-emerald-400">{used.length}</span>}
                            <ChevronDown className={cn("h-3 w-3 transition", isStockOpen && "rotate-180")} />
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {a.status === "COMPLETED" && isStockOpen && (
                    <div className="w-full rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-3.5 sm:ml-auto sm:max-w-md">
                      <div className="mb-2 flex items-center gap-2">
                        <PackageMinus className="h-4 w-4 text-amber-400" />
                        <p className="text-sm font-semibold text-white">Descontar insumo do atendimento</p>
                      </div>
                      <p className="mb-3 text-[11px] text-rose-100/60">
                        Material descartável usado neste atendimento. O desconto é registrado com seu nome e atualiza o estoque na hora.
                      </p>
                      {used.length > 0 && (
                        <div className="mb-3 space-y-1">
                          {used.map((c) => (
                            <div key={c.id} className="flex items-center justify-between rounded-lg bg-emerald-500/[0.07] px-2.5 py-1.5 text-[11px] text-emerald-300">
                              <span>{c.quantity}× {c.productName}</span>
                              <span className="text-emerald-400/70">{c.consumedByName} · {new Date(c.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {available.length === 0 ? (
                        <p className="text-xs text-rose-100/45">
                          {products.length === 0
                            ? "Nenhum produto cadastrado no estoque. Cadastre o insumo em /dashboard/estoque."
                            : used.length > 0
                              ? "Todos os produtos disponíveis já foram descontados deste atendimento."
                              : "Sem produtos com estoque disponível no momento."}
                        </p>
                      ) : (
                        <div className="flex flex-wrap items-end gap-2">
                          <div className="min-w-[180px] flex-1">
                            <label className="vixt-label !mb-1">Insumo descartável</label>
                            <select
                              className="vixt-input"
                              value={chosen}
                              onChange={(e) => setSelectedProduct((p) => ({ ...p, [a.id]: e.target.value }))}
                            >
                              {available.map((p) => (
                                <option key={p.id} value={p.id}>{p.name} ({p.quantity} un.)</option>
                              ))}
                            </select>
                          </div>
                          <button
                            onClick={() => consume(a.id)}
                            disabled={busy === a.id}
                            className="vixt-btn-primary !py-2.5 text-xs"
                          >
                            <PackageMinus className="h-4 w-4" /> Descontar 1
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
