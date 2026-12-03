import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildIcs } from "./ics"
import type { ReminderDto } from "./types"

const reminder: ReminderDto = {
  id: "abc",
  title: "Позвонить маме",
  note: "После обеда",
  localDate: "2026-12-03",
  localTime: "18:30",
  timezone: "Europe/Moscow",
  repeatRule: "weekly",
  repeatDays: [],
  status: "active",
  snoozeUntil: null,
  completedAt: null,
  occurrenceAt: "2026-12-03T15:30:00.000Z",
  occurrenceKey: "2026-12-03T18:30",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  lessonId: null,
  activeMinutes: null,
  mode: {
    id: "mode",
    name: "Настойчивый",
    presetKey: "persistent",
    nagIntervalMinutes: 1,
    advanceMinutes: [60, 15],
    autoSpeak: true,
    siren: true,
    isDefault: false,
  },
}

describe("ics", () => {
  it("adds calendar alarms and a weekly repeat", () => {
    const text = buildIcs(reminder, new Date("2026-12-01T00:00:00Z"))
    assert.match(text, /BEGIN:VCALENDAR/)
    assert.match(text, /DTSTART:20261203T183000/)
    assert.match(text, /RRULE:FREQ=WEEKLY/)
    assert.match(text, /TRIGGER:-PT1H/)
    assert.match(text, /TRIGGER:-PT15M/)
    assert.match(text, /TRIGGER:-PT0M/)
    assert.match(text, /Позвонить маме/)
    assert.match(text, /\r\n/)
  })
})
