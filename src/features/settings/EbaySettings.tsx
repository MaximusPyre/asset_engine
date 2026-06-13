import { useCallback, useEffect, useState } from 'react'
import { Card } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { Button } from '@/components/ui/Button'
import {
  clearEbayConnection,
  getEbayConnection,
  isEbayConnected,
  isEbayReadyToList,
  saveEbayConnection,
  type EbayConnection,
} from '@/features/resell/ebayAccount'
import { DEFAULT_EBAY_CATEGORY_ID } from '@/features/resell/ebayPolicies'
import {
  EbayError,
  getEbayConfig,
  startEbayConnect,
  syncEbayListingDefaults,
} from '@/features/resell/ebayApi'

const CONDITIONS = [
  { id: 'NEW', label: 'New' },
  { id: 'LIKE_NEW', label: 'Like new' },
  { id: 'USED_EXCELLENT', label: 'Used — excellent' },
  { id: 'USED_VERY_GOOD', label: 'Used — very good' },
  { id: 'USED_GOOD', label: 'Used — good' },
  { id: 'USED_ACCEPTABLE', label: 'Used — acceptable' },
]

function PolicySelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: string; name: string }[]
  value: string
  onChange: (id: string) => void
}) {
  if (!options.length) {
    return (
      <p className="text-xs text-slate-500">
        {label}: none yet — we will create a safe default on first list.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-xl border border-border bg-white px-3 py-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  )
}

/**
 * Settings → eBay: OAuth connect + auto-loaded business policy pickers.
 */
export function EbaySettings() {
  const [open, setOpen] = useState(false)
  const [conn, setConn] = useState<EbayConnection | null>(() => getEbayConnection())
  const [cloudOk, setCloudOk] = useState<boolean | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const refresh = () => setConn(getEbayConnection())

  const syncPolicies = useCallback(async (silent = false) => {
    const current = getEbayConnection()
    if (!current?.refreshToken) return
    setSyncing(true)
    if (!silent) setErr(null)
    try {
      const next = await syncEbayListingDefaults(current)
      setConn(next)
      if (!silent) {
        setSavedMsg('✓ eBay policies loaded — ready to list.')
        setTimeout(() => setSavedMsg(null), 2500)
      }
    } catch (e) {
      if (!silent) {
        setErr(e instanceof EbayError ? e.message : 'Could not load eBay policies.')
      }
    } finally {
      setSyncing(false)
    }
  }, [])

  useEffect(() => {
    void getEbayConfig()
      .then((c) => setCloudOk(c.configured))
      .catch(() => setCloudOk(false))
    const onConnected = () => {
      refresh()
      void syncPolicies(true)
      setOpen(true)
    }
    window.addEventListener('manticore:ebay-connected', onConnected)
    return () => window.removeEventListener('manticore:ebay-connected', onConnected)
  }, [syncPolicies])

  useEffect(() => {
    if (conn?.refreshToken && !isEbayReadyToList(conn)) {
      void syncPolicies(true)
    }
  }, [conn?.refreshToken, syncPolicies])

  const save = () => {
    if (conn) saveEbayConnection(conn)
    setSavedMsg('✓ eBay settings saved.')
    setTimeout(() => setSavedMsg(null), 2500)
  }

  const connect = async () => {
    setConnecting(true)
    setErr(null)
    try {
      await startEbayConnect()
      setSavedMsg('Finish signing in to eBay in your browser, then return here.')
    } catch (e) {
      setErr(e instanceof EbayError ? e.message : 'Could not start eBay sign-in.')
    } finally {
      setConnecting(false)
    }
  }

  const connected = isEbayConnected(conn)
  const ready = isEbayReadyToList(conn)
  const catalog = conn?.policyCatalog

  const setPolicy = (key: 'fulfillmentPolicyId' | 'paymentPolicyId' | 'returnPolicyId', id: string) => {
    if (!conn) return
    setConn({
      ...conn,
      policies: {
        fulfillmentPolicyId: conn.policies?.fulfillmentPolicyId ?? '',
        paymentPolicyId: conn.policies?.paymentPolicyId ?? '',
        returnPolicyId: conn.policies?.returnPolicyId ?? '',
        [key]: id,
      },
    })
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">eBay</h2>
      <Card className="flex flex-col gap-3 p-4">
        <p className="text-sm leading-relaxed text-slate-600">
          Connect once — we pull your eBay business policies automatically (or create safe
          defaults: standard shipping, immediate pay, 30-day returns). Pick different ones below if
          you have multiple.
        </p>

        {cloudOk === false && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Manticore Cloud is not configured for eBay yet — see OPERATOR-TODO.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`rounded-full px-2.5 py-1 font-semibold ${connected ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
          >
            {connected ? `Connected${conn?.username ? `: ${conn.username}` : ''}` : 'Not connected'}
          </span>
          {syncing && (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">
              Syncing policies…
            </span>
          )}
          {ready && !syncing && (
            <span className="rounded-full bg-violet-100 px-2.5 py-1 font-semibold text-violet-800">
              Ready to list
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {!connected ? (
            <Button size="sm" disabled={connecting || cloudOk === false} onClick={() => void connect()}>
              {connecting ? 'Opening eBay…' : 'Connect eBay account'}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="secondary" disabled={syncing} onClick={() => void syncPolicies()}>
                {syncing ? 'Refreshing…' : 'Refresh policies'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600"
                onClick={() => {
                  clearEbayConnection()
                  refresh()
                }}
              >
                Disconnect
              </Button>
            </>
          )}
          {connected && (
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="text-xs font-semibold text-brand-600"
            >
              {open ? 'Hide options ▲' : 'Listing defaults ▼'}
            </button>
          )}
        </div>

        {open && connected && conn && (
          <div className="flex flex-col gap-3 border-t border-border pt-3">
            <PolicySelect
              label="Shipping policy"
              options={catalog?.fulfillment ?? []}
              value={conn.policies?.fulfillmentPolicyId ?? ''}
              onChange={(id) => setPolicy('fulfillmentPolicyId', id)}
            />
            <PolicySelect
              label="Payment policy"
              options={catalog?.payment ?? []}
              value={conn.policies?.paymentPolicyId ?? ''}
              onChange={(id) => setPolicy('paymentPolicyId', id)}
            />
            <PolicySelect
              label="Return policy"
              options={catalog?.returns ?? []}
              value={conn.policies?.returnPolicyId ?? ''}
              onChange={(id) => setPolicy('returnPolicyId', id)}
            />
            <TextField
              label="Default category ID (optional)"
              placeholder={`Default: ${DEFAULT_EBAY_CATEGORY_ID} (Everything Else)`}
              value={conn.categoryId === DEFAULT_EBAY_CATEGORY_ID ? '' : (conn.categoryId ?? '')}
              onChange={(e) =>
                setConn({
                  ...conn,
                  categoryId: e.target.value.trim() || DEFAULT_EBAY_CATEGORY_ID,
                })
              }
            />
            <div className="flex flex-col gap-1">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Condition</p>
              <select
                value={conn.condition ?? 'USED_EXCELLENT'}
                onChange={(e) => setConn({ ...conn, condition: e.target.value })}
                className="rounded-xl border border-border bg-white px-3 py-2 text-sm"
              >
                {CONDITIONS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <Button block size="sm" onClick={save}>
              Save preferences
            </Button>
          </div>
        )}

        {savedMsg && <p className="text-xs font-semibold text-emerald-700">{savedMsg}</p>}
        {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{err}</p>}
      </Card>
    </section>
  )
}
