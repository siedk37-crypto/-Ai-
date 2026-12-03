# Sadeem Chat Engine — Architecture Decision Record

**Status:** Accepted direction; implementation not yet switched into production traffic  
**Date:** 2026-12-03  
**Baseline:** `main` at `8eea3a979f352f8b08b5b7bd8a755c19e98f98f3`

## Decision

Evolve Sadeem into a model-independent assistant product by separating four responsibilities:

1. **Sadeem App (client):** UI, authentication/session identity when introduced, local-device capabilities, and adapters for browser-only data.
2. **Sadeem Chat Engine:** conversation orchestration, request validation, prompt assembly, context policy, tool dispatch, provider selection, cancellation, and normalized responses.
3. **Model Gateway:** provider-specific HTTP/auth/model payload handling, timeouts, retries, error normalization, and capability declarations.
4. **Capability services:** memory retrieval, web research, files, media generation, and future integrations. Each capability has an explicit contract and permission boundary.

This is a service/backend separation, not training a foundation model. The engine still calls configured hosted models (or a future locally hosted model).

## What the repository does today

- The primary UI and much of the client logic live in the large `index.html`.
- The browser calls `POST /api/ai` for chat and other operations.
- `api/ai.js` currently combines status reporting, Tavily search/extract, embeddings, TTS, image/video generation, provider routing, and text chat failover.
- `ai.js` at the repository root is a duplicate/legacy server handler and must not be assumed to be the deployed route.
- The browser stores user-specific memory locally. A server-side engine cannot read that localStorage/IndexedDB by itself; the client must perform retrieval and pass only the permitted, relevant context explicitly.
- The repository currently has no root `package.json` or established server-side test harness on `main`.

## Target request flow

```text
Sadeem UI
  -> Chat API adapter (/api/chat)
    -> Chat Engine
      -> Request / safety / context policy
      -> Intent + capability orchestration
      -> Model Gateway
        -> Gemini | DeepSeek | OpenRouter | Grok | Groq | OpenAI | future local model
      -> Normalized response + diagnostics
  -> UI renderer

Existing /api/ai remains the compatibility endpoint for image, video, TTS,
embeddings, Tavily and any not-yet-migrated operations.
```

## Boundaries and contracts

### Chat Engine owns
- A stable provider-neutral input/output contract.
- Conversation turn orchestration and bounded context assembly.
- Explicit provider routing hints and fallback policy.
- Cancellation propagation through every upstream request.
- Tool/capability invocation only through registered adapters.
- Structured diagnostics that never include secrets or full sensitive prompts by default.

### Model Gateway owns
- Provider credentials, endpoints, model identifiers, request/response translation.
- Provider capability metadata (text, vision, streaming, tools, etc.).
- Timeouts, retry classification, and normalized provider errors.
- No direct access to browser storage or application UI.

### Memory boundary
- Existing local memory remains client-owned during the first migration.
- The browser performs local retrieval and passes selected records as explicitly marked context with source/record identifiers where available.
- The engine must distinguish user message, conversation history, retrieved memory, and external research.
- No silent memory upload, new server persistence, schema migration, embedding rebuild, or deletion is part of this foundation.
- If no memory context is supplied, the assistant must not claim it searched local memory.

### Compatibility
- Keep `POST /api/ai` operational while new chat behavior is tested.
- Preserve existing request/response behavior for image, video, TTS, embedding and Tavily actions.
- Keep the current provider secrets in Vercel; never expose secret values to the browser.
- Do not change localStorage/IndexedDB keys or record shapes as part of engine extraction.

## Proposed module layout

Use dependency-light CommonJS modules to match the current serverless codebase:

- `api/chat.js` — thin HTTP adapter and response serialization.
- `server/chat-engine/index.js` — orchestration entry point.
- `server/chat-engine/contracts.js` — input/output normalization and validation.
- `server/chat-engine/context.js` — bounded context assembly and provenance rules.
- `server/model-gateway/index.js` — provider registry and routing.
- `server/model-gateway/providers/*.js` — one adapter per provider.
- `server/capabilities/registry.js` — explicit capability registration; adapters added incrementally.
- `tests/chat-engine/*.test.js` — contract, routing, cancellation, and regression tests.

These are target paths, not a claim that the modules already exist.

## Migration plan

### Phase 0 — baseline and contracts
- Record the current deployed `/api/ai` behavior and request shapes.
- Inventory every frontend call site and all response fields it consumes.
- Define provider-neutral chat request/response schemas and error taxonomy.
- Establish a minimal Node test command without changing runtime dependencies unnecessarily.
- Resolve the state and intended disposition of existing unmerged PRs before stacking or cherry-picking work.

**Exit gate:** written call-site inventory, contract fixtures, and baseline tests.

### Phase 1 — extract the text-chat engine
- Implement the engine and gateway behind a new `/api/chat` route.
- Initially support text-only requests and the currently configured provider adapters.
- Keep the old `/api/ai` chat route untouched.
- Add a server-side feature flag; default it off.
- Test both routes against identical fixtures and compare normalized outputs in a non-user-facing shadow mode only if it does not duplicate billable provider calls.

**Exit gate:** contract tests, provider routing tests, cancellation tests, and preview HTTP checks pass.

### Phase 2 — connect the UI safely
- Add a client adapter that can switch between legacy and new chat routes by feature flag.
- Keep the legacy route as immediate fallback.
- Preserve current session/message structures and browser-local memory retrieval.
- Test new chat, multi-turn history, memory lookup, stop, retry, edit, and mobile layout in Preview.

**Exit gate:** explicit browser regression checklist passes; no unexplained behavior differences.

### Phase 3 — migrate capabilities
- Move research, files, and media operations one capability at a time behind stable adapters.
- Keep specialized provider capabilities (vision/image/video/audio) routed only to compatible providers.
- Retain compatibility aliases until the UI no longer calls legacy actions.

**Exit gate:** per-capability tests and parity checks pass before each retirement.

### Phase 4 — durable sessions and multi-device memory (separate project)
- Only after a privacy/security design: introduce user identity, database-backed sessions, retention controls, export/delete, and encrypted storage.
- Obtain explicit approval for any server-side memory persistence or migration.
- Keep local-only mode available if desired.

## Non-goals for this change

- Training a new foundation model.
- Replacing the current UI wholesale.
- Moving local memory to a server.
- Changing or deleting local browser data.
- Migrating all image/video/audio/research functions in one release.
- Merging existing draft PRs automatically.
- Deploying to Production.

## Release and safety gates

No merge or Production deployment without explicit user approval. Each phase must have:
- Source review and a clean diff.
- Automated tests with recorded results.
- Preview deployment and HTTP smoke checks.
- Browser-level regression for any changed UI behavior.
- Confirmation that local storage keys, schemas, and records are unchanged.
- A documented rollback path to the legacy `/api/ai` route.

## Open decisions

- Authentication and ownership model for future durable sessions.
- Whether streaming is required in Phase 1 or introduced after the stable non-streaming contract.
- Which provider model IDs are actually enabled in the user's accounts; never infer this from a key name.
- Whether the existing `Deep` secret alias should remain long-term or be normalized to `DEEPSEEK_API_KEY`.
