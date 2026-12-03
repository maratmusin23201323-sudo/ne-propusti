import type { AppDb } from "./db"
import { plural } from "./modes"
import { buildPushPayload, ttlSeconds, type PushKind, type PushMessage } from "./push-payload"
import { deliverToUser } from "./push"
import { parseKey, previousOccurrence, type ScheduleInput } from "./schedule"
import {
  clearSnooze,
  forgetNotification,
  hasNotification,
  knownUserIds,
  listActiveForTick,
  markNag,
  recordNotification,
  type ActiveReminder,
} from "./store"

const MAX_NAG_CATCHUP = 8

export type TickResult = {
  sent: number
  notifications: { reminderId: string; kind: PushKind; tag: string }[]
}

type Deliver = (message: PushMessage, ttl: number) => Promise<number>

function scheduleOf(reminder: ActiveReminder): ScheduleInput {
  return {
    localDate: reminder.localDate,
    localTime: reminder.localTime,
    timezone: reminder.timezone,
    repeatRule: reminder.repeatRule,
    repeatDays: reminder.repeatDays,
    status: "active",
    completedOccurrence: null,
  }
}

function withNote(base: string, note: string | null): string {
  const extra = note?.trim()
  if (!extra) return base
  return `${base} ${extra}`.slice(0, 180)
}

function advanceBody(msUntil: number): string {
  const minutes = Math.max(1, Math.round(msUntil / 60000))
  if (minutes >= 20 * 60) return "Через 1 день"
  if (minutes >= 90) {
    const hours = Math.round(minutes / 60)
    return `Через ${hours} ${plural(hours, "час", "часа", "часов")}`
  }
  if (minutes >= 50 && minutes <= 70) return "Через час"
  return `Через ${minutes} ${plural(minutes, "минуту", "минуты", "минут")}`
}

function bodyFor(kind: PushKind, reminder: ActiveReminder, msUntil: number): string {
  if (kind === "advance") return withNote(advanceBody(msUntil), reminder.note)
  if (kind === "nag") return "Вы ещё не нажали «Сделано»."
  if (kind === "snooze") return withNote("Снова пора сделать.", reminder.note)
  return withNote("Пора сделать.", reminder.note)
}

