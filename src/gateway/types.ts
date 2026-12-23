// Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.

/**
 * Configuration for the Gateway real-time authentication check.
 * All values come from environment variables / SSM / Secrets Manager
 * provisioned by OpenTofu in the same AWS account and Region as the Gateway.
 * Never hardcode secrets or tokens in source files.
 */
export interface GatewayAuthConfig {
  /** Amazon Cognito User Pool issuer URL (e.g. https://cognito-idp.<region>.amazonaws.com/<poolId>) */
  cognitoIssuer: string;
  /** Expected Cognito App Client ID (audience / client_id) */
  cognitoClientId: string;
  /** Base URL or verification endpoint for Safi Meeting Forest Chat */
  meetingForestEndpoint: string;
  /** Request timeout in milliseconds for external checks (fail-closed on timeout) */
  checkTimeoutMs: number;
  /** Optional header name used to forward verified identity to downstream APIs */
  verifiedIdentityHeader?: string;
}

/**
 * Verified caller identity passed from the Gateway to downstream APIs.
 * Matches the Safi Gateway caller shape ({ sub, name, email }).
 */
export interface VerifiedCallerIdentity {
  sub: string;
  name: string;
  email: string;
  verifiedAt: string;
}

/**
 * RFC 9457 / Safi Gateway problem+json refusal shape.
 */
export interface ProblemDetails {
  type: 'not-signed-in' | 'not-verified' | 'unavailable';
  title: string;
  status: 401 | 403 | 503;
  errors?: unknown[];
}

/**
 * Result of the real-time authentication check.
 */
export type AuthCheckResult =
  | {
      allowed: true;
      identity: VerifiedCallerIdentity;
    }
  | {
      allowed: false;
      statusCode: 401 | 403 | 503;
      problem: ProblemDetails;
    };

/**
 * Minimal Cognito ID token claims needed for sign-in validation.
 * Per Safi Gateway guide, only ID tokens (token_use === "id") are accepted.
 */
export interface CognitoClaims {
  sub: string;
  iss: string;
  exp: number;
  nbf?: number;
  token_use: string;
  aud?: string;
  client_id?: string;
  'cognito:username'?: string;
  name?: string;
  email?: string;
}

/**
 * Contract for validating Cognito ID tokens.
 */
export interface CognitoVerifier {
  verifyIdToken(token: string): Promise<CognitoClaims | null>;
}

/**
 * Contract for checking real-time verification in Safi Meeting Forest Chat.
 * Must perform a live check on every call (no caching that outlives revocation).
 */
export interface MeetingForestVerifier {
  /**
   * Returns true if the signed-in caller is currently verified in Meeting Forest,
   * false if not verified. Throws on network/timeout/5xx errors so the Gateway fails closed (503).
   */
  isCallerVerified(callerSub: string, idToken: string): Promise<boolean>;
}

/**
 * Incoming Gateway request shape.
 */
export interface GatewayRequest {
  headers: Record<string, string | undefined>;
  routeKey?: string;
  requestId?: string;
}
