SOW 00/11/01/01: Real-time Authentication (Gateway Integration Package)

Adds the standalone Node 22 + TypeScript real-time authentication check, OpenTofu/OpenAPI specs, Vitest test suite, and documentation ready to integrate into SOW 00/11/01.

### What's included
- **Gateway Check (`src/gateway/`)**:
  - `cognito-verifier.ts`: Zero-dependency RS256 JWKS verifier (`node:crypto` + `fetch`) enforcing raw `Authorization: <ID token>` (no `Bearer ` prefix) and `token_use === "id"`.
  - `realtime-auth.ts`: Per-call `authenticateRealTime` pipeline with `HttpMeetingForestVerifier` (no caching) and `buildDownstreamHeaders` (strips spoofable identity headers and forwards `{ sub, name, email, verifiedAt }`).
  - `lambda-handler.ts`: AWS Lambda entry point returning Safi Gateway `application/problem+json` refusals (`401` `not-signed-in`, `403` `not-verified`, `503` `unavailable` fail-closed).
- **Infrastructure & API Specs**:
  - `infra/realtime-auth.tf`: OpenTofu variables, Lambda environment variables, and "One way out" egress notes.
  - `openapi/gateway-auth-responses.yaml`: OpenAPI 3.2 `application/problem+json` refusal definitions.
- **Tests & Documentation**:
  - `tests/realtime-auth.test.ts`: Vitest suite covering SOW tests `A01`–`A07` and 3 rule-breaking tests (`A10-1` to `A10-3`).
  - `GATEWAY_GUIDE.md`: New `Real-time authentication` section.
  - `INTEGRATION_GUIDE.md`: Step-by-step instructions for integrating into `00/11/01`, wiring the Meeting Forest verification endpoint, and running live tests `A01`–`A10`.
  - `AI_LOG.md`: Work log (no secrets or tokens).
