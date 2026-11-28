"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Loader2, Mail } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { ChangePasswordForm } from "@/components/change-password-form";

export function ProfileForm({ initial }: { initial: { name: string; email: string } }) {
  const router = useRouter();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: initial.name, email: initial.email, phone: "" });

  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then((j) => {
      if (j.success) setForm((f) => ({ ...f, phone: j.data.phone || "" }));
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await fetch("/api/me", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || "Erro");
      toast("Perfil atualizado");
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <form onSubmit={save} className="space-y-5">
        <div className="vixt-card p-6">
          <h2 className="mb-5 font-semibold text-white">Dados pessoais</h2>
          <div className="space-y-4">
            <div>
              <label className="vixt-label">Nome completo</label>
              <input required className="vixt-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="vixt-label">E-mail</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-rose-100/45" />
                <input disabled className="vixt-input !pl-10 opacity-60" value={form.email} />
              </div>
              <p className="mt-1 text-[11px] text-rose-100/45">O e-mail não pode ser alterado.</p>
            </div>
            <div>
              <label className="vixt-label">Telefone / WhatsApp</label>
              <input className="vixt-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
          </div>
        </div>
        <button disabled={saving} className="vixt-btn-primary">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="h-4 w-4" /> Salvar alterações</>}
        </button>
      </form>

      <ChangePasswordForm accountEmail={initial.email} />
    </div>
  );
}
