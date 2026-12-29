// A picture you can zoom with two fingers and draw on with one.
// Everything here is in picture pixels.
export class Board {
  constructor(el) {
    this.el = el
    this.x = el.getContext('2d')
    this.mode = 'view' // view | corners | trace | box
    this.touches = new Map()
    this.corners = null
    this.path = null
    this.onShape = this.onTap = this.paint = () => {}
    el.addEventListener('pointerdown', (e) => this.down(e))
    el.addEventListener('pointermove', (e) => this.move(e))
    el.addEventListener('pointerup', (e) => this.up(e))
    el.addEventListener('pointercancel', (e) => { this.path = null; this.up(e, true) })
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, ...this.at(e)) }, { passive: false })
    new ResizeObserver(() => this.fit()).observe(el)
  }

  show(img) { this.img = img; this.fit() }

  fit() {
    const { clientWidth: w, clientHeight: h } = this.el
    if (!w || !h || !this.img) return
    this.dpr = Math.min(3, devicePixelRatio || 1)
    this.el.width = w * this.dpr
    this.el.height = h * this.dpr
    const pad = 26
    this.k = this.k0 = Math.min((w - pad * 2) / this.img.width, (h - pad * 2) / this.img.height)
    this.tx = (w - this.img.width * this.k) / 2
    this.ty = (h - this.img.height * this.k) / 2
    this.draw()
  }

  at(e) { const r = this.el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  toImg([a, b]) { return [(a - this.tx) / this.k, (b - this.ty) / this.k] }

  zoom(f, a = this.el.clientWidth / 2, b = this.el.clientHeight / 2) {
    const k = Math.min(this.k0 * 10, Math.max(this.k0, this.k * f))
    f = k / this.k
    this.tx = a - (a - this.tx) * f
    this.ty = b - (b - this.ty) * f
    this.k = k
    this.hold()
    this.draw()
  }

  // keeps some of the picture on screen
  hold() {
    const { clientWidth: w, clientHeight: h } = this.el, iw = this.img.width * this.k, ih = this.img.height * this.k
    this.tx = Math.min(w * 0.6, Math.max(w * 0.4 - iw, this.tx))
    this.ty = Math.min(h * 0.6, Math.max(h * 0.4 - ih, this.ty))
    if (this.k === this.k0) { this.tx = (w - iw) / 2; this.ty = (h - ih) / 2 }
  }

  down(e) {
    e.preventDefault()
    this.el.setPointerCapture(e.pointerId)
    const p = this.at(e)
    this.touches.set(e.pointerId, p)
    if (this.touches.size === 2) { this.path = null; this.grab = null; this.moved = true; this.draw(); return }
    if (this.touches.size > 2) return
    this.moved = false
    this.startAt = p
    const q = this.toImg(p)
    if (this.mode === 'corners') {
      let best = 44
      this.corners.forEach((c, i) => {
        const d = Math.hypot(c[0] * this.k + this.tx - p[0], c[1] * this.k + this.ty - p[1])
        if (d < best) { best = d; this.grab = i; this.off = [c[0] - q[0], c[1] - q[1]] }
      })
    } else if (this.mode === 'trace') this.path = [q]
    else if (this.mode === 'box') this.path = [q, q]
    this.finger = p
    this.draw()
  }

  move(e) {
    const old = this.touches.get(e.pointerId)
    if (!old) return
    const p = this.at(e)
    if (this.touches.size === 2) {
      const other = [...this.touches].find(([id]) => id !== e.pointerId)[1]
      const f = Math.hypot(p[0] - other[0], p[1] - other[1]) / Math.max(1, Math.hypot(old[0] - other[0], old[1] - other[1]))
      this.tx += (p[0] - old[0]) / 2
      this.ty += (p[1] - old[1]) / 2
      this.touches.set(e.pointerId, p)
      this.zoom(f, (p[0] + other[0]) / 2, (p[1] + other[1]) / 2)
      return
    }
    this.touches.set(e.pointerId, p)
    if (Math.hypot(p[0] - this.startAt[0], p[1] - this.startAt[1]) > 6) this.moved = true
    const q = this.toImg(p), inside = [Math.max(0, Math.min(this.img.width, q[0])), Math.max(0, Math.min(this.img.height, q[1]))]
    if (this.mode === 'corners' && this.grab != null) {
      this.corners[this.grab] = [
        Math.max(0, Math.min(this.img.width, q[0] + this.off[0])),
        Math.max(0, Math.min(this.img.height, q[1] + this.off[1]))]
    } else if (this.path && this.mode === 'trace') {
      const last = this.path[this.path.length - 1]
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) * this.k > 4) this.path.push(inside)
    } else if (this.path && this.mode === 'box') this.path[1] = inside
    else { this.tx += p[0] - old[0]; this.ty += p[1] - old[1]; this.hold() }
    this.finger = p
    this.draw()
  }

  up(e, cancelled) {
    if (!this.touches.delete(e.pointerId)) return
    const path = this.path
    this.path = this.grab = this.finger = null
    if (this.touches.size) { this.startAt = [...this.touches.values()][0]; this.draw(); return }
    if (!cancelled && path && this.moved) {
      let shape = path
      if (this.mode === 'box') {
        const [[a, b], [c, d]] = path
        shape = [[a, b], [c, b], [c, d], [a, d]]
      }
      if (shape.length > 3) this.onShape(shape, this.mode === 'box')
    } else if (!cancelled && !this.moved && this.mode === 'view') this.onTap(this.toImg(this.at(e)))
    this.draw()
  }

  scene(x) {
    x.imageSmoothingEnabled = true
    x.drawImage(this.img, 0, 0)
    const px = 1 / this.k // one screen pixel
    this.paint(x, px)
    if (this.mode === 'corners') {
      x.beginPath()
      this.corners.forEach((c, i) => (i ? x.lineTo(...c) : x.moveTo(...c)))
      x.closePath()
      x.lineWidth = 3 * px
      x.strokeStyle = '#2a3fe5'
      x.stroke()
      this.corners.forEach((c, i) => {
        x.beginPath()
        x.arc(...c, (this.grab === i ? 8 : 14) * px, 0, 7)
        x.fillStyle = this.grab === i ? 'rgb(42 63 229 / .35)' : '#2a3fe5'
        x.fill()
        x.lineWidth = 3 * px
        x.strokeStyle = '#fff'
        x.stroke()
      })
    }
    if (this.path) {
      x.beginPath()
      if (this.mode === 'box') {
        const [[a, b], [c, d]] = this.path
        x.rect(a, b, c - a, d - b)
      } else this.path.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p)))
      x.lineJoin = x.lineCap = 'round'
      x.lineWidth = 6 * px
      x.strokeStyle = '#fff'
      x.stroke()
      x.lineWidth = 3 * px
      x.strokeStyle = '#2a3fe5'
      x.stroke()
    }
  }

  draw() {
    if (!this.img || !this.dpr) return
    const { x, dpr } = this, w = this.el.clientWidth
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.clearRect(0, 0, this.el.width, this.el.height)
    x.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr)
    this.scene(x)
    // magnifier, because a finger hides what it touches
    if (this.finger && (this.grab != null || this.path)) {
      const r = 52, zoom = 2, c = [this.finger[0] < w / 2 ? w - r - 10 : r + 10, r + 10]
      const f = this.grab != null
        ? [this.corners[this.grab][0] * this.k + this.tx, this.corners[this.grab][1] * this.k + this.ty] : this.finger
      x.save()
      x.setTransform(dpr, 0, 0, dpr, 0, 0)
      x.beginPath()
      x.arc(...c, r, 0, 7)
      x.fillStyle = '#e6eaf7'
      x.fill()
      x.save()
      x.clip()
      x.transform(zoom, 0, 0, zoom, c[0] - f[0] * zoom, c[1] - f[1] * zoom)
      x.transform(this.k, 0, 0, this.k, this.tx, this.ty)
      this.scene(x)
      x.restore()
      x.lineWidth = 4
      x.strokeStyle = '#fff'
      x.stroke()
      x.fillStyle = '#ff2f7d'
      x.beginPath()
      x.arc(...c, 3, 0, 7)
      x.fill()
      x.restore()
    }
  }
}
