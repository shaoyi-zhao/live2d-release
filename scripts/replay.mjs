// Offline WebGL evidence for trusted PSD2Live export_web folders. See references/visual-review.md.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const { positionals, values: opts } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(['view', 'before', 'before-view', 'only', 'channel', 'playwright-dir']
    .map(k => [k, { type: 'string' }])),
})
const [source, out] = positionals
const clips = ['poses', 'eyes', 'mouth', 'turn', 'stop']
if (positionals.length !== 2 || !opts.view || (opts.only && !clips.includes(opts.only)) ||
    (opts['before-view'] && !opts.before)) {
  throw Error('node replay.mjs EXPORT_WEB NEW_DIR --view x,y,w,h [--before EXPORT_WEB] ' +
    '[--before-view x,y,w,h] [--only poses|eyes|mouth|turn|stop] [--playwright-dir DIR] [--channel chrome]')
}

function box(value) {
  const fields = value.split(',')
  const rect = fields.map(Number)
  if (rect.length !== 4 || fields.some(v => !v.trim()) || !rect.every(Number.isFinite) ||
      rect[2] <= 0 || rect[3] <= 0) throw Error('Expected a canvas rect x,y,width,height')
  return rect
}

// Use one absolute track. The baseline may clamp the candidate's commands, never silently rescale them.
function tracks(ranges) {
  const byId = Object.fromEntries(ranges.map(p => [p.id, p]))
  function axis(key, t) {
    const p = byId[key]
    if (!p) return 0
    return p.default + Math.abs(t) * ((t < 0 ? p.min : p.max) - p.default)
  }
  const eyes = (left, right = left) => ({ ParamEyeLOpen: left, ParamEyeROpen: right })
  const mouth = open => ({ ParamMouthOpenY: open })
  const head = (x, y, z) => ({
    ParamAngleX: axis('ParamAngleX', x), ParamAngleY: axis('ParamAngleY', y),
    ParamAngleZ: axis('ParamAngleZ', z),
  })
  const poses = { front: {}, winkL: eyes(0, 1), winkR: eyes(1, 0), closed: eyes(0), half: eyes(.5),
    first: mouth(1 / 60), small: mouth(.05), talking: mouth(.5), open: mouth(1) }
  for (const sign of [-1, 1]) {
    const side = sign > 0 ? 'positive' : 'negative'
    poses[side + 'X'] = head(sign, 0, 0)
    poses[side + 'Y'] = head(0, sign, 0)
    poses[side + 'Z'] = head(0, 0, sign)
    poses[side + 'Up'] = head(sign, 1, sign)
    poses[side + 'Down'] = head(sign, -1, sign)
    poses[side + 'Speak'] = { ...head(sign, -1, sign), ...eyes(0), ...mouth(.7) }
  }
  // Keep numeric frame labels in chronological order even after 099.
  const sequence = (n, fn) => Array.from({ length: n }, (_, i) => [String(i).padStart(3, '0'), fn(i)])
  const sweep = fn => sequence(121, i => fn(Math.min(i, 120 - i) / 60))
  return {
    poses: Object.entries(poses),
    eyes: sweep(eyes),
    mouth: sweep(mouth),
    turn: sequence(121, i => {
      const x = Math.sin(i * Math.PI / 60)
      return { ...head(x, -Math.abs(x), x), ...eyes(Math.min(1, Math.abs(i % 60 - 30) / 5)),
        ...mouth(.5 - .46 * Math.cos(i * Math.PI / 8)) }
    }),
    stop: sequence(121, i => {
      // Hit one limit, reverse, then hold neutral for the last 82 frames.
      const x = i < 15 ? Math.min(i / 6, 1) :
        i < 33 ? Math.max(1 - (i - 15) / 4, -1) : Math.min((i - 39) / 6, 0)
      return { ...head(x, -.75 * Math.abs(x), x), ParamBodyAngleX: axis('ParamBodyAngleX', x) }
    }),
  }
}

