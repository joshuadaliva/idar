import '@fontsource/rubik/latin-500.css'
import '@fontsource/rubik/latin-700.css'
import '@fontsource/rubik/latin-900.css'
import './create.css'
import QRCode from 'qrcode'
import { Board } from './board.js'
import { bounds, build, DESIGN_SCALE as S, drawShape, fixLink, learn, readImage, rotate, straighten } from './make.js'
import { MAX_SECONDS, record } from './record.js'
import { connected, fetchKept, forget, keep, linkTo, myIds, publish, removeId, signIn, signOut, user } from './store.js'

const $ = (s) => document.querySelector(s)
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}
const STEPS = ['start', 'corners', 'parts', 'details', 'finish']
const TITLES = { start: '', corners: 'Straighten', parts: 'Cut out parts', details: 'Voice and info', finish: 'Finish' }
const NEXT = { corners: 'Straighten it', parts: 'Next', details: 'Finish' }

const empty = () => ({
  design: null, parts: [], target: null, name: '', role: '', link: '', linkLabel: '',
  hello: { text: '', voice: null }, tap: { text: '', voice: null },
})
let project = empty(), design = null, photo = null, step = 'start', picked = null, tool = null, built = null

/* ---------- moving between steps ---------- */
function go(to) {
  stopRecording()
  step = to
  document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.dataset.step === to))
  $('#title').textContent = TITLES[to]
  $('#prev').hidden = to === 'start'
  $('footer').hidden = !NEXT[to]
  $('#next').textContent = NEXT[to] || ''
  $('main').scrollTop = 0
  if (to === 'start') showMine()
  if (to === 'corners') corners.show(photo)
  if (to === 'parts') { choose(null); board.show(design); setTool(project.parts.length ? null : 'trace') }
  if (to === 'details') showDetails()
  if (to === 'finish') finish()
  check()
}
$('#prev').onclick = () => {
  const back = STEPS[STEPS.indexOf(step) - 1]
  go(back === 'corners' && !photo ? 'start' : back) // a kept draft has no original photo
}
$('#next').onclick = async () => {
  if (step === 'corners') {
    $('#next').disabled = true
    $('#next').textContent = 'Straightening'
    await new Promise((r) => setTimeout(r, 30))
    design = straighten(photo, corners.corners)
    project = { ...empty(), ...project, parts: [], target: null }
    project.design = await new Promise((r) => design.toBlob(r, 'image/jpeg', 0.94))
    save()
    go('parts')
  } else if (step === 'parts') go('details')
  else if (step === 'details') {
    const bad = project.link.trim() && !fixLink(project.link)
    $('#linkBad').hidden = !bad
    if (bad) $('#link').focus()
    else go('finish')
  }
}
function check() { $('#next').disabled = step === 'parts' && !project.parts.length }

let saving
function save() {
  clearTimeout(saving)
  saving = setTimeout(() => keep('draft', project).catch((e) => console.warn('Draft not saved', e)), 250)
}

/* ---------- 1. picture ---------- */
async function start(file) {
  if (!file) return
  try {
    photo = await readImage(file)
  } catch (e) {
    console.error(e)
    alertStart('That picture could not be opened. Try a JPG or PNG.')
    return
  }
  project = empty()
  suggest()
  go('corners')
}
function alertStart(text) {
  $('#startBad')?.remove()
  $('#mine').before(el('p', { id: 'startBad', className: 'bad', textContent: text }))
}
for (const id of ['#shoot', '#pick']) $(id).onchange = (e) => { start(e.target.files[0]); e.target.value = '' }

$('#resume').onclick = resume
async function resume() {
  const kept = await fetchKept('draft').catch(() => null)
  if (!kept?.design) return go('start')
  project = kept
  design = await readImage(kept.design)
  photo = null
  go('parts')
}

/* ---------- 2. corners ---------- */
const corners = new Board($('#cornerBoard'))
corners.mode = 'corners'
function suggest(edge = 0.12) {
  const { width: w, height: h } = photo, a = w * edge, b = h * edge
  corners.corners = [[a, b], [w - a, b], [w - a, h - b], [a, h - b]]
}
$('#turn').onclick = () => { photo = rotate(photo); suggest(); corners.show(photo) }
$('#whole').onclick = () => { suggest(0); corners.draw() }

