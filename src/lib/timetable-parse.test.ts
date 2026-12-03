import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { applyBells, lessonLine, matchWeekday, parseLessonLine, parseTimetableText } from "./timetable-parse"

// Real tesseract.js (rus+eng) output for scripts/timetable-sample/sample-timetable.png, trimmed.
const OCR_SAMPLE = `Расписание уроков 7 «Б» класса
ПОНЕДЕЛЬНИК

№ Время          Предмет                  Каб.        Учитель

1 08:30-09:15 Алгебра                  214        Иванова М. П.
2 09:25-10:10 Русский язык             105         Петрова А. С.
3    10:30-11:15 Физика                   301        Сидоров В. Н.
5    12:30-13:15 — Физкультура             спортзал Морозов Д. И.
ВТОРНИК

№ Время          Предмет                  Каб.        Учитель

1 08:30-09:15 Геометрия               214        Иванова М. П.
3 10:30-11:15 — Английский язык        312        Смирнова О. Л.
СРЕДА
1 08:30-09:15 — Химия                    303        Соколов П. P.
`

describe("timetable parser", () => {
  it("reads weekday blocks, numbers, times, subjects, rooms and teachers from OCR text", () => {
    const { lessons } = parseTimetableText(OCR_SAMPLE)
    assert.equal(lessons.length, 7)
    assert.deepEqual(lessons[0], {
      weekday: 1,
      number: 1,
      start: "08:30",
      end: "09:15",
      subject: "Алгебра",
      room: "214",
      teacher: "Иванова М. П.",
    })
    assert.equal(lessons[1].subject, "Русский язык")
    assert.equal(lessons[3].room, "спортзал")
    assert.equal(lessons[3].subject, "Физкультура")
    assert.equal(lessons[3].number, 5)
    assert.equal(lessons[5].subject, "Английский язык")
    assert.equal(lessons[5].weekday, 2)
    // Latin "P" from OCR becomes Cyrillic "Р" in initials.
    assert.equal(lessons[6].teacher, "Соколов П. Р.")
    assert.equal(lessons[6].weekday, 3)
  })

  it("understands short weekday forms, 'каб.' labels, dots in times and missing parts", () => {
    const text = [
      "ПН",
      "1. Математика каб. 12 Орлова И.Б.",
      "2) 9.25 - 10.10 Чтение",
      "Вт 1 8:30 Окружающий мир кабинет 3а",
      "Четверr",
      "3 Музыка М. А. Белова",
    ].join("\n")
    const { lessons } = parseTimetableText(text)
    assert.equal(lessons.length, 4)
    assert.deepEqual(lessons[0], {
      weekday: 1, number: 1, start: null, end: null, subject: "Математика", room: "12", teacher: "Орлова И. Б.",
    })
    assert.deepEqual(lessons[1], {
      weekday: 1, number: 2, start: "09:25", end: "10:10", subject: "Чтение", room: null, teacher: null,
    })
    assert.equal(lessons[2].weekday, 2)
    assert.equal(lessons[2].start, "08:30")
    assert.equal(lessons[2].room, "3а")
    assert.equal(lessons[2].subject, "Окружающий мир")
    assert.equal(lessons[3].weekday, 4)
    assert.equal(lessons[3].teacher, "Белова М. А.")
  })

  it("cleans up noisy OCR from a blurry, tilted photo", () => {
    // Lines from tesseract.js on scripts/timetable-sample/sample-timetable-photo.jpg.
    const text = [
      "ПОНЕДЕЛЬНИК",
      "5 12:30-13:15    Физкультура              спортзал Морозов д. и.",
      "СРЕДА",
      "1 08:30-09:15 — Химия                       303 Соколов ПР.",
      "3 — 10:30-11:15    Английский язык         312         Смирнова ©. Л.",
      "д 11:35-12:20    Информатика              401          Новиков С. А.",
      "ПЯТНИЦА",
      "2 09:25-10:10 Геометрия                 214         Иванова М. MN.",
    ].join("\n")
    const { lessons } = parseTimetableText(text)
    assert.deepEqual(
      lessons.map((l) => [l.weekday, l.number, l.start, l.subject, l.room, l.teacher]),
      [
        [1, 5, "12:30", "Физкультура", "спортзал", "Морозов Д. И."],
        [3, 1, "08:30", "Химия", "303", "Соколов П. Р."],
        [3, 3, "10:30", "Английский язык", "312", "Смирнова О. Л."],
        // "4" read as "д": the number comes from the order instead.
        [3, 4, "11:35", "Информатика", "401", "Новиков С. А."],
        [5, 2, "09:25", "Геометрия", "214", "Иванова М."],
      ],
    )
  })

  it("tolerates OCR typos in weekday names but ignores ordinary words", () => {
    assert.equal(matchWeekday("ПОНЕДЕЛЬНИR")?.weekday, 1)
    assert.equal(matchWeekday("Пятннца")?.weekday, 5)
    assert.equal(matchWeekday("Суббота:")?.weekday, 6)
    assert.equal(matchWeekday("Среда")?.weekday, 3)
    assert.equal(matchWeekday("Средний балл"), null)
    assert.equal(matchWeekday("Вторая смена"), null)
    assert.equal(parseLessonLine("Расписание уроков 7 «Б» класса"), null)
  })

  it("fills missing times from the bell schedule", () => {
    const filled = applyBells(
      [
        { number: 1, start: null, end: null },
        { number: 2, start: "09:30", end: null },
        { number: 9, start: null, end: null },
      ],
      [
        { number: 1, start: "08:30", end: "09:15" },
        { number: 2, start: "09:25", end: "10:10" },
      ],
    )
    assert.deepEqual(filled[0], { number: 1, start: "08:30", end: "09:15" })
    assert.deepEqual(filled[1], { number: 2, start: "09:30", end: null })
    assert.deepEqual(filled[2], { number: 9, start: null, end: null })
  })

  it("builds the spoken/pushed lesson line without empty parts", () => {
    assert.equal(lessonLine({ subject: "Алгебра", room: "214", teacher: "Иванова М. П." }), "Алгебра, кабинет 214, ведёт Иванова М. П.")
    assert.equal(lessonLine({ subject: "Физкультура", room: "спортзал", teacher: null }), "Физкультура, спортзал")
    assert.equal(lessonLine({ subject: "Музыка", room: null, teacher: null }), "Музыка")
  })
})
