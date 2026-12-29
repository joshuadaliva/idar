// Turns a photo and some traced outlines into everything the scanner needs.
// All shapes use design units: the ID is always 720 units wide.
export const WIDTH = 720
export const DESIGN_SCALE = 1.5 // design picture = 1080 px wide
const PAD = 24 // must match badge.js

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) })
const blob = (c, type = 'image/png', q) => new Promise((r) => c.toBlob(r, type, q))

export async function readImage(file, max = 2400) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = canvas(bmp.width * k, bmp.height * k)
  const x = c.getContext('2d', { willReadFrequently: true })
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  x.drawImage(bmp, 0, 0, c.width, c.height)
  return c
}

export function rotate(src) {
  const c = canvas(src.height, src.width), x = c.getContext('2d', { willReadFrequently: true })
  x.translate(c.width, 0)
  x.rotate(Math.PI / 2)
  x.drawImage(src, 0, 0)
  return c
}

/* ---------- straighten ---------- */
// Finds the numbers that map a flat w x h card onto the four corners in the photo.
function homography(w, h, p) {
  const A = [], from = [[0, 0], [w, 0], [w, h], [0, h]]
  from.forEach(([x, y], i) => {
    const [u, v] = p[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v])
  })
  for (let i = 0; i < 8; i++) {
    let m = i
    for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r
    ;[A[i], A[m]] = [A[m], A[i]]
    for (let r = 0; r < 8; r++) {
      if (r === i) continue
      const f = A[r][i] / A[i][i]
      for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c]
    }
  }
  return A.map((row, i) => row[8] / row[i])
}

export function straighten(src, corners) {
  const d = (a, b) => Math.hypot(corners[a][0] - corners[b][0], corners[a][1] - corners[b][1])
  const ratio = Math.min(2.4, Math.max(0.45, (d(0, 3) + d(1, 2)) / (d(0, 1) + d(3, 2))))
  const w = WIDTH * DESIGN_SCALE, h = Math.round(w * ratio)
  const H = homography(w, h, corners)
  const out = canvas(w, h), ox = out.getContext('2d', { willReadFrequently: true })
  const img = ox.createImageData(w, h), D = img.data
  const S = src.getContext('2d').getImageData(0, 0, src.width, src.height).data, sw = src.width, sh = src.height
  for (let y = 0, o = 0; y < h; y++) {
    for (let x = 0; x < w; x++, o += 4) {
      const k = H[6] * x + H[7] * y + 1
      const u = Math.min(sw - 1.001, Math.max(0, (H[0] * x + H[1] * y + H[2]) / k))
      const v = Math.min(sh - 1.001, Math.max(0, (H[3] * x + H[4] * y + H[5]) / k))
      const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv, a = (iv * sw + iu) * 4, b = a + sw * 4
      for (let c = 0; c < 3; c++) {
        D[o + c] = (S[a + c] * (1 - fu) + S[a + 4 + c] * fu) * (1 - fv) + (S[b + c] * (1 - fu) + S[b + 4 + c] * fu) * fv
      }
      D[o + 3] = 255
    }
  }
  ox.putImageData(img, 0, 0)
  return out
}

/* ---------- cut out ---------- */
export function drawShape(x, part) {
  const s = part.shape
  x.beginPath()
  if (part.box) {
    s.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)))
  } else {
    // smooth curve through the finger path
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    x.moveTo(...mid(s[s.length - 1], s[0]))
    s.forEach((p, i) => x.quadraticCurveTo(...p, ...mid(p, s[(i + 1) % s.length])))
  }
  x.closePath()
}

export function bounds(shape) {
  const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

function cut(design, part) {
  const k = 2, b = bounds(part.shape)
  const c = canvas((b.w + PAD * 2) * k, (b.h + PAD * 2) * k), x = c.getContext('2d')
  x.setTransform(k, 0, 0, k, (PAD - b.x) * k, (PAD - b.y) * k)
  // white sticker border
  drawShape(x, part)
  x.fillStyle = x.strokeStyle = '#fff'
  x.lineJoin = 'round'
  x.lineWidth = 15
  x.fill()
  x.stroke()
  x.save()
  drawShape(x, part)
  x.clip()
  x.imageSmoothingQuality = 'high'
  x.drawImage(design, 0, 0, WIDTH, design.height / DESIGN_SCALE)
  x.restore()
  return { c, b }
}

function shadowOf(c) {
  const s = canvas(c.width / 4, c.height / 4), x = s.getContext('2d')
  x.drawImage(c, 0, 0, s.width, s.height)
  const img = x.getImageData(0, 0, s.width, s.height), w = s.width, h = s.height
  let a = new Float32Array(w * h).map((_, i) => img.data[i * 4 + 3])
  const R = 3
  for (let pass = 0; pass < 4; pass++) {
    const n = new Float32Array(w * h), row = pass % 2 === 0
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0
      for (let r = -R; r <= R; r++) {
        const p = row ? i + r : i, q = row ? j : j + r
        if (p >= 0 && q >= 0 && p < w && q < h) sum += a[q * w + p]
      }
      n[j * w + i] = sum / (2 * R + 1)
    }
    a = n
  }
  for (let i = 0; i < a.length; i++) img.data.set([6, 8, 40, a[i]], i * 4)
  x.putImageData(img, 0, 0)
  return s
}

