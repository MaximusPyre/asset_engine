# Manticore Accounts worker

Google Sign-In, cloud inventory sync (R2 zip snapshots), and server-authoritative diamond wallets.

## Endpoints

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/api/auth/google` | — | Exchange GIS `credential` JWT for session token |
| GET | `/api/auth/me` | Bearer | Refresh user + wallet + sync meta |
| POST | `/api/auth/logout` | Bearer | Revoke session |
| GET/PUT | `/api/sync` | Bearer | Download/upload full vault zip |
| GET | `/api/wallet` | Bearer | Diamond balance |
| POST | `/api/wallet/spend` | Bearer | Spend diamonds (AI features) |
| POST | `/api/wallet/grant` | Bearer | Idempotent grant (IAP, Pro monthly) |

New Google accounts receive **0 diamonds**. No free starter or ad grants on the server ledger.

See `OPERATOR-TODO.md` § **2c** for deploy steps.
