// Where IDs are kept: drafts stay on this phone (IndexedDB),
// published IDs go to Supabase.
const URL_ = import.meta.env.VITE_SUPABASE_URL
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY
export const connected = !!(URL_ && KEY)

let client
async function db() {
  if (!connected) throw new Error('Supabase is not connected')
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js')
    client = createClient(URL_, KEY)
  }
  return client
}
const check = ({ data, error }) => { if (error) throw error; return data }

/* ---------- this phone ---------- */
const local = () => new Promise((ok, no) => {
  const r = indexedDB.open('idar', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('kv')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
async function kv(mode, run) {
  const d = await local()
  return new Promise((ok, no) => {
    const tx = d.transaction('kv', mode), req = run(tx.objectStore('kv'))
    tx.oncomplete = () => { ok(req.result); d.close() }
    tx.onerror = tx.onabort = () => { no(tx.error); d.close() }
  })
}
export const keep = (name, value) => kv('readwrite', (s) => s.put(value, name))
export const fetchKept = (name) => kv('readonly', (s) => s.get(name))
export const forget = (name) => kv('readwrite', (s) => s.delete(name))

/* ---------- account ---------- */
export async function user() {
  if (!connected) return null
  return (await (await db()).auth.getSession()).data.session?.user ?? null
}
export const signIn = async (email, password) => check(await (await db()).auth.signInWithPassword({ email, password })).user
export const signOut = async () => (await db()).auth.signOut()

/* ---------- published IDs ---------- */
const safeFile = /^[a-z0-9-]+\.(png|jpg|wav|mind)$/

// Returns the ID's settings, plus url(file) to find each of its files.
export async function openId(slug) {
  if (slug === 'draft') {
    const kept = await fetchKept('preview')
    if (!kept) return null
    const urls = {}
    for (const [name, blob] of Object.entries(kept.files)) urls[name] = URL.createObjectURL(blob)
    return { ...kept.config, draft: true, url: (f) => urls[f] }
  }
  if (!/^[a-z0-9]{10,20}$/.test(slug)) return null
  const c = check(await (await db()).rpc('get_id', { p_slug: slug }))
  if (!c) return null
  const bucket = (await db()).storage.from('ids')
  return { ...c, url: (f) => (safeFile.test(f) ? bucket.getPublicUrl(`${c.path}/${f}`).data.publicUrl : '') }
}

export async function publish({ config, files }, onProgress) {
  const me = await user()
  if (!me) throw new Error('Sign in first')
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'
  const slug = [...crypto.getRandomValues(new Uint8Array(12))].map((n) => abc[n % abc.length]).join('')
  const path = `${me.id}/${slug}`
  const bucket = (await db()).storage.from('ids')
  const all = Object.entries(files)
  let done = 0
  try {
    for (const [name, blob] of all) {
      check(await bucket.upload(`${path}/${name}`, blob, { contentType: blob.type, cacheControl: '31536000' }))
      onProgress?.(++done / all.length)
    }
    check(await (await db()).from('ids').insert({ slug, name: config.name || 'Untitled ID', config: { ...config, path } }))
  } catch (e) {
    await bucket.remove(all.map(([name]) => `${path}/${name}`)).catch(() => {})
    throw e
  }
  return slug
}

export const myIds = async () =>
  check(await (await db()).from('ids').select('slug,name,config,created_at').order('created_at', { ascending: false }))

export async function removeId({ slug, config }) {
  const bucket = (await db()).storage.from('ids')
  const files = check(await bucket.list(config.path))
  if (files.length) check(await bucket.remove(files.map((f) => `${config.path}/${f.name}`)))
  check(await (await db()).from('ids').delete().eq('slug', slug))
}

export const linkTo = (slug) => `${location.origin}/?id=${slug}`
