import type { ReminderDto } from "./types"

function icsEscape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\n|\r/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;")
}

function fold(line: string): string {
  const chunks: string[] = []
  let current = ""
  let currentBytes = 0
  for (const char of line) {
    const size = Buffer.byteLength(char)
    const limit = chunks.length === 0 ? 73 : 72
    if (current && currentBytes + size > limit) {
      chunks.push(current)
      current = char
      currentBytes = size
    } else {
      current += char
      currentBytes += size
    }
  }
  if (current) chunks.push(current)
  return chunks.map((chunk, index) => (index === 0 ? chunk : ` ${chunk}`)).join("\r\n")
}

function stamp(date: string, time: string): string {
  return `${date.replace(/-/g, "")}T${time.replace(":", "")}00`
}

function alarm(trigger: string, description: string): string[] {
  return [
    "BEGIN:VALARM",
    `TRIGGER:${trigger}`,
    "ACTION:DISPLAY",
    fold(`DESCRIPTION:${icsEscape(description)}`),
    "END:VALARM",
  ]
}

function triggerFor(minutes: number): string {
  if (minutes === 1440) return "-PT1D"
  if (minutes === 60) return "-PT1H"
  if (minutes === 15) return "-PT15M"
  if (minutes <= 0) return "-PT0M"
  return `-PT${minutes}M`
}

const BYDAY = ["", "MO", "TU", "WE", "TH", "FR", "SA", "SU"]

function rrule(reminder: ReminderDto): string | null {
  if (reminder.repeatRule === "daily") return "RRULE:FREQ=DAILY"
  if (reminder.repeatRule === "weekly") return "RRULE:FREQ=WEEKLY"
  if (reminder.repeatRule === "monthly") return "RRULE:FREQ=MONTHLY"
  if (reminder.repeatRule === "custom" && reminder.repeatDays.length > 0) {
    const days = reminder.repeatDays.map((day) => BYDAY[day]).filter(Boolean)
    if (days.length === 0) return null
    return `RRULE:FREQ=WEEKLY;BYDAY=${days.join(",")}`
  }
  return null
}

export function buildIcs(reminder: ReminderDto, now = new Date()): string {
  const description = [
    reminder.note?.trim() || "",
    "Запасное напоминание из приложения «Не пропусти».",
  ]
    .filter(Boolean)
    .join("\n")
  const advances = reminder.mode.advanceMinutes.length > 0 ? reminder.mode.advanceMinutes : [0]
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Ne Propusti//Reminders//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    fold(`UID:${reminder.id}@nepropusti`),
    `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")}`,
    `DTSTART:${stamp(reminder.localDate, reminder.localTime)}`,
    fold(`SUMMARY:${icsEscape(reminder.title)}`),
    fold(`DESCRIPTION:${icsEscape(description)}`),
  ]
  const rule = rrule(reminder)
  if (rule) lines.push(rule)
  const seen = new Set<number>()
  for (const minutes of advances) {
    if (seen.has(minutes)) continue
    seen.add(minutes)
    lines.push(...alarm(triggerFor(minutes), reminder.title))
  }
  if (!seen.has(0)) lines.push(...alarm("-PT0M", reminder.title))
  lines.push("END:VEVENT", "END:VCALENDAR")
  return `${lines.join("\r\n")}\r\n`
}
