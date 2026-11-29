"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Users, CalendarDays, Mail, Phone, Sparkles, Loader2, X, CheckCircle2, CircleSlash, Check, QrCode, CreditCard, Copy, ExternalLink, Clock, Trash2 } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/dashboard/ui";
import { cn, formatCurrency, formatDate, maskCpfCnpj, maskZipCode } from "@/lib/utils";

type Plan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  creditsPerMonth: number;
  durationMonths: number;
  active?: boolean;
};

type ActiveSubscription = {
  id: string;
  planName: string;
  creditsTotal: number;
  creditsUsed: number;
  currentPeriodEnd: string;
  status: "ACTIVE" | "PENDING" | "EXPIRED" | "CANCELLED";
};

type ClientRow = {
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  email: string | null;
  appointments: number;
  totalSpentCents: number;
  activeSubscription: ActiveSubscription | null;
};

type PayResult = {
  method: "PIX" | "CREDIT_CARD";
  amountCents: number;
  pixCopyPaste?: string;
  pixQrCode?: string;
  invoiceUrl?: string;
  checkoutUrl?: string;
};

type BillingData = {
  cpfCnpj: string; address: string | null; addressNumber: string | null;
  neighborhood: string | null; zipCode: string | null; city: string | null; state: string | null;
  ready: boolean; missing: string[];
};

const emptyBilling: BillingData = {
  cpfCnpj: "", address: "", addressNumber: "", neighborhood: "", zipCode: "", city: "", state: "",
  ready: true, missing: [],
};

