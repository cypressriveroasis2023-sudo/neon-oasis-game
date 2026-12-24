/*
 * Private hourly Vision review, functions.exec V8 only. Load this exact reviewed
 * source from a pinned repository revision. Never evaluate email, SQL replies,
 * case files or generated text. No approval, sending or camera operation here.
 *
 * const b = eval(load("bridge"))(job, revision)  // repeat in each cell
 * const entries = await b.gather()              // current review only
 * Run vision_verify.py with b.root/{media,entries.json,check.json}. Inspect
 * footage, clocks and samples. Delivery alone is never a visual review.
 * Write media/manifest.json under b.root per vision_render.py. Include all
 * report.{summary,monitoring,customer,coverage,response,findings,confirmed,
 * possible,questions} and events[].frame (reviewed sample UUID).
 * Use <entry>.mp4, <frame>.jpg or, only after verified vision_repair.py,
 * <entry>.repaired.mp4 with originalSHA256. Supply sha256 for each source.
 * Render to b.root/out. Review the PDF, stills, playback, skips and timeline.
 * const draft = await b.bundle(other, missing)  // other = [{id,frame,caption}]
 * store("draft", draft)  // missing explains omissions. Inspect before finish.
 * await b.finish(load("draft"))  // ready for owner review only
 * Stop on stale data. Keep local files and tool state private and temporary.
 */
