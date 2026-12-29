import '@fontsource/rubik/latin-500.css'
import '@fontsource/rubik/latin-700.css'
import '@fontsource/rubik/latin-900.css'
import './style.css'
import * as THREE from 'three'
import { AR } from './ar.js'
import { Badge } from './badge.js'
import { ID } from './config.js'
import { pop, speak, unlockAudio } from './voice.js'

const $ = (s) => document.querySelector(s)
const ar = new AR($('#stage'))
const badge = new Badge(ID)
const ready = badge.load()
ar.anchor.add(badge.group)

$('#card strong').textContent = ID.name
$('#card span').textContent = ID.role
for (const l of ID.links) {
  const a = document.createElement('a')
  Object.assign(a, { href: l.url, textContent: l.label, target: '_blank', rel: 'noopener' })
  $('#card').append(a)
}

const mascot = ID.parts.findIndex((p) => p.move === 'talk')
let talk = null, turn = { hello: 0, tap: 0 }, greeted = false, foundAt = 0, lookingSince = 0, popped = 0

async function say(kind) {
  const lines = ID[kind], l = lines[turn[kind]++ % lines.length]
  talk = null
  talk = await speak(l)
}

$('#go').onclick = async () => {
  const go = $('#go')
  unlockAudio() // phones only allow sound after a tap
  go.disabled = true
  go.textContent = 'Opening camera'
  $('#err').hidden = true
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('insecure')
    await ready
    await ar.start('/target.mind')
    lookingSince = performance.now()
    $('#start').classList.add('off')
    $('#hint').classList.add('on')
  } catch (e) {
    console.error(e)
    $('#err').textContent =
      e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in your browser settings, then reload this page.'
      : e.message === 'insecure' ? 'The camera only works on a secure page. Open this link with https.'
      : e.name === 'NotFoundError' ? 'No camera was found on this device.'
      : 'The scanner could not start. Reload the page and try again.'
    $('#err').hidden = false
    go.disabled = false
    go.textContent = 'Try again'
  }
}

ar.onFound = () => {
  foundAt = performance.now()
  greeted = false
  popped = 0
  badge.open(foundAt)
  $('#hint').classList.remove('on')
  $('#card').classList.add('on')
}

ar.onLost = () => {
  badge.close()
  lookingSince = performance.now()
  $('#tip span').textContent = 'Point at the ID'
  $('#hint').classList.add('on')
  $('#card').classList.remove('on')
}

const head = new THREE.Vector3()
ar.onFrame = (now, dt) => {
  if (ar.goal) {
    // one small sound for each part that lifts
    while (popped < badge.parts.length && now - foundAt > 150 + popped * 130) pop(380 + popped++ * 70)
    if (!greeted && now - foundAt > 1500) {
      greeted = true
      say('hello')
    }
  } else if (now - lookingSince > 8000) {
    $('#tip span').textContent = 'Move closer, and avoid glare on the ID'
  }
  if (talk?.over(now)) talk = null
  badge.update(now, dt, ar.light, talk ? talk.mouth(now) : 0, !!talk)
  placeBubble(now)
}

function placeBubble(now) {
  const b = $('#bubble'), text = talk && ar.goal ? talk.text(now) : ''
  b.style.visibility = text ? 'visible' : 'hidden'
  if (!text) return
  b.textContent = text
  const p = badge.parts[mascot]
  p.root.updateWorldMatrix(true, false)
  head.set(0, p.h * 0.47, 20).applyMatrix4(p.root.matrixWorld).project(ar.camera)
  const w = innerWidth, half = b.offsetWidth / 2
  const x = THREE.MathUtils.clamp((head.x * 0.5 + 0.5) * w, half + 10, w - half - 10)
  const y = Math.max((0.5 - head.y * 0.5) * innerHeight - 14, b.offsetHeight + 12)
  b.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`
}

// tap a part and it reacts
const ray = new THREE.Raycaster(), finger = new THREE.Vector2()
$('#stage').addEventListener('pointerdown', (e) => {
  if (!ar.goal) return
  finger.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
  ray.setFromCamera(finger, ar.camera)
  const seen = ray.intersectObjects(badge.parts.map((p) => p.root), true)
    .filter((h) => h.object.userData.part && !clear(h))
  const part = seen[0]?.object.userData.part
  if (!part) return
  const now = performance.now()
  badge.tap(part, now)
  if (part.move === 'talk') {
    greeted = true
    say('tap')
  } else {
    pop(620)
    // sparks scatter together
    if (part.move === 'float') badge.parts.filter((p) => p.move === 'float').forEach((p) => badge.tap(p, now))
  }
})

// true when the tap landed on a see-through area of the picture
const alpha = new Map()
function clear({ object, uv }) {
  const img = object.material.map.image
  if (!alpha.has(img)) {
    const c = document.createElement('canvas')
    c.width = 64
    c.height = 64
    const x = c.getContext('2d', { willReadFrequently: true })
    x.drawImage(img, 0, 0, 64, 64)
    alpha.set(img, x.getImageData(0, 0, 64, 64).data)
  }
  const px = Math.min(63, Math.floor(uv.x * 64)), py = Math.min(63, Math.floor((1 - uv.y) * 64))
  return alpha.get(img)[(py * 64 + px) * 4 + 3] < 90
}
