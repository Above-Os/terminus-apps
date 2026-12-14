import { onShutdown } from './shutdown.mjs'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const modelsPath = '/api/llm/models'
const chatPath = '/api/llm/chat/completions'
const model = 'default-chat'
const router = new URL('/v1/chat/completions', process.env.OLARES_ROUTER_URL)

function error(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { message } }))
}

const server = createServer(async (req, res) => {
  const cancel = new AbortController()
  res.on('close', () => cancel.abort())
  try {
    const list = req.url === modelsPath && req.method === 'GET'
    if (!list && (req.url !== chatPath || req.method !== 'POST')) return error(res, 404, 'Unknown model endpoint')
    if (!req.headers.authorization) return error(res, 401, 'Missing engine token')
    // Rerun validates the engine against its workspace before any model call.
    const auth = await fetch('http://127.0.0.1:3000' + modelsPath, {
      headers: { authorization: req.headers.authorization }, redirect: 'error', signal: cancel.signal
    })
    if (!auth.ok) {
      await auth.body?.cancel()
      return error(res, auth.status, 'Rerun could not authorize this engine')
    }
    const { models } = await auth.json()
    if (list) {
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ models: Object.fromEntries(Object.keys(models).map(alias => [alias, model])) }))
    }
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 64 * 1024 * 1024) return error(res, 413, 'Chat request too large')
      chunks.push(chunk)
    }
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { return error(res, 400, 'Invalid JSON') }
    if (!Array.isArray(body?.messages)) return error(res, 400, 'Expected chat messages')
    // Only Olares supplies the caller identity. Keep engine credentials inside Rerun.
    const upstream = await fetch(router, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, model }), redirect: 'error', signal: cancel.signal
    })
    res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json' })
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res)
    else res.end()
  } catch (cause) {
    if (cancel.signal.aborted) return
    console.error('Rerun model request failed', cause.cause?.code || cause.name)
    if (res.headersSent) res.destroy()
    else error(res, 502, 'Rerun could not reach its engine authorization service or Olares Router')
  }
})
onShutdown(server)
server.listen(3103, '127.0.0.1')
