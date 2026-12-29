// The living ID: every part is a thick cutout that lifts off the print and moves.
import * as THREE from 'three'

const PAD = 24 // empty border around each part image, in design pixels
const THICK = 9
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(2, -9 * x) * Math.cos(x * 12))
const load = (src) => new Promise((ok, no) =>
  new THREE.TextureLoader().load(src, (t) => {
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    ok(t)
  }, undefined, no))

function sheet(map, w, h, opts = {}) {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts })
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m)
}

export class Badge {
  constructor(config) {
    this.config = config
    this.group = new THREE.Group()
    this.group.scale.setScalar(1 / config.target.width)
    this.parts = []
    this.tinted = []
    this.since = null
    this.room = 0
  }

  async load() {
    const { target, parts, background, url } = this.config
    this.back = sheet(await load(url(background)), target.width, target.height)
    this.back.position.z = 1
    this.back.renderOrder = 0
    this.group.add(this.back)
    this.tinted.push([this.back.material, 1])
    for (const [i, p] of parts.entries()) this.parts.push(await this.build(p, i))
  }

  async build(p, i) {
    const w = p.w + PAD * 2, h = p.h + PAD * 2
    const [map, shadowMap] = await Promise.all([load(this.config.url(`${p.img}.png`)), load(this.config.url(`${p.img}-shadow.png`))])
    const root = new THREE.Group(), body = new THREE.Group()
    root.add(body)
    this.group.add(root)
    const part = { ...p, i, root, body, w, h, hit: 0, turn: 0,
      cx: p.x + p.w / 2 - this.config.target.width / 2,
      cy: this.config.target.height / 2 - (p.y + p.h / 2) }

    part.shadow = sheet(shadowMap, w, h, { opacity: 0 })
    part.shadow.renderOrder = 1
    this.group.add(part.shadow)

    this.cutout(body, map, w, h, 10 + i * 10)
    if (p.face) await this.addFace(part)
    body.children.forEach((c) => (c.userData.part = part))
    return part
  }

