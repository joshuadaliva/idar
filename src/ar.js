// Camera + image tracking. MindAR finds the ID, this file turns its answer
// into a smooth position for Three.js.
import * as THREE from 'three'
import { C as Controller } from './vendor/mindar/controller.js'

const TRACK_SIZE = 640 // long side of the small copy used for tracking

export class AR {
  constructor(stage) {
    this.stage = stage
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera()
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5))
    stage.append(this.renderer.domElement)
    this.anchor = new THREE.Group()
    this.anchor.visible = false
    this.scene.add(this.anchor)
    this.goal = null
    this.light = 1
    this.onFound = this.onLost = this.onFrame = () => {}
    window.addEventListener('resize', () => this.resize())
  }

  async start(targetFile) {
    const video = (this.video = document.createElement('video'))
    video.playsInline = video.muted = video.autoplay = true
    this.stage.prepend(video)
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    await new Promise((r) => (video.onloadedmetadata = r))
    await video.play()

    const k = TRACK_SIZE / Math.max(video.videoWidth, video.videoHeight)
    const small = (this.small = document.createElement('canvas'))
    small.width = Math.round(video.videoWidth * k)
    small.height = Math.round(video.videoHeight * k)
    this.ctx = small.getContext('2d', { willReadFrequently: true })
    this.copyFrame()

    this.controller = new Controller({
      inputWidth: small.width,
      inputHeight: small.height,
      warmupTolerance: 3,
      missTolerance: 8,
      onUpdate: (d) => d.type === 'updateMatrix' && this.update(d.worldMatrix),
    })
    this.straighten('_workerMatch', (r) => r.modelViewTransform)
    this.straighten('_workerTrackUpdate', (r) => r)
    const { dimensions } = await this.controller.addImageTargets(targetFile)
    const [w, h] = dimensions[0]
    // puts 0,0 in the middle of the design, and makes 1 unit = the width of the ID
    this.fix = new THREE.Matrix4().compose(
      new THREE.Vector3(w / 2, h / 2, 0), new THREE.Quaternion(), new THREE.Vector3(w, w, w))
    this.resize()
    await this.controller.dummyRun(small)
    this.controller.processVideo(small)

    this.last = performance.now()
    this.renderer.setAnimationLoop(() => this.frame())
  }

  // MindAR's first guess can come out skewed, and it never corrects that skew by
  // itself. Making the axes square again after each step lets it settle properly.
  straighten(method, pick) {
    const original = this.controller[method].bind(this.controller)
    const a = new THREE.Vector3(), b = new THREE.Vector3(), sum = new THREE.Vector3(), dif = new THREE.Vector3()
    this.controller[method] = async (...args) => {
      const result = await original(...args)
      const m = result && pick(result)
      if (!m) return result
      a.set(m[0][0], m[1][0], m[2][0]).normalize()
      b.set(m[0][1], m[1][1], m[2][1]).normalize()
      sum.addVectors(a, b).normalize()
      dif.subVectors(a, b).normalize()
      a.addVectors(sum, dif).multiplyScalar(Math.SQRT1_2)
      b.subVectors(sum, dif).multiplyScalar(Math.SQRT1_2)
      const c = dif.crossVectors(a, b)
      ;[a, b, c].forEach((v, k) => { m[0][k] = v.x; m[1][k] = v.y; m[2][k] = v.z })
      return result
    }
  }

  copyFrame() {
    this.ctx.drawImage(this.video, 0, 0, this.small.width, this.small.height)
  }

  update(matrix) {
    if (!matrix) {
      if (this.goal) this.onLost()
      this.goal = null
      return
    }
    const m = new THREE.Matrix4().fromArray(matrix).multiply(this.fix)
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
    m.decompose(p, q, s)
    q.normalize()
    const fresh = !this.goal
    this.goal = { p, q, s }
    if (fresh) {
      this.anchor.position.copy(p)
      this.anchor.quaternion.copy(q)
      this.anchor.scale.copy(s)
      this.onFound()
    }
  }

  frame() {
    const now = performance.now(), dt = Math.min((now - this.last) / 1000, 0.1)
    this.last = now
    this.copyFrame()
    if (this.goal) {
      const k = 1 - Math.exp(-dt * 38)
      this.anchor.position.lerp(this.goal.p, k)
      this.anchor.quaternion.slerp(this.goal.q, k)
      this.anchor.scale.lerp(this.goal.s, k)
    }
    this.anchor.visible = !!this.goal
    if (!(this.tick = ((this.tick || 0) + 1) % 20)) this.readLight()
    this.onFrame(now, dt)
    this.renderer.render(this.scene, this.camera)
  }

  // A dark room should give darker parts, so they look like they belong there.
  readLight() {
    const { width, height } = this.small
    const px = this.ctx.getImageData(width * 0.25, height * 0.25, width * 0.5, height * 0.5).data
    let sum = 0, n = 0
    for (let i = 0; i < px.length; i += 160) { sum += px[i] * 0.3 + px[i + 1] * 0.6 + px[i + 2] * 0.1; n++ }
    this.light = THREE.MathUtils.clamp(0.62 + (sum / n / 255) * 0.85, 0.7, 1)
  }

  resize() {
    if (!this.controller) return
    const { clientWidth: W, clientHeight: H } = this.stage
    const proj = this.controller.getProjectionMatrix()
    const cover = Math.max(W / this.small.width, H / this.small.height)
    this.camera.fov = 2 * Math.atan((1 / proj[5]) * (H / (this.small.height * cover))) * (180 / Math.PI)
    this.camera.near = proj[14] / (proj[10] - 1)
    this.camera.far = proj[14] / (proj[10] + 1)
    this.camera.aspect = W / H
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(W, H)
  }
}
