const FIRST_LAUNCH_KEY = 'manticore.firstLaunch.done'

export function hasCompletedFirstLaunch(): boolean {
  try {
    return localStorage.getItem(FIRST_LAUNCH_KEY) === '1'
  } catch {
    return false
  }
}

export function markFirstLaunchComplete(): void {
  try {
    localStorage.setItem(FIRST_LAUNCH_KEY, '1')
  } catch {
    // ignore
  }
}