/* ---------- 3. parts ---------- */
const board = new Board($('#partBoard'))
const NAMES = { float: 'Float', spin: 'Spin', pulse: 'Pulse', talk: 'Talk' }
board.paint = (x, px) => {
  for (const p of project.parts) {
    x.save()
    x.scale(S, S)
    drawShape(x, p)
    x.restore()
    const on = p === picked
    x.lineJoin = 'round'
    x.lineWidth = (on ? 7 : 5) * px
    x.strokeStyle = '#fff'
    x.stroke()
    x.lineWidth = (on ? 4 : 2.5) * px
    x.strokeStyle = on ? '#ff2f7d' : '#2a3fe5'
    x.stroke()
    // what it does, written on the part
    const b = bounds(p.shape), text = NAMES[p.move]
    x.font = `700 ${13 * px}px Rubik`
    const w = x.measureText(text).width + 14 * px, cx = (b.x + b.w / 2) * S, y = (b.y + b.h) * S + 5 * px
    x.fillStyle = on ? '#ff2f7d' : '#2a3fe5'
    x.beginPath()
    x.roundRect(cx - w / 2, y, w, 21 * px, 10 * px)
    x.fill()
    x.fillStyle = '#fff'
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    x.fillText(text, cx, y + 11 * px)
  }
}
board.onTap = ([a, b]) => {
  const x = document.createElement('canvas').getContext('2d')
  const under = project.parts.filter((p) => { drawShape(x, p); return x.isPointInPath(a / S, b / S) })
  under.sort((p, q) => bounds(p.shape).w * bounds(p.shape).h - bounds(q.shape).w * bounds(q.shape).h)
  choose(under[0] ?? null)
}
board.onShape = (shape, box) => {
  shape = shape.map(([a, b]) => [Math.round((a / S) * 10) / 10, Math.round((b / S) * 10) / 10])
  const b = bounds(shape)
  if (b.w < 14 || b.h < 14) return tip('That was too small. Zoom in with two fingers, then try again.')
  if (project.parts.length >= 10) return tip('10 parts is the limit. Delete one to add another.')
  const part = { shape, box, move: 'float', depth: 90 + project.parts.length * 40 }
  part.depth = Math.min(300, part.depth)
  project.parts.push(part)
  setTool(null)
  choose(part)
  changed()
}
function changed() { save(); check(); board.draw() }
function tip(text) { $('#partTip').textContent = text }

function setTool(t) {
  tool = t
  board.mode = t || 'view'
  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.classList.toggle('on', b.dataset.tool === t)
    b.setAttribute('aria-pressed', b.dataset.tool === t)
  })
  if (t) choose(null)
  tip(t === 'trace' ? 'Draw around one part. Pinch to zoom.'
    : t === 'box' ? 'Drag a box around one part.'
    : 'Tap a part to change it.')
}
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(tool === b.dataset.tool ? null : b.dataset.tool)))
$('#zoomIn').onclick = () => board.zoom(1.5)
$('#zoomOut').onclick = () => board.zoom(1 / 1.5)

function choose(part) {
  picked = part
  $('#panel').hidden = !part
  if (part) {
    tip('Choose how this part moves.')
    $('#depth').value = part.depth
    document.querySelectorAll('[data-move]').forEach((b) => {
      b.classList.toggle('on', b.dataset.move === part.move)
      b.setAttribute('aria-pressed', b.dataset.move === part.move)
    })
  } else if (!tool) tip('Tap a part to change it.')
  board.draw()
}
document.querySelectorAll('[data-move]').forEach((b) => (b.onclick = () => {
  const move = b.dataset.move
  // only one part can talk
  if (move === 'talk') project.parts.forEach((p) => { if (p.move === 'talk') p.move = 'float' })
  picked.move = move
  choose(picked)
  if (move === 'talk') tip('Add its voice in the next step.')
  changed()
}))
$('#depth').oninput = (e) => { picked.depth = +e.target.value; save() }
$('#drop').onclick = () => {
  project.parts = project.parts.filter((p) => p !== picked)
  choose(null)
  changed()
}

