"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Check, Loader2, ArrowLeft, ArrowRight, Building2, User } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { slugify } from "@/lib/utils";
import { PasswordInput } from "@/components/ui/password-input";

type Plan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  trialDays: number;
  features: unknown;
};

type Form = {
  name: string; email: string; phone: string; password: string; confirmPassword: string;
  companyName: string; slug: string; whatsapp: string; address: string; city: string; state: string; planId: string;
};

const initial: Form = {
  name: "", email: "", phone: "", password: "", confirmPassword: "",
  companyName: "", slug: "", whatsapp: "", address: "", city: "São Paulo", state: "SP", planId: "",
};

/** Nomes amigáveis para os campos retornados pela validação do servidor. */
const FIELD_LABELS: Record<string, string> = {
  name: "Nome completo",
  email: "E-mail",
  phone: "Telefone",
  password: "Senha",
  confirmPassword: "Confirmar senha",
  companyName: "Nome do salão",
  slug: "Identificador público",
  whatsapp: "WhatsApp",
  address: "Endereço do salão",
  city: "Cidade",
  state: "UF",
  planId: "Plano",
};

type FieldErrors = Record<string, string>;

export function RegisterShopForm() {
  const router = useRouter();
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [form, setForm] = useState<Form>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    fetch("/api/plans")
      .then((r) => r.json())
      .then((j) => {
        if (j.success) {
          setPlans(j.data);
          setForm((f) => ({ ...f, planId: j.data.find((p: Plan) => p.name === "Profissional")?.id || j.data[0]?.id || "" }));
        }
      });
  }, []);

  /** Classe de destaque para campos com erro vindo do servidor. */
  const fieldClass = (k: keyof Form) => `vixt-input ${errors[k] ? "!border-red-500/60 ring-1 ring-red-500/30" : ""}`;

  /** Mensagem de erro inline abaixo do campo. */
  const fieldError = (k: keyof Form) =>
    errors[k] ? <p className="mt-1 text-[11px] text-red-400">{errors[k]}</p> : null;

  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    // Remove o erro do campo assim que o usuário corrige o valor.
    setErrors((e) => {
      if (!e[k]) return e;
      const next = { ...e };
      delete next[k];
      return next;
    });
  };

  async function submit() {
    setLoading(true);
    setErrors({});
    try {
      const res = await fetch("/api/auth/register-shop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) {
        const details = json.error?.details;
        if (details && typeof details === "object" && !Array.isArray(details)) {
          setErrors(details as FieldErrors);
          const firstField = Object.keys(details)[0];
          const label = FIELD_LABELS[firstField] || firstField;
          toast(`${label}: ${(details as FieldErrors)[firstField]}`, "error");
        } else {
          toast(json.error?.message || "Erro no cadastro", "error");
        }
        return;
      }
      toast(`Salão criada! ${json.data.trialDays} dias grátis.`);
      router.push(json.data.redirect);
      router.refresh();
    } catch (err: any) {
      toast(err.message || "Erro no cadastro", "error");
    } finally {
      setLoading(false);
    }
  }

  const stepTitles = ["Seus dados", "Seu salão", "Escolha o plano"];

  return (
    <>
      {/* Stepper */}
      <div className="mb-8 flex items-center gap-2">
        {stepTitles.map((t, i) => {
          const n = i + 1;
          return (
            <div key={t} className="flex flex-1 items-center gap-2">
              <button
                onClick={() => n < step && setStep(n)}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold transition ${n <= step ? "bg-rose-500 text-white" : "bg-white/5 text-rose-100/45"}`}
              >
                {n < step ? <Check className="h-4 w-4" /> : n}
              </button>
              <span className={`hidden text-xs sm:block ${n <= step ? "text-rose-50" : "text-rose-100/40"}`}>{t}</span>
              {n < 3 && <div className={`h-px flex-1 ${n < step ? "bg-rose-500" : "bg-white/10"}`} />}
            </div>
          );
        })}
      </div>

      {step === 1 && (
        <div className="animate-fade-in space-y-4">
          <div className="mb-5 flex items-center gap-3 text-rose-100">
            <User className="h-5 w-5 text-rose-400" />
            <p className="text-sm">Dados da proprietária</p>
          </div>
          <div>
            <label className="vixt-label">Nome completo</label>
            <input required className={fieldClass("name")} placeholder="Seu nome completo" value={form.name} onChange={(e) => set("name", e.target.value)} />
            {fieldError("name")}
          </div>
          <div>
            <label className="vixt-label">E-mail</label>
            <input required type="email" className={fieldClass("email")} placeholder="voce@email.com" value={form.email} onChange={(e) => set("email", e.target.value)} />
            {fieldError("email")}
          </div>
          <div>
            <label className="vixt-label">Telefone</label>
            <input required className={fieldClass("phone")} placeholder="(11) 99999-9999" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
            {fieldError("phone")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="vixt-label">Senha</label>
              <PasswordInput required minLength={8} className={fieldClass("password")} placeholder="Mín. 8 caracteres" value={form.password} onChange={(e) => set("password", e.target.value)} />
              {fieldError("password")}
            </div>
            <div>
              <label className="vixt-label">Confirmar senha</label>
              <PasswordInput required minLength={8} className={fieldClass("confirmPassword")} placeholder="Repita a senha" value={form.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} />
              {fieldError("confirmPassword")}
            </div>
          </div>
          <button onClick={() => setStep(2)} className="vixt-btn-primary w-full" disabled={!form.name || !form.email || !form.phone || !form.password || form.password !== form.confirmPassword}>
            Continuar <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="animate-fade-in space-y-4">
          <div className="mb-5 flex items-center gap-3 text-rose-100">
            <Building2 className="h-5 w-5 text-rose-400" />
            <p className="text-sm">Dados da salão</p>
          </div>
          <div>
            <label className="vixt-label">Nome comercial</label>
            <input required className={fieldClass("companyName")} placeholder="Ex.: Belle Essence Salão" value={form.companyName} onChange={(e) => {
              set("companyName", e.target.value);
              if (!form.slug) set("slug", slugify(e.target.value));
            }} />
            {fieldError("companyName")}
          </div>
          <div>
            <label className="vixt-label">Identificador público (seu endereço no site)</label>
            <div className={`flex items-center rounded-xl border bg-ink-900 pl-3 focus-within:border-rose-500 ${errors.slug ? "border-red-500/60 ring-1 ring-red-500/30" : "border-white/10"}`}>
              <span className="text-sm text-rose-100/45">/b/</span>
              <input required className="w-full bg-transparent px-1 py-3 text-sm text-white outline-none" placeholder="belle-essence" value={form.slug} onChange={(e) => set("slug", slugify(e.target.value))} />
            </div>
            {fieldError("slug")}
            <p className="mt-1 text-[11px] text-rose-100/45">Sua página: vixtbeauty.com/b/{form.slug || "seu-identificador"}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="vixt-label">WhatsApp</label>
              <input className={fieldClass("whatsapp")} placeholder="(11) 98888-7777" value={form.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} />
              {fieldError("whatsapp")}
            </div>
            <div>
              <label className="vixt-label">Endereço</label>
              <input required className={fieldClass("address")} placeholder="Rua, número" value={form.address} onChange={(e) => set("address", e.target.value)} />
              {fieldError("address")}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="vixt-label">Cidade</label>
              <input required className={fieldClass("city")} value={form.city} onChange={(e) => set("city", e.target.value)} />
              {fieldError("city")}
            </div>
            <div>
              <label className="vixt-label">UF</label>
              <input required maxLength={2} className={fieldClass("state")} value={form.state} onChange={(e) => set("state", e.target.value.toUpperCase())} />
              {fieldError("state")}
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={() => setStep(1)} className="vixt-btn-ghost"><ArrowLeft className="h-4 w-4" /></button>
            <button onClick={() => setStep(3)} className="vixt-btn-primary flex-1" disabled={!form.companyName || form.slug.length < 3 || !form.address}>
              Continuar <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="animate-fade-in space-y-4">
          {Object.keys(errors).length > 0 && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/[0.08] p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-red-300">
                <AlertCircle className="h-4 w-4" /> Revise os dados abaixo
              </p>
              <ul className="mt-2 space-y-1 text-xs text-red-200/90">
                {Object.entries(errors).map(([field, message]) => (
                  <li key={field} className="flex gap-2">
                    <span>•</span>
                    <span><strong>{FIELD_LABELS[field] || field}:</strong> {message}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap gap-2">
                {[...new Set(Object.keys(errors).map((f) => (
                  ["name", "email", "phone", "password", "confirmPassword"].includes(f) ? 1 :
                  ["companyName", "slug", "whatsapp", "address", "city", "state"].includes(f) ? 2 : 3
                )))].map((target) => (
                  <button key={target} onClick={() => setStep(target)} className="rounded-lg border border-red-400/30 px-2.5 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/10">
                    Ir para etapa {target}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-sm text-rose-100">Escolha o plano para sua salão</p>
          <div className="space-y-3">
            {plans.map((p) => {
              const features = Array.isArray(p.features) ? p.features : [];
              const selected = form.planId === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => set("planId", p.id)}
                  className={`w-full rounded-xl border p-4 text-left transition ${selected ? "border-rose-500 bg-rose-500/[0.08] ring-1 ring-rose-500/40" : "border-white/10 bg-ink-900 hover:border-white/20"}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`grid h-4 w-4 place-items-center rounded-full border ${selected ? "border-rose-500" : "border-rose-100/40"}`}>
                        {selected && <span className="h-2 w-2 rounded-full bg-rose-500" />}
                      </span>
                      <span className="font-semibold text-white">{p.name}</span>
                    </div>
                    <span className="font-bold text-white">
                      R$ {(p.priceCents / 100).toFixed(0).replace(".", ",")}
                      <span className="text-xs font-normal text-rose-100/45">/mês</span>
                    </span>
                  </div>
                  <p className="mt-1.5 pl-6 text-xs text-rose-100/45">{p.description}</p>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 pl-6">
                    {(features as string[]).slice(0, 4).map((f) => (
                      <span key={f} className="flex items-center gap-1 text-[11px] text-rose-100/60"><Check className="h-3 w-3 text-rose-400" />{f}</span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.06] p-3 text-xs text-rose-200">
            🎉 Você terá <strong>{plans.find((p) => p.id === form.planId)?.trialDays || 14} dias grátis</strong> para testar todas as funcionalidades. Sem cartão de crédito.
          </div>
          <div className="flex gap-3">
            <button onClick={() => setStep(2)} className="vixt-btn-ghost"><ArrowLeft className="h-4 w-4" /></button>
            <button onClick={submit} disabled={loading || !form.planId} className="vixt-btn-primary flex-1">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Criar meu salão"}
            </button>
          </div>
        </div>
      )}

      <p className="mt-6 text-center text-sm text-rose-100/45">
        Já tem conta? <Link href="/login" className="font-medium text-rose-400 hover:text-rose-300">Entrar</Link>
      </p>
    </>
  );
}
