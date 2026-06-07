import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  BuildingIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  SearchIcon,
  TreeIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { formatCurrency } from '@/lib/format'
import { useCarrying } from '@/features/containers/carrying'
import {
  buildWorldTree,
  collectKeys,
  filterWorldTree,
  type WorldNode,
} from './worldTree'
import { WorldQuickActions } from './WorldQuickActions'

const BRAND = '#6366f1'
const LONG_PRESS_MS = 450

export function WorldViewPage() {
  const navigate = useNavigate()
  const { carryingIds } = useCarrying()
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['group:with-you']))
  const [query, setQuery] = useState('')
  const [quickNode, setQuickNode] = useState<WorldNode | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const items = useLiveQuery(() => db.items.toArray(), [])

  const tree = useMemo(() => {
    if (!containers || !rooms || !buildings || !items) return null
    return buildWorldTree(containers, rooms, buildings, items, carryingIds)
  }, [containers, rooms, buildings, items, carryingIds])

  const filtered = useMemo(() => {
    if (!tree) return null
    return filterWorldTree(tree.roots, query)
  }, [tree, query])

  useEffect(() => {
    if (!query.trim() || !tree) return
    const { expandKeys } = filterWorldTree(tree.roots, query)
    setExpanded((prev) => {
      const next = new Set(prev)
      for (const key of expandKeys) next.add(key)
      return next
    })
  }, [query, tree])

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const expandAll = () => filtered && setExpanded(collectKeys(filtered.roots))
  const collapseAll = () => setExpanded(new Set(['group:with-you']))

  const loading = !tree || !filtered
  const isEmpty =
    !loading &&
    (containers?.length ?? 0) === 0 &&
    (buildings?.length ?? 0) === 0 &&
    (items?.length ?? 0) === 0

  const withYou = filtered?.roots.find((r) => r.id === 'with-you')
  const placedRoots = filtered?.roots.filter((r) => r.id !== 'with-you' && r.id !== 'no-location') ?? []
  const noLocation = filtered?.roots.find((r) => r.id === 'no-location')

  return (
    <>
      <TopBar
        title="World"
        subtitle="Show me everything"
        actions={
          <Button
            variant="ghost"
            size="sm"
            aria-label="Manage locations"
            onClick={() => navigate('/buildings')}
            className="gap-1.5 px-2"
          >
            <BuildingIcon width={18} height={18} />
            <span className="hidden sm:inline">Locations</span>
          </Button>
        }
      />

      <div className="sticky top-[3.75rem] z-20 border-b border-border bg-canvas/95 px-4 pb-3 pt-2 backdrop-blur-sm">
        <div className="relative">
          <SearchIcon
            width={20}
            height={20}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-500"
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search your world…"
            className="w-full rounded-2xl border border-border bg-surface py-3.5 pl-11 pr-10 text-sm shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 active:bg-slate-100"
            >
              ✕
            </button>
          )}
        </div>

        {!loading && !isEmpty && (
          <div className="mt-2 flex items-center justify-end gap-2">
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
        )}
      </div>

      {loading ? (
        <PageLoader />
      ) : isEmpty ? (
        <div className="p-4">
          <EmptyState
            icon={<TreeIcon />}
            title="Nothing tracked yet"
            description="Add a location and a container to see your asset world take shape."
          />
        </div>
      ) : filtered.roots.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<SearchIcon />}
            title="No matches"
            description={`Nothing in your world matches “${query.trim()}”.`}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-4 pb-24">
          <Card className="bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white shadow-md">
            <p className="text-3xl font-bold tracking-tight">{formatCurrency(tree.totalValue)}</p>
            <p className="mt-0.5 text-sm text-slate-300">
              {tree.totalAssets.toLocaleString()} assets ·{' '}
              {(containers?.length ?? 0).toLocaleString()} containers
            </p>
          </Card>

          {withYou && (
            <WorldSection title="With you" pinned>
              {withYou.children.length === 0 ? (
                <p className="px-4 py-4 text-xs text-slate-500">
                  No bags marked with you. Toggle &ldquo;With me&rdquo; on a mobile container
                  before you leave.
                </p>
              ) : (
                withYou.children.map((node, i) => (
                  <div key={node.key} className={cn(i > 0 && 'border-t border-border')}>
                    <NodeRow
                      node={node}
                      depth={0}
                      siblingMax={Math.max(0, ...withYou.children.map((r) => r.value))}
                      expanded={expanded}
                      onToggle={toggle}
                      onOpen={(href) => navigate(href)}
                      onQuickAction={setQuickNode}
                    />
                  </div>
                ))
              )}
            </WorldSection>
          )}

          {placedRoots.length > 0 && (
            <WorldSection title="By location">
              {placedRoots.map((node, i) => (
                <div key={node.key} className={cn(i > 0 && 'border-t border-border')}>
                  <NodeRow
                    node={node}
                    depth={0}
                    siblingMax={Math.max(0, ...placedRoots.map((r) => r.value))}
                    expanded={expanded}
                    onToggle={toggle}
                    onOpen={(href) => navigate(href)}
                    onQuickAction={setQuickNode}
                  />
                </div>
              ))}
            </WorldSection>
          )}

          {noLocation && (
            <WorldSection title="No location">
              <NodeRow
                node={noLocation}
                depth={0}
                siblingMax={Math.max(0, ...filtered.roots.map((r) => r.value))}
                expanded={expanded}
                onToggle={toggle}
                onOpen={(href) => navigate(href)}
                onQuickAction={setQuickNode}
              />
            </WorldSection>
          )}
        </div>
      )}

      <WorldQuickActions
        node={quickNode}
        open={quickNode !== null}
        onClose={() => setQuickNode(null)}
      />
    </>
  )
}

