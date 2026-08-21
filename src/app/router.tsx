import { lazy, Suspense } from 'react'
import { createHashRouter, Navigate, useParams } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { PageLoader } from '@/components/ui/Spinner'
import { RouteError } from '@/components/layout/RouteError'
import { ArchiveRedirect } from '@/features/product/ArchiveRedirect'
import { BuildingsListPage } from '@/features/buildings/BuildingsListPage'
import { BuildingFormPage } from '@/features/buildings/BuildingFormPage'
import { BuildingDetailPage } from '@/features/buildings/BuildingDetailPage'
import { RoomsListPage } from '@/features/rooms/RoomsListPage'
import { RoomFormPage } from '@/features/rooms/RoomFormPage'
import { RoomDetailPage } from '@/features/rooms/RoomDetailPage'
import { ContainersListPage } from '@/features/containers/ContainersListPage'
import { ContainerFormPage } from '@/features/containers/ContainerFormPage'
import { ContainerDetailPage } from '@/features/containers/ContainerDetailPage'
import { TransferPage } from '@/features/containers/TransferPage'
import { ScanPage } from '@/features/scanner/ScanPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { FindPage } from '@/features/find/FindPage'
import { WorldViewPage } from '@/features/world/WorldViewPage'
import { WorldHubPage } from '@/features/world/WorldHubPage'
import { UniverseHubPage } from '@/features/universe/UniverseHubPage'
import { ItemsListPage } from '@/features/items/ItemsListPage'
import { VehiclesListPage } from '@/features/vehicles/VehiclesListPage'
import { ItemDetailPage } from '@/features/items/ItemDetailPage'
import { GuidePage } from '@/features/guide/GuidePage'
import { TagStorePage } from '@/features/tags/TagStorePage'
import { ClaimTagPage } from '@/features/tags/ClaimTagPage'
import { AchievementsPage } from '@/features/game/AchievementsPage'
import { GameStorePage } from '@/features/game/GameStorePage'
import { DecorPacksPage } from '@/features/decor/DecorPacksPage'
import { SpinWheelPage } from '@/features/game/SpinWheelPage'
import { LocatePage } from '@/features/locate/LocatePage'
import { LendingPage } from '@/features/lending/LendingPage'
import { AppraisePage } from '@/features/valuation/AppraisePage'
import { InsuranceReadinessPage } from '@/features/insurance/InsuranceReadinessPage'
import { FilesVaultPage } from '@/features/documents/FilesVaultPage'
import { BugReportPage } from '@/features/bugs/BugReportPage'

// Lazy: pulls in three.js, which only walkthrough visitors should download.
const RoomWalkPage = lazy(() =>
  import('@/features/rooms/RoomWalkPage').then((m) => ({ default: m.RoomWalkPage })),
)
const TourWalkPage = lazy(() =>
  import('@/features/tours/TourWalkPage').then((m) => ({ default: m.TourWalkPage })),
)
const VisitPage = lazy(() =>
  import('@/features/tours/VisitPage').then((m) => ({ default: m.VisitPage })),
)
const PrintStationPage = lazy(() =>
  import('@/features/printStation/PrintStationPage').then((m) => ({
    default: m.PrintStationPage,
  })),
)
const PrintStationSharePage = lazy(() =>
  import('@/features/printStation/PrintStationSharePage').then((m) => ({
    default: m.PrintStationSharePage,
  })),
)
const BuildingWorldPage = lazy(() =>
  import('@/features/buildings/BuildingWorldPage').then((m) => ({
    default: m.BuildingWorldPage,
  })),
)

/** Redirects legacy /boxes/:id deep links to the rebranded /containers/:id. */
function BoxRedirect({ edit }: { edit?: boolean }) {
  const { containerId } = useParams()
  const suffix = edit ? '/edit' : ''
  return <Navigate to={`/containers/${containerId}${suffix}`} replace />
}

