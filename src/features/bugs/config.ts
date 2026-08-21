/**
 * Bug-ticket worker — in-app reports land here for Cursor agents to claim.
 *
 * Deploy server/manticore-bugs/ then set endpoint + APP_KEY (must match worker secret).
 */
export const BUGS_ENDPOINT: string =
  import.meta.env.VITE_BUGS_ENDPOINT ??
  'https://manticore-bugs.manticoreassetengine.workers.dev'

/** Shared app key the worker checks (X-MAE-App). Must match worker APP_KEY secret. */
export const BUGS_APP_KEY: string =
  import.meta.env.VITE_BUGS_APP_KEY ??
  '7Ek5G572WY6czQCCfyAjbKw33GMRMiwYwHIvNCRU'

export function bugsConfigured(): boolean {
  return BUGS_ENDPOINT.trim().length > 0 && BUGS_APP_KEY.trim().length > 0
}
