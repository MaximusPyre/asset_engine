/**
 * Manticore Accounts worker — Google OAuth, cloud sync, server wallet.
 *
 * Deploy server/manticore-accounts/ then paste the worker URL and the same
 * Google OAuth Web client id used in Cloud Console + wrangler secret.
 */
export const ACCOUNTS_ENDPOINT: string =
  import.meta.env.VITE_ACCOUNTS_ENDPOINT ??
  'https://manticore-accounts.manticoreassetengine.workers.dev'

/** OAuth 2.0 Web client id (Google Cloud Console → Credentials). */
export const GOOGLE_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ??
  '151443637859-epjfcn09ivoqosskeseq0g8rijs9ihso.apps.googleusercontent.com'

export function accountsConfigured(): boolean {
  return ACCOUNTS_ENDPOINT.trim().length > 0 && GOOGLE_CLIENT_ID.trim().length > 0
}
