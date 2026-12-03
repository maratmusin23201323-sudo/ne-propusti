import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, it } from "node:test"
import { listAlarms } from "./alarms"
import { openDatabase } from "./db"
import type { PushMessage } from "./push-payload"
import { completeReminder, listModes, listReminders } from "./store"
import { runTick } from "./tick"
import { getTimetable, lessonPlan, nextLessonDate, saveTimetable, updateTimetableSettings } from "./timetable"

async function harness() {
  const db = await openDatabase(":memory:")
  const sent: PushMessage[] = []
  const deliver = async (message: PushMessage) => {
    sent.push(message)
    return 1
  }
  return { db, sent, deliver }
}

const MONDAY_LESSONS = [
  { weekday: 1, number: 1, start: "08:30", end: "09:15", subject: "Алгебра", room: "214", teacher: "Иванова М. П." },
  { weekday: 1, number: 2, start: "09:25", end: "10:10", subject: "Физика", room: null, teacher: null },
]

// Monday 7 December 2026. Moscow is UTC+3, so 08:25 MSK = 05:25Z.
const BEFORE = new Date("2026-12-07T04:00:00Z")

function at(iso: string, plusMinutes = 0) {
  return new Date(new Date(iso).getTime() + plusMinutes * 60000)
}

async function tickMinutes(db: Awaited<ReturnType<typeof openDatabase>>, deliver: (m: PushMessage) => Promise<number>, fromIso: string, minutes: number) {
  for (let minute = 0; minute <= minutes; minute++) await runTick(db, { now: at(fromIso, minute), deliver })
}

