# NovaMarket Authentication Service

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white) ![Prisma 7](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white) ![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white)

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

## Shared contracts

- `@Fiandriananaprime/nova_api_type` is pinned to exact version `2.0.1` for shared API types.
- Install with `npm ci` (read access to GitHub Packages required) and run `npm test -- --run`.
