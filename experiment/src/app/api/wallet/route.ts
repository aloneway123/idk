import { apiRoute, ok } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { userLedger, walletSummary } from "@/lib/ledger";
import { listPayouts, listPurchases } from "@/lib/payments";
import { TOKEN_PACKS, config, flags } from "@/lib/config";

export const GET = apiRoute(async (_req, ctx) => {
  const user = requireUser(ctx.user);
  const [wallet, ledger, purchases, payouts] = await Promise.all([
    walletSummary(user.id),
    userLedger(user.id, 80),
    listPurchases(user.id),
    listPayouts(user.id),
  ]);
  return ok({
    wallet,
    ledger,
    purchases,
    payouts,
    packs: TOKEN_PACKS,
    paymentsMode: flags.stripe ? "stripe" : "sandbox",
    payoutAccount: user.stripeAccountId,
    minPayoutTokens: config.minPayoutTokens,
    tokenCents: config.tokenCents,
  });
}, { auth: true });