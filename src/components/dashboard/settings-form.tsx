"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Loader2, Clock, UtensilsCrossed, MessageCircle, Bot, Copy } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { ChangePasswordForm } from "@/components/change-password-form";
import { cn, maskCpfCnpj, maskZipCode } from "@/lib/utils";

const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
type WH = { dayOfWeek: number; openTime: string; closeTime: string; enabled: boolean };

type Initial = {
  name: string; description: string; logoUrl: string; phone: string; whatsapp: string; cpfCnpj: string; address: string;
  addressNumber: string; neighborhood: string; zipCode: string;
  city: string; state: string; workingHours: WH[]; minAdvanceHours: number; minRescheduleHours: number;
  lunchEnabled: boolean; lunchStartTime: string; lunchDurationMin: number;
  whatsappPhoneNumberId: string; whatsappDisplayPhone: string; whatsappAccessToken: string;
  whatsappVerifyToken: string; whatsappAppSecret: string; whatsappGreetingMessage: string;
  whatsappEnabled: boolean; whatsappAiEnabled: boolean;
};

export function SettingsForm({ initial, planName, accountEmail, webhookUrl }: { initial: Initial; planName: string; accountEmail?: string; webhookUrl?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [form, setForm] = useState(() => ({
    ...initial,
    cpfCnpj: maskCpfCnpj(initial.cpfCnpj || ""),
    zipCode: maskZipCode(initial.zipCode || ""),
  }));
  const [saving, setSaving] = useState(false);

  const setWH = (d: number, patch: Partial<WH>) =>
    setForm((f) => ({ ...f, workingHours: f.workingHours.map((w) => w.dayOfWeek === d ? { ...w, ...patch } : w) }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/company", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          // Máscara exibida ao carregar = manter valor salvo (a API não apaga com string vazia).
          whatsappAccessToken: form.whatsappAccessToken === "••••••••" ? "" : form.whatsappAccessToken,
          whatsappVerifyToken: form.whatsappVerifyToken === "••••••••" ? "" : form.whatsappVerifyToken,
          whatsappAppSecret: form.whatsappAppSecret === "••••••••" ? "" : form.whatsappAppSecret,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error?.message || "Erro ao salvar");
      toast("Configurações salvas com sucesso");
      router.refresh();
    } catch (e: any) { toast(e.message, "error"); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
    <form onSubmit={save} className="space-y-5">
      <div className="vixt-card p-6">
        <h2 className="mb-5 font-semibold text-white">Dados do salão</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="vixt-label">Nome comercial</label>
            <input required className="vixt-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="sm:col-span-2">
            <label className="vixt-label">URL do logo</label>
            <input className="vixt-input" value={form.logoUrl} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://exemplo.com/logo.png" />
          </div>
          <div className="sm:col-span-2">
            <label className="vixt-label">Descrição</label>
            <textarea className="vixt-input min-h-[90px] resize-none" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div><label className="vixt-label">Telefone</label><input className="vixt-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div><label className="vixt-label">WhatsApp</label><input className="vixt-input" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="vixt-label">Endereço</label><input className="vixt-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
          <div><label className="vixt-label">Número</label><input className="vixt-input" placeholder="Ex.: 1200" value={form.addressNumber} onChange={(e) => setForm({ ...form, addressNumber: e.target.value })} /></div>
          <div><label className="vixt-label">CEP</label><input className="vixt-input" placeholder="00000-000" value={form.zipCode} onChange={(e) => setForm({ ...form, zipCode: maskZipCode(e.target.value) })} /></div>
          <div><label className="vixt-label">Bairro</label><input className="vixt-input" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} /></div>
          <div><label className="vixt-label">Cidade</label><input className="vixt-input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
          <div><label className="vixt-label">UF</label><input maxLength={2} className="vixt-input" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase() })} /></div>
          <div className="sm:col-span-2">
            <label className="vixt-label">CPF / CNPJ do salão</label>
            <input className="vixt-input" placeholder="000.000.000-00 ou 00.000.000/0000-00" value={form.cpfCnpj} onChange={(e) => setForm({ ...form, cpfCnpj: maskCpfCnpj(e.target.value) })} />
            <p className="mt-1 text-[11px] text-amber-300/80">Obrigatório para gerar cobranças de planos via PIX ou cartão (exigido pelo Asaas).</p>
          </div>
        </div>
      </div>

      <div className="vixt-card p-6">
        <h2 className="mb-1 font-semibold text-white">Horário de funcionamento</h2>
        <p className="mb-5 text-xs text-rose-100/45">Defina os dias e horários em que o salão atende.</p>
        <div className="space-y-2.5">
          {form.workingHours.map((w) => (
            <div key={w.dayOfWeek} className={cn("flex flex-wrap items-center gap-3 rounded-xl border p-3", w.enabled ? "border-white/[0.08] bg-white/[0.02]" : "border-transparent bg-white/[0.01] opacity-50")}>
              <label className="flex w-32 shrink-0 items-center gap-2 text-sm text-rose-100">
                <input type="checkbox" checked={w.enabled} onChange={(e) => setWH(w.dayOfWeek, { enabled: e.target.checked })} className="accent-rose-500" />
                {DAYS[w.dayOfWeek]}
              </label>
              <input type="time" disabled={!w.enabled} className="vixt-input !w-32 !py-2" value={w.openTime} onChange={(e) => setWH(w.dayOfWeek, { openTime: e.target.value })} />
              <span className="text-rose-100/40">até</span>
              <input type="time" disabled={!w.enabled} className="vixt-input !w-32 !py-2" value={w.closeTime} onChange={(e) => setWH(w.dayOfWeek, { closeTime: e.target.value })} />
            </div>
          ))}
        </div>
      </div>

      <div className="vixt-card p-6">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold text-white"><UtensilsCrossed className="h-4 w-4 text-rose-400" /> Horário de almoço</h2>
          <label className="flex items-center gap-2 text-sm text-rose-100">
            <input type="checkbox" checked={form.lunchEnabled} onChange={(e) => setForm({ ...form, lunchEnabled: e.target.checked })} className="accent-rose-500" />
            Bloquear agendamentos no almoço
          </label>
        </div>
        <p className="mb-5 text-xs text-rose-100/45">
          Enquanto ativo, nenhum serviço poderá ser agendado que comece ou termine dentro do intervalo — inclusive pela vitrine pública e pelo WhatsApp.
        </p>
        <div className={cn("grid gap-4 sm:grid-cols-2", !form.lunchEnabled && "opacity-50")}>
          <div>
            <label className="vixt-label">Início do almoço</label>
            <input type="time" disabled={!form.lunchEnabled} className="vixt-input" value={form.lunchStartTime} onChange={(e) => setForm({ ...form, lunchStartTime: e.target.value })} />
          </div>
          <div>
            <label className="vixt-label">Duração (minutos)</label>
            <input type="number" disabled={!form.lunchEnabled} min={15} max={240} step={15} className="vixt-input" value={form.lunchDurationMin} onChange={(e) => setForm({ ...form, lunchDurationMin: Number(e.target.value) })} />
            <p className="mt-1 text-[11px] text-rose-100/45">Padrão: 60 minutos (1 hora).</p>
          </div>
        </div>
        {form.lunchEnabled && form.lunchStartTime && (
          <p className="mt-3 text-xs text-rose-300">
            Almoço das {form.lunchStartTime} às {(() => {
              const [h, m] = form.lunchStartTime.split(":").map(Number);
              const total = h * 60 + m + (Number(form.lunchDurationMin) || 0);
              return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
            })()}.
          </p>
        )}
      </div>

      <div className="vixt-card p-6">
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-white"><Clock className="h-4 w-4 text-rose-400" /> Políticas de agendamento</h2>
        <p className="mb-5 text-xs text-rose-100/45">Plano atual: <span className="text-rose-300">{planName}</span></p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="vixt-label">Antecedência mínima para agendar (horas)</label><input type="number" min={0} className="vixt-input" value={form.minAdvanceHours} onChange={(e) => setForm({ ...form, minAdvanceHours: Number(e.target.value) })} /></div>
          <div><label className="vixt-label">Antecedência mínima para remarcar (horas)</label><input type="number" min={0} className="vixt-input" value={form.minRescheduleHours} onChange={(e) => setForm({ ...form, minRescheduleHours: Number(e.target.value) })} /></div>
        </div>
      </div>

      <div className="vixt-card p-6">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-semibold text-white"><MessageCircle className="h-4 w-4 text-rose-400" /> Robô de WhatsApp</h2>
          <label className="flex items-center gap-2 text-sm text-rose-100">
            <input type="checkbox" checked={form.whatsappEnabled} onChange={(e) => setForm({ ...form, whatsappEnabled: e.target.checked })} className="accent-rose-500" />
            Atendimento automático ativo
          </label>
        </div>
        <p className="mb-5 text-xs text-rose-100/45">
          Quando ativo, o bot responde clientes pelo WhatsApp Business Cloud: informa serviços, horários disponíveis e agenda o atendimento. As credenciais são salvas criptografadas no banco e nunca aparecem na vitrine pública.
        </p>

        {webhookUrl && (
          <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
            <div className="min-w-0 flex-1">
              <p className="vixt-label !mb-0.5">URL do webhook (configure no painel da Meta)</p>
              <code className="block truncate text-[11px] text-rose-300">{webhookUrl}</code>
            </div>
            <button
              type="button"
              className="vixt-btn-ghost !py-2"
              onClick={() => { navigator.clipboard?.writeText(webhookUrl); toast("URL copiada"); }}
            >
              <Copy className="h-3.5 w-3.5" /> Copiar
            </button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="vixt-label">Número do WhatsApp do salão</label>
            <input className="vixt-input" placeholder="(11) 98888-7777" value={form.whatsappDisplayPhone} onChange={(e) => setForm({ ...form, whatsappDisplayPhone: e.target.value })} />
            <p className="mt-1 text-[11px] text-rose-100/45">Mesmo número usado no link da vitrine pública.</p>
          </div>
          <div>
            <label className="vixt-label">Phone Number ID (Meta)</label>
            <input className="vixt-input" placeholder="123456789012345" value={form.whatsappPhoneNumberId} onChange={(e) => setForm({ ...form, whatsappPhoneNumberId: e.target.value })} />
            <p className="mt-1 text-[11px] text-rose-100/45">Identifica este salão quando uma mensagem chega.</p>
          </div>
          <div className="sm:col-span-2">
            <label className="vixt-label">Access Token permanente</label>
            <input type="password" className="vixt-input" placeholder="Cole o token do sistema da Meta" value={form.whatsappAccessToken} onChange={(e) => setForm({ ...form, whatsappAccessToken: e.target.value })} />
          </div>
          <div>
            <label className="vixt-label">Verify Token</label>
            <input type="password" className="vixt-input" placeholder="Token escolhido por você" value={form.whatsappVerifyToken} onChange={(e) => setForm({ ...form, whatsappVerifyToken: e.target.value })} />
          </div>
          <div>
            <label className="vixt-label">App Secret</label>
            <input type="password" className="vixt-input" placeholder="Para validar a assinatura do webhook" value={form.whatsappAppSecret} onChange={(e) => setForm({ ...form, whatsappAppSecret: e.target.value })} />
            <p className="mt-1 text-[11px] text-rose-100/45">Deixe em branco para manter o valor atual.</p>
          </div>
          <div className="sm:col-span-2">
            <label className="vixt-label">Mensagem de boas-vindas</label>
            <textarea className="vixt-input min-h-[70px] resize-none" value={form.whatsappGreetingMessage} onChange={(e) => setForm({ ...form, whatsappGreetingMessage: e.target.value })} placeholder="Olá! Sou o assistente virtual..." />
          </div>
          <div className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <Bot className="h-4 w-4 shrink-0 text-rose-400" />
            <label className="flex items-center gap-2 text-sm text-rose-100">
              <input type="checkbox" checked={form.whatsappAiEnabled} onChange={(e) => setForm({ ...form, whatsappAiEnabled: e.target.checked })} className="accent-rose-500" />
              Usar IA para entender mensagens em linguagem natural (recomendado)
            </label>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-rose-100/45">
          Sem IA, o bot usa um fluxo de menu com palavras-chave e botões — funciona mesmo sem chave de API.
        </p>
      </div>

      <button type="submit" disabled={saving} className="vixt-btn-primary">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="h-4 w-4" /> Salvar alterações</>}
      </button>
    </form>

    <ChangePasswordForm accountEmail={accountEmail} />
    </div>
  );
}
