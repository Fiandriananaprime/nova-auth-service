# TESTING — nova_auth_service

## Stack and scope
- TypeScript / Fastify 5 / Prisma, Vitest 5.
- Tests cover authentication business logic, sessions, 2FA/TOTP, CSRF, security utilities, seller activation, admin invitations, internal service authentication, and route contracts.
- Verified on 2026-12-16: `npx vitest run` -> **11 files, 74 tests passed**; `npm run build` passes.

## Commands
```bash
npm ci
npx vitest run
npm run build
```

## Test inventory
| File | Coverage |
| --- | --- |
| `tests/auth-service.test.ts` (new) | Registration/login/refresh/logout/service validation with mocked repositories and helpers. |
| `tests/session-service.test.ts` (new) | Session creation/lookup/revocation and expiry behavior. |
| `tests/security-utils.test.ts` (new) | Token/hash/encryption helpers, TOTP encryption key handling, edge inputs. |
| `tests/csrf-middleware.test.ts` (new) | CSRF token/cookie/header checks and safe-method handling. |
| `tests/route-endpoints.test.ts` (new) | Route registration and auth/CSRF pre-handler contracts using real Fastify routes with stubbed controllers. |
| `tests/admin-invitation.test.ts` | Admin invitation acceptance rules and expiry/state checks. |
| `tests/auth-flow.test.ts` | Existing end-to-end auth flow tests. |
| `tests/auth-phone-verification.test.ts` | Existing phone verification/resend flow tests. |
| `tests/internal-service-auth.test.ts` | Internal service token failures, forged token, valid token, health exemptions. |
| `tests/seller-activation.test.ts` | Seller activation and role update behavior. |
| `tests/two-factor.test.ts` | 2FA setup/verification existing coverage. |

## Endpoint map covered
- Auth: `POST /api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/refresh`, `/api/auth/me`, `/api/auth/forgot-password`, `/api/auth/email/verify`, `/api/auth/email/resend-verification`, `/api/auth/sms/resend-verification`, `GET /api/auth/csrf`, `POST /api/auth/admin-invitation/accept`.
- Account: `/api/account/profile`, `/api/account/sessions`, `/api/account/2fa`.
- Internal: `/internal/validate`, `/internal/admin-accounts`, `/internal/admin-accounts/:id/status` (UUID/query validation).
- Probe: `/health` (internal auth exemption).

## Environment and test configuration
- `vitest.config.ts` sets a base64 32-byte test `TOTP_ENCRYPTION_KEY` (`AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`) because 2FA tests failed on missing key during the baseline audit.
- Internal token tests use a test-only token of at least 32 bytes (`test-internal-service-token-with-more-than-32-bytes`).
- `tests/**/*.test.js` duplicates and `dist` are excluded by `vitest.config.ts`.
- Prisma-backed code is exercised through mocked repositories/clients; no database connection is opened.

## Mocks and isolation
- Repository and mail/SMS/event collaborators are `vi.fn()` mocks.
- Route tests register `@fastify/cookie`, use real middleware/schemas/error handling, and stub controller methods; `app.hasRoute` checks route presence without printing the full route tree.
- Tests restore env values and close Fastify apps after each case.

## Known gaps and limitations
- No real PostgreSQL, SMTP, SMS provider, RabbitMQ, or gRPC integration is started.
- Route tests validate registration, middleware, validation, and selected responses; deeper business behavior is covered by service unit tests rather than full HTTP-DB flows.
- Browser/UI behavior is outside this repository.

## Coverage method
- No enforced coverage threshold. `npx vitest run --coverage` works after adding `@vitest/coverage-v8`; not currently a dependency.
