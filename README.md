# NovaMarket Authentication Service

Identity, credentials, authentication sessions, and account security for NovaMarket. Built with Fastify, TypeScript, Prisma, PostgreSQL, Redis, and RabbitMQ.

## Responsibilities

- Registration, login, logout, and session refresh.
- Secure access, refresh, verification, and sudo authentication cookies.
- CSRF validation for cookie-authenticated state changes.
- Password recovery/reset and email/phone verification.
- Session listing/revocation, TOTP two-factor authentication, and recovery codes.
- Internal token validation and trusted service-to-service endpoints.
- Admin invitation acceptance and seller activation support.

## Gateway boundary additions

- Require the shared high-entropy `INTERNAL_SERVICE_TOKEN` on every Auth HTTP route except public health probes.
- Keep explicit internal-route authentication and use constant-time token comparison.
- Configure the API Gateway to strip client-supplied internal-token headers and inject its server-side credential.
- Keep Auth on a private network; the service token does not replace network isolation.

## Main route groups

- `/auth/*`: registration, login, refresh/logout, verification, password recovery, and invitation acceptance.
- `/account/*`: profile-security operations, sessions, and 2FA controls.
- `/internal/*`: gateway token/CSRF validation and authenticated internal operations.

Exact methods and schemas are defined in `src/routes/` and `src/route.ts`.

## Requirements

- Node.js 22+, npm, PostgreSQL, Redis, and RabbitMQ.

## Local setup

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

## Build and test

```bash
npm run build
npm run test:run
npm run prisma:deploy
npm start
```

Default port: `3001`.

## Configuration and security

Configure `DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL`, `PORT`, cookie policy, provider settings, the shared `INTERNAL_SERVICE_TOKEN`, and the TOTP encryption key. Never commit secrets or log credentials, tokens, or recovery codes.

The Gateway is the public entry point. Keep this service private. User profile data, addresses, and preferences belong to `Nova_user_service`; this service owns identity and authentication.

## CI

GitHub Actions installs private dependencies, generates Prisma Client, builds TypeScript, and runs Vitest. Actions requires read access to the private NovaMarket npm packages.
