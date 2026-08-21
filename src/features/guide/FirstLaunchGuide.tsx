import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useAccount } from '@/features/account/AccountContext'
import { isSurfaceEnabled } from '@/features/product/surface'
import { isNativePlatform } from '@/lib/platform'
import { markFirstLaunchComplete } from './firstLaunchStorage'
import { markGuideSeen } from './guideStorage'

interface LaunchStep {
  emoji: string
  title: string
  body: string
  action?: { label: string; path: string }
  /** Prompt Google sign-in on this step. */
  signIn?: boolean
}

/** Lean inventory onboarding — photo → identify → box → net worth. */
function buildSteps(): LaunchStep[] {
  const steps: LaunchStep[] = [
    {
      emoji: '📦',
      title: 'Your real-life inventory',
      body:
        'Barely move — manage your stuff. Photo items into boxes, let AI name and value them, and watch your net worth grow.',
    },
    {
      emoji: '☁️',
      title: 'Sign in with Google',
      body:
        'Optional backup across phone and web. Skip if you just want to start cataloguing on this device.',
      signIn: true,
    },
    {
      emoji: '🗃️',
      title: 'Make a container',
      body:
        'Every item lives in a box, bin, or shelf. Create one, write the code on it with a Sharpie (or print a QR later).',
      action: { label: 'Create a container →', path: '/containers/new' },
    },
    {
      emoji: '📷',
      title: 'Add an item with a photo',
      body:
        'Take a picture → AI Identify (edit if wrong) → optional Appraise → save. That’s the whole loop.',
      action: { label: 'Add an item →', path: '/items' },
    },
    {
      emoji: '💎',
      title: 'See your net worth',
      body:
        'Home shows the running total. Find anything later with search or by scanning a box QR.',
      action: { label: 'Go to Home →', path: '/' },
    },
  ]

  if (isSurfaceEnabled('world')) {
    steps.push({
      emoji: '🚶',
      title: 'Walk your home in 3D',
      body: 'Open any room → Walkthrough to see containers in a digital twin.',
      action: { label: 'Explore rooms →', path: '/rooms' },
    })
  }

  return steps
}

/** Animated first-run tour — explains the app purpose and core loop. */
export function FirstLaunchGuide({ onDone }: { onDone?: () => void }) {
  const navigate = useNavigate()
  const { configured, session, busy, syncMessage, mountGoogleButton, signInWithBrowser } =
    useAccount()
  const steps = useMemo(() => buildSteps(), [])
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(false)
  const [btnHost, setBtnHost] = useState<HTMLDivElement | null>(null)
  const btnRef = useCallback((node: HTMLDivElement | null) => setBtnHost(node), [])

  useEffect(() => {
    const t = requestAnimationFrame(() => setVisible(true))
    return () => cancelAnimationFrame(t)
  }, [step])

  useEffect(() => {
    if (!configured || session || !btnHost || isNativePlatform()) return
    const current = steps[step]
    if (!current?.signIn) return
    mountGoogleButton(btnHost)
  }, [configured, session, btnHost, mountGoogleButton, step, steps])

  const current = steps[step]!
  const isLast = step >= steps.length - 1
  const isSignInStep = Boolean(current.signIn)
  const showSignIn = isSignInStep && configured && !session

  const finish = (path?: string) => {
    markFirstLaunchComplete()
    markGuideSeen()
    onDone?.()
    if (path) navigate(path)
  }

  const advance = () => {
    if (isLast) {
      finish()
      return
    }
    setVisible(false)
    setTimeout(() => setStep((s) => s + 1), 150)
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:items-center">
      <div
        className={`w-full max-w-md transform rounded-3xl bg-white shadow-2xl transition-all duration-500 ease-out ${
          visible ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-8 opacity-0 scale-95'
        }`}
        key={step}
      >
        <div className="rounded-t-3xl bg-gradient-to-br from-brand-600 to-brand-800 px-6 py-8 text-center text-white">
          <div className="animate-bounce text-5xl">{current.emoji}</div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-widest text-brand-200">
            Step {step + 1} of {steps.length}
          </p>
          <h2 className="mt-1 text-xl font-bold">{current.title}</h2>
        </div>

        <div className="flex flex-col gap-4 px-6 py-5">
          <p className="text-center text-sm leading-relaxed text-slate-600">{current.body}</p>

          {showSignIn && (
            <div className="flex flex-col gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4">
              {isNativePlatform() ? (
                <Button block disabled={busy} onClick={() => void signInWithBrowser()}>
                  {busy ? 'Opening…' : 'Sign in with Google'}
                </Button>
              ) : (
                <>
                  <div ref={btnRef} className="flex min-h-[44px] justify-center" />
                  <Button block variant="secondary" disabled={busy} onClick={() => void signInWithBrowser()}>
                    {busy ? 'Opening…' : 'Sign in in browser tab'}
                  </Button>
                </>
              )}
              {syncMessage && (
                <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">{syncMessage}</p>
              )}
              {session && (
                <p className="text-center text-xs font-semibold text-emerald-700">
                  Signed in — your vault will sync automatically.
                </p>
              )}
            </div>
          )}

          {isSignInStep && !configured && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Cloud backup is not configured on this build yet. You can still use the app locally and
              sign in later from Settings.
            </p>
          )}

          {isSignInStep && session && (
            <p className="text-center text-xs font-semibold text-emerald-700">
              Already signed in as {session.user.email}
            </p>
          )}

          <div className="flex justify-center gap-1.5">
            {steps.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === step ? 'w-6 bg-brand-600' : 'w-1.5 bg-slate-200'
                }`}
              />
            ))}
          </div>

          {current.action && (
            <Button
              block
              variant="secondary"
              size="sm"
              onClick={() => finish(current.action!.path)}
            >
              {current.action.label}
            </Button>
          )}

          <div className="flex gap-2">
            {step > 0 && (
              <Button
                block
                variant="ghost"
                onClick={() => {
                  setVisible(false)
                  setTimeout(() => setStep((s) => s - 1), 150)
                }}
              >
                Back
              </Button>
            )}
            <Button block disabled={busy && isSignInStep} onClick={advance}>
              {busy && isSignInStep ? (
                <span className="flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" /> Syncing…
                </span>
              ) : isLast ? (
                "Let's go!"
              ) : isSignInStep && !session ? (
                'Skip for now →'
              ) : (
                'Next →'
              )}
            </Button>
          </div>

          {!isSignInStep && (
            <button
              type="button"
              className="text-center text-xs text-slate-400 underline-offset-2 active:underline"
              onClick={() => finish()}
            >
              Skip tour
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
