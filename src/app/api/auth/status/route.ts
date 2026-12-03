import { pinStatus, SESSION_COOKIE, sessionUser } from "@/lib/auth"
import { currentUserId } from "@/lib/db"
import { bindRequest } from "@/lib/http"
import { readCookie } from "@/lib/guard"

export async function GET(request: Request) {
  const db = await bindRequest()
  const userId = currentUserId()
  const status = await pinStatus(db, userId)
  const unlocked = (await sessionUser(db, readCookie(request, SESSION_COOKIE))) === userId
  return Response.json({ pinSet: status.pinSet, unlocked, lockedForSeconds: status.lockedForSeconds })
}
