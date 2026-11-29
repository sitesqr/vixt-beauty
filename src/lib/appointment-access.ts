import { prisma } from "@/lib/prisma";
import type { SessionPayload } from "@/lib/auth";
import { isClientRemovedFromCompany } from "./client-access";

type AppointmentRef = {
  id: string;
  companyId: string;
  professionalId: string;
  clientId: string;
};

export type AppointmentAccess = {
  /** Dono da empresa ou super admin: gerencia qualquer atendimento da empresa. */
  isManager: boolean;
  /** Profissional: apenas os próprios atendimentos. */
  isOwnProfessional: boolean;
  /** Cliente: apenas os próprios agendamentos. */
  isClient: boolean;
  canManage: boolean;
};

/**
 * Resolve as permissões do usuário sobre um agendamento.
 *
 * Um PROFESSIONAL só é considerado próprio quando seu usuário está vinculado
 * ao registro Professional (Professional.userId). Isso é feito com uma consulta
 * ao banco, nunca confiando apenas no papel do JWT.
 */
export async function getAppointmentAccess(
  session: SessionPayload,
  appt: AppointmentRef
): Promise<AppointmentAccess> {
  const isManager =
    (session.role === "OWNER" && session.companyId === appt.companyId) ||
    session.role === "SUPER_ADMIN";

  const clientRemoved = session.role === "CLIENT"
    ? await isClientRemovedFromCompany(session.userId, appt.companyId)
    : false;
  const isClient = session.role === "CLIENT" && session.userId === appt.clientId && !clientRemoved;

  let isOwnProfessional = false;
  if (session.role === "PROFESSIONAL" && session.companyId === appt.companyId) {
    const pro = await prisma.professional.findFirst({
      where: { id: appt.professionalId, companyId: appt.companyId, userId: session.userId },
      select: { id: true },
    });
    isOwnProfessional = Boolean(pro);
  }

  return {
    isManager,
    isOwnProfessional,
    isClient,
    canManage: isManager || isOwnProfessional,
  };
}
