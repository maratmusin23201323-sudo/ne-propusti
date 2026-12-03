import type { ModeWrite, PresetKey } from "./types"

export const ADVANCE_VALUES = [15, 60, 1440] as const

export const ADVANCE_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 15, label: "За 15 минут" },
  { minutes: 60, label: "За 1 час" },
  { minutes: 1440, label: "За 1 день" },
]

export const INTERVAL_CHIPS = [1, 5, 10, 15, 30, 60] as const

export type PresetSeed = {
  key: PresetKey
  name: string
  nagIntervalMinutes: number
  advanceMinutes: number[]
  autoSpeak: boolean
  siren: boolean
  isDefault: boolean
  sortOrder: number
}

/** Built-in starting points. The person can rename and retune every one of them. */
export const PRESETS: PresetSeed[] = [
  {
    key: "calm",
    name: "Спокойный",
    nagIntervalMinutes: 15,
    advanceMinutes: [],
    autoSpeak: false,
    siren: false,
    isDefault: false,
    sortOrder: 0,
  },
  {
    key: "normal",
    name: "Обычный",
    nagIntervalMinutes: 5,
    advanceMinutes: [],
    autoSpeak: true,
    siren: false,
    isDefault: true,
    sortOrder: 1,
  },
  {
    key: "persistent",
    name: "Настойчивый",
    nagIntervalMinutes: 1,
    advanceMinutes: [60, 15],
    autoSpeak: true,
    siren: true,
    isDefault: false,
    sortOrder: 2,
  },
]

export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return many
  if (last === 1) return one
  if (last >= 2 && last <= 4) return few
  return many
}

export function minutesWord(n: number): string {
  return plural(n, "минута", "минуты", "минут")
}

export function intervalPhrase(minutes: number): string {
  const abs = Math.abs(minutes) % 100
  const last = abs % 10
  if (abs > 10 && abs < 20) return `Каждые ${minutes} минут`
  if (last === 1) return minutes === 1 ? "Каждую минуту" : `Каждую ${minutes} минуту`
  if (last >= 2 && last <= 4) return `Каждые ${minutes} минуты`
  return `Каждые ${minutes} минут`
}

const ADVANCE_LABEL: Record<number, string> = {
  15: "за 15 минут",
  60: "за 1 час",
  1440: "за 1 день",
}

export function normalizeAdvances(values: number[]): number[] {
  const allowed = new Set<number>(ADVANCE_VALUES)
  return [...new Set(values.filter((value) => allowed.has(value)))].sort((a, b) => b - a)
}

export function normalizeInterval(value: number): number | null {
  if (!Number.isFinite(value)) return null
  const minutes = Math.round(value)
  if (minutes < 1 || minutes > 60) return null
  return minutes
}

export function advancePhrase(minutes: number[]): string {
  const parts = normalizeAdvances(minutes)
    .map((value) => ADVANCE_LABEL[value])
    .filter(Boolean)
  if (parts.length === 0) return "без предупреждения"
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return `${parts[0]} и ${parts[1]}`
  return `${parts.slice(0, -1).join(", ")} и ${parts[parts.length - 1]}`
}

export function modeSummary(mode: {
  name: string
  nagIntervalMinutes: number
  advanceMinutes: number[]
  autoSpeak: boolean
  siren?: boolean
}): string {
  const bits = [intervalPhrase(mode.nagIntervalMinutes).toLowerCase()]
  if (mode.advanceMinutes.length > 0) bits.push(advancePhrase(mode.advanceMinutes))
  if (mode.autoSpeak) bits.push("читает вслух")
  if (mode.siren) bits.push("сирена")
  return `${mode.name} · ${bits.join(" · ")}`
}

export function modeExplanation(mode: {
  nagIntervalMinutes: number
  advanceMinutes: number[]
  autoSpeak: boolean
  siren?: boolean
}): string[] {
  const pace = intervalPhrase(mode.nagIntervalMinutes).toLowerCase()
  const lines = [
    `Напоминает ${pace}, без остановки, пока не нажмёте «Сделано» или «Отложить».`,
  ]
  if (mode.advanceMinutes.length === 0) {
    lines.push("Заранее не предупреждает.")
  } else {
    lines.push(`Предупредит ${advancePhrase(mode.advanceMinutes)}.`)
  }
  lines.push(
    mode.autoSpeak
      ? "Если открыть уведомление, прочитает текст вслух."
      : "Само не читает. Кнопка «Сказать вслух» остаётся.",
  )
  if (mode.siren) {
    lines.push("Сирена: когда приложение открыто, громко воет на весь экран, пока не нажмёте «Сделано» или «Отложить».")
  }
  return lines
}

export function validateModeWrite(
  input: ModeWrite,
  existingNames: { id: string; name: string }[],
  ignoreId?: string,
): { ok: true; value: ModeWrite } | { ok: false; error: string } {
  const name = input.name.trim().replace(/\s+/g, " ")
  if (!name) return { ok: false, error: "Введите название режима" }
  if (name.length > 40) return { ok: false, error: "Название длиннее 40 букв" }
  const duplicate = existingNames.some(
    (mode) =>
      mode.id !== ignoreId && mode.name.trim().toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"),
  )
  if (duplicate) return { ok: false, error: "Режим с таким названием уже есть" }
  const nagIntervalMinutes = normalizeInterval(input.nagIntervalMinutes)
  if (nagIntervalMinutes == null) return { ok: false, error: "Интервал от 1 до 60 минут" }
  return {
    ok: true,
    value: {
      name,
      nagIntervalMinutes,
      advanceMinutes: normalizeAdvances(input.advanceMinutes),
      autoSpeak: Boolean(input.autoSpeak),
      siren: Boolean(input.siren),
      makeDefault: Boolean(input.makeDefault),
    },
  }
}

export function nextCustomName(names: string[]): string {
  const taken = new Set(names.map((name) => name.trim().toLocaleLowerCase("ru")))
  if (!taken.has("свой режим")) return "Свой режим"
  for (let i = 2; i < 100; i++) {
    const candidate = `Свой режим ${i}`
    if (!taken.has(candidate.toLocaleLowerCase("ru"))) return candidate
  }
  return "Свой режим"
}