/* ---------- fill the holes behind lifted parts ---------- */
// Colors around each hole flow inward, from coarse to fine.
function fillHoles(px, w, h) {
  if (w < 2 || h < 2) return
  let holes = false
  for (let i = 3; i < px.length; i += 4) if (px[i] < 1) { holes = true; break }
  if (!holes) return
  const W = Math.ceil(w / 2), H = Math.ceil(h / 2), small = new Float32Array(W * H * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y >> 1) * W + (x >> 1)) * 4, k = px[i + 3]
    for (let c = 0; c < 3; c++) small[o + c] += px[i + c] * k
    small[o + 3] += k
  }
  for (let i = 0; i < small.length; i += 4) {
    const k = small[i + 3]
    if (k > 0) for (let c = 0; c < 3; c++) small[i + c] /= k
    small[i + 3] = Math.min(1, k)
  }
  fillHoles(small, W, H)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, k = px[i + 3]
    if (k >= 1) continue
    const u = Math.max(0, Math.min(W - 1, x / 2 - 0.25)), v = Math.max(0, Math.min(H - 1, y / 2 - 0.25))
    const a = u | 0, b = v | 0, fu = u - a, fv = v - b, a2 = Math.min(W - 1, a + 1), b2 = Math.min(H - 1, b + 1)
    for (let c = 0; c < 3; c++) {
      const s = (small[(b * W + a) * 4 + c] * (1 - fu) + small[(b * W + a2) * 4 + c] * fu) * (1 - fv)
        + (small[(b2 * W + a) * 4 + c] * (1 - fu) + small[(b2 * W + a2) * 4 + c] * fu) * fv
      px[i + c] = px[i + c] * k + s * (1 - k)
    }
    px[i + 3] = 1
  }
}

function patchOf(design, parts) {
  const k = 0.75, w = WIDTH * k, h = Math.round((design.height / DESIGN_SCALE) * k)
  const maskAt = (grow, soft) => {
    const c = canvas(w, h), x = c.getContext('2d')
    for (let s = soft; s >= 0; s--) {
      x.globalAlpha = soft ? 0.35 : 1
      parts.forEach((p) => {
        x.setTransform(k, 0, 0, k, 0, 0)
        drawShape(x, p)
        x.lineJoin = 'round'
        x.lineWidth = grow + s * 2.5
        x.fill()
        x.stroke()
      })
    }
    return x.getImageData(0, 0, w, h).data
  }
  const c = canvas(w, h), x = c.getContext('2d')
  x.drawImage(design, 0, 0, w, h)
  const img = x.getImageData(0, 0, w, h), hole = maskAt(20, 0), show = maskAt(8, 4)
  const px = new Float32Array(w * h * 4)
  for (let i = 0; i < px.length; i += 4) {
    for (let n = 0; n < 3; n++) px[i + n] = img.data[i + n]
    px[i + 3] = 1 - hole[i + 3] / 255
  }
  fillHoles(px, w, h)
  for (let i = 0; i < px.length; i += 4) {
    for (let n = 0; n < 3; n++) img.data[i + n] = px[i + n]
    img.data[i + 3] = show[i + 3]
  }
  x.putImageData(img, 0, 0)
  return c
}

/* ---------- teach the scanner to recognize it ---------- */
export async function learn(design, onProgress) {
  const { a: Compiler } = await import('./vendor/mindar/controller.js')
  const c = canvas(640, (640 * design.height) / design.width)
  const x = c.getContext('2d')
  x.imageSmoothingQuality = 'high'
  x.drawImage(design, 0, 0, c.width, c.height)
  const compiler = new Compiler()
  const [d] = await compiler.compileImageTargets([c], (p) => onProgress?.(Math.min(1, p / 100)))
  const points = d.matchingData.reduce((n, m) => n + m.maximaPoints.length + m.minimaPoints.length, 0)
  return {
    file: new Blob([await compiler.exportData()], { type: 'application/octet-stream' }),
    weak: d.trackingData[0].points.length < 10 || points < 300,
  }
}

/* ---------- everything together ---------- */
export async function build(project, design) {
  const files = {
    'design.jpg': await blob(design, 'image/jpeg', 0.88),
    'target.mind': project.target.file,
    'patch.png': await blob(patchOf(design, project.parts)),
  }
  const parts = []
  // lower parts first, so higher ones are drawn over them
  for (const [i, p] of [...project.parts].sort((a, b) => a.depth - b.depth).entries()) {
    const { c, b } = cut(design, p), n = (v) => Math.round(v * 10) / 10
    files[`p${i}.png`] = await blob(c)
    files[`p${i}-shadow.png`] = await blob(shadowOf(c))
    parts.push({ img: `p${i}`, x: n(b.x), y: n(b.y), w: n(b.w), h: n(b.h), depth: p.depth, move: p.move })
  }
  const lines = (kind) => {
    const l = project[kind], text = l.text.trim()
    if (!text && !l.voice) return []
    if (l.voice) files[`${kind}.wav`] = l.voice
    return [{ text, voice: l.voice ? `${kind}.wav` : null }]
  }
  const links = project.link.trim() ? [{ label: project.linkLabel.trim() || 'Open link', url: fixLink(project.link) }] : []
  return {
    files,
    config: {
      name: project.name.trim(), role: project.role.trim(), links,
      hello: lines('hello'), tap: lines('tap'),
      target: { width: WIDTH, height: Math.round(design.height / DESIGN_SCALE) },
      targetFile: 'target.mind', design: 'design.jpg', background: 'patch.png', parts,
    },
  }
}

// Only normal web links are allowed. Returns '' for anything else.
export function fixLink(text) {
  try {
    const u = new URL(/^[a-z]+:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`)
    return ['https:', 'http:'].includes(u.protocol) && u.hostname.includes('.') ? u.href : ''
  } catch {
    return ''
  }
}
