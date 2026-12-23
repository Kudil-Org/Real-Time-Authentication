// Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.

import { CognitoJwksVerifier } from './cognito-verifier.js';
import {
  authenticateRealTime,
  buildDownstreamHeaders,
  HttpMeetingForestVerifier,
} from './realtime-auth.js';
import type { GatewayAuthConfig, GatewayRequest } from './types.js';

function loadConfigFromEnv(): GatewayAuthConfig {
  const cognitoIssuer = process.env.COGNITO_ISSUER ?? '';
  const cognitoClientId = process.env.COGNITO_CLIENT_ID ?? '';
  const meetingForestEndpoint = process.env.MEETING_FOREST_ENDPOINT ?? '';
  const checkTimeoutMs = Number(process.env.AUTH_CHECK_TIMEOUT_MS ?? '3000');

  return {
    cognitoIssuer,
    cognitoClientId,
    meetingForestEndpoint,
    checkTimeoutMs: Number.isFinite(checkTimeoutMs) ? checkTimeoutMs : 3000,
    verifiedIdentityHeader:
      process.env.VERIFIED_IDENTITY_HEADER ?? 'x-verified-identity',
  };
}

/**
 * Gateway Lambda entry point for real-time authentication.
 * Returns Safi Gateway `application/problem+json` refusals on 401/403/503.
 */
export async function handler(event: {
  headers?: Record<string, string | undefined>;
  routeKey?: string;
  requestContext?: { requestId?: string };
}) {
  const config = loadConfigFromEnv();

  if (
    !config.cognitoIssuer ||
    !config.cognitoClientId ||
    !config.meetingForestEndpoint
  ) {
    return {
      statusCode: 503,
      headers: { 'content-type': 'application/problem+json' },
      body: JSON.stringify({
        type: 'unavailable',
        title: 'Gateway authentication configuration is incomplete.',
        status: 503,
      }),
    };
  }

  const request: GatewayRequest = {
    headers: event.headers ?? {},
    routeKey: event.routeKey,
    requestId: event.requestContext?.requestId,
  };

  const cognitoVerifier = new CognitoJwksVerifier(
    config.cognitoIssuer,
    config.cognitoClientId,
    config.checkTimeoutMs,
  );
  const meetingForestVerifier = new HttpMeetingForestVerifier(config);

  const result = await authenticateRealTime(
    request,
    cognitoVerifier,
    meetingForestVerifier,
  );

  if (!result.allowed) {
    return {
      statusCode: result.statusCode,
      headers: { 'content-type': 'application/problem+json' },
      body: JSON.stringify(result.problem),
    };
  }

  const downstreamHeaders = buildDownstreamHeaders(
    request.headers,
    result.identity,
    config.verifiedIdentityHeader,
  );

  return {
    statusCode: 200,
    identity: result.identity,
    downstreamHeaders,
  };
}
