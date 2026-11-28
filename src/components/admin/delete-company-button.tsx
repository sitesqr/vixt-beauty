"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";

export function DeleteCompanyButton({ companyId, name }: { companyId: string; name: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function remove() {
    const ok = window.confirm(
      `⚠️ EXCLUIR DEFINITIVAMENTE o salão "${name}"?\n\nIsso apagará do BANCO DE DADOS todos os dados da empresa: agendamentos, clientes, profissionais, serviços, planos, faturas, carteira e histórico.\n\nESTA AÇÃO É IRREVERSÍVEL E NÃO PODE SER DESFEITA.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/companies/${companyId}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao excluir");
      toast(`Salão "${name}" e todos os seus dados foram excluídos permanentemente.`);
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={remove}
      disabled={busy}
      title="Excluir salão"
      className="inline-flex items-center gap-1 rounded-xl border border-red-500/20 px-3 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:opacity-40"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
      Excluir
    </button>
  );
}
