import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { intervalPhrase, modeExplanation, nextCustomName, validateModeWrite } from "./modes"

describe("modes", () => {
  it("describes every interval in Russian", () => {
    assert.equal(intervalPhrase(1), "Каждую минуту")
    assert.equal(intervalPhrase(2), "Каждые 2 минуты")
    assert.equal(intervalPhrase(5), "Каждые 5 минут")
    assert.equal(intervalPhrase(21), "Каждую 21 минуту")
    assert.equal(intervalPhrase(11), "Каждые 11 минут")
  })

  it("rejects intervals outside 1–60 and duplicate names", () => {
    const names = [{ id: "a", name: "Спокойный" }]
    assert.equal(validateModeWrite({ name: "Новый", nagIntervalMinutes: 0, advanceMinutes: [], autoSpeak: false }, names).ok, false)
    assert.equal(validateModeWrite({ name: "Новый", nagIntervalMinutes: 61, advanceMinutes: [], autoSpeak: false }, names).ok, false)
    assert.equal(validateModeWrite({ name: "спокойный", nagIntervalMinutes: 10, advanceMinutes: [15, 99], autoSpeak: true }, names).ok, false)
    const ok = validateModeWrite(
      { name: "Свой режим", nagIntervalMinutes: 3, advanceMinutes: [1440, 15, 15], autoSpeak: false },
      names,
    )
    assert.equal(ok.ok, true)
    if (ok.ok) {
      assert.deepEqual(ok.value.advanceMinutes, [1440, 15])
      assert.equal(ok.value.nagIntervalMinutes, 3)
    }
  })

  it("names a custom mode without colliding", () => {
    assert.equal(nextCustomName(["Обычный"]), "Свой режим")
    assert.equal(nextCustomName(["Свой режим"]), "Свой режим 2")
  })

  it("explains that nagging does not stop", () => {
    const lines = modeExplanation({ nagIntervalMinutes: 1, advanceMinutes: [60, 15], autoSpeak: true })
    assert.match(lines[0], /без остановки/)
    assert.match(lines[1], /за 1 час/)
    assert.match(lines[2], /вслух/)
  })
})
