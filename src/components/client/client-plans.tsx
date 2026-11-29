"use client";

import { useEffect, useState } from "react";
import { Loader2, QrCode, CreditCard, Copy, CheckCircle2, ExternalLink, Sparkles } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { cn, formatCurrency, formatDate } from "@/lib/utils";

type Company = { id: string; name: string; slug: string };
type Plan = {
  id: string; name: string; description: string | null; priceCents: number;
  creditsPerMonth: number; durationMonths: number;
};
type Subscription = {
  id: string; companyId: string; companyName: string; companySlug: string;
  planName: string; creditsTotal: number; creditsUsed: number; creditsRemaining: number;
  currentPeriodEnd: string;
  status: "ACTIVE" | "PENDING" | "EXPIRED" | "CANCELLED";
};
type PayResult = {
  method: "PIX" | "CREDIT_CARD"; amountCents: number;
  pixCopyPaste?: string; pixQrCode?: string; invoiceUrl?: string; checkoutUrl?: string;
};

export function ClientPlans({ companies }: { companies: Company[] }) {
  const { toast } = useToast();
  const [companyId, setCompanyId] = useState(companies[0]?.id || "");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [billingReady, setBillingReady] = useState(true);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(false);
  const [subsLoading, setSubsLoading] = useState(true);
  const [result, setResult] = useState<(PayResult & { planName: string }) | null>(null);

  async function load() {
    if (!companyId) { setSubsLoading(false); return; }
    setSubsLoading(true);
    try {
      const [p, s] = await Promise.all([
        fetch(`/api/shop-plans/public?companyId=${companyId}`).then((r) => r.json()),
        fetch(`/api/shop-subscriptions?companyId=${companyId}`).then((r) => r.json()),
      ]);
      setPlans(p.success ? p.data?.plans || [] : []);
      setBillingReady(p.success ? p.data?.billingReady !== false : true);
      setSubs(s.success ? s.data : []);
    } finally { setSubsLoading(false); }
  }

  useEffect(() => { load(); }, [companyId]);

  async function payPending(sub: Subscription, method: "PIX" | "CREDIT_CARD") {
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`/api/shop-subscriptions/${sub.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao gerar pagamento");
      setResult({ ...json.data, planName: sub.planName });
      if (json.data.checkoutUrl) window.open(json.data.checkoutUrl, "_blank");
      toast("Cobrança gerada! Após o pagamento, seus créditos serão liberados.");
    } catch (e: any) { toast(e.message, "error"); }
    finally { setLoading(false); }
  }

  async function subscribe(plan: Plan, method: "PIX" | "CREDIT_CARD") {
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/shop-subscriptions/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id, method }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Erro ao contratar");
      setResult({ ...json.data, planName: plan.name });
      if (json.data.checkoutUrl) window.open(json.data.checkoutUrl, "_blank");
      toast("Cobrança gerada! Após o pagamento, seus créditos serão ativados.");
    } catch (e: any) { toast(e.message, "error"); }
    finally { setLoading(false); }
  }

  if (companies.length === 0) {
    return (
      <div className="vixt-card p-12 text-center text-slate-500">
        <Sparkles className="mx-auto mb-3 h-8 w-8 opacity-40" />
        Você ainda não tem agendamentos em nenhum salão. Faça um agendamento para ver os planos disponíveis.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {companies.length > 1 && (
        <div>
          <label className="vixt-label">Salão</label>
          <select className="vixt-input" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}

      {/* Assinaturas ativas */}
      <section>
        <h2 className="mb-3 text-lg font-bold text-white">Meu plano atual</h2>
        {subsLoading ? (
          <div className="vixt-card p-8 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-brand-400" /></div>
        ) : subs.length === 0 ? (
          <div className="vixt-card p-6 text-sm text-slate-500">Você não possui plano ativo nesta salão.</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {subs.map((s) => {
              const pct = s.creditsTotal ? Math.round((s.creditsUsed / s.creditsTotal) * 100) : 0;
              const daysLeft = Math.ceil((new Date(s.currentPeriodEnd).getTime() - Date.now()) / 86400000);
              const expiringSoon = s.status === "ACTIVE" && daysLeft <= 3;
              const needsPay = s.status === "PENDING" || s.status === "EXPIRED";
              return (
                <div key={s.id} className="vixt-card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-white">{s.planName}</p>
                      <p className="text-xs text-slate-500">{s.companyName}</p>
                    </div>
                    <span className={cn(
                      "vixt-badge",
                      s.status === "ACTIVE" ? "bg-emerald-500/10 text-emerald-400"
                        : needsPay ? "bg-amber-500/10 text-amber-400"
                        : "bg-slate-500/10 text-slate-400"
                    )}>
                      {s.status === "ACTIVE" ? "Ativo" : s.status === "PENDING" ? "Pagamento pendente" : s.status === "EXPIRED" ? "Vencido" : "Cancelado"}
                    </span>
                  </div>

                  {expiringSoon && (
                    <p className="mt-3 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-300">
                      ⚠️ Seu plano vence {daysLeft <= 0 ? "hoje" : `em ${daysLeft} dia(s)`}. Renove para não perder os créditos.
                    </p>
                  )}
                  {needsPay && (
                    <p className="mt-3 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-300">
                      🔒 Plano bloqueado até a confirmação do pagamento.
                    </p>
                  )}

                  {s.status === "ACTIVE" && (
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>Créditos disponíveis</span>
                        <span className="font-semibold text-white">{s.creditsRemaining} de {s.creditsTotal}</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}

                  <p className="mt-3 text-[11px] text-slate-500">Válido até {formatDate(s.currentPeriodEnd)}</p>

                  {needsPay && (billingReady ? (
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button onClick={() => payPending(s, "PIX")} disabled={loading} className="vixt-btn-primary !py-2 text-xs">
                        <QrCode className="h-3.5 w-3.5" /> PIX
                      </button>
                      <button onClick={() => payPending(s, "CREDIT_CARD")} disabled={loading} className="vixt-btn-ghost !py-2 text-xs">
                        <CreditCard className="h-3.5 w-3.5" /> Cartão
                      </button>
                    </div>
                  ) : (
                    <p className="mt-4 rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-300">
                      Este salão ainda não habilitou pagamentos online. Entre em contato com o salão para liberar seu plano.
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Planos disponíveis */}
      <section>
        <h2 className="mb-3 text-lg font-bold text-white">Planos disponíveis</h2>
        {!billingReady && (
          <p className="mb-3 rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">
            ⚠️ Este salão ainda não habilitou pagamentos online. Entre em contato com o salão para contratar um plano.
          </p>
        )}
        {plans.length === 0 ? (
          <div className="vixt-card p-6 text-sm text-slate-500">Este salão ainda não oferece planos mensais.</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <div key={p.id} className="vixt-card flex flex-col p-5">
                <h3 className="font-semibold text-white">{p.name}</h3>
                {p.description && <p className="mt-1 text-xs text-slate-500">{p.description}</p>}
                <p className="mt-4 text-2xl font-bold text-white">{formatCurrency(p.priceCents)}<span className="text-sm font-normal text-slate-500">/mês</span></p>
                <p className="mt-1 text-xs text-brand-300">{p.creditsPerMonth} crédito(s) mensal(is) · {p.durationMonths} mês(es)</p>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button onClick={() => subscribe(p, "PIX")} disabled={loading || !billingReady} className="vixt-btn-primary !py-2 text-xs">
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><QrCode className="h-3.5 w-3.5" /> PIX</>}
                  </button>
                  <button onClick={() => subscribe(p, "CREDIT_CARD")} disabled={loading || !billingReady} className="vixt-btn-ghost !py-2 text-xs">
                    <CreditCard className="h-3.5 w-3.5" /> Cartão
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {result && (
        <div className="vixt-card space-y-3 border-brand-500/30 p-5">
          <p className="flex items-center gap-2 font-semibold text-white"><CheckCircle2 className="h-4 w-4 text-emerald-400" /> Pagamento do plano {result.planName} gerado · {formatCurrency(result.amountCents)}</p>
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
          {result.checkoutUrl && <a href={result.checkoutUrl} target="_blank" rel="noreferrer" className="vixt-btn-ghost w-full !py-2 text-xs"><ExternalLink className="h-3.5 w-3.5" /> Reabrir checkout</a>}
          <p className="text-center text-[11px] text-slate-500">Após a confirmação do pagamento, seus créditos são ativados automaticamente.</p>
        </div>
      )}
    </div>
  );
}
