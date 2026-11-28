"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { PasswordInput } from "@/components/ui/password-input";

export function ChangePasswordForm({ accountEmail, compact = false }: { accountEmail?: string; compact?: boolean }) {
  const { toast } = useToast();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFieldErrors({});
    try {
      const res = await fetch("/api/me/password", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.error?.details) setFieldErrors(json.error.details);
        throw new Error(json.error?.message || "Erro ao alterar senha");
      }
      toast("Senha alterada com sucesso. Os outros dispositivos foram desconectados.");
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className={compact ? "space-y-4" : "vixt-card p-6"}>
      {!compact && (
        <h2 className="mb-5 flex items-center gap-2 font-semibold text-white">
          <KeyRound className="h-4 w-4 text-brand-400" /> Alterar senha
        </h2>
      )}
      {accountEmail && <p className="mb-4 text-xs text-slate-500">Conta: <span className="font-medium text-white">{accountEmail}</span></p>}

      <div className="space-y-4">
        <div>
          <label className="vixt-label">Senha atual</label>
          <PasswordInput autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
          {fieldErrors.currentPassword && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.currentPassword}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="vixt-label">Nova senha</label>
            <PasswordInput autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
            <p className="mt-1 text-[11px] text-slate-500">Mínimo 8 caracteres, com letras e números.</p>
            {fieldErrors.newPassword && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.newPassword}</p>}
          </div>
          <div>
            <label className="vixt-label">Confirmar nova senha</label>
            <PasswordInput autoComplete="new-password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} />
            {fieldErrors.confirmPassword && <p className="mt-1 text-[11px] text-red-400">{fieldErrors.confirmPassword}</p>}
          </div>
        </div>
      </div>

      <button type="submit" disabled={saving} className="vixt-btn-primary">
        {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <><KeyRound className="h-4 w-4" /> Alterar senha</>}
      </button>
    </form>
  );
}
