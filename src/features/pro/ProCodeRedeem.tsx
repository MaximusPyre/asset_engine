import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { usePro } from './ProContext'

interface ProCodeRedeemProps {
  /** Smaller layout for inline cards (e.g. Settings). */
  compact?: boolean
}

/** Enter-and-redeem UI for temporary Pro admin codes. */
export function ProCodeRedeem({ compact }: ProCodeRedeemProps) {
  const { busy, redeemCode } = usePro()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()

  const handleRedeem = async () => {
    setError(undefined)
    const result = await redeemCode(code)
    if (!result.ok) setError(result.error ?? 'Invalid code.')
  }

  return (
    <div className={compact ? 'flex flex-col gap-2 pt-1' : 'flex flex-col gap-2 border-t border-slate-100 pt-4'}>
      {!compact && (
        <p className="text-xs text-slate-500">
          Have an unlock code? Enter it below.
        </p>
      )}
      <TextField
        label={compact ? 'Unlock code' : 'Enter code'}
        hint={compact ? undefined : 'Codes are not case-sensitive.'}
        error={error}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="MANTICORE-PRO"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        disabled={busy}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void handleRedeem()
        }}
      />
      <Button variant="secondary" block disabled={busy || !code.trim()} onClick={() => void handleRedeem()}>
        Redeem code
      </Button>
    </div>
  )
}
