import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { link, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

const root = '/var/lib/rerun-files'
const privateBuckets = new Set(['agent-archives', 'agent-shares', 'foreman-files', 'published'])
const publicBuckets = new Set([
  'banner-illustrations', 'blob-illustrations', 'changelog-images', 'coworker-images',
  'expert-photos', 'landing-media', 'organization-fonts', 'organization-icons',
  'service-icons', 'template-media', 'user-avatars', 'workspace-logos'
])

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function equal(left, right) {
  if (typeof left !== 'string' || !right) return false
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function send(res, value) {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(value))
}

function validName(name) {
  if (typeof name !== 'string' || Buffer.byteLength(name) > 1024 ||
      name.split('/').some(part => !part || part === '.' || part === '..') ||
      /[\\\x00-\x1f]/.test(name)) fail(400, 'Invalid object name')
  return name
}

// Keep metadata and bytes in one atomic file. User paths never become filesystem paths.
function objectPath(bucket, name) {
  const digest = createHash('sha256').update(validName(name)).digest('hex')
  return root + '/' + bucket + '/' + digest
}

async function metadata(file) {
  const length = Buffer.alloc(4)
  await file.read(length, 0, 4, 0)
  const size = length.readUInt32BE()
  if (size > 16384) fail(500, 'Invalid object metadata')
  const header = Buffer.alloc(size)
  await file.read(header, 0, size, 4)
  return { ...JSON.parse(header.toString()), start: size + 4 }
}

async function remove(path) {
  try { await unlink(path) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}

async function save(req, bucket, name, path) {
  let type = req.headers['content-type'] || 'application/octet-stream'
  let cache = req.headers['cache-control'] || 'max-age=3600'
  let data = req
  if (type.startsWith('multipart/form-data')) {
    const request = new Request('http://localhost', { method: 'POST', headers: req.headers, body: req, duplex: 'half' })
    const form = await request.formData()
    const blob = form.get('')
    if (!blob?.stream) fail(400, 'Missing file')
    data = blob.stream()
    type = blob.type || 'application/octet-stream'
    if (/^\d+$/.test(form.get('cacheControl'))) cache = 'max-age=' + form.get('cacheControl')
  }
  if (bucket === 'organization-fonts' && type !== 'font/woff2') fail(415, 'Expected WOFF2')
  const id = randomUUID()
  const header = Buffer.from(JSON.stringify({ name, id, type, cache, created_at: new Date().toISOString() }))
  if (header.length > 16384) fail(400, 'Metadata too large')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(header.length)
  const temp = root + '/.upload-' + id
  const file = await open(temp, 'wx', 0o600)
  try {
    await file.writeFile(Buffer.concat([length, header]))
    for await (const chunk of data) await file.writeFile(chunk)
    await file.sync()
    if (req.method === 'PUT' || req.headers['x-upsert'] === 'true') await rename(temp, path)
    else await link(temp, path)
  } finally {
    await file.close()
    await remove(temp)
  }
  return { Key: bucket + '/' + name, Id: id }
}

async function list(bucket, options) {
  const prefix = options.prefix ? options.prefix.replace(/\/$/, '') + '/' : ''
  const rows = new Map()
  for (const digest of await readdir(root + '/' + bucket)) {
    let file
    try {
      file = await open(root + '/' + bucket + '/' + digest)
      const item = await metadata(file)
      if (!item.name.startsWith(prefix)) continue
      const [name, child] = item.name.slice(prefix.length).split('/')
      const size = (await file.stat()).size - item.start
      rows.set(name, child ? { name, id: null, metadata: null } : {
        name, id: item.id, created_at: item.created_at, updated_at: item.created_at,
        metadata: { size, mimetype: item.type }
      })
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    } finally { await file?.close() }
  }
  const offset = options.offset ?? 0
  const direction = options.sortBy?.order === 'desc' ? -1 : 1
  return [...rows.values()].sort((a, b) => direction * a.name.localeCompare(b.name))
    .slice(offset, offset + (options.limit ?? 100))
}

async function download(req, res, path, isPublic) {
  const file = await open(path)
  try {
    const item = await metadata(file)
    const size = (await file.stat()).size - item.start
    res.setHeader('Content-Type', item.type)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
    res.setHeader('Cache-Control', isPublic ? item.cache : 'private, no-store')
    res.setHeader('ETag', '"' + item.id + '"')
    res.setHeader('Accept-Ranges', 'bytes')
    if (req.headers['if-none-match'] === res.getHeader('ETag')) {
      res.writeHead(304)
      return res.end()
    }
    let start = 0, end = size - 1
    if (req.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
      if (range && range[1]) {
        start = Number(range[1])
        if (range[2]) end = Math.min(end, Number(range[2]))
      } else if (range && range[2]) start = Math.max(0, size - Number(range[2]))
      else start = size
      if (start > end) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size })
        return res.end()
      }
      res.statusCode = 206
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    }
    res.setHeader('Content-Length', end - start + 1)
    if (req.method === 'HEAD' || !size) return res.end()
    await pipeline(file.createReadStream({ start: item.start + start, end: item.start + end }), res)
  } finally { await file.close() }
}

