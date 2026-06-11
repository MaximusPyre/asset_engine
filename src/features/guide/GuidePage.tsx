import { useNavigate } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { ScanIcon, SearchIcon } from '@/components/ui/Icon'
import { markGuideSeen } from './guideStorage'
import {
  FIND_WITHOUT_SCAN_STEPS,
  GUIDE_INTRO,
  MARK_BOX_STEPS,
  OPTIONAL_FASTER_STEPS,
  type GuideStep,
} from './guideContent'

export function GuidePage() {
  const navigate = useNavigate()

  const go = (path: string) => {
    markGuideSeen()
    navigate(path)
  }

  return (
    <>
      <TopBar title="Quick start" subtitle="How Manticore works — no tags required" back />
      <div className="flex flex-col gap-5 p-4 pb-8">
        <Card className="bg-gradient-to-br from-brand-600 to-brand-800 p-5 text-white">
          <p className="text-lg font-bold">Start without tags</p>
          <p className="mt-2 text-sm text-brand-100">{GUIDE_INTRO}</p>
        </Card>

        <GuideSection
          title="Mark a box with a Sharpie"
          subtitle="The easiest way to open a container later"
          steps={MARK_BOX_STEPS}
        />

        <GuideSection
          title="Find things without scanning"
          subtitle="Works even if you never wrote a code"
          steps={FIND_WITHOUT_SCAN_STEPS}
        />

        <GuideSection
          title="Optional — scan faster"
          subtitle="Each step is an upgrade, not a requirement"
          steps={OPTIONAL_FASTER_STEPS}
        />

        <Card className="flex flex-col gap-3 p-5">
          <p className="text-sm font-semibold text-slate-900">Try it now</p>
          <Button block leftIcon={<SearchIcon width={18} height={18} />} onClick={() => go('/find')}>
            Search for something
          </Button>
          <Button
            block
            variant="secondary"
            leftIcon={<ScanIcon width={18} height={18} />}
            onClick={() => go('/scan')}
          >
            Open Scan / Find
          </Button>
        </Card>
      </div>
    </>
  )
}

function GuideSection({
  title,
  subtitle,
  steps,
}: {
  title: string
  subtitle: string
  steps: GuideStep[]
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="px-1">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">{title}</h2>
        <p className="text-xs text-slate-400">{subtitle}</p>
      </div>
      <Card className="divide-y divide-border overflow-hidden">
        {steps.map((step, i) => (
          <div key={step.title} className="flex gap-3 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-lg">
              {step.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-400">Step {i + 1}</p>
              <p className="font-medium text-slate-900">{step.title}</p>
              <p className="mt-0.5 text-sm text-slate-600">{step.body}</p>
            </div>
          </div>
        ))}
      </Card>
    </section>
  )
}
