# NovaMarket Authentication Service

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white) ![Prisma 7](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white) ![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white)

Identity, credentials, authentication sessions, and account security for NovaMarket. Built with Fastify, TypeScript, Prisma, PostgreSQL, Redis, and RabbitMQ.

## Responsibilities

- Registration, login, logout, and session refresh.
- Access, refresh, verification, and sudo authentication purposes using secure cookies.
- CSRF token validation for cookie-authenticated state changes.
- Password recovery/reset and email/phone verification flows.
- Account security: session listing/revocation, TOTP two-factor authentication, and recovery codes.
- Internal token validation and trusted service-to-service endpoints.
- Admin invitation acceptance and seller activation support.

User profile data, addresses, and preferences belong to `Nova_user_service`; this service owns identity and authentication.

## Main route groups

Routes are registered from `src/routes/` through `src/route.ts`. Important groups include:

- `/auth/*`: registration, login, refresh/logout, verification, password recovery, and invitation acceptance.
- `/account/*`: profile-security operations, sessions, and 2FA controls.
- `/internal/*`: gateway token/CSRF validation and other authenticated internal operations.

Consult the route modules for exact methods, schemas, and prefix composition.

## Requirements

- Node.js 22+
- npm
- PostgreSQL
- Redis
- RabbitMQ

## Local setup

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

Build, test, and production migrations:

```bash
npm run build
npm run test:run
npm run prisma:deploy
npm start
```

Default port: `3001`.

## Configuration

Configure `DATABASE_URL`, `REDIS_URL`, `RABBITMQ_URL`, `PORT`, cookie policy, provider settings, and the shared high-entropy `INTERNAL_SERVICE_TOKEN`. Configure the TOTP encryption key separately. Do not commit secrets.

## Architecture and security

- The API Gateway is the public entry point; keep this service on a private network.
- Internal endpoints require the shared service credential.
- Store identity/session secrets in the configured secure stores; do not log credentials, tokens, or recovery codes.
- Use migrations for schema changes and keep user-owned profile data in the User service.

## Project layout

- `src/routes/`: HTTP route modules.
- `src/controller/`: request orchestration.
- `src/middleware/`: authentication, CSRF, and internal service guards.
- `src/database/` and `prisma/`: persistence and schema.
- `src/config/`: Redis and RabbitMQ configuration.

## CI

GitHub Actions runs dependency installation, Prisma generation, TypeScript build, and Vitest. The workflow requires read access to the private NovaMarket npm packages.