function WorldSection({
  title,
  pinned,
  children,
}: {
  title: string
  pinned?: boolean
  children: ReactNode
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 px-1">
        <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          {title}
        </h2>
        {pinned && (
          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-medium text-brand-600">
            Pinned
          </span>
        )}
      </div>
      <Card className="overflow-hidden">{children}</Card>
    </div>
  )
}

function NodeRow({
  node,
  depth,
  siblingMax,
  expanded,
  onToggle,
  onOpen,
  onQuickAction,
}: {
  node: WorldNode
  depth: number
  siblingMax: number
  expanded: Set<string>
  onToggle: (key: string) => void
  onOpen: (href: string) => void
  onQuickAction: (node: WorldNode) => void
}) {
  const hasChildren = node.children.length > 0
  const isOpen = expanded.has(node.key)
  const childMax = hasChildren ? Math.max(0, ...node.children.map((c) => c.value)) : 0
  const frac = siblingMax > 0 ? Math.max(0.05, node.value / siblingMax) : 0
  const accent = node.color ?? BRAND
  const canQuickAction = node.kind !== 'group'
  const pressRef = useRef<{
    timer?: ReturnType<typeof setTimeout>
    long: boolean
    active: boolean
  }>({
    long: false,
    active: false,
  })

  const openDetail = () => {
    if (node.href) onOpen(node.href)
    else if (hasChildren) onToggle(node.key)
  }

  const startPress = () => {
    pressRef.current.long = false
    pressRef.current.active = true
    pressRef.current.timer = setTimeout(() => {
      pressRef.current.long = true
      if (canQuickAction) onQuickAction(node)
    }, LONG_PRESS_MS)
  }

  const endPress = () => {
    if (!pressRef.current.active) return
    pressRef.current.active = false
    if (pressRef.current.timer) clearTimeout(pressRef.current.timer)
    if (!pressRef.current.long) openDetail()
  }

  const cancelPress = () => {
    pressRef.current.active = false
    if (pressRef.current.timer) clearTimeout(pressRef.current.timer)
  }

  const toggleExpand = (e: SyntheticEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (hasChildren) onToggle(node.key)
  }

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onPointerDown={startPress}
        onPointerUp={endPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => {
          if (!canQuickAction) return
          e.preventDefault()
          onQuickAction(node)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            openDetail()
          }
        }}
        className="flex cursor-pointer items-center gap-2 py-2.5 pr-2 transition-colors active:bg-surface-muted"
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        <button
          type="button"
          aria-label={isOpen ? 'Collapse' : 'Expand'}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onPointerCancel={(e) => e.stopPropagation()}
          onClick={toggleExpand}
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400',
            !hasChildren && 'invisible',
          )}
        >
          {isOpen ? (
            <ChevronDownIcon width={16} height={16} />
          ) : (
            <ChevronRightIcon width={16} height={16} />
          )}
        </button>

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
            onQuickAction={onQuickAction}
          />
        ))}
    </>
  )
}
