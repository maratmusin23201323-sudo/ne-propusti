import { requireSession } from "@/lib/guard"
import { bindRequest, jsonError, userId } from "@/lib/http"
import { deliverToUser } from "@/lib/push"
import { buildPushPayload } from "@/lib/push-payload"
import { countSubscriptions } from "@/lib/store"

export async function POST(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  if ((await countSubscriptions(db, userId())) === 0) {
    return jsonError("Сначала разрешите уведомления", 400)
  }
  const message = buildPushPayload({
    reminderId: "test",
    title: "Проверка",
    body: "Уведомления работают. Можно закрыть.",
    kind: "due",
    occurrenceKey: "test",
  })
  const delivered = await deliverToUser(db, userId(), message, 120)
  if (delivered === 0) return jsonError("Не удалось отправить. Разрешите уведомления ещё раз.", 502)
  return Response.json({ ok: true, delivered })
}
