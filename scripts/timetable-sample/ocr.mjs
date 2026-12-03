// Run the same OCR the browser uses (tesseract.js, rus+eng) on an image file.
import { createWorker } from "tesseract.js"
const file = process.argv[2] ?? "sample-timetable.png"
const worker = await createWorker(["rus", "eng"], 1, { cachePath: "/tmp/tess-cache" })
await worker.setParameters({ preserve_interword_spaces: "1" })
const { data } = await worker.recognize(file)
process.stdout.write(data.text)
await worker.terminate()
