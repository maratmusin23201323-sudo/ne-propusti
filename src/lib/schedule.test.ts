import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { DateTime } from "luxon"
import { currentOpen, firstOccurrence, type ScheduleInput } from "./schedule"

function input(overrides: Partial<ScheduleInput> = {}): ScheduleInput {
  return {
    localDate: "2026-12-03",
    localTime: "09:00",
    timezone: "UTC",
    repeatRule: "none",
    repeatDays: [],
    status: "active",
    completedOccurrence: null,
    ...overrides,
  }
}

function at(iso: string, zone = "UTC") {
  return DateTime.fromISO(iso, { zone })
}

describe("schedule", () => {
  it("keeps a one-shot until it is completed", () => {
    const open = currentOpen(input(), at("2026-12-03T08:00:00Z"))
    assert.equal(open?.key, "2026-12-03T09:00")
    const done = currentOpen(input({ status: "done", completedOccurrence: "2026-12-03T09:00" }), at("2026-12-03T10:00:00Z"))
    assert.equal(done, null)
  })

  it("shows the latest missed daily slot, then the next day after done", () => {
    const overdue = currentOpen(
      input({ localDate: "2026-12-01", repeatRule: "daily" }),
      at("2026-12-03T15:00:00Z"),
    )
    assert.equal(overdue?.key, "2026-12-03T09:00")
    const next = currentOpen(
      input({
        localDate: "2026-12-01",
        repeatRule: "daily",
        completedOccurrence: "2026-12-03T09:00",
      }),
      at("2026-12-03T15:00:00Z"),
    )
    assert.equal(next?.key, "2026-12-04T09:00")
  })

  it("moves custom days to the next selected weekday", () => {
    const first = firstOccurrence(input({ repeatRule: "custom", repeatDays: [1] }))
    assert.equal(first.toFormat("yyyy-MM-dd"), "2026-12-07")
    assert.equal(first.weekday, 1)
  })

  it("repeats weekly on the start weekday", () => {
    const next = currentOpen(
      input({ repeatRule: "weekly", completedOccurrence: "2026-12-03T09:00" }),
      at("2026-12-03T12:00:00Z"),
    )
    assert.equal(next?.key, "2026-12-10T09:00")
  })

  it("clamps a monthly reminder to the last day of a short month", () => {
    const next = currentOpen(
      input({
        localDate: "2026-01-31",
        repeatRule: "monthly",
        completedOccurrence: "2026-01-31T09:00",
      }),
      at("2026-02-01T12:00:00Z"),
    )
    assert.equal(next?.key, "2026-02-28T09:00")
    const march = currentOpen(
      input({
        localDate: "2026-01-31",
        repeatRule: "monthly",
        completedOccurrence: "2026-02-28T09:00",
      }),
      at("2026-03-01T12:00:00Z"),
    )
    assert.equal(march?.key, "2026-03-31T09:00")
  })

  it("keeps the local hour across a daylight-saving change", () => {
    const next = currentOpen(
      input({
        localDate: "2026-03-28",
        timezone: "Europe/Berlin",
        repeatRule: "daily",
        completedOccurrence: "2026-03-28T09:00",
      }),
      at("2026-03-28T12:00:00", "Europe/Berlin"),
    )
    assert.equal(next?.key, "2026-03-29T09:00")
    assert.equal(next?.at.hour, 9)
  })
})