describe("timetable scheduling", () => {
  it("plans the reminder 5 minutes before the start and stops at the lesson end", () => {
    assert.deepEqual(lessonPlan("08:30", "09:15"), { localTime: "08:25", activeMinutes: 50 })
    assert.deepEqual(lessonPlan("08:30", null), { localTime: "08:25", activeMinutes: 50 })
    assert.deepEqual(lessonPlan("00:02", "00:40"), { localTime: "00:00", activeMinutes: 40 })
    assert.equal(nextLessonDate(1, "08:25", "Europe/Moscow", BEFORE), "2026-12-07")
    assert.equal(nextLessonDate(1, "08:25", "Europe/Moscow", at("2026-12-07T05:26:00Z")), "2026-12-14")
    assert.equal(nextLessonDate(3, "08:25", "Europe/Moscow", BEFORE), "2026-12-09")
  })

  it("pushes «Через 5 минут: …» then nags until the lesson ends, never into the next lesson", async () => {
    const { db, sent, deliver } = await harness()
    const saved = await saveTimetable(db, "local", { lessons: MONDAY_LESSONS, timezone: "Europe/Moscow" }, BEFORE)
    assert.equal(saved.ok, true)
    // Lesson reminders stay out of the ordinary list.
    assert.equal((await listReminders(db, "local", BEFORE)).length, 0)

    await tickMinutes(db, deliver, "2026-12-07T05:20:00Z", 4)
    assert.equal(sent.length, 0, "nothing before 08:25")

    await runTick(db, { now: at("2026-12-07T05:25:00Z"), deliver })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].kind, "due")
    assert.equal(sent[0].body, "Через 5 минут: Алгебра, кабинет 214, ведёт Иванова М. П.")
    assert.equal(sent[0].lesson, true)
    assert.equal(sent[0].snoozeMinutes, 5)

    // Normal mode nags every 5 minutes. Algebra ends 09:15 MSK = 06:15Z.
    await tickMinutes(db, deliver, "2026-12-07T05:26:00Z", 60)
    const algebra = sent.filter((m) => m.reminderId === sent[0].reminderId)
    const nags = algebra.filter((m) => m.kind === "nag")
    assert.equal(nags.length, 9, "05:30 … 06:10, nothing at or after 06:15")
    assert.match(nags[0].body, /^Через 0|^Урок уже идёт: Алгебра/)

    // Physics (09:25) gets its own reminder at 09:20 MSK = 06:20Z with no extras.
    const physics = sent.filter((m) => m.reminderId !== sent[0].reminderId)
    assert.equal(physics[0].kind, "due")
    assert.equal(physics[0].body, "Через 5 минут: Физика")

    // A week later the same lesson rings again.
    const before = sent.length
    await runTick(db, { now: at("2026-12-14T05:25:00Z"), deliver })
    assert.equal(sent.slice(before).filter((m) => m.reminderId === sent[0].reminderId && m.kind === "due").length, 1)
  })

  it("stops after «Сделано», skips extra advance warnings, and respects off switch and holiday pause", async () => {
    const { db, sent, deliver } = await harness()
    const modes = await listModes(db, "local")
    const persistent = modes.find((m) => m.presetKey === "persistent")
    assert.ok(persistent)
    await updateTimetableSettings(db, "local", { modeId: persistent.id, timezone: "Europe/Moscow" }, BEFORE)
    await saveTimetable(db, "local", { lessons: MONDAY_LESSONS.slice(0, 1) }, BEFORE)

    // Persistent has 60/15-minute advances for ordinary reminders; lessons use only the 5-minute alert.
    await tickMinutes(db, deliver, "2026-12-07T04:20:00Z", 65)
    assert.equal(sent.filter((m) => m.kind === "advance").length, 0)
    assert.equal(sent[0].kind, "due")
    assert.equal(sent[0].siren, true)
    const alarms = await listAlarms(db, "local", at("2026-12-07T05:26:30Z"))
    assert.equal(alarms.length, 1)
    assert.equal(alarms[0].lesson, true)

    const timetable = await getTimetable(db, "local", at("2026-12-07T05:27:00Z"))
    const lesson = timetable.lessons[0]
    assert.equal(lesson.ringing, true)
    assert.ok(lesson.reminderId)
    const done = await completeReminder(db, "local", lesson.reminderId, lesson.occurrenceKey, at("2026-12-07T05:27:00Z"))
    assert.equal(done.ok, true)
    const count = sent.length
    await tickMinutes(db, deliver, "2026-12-07T05:28:00Z", 10)
    assert.equal(sent.length, count, "quiet after Сделано")
    assert.equal((await listAlarms(db, "local", at("2026-12-07T05:30:00Z"))).length, 0)

    // Holidays: paused through Monday 14th, so that lesson is silent; the 21st rings.
    await updateTimetableSettings(db, "local", { pauseUntil: "2026-12-14" }, at("2026-12-08T00:00:00Z"))
    await tickMinutes(db, deliver, "2026-12-14T05:24:00Z", 5)
    assert.equal(sent.length, count)
    await runTick(db, { now: at("2026-12-21T05:25:00Z"), deliver })
    assert.equal(sent.length, count + 1)

    // Switched off: nothing at all.
    await updateTimetableSettings(db, "local", { enabled: false }, at("2026-12-22T00:00:00Z"))
    await tickMinutes(db, deliver, "2026-12-28T05:24:00Z", 5)
    assert.equal(sent.length, count + 1)
  })

  it("re-saving the same timetable keeps reminders and does not resend", async () => {
    const { db, sent, deliver } = await harness()
    const first = await saveTimetable(db, "local", { lessons: MONDAY_LESSONS, timezone: "Europe/Moscow" }, BEFORE)
    assert.ok(first.ok)
    await runTick(db, { now: at("2026-12-07T05:25:00Z"), deliver })
    assert.equal(sent.length, 1)
    const again = await saveTimetable(
      db,
      "local",
      { lessons: first.timetable.lessons.map((l) => ({ ...l, room: l.number === 1 ? "215" : l.room })) },
      at("2026-12-07T05:25:30Z"),
    )
    assert.ok(again.ok)
    assert.deepEqual(
      again.timetable.lessons.map((l) => l.reminderId),
      first.timetable.lessons.map((l) => l.reminderId),
    )
    await runTick(db, { now: at("2026-12-07T05:26:00Z"), deliver })
    assert.equal(sent.length, 1, "no duplicate due after an edit")

    // Removing a lesson removes its reminder; missing times come from the bell schedule.
    await updateTimetableSettings(db, "local", { bells: [{ number: 3, start: "10:30", end: "11:15" }] }, BEFORE)
    const third = await saveTimetable(
      db,
      "local",
      { lessons: [{ weekday: 1, number: 3, start: null, end: null, subject: "История", room: "207", teacher: null }] },
      BEFORE,
    )
    assert.ok(third.ok)
    assert.equal(third.timetable.lessons.length, 1)
    assert.equal(third.timetable.lessons[0].effectiveStart, "10:30")
    const rows = await db.prepare(`SELECT local_time FROM reminders WHERE lesson_id IS NOT NULL`).all()
    assert.deepEqual(rows.map((r) => r.local_time), ["10:25"])
  })

  it("rejects broken lessons", async () => {
    const { db } = await harness()
    const bad = await saveTimetable(db, "local", {
      lessons: [{ weekday: 1, number: 1, start: "09:15", end: "08:30", subject: "Алгебра" }],
    })
    assert.equal(bad.ok, false)
    const empty = await saveTimetable(db, "local", { lessons: [{ weekday: 1, number: 1, subject: " " }] })
    assert.equal(empty.ok, false)
  })
})

