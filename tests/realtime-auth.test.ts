// Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.

/**
 * Vitest scaffolding for SOW 00/11/01/01 (Tests A01-A10 + 3 rule-breaking tests),
 * aligned with Safi Gateway's `Authorization: <ID token>` and `application/problem+json` spec.
 *
 * IMPORTANT (SOW p. 12):
 * These local unit tests verify the Gateway check logic and refusal rules in isolation.
 * For handover, ALL ten tests (A01-A10) MUST be run live against the developer's
 * AWS bring-up, the existing Amazon Cognito, and the existing Safi Meeting Forest Chat.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  authenticateRealTime,
  buildDownstreamHeaders,
} from '../src/gateway/realtime-auth.js';
import type {
  CognitoClaims,
  CognitoVerifier,
  MeetingForestVerifier,
} from '../src/gateway/types.js';

function makeClaims(overrides: Partial<CognitoClaims> = {}): CognitoClaims {
  return {
    sub: 'caller-sub-001',
    iss: 'https://cognito-idp.us-east-1.amazonaws.com/examplePool',
    exp: Math.floor(Date.now() / 1000) + 3600,
    token_use: 'id',
    name: 'Verified Caller',
    email: 'verified@example.com',
    ...overrides,
  };
}

function makeGatewayPipeline(
  cognitoVerifier: CognitoVerifier,
  meetingForestVerifier: MeetingForestVerifier,
  downstreamApi: (identityHeader: string | undefined) => { statusCode: number; body: string },
) {
  return async (headers: Record<string, string | undefined>) => {
    const auth = await authenticateRealTime(
      { headers },
      cognitoVerifier,
      meetingForestVerifier,
    );
    if (!auth.allowed) {
      return {
        statusCode: auth.statusCode,
        headers: { 'content-type': 'application/problem+json' },
        body: JSON.stringify(auth.problem),
      };
    }

    const forwarded = buildDownstreamHeaders(headers, auth.identity);
    return downstreamApi(forwarded['x-verified-identity']);
  };
}

describe('SOW 00/11/01/01 Real-time Authentication', () => {
  it('A01: verified caller passes and sample_hello greets the caller', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims({ name: 'Alice' }),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => true,
    };
    const sampleHello = vi.fn((rawIdentity?: string) => {
      const id = JSON.parse(rawIdentity ?? '{}') as { name?: string };
      return { statusCode: 200, body: `Hello, ${id.name}` };
    });

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleHello);
    const res = await callGateway({ authorization: 'valid-id-token' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('Hello, Alice');
    expect(sampleHello).toHaveBeenCalledTimes(1);
  });

  it('A02: signed in but not verified is refused with 403 and API code does not run', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims(),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => false,
    };
    const sampleHello = vi.fn(() => ({ statusCode: 200, body: 'should-not-run' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleHello);
    const res = await callGateway({ authorization: 'valid-unverified-id-token' });

    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body)).toMatchObject({ type: 'not-verified', status: 403 });
    expect(sampleHello).not.toHaveBeenCalled();
  });

  it('A03: real time — verified caller passes, then after verification ends next call is refused', async () => {
    let currentlyVerified = true;
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims(),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => currentlyVerified,
    };
    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleApi);

    const first = await callGateway({ authorization: 'valid-id-token' });
    expect(first.statusCode).toBe(200);

    currentlyVerified = false;

    const second = await callGateway({ authorization: 'valid-id-token' });
    expect(second.statusCode).toBe(403);
    expect(sampleApi).toHaveBeenCalledTimes(1);
  });

  it('A04: no token, expired token, or access token is refused with 401', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async (tok) =>
        tok === 'access-token' ? makeClaims({ token_use: 'access' }) : null,
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: vi.fn(async () => true),
    };
    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleApi);

    expect((await callGateway({})).statusCode).toBe(401);
    expect((await callGateway({ authorization: 'expired-or-foreign' })).statusCode).toBe(401);
    expect((await callGateway({ authorization: 'access-token' })).statusCode).toBe(401);
    expect(meetingForest.isCallerVerified).not.toHaveBeenCalled();
    expect(sampleApi).not.toHaveBeenCalled();
  });

  it('A05: fail closed — unreachable Meeting Forest refuses every call with 503 and API does not run', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims(),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => {
        throw new Error('ECONNREFUSED');
      },
    };
    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleApi);
    const res = await callGateway({ authorization: 'valid-id-token' });

    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body)).toMatchObject({ type: 'unavailable', status: 503 });
    expect(sampleApi).not.toHaveBeenCalled();
  });

  it('A06: every API behind Gateway gains the check without changing API code', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims({ name: 'Bob' }),
    };
    let verified = true;
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => verified,
    };

    const secondSampleApi = vi.fn((rawId?: string) => {
      const id = JSON.parse(rawId ?? '{}') as { name?: string };
      return { statusCode: 200, body: `second:${id.name}` };
    });

    const callSecondApi = makeGatewayPipeline(cognito, meetingForest, secondSampleApi);
    expect((await callSecondApi({ authorization: 'tok' })).statusCode).toBe(200);

    verified = false;
    expect((await callSecondApi({ authorization: 'tok' })).statusCode).toBe(403);
    expect(secondSampleApi).toHaveBeenCalledTimes(1);
  });

  it('A07: caller cannot spoof verified identity headers in a request', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () =>
        makeClaims({ sub: 'real-sub', name: 'Real Caller', email: 'real@example.com' }),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: async () => true,
    };
    const downstream = vi.fn((rawId?: string) => ({
      statusCode: 200,
      body: rawId ?? '',
    }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, downstream);
    const res = await callGateway({
      authorization: 'valid-id-token',
      'x-verified-identity': JSON.stringify({ sub: 'admin-spoof', name: 'Admin' }),
      'X-Verified-Caller-Id': 'admin-spoof',
    });

    const parsed = JSON.parse(res.body) as { sub: string; name: string; email: string };
    expect(parsed.sub).toBe('real-sub');
    expect(parsed.name).toBe('Real Caller');
    expect(parsed.email).toBe('real@example.com');
  });

  it('A10-1 (Rule-breaker): fails closed with 503 if Cognito itself is unreachable', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => {
        throw new Error('Network timeout reaching Cognito JWKS');
      },
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: vi.fn(async () => true),
    };
    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleApi);
    const res = await callGateway({ authorization: 'valid-id-token' });

    expect(res.statusCode).toBe(503);
    expect(meetingForest.isCallerVerified).not.toHaveBeenCalled();
    expect(sampleApi).not.toHaveBeenCalled();
  });

  it('A10-2 (Rule-breaker): rejects Bearer-prefixed Authorization header with 401', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: vi.fn(async () => makeClaims()),
    };
    const meetingForest: MeetingForestVerifier = {
      isCallerVerified: vi.fn(async () => true),
    };
    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));

    const callGateway = makeGatewayPipeline(cognito, meetingForest, sampleApi);
    const res = await callGateway({ authorization: 'Bearer valid-id-token' });

    expect(res.statusCode).toBe(401);
    expect(cognito.verifyIdToken).not.toHaveBeenCalled();
    expect(sampleApi).not.toHaveBeenCalled();
  });

  it('A10-3 (Rule-breaker): never caches Meeting Forest verification across calls', async () => {
    const cognito: CognitoVerifier = {
      verifyIdToken: async () => makeClaims(),
    };
    const isCallerVerified = vi
      .fn<MeetingForestVerifier['isCallerVerified']>()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const sampleApi = vi.fn(() => ({ statusCode: 200, body: 'ok' }));
    const callGateway = makeGatewayPipeline(
      cognito,
      { isCallerVerified },
      sampleApi,
    );

    expect((await callGateway({ authorization: 'tok' })).statusCode).toBe(200);
    expect((await callGateway({ authorization: 'tok' })).statusCode).toBe(200);
    expect((await callGateway({ authorization: 'tok' })).statusCode).toBe(403);
    expect(isCallerVerified).toHaveBeenCalledTimes(3);
  });
});
