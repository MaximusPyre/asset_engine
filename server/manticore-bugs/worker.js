/**
 * Manticore Bugs — Cloudflare Worker.
 *
 * In-app bug tickets (screenshots in R2) + agent claim/resolve for Cursor automations.
 *
 * App (X-MAE-App: APP_KEY):
 *   POST /api/tickets              create ticket (+ optional screenshot base64)
 *
 * Agent (Authorization: Bearer AGENT_SECRET):
 *   GET  /api/tickets?status=open
 *   GET  /api/tickets/:id
 *   GET  /api/tickets/:id/screenshot
 *   POST /api/tickets/:id/claim    { agent?: string }
 *   POST /api/tickets/:id/resolve  { notes?, prUrl?, status?: 'fixed'|'closed'|'wontfix' }
 *   POST /api/tickets/:id/log      { message }
 *
 * Secrets: APP_KEY, AGENT_SECRET
 * Bindings: DB (D1), SHOTS (R2)
 * Optional var: CURSOR_WEBHOOK_URL — POST on new ticket (fire-and-forget)
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-MAE-App',
}

const MAX_SHOT_BYTES = 4 * 1024 * 1024
const STATUSES = new Set(['open', 'claimed', 'fixed', 'closed', 'wontfix'])

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

function uid() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function nowIso() {
  return new Date().toISOString()
}

function appAuthed(request, env) {
  const key = request.headers.get('X-MAE-App') ?? ''
  return Boolean(env.APP_KEY) && key === env.APP_KEY
}

function agentAuthed(request, env) {
  const h = request.headers.get('Authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return Boolean(env.AGENT_SECRET) && m && m[1].trim() === env.AGENT_SECRET
}

function parseDataUrl(dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl.trim())
  if (!m) return null
  const mime = m[1].toLowerCase()
  const b64 = m[2]
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  return { mime, bytes: bin }
}

async function notifyCursor(env, ticket) {
  const url = env.CURSOR_WEBHOOK_URL
  if (!url) return
  try {
    const headers = { 'Content-Type': 'application/json' }
    // Cursor Automations "Copy auth header" — usually "Bearer …" or the full header value
    const auth = env.CURSOR_WEBHOOK_AUTH
    if (auth) {
      headers.Authorization = /^Bearer\s+/i.test(auth) ? auth : `Bearer ${auth}`
    }
    await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        event: 'ticket.created',
        ticket: {
          id: ticket.id,
          title: ticket.title,
          body: String(ticket.body ?? '').slice(0, 2000),
          status: ticket.status,
          appVersion: ticket.app_version,
          platform: ticket.platform,
          route: ticket.route,
          hasScreenshot: Boolean(ticket.screenshot_key),
          createdAt: ticket.created_at,
        },
      }),
    })
  } catch {
    // ignore webhook failures — ticket is still stored
  }
}

function rowToTicket(row) {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    title: row.title,
    body: row.body,
    appVersion: row.app_version,
    platform: row.platform,
    route: row.route,
    deviceLabel: row.device_label,
    hasScreenshot: Boolean(row.screenshot_key),
    reporterEmail: row.reporter_email,
    claimedBy: row.claimed_by,
    claimedAt: row.claimed_at,
    resolveNotes: row.resolve_notes,
    prUrl: row.pr_url,
    agentLog: row.agent_log,
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS })
    }

    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'

    try {
      if (path === '/' && request.method === 'GET') {
        return json({ service: 'manticore-bugs', ok: true })
      }

      if (path === '/api/tickets' && request.method === 'POST') {
        if (!appAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
        const body = await request.json().catch(() => ({}))
        const title = String(body.title ?? '').trim().slice(0, 160)
        const text = String(body.body ?? '').trim().slice(0, 8000)
        if (!title || !text) return json({ error: 'title_and_body_required' }, 400)

        const id = uid()
        const created = nowIso()
        let screenshotKey = null

        if (typeof body.screenshotDataUrl === 'string' && body.screenshotDataUrl) {
          const parsed = parseDataUrl(body.screenshotDataUrl)
          if (!parsed) return json({ error: 'invalid_screenshot' }, 400)
          if (parsed.bytes.byteLength > MAX_SHOT_BYTES) {
            return json({ error: 'screenshot_too_large' }, 413)
          }
          const ext = parsed.mime.includes('png')
            ? 'png'
            : parsed.mime.includes('webp')
              ? 'webp'
              : 'jpg'
          screenshotKey = `tickets/${id}.${ext}`
          await env.SHOTS.put(screenshotKey, parsed.bytes, {
            httpMetadata: { contentType: parsed.mime },
          })
        }

        await env.DB.prepare(
          `INSERT INTO tickets (
             id, created_at, updated_at, status, title, body,
             app_version, platform, route, device_label, screenshot_key, reporter_email
           ) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            id,
            created,
            created,
            title,
            text,
            body.appVersion ? String(body.appVersion).slice(0, 40) : null,
            body.platform ? String(body.platform).slice(0, 40) : null,
            body.route ? String(body.route).slice(0, 200) : null,
            body.deviceLabel ? String(body.deviceLabel).slice(0, 80) : null,
            screenshotKey,
            body.reporterEmail ? String(body.reporterEmail).slice(0, 120) : null,
          )
          .run()

        const ticket = {
          id,
          created_at: created,
          updated_at: created,
          status: 'open',
          title,
          body: text,
          app_version: body.appVersion ?? null,
          platform: body.platform ?? null,
          route: body.route ?? null,
          device_label: body.deviceLabel ?? null,
          screenshot_key: screenshotKey,
          reporter_email: body.reporterEmail ?? null,
          claimed_by: null,
          claimed_at: null,
          resolve_notes: null,
          pr_url: null,
          agent_log: null,
        }
        void notifyCursor(env, ticket)
        return json({ ok: true, ticket: rowToTicket(ticket) }, 201)
      }

      if (path === '/api/tickets' && request.method === 'GET') {
        if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
        const status = url.searchParams.get('status') || 'open'
        if (!STATUSES.has(status) && status !== 'all') {
          return json({ error: 'invalid_status' }, 400)
        }
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)))
        const rows =
          status === 'all'
            ? await env.DB.prepare(
                `SELECT * FROM tickets ORDER BY created_at DESC LIMIT ?`,
              )
                .bind(limit)
                .all()
            : await env.DB.prepare(
                `SELECT * FROM tickets WHERE status = ? ORDER BY created_at DESC LIMIT ?`,
              )
                .bind(status, limit)
                .all()
        return json({ tickets: (rows.results ?? []).map(rowToTicket) })
      }

      const ticketMatch = /^\/api\/tickets\/([a-f0-9]{32})(?:\/(screenshot|claim|resolve|log))?$/.exec(
        path,
      )
      if (ticketMatch) {
        const id = ticketMatch[1]
        const action = ticketMatch[2] ?? null

        if (request.method === 'GET' && !action) {
          if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
          const row = await env.DB.prepare(`SELECT * FROM tickets WHERE id = ?`).bind(id).first()
          if (!row) return json({ error: 'not_found' }, 404)
          return json({ ticket: rowToTicket(row) })
        }

        if (request.method === 'GET' && action === 'screenshot') {
          if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
          const row = await env.DB.prepare(
            `SELECT screenshot_key FROM tickets WHERE id = ?`,
          )
            .bind(id)
            .first()
          if (!row?.screenshot_key) return json({ error: 'no_screenshot' }, 404)
          const obj = await env.SHOTS.get(row.screenshot_key)
          if (!obj) return json({ error: 'missing_object' }, 404)
          const headers = new Headers(CORS)
          headers.set(
            'Content-Type',
            obj.httpMetadata?.contentType || 'application/octet-stream',
          )
          headers.set('Cache-Control', 'private, max-age=300')
          return new Response(obj.body, { status: 200, headers })
        }

        if (request.method === 'POST' && action === 'claim') {
          if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
          const body = await request.json().catch(() => ({}))
          const agent = String(body.agent ?? 'cursor-agent').slice(0, 80)
          const updated = nowIso()
          const res = await env.DB.prepare(
            `UPDATE tickets
             SET status = 'claimed', claimed_by = ?, claimed_at = ?, updated_at = ?
             WHERE id = ? AND status = 'open'`,
          )
            .bind(agent, updated, updated, id)
            .run()
          if (!res.meta?.changes) {
            const row = await env.DB.prepare(`SELECT * FROM tickets WHERE id = ?`).bind(id).first()
            if (!row) return json({ error: 'not_found' }, 404)
            return json({ error: 'not_open', ticket: rowToTicket(row) }, 409)
          }
          const row = await env.DB.prepare(`SELECT * FROM tickets WHERE id = ?`).bind(id).first()
          return json({ ok: true, ticket: rowToTicket(row) })
        }

        if (request.method === 'POST' && action === 'resolve') {
          if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
          const body = await request.json().catch(() => ({}))
          const status = String(body.status ?? 'fixed')
          if (!['fixed', 'closed', 'wontfix'].includes(status)) {
            return json({ error: 'invalid_status' }, 400)
          }
          const updated = nowIso()
          await env.DB.prepare(
            `UPDATE tickets
             SET status = ?, resolve_notes = ?, pr_url = ?, updated_at = ?
             WHERE id = ?`,
          )
            .bind(
              status,
              body.notes ? String(body.notes).slice(0, 4000) : null,
              body.prUrl ? String(body.prUrl).slice(0, 400) : null,
              updated,
              id,
            )
            .run()
          const row = await env.DB.prepare(`SELECT * FROM tickets WHERE id = ?`).bind(id).first()
          if (!row) return json({ error: 'not_found' }, 404)
          return json({ ok: true, ticket: rowToTicket(row) })
        }

        if (request.method === 'POST' && action === 'log') {
          if (!agentAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
          const body = await request.json().catch(() => ({}))
          const message = String(body.message ?? '').trim().slice(0, 2000)
          if (!message) return json({ error: 'message_required' }, 400)
          const row = await env.DB.prepare(`SELECT agent_log FROM tickets WHERE id = ?`)
            .bind(id)
            .first()
          if (!row) return json({ error: 'not_found' }, 404)
          const line = `[${nowIso()}] ${message}`
          const next = row.agent_log ? `${row.agent_log}\n${line}` : line
          await env.DB.prepare(
            `UPDATE tickets SET agent_log = ?, updated_at = ? WHERE id = ?`,
          )
            .bind(next.slice(-12000), nowIso(), id)
            .run()
          return json({ ok: true })
        }
      }

      return json({ error: 'not_found' }, 404)
    } catch (err) {
      return json(
        { error: 'server_error', detail: err instanceof Error ? err.message : String(err) },
        500,
      )
    }
  },
}
