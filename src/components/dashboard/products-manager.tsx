"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Package, Plus, Pencil, Trash2, Loader2, X, Check, AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/dashboard/ui";
import { cn, formatCurrency } from "@/lib/utils";

type Product = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  priceCents: number;
  quantity: number;
  barcode: string | null;
  imageUrl: string | null;
  active: boolean;
};

const empty = { name: "", description: "", category: "", price: "", quantity: "0", barcode: "", imageUrl: "", active: true };

export function ProductsManager({ initial }: { initial: Product[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [items, setItems] = useState(initial);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const lowStock = items.filter((p) => p.active && p.quantity <= 5).length;

  function openNew() {
    setForm(empty);
    setEditingId(null);
    setShowForm(!showForm);
    setFieldErrors({});
  }

  function edit(p: Product) {
    setEditingId(p.id);
    setForm({
      name: p.name,
      description: p.description || "",
      category: p.category || "",
      price: String(p.priceCents / 100),
      quantity: String(p.quantity),
      barcode: p.barcode || "",
      imageUrl: p.imageUrl || "",
      active: p.active,
    });
    setShowForm(true);
    setFieldErrors({});
  }

  async function save() {
    setBusy(true);
    setFieldErrors({});
    try {
      const payload = { ...form, price: Number(form.price), quantity: Number(form.quantity) };
      const res = await fetch(editingId ? `/api/products/${editingId}` : "/api/products", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.error?.details) setFieldErrors(json.error.details);
        throw new Error(json.error?.message || "Erro ao salvar");
      }
      const saved: Product = json.data;
      setItems((current) =>
        editingId
          ? current.map((p) => (p.id === editingId ? saved : p))
          : [saved, ...current]
      );
      toast(editingId ? "Produto atualizado" : "Produto adicionado ao estoque");
      setForm(empty);
      setEditingId(null);
      setShowForm(false);
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/products/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Erro ao desativar");
      setItems((current) => current.map((p) => (p.id === id ? { ...p, active: false } : p)));
      toast("Produto desativado");
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {lowStock > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-400">
              <AlertTriangle className="h-4 w-4" /> {lowStock} produto(s) com estoque baixo
            </span>
          )}
        </div>
        <button onClick={openNew} className="vixt-btn-primary">
          {showForm ? <><X className="h-4 w-4" /> Cancelar</> : <><Plus className="h-4 w-4" /> Novo produto</>}
        </button>
      </div>

      {showForm && (
        <div className="vixt-card space-y-4 p-6">
          <h3 className="flex items-center gap-2 font-semibold text-white"><Package className="h-4 w-4 text-brand-400" /> {editingId ? "Editar produto" : "Novo produto"}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="vixt-label">Nome do produto</label>
              <input className="vixt-input" placeholder="Ex.: Pomada modeladora" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {fieldErrors.name && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.name}</p>}
            </div>
            <div>
              <label className="vixt-label">Categoria</label>
              <input className="vixt-input" placeholder="Ex.: Cabelo, Barba, Higiene" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="vixt-label">Descrição</label>
            <input className="vixt-input" placeholder="Descrição curta do produto" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="vixt-label">Preço (R$)</label>
              <input type="number" min="0" step="0.01" className="vixt-input" placeholder="39,90" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              {fieldErrors.price && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.price}</p>}
            </div>
            <div>
              <label className="vixt-label">Quantidade em estoque</label>
              <input type="number" min="0" className="vixt-input" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              {fieldErrors.quantity && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.quantity}</p>}
            </div>
            <div>
              <label className="vixt-label">Código de barras</label>
              <input className="vixt-input" placeholder="Opcional" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="vixt-label">URL da imagem</label>
            <input className="vixt-input" placeholder="https://..." value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="accent-brand-500" /> Produto ativo
          </label>
          <button onClick={save} disabled={busy} className="vixt-btn-primary w-full">
            {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <><Check className="h-4 w-4" /> {editingId ? "Salvar alterações" : "Adicionar produto"}</>}
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <EmptyState icon={Package} title="Nenhum produto" description="Adicione produtos que você vende na salão." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p) => (
            <div key={p.id} className={cn("vixt-card p-5", !p.active && "opacity-60")}>
              <div className="flex items-start gap-3">
                {p.imageUrl ? (
                  <img src={p.imageUrl} alt={p.name} className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                ) : (
                  <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-brand-500/10 text-brand-400"><Package className="h-6 w-6" /></div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="truncate font-semibold text-white">{p.name}</h3>
                    <span className={cn("vixt-badge shrink-0", p.active ? "bg-emerald-500/10 text-emerald-400" : "bg-slate-500/10 text-slate-400")}>
                      {p.active ? "Ativo" : "Inativo"}
                    </span>
                  </div>
                  {p.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{p.description}</p>}
                  {p.category && <p className="mt-1 text-[11px] text-brand-300">{p.category}</p>}
                </div>
              </div>
              <div className="mt-4 flex items-end justify-between">
                <div>
                  <p className="text-xl font-bold text-white">{formatCurrency(p.priceCents)}</p>
                  <p className={cn("mt-1 text-[11px]", p.quantity <= 5 ? "text-amber-400" : "text-slate-500")}>
                    {p.quantity} unidade(s) em estoque{p.quantity <= 5 && p.active ? " · baixo" : ""}
                  </p>
                </div>
              </div>
              {p.barcode && <p className="mt-2 font-mono text-[10px] text-slate-600">{p.barcode}</p>}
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
