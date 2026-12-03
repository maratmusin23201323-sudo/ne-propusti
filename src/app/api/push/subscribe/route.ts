import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, readJson, userId } from "@/lib/http"
import { deleteSubscriptionByEndpoint, saveSubscription } from "@/lib/store"

function subscriptionFrom(body: Record<string, unknown>) {
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : ""
  const keys = body.keys
  const record = keys && typeof keys === "object" ? (keys as Record<string, unknown>) : {}
  const p256dh = typeof record.p256dh === "string" ? record.p256dh : ""
  const auth = typeof record.auth === "string" ? record.auth : ""
  const expirationTime = typeof body.expirationTime === "number" ? body.expirationTime : null
  return { endpoint, p256dh, auth, expirationTime }
}

export async function POST(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  if (!body) return jsonError("Нет данных подписки", 400)
  const subscription = subscriptionFrom(body)
  if (!subscription.endpoint.startsWith("https://") || !subscription.p256dh || !subscription.auth) {
    return jsonError("Подписка неполная", 400)
  }
  const userAgent = request.headers.get("user-agent")
  await saveSubscription(db, userId(), subscription, userAgent)
  return Response.json({ ok: true })
}

export async function DELETE(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  const body = await readJson(request)
  const endpoint = body && typeof body.endpoint === "string" ? body.endpoint : ""
  if (!endpoint) return jsonError("Нет подписки", 400)
  deleteSubscriptionByEndpoint(db, endpoint)
  return Response.json({ ok: true })
}
