import { mkdir, writeFile } from "node:fs/promises"
import sharp from "sharp"

const bell = `<path fill="#fff" d="M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/>`

function svg(background) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${background}"/>
  <g transform="translate(64 64) scale(16)">${bell}</g>
</svg>`)
}

const badge = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24">${bell}</svg>`)

await mkdir("public/icons", { recursive: true })
const source = svg("#FF3B30")
const sizes = [
  ["public/icons/icon-192.png", 192],
  ["public/icons/icon-512.png", 512],
  ["public/icons/icon-maskable-512.png", 512],
  ["public/icons/apple-touch-icon.png", 180],
  ["src/app/apple-icon.png", 180],
  ["src/app/icon.png", 32],
]
for (const [file, size] of sizes) {
  await sharp(source).resize(size, size).png().toFile(file)
}
await sharp(badge).resize(96, 96).png().toFile("public/icons/badge-96.png")
await writeFile("public/icons/icon.svg", source)
console.log("icons ready")
