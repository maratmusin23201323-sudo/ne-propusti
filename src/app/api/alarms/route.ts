import { listAlarms } from "@/lib/alarms"
import { requireSession } from "@/lib/guard"
import { bindRequest, userId } from "@/lib/http"

export async function GET(request: Request) {
  const denied = await requireSession(request)
  if (denied) return denied
  const db = await bindRequest()
  return Response.json({ alarms: await listAlarms(db, userId()) })
}
