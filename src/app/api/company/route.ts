import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { companySettingsSchema } from "@/lib/validations";
import { encryptSecret } from "@/lib/whatsapp/crypto";

export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      include: {
        workingHours: { orderBy: { dayOfWeek: "asc" } },
        cancellationPolicy: true,
        whatsappConfig: true,
        subscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    });
    // Nunca expõe segredos, mesmo cifrados, em endpoints JSON.
    const { whatsappConfig, ...safeCompany } = company as any;
    return ok({
      ...safeCompany,
      whatsappConfig: whatsappConfig
        ? {
            phoneNumberId: whatsappConfig.phoneNumberId,
            displayPhone: whatsappConfig.displayPhone,
            greetingMessage: whatsappConfig.greetingMessage,
            enabled: whatsappConfig.enabled,
            aiEnabled: whatsappConfig.aiEnabled,
            hasAccessToken: Boolean(whatsappConfig.accessToken),
            hasVerifyToken: Boolean(whatsappConfig.verifyToken),
            hasAppSecret: Boolean(whatsappConfig.appSecret),
          }
        : null,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const body = companySettingsSchema.parse(await req.json());

    await prisma.$transaction(async (tx) => {
      // Preserva outras chaves de Company.settings (ex.: createdFrom).
      const current = await tx.company.findUnique({
        where: { id: companyId },
        select: { settings: true },
      });
      const currentSettings =
        current?.settings && typeof current.settings === "object" && !Array.isArray(current.settings)
          ? (current.settings as Record<string, unknown>)
          : {};

      await tx.company.update({
        where: { id: companyId },
        data: {
          settings: {
            ...currentSettings,
            lunch: {
              enabled: body.lunchEnabled,
              startTime: body.lunchStartTime,
              durationMin: body.lunchDurationMin,
            },
          },
          name: body.name,
          description: body.description || null,
          logoUrl: body.logoUrl || null,
          phone: body.phone || null,
          whatsapp: body.whatsapp || null,
          address: body.address || null,
          addressNumber: body.addressNumber || null,
          neighborhood: body.neighborhood || null,
          zipCode: body.zipCode || null,
          city: body.city || null,
          state: body.state || null,
          cpfCnpj: body.cpfCnpj ? body.cpfCnpj.replace(/\D/g, "") : null,
        },
      });

      if (Array.isArray(body.workingHours)) {
        for (const wh of body.workingHours) {
          await tx.workingHour.upsert({
            where: { companyId_dayOfWeek: { companyId, dayOfWeek: wh.dayOfWeek } },
            update: { openTime: wh.openTime, closeTime: wh.closeTime, enabled: wh.enabled },
            create: { companyId, dayOfWeek: wh.dayOfWeek, openTime: wh.openTime, closeTime: wh.closeTime, enabled: wh.enabled },
          });
        }
      }

      if (body.minAdvanceHours !== undefined || body.minRescheduleHours !== undefined) {
        await tx.cancellationPolicy.upsert({
          where: { companyId },
          update: {
            minAdvanceHours: body.minAdvanceHours ?? 4,
            minRescheduleHours: body.minRescheduleHours ?? 2,
          },
          create: {
            companyId,
            minAdvanceHours: body.minAdvanceHours ?? 4,
            minRescheduleHours: body.minRescheduleHours ?? 2,
          },
        });
      }

      await tx.whatsAppConfig.upsert({
        where: { companyId },
        update: {
          phoneNumberId: body.whatsappPhoneNumberId || null,
          displayPhone: body.whatsappDisplayPhone || null,
          // Tokens em branco não apagam os salvos (o form não devolve o valor mascarado).
          ...(body.whatsappAccessToken ? { accessToken: encryptSecret(body.whatsappAccessToken) } : {}),
          ...(body.whatsappVerifyToken ? { verifyToken: encryptSecret(body.whatsappVerifyToken) } : {}),
          ...(body.whatsappAppSecret ? { appSecret: encryptSecret(body.whatsappAppSecret) } : {}),
          greetingMessage: body.whatsappGreetingMessage || null,
          enabled: body.whatsappEnabled,
          aiEnabled: body.whatsappAiEnabled,
        },
        create: {
          companyId,
          phoneNumberId: body.whatsappPhoneNumberId || null,
          displayPhone: body.whatsappDisplayPhone || null,
          accessToken: encryptSecret(body.whatsappAccessToken),
          verifyToken: encryptSecret(body.whatsappVerifyToken),
          appSecret: encryptSecret(body.whatsappAppSecret),
          greetingMessage: body.whatsappGreetingMessage || null,
          enabled: body.whatsappEnabled,
          aiEnabled: body.whatsappAiEnabled,
        },
      });
    });

    return ok({ message: "Configurações salvas" });
  } catch (e) {
    return handleError(e);
  }
}
