<!-- Copyright 2026 Lotus AI Works LLC. Proprietary and confidential. -->

# Integration Guide — SOW 00/11/01/01 (Real-time Authentication)

This repository contains the complete, standalone **Node 22 + TypeScript** real-time authentication module, OpenTofu wiring snippet, OpenAPI 3.2 refusal definitions, `GATEWAY_GUIDE.md` section, and Vitest test suite for **SOW 00/11/01/01**.

It is designed so an engineer or AI agent with access to the **`00/11/01` Gateway repository** and the **existing Cognito / Safi Meeting Forest Chat** endpoints can integrate and verify it without modifying any backend API behind the Gateway.

---

## 1. What Is Included

| File | Purpose |
| --- | --- |
| `src/gateway/types.ts` | TypeScript interfaces for config, Cognito ID claims, `ProblemDetails`, and verifiers |
| `src/gateway/cognito-verifier.ts` | Zero-dependency RS256 JWKS verifier (`node:crypto` + `fetch`), enforces `token_use === "id"` and fails closed (`503`) on network/timeout |
| `src/gateway/realtime-auth.ts` | Per-call `authenticateRealTime` pipeline (`401`/`403`/`503`), `HttpMeetingForestVerifier`, and `buildDownstreamHeaders` (strips spoofed identity headers) |
| `src/gateway/lambda-handler.ts` | AWS Lambda handler reading config from env vars and returning `application/problem+json` refusals |
| `infra/realtime-auth.tf` | OpenTofu variables, Lambda env vars, and "One way out" egress notes |
| `openapi/gateway-auth-responses.yaml` | OpenAPI 3.2 `401` (`not-signed-in`), `403` (`not-verified`), and `503` (`unavailable`) `application/problem+json` schemas |
| `tests/realtime-auth.test.ts` | Vitest suite covering SOW tests `A01`–`A07` and 3 rule-breaking tests (`A10-1` to `A10-3`) |
| `GATEWAY_GUIDE.md` | New `Real-time authentication` section to append to the Gateway guide |

---

## 2. Step-by-Step Integration Into `00/11/01`

### Step 1: Copy Source & Config
1. Copy `src/gateway/*.ts` into the `00/11/01` Gateway Lambda source directory.
2. Ensure the project targets **Node 22** (`nodejs22.x` in AWS Lambda) and TypeScript (`package.json`, `tsconfig.json`). No runtime npm packages are required.

### Step 2: Wire the Real Meeting Forest Endpoint
Open `src/gateway/realtime-auth.ts` and update `HttpMeetingForestVerifier.isCallerVerified(callerSub, idToken)` to match the exact **Safi Meeting Forest Chat** verification API:
- URL / path (`MEETING_FOREST_ENDPOINT`)
- HTTP method & request body/query parameters
- Auth header/signing required by Meeting Forest
- Response field indicating the caller is verified right now

**Critical SOW rules to preserve:**
- **No caching:** Every incoming Gateway request must call Meeting Forest live (`A03`).
- **Fail closed:** Any timeout, network error, or 5xx from Cognito or Meeting Forest must throw so `authenticateRealTime` returns `503` (`unavailable`) and never invokes a backend API (`A05`).

### Step 3: Wire Into the Gateway Entry Point
In the `00/11/01` Gateway request/authorizer handler:
1. Call `authenticateRealTime({ headers, routeKey, requestId }, cognitoVerifier, meetingForestVerifier)` **before** routing to any backend API (including the Gateway's own API).
2. If `!result.allowed`: immediately return `result.statusCode` (`401`, `403`, or `503`) with `Content-Type: application/problem+json` and `JSON.stringify(result.problem)`.
3. If `result.allowed`: pass `buildDownstreamHeaders(request.headers, result.identity)` to the downstream API so spoofed identity headers are stripped (`A07`) and `{ sub, name, email, verifiedAt }` is forwarded.
4. Do **not** modify any backend API behind the Gateway (`A06`).

### Step 4: Update OpenTofu, OpenAPI, & Docs
1. Merge `infra/realtime-auth.tf` variables (`cognito_issuer`, `cognito_client_id`, `meeting_forest_endpoint`, `auth_check_timeout_ms`) into the `00/11/01` OpenTofu stack without changing the Gateway's address.
2. Merge `openapi/gateway-auth-responses.yaml` into the Gateway's OpenAPI 3.2 description (and 3.0 import copy if AWS API Gateway requires it), and register the next version of the Gateway API Template.
3. Append the `Real-time authentication` section from `GATEWAY_GUIDE.md` into the repo's `GATEWAY_GUIDE.md` (filling in the exact user steps for *Becoming verified* in Meeting Forest).

### Step 5: Live Verification & Handover (Required by SOW)
Run the full Vitest suite (`A01`–`A10` + 3 rule-breaking tests) **live** against the deployed AWS Gateway, existing Cognito, and existing Meeting Forest:
- `A01`: Verified caller passes `GET /sample/hello`
- `A02`: Signed-in-but-unverified caller gets `403` (`not-verified`)
- `A03`: Verified caller passes, verification is ended, next call gets `403`
- `A04`: Missing/expired/access/Bearer-prefixed token gets `401` (`not-signed-in`)
- `A05`: Meeting Forest made unreachable → every call gets `503` (`unavailable`), no API runs
- `A06`: Second sample API behind Gateway behaves identically with zero API code changes
- `A07`: Caller-supplied `x-verified-identity` / `x-verified-caller-id` headers are stripped
- `A08`: Zero secrets or Existing Service copies in repo or `AI_LOG.md`
- `A09`: Existing `00/11/01` tests `A01`–`A10` pass with a verified caller
- `A10`: All 3 rule-breaking tests pass live
