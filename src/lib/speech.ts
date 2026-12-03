export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window
}

export function stopSpeaking() {
  if (!canSpeak()) return
  window.speechSynthesis.cancel()
}

export function speakRussian(text: string): boolean {
  if (!canSpeak() || !text.trim()) return false
  const synth = window.speechSynthesis
  synth.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = "ru-RU"
  utterance.rate = 0.92
  const voices = synth.getVoices()
  const voice =
    voices.find((item) => /ru[-_]?ru/i.test(item.lang)) ||
    voices.find((item) => item.lang.toLowerCase().startsWith("ru")) ||
    null
  if (voice) utterance.voice = voice
  synth.speak(utterance)
  synth.resume()
  return true
}