  // Several solid white copies stacked behind the picture look like thick acrylic.
  cutout(parent, map, w, h, order) {
    for (let k = 0; k < 6; k++) {
      const shade = k === 0 ? 0.8 : 0.88
      const m = sheet(map, w, h, { transparent: false, alphaTest: 0.5, depthWrite: true })
      m.material.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = diffuse;')
      }
      m.position.z = (-THICK * (6 - k)) / 6
      m.renderOrder = order
      this.tinted.push([m.material, shade])
      parent.add(m)
    }
    const front = sheet(map, w, h, { alphaTest: 0.02, depthWrite: true })
    front.renderOrder = order + 1
    this.tinted.push([front.material, 1])
    parent.add(front)
    return front
  }

  async addFace(part) {
    const { w, h, body, img } = part
    const [arm, eyes, blink, ...mouths] = await Promise.all(
      ['arm', 'eyes', 'blink', 'mouth0', 'mouth1', 'mouth2'].map((n) => load(this.config.url(`${img}-${n}.png`))))
    const add = (map, z) => {
      const m = sheet(map, w, h)
      m.position.z = z
      m.renderOrder = 10 + part.i * 10 + 5
      this.tinted.push([m.material, 1])
      body.add(m)
      return m
    }
    part.eyes = add(eyes, 3)
    part.blink = add(blink, 3)
    part.mouths = mouths.map((m) => add(m, 4))
    // the arm turns around the shoulder
    const fit = Math.min(part.w - PAD * 2, ((part.h - PAD * 2) * 400) / 460) // drawing is 400 x 460
    part.arm = new THREE.Group()
    const sx = (124 / 400 - 0.5) * fit, sy = (0.5 - 334 / 460) * fit * 1.15
    part.arm.position.set(sx, sy, 7)
    const inner = new THREE.Group()
    inner.position.set(-sx, -sy, 0)
    this.cutout(inner, arm, w, h, 10 + part.i * 10 + 2)
    inner.children.forEach((c) => (c.userData.part = part))
    part.arm.add(inner)
    body.add(part.arm)
  }

  open(now) { this.since = now }
  close() { this.since = null }

  // time since the ID was found, 0 to 1 for each part
  lift(part, now) {
    return this.since === null ? 0 : ease(((now - this.since) / 1000 - 0.15 - part.i * 0.13) / 1.1)
  }

  tap(part, now) { part.hit = now }

  update(now, dt, light, mouth, talking) {
    const t = now / 1000
    // the title moves up to make room for the speech bubble
    this.room += ((talking ? 1 : 0) - this.room) * (1 - Math.exp(-dt * 9))
    for (const [m, shade] of this.tinted) m.color.setScalar(shade * light)
    this.back.material.opacity = this.since === null ? 0 : Math.min(1, (now - this.since) / 180)

    for (const p of this.parts) {
      const up = this.lift(p, now)
      const live = Math.min(1, Math.max(0, up))
      const hit = p.hit ? Math.max(0, 1 - (now - p.hit) / 900) : 0
      const bump = p.hit ? Math.sin(Math.min(1, (now - p.hit) / 650) * Math.PI) : 0
      let x = 0, y = 0, z = p.depth * up, rot = 0, size = 1, tall = 1

      if (p.move === 'spin') {
        p.turn -= dt * live * (0.7 + hit * hit * 16)
        rot = p.turn
        z += bump * 40
      } else if (p.move === 'pulse') {
        y = Math.sin(t * 2.1) * 6 * live + (p.makeRoom ? this.room * 185 : 0)
        size = 1 + bump * 0.14
        rot = bump * Math.sin(t * 28) * 0.05
        z += bump * 60
      } else if (p.move === 'float') {
        const s = p.i * 1.7
        x = Math.cos(t * 1.7 + s) * 9 * live + p.cx * bump * 0.45
        y = Math.sin(t * 2.4 + s) * 15 * live + p.cy * bump * 0.45
        rot = (Math.sin(t * 1.9 + s) * 0.28 * live + bump * 3.1) * Math.min(1, 130 / Math.max(p.w, p.h))
        z += bump * 120
      } else if (p.move === 'talk') {
        y = bump * 85 + Math.abs(Math.sin(t * 3)) * 7 * live
        size = 1 + bump * 0.06 + mouth * 0.018
        rot = Math.sin(t * 1.5) * 0.03 * live
        z += bump * 50
        // a cutout without a separate mouth stretches and rocks with the voice
        if (!p.face) {
          tall = 1 + mouth * 0.09
          rot += mouth * Math.sin(t * 13) * 0.05
        }
      }
      if (p.face) {
        const closed = t % 2.7 < 0.13 && live > 0.5
        p.eyes.visible = !closed
        p.blink.visible = closed
        const m = mouth > 0.55 ? 2 : mouth > 0.16 ? 1 : 0
        p.mouths.forEach((q, k) => (q.visible = k === m))
        p.arm.rotation.z = (Math.sin(t * 8.5) * 0.28 + 0.06) * live
      }

      p.root.position.set(p.cx + x, p.cy + y + (tall - 1) * p.h * 0.5, z + 2 + THICK * live)
      p.root.rotation.z = rot
      p.root.scale.set(size, size * tall, Math.max(0.05, live))
      p.root.visible = this.since !== null

      const high = z / 200
      p.shadow.position.set(p.cx + x + z * 0.12, p.cy + y * 0.4 - z * 0.22, 2 + p.i * 0.05)
      p.shadow.rotation.z = rot
      p.shadow.scale.setScalar(size * (1 + high * 0.08))
      p.shadow.material.opacity = Math.max(0, 0.5 - high * 0.13) * live
      p.shadow.visible = p.root.visible
    }
  }
}