export async function runTick(
  db: AppDb,
  options?: { now?: Date; deliver?: Deliver; graceMs?: number },
): Promise<TickResult> {
  const now = options?.now ?? new Date()
  const nowMs = now.getTime()
  const stamp = now.toISOString()
  const result: TickResult = { sent: 0, notifications: [] }

  for (const userId of await knownUserIds(db)) {
    const deliver: Deliver =
      options?.deliver ?? ((message, ttl) => deliverToUser(db, userId, message, ttl))
    const reminders = await listActiveForTick(db, userId, now)

    for (const original of reminders) {
      const occurrenceKey = original.occurrenceKey
      if (!original.occurrenceAt || !occurrenceKey) continue
      const occMs = Date.parse(original.occurrenceAt)
      if (!Number.isFinite(occMs)) continue
      let reminder = original
      const snoozeMs = reminder.snoozeUntil ? Date.parse(reminder.snoozeUntil) : null
      if (snoozeMs && snoozeMs > nowMs) continue

      const send = async (kind: PushKind, advanceMinutes?: number) => {
        const message = buildPushPayload({
          reminderId: reminder.id,
          title: reminder.title,
          body: bodyFor(kind, reminder, occMs - nowMs),
          kind,
          occurrenceKey,
          advanceMinutes,
          snoozeMinutes: 10,
        })
        const delivered = await deliver(message, ttlSeconds(kind, reminder.mode.nagIntervalMinutes))
        if (delivered <= 0) return false
        result.sent += 1
        result.notifications.push({ reminderId: reminder.id, kind, tag: message.tag })
        return true
      }

      if (snoozeMs && snoozeMs <= nowMs) {
        if (nowMs >= occMs) {
          const claimed = await recordNotification(db, {
            reminderId: reminder.id,
            occurrenceKey,
            kind: "snooze",
            advanceMinutes: null,
            slot: new Date(snoozeMs).toISOString(),
            sentAt: stamp,
          })
          if (claimed) {
            const ok = await send("snooze")
            if (!ok) {
              await forgetNotification(db, reminder.id, occurrenceKey, "snooze", null, new Date(snoozeMs).toISOString())
              continue
            }
          }
          await clearSnooze(db, reminder.id, stamp)
          if (!(await hasNotification(db, reminder.id, occurrenceKey, "due", null))) {
            await recordNotification(db, {
              reminderId: reminder.id,
              occurrenceKey,
              kind: "due",
              advanceMinutes: null,
              sentAt: stamp,
            })
          }
          await markNag(db, reminder.id, stamp, false)
          continue
        }
        await clearSnooze(db, reminder.id, stamp)
        reminder = { ...reminder, snoozeUntil: null }
      }

      if (nowMs < occMs) {
        const occurrence = parseKey(occurrenceKey, reminder.timezone)
        const previous = occurrence.isValid
          ? previousOccurrence(scheduleOf(reminder), occurrence)
          : null
        for (const minutes of reminder.mode.advanceMinutes) {
          if (await hasNotification(db, reminder.id, occurrenceKey, "advance", minutes)) continue
          const fireAt = occMs - minutes * 60 * 1000
          const overlapsPrevious = previous ? fireAt <= previous.toMillis() : false
          if (fireAt > nowMs) continue
          if (overlapsPrevious) {
            await recordNotification(db, {
              reminderId: reminder.id,
              occurrenceKey,
              kind: "advance_skipped",
              advanceMinutes: minutes,
              sentAt: stamp,
            })
            continue
          }
          const claimed = await recordNotification(db, {
            reminderId: reminder.id,
            occurrenceKey,
            kind: "advance",
            advanceMinutes: minutes,
            sentAt: stamp,
          })
          if (!claimed) continue
          const ok = await send("advance", minutes)
          if (!ok) await forgetNotification(db, reminder.id, occurrenceKey, "advance", minutes, null)
        }
        continue
      }

      const dueSent = await hasNotification(db, reminder.id, occurrenceKey, "due", null)
      if (!dueSent) {
        const claimed = await recordNotification(db, {
          reminderId: reminder.id,
          occurrenceKey,
          kind: "due",
          advanceMinutes: null,
          sentAt: stamp,
        })
        if (claimed) {
          const ok = await send("due")
          if (!ok) {
            await forgetNotification(db, reminder.id, occurrenceKey, "due", null, null)
            continue
          }
          await markNag(db, reminder.id, stamp, false)
        }
        continue
      }

      let cursor = reminder.lastNagAt ? Date.parse(reminder.lastNagAt) : occMs
      const intervalMs = Math.max(1, reminder.mode.nagIntervalMinutes) * 60 * 1000
      let caughtUp = 0
      while (nowMs - cursor >= intervalMs && caughtUp < MAX_NAG_CATCHUP) {
        const slotMs = cursor + intervalMs
        const slot = new Date(slotMs).toISOString()
        const claimed = await recordNotification(db, {
          reminderId: reminder.id,
          occurrenceKey,
          kind: "nag",
          advanceMinutes: null,
          slot,
          sentAt: stamp,
        })
        if (claimed) {
          const ok = await send("nag")
          if (!ok) {
            await forgetNotification(db, reminder.id, occurrenceKey, "nag", null, slot)
            break
          }
          caughtUp += 1
        }
        cursor = slotMs
        await markNag(db, reminder.id, new Date(cursor).toISOString(), false)
      }
      if (caughtUp === MAX_NAG_CATCHUP && nowMs - cursor >= intervalMs) {
        await markNag(db, reminder.id, stamp, false)
      }
    }
  }

  return result
}
