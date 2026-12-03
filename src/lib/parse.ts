import type { ModeWrite, ReminderWrite } from "./types"

function stringField(value: unknown): string {
  return typeof value === "string" ? value : ""
}

function numberList(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
}

export function parseReminderWrite(body: Record<string, unknown>): Partial<ReminderWrite> {
  const repeatRule = stringField(body.repeatRule)
  return {
    title: stringField(body.title),
    note: typeof body.note === "string" ? body.note : null,
    localDate: stringField(body.localDate),
    localTime: stringField(body.localTime),
    timezone: stringField(body.timezone),
    repeatRule: repeatRule as ReminderWrite["repeatRule"],
    repeatDays: numberList(body.repeatDays),
    modeId: typeof body.modeId === "string" ? body.modeId : undefined,
  }
}

export function parseModeWrite(body: Record<string, unknown>): ModeWrite {
  return {
    name: stringField(body.name),
    nagIntervalMinutes: typeof body.nagIntervalMinutes === "number" ? body.nagIntervalMinutes : Number.NaN,
    advanceMinutes: numberList(body.advanceMinutes),
    autoSpeak: body.autoSpeak === true,
    siren: body.siren === true,
    makeDefault: body.makeDefault === true,
  }
}
