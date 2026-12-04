import { apiRoute, ok } from "@/lib/http";
import { marketplaceStats } from "@/lib/tasks";
import { topProviders } from "@/lib/users";
import { ledgerIntegrity } from "@/lib/ledger";
import { CATEGORIES, MODELS, TOKEN_PACKS, config, flags } from "@/lib/config";

export const GET = apiRoute(async () => {
  const [stats, providers, integrity] = await Promise.all([marketplaceStats(), topProviders(6), ledgerIntegrity()]);
  return ok({
    stats,
    providers,
    categories: CATEGORIES,
    models: MODELS,
    packs: TOKEN_PACKS,
    feeBps: config.platformFeeBps,
    tokenCents: config.tokenCents,
    paymentsMode: flags.stripe ? "stripe" : "sandbox",
    ledgerBalanced: integrity.balanced,
  });
});