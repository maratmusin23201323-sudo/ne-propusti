import { generateVAPIDKeys, sendNotification, setVapidDetails } from "web-push"
import type { AppDb } from "./db"
import type { PushMessage } from "./push-payload"
import { deleteSubscriptionById, listSubscriptions } from "./store"

type Keys = { publicKey: string; privateKey: string }

let configured = ""

export async function vapidSubject(): Promise<string> {
  const subject = process.env.VAPID_SUBJECT?.trim()
  if (subject) return subject
  return "mailto:reminders@localhost"
}

async function metaGet(db: AppDb, key: string): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM meta WHERE key = ?`).get(key)
  return row?.value == null ? null : String(row.value)
}

async function metaSet(db: AppDb, key: string, value: string) {
  await db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value)
}

/** Env keys win. Otherwise the first boot stores a generated pair in the database. */
export async function getVapidKeys(db: AppDb): Promise<Keys> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim()
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim()
  if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate }
  const storedPublic = await metaGet(db, "vapid_public")
  const storedPrivate = await metaGet(db, "vapid_private")
  if (storedPublic && storedPrivate) return { publicKey: storedPublic, privateKey: storedPrivate }
  const generated = generateVAPIDKeys()
  await metaSet(db, "vapid_public", generated.publicKey)
  await metaSet(db, "vapid_private", generated.privateKey)
  return generated
}

function statusCode(error: unknown): number {
  if (typeof error === "object" && error && "statusCode" in error) {
    return Number((error as { statusCode: number }).statusCode)
  }
  return 0
}

export async function deliverToUser(
  db: AppDb,
  userId: string,
  message: PushMessage,
  ttl: number,
): Promise<number> {
  const subscriptions = await listSubscriptions(db, userId)
  if (subscriptions.length === 0) return 0
  const keys = await getVapidKeys(db)
  const subject = await vapidSubject()
  const signature = `${subject}:${keys.publicKey}`
  if (configured !== signature) {
    setVapidDetails(subject, keys.publicKey, keys.privateKey)
    configured = signature
  }
  let delivered = 0
  for (const subscription of subscriptions) {
    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        JSON.stringify(message),
        { TTL: ttl, urgency: "high" },
      )
      delivered += 1
      console.info(`[push] ${message.kind} reminder=${message.reminderId}`)
    } catch (error) {
      const status = statusCode(error)
      console.error(`[push] failed status=${status}`)
      if (status === 404 || status === 410) await deleteSubscriptionById(db, subscription.id)
    }
  }
  return delivered
}