describe("siren flag migration", () => {
  it("adds modes.siren once: on for Настойчивый, off for the rest, and keeps later edits", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "np-siren-"))
    const file = path.join(dir, "app.db")
    const legacy = new DatabaseSync(file)
    legacy.exec(`CREATE TABLE modes (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, preset_key TEXT,
      nag_interval_minutes INTEGER NOT NULL, advance_minutes TEXT NOT NULL, auto_speak INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
    legacy.exec(`CREATE TABLE reminders (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mode_id TEXT NOT NULL, title TEXT NOT NULL, note TEXT,
      local_date TEXT NOT NULL, local_time TEXT NOT NULL, timezone TEXT NOT NULL, repeat_rule TEXT NOT NULL,
      repeat_days TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', snooze_until TEXT,
      completed_occurrence TEXT, completed_at TEXT, last_nag_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
    legacy.exec(`INSERT INTO modes VALUES
      ('m1','local','Обычный','normal',5,'[]',1,1,1,'x','x'),
      ('m2','local','Настойчивый','persistent',1,'[60,15]',1,0,2,'x','x'),
      ('m3','local','Свой','',3,'[]',0,0,3,'x','x')`)
    legacy.exec(`INSERT INTO reminders (id,user_id,mode_id,title,local_date,local_time,timezone,repeat_rule,created_at,updated_at)
      VALUES ('r1','local','m1','Старое','2026-12-03','09:00','UTC','none','x','x')`)
    legacy.close()

    const db = await openDatabase(file)
    const modes = await listModes(db, "local")
    assert.deepEqual(
      Object.fromEntries(modes.map((m) => [m.id, m.siren])),
      { m1: false, m2: true, m3: false },
    )
    const reminders = await listReminders(db, "local")
    assert.equal(reminders.length, 1, "old reminders survive")
    assert.equal(reminders[0].lessonId, null)
    await db.prepare(`UPDATE modes SET siren = 0 WHERE id = 'm2'`).run()

    // Opening again must not re-enable it or fail.
    const reopened = await openDatabase(file)
    const after = await listModes(reopened, "local")
    assert.equal(after.find((m) => m.id === "m2")?.siren, false)
    const tables = await reopened.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'timetable_%' ORDER BY name`).all()
    assert.deepEqual(tables.map((t) => t.name), ["timetable_lessons", "timetable_settings"])
  })

  it("seeds a fresh database with the siren on for Настойчивый only", async () => {
    const db = await openDatabase(":memory:")
    const modes = await listModes(db, "local")
    assert.deepEqual(modes.map((m) => [m.presetKey, m.siren]), [["calm", false], ["normal", false], ["persistent", true]])
  })
})
