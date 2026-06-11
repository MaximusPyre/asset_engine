import { useNavigate } from 'react-router-dom'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { ScanIcon } from '@/components/ui/Icon'
import { markGuideSeen } from '@/features/guide/guideStorage'
import { MARK_BOX_STEPS } from '@/features/guide/guideContent'

interface NewContainerGuideModalProps {
  open: boolean
  code: string
  label: string
  onClose: () => void
}

/** Shown right after creating a container — explains the Sharpie + scan flow. */
export function NewContainerGuideModal({
  open,
  code,
  label,
  onClose,
}: NewContainerGuideModalProps) {
  const navigate = useNavigate()

  const dismiss = () => {
    markGuideSeen()
    onClose()
  }

  return (
    <Modal open={open} onClose={dismiss} title="Your container is ready">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{label}</span> was created. Here is
          how to mark it in the real world — no printer needed.
        </p>

        <div className="rounded-xl border-2 border-dashed border-brand-300 bg-brand-50 px-4 py-4 text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Your code
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-widest text-slate-900">
            {code}
          </p>
        </div>

        <ol className="flex flex-col gap-3">
          {MARK_BOX_STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-3 text-sm">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {i + 1}
              </span>
              <span>
                <span className="font-medium text-slate-900">{step.title}</span>
                <span className="mt-0.5 block text-slate-600">
                  {i === 0
                    ? `Write ${code} on the box with a marker — big and clear.`
                    : step.body}
                </span>
              </span>
            </li>
          ))}
        </ol>

        <div className="flex flex-col gap-2">
          <Button block onClick={dismiss}>
            Got it — add items
          </Button>
          <Button
            block
            variant="secondary"
            leftIcon={<ScanIcon width={18} height={18} />}
            onClick={() => {
              dismiss()
              navigate('/scan')
            }}
          >
            Try scanning now
          </Button>
          <Button
            block
            variant="ghost"
            onClick={() => {
              dismiss()
              navigate('/guide')
            }}
          >
            Read full quick-start guide
          </Button>
        </div>
      </div>
    </Modal>
  )
}
