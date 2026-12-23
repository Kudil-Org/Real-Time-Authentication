<!-- Copyright 2026 Lotus AI Works LLC. Proprietary and confidential. -->
<!-- NOTE: Merge the "Real-time authentication" section below into the existing GATEWAY_GUIDE.md from SOW 00/11/01. -->

# Gateway Guide

## Real-time authentication

Every call to the Gateway—including calls to the Gateway's own API and calls from MCP servers or AI agents—must pass two checks on every request before any backend API runs:

1. **Sign-in** through the existing Amazon Cognito (ID token).
2. **Real-time verification** through the existing Safi Meeting Forest Chat.

### Becoming verified

1. Sign in with your Meeting Forest account at `https://k4bo1x8hq5.execute-api.us-east-1.amazonaws.com/v1/` to obtain an **ID token** (valid for 60 minutes).
2. Complete verification in **Safi Meeting Forest Chat** using the verification flow provided by Lotus AI Works LLC.
3. Send the raw ID token in the `Authorization` header (`Authorization: <ID token>`, **without** `"Bearer "`) on every request to the Gateway.

*(Confirm with Lotus AI Works LLC whether any additional in-app action is required to mark a caller verified in Meeting Forest.)*

### The check

When a request arrives at the Gateway:

1. The Gateway extracts the raw ID token from `Authorization: <ID token>` (rejecting missing tokens, `"Bearer "` prefixes, or malformed headers with `401`).
2. **Step 2 (Sign-in):** The Gateway validates the RS256 signature, expiration (`exp`), issuer (`iss`), audience (`aud`), and `token_use === "id"` against the existing Amazon Cognito JWKS endpoint. Access tokens are refused (`401`).
3. **Step 3 (Real-time verification):** On **every call** (with no caching across requests), the Gateway queries the existing **Safi Meeting Forest Chat** endpoint (`MEETING_FOREST_ENDPOINT`) over HTTPS with a strict timeout (`AUTH_CHECK_TIMEOUT_MS`, default `3000` ms) to confirm that the caller (`sub`) is verified at that exact moment.
4. **Fail closed:** If Cognito or Meeting Forest is unreachable, times out, or returns an unexpected error, the Gateway refuses the call with `503` before routing to any backend API.

### What an API receives

Backend APIs behind the Gateway do not perform sign-in or verification checks themselves. Before forwarding a passing request:

- The Gateway **strips** any caller-supplied identity headers (`x-verified-identity`, `x-verified-caller-id`, `x-verified-caller-name`, `x-verified-caller-email`, `x-caller-sub`) so callers cannot spoof identity.
- The Gateway **injects** the verified identity derived from the validated Cognito ID token and Meeting Forest confirmation:
  - `x-verified-identity`: JSON object `{ "sub": "...", "name": "...", "email": "...", "verifiedAt": "<RFC 3339 UTC>" }`
  - `x-verified-caller-id`: the caller's Cognito `sub`
  - `x-verified-caller-name`: the caller's verified display name
  - `x-verified-caller-email`: the caller's verified email

### Refusals

All refusals return `application/problem+json` in the Safi Gateway shape `{"type": "<short code>", "title": "<sentence>", "status": <HTTP status>}`:

| HTTP Status | `type` | Meaning to a caller |
| --- | --- | --- |
| `401` | `not-signed-in` | No token, `"Bearer "` prefix used, access token instead of ID token, expired token, or token from another sign-in. |
| `403` | `not-verified` | The caller is signed in with a valid ID token, but is **not currently verified** through Safi Meeting Forest Chat. |
| `503` | `unavailable` | The API behind the route could not be reached, **or** the Cognito / Meeting Forest verification check could not be completed (fail closed). |

### Testing

- **As a verified caller:** Set `$env:SAFI_TOKEN` (PowerShell) or `SAFI_TOKEN` (bash) to the verified caller's ID token and call `GET <gateway>/sample/hello` with `Authorization: $SAFI_TOKEN` (no `"Bearer "`). The call returns `200` with `{"greeting": "...", "caller": {"sub": "...", "name": "...", "email": "..."}}`.
- **As an unverified caller:** Call the same endpoint with the signed-in-but-unverified caller's ID token. The Gateway refuses the call with `403` (`type: "not-verified"`) and the backend API does not run.
- **Real-time revocation (`A03`):** Call as the verified caller (`200`), end verification in Meeting Forest, and immediately repeat the call with the same ID token (`403`).
- **Live suite:** Run `npx vitest run` against the live AWS Gateway bring-up (never against mocks/emulators for handover evidence).
