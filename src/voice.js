// Sound: short effects, recorded voice files, and a made-up "babble" voice
// that is used for any line without a recording.
let ctx
const RATE = 24000
const files = new Map()

export function unlockAudio() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)()
  if (ctx.state === 'suspended') ctx.resume()
}

function play(buffer, gain = 1) {
  if (!ctx) return
  const src = ctx.createBufferSource()
  const vol = ctx.createGain()
  vol.gain.value = gain
  src.buffer = buffer
  src.connect(vol).connect(ctx.destination)
  src.start()
  return src
}

function toBuffer(samples) {
  const b = ctx.createBuffer(1, samples.length, RATE)
  b.copyToChannel(samples, 0)
  return b
}

export function pop(pitch = 500) {
  if (!ctx) return
  const n = RATE * 0.14, s = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    s[i] = Math.sin(2 * Math.PI * (pitch * t + pitch * 5 * t * t)) * Math.exp(-24 * t) * 0.35
  }
  play(toBuffer(s))
}

// Two resonating filters over a buzzy tone give each vowel its own sound.
const VOWELS = { a: [900, 1500], e: [650, 2300], i: [380, 2800], o: [620, 1100], u: [420, 1000] }

function syllable(out, at, dur, f0, f1, vowel, noisy) {
  const n = Math.floor(dur * RATE), start = Math.floor(at * RATE)
  const res = VOWELS[vowel].map((f, k) => {
    const r = Math.exp((-Math.PI * (k ? 160 : 110)) / RATE)
    return { a: 2 * r * Math.cos((2 * Math.PI * f * 1.18) / RATE), b: -r * r, y1: 0, y2: 0, g: (1 - r) * (k ? 0.8 : 1) }
  })
  let phase = 0
  for (let i = 0; i < n && start + i < out.length; i++) {
    const u = i / n
    phase += (f0 + (f1 - f0) * u + 7 * Math.sin(i / 700)) / RATE
    phase %= 1
    const buzz = 1 - 2 * phase + (Math.random() - 0.5) * (noisy && u < 0.2 ? 1.6 : 0.06)
    let v = 0
    for (const q of res) {
      const y = buzz * q.g + q.a * q.y1 + q.b * q.y2
      q.y2 = q.y1; q.y1 = y; v += y
    }
    out[start + i] += v * Math.min(1, u * 9) * Math.min(1, (1 - u) * 5)
  }
}

function babble(text) {
  const words = text.split(' ')
  const times = []
  const jobs = []
  let t = 0.03
  words.forEach((word, w) => {
    times.push(t)
    const vowels = word.toLowerCase().match(/[aeiou]/g) || ['a']
    const last = w === words.length - 1
    vowels.forEach((v, k) => {
      const base = 335 - 45 * (w / words.length) + (k === 0 ? 35 : 0)
      const end = last && k === vowels.length - 1 ? (/[!?]/.test(word) ? base + 90 : base - 60) : base - 15
      const dur = k === vowels.length - 1 ? 0.15 : 0.115
      jobs.push([t, dur, base, end, v, /[skthp]/i.test(word[0]) && k === 0])
      t += dur * 0.93
    })
    t += /[.!?,]/.test(word) ? 0.24 : 0.045
  })
  const out = new Float32Array(Math.ceil((t + 0.1) * RATE))
  jobs.forEach((j) => syllable(out, ...j))
  const max = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0.001)
  for (let i = 0; i < out.length; i++) out[i] *= 0.7 / max
  return { samples: out, times }
}

function loudness(samples, rate) {
  const step = Math.floor(rate / 50), env = []
  for (let i = 0; i < samples.length; i += step) {
    let sum = 0
    for (let k = i; k < Math.min(i + step, samples.length); k++) sum += samples[k] ** 2
    env.push(Math.sqrt(sum / step))
  }
  const max = Math.max(...env, 0.001)
  return env.map((v) => v / max)
}

let current
export async function speak(line) {
  current?.stop()
  let buffer, times
  if (line.voice) {
    try {
      if (!files.has(line.voice)) {
        const res = await fetch(line.voice)
        files.set(line.voice, await ctx.decodeAudioData(await res.arrayBuffer()))
      }
      buffer = files.get(line.voice)
    } catch (e) {
      console.warn('Could not play', line.voice, e)
    }
  }
  if (!buffer) {
    const b = babble(line.text)
    buffer = toBuffer(b.samples)
    times = b.times
  }
  const words = line.text.split(' ')
  times ??= words.map((_, i) => (i / words.length) * buffer.duration * 0.92)
  const env = loudness(buffer.getChannelData(0), buffer.sampleRate)
  const began = performance.now()
  current = play(buffer, 0.9)
  return {
    text(now) {
      const t = (now - began) / 1000
      return words.filter((_, i) => times[i] <= t).join(' ')
    },
    // 0 = closed, 1 = wide open
    mouth(now) {
      return env[Math.floor(((now - began) / 1000) * 50)] ?? 0
    },
    done: (now) => (now - began) / 1000 > buffer.duration,
    over: (now) => (now - began) / 1000 > buffer.duration + 1.6,
  }
}
