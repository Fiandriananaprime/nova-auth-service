# Google and Facebook OAuth setup

The auth service exposes two public browser endpoints:

- The Auth service exposes `GET /api/auth/oauth/:provider/start` and `GET /api/auth/oauth/:provider/callback` (`google` or `facebook`).
- The public browser API is the gateway: `GET /auth/oauth/:provider/start` and `GET /auth/oauth/:provider/callback`. Configure every provider redirect URI to the public gateway URL, for example `https://api.example.com/auth/oauth/google/callback`.

The start endpoint accepts optional `success_redirect` and `failure_redirect` query parameters used by the Buyer and Seller frontends. Both values must use an origin listed in `OAUTH_ALLOWED_REDIRECT_ORIGINS`; otherwise the request is rejected with `OAUTH_REDIRECT_NOT_ALLOWED`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Google OAuth web client credentials |
| `GOOGLE_OAUTH_REDIRECT_URI` | Exact callback URL declared in Google Cloud Console |
| `FACEBOOK_OAUTH_CLIENT_ID`, `FACEBOOK_OAUTH_CLIENT_SECRET` | Facebook Login app credentials |
| `FACEBOOK_OAUTH_REDIRECT_URI` | Exact callback URL declared in Meta for Developers |
| `FACEBOOK_GRAPH_VERSION` | Optional Graph API version, default `v20.0` |
| `OAUTH_SUCCESS_REDIRECT_URL` | Frontend URL after a successful login |
| `OAUTH_FAILURE_REDIRECT_URL` | Default frontend URL that receives `?oauth_error=<code>` |
| `OAUTH_ALLOWED_REDIRECT_ORIGINS` | Comma-separated frontend origins allowed as `success_redirect` / `failure_redirect` (for example `http://localhost:5173,http://localhost:5174`) |

A provider is disabled (HTTP 503 from the service, error redirect from the browser controller) while one of its three credentials is missing.

## Provider console steps

Google Cloud Console:
1. Create an OAuth 2.0 Client ID of type **Web application**.
2. Add the authorized redirect URI from `GOOGLE_OAUTH_REDIRECT_URI`.
3. Enable the OpenID Connect / Google Identity userinfo endpoints (default for Google OAuth).
4. Configure the OAuth consent screen with the `openid`, `email` and `profile` scopes.

Meta for Developers:
1. Create or select a Facebook app and add **Facebook Login**.
2. Enable **Client OAuth Login** and **Web OAuth Login**.
3. Add the exact callback URL to **Valid OAuth Redirect URIs**.
4. Request `email` and `public_profile` permissions. Users who refuse the email permission cannot sign in, because no verified identity key exists.

## Safety rules

- The flow stores a random state value in Redis for 10 minutes and binds it to an HttpOnly, SameSite=Lax cookie. State is single-use.
- Google requests use PKCE (`S256`); Facebook uses the standard state-protected authorization-code flow.
- Returning users are resolved by `(provider, provider_account_id)`.
- A new email creates a buyer account with a random unusable password. Google accounts with `email_verified=true` are marked verified.
- Existing accounts are linked automatically only when Google proves `email_verified=true`. Facebook never proves email ownership, so an existing email returns `OAUTH_ACCOUNT_EXISTS` instead of being linked.
- Suspended accounts are rejected. Provider tokens are never logged or stored.
- Error redirects contain stable codes only: `oauth_denied`, `oauth_failed`, `OAUTH_NOT_CONFIGURED`, `OAUTH_STATE_INVALID`, `OAUTH_ACCOUNT_EXISTS`, `OAUTH_EMAIL_REQUIRED`, `OAUTH_REDIRECT_NOT_ALLOWED`, etc.

## Migration

Apply `prisma/migrations/20261217090000_add_oauth_accounts/migration.sql` with `npm run prisma:deploy` before enabling the endpoints.
