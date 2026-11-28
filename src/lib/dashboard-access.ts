import "server-only";
import { redirect } from "next/navigation";
import { AuthError, requireCompanyContext } from "./auth";

/**
 * Garante que uma página do dashboard tenha um tenant válido e revalide o
 * vínculo do usuário no banco. O JWT pode estar desatualizado se a empresa
 * foi excluída ou a membership removida após o login.
 */
export async function getDashboardCompany(): Promise<string> {
  try {
    const { companyId } = await requireCompanyContext();
    return companyId;
  } catch (e) {
    if (e instanceof AuthError && (e.status === 401 || e.status === 403)) {
      redirect("/login");
    }
    throw e;
  }
}