export function ClientsManager({ clients, plans }: { clients: ClientRow[]; plans: Plan[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [target, setTarget] = useState<ClientRow | null>(null);
  const [planId, setPlanId] = useState("");
  const [method, setMethod] = useState<"PIX" | "CREDIT_CARD">("PIX");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [result, setResult] = useState<(PayResult & { planName: string }) | null>(null);
  const [pendingCharge, setPendingCharge] = useState<(PayResult & { planName: string; id?: string }) | null>(null);
  const [loadingCharge, setLoadingCharge] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [billing, setBilling] = useState<BillingData>(emptyBilling);
  const [savingBilling, setSavingBilling] = useState(false);

  const availablePlans = plans.filter((p) => p.active !== false);
  const selectedPlan = availablePlans.find((p) => p.id === planId);

  async function loadBilling() {
    try {
      const res = await fetch("/api/company/billing");
      const json = await res.json();
      if (res.ok) setBilling({
        ...json.data,
        cpfCnpj: maskCpfCnpj(json.data.cpfCnpj || ""),
        zipCode: maskZipCode(json.data.zipCode || ""),
      });
    } catch { /* mantém o estado atual se falhar */ }
  }

  useEffect(() => { loadBilling(); }, []);

  function open(client: ClientRow) {
    setTarget(client);
    setPlanId(availablePlans[0]?.id || "");
    setMethod("PIX");
    setResult(null);
    loadBilling();
  }

  function updateBillingField(field: keyof BillingData, value: string) {
    setBilling((b) => ({ ...b, [field]: value }));
  }

  async function saveBilling() {
    setSavingBilling(true);
    try {
      const res = await fetch("/api/company/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cpfCnpj: billing.cpfCnpj, address: billing.address || "",
          addressNumber: billing.addressNumber || "", neighborhood: billing.neighborhood || "",
          zipCode: billing.zipCode || "", city: billing.city || "", state: billing.state || "",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao salvar dados de cobrança");
      setBilling((b) => ({ ...b, ready: json.data.billingReady, missing: [] }));
      toast("Dados de cobrança salvos! Você já pode gerar a cobrança.");
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSavingBilling(false);
    }
  }

  async function assign() {
    if (!target || !selectedPlan) return;
    setBusy(true);
    try {
      const res = await fetch("/api/shop-plans/assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: target.clientId, planId: selectedPlan.id, method }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao gerar cobrança");
      setResult({ ...json.data, planName: selectedPlan.name });
      toast("Cobrança gerada! Repasse ao cliente. A assinatura ativa após a confirmação.");
      router.refresh();
    } catch (e: any) {
      // Se já existe cobrança, mostra-a em vez de apenas avisar (lista pode estar desatualizada).
      if (e.message?.includes("cobrança pendente") && target) {
        setTarget(null);
        await showCharge(target);
      } else {
        if (e.message?.includes("pagamentos online") || e.message?.includes("CPF/CNPJ")) {
          await loadBilling();
        }
        toast(e.message, "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function showCharge(c: ClientRow) {
    setLoadingCharge(true);
    try {
      const res = await fetch(`/api/shop-plans/pending?clientId=${c.clientId}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao buscar cobrança");
      setPendingCharge({ ...json.data, method: json.data.pixQrCode ? "PIX" : "CREDIT_CARD" });
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setLoadingCharge(false);
    }
  }

  async function regenerateCharge(method: "PIX" | "CREDIT_CARD") {
    if (!pendingCharge?.id) return;
    setRegenerating(true);
    try {
      const res = await fetch(`/api/shop-subscriptions/${pendingCharge.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao gerar cobrança");
      setPendingCharge({ ...json.data, planName: pendingCharge.planName, id: pendingCharge.id });
      toast("Nova cobrança gerada! Repasse ao cliente.");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setRegenerating(false);
    }
  }

  async function removeClient(c: ClientRow) {
    const ok = window.confirm(
      `Remover ${c.clientName} do salão?\n\nO cliente deixará de aparecer na lista e seus planos serão cancelados. Os pagamentos de planos dele ainda na carteira serão estornados. O histórico de agendamentos será preservado.`
    );
    if (!ok) return;
    setDeletingId(c.clientId);
    try {
      const res = await fetch(`/api/clients/${c.clientId}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao remover cliente");
      const refunded = json.data?.refundedCents || 0;
      toast(refunded > 0
        ? `${c.clientName} removido. ${formatCurrency(refunded)} estornado(s) da carteira.`
        : `${c.clientName} removido do salão.`);
      router.refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setDeletingId(null);
    }
  }

  if (clients.length === 0) {
    return <EmptyState icon={Users} title="Nenhum cliente ainda" description="Cadastre clientes para atribuir planos." />;
  }

  return (
    <>
      <div className="vixt-card overflow-hidden">
        <div className="divide-y divide-white/[0.05]">
          {clients.map((c) => (
            <div key={c.clientId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-sm font-bold text-white">
                {c.clientName.charAt(0)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-white">{c.clientName}</p>
                <div className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-slate-500">
                  <span className="flex items-center gap-1"><Mail className="h-3 w-3" />{c.email || "—"}</span>
                  {c.clientPhone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{c.clientPhone}</span>}
                </div>
              </div>
              <span className="flex items-center gap-1 text-xs text-slate-400"><CalendarDays className="h-3.5 w-3.5" /> {c.appointments} agendamento(s)</span>
              <span className="w-24 text-right text-sm font-semibold text-brand-300">{formatCurrency(c.totalSpentCents)}</span>
              <div className="flex flex-col items-start gap-2 sm:w-56 sm:items-end">
                {c.activeSubscription ? (
                  <div className="text-right">
                    <span className={cn(
                      "inline-flex items-center gap-1 text-xs font-medium",
                      c.activeSubscription.status === "ACTIVE" ? "text-emerald-400"
                        : c.activeSubscription.status === "PENDING" ? "text-amber-400" : "text-red-400"
                    )}>
                      {c.activeSubscription.status === "ACTIVE" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                      {c.activeSubscription.planName}
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {c.activeSubscription.status === "ACTIVE"
                        ? `${c.activeSubscription.creditsTotal - c.activeSubscription.creditsUsed} crédito(s) · até ${formatDate(c.activeSubscription.currentPeriodEnd)}`
                        : c.activeSubscription.status === "PENDING" ? "Aguardando pagamento"
                        : "Vencido — bloqueado"}
                    </p>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><CircleSlash className="h-3.5 w-3.5" /> Sem plano</span>
                )}
                <button
                  onClick={() => c.activeSubscription?.status === "PENDING" ? showCharge(c) : open(c)}
                  disabled={(c.activeSubscription?.status === "ACTIVE") || availablePlans.length === 0 || loadingCharge}
                  title={availablePlans.length === 0 ? "Crie um plano primeiro" : undefined}
                  className="vixt-btn-ghost !py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {c.activeSubscription?.status === "ACTIVE" ? "Plano ativo"
                    : c.activeSubscription?.status === "PENDING" ? "Ver cobrança"
                    : c.activeSubscription?.status === "EXPIRED" ? "Renovar plano" : "Adicionar ao plano"}
                </button>
                <button
                  onClick={() => removeClient(c)}
                  disabled={deletingId === c.clientId}
                  title="Remover cliente do salão"
                  className="flex items-center gap-1 text-[11px] text-slate-500 transition hover:text-red-400 disabled:opacity-40"
                >
                  {deletingId === c.clientId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {pendingCharge && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4" onClick={() => setPendingCharge(null)}>
          <div className="vixt-card my-auto w-full max-w-md space-y-4 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Cobrança pendente</h2>
              <button onClick={() => setPendingCharge(null)} className="text-slate-500 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-sm text-white">{pendingCharge.planName} · <span className="font-semibold text-brand-300">{formatCurrency(pendingCharge.amountCents)}</span></p>
            {pendingCharge.pixQrCode && <img src={`data:image/png;base64,${pendingCharge.pixQrCode}`} alt="QR Code PIX" className="mx-auto h-44 w-44 rounded-lg bg-white p-2" />}
            {pendingCharge.pixCopyPaste && (
              <>
                <textarea readOnly value={pendingCharge.pixCopyPaste} className="vixt-input h-20 resize-none text-xs" />
                <button onClick={() => { navigator.clipboard.writeText(pendingCharge.pixCopyPaste!); toast("Código PIX copiado"); }} className="vixt-btn-ghost w-full !py-2 text-xs">
                  <Copy className="h-3.5 w-3.5" /> Copiar código PIX
                </button>
              </>
            )}
            {pendingCharge.invoiceUrl && <a href={pendingCharge.invoiceUrl} target="_blank" rel="noreferrer" className="vixt-btn-ghost w-full !py-2 text-xs"><ExternalLink className="h-3.5 w-3.5" /> Abrir link de pagamento</a>}
            {!pendingCharge.pixQrCode && !pendingCharge.invoiceUrl && (
              <div className="rounded-xl bg-amber-500/10 p-3">
                <p className="text-[11px] text-amber-300">Esta cobrança não tem QR Code/link válido. Gere um novo pagamento para repassar ao cliente. Se aparecer erro de CPF/CNPJ, número ou CEP, <a href="/dashboard/configuracoes" className="underline font-medium">complete o cadastro em Configurações</a>.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={() => regenerateCharge("PIX")} disabled={regenerating} className="vixt-btn-primary !py-2 text-xs">
                    {regenerating ? <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" /> : <><QrCode className="h-3.5 w-3.5" /> Gerar PIX</>}
                  </button>
                  <button onClick={() => regenerateCharge("CREDIT_CARD")} disabled={regenerating} className="vixt-btn-ghost !py-2 text-xs">
                    <CreditCard className="h-3.5 w-3.5" /> Gerar Cartão
                  </button>
                </div>
              </div>
            )}
            {(pendingCharge.pixQrCode || pendingCharge.invoiceUrl) && (
              <p className="text-[11px] text-slate-500">Se o cliente perdeu o link, gere outro:</p>
            )}
            {(pendingCharge.pixQrCode || pendingCharge.invoiceUrl) && (
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => regenerateCharge("PIX")} disabled={regenerating} className="vixt-btn-ghost !py-2 text-xs">
                  {regenerating ? <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" /> : <><QrCode className="h-3.5 w-3.5" /> Novo PIX</>}
                </button>
                <button onClick={() => regenerateCharge("CREDIT_CARD")} disabled={regenerating} className="vixt-btn-ghost !py-2 text-xs">
                  <CreditCard className="h-3.5 w-3.5" /> Novo Cartão
                </button>
              </div>
            )}
            <button onClick={() => setPendingCharge(null)} className="vixt-btn-primary w-full">Concluir</button>
          </div>
        </div>
      )}

      {target && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4" onClick={() => !busy && setTarget(null)}>
          <div className="vixt-card my-auto w-full max-w-md space-y-5 p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Adicionar ao plano</h2>
              <button onClick={() => setTarget(null)} disabled={busy} className="text-slate-500 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-sm text-slate-400">Cliente: <span className="font-medium text-white">{target.clientName}</span></p>

            {!billing.ready && (
              <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
                <div>
                  <p className="text-sm font-semibold text-amber-300">⚠️ Cadastre os dados de cobrança do salão</p>
                  <p className="mt-1 text-[11px] text-amber-200/70">
                    Faltam: {billing.missing.join(", ")}. O Asaas exige esses dados para emitir a cobrança.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="vixt-label">CPF/CNPJ do salão</label>
                    <input className="vixt-input" placeholder="000.000.000-00" value={billing.cpfCnpj}
                      onChange={(e) => updateBillingField("cpfCnpj", maskCpfCnpj(e.target.value))} disabled={savingBilling} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="vixt-label">Endereço</label>
                    <input className="vixt-input" placeholder="Rua, avenida..." value={billing.address || ""}
                      onChange={(e) => updateBillingField("address", e.target.value)} disabled={savingBilling} />
                  </div>
                  <div>
                    <label className="vixt-label">Número</label>
                    <input className="vixt-input" placeholder="123" value={billing.addressNumber || ""}
                      onChange={(e) => updateBillingField("addressNumber", e.target.value)} disabled={savingBilling} />
                  </div>
                  <div>
                    <label className="vixt-label">CEP</label>
                    <input className="vixt-input" placeholder="00000-000" value={billing.zipCode || ""}
                      onChange={(e) => updateBillingField("zipCode", maskZipCode(e.target.value))} disabled={savingBilling} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="vixt-label">Bairro</label>
                    <input className="vixt-input" value={billing.neighborhood || ""}
                      onChange={(e) => updateBillingField("neighborhood", e.target.value)} disabled={savingBilling} />
                  </div>
                  <div>
                    <label className="vixt-label">Cidade</label>
                    <input className="vixt-input" value={billing.city || ""}
                      onChange={(e) => updateBillingField("city", e.target.value)} disabled={savingBilling} />
                  </div>
                  <div>
                    <label className="vixt-label">Estado (UF)</label>
                    <input className="vixt-input" maxLength={2} placeholder="SP" value={billing.state || ""}
                      onChange={(e) => updateBillingField("state", e.target.value.toUpperCase())} disabled={savingBilling} />
                  </div>
                </div>
                <button onClick={saveBilling} disabled={savingBilling} className="vixt-btn-primary w-full !py-2 text-xs">
                  {savingBilling ? <Loader2 className="mx-auto h-3.5 w-3.5 animate-spin" /> : <><Check className="h-3.5 w-3.5" /> Salvar dados de cobrança</>}
                </button>
                <p className="text-center text-[11px] text-slate-500">
                  Ou <a href="/dashboard/configuracoes" className="underline font-medium text-brand-300">preencha em Configurações</a>.
                </p>
              </div>
            )}

            {result ? (
              <div className="space-y-4">
                <p className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" /> Cobrança do plano {result.planName} gerada · {formatCurrency(result.amountCents)}
                </p>
                {result.method === "PIX" && result.pixQrCode && (
                  <img src={`data:image/png;base64,${result.pixQrCode}`} alt="QR Code PIX" className="mx-auto h-44 w-44 rounded-lg bg-white p-2" />
                )}
                {result.pixCopyPaste && (
                  <>
                    <textarea readOnly value={result.pixCopyPaste} className="vixt-input h-20 resize-none text-xs" />
                    <button onClick={() => { navigator.clipboard.writeText(result.pixCopyPaste!); toast("Código PIX copiado"); }} className="vixt-btn-ghost w-full !py-2 text-xs">
                      <Copy className="h-3.5 w-3.5" /> Copiar código PIX
                    </button>
                  </>
                )}
                {(result.checkoutUrl || result.invoiceUrl) && (
                  <a href={result.checkoutUrl || result.invoiceUrl} target="_blank" rel="noreferrer" className="vixt-btn-ghost w-full !py-2 text-xs">
                    <ExternalLink className="h-3.5 w-3.5" /> Abrir link de pagamento
                  </a>
                )}
                <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-300">
                  <Clock className="h-4 w-4 shrink-0" /> Repasse ao cliente. Os créditos e o valor na carteira são liberados automaticamente após a confirmação do pagamento.
                </p>
                <button onClick={() => setTarget(null)} className="vixt-btn-primary w-full">Concluir</button>
              </div>
            ) : availablePlans.length === 0 ? (
              <p className="text-sm text-amber-400">Crie um plano mensal em “Planos para clientes” antes de atribuir.</p>
            ) : (
              <>
                <div>
                  <label className="vixt-label">Escolha o plano</label>
                  <select className="vixt-input" value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={busy}>
                    {availablePlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatCurrency(p.priceCents)}/mês ({p.creditsPerMonth} créditos)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="vixt-label">Forma de pagamento</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => setMethod("PIX")} className={method === "PIX" ? "vixt-btn-primary !py-2 text-xs" : "vixt-btn-ghost !py-2 text-xs"}>
                      <QrCode className="h-3.5 w-3.5" /> PIX
                    </button>
                    <button onClick={() => setMethod("CREDIT_CARD")} className={method === "CREDIT_CARD" ? "vixt-btn-primary !py-2 text-xs" : "vixt-btn-ghost !py-2 text-xs"}>
                      <CreditCard className="h-3.5 w-3.5" /> Cartão
                    </button>
                  </div>
                </div>

                {selectedPlan && (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 text-sm">
                    <p className="font-semibold text-white">{selectedPlan.name}</p>
                    {selectedPlan.description && <p className="mt-1 text-xs text-slate-500">{selectedPlan.description}</p>}
                    <div className="mt-3 flex justify-between text-xs text-slate-400">
                      <span>Valor da cobrança</span>
                      <span className="font-semibold text-white">{formatCurrency(selectedPlan.priceCents)}</span>
                    </div>
                    <div className="mt-1 flex justify-between text-xs text-slate-400">
                      <span>Créditos após pagamento</span>
                      <span className="font-semibold text-white">{selectedPlan.creditsPerMonth}</span>
                    </div>
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-slate-500">
                  A assinatura ficará pendente e só será ativada — com créditos liberados e valor creditado na carteira — quando o pagamento for confirmado.
                </p>

                <button onClick={assign} disabled={busy || !selectedPlan || !billing.ready} className="vixt-btn-primary w-full">
                  {busy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : <><Check className="h-4 w-4" /> Gerar cobrança</>}
                </button>
                {!billing.ready && (
                  <p className="text-center text-[11px] text-amber-300">
                    Preencha os dados acima ou em Configurações para habilitar a cobrança.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
