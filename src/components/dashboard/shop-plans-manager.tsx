"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Sparkles, Trash2, Pencil, Check, X } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn, formatCurrency } from "@/lib/utils";

type ShopPlan = {
  id: string; name: string; description: string | null; priceCents: number;
  creditsPerMonth: number; durationMonths: number; active: boolean;
  _count?: { subscriptions: number };
};

const empty = { name: "", description: "", priceCents: "", creditsPerMonth: "4", durationMonths: "1", active: true };

export function ShopPlansManager({ initial }: { initial: ShopPlan[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = useState(initial);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function save() {
    setBusy(true);
    setFieldErrors({});
    try {
      const payload = {
        ...form,
        priceCents: Math.round(Number(form.priceCents) * 100),
        creditsPerMonth: Number(form.creditsPerMonth),
        durationMonths: Number(form.durationMonths),
      };
      const res = await fetch(editingId ? `/api/shop-plans/${editingId}` : "/api/shop-plans", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.error?.details) setFieldErrors(json.error.details);
        throw new Error(json.error?.message || "Erro ao salvar");
      }
      const saved: ShopPlan = json.data;
      setItems((current) =>
        editingId
          ? current.map((p) => (p.id === editingId ? { ...saved, _count: p._count } : p))
          : [...current, { ...saved, _count: { subscriptions: 0 } }]
      );
      toast(editingId ? "Plano atualizado" : "Plano criado");
      setForm(empty);
      setEditingId(null);
      setShowForm(false);
      router.refresh();
    } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/shop-plans/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Erro ao desativar");
      toast("Plano desativado");
      setItems((current) => current.map((p) => (p.id === id ? { ...p, active: false } : p)));
      router.refresh();
    } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(false); }
  }

  function edit(p: ShopPlan) {
    setEditingId(p.id);
    setForm({
      name: p.name, description: p.description || "",
      priceCents: String(p.priceCents / 100), creditsPerMonth: String(p.creditsPerMonth),
      durationMonths: String(p.durationMonths), active: p.active,
    });
    setShowForm(true);
    setFieldErrors({});
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button onClick={() => { setForm(empty); setEditingId(null); setShowForm(!showForm); setFieldErrors({}); }} className="vixt-btn-primary">
          {showForm ? <><X className="h-4 w-4" /> Cancelar</> : <><Plus className="h-4 w-4" /> Novo plano</>}
        </button>
      </div>

      {showForm && (
        <div className="vixt-card space-y-4 p-6">
          <h3 className="flex items-center gap-2 font-semibold text-white"><Sparkles className="h-4 w-4 text-brand-400" /> {editingId ? "Editar plano" : "Novo plano mensal"}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="vixt-label">Nome do plano</label>
              <input className="vixt-input" placeholder="Ex.: Plano Corte Mensal" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {fieldErrors.name && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.name}</p>}
            </div>
            <div>
              <label className="vixt-label">Preço mensal (R$)</label>
              <input type="number" min="1" step="0.01" className="vixt-input" placeholder="99,00" value={form.priceCents} onChange={(e) => setForm({ ...form, priceCents: e.target.value })} />
              {fieldErrors.priceCents && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.priceCents}</p>}
            </div>
          </div>
          <div>
            <label className="vixt-label">Descrição</label>
            <input className="vixt-input" placeholder="Ex.: 4 cortes por mês" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            {fieldErrors.description && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.description}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="vixt-label">Créditos por mês</label>
              <input type="number" min="1" className="vixt-input" value={form.creditsPerMonth} onChange={(e) => setForm({ ...form, creditsPerMonth: e.target.value })} />
              {fieldErrors.creditsPerMonth && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.creditsPerMonth}</p>}
            </div>
            <div>
              <label className="vixt-label">Duração (meses)</label>
              <input type="number" min="1" max="12" className="vixt-input" value={form.durationMonths} onChange={(e) => setForm({ ...form, durationMonths: e.target.value })} />
              {fieldErrors.durationMonths && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.durationMonths}</p>}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="accent-brand-500" /> Plano ativo
          </label>
          <button onClick={save} disabled={busy} className="vixt-btn-primary w-full">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Check className="h-4 w-4" /> {editingId ? "Salvar alterações" : "Criar plano"}</>}
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="vixt-card p-12 text-center text-slate-500">
          <Sparkles className="mx-auto mb-3 h-8 w-8 opacity-40" />
          Nenhum plano criado. Crie um plano para que seus clientes possam assinar e agendar com créditos mensais.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p) => (
            <div key={p.id} className={cn("vixt-card p-5", !p.active && "opacity-60")}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-white">{p.name}</h3>
                  {p.description && <p className="mt-1 text-xs text-slate-500">{p.description}</p>}
                </div>
                <span className={cn("vixt-badge", p.active ? "bg-emerald-500/10 text-emerald-400" : "bg-slate-500/10 text-slate-400")}>
                  {p.active ? "Ativo" : "Inativo"}
                </span>
              </div>
              <p className="mt-4 text-2xl font-bold text-white">{formatCurrency(p.priceCents)}<span className="text-sm font-normal text-slate-500">/mês</span></p>
              <p className="mt-1 text-xs text-brand-300">{p.creditsPerMonth} crédito(s) por mês · {p.durationMonths} mês(es)</p>
              {p._count && <p className="mt-1 text-[11px] text-slate-600">{p._count.subscriptions} assinante(s) ativo(s)</p>}
              <div className="mt-4 flex gap-2">
                <button onClick={() => edit(p)} className="vixt-btn-ghost flex-1 !py-2 text-xs"><Pencil className="h-3.5 w-3.5" /> Editar</button>
                {p.active && <button onClick={() => remove(p.id)} disabled={busy} className="vixt-btn-ghost !py-2 text-xs text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
