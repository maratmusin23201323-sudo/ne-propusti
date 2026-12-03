import type { AppDb } from "./db"
import { deriveState } from "./format"
import { listLessonReminders, listReminders } from "./store"
import { getTimetableSettings, isRinging, lessonPushBody } from "./timetable"

export type AlarmDto = {
  reminderId: string
  occurrenceKey: string | null
  title: string
  body: string
  lesson: boolean
  snoozeMinutes: number
  autoSpeak: boolean
}

/** Reminders that are due right now and whose mode wants the in-app siren. */
export async function listAlarms(db: AppDb, userId: string, now = new Date()): Promise<AlarmDto[]> {
  const nowMs = now.getTime()
  const alarms: AlarmDto[] = []
  for (const reminder of await listReminders(db, userId, now)) {
    if (!reminder.mode.siren || deriveState(reminder, nowMs) !== "overdue") continue
    alarms.push({
      reminderId: reminder.id,
      occurrenceKey: reminder.occurrenceKey,
      title: reminder.title,
      body: reminder.note?.trim() || "Пора сделать.",
      lesson: false,
      snoozeMinutes: 10,
      autoSpeak: reminder.mode.autoSpeak,
    })
  }
  const lessons = (await listLessonReminders(db, userId, now)).filter((item) => item.mode.siren)
  if (lessons.length > 0) {
    const settings = await getTimetableSettings(db, userId)
    for (const reminder of lessons) {
      if (!isRinging(reminder, settings, nowMs) || !reminder.occurrenceAt) continue
      alarms.push({
        reminderId: reminder.id,
        occurrenceKey: reminder.occurrenceKey,
        title: `Урок: ${reminder.title}`,
        body: lessonPushBody(reminder, Date.parse(reminder.occurrenceAt), nowMs),
        lesson: true,
        snoozeMinutes: 5,
        autoSpeak: reminder.mode.autoSpeak,
      })
    }
  }
  return alarms
}
