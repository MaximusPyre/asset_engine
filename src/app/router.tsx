import { createHashRouter, Navigate } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { BuildingsListPage } from '@/features/buildings/BuildingsListPage'
import { BuildingFormPage } from '@/features/buildings/BuildingFormPage'
import { BuildingDetailPage } from '@/features/buildings/BuildingDetailPage'
import { RoomsListPage } from '@/features/rooms/RoomsListPage'
import { RoomFormPage } from '@/features/rooms/RoomFormPage'
import { RoomDetailPage } from '@/features/rooms/RoomDetailPage'
import { BoxesListPage } from '@/features/boxes/BoxesListPage'
import { BoxFormPage } from '@/features/boxes/BoxFormPage'
import { BoxDetailPage } from '@/features/boxes/BoxDetailPage'
import { ScanPage } from '@/features/scanner/ScanPage'
import { SettingsPage } from '@/features/settings/SettingsPage'

/**
 * Hash-based routing keeps deep links working reliably inside the static
 * Android webview (no server to resolve paths on reload).
 */
export const router = createHashRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/buildings" replace /> },
      { path: 'buildings', element: <BuildingsListPage /> },
      { path: 'buildings/new', element: <BuildingFormPage /> },
      { path: 'buildings/:buildingId', element: <BuildingDetailPage /> },
      { path: 'buildings/:buildingId/edit', element: <BuildingFormPage /> },
      { path: 'rooms', element: <RoomsListPage /> },
      { path: 'rooms/new', element: <RoomFormPage /> },
      { path: 'rooms/:roomId', element: <RoomDetailPage /> },
      { path: 'rooms/:roomId/edit', element: <RoomFormPage /> },
      { path: 'boxes', element: <BoxesListPage /> },
      { path: 'boxes/new', element: <BoxFormPage /> },
      { path: 'boxes/:boxId', element: <BoxDetailPage /> },
      { path: 'boxes/:boxId/edit', element: <BoxFormPage /> },
      { path: 'scan', element: <ScanPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Navigate to="/buildings" replace /> },
    ],
  },
])
