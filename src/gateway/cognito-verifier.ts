// Copyright 2026 Lotus AI Works LLC. Proprietary and confidential.

import { createPublicKey, createVerify, type JsonWebKey } from 'node:crypto';
import type { CognitoClaims, CognitoVerifier } from './types.js';

interface JwksResponse {
  keys: Array<JsonWebKey & { kid?: string; alg?: string; use?: string }>;
}

interface JwtHeader {
  kid?: string;
  alg?: string;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function parseJsonPart<T>(part: string): T | null {
  try {
    return JSON.parse(decodeBase64Url(part).toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Verifies Cognito RS256 ID tokens against the User Pool's published JWKS endpoint
 * using Node 22 built-in crypto and fetch (no external JWT dependency required).
 *
 * Per Safi Gateway rules:
 * - Only ID tokens (token_use === "id") are accepted; access tokens are refused (401).
 * - Throws on network/timeout errors so the Gateway fails closed with 503.
 */
export class CognitoJwksVerifier implements CognitoVerifier {
  private cachedKeys = new Map<string, JsonWebKey>();

  constructor(
    private readonly issuer: string,
    private readonly expectedClientId: string,
    private readonly timeoutMs = 3000,
  ) {}

  private async fetchJwks(): Promise<void> {
    const jwksUrl = `${this.issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(jwksUrl, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`JWKS fetch failed with status ${res.status}`);
      }
      const data = (await res.json()) as JwksResponse;
      this.cachedKeys.clear();
      for (const key of data.keys ?? []) {
        if (key.kid) {
          this.cachedKeys.set(key.kid, key);
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async verifyIdToken(token: string): Promise<CognitoClaims | null> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    const [headerPart, payloadPart, signaturePart] = parts;
    const header = parseJsonPart<JwtHeader>(headerPart);
    const claims = parseJsonPart<CognitoClaims>(payloadPart);

    if (!header?.kid || header.alg !== 'RS256' || !claims) {
      return null;
    }

    let jwk = this.cachedKeys.get(header.kid);
    if (!jwk) {
      await this.fetchJwks();
      jwk = this.cachedKeys.get(header.kid);
      if (!jwk) {
        return null;
      }
    }

    const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${headerPart}.${payloadPart}`);
    verifier.end();

    const signature = decodeBase64Url(signaturePart);
    if (!verifier.verify(publicKey, signature)) {
      return null;
    }

    if (claims.token_use !== 'id') {
      return null;
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= nowSeconds) {
      return null;
    }
    if (typeof claims.nbf === 'number' && claims.nbf > nowSeconds) {
      return null;
    }

    const normalizedIssuer = this.issuer.replace(/\/$/, '');
    if (claims.iss !== normalizedIssuer) {
      return null;
    }

    const tokenAudience = claims.aud ?? claims.client_id;
    if (this.expectedClientId && tokenAudience !== this.expectedClientId) {
      return null;
    }

    return claims;
  }
}
