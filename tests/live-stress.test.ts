import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function isServerReachable(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(`${BASE_URL}/api/security-status`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function bootstrapSession(): Promise<{
  token: string;
  cookieHeader: string;
}> {
  const res = await fetch(`${BASE_URL}/api/session`);
  assert.equal(res.status, 200, `Expected /api/session 200, got ${res.status}`);
  const data = (await res.json()) as { token?: string; expiresAt?: number };
  assert.ok(data.token && typeof data.token === 'string');
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0]?.trim() || '';
  return {
    token: data.token,
    cookieHeader: cookiePair,
  };
}

test('Live server security headers, session auth, payload guards, binary checks, and stress suite', async (t) => {
  const reachable = await isServerReachable();
  if (!reachable) {
    t.skip(`Dev server not reachable at ${BASE_URL}; skipping live HTTP stress tests.`);
    return;
  }

  await t.test('Security headers and /api/security-status contract', async () => {
    const res = await fetch(`${BASE_URL}/api/security-status`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, private');
    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes('https://fonts.googleapis.com'));
    assert.ok(!csp.includes('https:;'));
    assert.ok(csp.includes("form-action 'self'"));
    assert.ok(res.headers.get('x-ratelimit-limit'));

    const body = (await res.json()) as Record<string, any>;
    assert.equal(body.cspEnabled, true);
    assert.equal(body.inputSanitizationActive, true);
    assert.equal(body.zeroRetentionResumeProcessing, true);
    assert.equal(body.sessionAuthActive, true);

    if (BASE_URL.startsWith('http://')) {
      assert.equal(body.tlsEncrypted, false);
      assert.equal(body.hstsEnabled, false);
      assert.equal(res.headers.get('strict-transport-security'), null);
      assert.ok(!body.headersActive.includes('Strict-Transport-Security'));
    }

    const httpsRes = await fetch(`${BASE_URL}/api/security-status`, {
      headers: { 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(httpsRes.status, 200);
    assert.equal(
      httpsRes.headers.get('strict-transport-security'),
      'max-age=31536000; includeSubDomains; preload'
    );
    assert.ok(
      httpsRes.headers.get('content-security-policy')?.includes('upgrade-insecure-requests')
    );
    const httpsBody = (await httpsRes.json()) as Record<string, any>;
    assert.equal(httpsBody.tlsEncrypted, true);
    assert.equal(httpsBody.hstsEnabled, true);
    assert.ok(httpsBody.headersActive.includes('Strict-Transport-Security'));
  });

  await t.test('Enforces ephemeral session tokens and rejects cross-origin / mismatched requests', async () => {
    const unauthRes = await fetch(`${BASE_URL}/api/interact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company: 'Google', role: 'SWE' }),
    });
    assert.equal(unauthRes.status, 401);

    const forgedRes = await fetch(`${BASE_URL}/api/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-IC-Session': 'forged.signature',
      },
      body: JSON.stringify({ company: 'Google', role: 'SWE' }),
    });
    assert.equal(forgedRes.status, 401);

    const session = await bootstrapSession();

    const crossOriginRes = await fetch(`${BASE_URL}/api/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        'X-IC-Session': session.token,
      },
      body: JSON.stringify({ company: 'Google', role: 'SWE' }),
    });
    assert.equal(crossOriginRes.status, 403);

    const crossSiteFetchRes = await fetch(`${BASE_URL}/api/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'cross-site',
        'X-IC-Session': session.token,
      },
      body: JSON.stringify({ company: 'Google', role: 'SWE' }),
    });
    assert.equal(crossSiteFetchRes.status, 403);

    const mismatchedCookieRes = await fetch(`${BASE_URL}/api/interact`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-IC-Session': session.token,
        Cookie: 'ic_session_sid=tampered_sid_value',
      },
      body: JSON.stringify({ company: 'Google', role: 'SWE' }),
    });
    assert.equal(mismatchedCookieRes.status, 401);
  });

  const session = await bootstrapSession();
  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-IC-Session': session.token,
    ...(session.cookieHeader ? { Cookie: session.cookieHeader } : {}),
  };

  await t.test('Rejects prototype pollution, $ operators, non-object JSON roots, deep nesting, and >2MB bodies', async () => {
    const postRaw = async (rawBody: string, path = '/api/interact') =>
      fetch(`${BASE_URL}${path}`, {
        method: 'POST',
        headers: authHeaders,
        body: rawBody,
      });

    for (const malicious of [
      '{"__proto__":{"polluted":true}}',
      '{"constructor":{"prototype":{"polluted":true}}}',
      '{"company":"Google","filter":{"$ne":null}}',
      '["root","array","rejected"]',
      'null',
      '"primitive"',
      '{malformed-json',
    ]) {
      const res = await postRaw(malicious);
      assert.equal(res.status, 400, `Expected 400 for body ${malicious}, got ${res.status}`);
    }

    let nested: any = { leaf: 'x' };
    for (let i = 0; i < 15; i++) nested = { wrap: nested };
    const deepRes = await postRaw(JSON.stringify(nested));
    assert.equal(deepRes.status, 400);

    const huge = JSON.stringify({ company: 'Google', role: 'SWE', pad: 'A'.repeat(2_200_000) });
    const largeRes = await postRaw(huge);
    assert.equal(largeRes.status, 413);
  });

  await t.test('Rejects disguised executables and invalid files on /api/parse-resume', async () => {
    const upload = async (fileName: string, buf: Buffer, mimeType: string) =>
      fetch(`${BASE_URL}/api/parse-resume`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          fileName,
          mimeType,
          base64Data: buf.toString('base64'),
        }),
      });

    const peRes = await upload('resume.pdf', Buffer.from('MZ\x90\x00fake-exe'), 'application/pdf');
    assert.equal(peRes.status, 400);

    const elfRes = await upload('resume.txt', Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02]), 'text/plain');
    assert.equal(elfRes.status, 400);

    const shRes = await upload('notes.txt', Buffer.from('#!/bin/bash\nrm -rf /\n'), 'text/plain');
    assert.equal(shRes.status, 400);

    const fakePdf = await upload('fake.pdf', Buffer.from('not actually a pdf'), 'application/pdf');
    assert.equal(fakePdf.status, 400);

    const fakeDocx = await upload('fake.docx', Buffer.from('not actually a zip'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    assert.equal(fakeDocx.status, 400);

    const docRes = await upload('legacy.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]), 'application/msword');
    assert.equal(docRes.status, 400);

    const binRes = await upload('payload.exe', Buffer.from('hello'), 'application/octet-stream');
    assert.equal(binRes.status, 400);

    const malformedB64Res = await fetch(`${BASE_URL}/api/parse-resume`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        fileName: 'resume.pdf',
        mimeType: 'application/pdf',
        base64Data: 'not-valid-base64!!!@@@',
      }),
    });
    assert.equal(malformedB64Res.status, 400);
  });

  await t.test('Returns clean JSON 404 for unknown /api/* endpoints without stack traces', async () => {
    const res = await fetch(`${BASE_URL}/api/nonexistent-endpoint-check`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ test: true }),
    });
    assert.equal(res.status, 404);
    const data = (await res.json()) as Record<string, any>;
    assert.equal(data.error, 'API endpoint not found.');
  });

  await t.test('Handles type-confusion inputs across AI endpoints without 500 TypeError crashes', async () => {
    const endpoints = [
      {
        path: '/api/interact',
        payload: {
          company: 12345,
          role: { malicious: true },
          type: ['Technical'],
          difficulty: null,
          experience: 'not-a-number',
          history: 'not-an-array',
          focusTopics: { inject: 'test' },
        },
      },
      {
        path: '/api/simulate-questions',
        payload: {
          company: null,
          role: 999,
          experience: -50,
          difficulty: ['Hard'],
        },
      },
      {
        path: '/api/evaluate',
        payload: {
          company: {},
          role: [],
          type: 42,
          difficulty: 'Medium',
          experience: NaN,
          history: [{ role: 'interviewer', text: 'Hi' }, { role: 123, text: { a: 1 } }],
        },
      },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${BASE_URL}${ep.path}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(ep.payload),
      });
      assert.ok(
        res.status === 200 ||
          res.status === 400 ||
          res.status === 429 ||
          res.status === 502 ||
          res.status === 503,
        `Unexpected status ${res.status} on ${ep.path}`
      );
      const text = await res.text();
      assert.ok(!text.includes('TypeError:'), `Leaked TypeError on ${ep.path}: ${text}`);
      if (ep.path === '/api/evaluate') {
        const parsed = JSON.parse(text) as Record<string, any>;
        if (res.status === 200) {
          assert.equal(typeof parsed.overallScore, 'number');
          assert.ok(!parsed.error);
        } else if (res.status >= 500 || res.status === 429) {
          assert.equal(parsed.error, true);
          assert.equal(parsed.overallScore, undefined);
        }
      }
    }
  });

  await t.test('Concurrent burst test (12 parallel diagnostic requests stay healthy)', async () => {
    const startedAt = Date.now();
    const results = await Promise.all(
      Array.from({ length: 12 }, () => fetch(`${BASE_URL}/api/security-status`))
    );
    const elapsedMs = Date.now() - startedAt;
    assert.ok(elapsedMs < 5000, `Concurrent burst took too long: ${elapsedMs}ms`);
    for (const res of results) {
      assert.equal(res.status, 200);
    }
  });
});