// Executed in a fresh Playwright context. No viewer, timers, auto-blink or live camera.
async function setup({ models, threshold }) {
  const size = 768
  const output = document.createElement('canvas')
  output.width = size * models.length
  output.height = size
  const ctx = output.getContext('2d', { willReadFrequently: true })
  const loaded = []
  for (const { name, view } of models) {
    const canvas = document.body.appendChild(document.createElement('canvas'))
    canvas.style.width = canvas.style.height = size + 'px'
    const root = '/' + name + '/'
    const { P2LPlayer } = await import(root + 'p2l.js')
    const player = await P2LPlayer.create(canvas, root + 'p2l_runtime.wasm', root + 'layout.p2lrt')
    player.stop()
    player.behaviors(0)
    player.play(null)
    player.expression(null)
    const ranges = player.parameterRanges()
    loaded.push({ name, player, ranges, view })
  }

  let sheet
  window.capture = ({ input, reset, full, still, tile, label, count }) => {
    const stats = {}
    for (const [index, model] of loaded.entries()) {
      const { player: a, ranges, name } = model
      const applied = {}
      for (const p of ranges) {
        const value = Math.max(p.min, Math.min(p.max, input[p.id] ?? p.default))
        if (p.id in input) applied[p.id] = value
        a.setParameter(p.id, value)
      }
      if (reset) {
        model.prev = null
        a.update(1 / 60)
        a.resetSimulation()
      }
      for (let i = 0; i < (reset ? 40 : 2); ++i) a.update(1 / 60)
      const values = a.parameterValues()
      if (!values.every(Number.isFinite)) throw Error(name + ': non-finite parameter')
      const actual = {}
      ranges.forEach((p, i) => { if (p.id in input) actual[p.id] = values[i] })
      const [x, y, w, h] = full ? [0, 0, a.width, a.height] : model.view
      const scale = size / Math.max(w, h)
      Object.assign(a.view, { zoom: Math.max(a.width, a.height) / Math.max(w, h),
        x: (a.width / 2 - x - w / 2) * scale, y: (a.height / 2 - y - h / 2) * scale })
      a.draw()
      if (a.gl.getError() || a.gl.isContextLost()) throw Error(name + ': WebGL failure')
      const left = index * size
      ctx.clearRect(left, 0, size, size)
      ctx.drawImage(a.canvas, left, 0)
      const pixels = ctx.getImageData(left, 0, size, size).data
      let visible = 0, changed = 0
      const prev = model.prev
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3]) visible++
        // Ignore tiny colour changes from rounding or subpixel drift when ranking steps.
        if (prev && (Math.abs(pixels[i] - prev[i]) >= threshold || Math.abs(pixels[i + 1] - prev[i + 1]) >= threshold ||
            Math.abs(pixels[i + 2] - prev[i + 2]) >= threshold || Math.abs(pixels[i + 3] - prev[i + 3]) >= threshold)) changed++
      }
      if (!visible) throw Error(name + ': empty frame ' + label + ', check view')
      model.prev = pixels
      stats[name] = { applied, actual, visible, changed: prev ? changed : null }
    }
    // Transparent stills, dark background for encoded motion. Thumbnails retain the same camera.
    if (!still) {
      ctx.globalCompositeOperation = 'destination-over'
      ctx.fillStyle = '#272533'
      ctx.fillRect(0, 0, output.width, size)
      ctx.globalCompositeOperation = 'source-over'
    }
    const cols = models.length === 2 ? 2 : 4
    const width = models.length * 312
    if (tile === 0) {
      sheet = document.createElement('canvas')
      sheet.width = cols * width
      sheet.height = Math.ceil(count / cols) * 338
    }
    if (tile >= 0) {
      const x = tile % cols * width, y = Math.floor(tile / cols) * 338
      const pen = sheet.getContext('2d')
      pen.fillStyle = '#272533'
      pen.fillRect(x, y, width, 338)
      pen.drawImage(output, x, y, width, 312)
      pen.fillStyle = '#fff'
      pen.font = '14px monospace'
      models.forEach(({ name, tag }, i) => {
        pen.fillText(name + ' ' + tag + '  ' + label, x + i * 312 + 6, y + 331, 300)
      })
    }
    return { stats, image: output.toDataURL(still ? 'image/png' : 'image/jpeg', .97).split(',')[1] }
  }
  window.overview = () => sheet.toDataURL('image/jpeg', .95).split(',')[1]
  return loaded.map(({ name, player: a, view, ranges }) => ({
    name, canvas: [a.width, a.height], view, ranges, webgl: a.gl.getParameter(a.gl.VERSION),
  }))
}

