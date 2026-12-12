import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { apiManager } from '../src/lib/ApiManager';
import {
  apiErrorMiddleware,
  apiSecurityMiddleware,
  httpsEnforcementMiddleware,
  registerDiagnosticsRoutes,
  securityHeadersMiddleware,
} from '../src/server/securityMiddleware';
import { registerResumeRoutes } from '../src/server/routes/resumeRoutes';
import { registerInterviewRoutes } from '../src/server/routes/interviewRoutes';
import { registerCoachingRoutes } from '../src/server/routes/coachingRoutes';

function createTestApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(httpsEnforcementMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '2mb' }));

  registerDiagnosticsRoutes(app);
  app.use('/api', apiSecurityMiddleware);
  registerResumeRoutes(app);
  registerInterviewRoutes(app);
  registerCoachingRoutes(app);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
  app.use(apiErrorMiddleware);
  return app;
}

async function withTestServer(
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = createTestApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function issueSessionHeaders(baseUrl: string): Promise<Record<string, string>> {
  const res = await fetch(`${baseUrl}/api/session`);
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token: string };
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0]?.trim() || '';
  return {
    'Content-Type': 'application/json',
    'X-IC-Session': data.token,
    ...(cookiePair ? { Cookie: cookiePair } : {}),
  };
}

test('Ephemeral Express server enforces HTTPS redirects, cookie flags, JSON syntax errors, and 413 limits', async () => {
  await withTestServer(async (baseUrl) => {
    const prevEnv = process.env.NODE_ENV;
    const prevAppUrl = process.env.APP_URL;
    try {
      process.env.NODE_ENV = 'production';
      process.env.APP_URL = 'https://app.example.com';

      const redirectRes = await fetch(`${baseUrl}/setup?tab=resume`, {
        headers: {
          'X-Forwarded-Proto': 'http',
          'X-Forwarded-Host': 'app.example.com',
        },
        redirect: 'manual',
      });
      assert.equal(redirectRes.status, 301);
      assert.equal(
        redirectRes.headers.get('location'),
        'https://app.example.com/setup?tab=resume'
      );

      const mismatchedProdHost = await fetch(`${baseUrl}/setup?tab=resume`, {
        headers: { 'X-Forwarded-Proto': 'http' },
        redirect: 'manual',
      });
      assert.equal(mismatchedProdHost.status, 400);

      const badHostRes = await fetch(`${baseUrl}/api/security-status`, {
        headers: {
          'X-Forwarded-Proto': 'http',
          Host: 'evil.example/inject',
        },
        redirect: 'manual',
      });
      assert.equal(badHostRes.status, 400);
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
    }

    const httpsSessionRes = await fetch(`${baseUrl}/api/session`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(httpsSessionRes.status, 200);
    const httpsCookie = httpsSessionRes.headers.get('set-cookie') || '';
    assert.ok(httpsCookie.includes('HttpOnly'));
    assert.ok(httpsCookie.includes('SameSite=None'));
    assert.ok(httpsCookie.includes('Secure'));

    const headers = await issueSessionHeaders(baseUrl);
    const badJsonRes = await fetch(`${baseUrl}/api/interact`, {
      method: 'POST',
      headers,
      body: '{"company":"Stripe",',
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = (await badJsonRes.json()) as { error?: string };
    assert.equal(badJsonBody.error, 'Malformed JSON payload.');

    const oversizedBody = JSON.stringify({ pad: 'x'.repeat(2_200_000) });
    const tooLargeRes = await fetch(`${baseUrl}/api/interact`, {
      method: 'POST',
      headers,
      body: oversizedBody,
    });
    assert.equal(tooLargeRes.status, 413);
  });
});

test('/api/parse-resume validates text bounds, container headers, and file types deterministically', async (t) => {
  await withTestServer(async (baseUrl) => {
    t.mock.method(apiManager, 'getCurrentKey', () => 'test-unit-dummy-key');
    const headers = await issueSessionHeaders(baseUrl);

    const postResume = (payload: Record<string, unknown>) =>
      fetch(`${baseUrl}/api/parse-resume`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

    const nonStringText = await postResume({
      fileName: 'resume.txt',
      mimeType: 'text/plain',
      textContent: { bad: true },
    });
    assert.equal(nonStringText.status, 400);

    const hugeText = await postResume({
      fileName: 'resume.txt',
      mimeType: 'text/plain',
      textContent: 'A'.repeat(200_001),
    });
    assert.equal(hugeText.status, 400);

    const legacyDoc = await postResume({
      fileName: 'cv.doc',
      mimeType: 'application/msword',
      textContent: 'hello',
    });
    assert.equal(legacyDoc.status, 400);

    const unsupportedExt = await postResume({
      fileName: 'binary.exe',
      mimeType: 'application/octet-stream',
      textContent: 'hello',
    });
    assert.equal(unsupportedExt.status, 400);

    const emptyBase64 = await postResume({
      fileName: 'cv.pdf',
      mimeType: 'application/pdf',
      base64Data: '   ',
    });
    assert.equal(emptyBase64.status, 400);

    const invalidZipDocx = await postResume({
      fileName: 'cv.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      base64Data: Buffer.from('NOT-PK-HEADER').toString('base64'),
    });
    assert.equal(invalidZipDocx.status, 400);

    const badPdfHeader = await postResume({
      fileName: 'cv.pdf',
      mimeType: 'application/pdf',
      base64Data: Buffer.from('PLAIN_HEADER_MISSING_PDF_TAG').toString('base64'),
    });
    assert.equal(badPdfHeader.status, 400);
  });
});

test('All AI endpoints return structured 503 API_KEY_MISSING contracts when server key is absent', async (t) => {
  await withTestServer(async (baseUrl) => {
    t.mock.method(apiManager, 'getCurrentKey', () => '');
    const headers = await issueSessionHeaders(baseUrl);

    const endpoints: Array<{ path: string; body: Record<string, unknown> }> = [
      { path: '/api/parse-resume', body: { fileName: 'cv.txt', textContent: 'TypeScript engineer' } },
      { path: '/api/interact', body: { company: 'Google', role: 'SWE' } },
      { path: '/api/simulate-questions', body: { company: 'Stripe', role: 'Backend' } },
      { path: '/api/evaluate', body: { company: 'Meta', role: 'SWE', history: [] } },
      { path: '/api/insights', body: { userDetails: 'SWE', historyStr: '' } },
      { path: '/api/learner', body: { topic: 'Distributed Locks' } },
      { path: '/api/horizon-research', body: { topic: 'Post-Silicon Architectures' } },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(ep.body),
      });
      assert.equal(res.status, 503, `Expected 503 for ${ep.path}, got ${res.status}`);
      const json = (await res.json()) as { code?: string };
      assert.equal(json.code, 'API_KEY_MISSING', `Expected API_KEY_MISSING for ${ep.path}`);
    }
  });
});
