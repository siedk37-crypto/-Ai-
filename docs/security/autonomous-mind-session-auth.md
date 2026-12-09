# Autonomous Mind execution: session-auth migration

**Status:** In progress — security prerequisite identified  
**Target branch:** `feat/autonomous-mind-session-auth`  
**Base:** `main`  
**Scope:** Replace the per-execution PIN in the Sadeem browser UI with an authenticated server session, without exposing the Autonomous Mind API token.

## Verified current behavior

- `index.html` displays an execution PIN input and sends `execution_pin` to `POST /api/autonomous-mind`.
- `api/autonomous-mind.js` compares that value with the server-side `SADEEM_EXECUTION_SECRET` using a timing-safe comparison.
- `server/autonomous-mind/client.js` reads `AUTONOMOUS_MIND_API_URL` and `AUTONOMOUS_MIND_API_TOKEN` from the server environment and sends the bearer token only from the server.
- The API route rejects requests when the execution secret is missing or incorrect.
- The inspected application source did not reveal an established user identity/session provider (e.g. Supabase Auth, Firebase Auth, Clerk, or Auth0). This is a source inspection finding, not proof that no provider exists outside this repository.

## Security decision

Do **not** remove the PIN check or replace it with a browser-generated identifier, localStorage flag, public shared header, CORS rule, or a Vercel deployment-protection bypass secret. None of those proves which user is making the request.

Vercel Deployment Protection can restrict access to a deployment, but it is not by itself an application-level per-user authorization contract for this API route.

## Intended target flow

1. User authenticates through an actual identity provider (or an existing trusted Sadeem login, if one is identified).
2. The server verifies the provider-issued identity/session on every execution request.
3. The server checks an explicit authorization claim/allowlist for Autonomous Mind execution.
4. The browser sends only the objective and bounded context; it never sends an Autonomous Mind bearer token or a shared execution secret.
5. The Sadeem server calls Autonomous Mind using server-only `AUTONOMOUS_MIND_API_TOKEN`.
6. The route enforces request size limits, rate limits, CSRF protection for cookie sessions, and no-store responses.

## Required implementation gates

- Identify and verify the identity provider and its server-side token/session verification mechanism.
- Define who is authorized to execute goals; authentication alone must not imply execution permission.
- Add tests for missing, invalid, expired, and unauthorized sessions; CSRF; rate limiting; and ensuring secrets never appear in browser responses or source.
- Preserve ordinary chat and the existing local-memory storage contract.
- Keep the current PIN guard in place until the replacement session authorization is deployed and verified.
- Do not merge or deploy to Production without review and explicit approval.

## Configuration boundary

The following remain server-only environment variables:

- `AUTONOMOUS_MIND_API_URL`
- `AUTONOMOUS_MIND_API_TOKEN`

`SADEEM_EXECUTION_SECRET` is a temporary legacy guard and should be retired only in the same change that installs and verifies the replacement identity/session authorization. No secret values belong in source control or frontend code.

## Open prerequisite

The repository currently does not establish which login/identity provider should be trusted. Select or identify that provider before implementing session verification. Do not invent an identity contract or claim the endpoint is protected by user identity until it is actually verified.
