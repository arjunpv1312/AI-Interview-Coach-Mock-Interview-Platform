import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { apiManager } from '../src/lib/ApiManager';
import {
  getAiCircuitStatus,
  resetAiQuotaCircuitForTesting,
} from '../src/server/aiService';
import {
  apiErrorMiddleware,
  apiSecurityMiddleware,
  registerDiagnosticsRoutes,
  requestCorrelationMiddleware,
  securityHeadersMiddleware,
} from '../src/server/securityMiddleware';
import { registerInterviewRoutes } from '../src/server/routes/interviewRoutes';
import { registerCoachingRoutes } from '../src/server/routes/coachingRoutes';

function createReliabilityTestApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(requestCorrelationMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', apiSecurityMiddleware);
  registerDiagnosticsRoutes(app);
  registerInterviewRoutes(app);
  registerCoachingRoutes(app);

  app.get('/api/test-boom', () => {
    throw new Error('Synthetic internal secret-bearing failure');
  });

  app.use(apiErrorMiddleware);
  return app;
}

test('Server provides /api/health, X-Request-Id correlation propagation, Partitioned HTTPS cookies, and safe 500 error responses', async () => {
  resetAiQuotaCircuitForTesting();
  const app = createReliabilityTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. /api/health readiness payload + valid caller X-Request-Id echo
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { 'X-Request-Id': 'trace-client-01' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-request-id'), 'trace-client-01');
    assert.ok(
      (healthRes.headers.get('cache-control') || '').includes('no-store')
    );
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.status, 'ok');
    assert.equal(health.service, 'interview-coach-api');
    assert.equal(typeof health.uptimeSeconds, 'number');
    assert.ok(health.aiCircuit && typeof health.aiCircuit === 'object');

    // 2. Invalid X-Request-Id characters are rejected and replaced with a fresh UUID
    const dirtyRes = await fetch(`${baseUrl}/api/health`, {
      headers: { 'X-Request-Id': 'bad value with spaces!' },
    });
    assert.equal(dirtyRes.status, 200);
    const generatedId = dirtyRes.headers.get('x-request-id') || '';
    assert.match(
      generatedId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );

    // 3. HTTPS /api/session issues SameSite=None; Secure; Partitioned HttpOnly cookie
    const httpsSessRes = await fetch(`${baseUrl}/api/session`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(httpsSessRes.status, 200);
    const setCookie = httpsSessRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=None'));
    assert.ok(setCookie.includes('Secure'));
    assert.ok(setCookie.includes('Partitioned'));

    // 4. Unhandled API errors return 500 JSON with requestId without exposing exception message
    const boomRes = await fetch(`${baseUrl}/api/test-boom`, {
      headers: { 'X-Request-Id': 'boom-trace-999' },
    });
    assert.equal(boomRes.status, 500);
    assert.equal(boomRes.headers.get('x-request-id'), 'boom-trace-999');
    const boomBody = (await boomRes.json()) as Record<string, unknown>;
    assert.equal(boomBody.error, 'Internal request processing error.');
    assert.equal(boomBody.requestId, 'boom-trace-999');
    assert.ok(!JSON.stringify(boomBody).includes('secret-bearing'));
  } finally {
    resetAiQuotaCircuitForTesting();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('Shared Gemini quota circuit breaker short-circuits repeated upstream 429 calls and emits Retry-After', async (t) => {
  resetAiQuotaCircuitForTesting();
  const app = createReliabilityTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  let outboundGeminiCalls = 0;
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith(baseUrl)) {
      outboundGeminiCalls++;
      return new Response(
        JSON.stringify({
          error: {
            code: 429,
            message: 'ResourceExhausted: Quota limit exceeded',
            status: 'RESOURCE_EXHAUSTED',
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return prevFetch(input, init);
  }) as typeof fetch;

  try {
    t.mock.method(apiManager, 'getCurrentKey', () => 'circuit-breaker-test-key');
    t.mock.method(apiManager, 'getKeysLength', () => 1);
    t.mock.method(apiManager, 'nextKey', () => '');

    const sessRes = await fetch(`${baseUrl}/api/session`);
    const { token } = (await sessRes.json()) as { token: string };
    const cookiePair =
      (sessRes.headers.get('set-cookie') || '').split(';')[0]?.trim() || '';
    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-IC-Session': token,
      ...(cookiePair ? { Cookie: cookiePair } : {}),
    };

    // First call hits upstream once and opens the circuit on 429
    const interactRes = await fetch(`${baseUrl}/api/interact`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ company: 'Stripe', role: 'Backend Engineer' }),
    });
    assert.equal(interactRes.status, 429);
    assert.equal(outboundGeminiCalls, 1);
    assert.ok(Number(interactRes.headers.get('retry-after')) >= 1);

    const circuit = getAiCircuitStatus();
    assert.equal(circuit.open, true);
    assert.ok(circuit.retryAfterSeconds >= 1);

    // Health endpoint exposes open circuit state without leaking key material
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = (await healthRes.json()) as {
      aiCircuit: { open: boolean; retryAfterSeconds: number };
    };
    assert.equal(health.aiCircuit.open, true);

    // Subsequent call to another endpoint (/api/insights) must fail fast with ZERO additional Gemini fetch calls
    const insightsRes = await fetch(`${baseUrl}/api/insights`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ userDetails: 'SWE', historyStr: 'test' }),
    });
    assert.equal(insightsRes.status, 429);
    assert.equal(outboundGeminiCalls, 1);
    assert.ok(Number(insightsRes.headers.get('retry-after')) >= 1);
    const insightsBody = (await insightsRes.json()) as Record<string, unknown>;
    assert.equal(insightsBody.code, 'QUOTA_CIRCUIT_OPEN');
  } finally {
    globalThis.fetch = prevFetch;
    resetAiQuotaCircuitForTesting();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('apiSecurityMiddleware enforces rate limits on spoofed Host: localhost from non-loopback sockets', () => {
  const sendMiddleware = (remoteAddress: string, forwardedIp: string) => {
    const headers: Record<string, string> = {};
    let nextCalled = false;
    const req = {
      method: 'GET',
      path: '/rate-check',
      ip: forwardedIp,
      headers: { host: 'localhost:3000' },
      socket: { remoteAddress },
    } as unknown as express.Request;
    const res: {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      status: (code: number) => typeof res;
      json: () => typeof res;
    } = {
      statusCode: 200,
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = String(value);
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    };
    apiSecurityMiddleware(
      req,
      res as unknown as express.Response,
      () => {
        nextCalled = true;
      }
    );
    return { nextCalled, remaining: Number(headers['x-ratelimit-remaining']) };
  };

  // Non-loopback remoteAddress with spoofed Host: localhost must still consume quota (90 -> 89 -> 88)
  const first = sendMiddleware('203.0.113.77', '203.0.113.77');
  const second = sendMiddleware('203.0.113.77', '203.0.113.77');
  assert.equal(first.nextCalled, true);
  assert.equal(second.nextCalled, true);
  assert.equal(first.remaining, 89);
  assert.equal(second.remaining, 88);
});