const scope = opts.only ? [opts.only] : clips
const threshold = 8
const models = [{ name: 'current', dir: source, view: box(opts.view) }]
if (opts.before) models.unshift({ name: 'before', dir: opts.before, view: box(opts['before-view'] || opts.view) })
const files = new Map()
const hashes = {}
for (const { name, dir } of models) {
  hashes[name] = {}
  for (const [file, type] of Object.entries({
    'p2l.js': 'text/javascript', 'p2l_runtime.wasm': 'application/wasm', 'layout.p2lrt': 'application/octet-stream',
  })) {
    const body = readFileSync(resolve(dir, file))
    hashes[name][file] = createHash('sha256').update(body).digest('hex')
    files.set('/' + name + '/' + file, { body, contentType: type })
  }
}
const { chromium } = createRequire(resolve(opts['playwright-dir'] || '.', 'package.json'))('playwright')
mkdirSync(out) // Refuse to overwrite any earlier evidence, including an interrupted capture.
const browser = await chromium.launch({ channel: opts.channel })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1, serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  const origin = 'https://replay.invalid'
  files.set('/', { body: '<!doctype html><body></body>', contentType: 'text/html' })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const file = url.origin === origin && files.get(url.pathname)
    return file ? route.fulfill(file) : route.abort()
  })
  async function loadScene() {
    // A reset alone can retain the last segment's anchor positions. Restore fresh players
    // for each sequence so a targeted --only rerun has the same initial conditions.
    await page.goto(origin)
    const columns = models.map(({ name, view }) => ({
      name, view, tag: hashes[name]['layout.p2lrt'].slice(0, 7),
    }))
    return page.evaluate(setup, { models: columns, threshold })
  }
  const info = await loadScene()
  const current = info.at(-1)
  if (!opts['before-view'] && info.some(m => String(m.canvas) !== String(current.canvas))) {
    throw Error('Canvas changed. Register matching landmarks and supply --before-view')
  }
  const commands = tracks(current.ranges)
  const used = new Set(scope.flatMap(key => commands[key].flatMap(([, input]) => Object.keys(input))))
  const report = { status: 'visual_review_required', fps: 30, browser: browser.version(),
    channel: opts.channel || 'chromium', changedChannelThreshold: threshold, hashes, models: info,
    clips: {}, alerts: [] }
  for (const m of info) {
    const missing = [...used].filter(id => !m.ranges.some(p => p.id === id && p.max > p.min))
    if (missing.length) report.alerts.push({ model: m.name, missingOrFixed: missing })
  }
  for (const [segment, key] of scope.entries()) {
    if (segment) await loadScene()
    const dir = resolve(out, key)
    mkdirSync(dir)
    const still = key === 'poses'
    const frames = []
    const picks = still ? commands[key].map(([id]) => id) : (key === 'stop' ?
      [0, 6, 15, 19, 23, 33, 38, 39, 43, 55, 80, 120] :
      key === 'turn' ? [0, 15, 26, 30, 34, 45, 60, 75, 86, 90, 94, 120] :
        [0, 1, 2, 3, 4, 6, 15, 20, 30, 45, 60, 90, 114, 117, 119, 120]).map(i => String(i).padStart(3, '0'))
    for (const [label, input] of commands[key]) {
      const amount = key === 'eyes' ? input.ParamEyeLOpen : key === 'mouth' ? input.ParamMouthOpenY : null
      const caption = amount === null ? label : label + '  ' + (100 * amount).toFixed(1) + '%'
      const { image, stats } = await page.evaluate(arg => window.capture(arg), {
        input, reset: still || !frames.length, full: key === 'stop', still, label: caption,
        tile: picks.indexOf(label), count: picks.length,
      })
      if (errors.length) throw Error(errors.join('\n'))
      const file = label + (still ? '.png' : '.jpg')
      writeFileSync(resolve(dir, file), Buffer.from(image, 'base64'))
      frames.push({ file, input, stats })
    }
    writeFileSync(resolve(out, key + '.jpg'), Buffer.from(await page.evaluate(() => window.overview()), 'base64'))
    report.clips[key] = { frames }
    for (const { name } of info) {
      const clamped = new Set()
      for (const { input, stats } of frames) {
        for (const [id, value] of Object.entries(stats[name].applied)) {
          if (Math.abs(value - input[id]) > 1e-5) clamped.add(id)
        }
      }
      if (clamped.size) report.alerts.push({ model: name, clip: key, clamped: [...clamped] })
    }
    if (!still) {
      for (const { name } of info) {
        const peaks = frames.slice(1).sort((a, b) => b.stats[name].changed - a.stats[name].changed)
        if (!peaks[0].stats[name].changed) report.alerts.push({ model: name, noMotion: key })
        report.clips[key][name + 'LargestSteps'] = peaks.slice(0, 3).map(f => f.file)
      }
    }
    console.log(key, frames.length)
  }
  writeFileSync(resolve(out, 'replay.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(report.status, report.alerts)
} finally {
  await browser.close()
}
