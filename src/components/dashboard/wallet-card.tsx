"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Wallet, ArrowDownToLine, KeyRound, CheckCircle2, Clock, ArrowUpRight, ArrowDownLeft } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn, formatCurrency, formatDate } from "@/lib/utils";

type Transaction = {
  id: string; type: "CREDIT" | "WITHDRAWAL"; status: string;
  amountCents: number; description: string | null; pixKey: string | null;
  providerRef: string | null; createdAt: string; };

type WalletData = { balanceCents: number; pixKey: string | null; transactions: Transaction[] };

export function WalletCard() {
  const router = useRouter();
  const { toast } = useToast();
  const [data, setData] = useState<WalletData | null>(null);
  const [pixKey, setPixKey] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/wallet");
    const json = await res.json();
    if (res.ok) {
      setData(json.data);
      setPixKey(json.data.pixKey || ""); } }

  useEffect(() => { load(); }, []);

  async function savePixKey() {
    setBusy("pix");
    try {
      const res = await fetch("/api/wallet/pix-key", {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pixKey }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao salvar");
      toast("Chave PIX salva");
      load(); } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(null); } }

  async function withdraw() {
    setBusy("withdraw");
    try {
      const res = await fetch("/api/wallet/withdraw", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountCents: Math.round(Number(amount) * 100) }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao sacar");
      toast(`Saque de ${formatCurrency(json.data.amountCents)} enviado via PIX`);
      setAmount("");
      load();
      router.refresh(); } catch (e: any) { toast(e.message, "error"); }
    finally { setBusy(null); } }

  if (!data) return <div className="vixt-card p-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-brand-400" /></div>;

  return (
    <div className="space-y-6">
      {/* Esclarecimento sobre a finalidade da carteira */}
      <div className="flex flex-col gap-3 rounded-2xl border border-brand-500/25 bg-brand-500/[0.07] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-400"><Wallet className="h-5 w-5" /></div>
          <div>
            <p className="font-semibold text-white">Carteira de planos mensais</p>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-400">
              Aqui você recebe <span className="font-medium text-brand-300">100% dos pagamentos dos planos mensais</span> dos seus clientes.
              Quando um plano é atribuído, o valor só aparece nesta carteira após a confirmação do pagamento via PIX ou cartão.
            </p>
          </div>
        </div>
        <a href="/dashboard/planos" className="vixt-btn-ghost shrink-0 !py-2 text-xs">Ver planos para clientes</a>
      </div>

      <div className="vixt-card overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-white/[0.06] bg-gradient-to-r from-brand-500/[0.12] to-transparent p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-500/15 text-brand-400"><Wallet className="h-7 w-7" /></div>
            <div>
              <p className="text-xs text-slate-500">Saldo disponível</p>
              <p className="text-3xl font-extrabold text-white">{formatCurrency(data.balanceCents)}</p>
            </div>
          </div>
          <span className="vixt-badge bg-emerald-500/10 text-emerald-400">Disponível para saque via PIX</span>
        </div>

        <div className="grid gap-6 p-6 lg:grid-cols-2">
          {/* Chave PIX */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold text-white"><KeyRound className="h-4 w-4 text-brand-400" /> Chave PIX para receber</h3>
            <p className="text-xs text-slate-500">Cadastre a chave da sua conta bancária. O valor recebido dos planos mensais fica aqui e você saca quando quiser.</p>
            <div className="flex gap-2">
              <input className="vixt-input" placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória" value={pixKey} onChange={(e) => setPixKey(e.target.value)} />
              <button onClick={savePixKey} disabled={busy === "pix"} className="vixt-btn-primary shrink-0">
                {busy === "pix" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
              </button>
            </div>
            {data.pixKey && <p className="flex items-center gap-1.5 text-[11px] text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Chave cadastrada: {data.pixKey}</p>}
          </div>

          {/* Saque */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-2 font-semibold text-white"><ArrowDownToLine className="h-4 w-4 text-brand-400" /> Sacar via PIX</h3>
            <p className="text-xs text-slate-500">Transferência direta para a conta bancária associada à chave cadastrada. Sem taxas adicionais.</p>
            <div className="flex gap-2">
              <input type="number" min="1" step="0.01" className="vixt-input" placeholder="Valor (R$)" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <button onClick={withdraw} disabled={busy === "withdraw" || !data.pixKey || !amount} className="vixt-btn-primary shrink-0">
                {busy === "withdraw" ? <Loader2 className="h-4 w-4 animate-spin" /> : <><ArrowDownToLine className="h-4 w-4" /> Sacar</>}
              </button>
            </div>
            {!data.pixKey && <p className="text-[11px] text-amber-400">Cadastre uma chave PIX antes de sacar.</p>}
          </div>
        </div>
      </div>

      {/* Extrato */}
      <div className="vixt-card overflow-hidden">
        <div className="border-b border-white/[0.06] px-6 py-4"><h3 className="font-semibold text-white">Extrato da carteira</h3></div>
        {data.transactions.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Nenhuma movimentação ainda. O pagamento dos planos mensais confirmados aparecerá aqui.</p>
        ) : (
          <div className="divide-y divide-white/[0.05]">
            {data.transactions.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-3 px-6 py-4 text-sm">
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", t.type === "CREDIT" ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400")}>
                  {t.type === "CREDIT" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-white">{t.description || (t.type === "CREDIT" ? "Recebimento" : "Saque PIX")}</p>
                  <p className="flex items-center gap-1 text-[11px] text-slate-500"><Clock className="h-3 w-3" /> {formatDate(t.createdAt)}</p>
                </div>
                <span className={cn("font-semibold", t.type === "CREDIT" ? "text-emerald-400" : "text-white")}>
                  {t.type === "CREDIT" ? "+" : "−"}{formatCurrency(t.amountCents)}
                </span>
                <span className={cn("vixt-badge", t.status === "COMPLETED" ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400")}>
                  {t.status === "COMPLETED" ? "Concluído" : t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  ); }
