/**
 * Turns OCR text of a school timetable photo into lessons.
 * Pure and dependency-free so it runs in the browser right after OCR and in tests.
 * OCR is imperfect: the result is always shown to the person to check and fix.
 */

export type ParsedLesson = {
  weekday: number // 1 = Monday … 6 = Saturday (7 = Sunday, rare)
  number: number
  start: string | null // "HH:mm"
  end: string | null
  subject: string
  room: string | null
  teacher: string | null
}

export type ParseResult = {
  lessons: ParsedLesson[]
  /** Lines that looked like content but could not be understood. */
  skipped: string[]
}

export type BellTime = { number: number; start: string; end: string }

export const WEEKDAY_NAMES = ["", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
export const WEEKDAY_SHORT = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]

const FULL_DAYS: [number, string[]][] = [
  [1, ["понедельник"]],
  [2, ["вторник"]],
  [3, ["среда", "среду", "среды"]],
  [4, ["четверг"]],
  [5, ["пятница", "пятницу", "пятницы"]],
  [6, ["суббота", "субботу", "субботы"]],
  [7, ["воскресенье"]],
]
const SHORT_DAYS: Record<string, number> = { пн: 1, вт: 2, ср: 3, чт: 4, пт: 5, сб: 6, вс: 7 }

// Latin letters that OCR often returns instead of Cyrillic look-alikes.
const LATIN_TO_CYR: Record<string, string> = {
  A: "А", B: "В", C: "С", E: "Е", H: "Н", K: "К", M: "М", O: "О", P: "Р", T: "Т", X: "Х", Y: "У",
  a: "а", c: "с", e: "е", o: "о", p: "р", x: "х", y: "у", k: "к", m: "м",
}

function toCyrillicWord(word: string): string {
  // Only rewrite words that are mostly Cyrillic already or are initials.
  const cyr = (word.match(/[А-Яа-яЁё]/g) ?? []).length
  const lat = (word.match(/[A-Za-z]/g) ?? []).length
  if (lat === 0) return word
  if (cyr === 0 && word.replace(/[^A-Za-z]/g, "").length > 1) return word
  return word.replace(/[A-Za-z]/g, (ch) => LATIN_TO_CYR[ch] ?? ch)
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}

/** Recognises a weekday name at the start of a line. Returns the weekday and the rest of the line. */
export function matchWeekday(line: string): { weekday: number; rest: string } | null {
  const cleaned = line.trim().replace(/^[^\p{L}\d]+/u, "")
  const match = /^([\p{L}]+)\.?[\s:,\-–—|]*(.*)$/u.exec(cleaned)
  if (!match) return null
  const word = toCyrillicWord(match[1]).toLocaleLowerCase("ru").replace(/ё/g, "е")
  const rest = match[2] ?? ""
  if (word.length <= 3) {
    const day = SHORT_DAYS[word]
    // Short forms only count when the line is the heading itself or a lesson follows.
    if (day && (rest.trim() === "" || /^\d/.test(rest.trim()))) return { weekday: day, rest }
    return null
  }
  for (const [day, names] of FULL_DAYS) {
    for (const name of names) {
      const tolerance = name.length >= 8 ? 2 : 1
      if (word === name || (Math.abs(word.length - name.length) <= tolerance && levenshtein(word, name) <= tolerance)) {
        return { weekday: day, rest }
      }
    }
  }
  return null
}

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

function clock(h: string, m: string): string | null {
  const hour = Number(h)
  const minute = Number(m)
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) return null
  return `${pad(hour)}:${pad(minute)}`
}

const TIME = String.raw`([01]?\d|2[0-3])\s?[:.,;]\s?([0-5]\d)`
const RANGE_RE = new RegExp(`${TIME}\\s*(?:-|–|—|−|до|по|\\s)\\s*${TIME}`)
const SINGLE_RE = new RegExp(`(?:^|\\s)${TIME}(?=\\s|$)`)

const HEADER_WORDS = ["время", "предмет", "учитель", "кабинет", "каб", "урок", "преподаватель", "№", "звонок", "день"]

function isHeader(line: string): boolean {
  const lower = line.toLocaleLowerCase("ru")
  const hits = HEADER_WORDS.filter((word) => lower.includes(word)).length
  // Column titles never carry digits; lesson lines do (number, time or room).
  return hits >= 2 && !/\d/.test(line)
}