/**
 * Hash-based routing keeps deep links working reliably inside the static
 * Android webview (no server to resolve paths on reload).
 */
export const router = createHashRouter([
  {
    element: (
      <ArchiveRedirect>
        <AppShell />
      </ArchiveRedirect>
    ),
    errorElement: <RouteError />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'find', element: <FindPage /> },
      // World tab = your 3D islands; the old hierarchy browser moved to /tree.
      { path: 'world', element: <WorldHubPage /> },
      { path: 'universe', element: <UniverseHubPage /> },
      { path: 'tree', element: <WorldViewPage /> },
      { path: 'items', element: <ItemsListPage /> },
      { path: 'files', element: <FilesVaultPage /> },
      { path: 'vehicles', element: <VehiclesListPage /> },
      { path: 'items/:itemId', element: <ItemDetailPage /> },
      { path: 'buildings', element: <BuildingsListPage /> },
      { path: 'buildings/new', element: <BuildingFormPage /> },
      { path: 'buildings/:buildingId', element: <BuildingDetailPage /> },
      {
        path: 'buildings/:buildingId/world',
        element: (
          <Suspense fallback={<PageLoader />}>
            <BuildingWorldPage />
          </Suspense>
        ),
      },
      { path: 'buildings/:buildingId/edit', element: <BuildingFormPage /> },
      { path: 'rooms', element: <RoomsListPage /> },
      { path: 'rooms/new', element: <RoomFormPage /> },
      { path: 'rooms/:roomId', element: <RoomDetailPage /> },
      {
        path: 'rooms/:roomId/walk',
        element: (
          <Suspense fallback={<PageLoader />}>
            <RoomWalkPage />
          </Suspense>
        ),
      },
      { path: 'rooms/:roomId/edit', element: <RoomFormPage /> },
      { path: 'containers', element: <ContainersListPage /> },
      { path: 'containers/new', element: <ContainerFormPage /> },
      { path: 'containers/:containerId', element: <ContainerDetailPage /> },
      { path: 'containers/:containerId/edit', element: <ContainerFormPage /> },
      { path: 'transfer', element: <TransferPage /> },
      // Back-compat redirects for old /boxes deep links and saved QR routes.
      { path: 'boxes', element: <Navigate to="/containers" replace /> },
      { path: 'boxes/new', element: <Navigate to="/containers/new" replace /> },
      { path: 'boxes/:containerId', element: <BoxRedirect /> },
      { path: 'boxes/:containerId/edit', element: <BoxRedirect edit /> },
      { path: 'scan', element: <ScanPage /> },
      { path: 'locate/:boxId', element: <LocatePage /> },
      { path: 'lending', element: <LendingPage /> },
      { path: 'appraise', element: <AppraisePage /> },
      { path: 'insurance', element: <InsuranceReadinessPage /> },
      {
        path: 'visit',
        element: (
          <Suspense fallback={<PageLoader />}>
            <VisitPage />
          </Suspense>
        ),
      },
      {
        path: 'visit/walk',
        element: (
          <Suspense fallback={<PageLoader />}>
            <TourWalkPage />
          </Suspense>
        ),
      },
      { path: 'guide', element: <GuidePage /> },
      { path: 'achievements', element: <AchievementsPage /> },
      { path: 'game/store', element: <GameStorePage /> },
      { path: 'decor', element: <DecorPacksPage /> },
      { path: 'game/spin', element: <SpinWheelPage /> },
      { path: 'store', element: <TagStorePage /> },
      { path: 'tags/claim', element: <ClaimTagPage /> },
      {
        path: 'print-station',
        element: (
          <Suspense fallback={<PageLoader />}>
            <PrintStationPage />
          </Suspense>
        ),
      },
      {
        path: 'print-station/share',
        element: (
          <Suspense fallback={<PageLoader />}>
            <PrintStationSharePage />
          </Suspense>
        ),
      },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'bugs/report', element: <BugReportPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])
