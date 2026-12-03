import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { openDatabase } from "./db"
import type { PushMessage } from "./push-payload"
import { createMode, createReminder, getMode, listModes, snoozeReminder, updateMode } from "./store"
import { runTick } from "./tick"

async function harness() {
  const db = await openDatabase(":memory:")
  const sent: PushMessage[] = []
  const deliver = async (message: PushMessage) => {
    sent.push(message)
    return 1
  }
  return { db, sent, deliver }
}

function hoursFrom(iso: string, hours: number) {
  return new Date(new Date(iso).getTime() + hours * 60 * 60 * 1000)
}

function minutesFrom(iso: string, minutes: number) {
  return new Date(new Date(iso).getTime() + minutes * 60 * 1000)
}

describe("tick", () => {
  it("nags forever with a new noisy push each time", async () => {
    const { db, sent, deliver } = await harness()
    const modes = await listModes(db, "local")
    const persistent = modes.find((mode) => mode.presetKey === "persistent")
    assert.ok(persistent)
    const created = await createReminder(
      db,
      "local",
      {
        title: "Выпить лекарство",
        note: "После еды",
        localDate: "2026-12-03",
        localTime: "09:00",
        timezone: "UTC",
        repeatRule: "none",
        modeId: persistent.id,
      },
      new Date("2026-12-03T08:00:00Z"),
    )
    assert.equal(created.ok, true)
    if (!created.ok) return

    const dueAt = "2026-12-03T09:00:00Z"
    await runTick(db, { now: new Date(dueAt), deliver })
    assert.equal(sent.at(-1)?.kind, "due")
    assert.equal(sent.at(-1)?.silent, false)
    assert.equal(sent.at(-1)?.renotify, true)
    assert.match(sent.at(-1)?.body ?? "", /Пора сделать/)

    for (let minute = 1; minute <= 12; minute++) {
      await runTick(db, { now: minutesFrom(dueAt, minute), deliver })
    }
    const nags = sent.filter((message) => message.kind === "nag")
    assert.equal(nags.length, 12)
    const tags = new Set(sent.map((message) => message.tag))
    assert.equal(tags.size, sent.length)
    for (const message of sent) {
      assert.equal(message.silent, false)
      assert.equal(message.renotify, true)
      assert.equal(message.actions[0]?.title, "Сделано")
    }
  })

  it("uses the mode interval live, including an edited preset and a custom mode", async () => {
    const { db, sent, deliver } = await harness()
    const normal = (await listModes(db, "local")).find((mode) => mode.presetKey === "normal")
    assert.ok(normal)
    const created = await createReminder(db, "local", {
      title: "Позвонить",
      localDate: "2026-12-03",
      localTime: "09:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: normal.id,
    })
    assert.equal(created.ok, true)
    const dueAt = "2026-12-03T09:00:00Z"
    await runTick(db, { now: new Date(dueAt), deliver })
    await runTick(db, { now: minutesFrom(dueAt, 4), deliver })
    assert.equal(sent.filter((message) => message.kind === "nag").length, 0)
    await runTick(db, { now: minutesFrom(dueAt, 5), deliver })
    assert.equal(sent.filter((message) => message.kind === "nag").length, 1)

    const edited = await updateMode(db, "local", normal.id, {
      name: normal.name,
      nagIntervalMinutes: 20,
      advanceMinutes: [],
      autoSpeak: true,
    })
    assert.equal(edited.ok, true)
    const before = sent.length
    await runTick(db, { now: minutesFrom(dueAt, 10), deliver })
    assert.equal(sent.length, before)
    await runTick(db, { now: minutesFrom(dueAt, 25), deliver })
    assert.equal(sent.length, before + 1)

    const custom = await createMode(db, "local", {
      name: "Свой режим",
      nagIntervalMinutes: 3,
      advanceMinutes: [1440],
      autoSpeak: false,
    })
    assert.equal(custom.ok, true)
    if (!custom.ok) return
    const future = await createReminder(db, "local", {
      title: "Врач",
      localDate: "2026-12-05",
      localTime: "09:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: custom.mode.id,
    })
    assert.equal(future.ok, true)
    sent.length = 0
    await runTick(db, { now: new Date("2026-12-04T09:05:00Z"), deliver })
    assert.equal(sent[0]?.kind, "advance")
    assert.match(sent[0]?.body ?? "", /день|час|минут/)
    const mode = await getMode(db, "local", custom.mode.id)
    assert.equal(mode?.autoSpeak, false)
    assert.deepEqual(mode?.advanceMinutes, [1440])
  })

  it("sends persistent advance warnings, then stops while snoozed and resumes", async () => {
    const { db, sent, deliver } = await harness()
    const persistent = (await listModes(db, "local")).find((mode) => mode.presetKey === "persistent")
    assert.ok(persistent)
    const created = await createReminder(db, "local", {
      title: "Таблетки",
      localDate: "2026-12-03",
      localTime: "12:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: persistent.id,
    })
    assert.equal(created.ok, true)
    if (!created.ok) return
    await runTick(db, { now: new Date("2026-12-03T11:10:00Z"), deliver })
    assert.equal(sent.some((message) => message.kind === "advance" && message.advanceMinutes === 60), true)
    await runTick(db, { now: new Date("2026-12-03T11:50:00Z"), deliver })
    assert.equal(sent.some((message) => message.advanceMinutes === 15), true)
    await runTick(db, { now: new Date("2026-12-03T12:00:00Z"), deliver })
    assert.equal(sent.at(-1)?.kind, "due")

    const snoozed = await snoozeReminder(db, "local", created.reminder.id, 10, new Date("2026-12-03T12:00:00Z"))
    assert.equal(snoozed.ok, true)
    const count = sent.length
    await runTick(db, { now: new Date("2026-12-03T12:05:00Z"), deliver })
    assert.equal(sent.length, count)
    await runTick(db, { now: new Date("2026-12-03T12:10:00Z"), deliver })
    assert.equal(sent.at(-1)?.kind, "snooze")
    await runTick(db, { now: new Date("2026-12-03T12:11:00Z"), deliver })
    assert.equal(sent.at(-1)?.kind, "nag")
  })

  it("catches a late advance, then sends the due alert only once", async () => {
    const { db, sent, deliver } = await harness()
    const calm = (await listModes(db, "local")).find((mode) => mode.presetKey === "calm")
    assert.ok(calm)
    await updateMode(db, "local", calm.id, {
      name: calm.name,
      nagIntervalMinutes: 15,
      advanceMinutes: [60],
      autoSpeak: false,
    })
    await createReminder(db, "local", {
      title: "Счёт",
      localDate: "2026-12-03",
      localTime: "12:00",
      timezone: "UTC",
      repeatRule: "daily",
      modeId: calm.id,
    })
    await runTick(db, { now: new Date("2026-12-03T11:20:00Z"), deliver })
    assert.equal(sent.filter((message) => message.kind === "advance").length, 1)
    await runTick(db, { now: new Date("2026-12-03T11:20:00Z"), deliver })
    assert.equal(sent.filter((message) => message.kind === "advance").length, 1)
    await runTick(db, { now: new Date("2026-12-03T12:00:00Z"), deliver })
    await runTick(db, { now: hoursFrom("2026-12-03T12:00:00Z", 0), deliver })
    assert.equal(sent.filter((message) => message.kind === "due").length, 1)
  })

  it("replays missed nag slots after a late tick and stays quiet on the retry", async () => {
    const { db, sent, deliver } = await harness()
    const persistent = (await listModes(db, "local")).find((mode) => mode.presetKey === "persistent")
    assert.ok(persistent)
    await createReminder(db, "local", {
      title: "Вода",
      localDate: "2026-12-03",
      localTime: "09:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: persistent.id,
    })
    const dueAt = "2026-12-03T09:00:00Z"
    await runTick(db, { now: new Date(dueAt), deliver })
    await runTick(db, { now: minutesFrom(dueAt, 5), deliver })
    assert.equal(sent.filter((message) => message.kind === "nag").length, 5)
    const after = sent.length
    await runTick(db, { now: minutesFrom(dueAt, 5), deliver })
    assert.equal(sent.length, after)

    await runTick(db, { now: minutesFrom(dueAt, 20), deliver })
    assert.equal(sent.filter((message) => message.kind === "nag").length, 5 + 8)
    const capped = sent.length
    await runTick(db, { now: minutesFrom(dueAt, 20), deliver })
    assert.equal(sent.length, capped)
    await runTick(db, { now: minutesFrom(dueAt, 21), deliver })
    assert.equal(sent.filter((message) => message.kind === "nag").length, 5 + 8 + 1)
  })

  it("does not mark a due alert sent when nobody is subscribed", async () => {
    const { db } = await harness()
    const normal = (await listModes(db, "local")).find((mode) => mode.presetKey === "normal")
    assert.ok(normal)
    await createReminder(db, "local", {
      title: "Вода",
      localDate: "2026-12-03",
      localTime: "09:00",
      timezone: "UTC",
      repeatRule: "none",
      modeId: normal.id,
    })
    const silent = await runTick(db, { now: new Date("2026-12-03T09:00:00Z") })
    assert.equal(silent.sent, 0)
    const sent: PushMessage[] = []
    const again = await runTick(db, {
      now: new Date("2026-12-03T09:10:00Z"),
      deliver: async (message) => {
        sent.push(message)
        return 1
      },
    })
    assert.equal(again.sent, 1)
    assert.equal(sent[0]?.kind, "due")
  })
})
