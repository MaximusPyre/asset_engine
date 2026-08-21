import { effectiveDiamondBalance } from '@/features/account/walletCloud'

/**
 * Mandatory confirmation before ANY diamond spend. Diamonds are bought with
 * real money, so no tap may silently consume them: every spend path calls
 * this first and shows the exact cost plus the balance after.
 *
 * Pure DOM (no React) so non-component code — the AI appraiser, the 3D mesh
 * builder, receipt import — can await it too. Mirrors the chooseExportAction
 * pattern in lib/labelRender.
 */
export function confirmDiamondSpend(
  amount: number,
  what: string,
): Promise<boolean> {
  if (amount <= 0) return Promise.resolve(true)

  return new Promise((resolve) => {
    const balance = effectiveDiamondBalance()
    const after = balance - amount

    const root = document.createElement('div')
    root.style.cssText =
      'position:fixed;inset:0;z-index:99999;display:flex;align-items:flex-end;justify-content:center;background:rgba(15,23,42,0.55)'

    const sheet = document.createElement('div')
    sheet.style.cssText =
      'width:100%;max-width:430px;background:#fff;border-radius:20px 20px 0 0;padding:20px 16px calc(20px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:10px;font-family:inherit'

    const finish = (ok: boolean) => {
      root.remove()
      resolve(ok)
    }

    sheet.innerHTML = `
      <div style="text-align:center;font-size:34px">💎</div>
      <p style="margin:0;text-align:center;font-size:16px;font-weight:800;color:#0f172a">
        Spend ${amount} diamond${amount === 1 ? '' : 's'}?
      </p>
      <p style="margin:0;text-align:center;font-size:13px;color:#475569">${what}</p>
      <p style="margin:0;text-align:center;font-size:12px;color:#94a3b8">
        Balance: ${balance} 💎 → ${after} 💎 after
      </p>
    `

    const confirm = document.createElement('button')
    confirm.type = 'button'
    confirm.textContent = `💎 Yes, spend ${amount} diamond${amount === 1 ? '' : 's'}`
    confirm.style.cssText =
      'border:0;border-radius:14px;background:#0ea5e9;color:#fff;font-size:15px;font-weight:700;padding:13px;cursor:pointer'
    confirm.onclick = () => finish(true)

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = 'Cancel'
    cancel.style.cssText =
      'border:0;border-radius:14px;background:#f1f5f9;color:#334155;font-size:15px;font-weight:600;padding:13px;cursor:pointer'
    cancel.onclick = () => finish(false)

    // Tapping the backdrop cancels — never spends.
    root.onclick = (e) => {
      if (e.target === root) finish(false)
    }

    sheet.appendChild(confirm)
    sheet.appendChild(cancel)
    root.appendChild(sheet)
    document.body.appendChild(root)
  })
}