/* ---------- 4. voice and info ---------- */
let live = null, player = null
function stopRecording() { live?.stop(); player?.pause() }

function showDetails() {
  $('#noTalk').hidden = project.parts.some((p) => p.move === 'talk')
  for (const id of ['name', 'role', 'link', 'linkLabel']) {
    $(`#${id}`).value = project[id]
    $(`#${id}`).oninput = (e) => { project[id] = e.target.value; $('#linkBad').hidden = true; save() }
  }
  for (const kind of ['hello', 'tap']) {
    const input = $(`[data-line=${kind}] input`)
    input.value = project[kind].text
    input.oninput = () => { project[kind].text = input.value; save() }
    showRecorder(kind)
  }
}

function showRecorder(kind, message = '') {
  const box = $(`[data-line=${kind}] .rec`), line = project[kind]
  const recordBtn = el('button', { className: 'chip', type: 'button', textContent: line.voice ? 'Record again' : 'Record your voice' })
  recordBtn.onclick = async () => {
    if (live) return
    player?.pause()
    try {
      live = await record()
    } catch (e) {
      console.error(e)
      live = null
      return showRecorder(kind, 'The microphone is blocked. Allow it in your browser settings.')
    }
    const stop = el('button', { className: 'chip live', type: 'button' })
    const began = Date.now(), tick = () => (stop.textContent = `Stop (${Math.max(0, MAX_SECONDS - Math.floor((Date.now() - began) / 1000))})`)
    tick()
    const timer = setInterval(tick, 250)
    stop.onclick = live.stop
    box.replaceChildren(stop)
    let voice = null, note = ''
    try {
      voice = await live.result
      if (!voice) note = 'Nothing was heard. Try again, closer to the phone.'
    } catch (e) {
      console.error(e)
      note = 'That recording did not work. Try again.'
    }
    clearInterval(timer)
    live = null
    if (voice) { line.voice = voice; save() }
    showRecorder(kind, note)
  }
  box.replaceChildren(recordBtn)
  if (line.voice) {
    const play = el('button', { className: 'chip', type: 'button', textContent: 'Play' })
    play.onclick = () => {
      player?.pause()
      player = new Audio(URL.createObjectURL(line.voice))
      player.play()
    }
    const remove = el('button', { className: 'chip', type: 'button', textContent: 'Remove' })
    remove.onclick = () => { player?.pause(); line.voice = null; save(); showRecorder(kind) }
    box.append(play, remove)
  }
  if (message) box.append(el('p', { className: 'bad', textContent: message }))
}

/* ---------- 5. finish ---------- */
async function finish() {
  $('#busy').hidden = false
  $('#done').hidden = $('#buildBad').hidden = true
  const bar = $('.bar i')
  bar.style.width = '4%'
  try {
    if (!project.target) {
      await new Promise((r) => setTimeout(r, 60))
      project.target = await learn(design, (p) => (bar.style.width = `${4 + p * 86}%`))
    }
    built = await build(project, design)
    await keep('draft', project)
    await keep('preview', built)
  } catch (e) {
    console.error(e)
    $('#busy').hidden = true
    $('#buildBad').textContent = 'This ID could not be finished. Close your other apps and tabs, go back, and try again.'
    $('#buildBad').hidden = false
    return
  }
  if (step !== 'finish') return
  $('#busy').hidden = true
  $('#done').hidden = false
  $('#weak').hidden = !project.target.weak
  showPublish()
}

async function showPublish(message = '') {
  const box = $('#publishBox')
  if (!connected) {
    box.replaceChildren(el('p', { textContent: 'Publishing is off because Supabase is not connected yet. You can still test on this phone.' }))
    return
  }
  const me = await user().catch(() => null)
  const note = el('p', { className: 'bad', textContent: message, hidden: !message })
  note.setAttribute('role', 'alert')
  if (!me) return box.replaceChildren(el('p', { textContent: 'Sign in to publish and get a QR code.' }), signInForm(() => showPublish()))
  const b = el('button', { className: 'btn', type: 'button', textContent: 'Publish and get a QR code' })
  b.onclick = async () => {
    b.disabled = true
    try {
      const slug = await publish(built, (p) => (b.textContent = `Uploading ${Math.round(p * 100)}%`))
      await forget('draft')
      showQr(box, slug)
    } catch (e) {
      console.error(e)
      showPublish(`Publishing did not work: ${e.message}`)
    }
  }
  box.replaceChildren(el('p', { textContent: 'Anyone with the link can open a published ID, so check that it shows no private details.' }), b, note)
}