const UPPER = "А-ЯЁ"
const LOWER = "а-яё"
const SURNAME = `[${UPPER}][${LOWER}]+(?:-[${UPPER}][${LOWER}]+)?`
// Initials: OCR sometimes lowercases them ("д. и."); they are uppercased afterwards.
const INITIAL = `[${UPPER}${LOWER}]\\s?\\.`
// "Иванова М. П." / "Иванова М.П." / "Иванова М."
const TEACHER_AFTER = new RegExp(`(${SURNAME})\\s+(${INITIAL})\\s*(${INITIAL}|[${UPPER}](?=\\s|$))?`)
// "М. П. Иванова"
const TEACHER_BEFORE = new RegExp(`([${UPPER}]\\s?\\.)\\s*([${UPPER}]\\s?\\.)\\s*(${SURNAME})`)
// "Соколов ПР." — initials glued together by OCR.
const TEACHER_GLUED = new RegExp(`(${SURNAME})\\s+([${UPPER}])\\.?([${UPPER}])\\.(?=\\s|$)`)

function normalizeInitial(value: string): string {
  return value.replace(/\s/g, "").replace(/\.?$/, ".").toLocaleUpperCase("ru")
}

function extractTeacher(text: string): { teacher: string | null; rest: string } {
  const before = TEACHER_BEFORE.exec(text)
  // "Музыка М. А. Белова": initials first, surname closing the line.
  if (before && text.slice(before.index + before[0].length).trim() === "") {
    return {
      teacher: `${before[3]} ${normalizeInitial(before[1])} ${normalizeInitial(before[2])}`,
      rest: text.slice(0, before.index).trim(),
    }
  }
  const glued = TEACHER_GLUED.exec(text)
  if (glued) {
    return {
      teacher: `${glued[1]} ${glued[2]}. ${glued[3]}.`,
      rest: (text.slice(0, glued.index) + " " + text.slice(glued.index + glued[0].length)).trim(),
    }
  }
  const after = TEACHER_AFTER.exec(text)
  if (after) {
    const initials = [after[2], after[3]].filter(Boolean).map((part) => normalizeInitial(part as string))
    return {
      teacher: `${after[1]} ${initials.join(" ")}`,
      rest: (text.slice(0, after.index) + " " + text.slice(after.index + after[0].length)).trim(),
    }
  }
  if (before) {
    return {
      teacher: `${before[3]} ${normalizeInitial(before[1])} ${normalizeInitial(before[2])}`,
      rest: (text.slice(0, before.index) + " " + text.slice(before.index + before[0].length)).trim(),
    }
  }
  return { teacher: null, rest: text }
}

const ROOM_WORDS = /(спорт\.?\s?зал|спортзал|актовый\s+зал|акт\.?\s?зал|библиотека|бассейн|мастерская|лаборатория)/i

function extractRoom(text: string): { room: string | null; rest: string } {
  const labelled = /(?:каб(?:инет)?\.?|ауд(?:итория)?\.?|к\.)\s*№?\s*([0-9]{1,4}\s?[а-яa-z]?)(?![0-9])/iu.exec(text)
  if (labelled) {
    return {
      room: labelled[1].replace(/\s/g, ""),
      rest: (text.slice(0, labelled.index) + " " + text.slice(labelled.index + labelled[0].length)).trim(),
    }
  }
  const word = ROOM_WORDS.exec(text)
  if (word) {
    return {
      room: word[1].toLocaleLowerCase("ru").replace(/\s+/g, " "),
      rest: (text.slice(0, word.index) + " " + text.slice(word.index + word[0].length)).trim(),
    }
  }
  // A bare number like 214 or 3а, usually after the subject. Take the last one.
  const bare = [...text.matchAll(/(?:^|\s)(\d{1,4}[а-яА-Я]?)(?=\s|$)/gu)]
  const last = bare.at(-1)
  if (last && last.index !== undefined) {
    const start = last.index + last[0].indexOf(last[1])
    return {
      room: last[1],
      rest: (text.slice(0, start) + " " + text.slice(start + last[1].length)).trim(),
    }
  }
  return { room: null, rest: text }
}

