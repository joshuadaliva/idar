// Records a short voice line and saves it as WAV, which plays on every phone.
const RATE = 24000
export const MAX_SECONDS = 10

export async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } })
  const rec = new MediaRecorder(stream), chunks = []
  rec.ondataavailable = (e) => chunks.push(e.data)
  const finished = new Promise((r) => (rec.onstop = r))
  rec.start()
  const timer = setTimeout(() => rec.state === 'recording' && rec.stop(), MAX_SECONDS * 1000)
  return {
    stop: () => rec.state === 'recording' && rec.stop(),
    result: finished.then(async () => {
      clearTimeout(timer)
      stream.getTracks().forEach((t) => t.stop())
      return toWav(new Blob(chunks, { type: rec.mimeType }))
    }),
  }
}

async function toWav(input) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)()
  const heard = await ctx.decodeAudioData(await input.arrayBuffer())
  ctx.close()
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(heard.duration * RATE)), RATE)
  const src = off.createBufferSource()
  src.buffer = heard
  src.connect(off.destination)
  src.start()
  let s = (await off.startRendering()).getChannelData(0)

  // cut the silence at both ends, then make it loud enough
  let peak = 0
  for (const v of s) peak = Math.max(peak, Math.abs(v))
  if (peak < 0.01) return null
  const quiet = peak * 0.06
  let a = 0, b = s.length - 1
  while (a < b && Math.abs(s[a]) < quiet) a++
  while (b > a && Math.abs(s[b]) < quiet) b--
  s = s.subarray(Math.max(0, a - RATE * 0.05), Math.min(s.length, b + RATE * 0.12))

  const view = new DataView(new ArrayBuffer(44 + s.length * 2))
  const text = (o, t) => [...t].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + s.length * 2, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, s.length * 2, true)
  for (let i = 0; i < s.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, (s[i] / peak) * 0.9)) * 32767, true)
  return new Blob([view.buffer], { type: 'audio/wav' })
}