function signInForm(done) {
  const email = el('input', { type: 'email', required: true, autocomplete: 'email' })
  const pass = el('input', { type: 'password', required: true, autocomplete: 'current-password' })
  const bad = el('p', { className: 'bad', hidden: true })
  bad.setAttribute('role', 'alert')
  const b = el('button', { className: 'btn', textContent: 'Sign in' })
  const form = el('form', {}, el('label', {}, 'Email', email), el('label', {}, 'Password', pass), bad, b)
  form.onsubmit = async (e) => {
    e.preventDefault()
    b.disabled = true
    try {
      await signIn(email.value, pass.value)
      done()
    } catch (err) {
      bad.textContent = /invalid login/i.test(err.message) ? 'The email or password is wrong.' : err.message
      bad.hidden = false
      b.disabled = false
    }
  }
  return form
}

function showQr(box, slug) {
  const link = linkTo(slug), qr = el('canvas'), copy = el('button', { className: 'btn', type: 'button', textContent: 'Copy link' })
  QRCode.toCanvas(qr, link, { width: 800, margin: 2, color: { dark: '#14172e' } })
  copy.onclick = async () => {
    await navigator.clipboard.writeText(link)
    copy.textContent = 'Copied'
    setTimeout(() => (copy.textContent = 'Copy link'), 1500)
  }
  const savePic = el('button', { className: 'btn main', type: 'button', textContent: 'Save QR code' })
  savePic.onclick = () => el('a', { href: qr.toDataURL(), download: `idar-${slug}.png` }).click()
  box.replaceChildren(el('div', { className: 'qr' }, qr, el('p', { textContent: link })), savePic, copy,
    el('p', { textContent: 'Print the QR code and stick it on the ID or its holder. Do not cover the design.' }))
}

/* ---------- published IDs ---------- */
async function showMine() {
  const box = $('#mine')
  $('#resume').hidden = !(await fetchKept('draft').catch(() => null))?.design
  if (!connected) return box.replaceChildren()
  const me = await user().catch(() => null)
  if (!me) return box.replaceChildren()
  try {
    const all = await myIds()
    const out = el('button', { className: 'chip', type: 'button', textContent: 'Sign out' })
    out.onclick = async () => { await signOut(); showMine() }
    box.replaceChildren(el('h2', { textContent: 'Published IDs' }),
      ...(all.length ? all.map(item) : [el('p', { textContent: 'IDs you publish will show here.' })]), el('div', { className: 'row' }, out))
  } catch (e) {
    console.error(e)
    box.replaceChildren(el('p', { className: 'bad', textContent: 'Your published IDs could not be loaded.' }))
  }
}
function item(id) {
  const qr = el('button', { className: 'chip', type: 'button', textContent: 'QR code' })
  const del = el('button', { className: 'chip', type: 'button', textContent: 'Delete' })
  const row = el('div', { className: 'item' }, el('strong', { textContent: id.name }), qr, del)
  qr.onclick = () => {
    const box = el('div', { style: 'display:flex;flex-direction:column;gap:12px' })
    showQr(box, id.slug)
    row.after(box)
    qr.disabled = true
  }
  let sure = false
  del.onclick = async () => {
    if (!sure) {
      sure = true
      del.textContent = 'Delete for good?'
      del.classList.add('live')
      setTimeout(() => { sure = false; del.textContent = 'Delete'; del.classList.remove('live') }, 4000)
      return
    }
    del.disabled = true
    try { await removeId(id) } catch (e) { console.error(e); alertStart('That ID could not be deleted. Try again.') }
    showMine()
  }
  return row
}

if (new URLSearchParams(location.search).has('draft')) {
  history.replaceState(null, '', '/create.html')
  resume()
} else go('start')
