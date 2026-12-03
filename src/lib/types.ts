export type RepeatRule = "none" | "daily" | "weekly" | "monthly" | "custom"
export type PresetKey = "calm" | "normal" | "persistent"
export type ReminderStatus = "active" | "done"

export type ModeDto = {
  id: string
  name: string
  presetKey: PresetKey | null
  nagIntervalMinutes: number
  advanceMinutes: number[]
  autoSpeak: boolean
  /** Full-screen alarm with a loud sound while the app is open. */
  siren: boolean
  isDefault: boolean
}

export type ReminderDto = {
  id: string
  title: string
  note: string | null
  localDate: string
  localTime: string
  timezone: string
  repeatRule: RepeatRule
  repeatDays: number[]
  status: ReminderStatus
  snoozeUntil: string | null
  completedAt: string | null
  occurrenceAt: string | null
  occurrenceKey: string | null
  createdAt: string
  updatedAt: string
  /** Set when this reminder is generated from a timetable lesson. */
  lessonId: string | null
  /** For lessons: minutes after occurrenceAt when the lesson ends and nagging stops. */
  activeMinutes: number | null
  mode: ModeDto
}

export type ReminderWrite = {
  title: string
  note: string | null
  localDate: string
  localTime: string
  timezone: string
  repeatRule: RepeatRule
  repeatDays: number[]
  modeId: string
}

export type ModeWrite = {
  name: string
  nagIntervalMinutes: number
  advanceMinutes: number[]
  autoSpeak: boolean
  siren?: boolean
  makeDefault?: boolean
}
