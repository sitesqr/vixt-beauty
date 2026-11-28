import { getDashboardCompany } from "@/lib/dashboard-access";
import { PageHeader } from "@/components/dashboard/ui";
import { WalletCard } from "@/components/dashboard/wallet-card";

export const dynamic = "force-dynamic";

export default async function Page() {
  await getDashboardCompany();
  return (
    <>
      <PageHeader
        title="Minha carteira"
        description="Acompanhe e saque 100% dos pagamentos dos planos mensais dos seus clientes."
      />
      <WalletCard />
    </>
  );
}