async function json(req) {
  const parts = []
  let bytes = 0
  for await (const part of req) {
    bytes += part.length
    if (bytes > 1048576) fail(413, 'Request too large')
    parts.push(part)
  }
  try { return JSON.parse(Buffer.concat(parts).toString()) }
  catch { fail(400, 'Invalid JSON') }
}

export function storageHandler({ serviceToken, signingKey }) {
  if (!serviceToken || !signingKey) throw Error('Missing private storage configuration')
  const signature = (path, expiry) => createHmac('sha256', signingKey)
    .update(path + '\n' + expiry).digest('base64url')
  return async function storage(req, res) {
    const url = new URL(req.url, 'http://workspace')
    const parts = url.pathname.slice('/storage/v1/'.length).split('/').map(decodeURIComponent)
    let mode = parts.shift()
    if (mode === 'object' && ['public', 'authenticated', 'sign', 'list'].includes(parts[0])) mode += '/' + parts.shift()
    const read = ['GET', 'HEAD'].includes(req.method)
    const publicRead = read && mode === 'object/public'
    const signedRead = read && mode === 'object/sign'
    if (!publicRead && !signedRead && !equal(req.headers.authorization, 'Bearer ' + serviceToken)) fail(403, 'Forbidden')
    const body = mode === 'bucket' && req.method === 'POST' ? await json(req) : null
    const bucket = body?.id ?? body?.name ?? parts.shift()
    const visible = publicBuckets.has(bucket)
    if (!visible && !privateBuckets.has(bucket)) fail(404, 'Unknown bucket')
    if (publicRead && !visible) fail(403, 'Private bucket')
    if (mode === 'bucket' && ['GET', 'POST', 'PUT'].includes(req.method)) {
      const settings = req.method === 'PUT' ? await json(req) : body
      if (settings?.public !== undefined && settings.public !== visible) fail(400, 'Fixed bucket visibility')
      return send(res, { id: bucket, name: bucket, public: visible })
    }
    try {
      if (!read) await mkdir(root + '/' + bucket, { recursive: true })
      if (mode === 'object/list' && req.method === 'POST') return send(res, await list(bucket, await json(req)))
      const name = parts.join('/')
      if (mode === 'object' && req.method === 'DELETE') {
        const names = name ? [name] : (await json(req)).prefixes
        if (!Array.isArray(names)) fail(400, 'Expected file names')
        const paths = names.map(key => objectPath(bucket, key))
        for (const path of paths) await remove(path)
        return send(res, names.map(key => ({ name: key })))
      }
      if (mode === 'object/sign' && req.method === 'POST') {
        const { expiresIn, paths } = await json(req)
        if (!Number.isSafeInteger(expiresIn) || expiresIn <= 0) fail(400, 'Invalid expiry')
        const expiry = Math.floor(Date.now() / 1000) + expiresIn
        const sign = key => {
          const token = signature(objectPath(bucket, key), expiry)
          const encoded = key.split('/').map(encodeURIComponent).join('/')
          return { path: key, signedURL: '/object/sign/' + bucket + '/' + encoded + '?token=' + expiry + '.' + token }
        }
        return send(res, name ? sign(name) : paths.map(sign))
      }
      const path = objectPath(bucket, name)
      if (signedRead) {
        const [expiry, token] = (url.searchParams.get('token') || '').split('.')
        if (!/^\d+$/.test(expiry) || Number(expiry) <= Date.now() / 1000 ||
            !equal(token, signature(path, expiry))) fail(403, 'Invalid or expired signature')
      }
      if (read && ['object', 'object/public', 'object/authenticated', 'object/sign'].includes(mode))
        return await download(req, res, path, publicRead)
      if (mode === 'object' && ['POST', 'PUT'].includes(req.method))
        return send(res, await save(req, bucket, name, path))
      fail(405, 'Unsupported storage operation')
    } catch (error) {
      if (error.code === 'ENOENT') fail(404, 'Object not found')
      if (error.code === 'EEXIST') fail(409, 'Object already exists')
      throw error
    }
  }
}
