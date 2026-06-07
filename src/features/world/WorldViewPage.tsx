import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  TreeIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { useCarrying } from '@/features/containers/carrying'
import { buildWorldTree, collectKeys, type WorldNode } from './worldTree'

const BRAND = '#6366f1'

export function WorldViewPage() {
  const navigate = useNavigate()
  const { carryingIds } = useCarrying()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const items = useLiveQuery(() => db.items.toArray(), [])

  const tree = useMemo(() => {
    if (!containers || !rooms || !buildings || !items) return null
    return buildWorldTree(containers, rooms, buildings, items, carryingIds)
  }, [containers, rooms, buildings, items, carryingIds])

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const expandAll = () => tree && setExpanded(collectKeys(tree.roots))
  const collapseAll = () => setExpanded(new Set())

  const loading = !tree

  return (
    <>
      <TopBar title="World" subtitle="Everything you own, at a glance" back={() => navigate('/')} />

      {loading ? (
        <PageLoader />
      ) : tree.roots.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<TreeIcon />}
            title="Nothing tracked yet"
            description="Add a location and a container to see your asset world take shape."
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4">
          <Card className="bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white shadow-md">
            <p className="text-3xl font-bold tracking-tight">
              {formatCurrency(tree.totalValue)}
            </p>
            <p className="mt-0.5 text-sm text-slate-300">
              {tree.totalAssets.toLocaleString()} assets ·{' '}
              {(containers?.length ?? 0).toLocaleString()} containers
            </p>
          </Card>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={expandAll}
              className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-slate-600 active:bg-surface-muted"
            >
              Expand all
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-medium text-slate-600 active:bg-surface-muted"
            >
              Collapse all
            </button>
          </div>

          <Card className="overflow-hidden">
            {tree.roots.map((node, i) => {
              const siblingMax = Math.max(0, ...tree.roots.map((r) => r.value))
              return (
                <div key={node.key} className={cn(i > 0 && 'border-t border-border')}>
                  <NodeRow
                    node={node}
                    depth={0}
                    siblingMax={siblingMax}
                    expanded={expanded}
                    onToggle={toggle}
                    onOpen={(href) => navigate(href)}
                  />
                </div>
              )
            })}
          </Card>
        </div>
      )}
    </>
  )
}

function NodeRow({
  node,
  depth,
  siblingMax,
  expanded,
  onToggle,
  onOpen,
}: {
  node: WorldNode
  depth: number
  siblingMax: number
  expanded: Set<string>
  onToggle: (key: string) => void
  onOpen: (href: string) => void
}) {
  const hasChildren = node.children.length > 0
  const isOpen = expanded.has(node.key)
  const childMax = hasChildren ? Math.max(0, ...node.children.map((c) => c.value)) : 0
  const frac = siblingMax > 0 ? Math.max(0.05, node.value / siblingMax) : 0
  const accent = node.color ?? BRAND

  const handleRowClick = () => {
    if (hasChildren) onToggle(node.key)
    else if (node.href) onOpen(node.href)
  }

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={handleRowClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleRowClick()
          }
        }}
        className="flex cursor-pointer items-center gap-2 py-2.5 pr-2 transition-colors active:bg-surface-muted"
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-slate-400">
          {hasChildren ? (
            isOpen ? (
              <ChevronDownIcon width={16} height={16} />
            ) : (
              <ChevronRightIcon width={16} height={16} />
            )
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
          )}
        </span>

        <span className="text-lg leading-none">{node.emoji}</span>

        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-medium text-slate-900">{node.name}</span>
            <span className="shrink-0 text-xs text-slate-500">
              {node.itemCount.toLocaleString()}
              {node.value > 0 ? ` · ${formatCurrency(node.value)}` : ''}
            </span>
          </span>
          {node.value > 0 && (
            <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-slate-100">
              <span
                className="block h-full rounded-full"
                style={{ width: `${frac * 100}%`, backgroundColor: accent }}
              />
            </span>
          )}
        </span>

        {hasChildren && node.href && (
          <button
            type="button"
            aria-label={`Open ${node.name}`}
            onClick={(e) => {
              e.stopPropagation()
              onOpen(node.href!)
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 active:bg-slate-100"
          >
            <ExternalLinkIcon width={15} height={15} />
          </button>
        )}
      </div>

      {hasChildren &&
        isOpen &&
        node.children.map((child) => (
          <NodeRow
            key={child.key}
            node={child}
            depth={depth + 1}
            siblingMax={childMax}
            expanded={expanded}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        ))}
    </>
  )
}
