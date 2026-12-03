import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { changePin, pinStatus, sessionUser, setPin, unlockPin } from "./auth"
import { openDatabase } from "./db"

describe("pin lock", () => {
  it("stores a hash, opens a long session, and rate-limits mistakes", async () => {
    const db = await openDatabase(":memory:")
    assert.equal((await pinStatus(db, "local")).pinSet, false)
    assert.equal((await setPin(db, "local", "12")).ok, false)
    assert.equal((await setPin(db, "local", "1234")).ok, true)
    assert.equal((await setPin(db, "local", "1234")).ok, false)

    const bad = await unlockPin(db, "local", "0000", new Date("2026-12-03T10:00:00Z"))
    assert.equal(bad.ok, false)
    if (!bad.ok) assert.equal(bad.status, 401)

    for (let i = 0; i < 3; i++) {
      await unlockPin(db, "local", "9999", new Date("2026-12-03T10:00:01Z"))
    }
    const locked = await unlockPin(db, "local", "9999", new Date("2026-12-03T10:00:02Z"))
    assert.equal(locked.ok, false)
    if (!locked.ok) {
      assert.equal(locked.status, 429)
      assert.ok(locked.retryAfter > 0)
    }
    const duringLock = await unlockPin(db, "local", "1234", new Date("2026-12-03T10:00:03Z"))
    assert.equal(duringLock.ok, false)

    const later = await unlockPin(db, "local", "1234", new Date("2026-12-03T10:06:00Z"))
    assert.equal(later.ok, true)
    if (!later.ok) return
    assert.equal(await sessionUser(db, later.token, new Date("2026-12-03T10:06:00Z")), "local")
    assert.equal(await sessionUser(db, "nope"), null)

    const changed = await changePin(db, "local", "654321")
    assert.equal(changed.ok, true)
    const oldPin = await unlockPin(db, "local", "1234", new Date("2026-12-03T10:07:00Z"))
    assert.equal(oldPin.ok, false)
    const newPin = await unlockPin(db, "local", "654321", new Date("2026-12-03T10:07:01Z"))
    assert.equal(newPin.ok, true)
  })
})
