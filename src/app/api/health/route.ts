import { bindRequest, userId } from "@/lib/http"
import { getVapidKeys } from "@/lib/push"
import { schedulerStatus } from "@/lib/scheduler"
import { countSubscriptions } from "@/lib/store"

export async function GET() {
  const db = await bindRequest()
  const keys = await getVapidKeys(db)
  const scheduler = schedulerStatus()
  return Response.json({
    ok: true,
    now: new Date().toISOString(),
    subscriptions: await countSubscriptions(db, userId()),
    vapid: Boolean(keys.publicKey),
    scheduler,
  })
}
