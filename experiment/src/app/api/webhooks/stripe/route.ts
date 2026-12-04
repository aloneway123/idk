import { NextRequest } from "next/server";
import { handleStripeWebhook } from "@/lib/payments";
import { ApiError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const signature = req.headers.get("stripe-signature") ?? "";
  const raw = await req.text();
  try {
    const result = await handleStripeWebhook(raw, signature);
    return Response.json(result);
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("[stripe-webhook]", error);
    return Response.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}