function cleanSubject(text: string): string {
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    // OCR junk: short Latin tokens like "MN." next to Cyrillic words.
    .filter((word) => !/^[A-Za-z]{1,3}\.?$/.test(word))
  // A stray single letter in front of the subject ("Д Информатика").
  if (words.length > 1 && /^\p{L}$/u.test(words[0])) words.shift()
  return words
    .join(" ")
    .replace(/[|_[\]{}«»"“”]+/g, " ")
    .replace(/(^|\s)[—–\-:;,.]+(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^\p{L}]+/u, "")
    .replace(/[^\p{L}.)]+$/u, "")
}

/** Parses one lesson line (without the weekday heading). Returns null for non-lesson lines. */
export function parseLessonLine(raw: string): Omit<ParsedLesson, "weekday" | "number"> & { number: number | null } | null {
  let text = raw
    .replace(/[\u2012-\u2015\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
  if (!text) return null
  text = text.replace(/©/g, "О").split(" ").map(toCyrillicWord).join(" ")

  let number: number | null = null
  const lead = /^(\d{1,2})\s*(?:[.)\]:|-]|урок)?\s+(?=\S)/u.exec(text)
  if (lead && Number(lead[1]) >= 0 && Number(lead[1]) <= 12) {
    // Avoid eating the hour of "8:30 ..." when no number column exists.
    const after = text.slice(lead[0].length)
    const looksLikeTime = /^[0-5]\d\b/.test(after) && /[:.]$/.test(lead[0].trim())
    if (!looksLikeTime) {
      number = Number(lead[1])
      text = after
    }
  }

  let start: string | null = null
  let end: string | null = null
  const range = RANGE_RE.exec(text)
  if (range) {
    start = clock(range[1], range[2])
    end = clock(range[3], range[4])
    text = (text.slice(0, range.index) + " " + text.slice(range.index + range[0].length)).trim()
  } else {
    const single = SINGLE_RE.exec(text)
    if (single) {
      start = clock(single[1], single[2])
      text = (text.slice(0, single.index) + " " + text.slice(single.index + single[0].length)).trim()
    }
  }

  const teacherPart = extractTeacher(text)
  const roomPart = extractRoom(teacherPart.rest)
  const subject = cleanSubject(roomPart.rest)

  if (!subject || !/\p{L}{2,}/u.test(subject)) return null
  // A plain line of text with no number and no time is not a lesson (titles, notes).
  if (number == null && !start) return null
  return {
    number,
    start,
    end,
    subject: subject.charAt(0).toLocaleUpperCase("ru") + subject.slice(1),
    room: roomPart.room,
    teacher: teacherPart.teacher,
  }
}

export function parseTimetableText(text: string): ParseResult {
  const lessons: ParsedLesson[] = []
  const skipped: string[] = []
  let weekday: number | null = null
  const counters = new Map<number, number>()

  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line) continue
    const day = matchWeekday(line)
    if (day) {
      weekday = day.weekday
      line = day.rest.trim()
      if (!line) continue
    }
    if (isHeader(line)) continue
    const parsed = parseLessonLine(line)
    if (!parsed) {
      if (weekday && /\p{L}{3,}/u.test(line) && /\d/.test(line)) skipped.push(line)
      continue
    }
    if (!weekday) {
      skipped.push(line)
      continue
    }
    const previous = counters.get(weekday) ?? 0
    const number = parsed.number ?? previous + 1
    counters.set(weekday, Math.max(previous, number))
    lessons.push({ ...parsed, weekday, number })
  }
  return { lessons, skipped }
}

/** Fills missing start/end times from the standard bell schedule (by lesson number). */
export function applyBells<T extends { number: number; start: string | null; end: string | null }>(
  lessons: T[],
  bells: BellTime[],
): T[] {
  const byNumber = new Map(bells.map((bell) => [bell.number, bell]))
  return lessons.map((lesson) => {
    const bell = byNumber.get(lesson.number)
    if (!bell) return lesson
    return {
      ...lesson,
      start: lesson.start ?? bell.start,
      end: lesson.end ?? (lesson.start && lesson.start !== bell.start ? null : bell.end),
    }
  })
}

export const DEFAULT_BELLS: BellTime[] = [
  { number: 1, start: "08:30", end: "09:15" },
  { number: 2, start: "09:25", end: "10:10" },
  { number: 3, start: "10:30", end: "11:15" },
  { number: 4, start: "11:35", end: "12:20" },
  { number: 5, start: "12:30", end: "13:15" },
  { number: 6, start: "13:25", end: "14:10" },
  { number: 7, start: "14:20", end: "15:05" },
  { number: 8, start: "15:15", end: "16:00" },
]

/** «Через 5 минут: Алгебра, кабинет 214, ведёт Иванова М. П.» without empty parts. */
export function lessonDetails(lesson: { room: string | null; teacher: string | null }): string {
  const bits: string[] = []
  const room = lesson.room?.trim()
  if (room) bits.push(/^\d/.test(room) ? `кабинет ${room}` : room)
  const teacher = lesson.teacher?.trim()
  if (teacher) bits.push(`ведёт ${teacher}`)
  return bits.join(", ")
}

export function lessonLine(lesson: { subject: string; room: string | null; teacher: string | null }): string {
  const details = lessonDetails(lesson)
  return details ? `${lesson.subject}, ${details}` : lesson.subject
}
