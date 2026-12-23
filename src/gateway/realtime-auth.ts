// Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.

import type {
  AuthCheckResult,
  CognitoClaims,
  CognitoVerifier,
  GatewayAuthConfig,
  GatewayRequest,
  MeetingForestVerifier,
  VerifiedCallerIdentity,
} from './types.js';

const IDENTITY_HEADER_STRIP_LIST = [
  'x-verified-caller-id',
  'x-verified-caller-name',
  'x-verified-caller-email',
  'x-verified-identity',
  'x-caller-sub',
];

/**
 * Extracts the raw ID token from the Authorization header (case-insensitive).
 * Per the Safi Gateway specification, the header is `Authorization: <ID token>`
 * with NO "Bearer " prefix. Tokens with spaces or "Bearer " are rejected.
 */
export function extractIdToken(
  headers: Record<string, string | undefined>,
): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'authorization' && typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed || /\s/.test(trimmed)) {
        return null;
      }
      return trimmed;
    }
  }
  return null;
}

/**
 * Strips any caller-supplied identity headers so a caller cannot spoof
 * verified identity (SOW Test A07).
 */
export function stripUntrustedIdentityHeaders(
  headers: Record<string, string | undefined>,
  configuredHeader?: string,
): Record<string, string | undefined> {
  const blocked = new Set(IDENTITY_HEADER_STRIP_LIST);
  if (configuredHeader) {
    blocked.add(configuredHeader.toLowerCase());
  }

  const sanitized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!blocked.has(key.toLowerCase())) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function buildVerifiedIdentity(claims: CognitoClaims): VerifiedCallerIdentity {
  return {
    sub: claims.sub,
    name: claims.name ?? claims['cognito:username'] ?? claims.email ?? claims.sub,
    email: claims.email ?? '',
    verifiedAt: new Date().toISOString(),
  };
}

/**
 * Real-time authentication check executed at the Gateway on every incoming call.
 *
 * Refusals use Safi Gateway's `application/problem+json` shape:
 * - 401 (`not-signed-in`): missing token, Bearer-prefixed, access token, expired, or invalid.
 * - 403 (`not-verified`): signed in with valid ID token, but not verified in Meeting Forest.
 * - 503 (`unavailable`): Cognito or Meeting Forest check could not be completed (fail closed).
 */
export async function authenticateRealTime(
  request: GatewayRequest,
  cognitoVerifier: CognitoVerifier,
  meetingForestVerifier: MeetingForestVerifier,
): Promise<AuthCheckResult> {
  const token = extractIdToken(request.headers);
  if (!token) {
    return {
      allowed: false,
      statusCode: 401,
      problem: {
        type: 'not-signed-in',
        title: 'No token or malformed Authorization header.',
        status: 401,
      },
    };
  }

  let claims: CognitoClaims | null;
  try {
    claims = await cognitoVerifier.verifyIdToken(token);
  } catch {
    return {
      allowed: false,
      statusCode: 503,
      problem: {
        type: 'unavailable',
        title: 'Sign-in verification service could not be reached.',
        status: 503,
      },
    };
  }

  if (!claims || !claims.sub || claims.token_use !== 'id') {
    return {
      allowed: false,
      statusCode: 401,
      problem: {
        type: 'not-signed-in',
        title: 'The sign-in token is invalid, expired, or not an ID token.',
        status: 401,
      },
    };
  }

  let verified: boolean;
  try {
    verified = await meetingForestVerifier.isCallerVerified(claims.sub, token);
  } catch {
    return {
      allowed: false,
      statusCode: 503,
      problem: {
        type: 'unavailable',
        title: 'Real-time verification check could not be completed.',
        status: 503,
      },
    };
  }

  if (!verified) {
    return {
      allowed: false,
      statusCode: 403,
      problem: {
        type: 'not-verified',
        title: 'Caller is signed in but not verified through Meeting Forest.',
        status: 403,
      },
    };
  }

  return {
    allowed: true,
    identity: buildVerifiedIdentity(claims),
  };
}

/**
 * Default HTTP-based Meeting Forest verifier using Node 22 native fetch
 * with strict timeout (fail closed).
 *
 * NOTE: Update the request path/headers/response parsing once Lotus AI Works LLC
 * confirms the exact Safi Meeting Forest Chat verification endpoint contract.
 */
export class HttpMeetingForestVerifier implements MeetingForestVerifier {
  constructor(private readonly config: GatewayAuthConfig) {}

  async isCallerVerified(callerSub: string, idToken: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.checkTimeoutMs);

    try {
      const response = await fetch(this.config.meetingForestEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: idToken,
        },
        body: JSON.stringify({ sub: callerSub }),
        signal: controller.signal,
      });

      if (response.status === 403 || response.status === 404) {
        return false;
      }
      if (!response.ok) {
        throw new Error(`Meeting Forest check failed with status ${response.status}`);
      }

      const data = (await response.json()) as { verified?: boolean };
      return data.verified === true;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Helper to forward the Gateway-verified identity to a downstream API
 * after stripping any caller-supplied identity headers.
 */
export function buildDownstreamHeaders(
  incomingHeaders: Record<string, string | undefined>,
  identity: VerifiedCallerIdentity,
  headerName = 'x-verified-identity',
): Record<string, string | undefined> {
  const clean = stripUntrustedIdentityHeaders(incomingHeaders, headerName);
  return {
    ...clean,
    [headerName]: JSON.stringify(identity),
    'x-verified-caller-id': identity.sub,
    'x-verified-caller-name': identity.name,
    'x-verified-caller-email': identity.email,
  };
}
