/**
 * Free on-device OCR for timetable photos: tesseract.js with Russian + English.
 * The engine and language files (~15 MB the first time, then cached by the browser)
 * load from the public jsDelivr CDN. No API key, nothing is sent to a paid service.
 */

export type OcrProgress = { stage: string; percent: number }

const STAGES: Record<string, string> = {
  "loading tesseract core": "Загружаю распознавание",
  "initializing tesseract": "Готовлю распознавание",
  "loading language traineddata": "Загружаю русский язык",
  "initializing api": "Готовлю распознавание",
  "recognizing text": "Читаю фото",
}

/** Draws the photo onto a canvas: sensible size, greyscale and a bit more contrast help OCR. */
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions)
  const longest = Math.max(bitmap.width, bitmap.height)
  const scale = longest > 2600 ? 2600 / longest : longest < 1400 ? 1400 / longest : 1
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const g = canvas.getContext("2d", { willReadFrequently: true })
  if (!g) return canvas
  g.imageSmoothingQuality = "high"
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const image = g.getImageData(0, 0, canvas.width, canvas.height)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const grey = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    const boosted = Math.max(0, Math.min(255, (grey - 128) * 1.35 + 128))
    data[i] = data[i + 1] = data[i + 2] = boosted
  }
  g.putImageData(image, 0, 0)
  return canvas
}

export async function recognizeTimetable(file: File, onProgress: (progress: OcrProgress) => void): Promise<string> {
  onProgress({ stage: "Готовлю фото", percent: 2 })
  const canvas = await prepare(file)
  const { createWorker } = await import("tesseract.js")
  const worker = await createWorker(["rus", "eng"], 1, {
    logger: (message) => {
      const stage = STAGES[message.status] ?? "Распознаю"
      const base = message.status === "recognizing text" ? 40 : 5
      const span = message.status === "recognizing text" ? 60 : 35
      onProgress({ stage, percent: Math.round(base + span * (message.progress || 0)) })
    },
  })
  try {
    await worker.setParameters({ preserve_interword_spaces: "1" })
    const { data } = await worker.recognize(canvas)
    onProgress({ stage: "Готово", percent: 100 })
    return data.text
  } finally {
    await worker.terminate()
  }
}