((job, revision) => {
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const isId = x => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
  const hash = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
  const base64 = s => typeof s === 'string' && s.length % 4 === 0 && /^[a-zA-Z0-9+/]+={0,2}$/.test(s)
  check(isId(job) && Number.isInteger(revision) && revision > 0 && revision <= 2147483647, 'Invalid revision')
  const root = `.vision-${job}-${revision}`, media = root + '/media', out = root + '/out'
  const args = `'${job}'::uuid,${revision}`
  const active = call => `select case when app_private.investigator('read',${args})->>'phase'='review'
    then ${call} else '{"stale":true}'::jsonb end as v`

  async function sql(query) {
    const r = await tools.mcp__codex_apps__supabase_execute_sql({project_id:'goqrnolcvqnirjmzaeyk', query})
      .catch(() => { throw Error('Private transfer failed') })
    let s = r.content?.[0]?.text
    try { s = JSON.parse(s).result || s } catch {}
    const body = s?.match(/^\s*<(untrusted-data-[a-zA-Z0-9-]+)>\s*(\[[\s\S]*?\])\s*<\/\1>/m)
    let v
    try { v = JSON.parse(body[2])[0].v } catch {}
    check(!r.isError && v, 'Private transfer failed')
    check(!v.stale, 'Stale review')
    return v
  }
  async function shell(cmd) {
    const r = await tools.exec_command({cmd:'set -eu -o pipefail; umask 077; ' + cmd, max_output_tokens:1700000})
    check(r.exit_code === 0, 'Local file check failed')
    return r.output
  }
  const safe = p => `test ! -L ${p} && test -f ${p} || exit 1; `
  const put = (p, s) => tools.apply_patch(`*** Begin Patch\n*** Add File: ${p}\n+${s}\n*** End Patch`)
  async function evidence() {
    const rows = []
    for (;;) {
      const page = await sql(`select app_private.investigator('evidence',${args},'{"offset":${rows.length}}') as v`)
      check(Array.isArray(page) && page.length <= 30, 'Invalid page')
      rows.push(...page)
      if (page.length < 30) break
    }
    const seen = new Set()
    for (const row of rows) {
      for (const x of [row, ...row.samples]) {
        check(isId(x.id) && !seen.has(x.id), 'Invalid evidence ID')
        seen.add(x.id)
      }
      check(!row.video || hash(row.sha256), 'Missing recording digest')
    }
    return rows
  }

  // The audit counts complete sample delivery through the existing frame action.
  async function frame(uuid) {
    const part = pos => `app_private.investigator('frame',${args},jsonb_build_object('id','${uuid}','offset',${pos}))`
    const next = "i+length(f->>'data')"
    const r = await sql(`with recursive chunks(i,f) as (
      select 0,${part(0)} union all select ${next},${part(next)} from chunks
      where length(f->>'data')>0 and ${next}<(f->>'length')::int and i<3000000)
      select jsonb_build_object('length',max((f->>'length')::int),
        'data',string_agg(f->>'data','' order by i),'stale',bool_or(f?'stale')) as v from chunks`)
    check(base64(r.data) && r.data.startsWith('/9j/') && r.data.length === r.length, 'Incomplete picture')
    return r.data
  }
  async function stage(entry, sample) {
    const dest = media + '/' + (sample ? sample.id + '.jpg' : entry.id + '.mp4')
    const tmp = dest + '.part', data = tmp + '.txt'
    await shell(`rm -f ${tmp} ${data}`)
    let pos = 0, size
    do {
      const r = sample ? {data:await frame(sample.id)} :
        await sql(active(`app_private.vision_read(${args},'${entry.id}',null,${pos})`))
      check(base64(r.data), 'Invalid media')
      const n = r.data.length / 4 * 3 - (r.data.match(/=+$/)?.[0].length || 0)
      size ??= sample ? n : r.bytes
      check(Number.isInteger(size) && size <= 125829120 && n > 0 &&
        (sample || (r.position === pos && r.bytes === size && n === Math.min(3145728, size-pos))), 'Incomplete media')
      await put(data, r.data)
      await shell(safe(data) + `base64 -d ${data} >> ${tmp}; rm ${data}`)
      pos += n
    } while (pos < size)
    await shell(safe(tmp) + `test $(stat -c %s ${tmp}) = ${size}; ` +
      (sample ? '' : `echo '${entry.sha256}  ${tmp}' | sha256sum -c -; `) + `mv -fT ${tmp} ${dest}`)
  }
  async function gather() {
    const rows = await evidence()
    for (const dir of [root, media])
      await shell(`test ! -L ${dir}; mkdir -p ${dir}; chmod 700 ${dir}`)
    for (const e of rows) {
      // Only already stored views of this one recording can overlap.
      const queue = e.video ? [null, ...e.samples] : [...e.samples]
      while (queue.length) await Promise.all(queue.splice(0, 3).map(sample => stage(e, sample)))
    }
    await shell(`rm -f ${root}/entries.json`)
    await put(root + '/entries.json', JSON.stringify(rows))
    await shell(safe(root + '/entries.json') + `test -s ${root}/entries.json`)
    return rows
  }

  async function upload(path, name, meta) {
    const width = 750000
    const [bytes, digest] = (await shell(safe(path) + `stat -c %s ${path}; sha256sum ${path}`)).split(/\s+/)
    const size = Number(bytes)
    check(size > 0 && size <= 33554432 && hash(digest) && digest === meta.sha256 &&
      (meta.bytes === undefined || meta.bytes === size), 'Changed or oversized output')
    for (let pos = 0, part = 0; pos < size; pos += width, part++) {
      const data = await shell(`dd if=${path} bs=${width} skip=${part} count=1 status=none | base64 -w0`)
      check(base64(data) && data.length === Math.ceil(Math.min(width, size-pos)/3)*4, 'Incomplete upload part')
      const last = pos + width >= size
      const r = await sql(active(`app_private.vision_write(${args},'${name}',${part},'${data}'${last ? ",'"+digest+"'" : ''})`))
      if (!last) check(r.saved === part, 'Unconfirmed upload part')
      else {
        check(r.sha256 === digest && r.bytes === size &&
          r.path === `${job}/vision/${revision}/${digest}.${name.split('.')[1]}`, 'Upload verification failed')
        return r.path
      }
    }
  }

  async function bundle(other = [], missing = '') {
    store(root, null)
    for (const dir of [root, media, out]) await shell(`test ! -L ${dir}; test -d ${dir}`)
    const read = async p => JSON.parse(await shell(safe(p) + 'cat ' + p))
    const m = await read(media + '/manifest.json'), r = await read(out + '/result.json')
    await shell(`test ! ${media}/manifest.json -nt ${out}/result.json`)
    for (const k of ['summary','monitoring','customer','coverage','response','findings','confirmed','possible','questions']) {
      const field = m.report?.[k]
      check(typeof field === 'string' && field.trim().length >= 3 && field.trim().length <= 10000, 'Check report ' + k)
    }
    const available = new Map((await evidence()).map(e => [e.id, e]))
    check(m.case === job && r.case === job && m.events.length > 0 && m.events.length <= 48 &&
      m.events.length === r.events.length && r.timelineVersion === 2 &&
      r.clips === r.events.filter(e => e.previewStart != null).length &&
      r.duration === (r.clips ? (r.events.length + 2)*5 : 0) &&
      r.events.every((e,i) => r.clips
        ? (e.previewStart != null ? e.videoOffset === (i + 2)*5 && e.cardOffset == null
          : e.cardOffset === (i + 2)*5 && e.videoOffset == null)
        : e.videoOffset == null && e.cardOffset == null), 'Mismatched render')
    const observations = other.map(({id, frame, caption}) => ({id, frame, caption, key:false}))
    const copies = new Map()
    for (const e of m.events) {
      const original = available.get(e.id), view = r.events.find(v => v.id === e.id)
      check(view && original && isId(e.frame) && hash(e.sha256) && view.verified === Boolean(e.clock), 'Unknown highlight')
      if (e.file === e.id + '.repaired.mp4') {
        check(original.video && e.originalSHA256 === original.sha256 && e.sha256 !== e.originalSHA256, 'Invalid copy')
        copies.set(e.id, e)
      } else check((e.file === e.frame + '.jpg' && view.previewStart == null) || (original.video && e.file === e.id + '.mp4' &&
        e.sha256 === original.sha256), 'Invalid source')
      const source = media + '/' + e.file
      await shell(safe(source) + `echo '${e.sha256}  ${source}' | sha256sum -c -`)
      const {id, frame, caption, headline, event, clock} = e
      observations.push({id, frame, caption, headline, event, clock, key:true,
        offset:view.offset ?? e.offset, previewStart:view.previewStart})
    }
    for (const o of observations) {
      check(isId(o.id) && isId(o.frame) && available.get(o.id)?.samples.some(s => s.id === o.frame), 'Unrelated sample')
      available.delete(o.id)
    }
    check(!available.size || missing.trim().length >= 8, 'Explain unreviewed evidence')
    const send = name => upload(out + '/' + name, name, r.files[name])
    const files = {pdf:await send('report.pdf')}
    if (r.clips) files.video = await send('video.mp4')
    for (const o of observations.filter(o => o.key)) {
      o.posterPath = await send(o.id + '.jpg')
      const copy = copies.get(o.id)
      if (copy) {
        o.playbackPath = await upload(media + '/' + copy.file, 'video.mp4', copy)
        o.playbackSeconds = r.events.find(v => v.id === o.id).seconds
      }
    }
    const draft = {shortSite:m.shortSite, report:m.report, files, clips:r.clips, observations, missing}
    store(root, JSON.stringify(draft))
    return draft
  }

  async function finish(draft) {
    const s = JSON.stringify(draft)
    check(s && s === load(root), 'Use this revision’s unchanged reviewed bundle')
    const hex = unescape(encodeURIComponent(s)).split('').map(c => c.charCodeAt(0).toString(16).padStart(2,'0')).join('')
    return sql(active(`app_private.vision_finish(${args},convert_from(decode('${hex}','hex'),'UTF8')::jsonb)`))
  }
  return {root, gather, bundle, finish}
})
