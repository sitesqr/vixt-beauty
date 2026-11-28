import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/**
 * Health check usado pelo Render e por monitoramento externo.
 * Responde 200 quando a aplicação está no ar e o banco responde; 503 quando
 * o banco está indisponível, para que o orquestrador possa reiniciar/reagir.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();

  try {
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        status: "ok",
        service: "vixt-beauty",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        database: "up",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        service: "vixt-beauty",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        database: "down",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
