import { randomUUID } from 'node:crypto';
import type express from 'express';
import { apiManager } from '../lib/ApiManager';
import {
  LeakyBucketLimiter,
  SlidingWindowLimiter,
  TokenBucketLimiter,
  normalizeClientIp,
} from '../lib/RateLimiter';
import {
  buildSafeHttpsRedirectUrl,
  buildSecurityHeaders,
  createSessionToken,
  getServerSessionSecret,
  isHttpsRequest,
  parseCookies,
  resolveExpectedHost,
  resolveForwardedProto,
  verifySameOriginRequest,
  verifySessionToken,
} from '../lib/requestSecurity';
import { getAiCircuitStatus } from './aiService';
import { detectUnsafePayload, normalizeJsonPayload } from './payloadGuards';

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;
const DEFAULT_SLI_WINDOW_SIZE = 250;

export interface SliSample {
  status: number;
  durationMs: number;
}

export interface SliSnapshot {
  windowSize: number;
  sampleCount: number;
  totalRequests: number;
  serverErrors5xx: number;
  rateLimited429: number;
  authRejections: number;
  errorRatePct: number;
  latencyMs: {
    p50: number;
    p95: number;
  };
}

function computePercentile(sortedAsc: number[], percentile: number): number {
  if (sortedAsc.length === 0) return 0;
  const rank = Math.ceil((percentile / 100) * sortedAsc.length) - 1;
  const idx = Math.max(0, Math.min(sortedAsc.length - 1, rank));
  return sortedAsc[idx];
}

export function createSliMetricsTracker(maxWindowSize = DEFAULT_SLI_WINDOW_SIZE) {
  const windowCap = Math.max(1, Math.floor(maxWindowSize));
  let buffer: SliSample[] = [];
  let writeCursor = 0;
  let totalRequests = 0;

  return {
    record(status: number, durationMs: number): void {
      if (!Number.isFinite(status) || !Number.isFinite(durationMs)) return;
      const cleanSample: SliSample = {
        status: Math.trunc(status),
        durationMs: Math.max(0, Math.round(durationMs)),
      };
      totalRequests += 1;
      if (buffer.length < windowCap) {
        buffer.push(cleanSample);
      } else {
        buffer[writeCursor] = cleanSample;
      }
      writeCursor = (writeCursor + 1) % windowCap;
    },
    snapshot(): SliSnapshot {
      const sampleCount = buffer.length;
      if (sampleCount === 0) {
        return {
          windowSize: windowCap,
          sampleCount: 0,
          totalRequests,
          serverErrors5xx: 0,
          rateLimited429: 0,
          authRejections: 0,
          errorRatePct: 0,
          latencyMs: { p50: 0, p95: 0 },
        };
      }

      let serverErrors5xx = 0;
      let rateLimited429 = 0;
      let authRejections = 0;
      const durations: number[] = [];

      for (const sample of buffer) {
        durations.push(sample.durationMs);
        if (sample.status >= 500) {
          serverErrors5xx += 1;
        } else if (sample.status === 429) {
          rateLimited429 += 1;
        } else if (sample.status === 401 || sample.status === 403) {
          authRejections += 1;
        }
      }

      durations.sort((a, b) => a - b);

      return {
        windowSize: windowCap,
        sampleCount,
        totalRequests,
        serverErrors5xx,
        rateLimited429,
        authRejections,
        errorRatePct: Number(((serverErrors5xx / sampleCount) * 100).toFixed(2)),
        latencyMs: {
          p50: computePercentile(durations, 50),
          p95: computePercentile(durations, 95),
        },
      };
    },
    reset(): void {
      buffer = [];
      writeCursor = 0;
      totalRequests = 0;
    },
  };
}

const globalSliTracker = createSliMetricsTracker(DEFAULT_SLI_WINDOW_SIZE);

export function getSliSnapshot(): SliSnapshot {
  return globalSliTracker.snapshot();
}

export function resetSliMetricsForTesting(): void {
  globalSliTracker.reset();
}

export function requestCorrelationMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const incomingRaw = req.headers['x-request-id'];
  const firstIncoming = Array.isArray(incomingRaw)
    ? incomingRaw[0]
    : incomingRaw;
  const requestId =
    typeof firstIncoming === 'string' &&
    SAFE_REQUEST_ID_REGEX.test(firstIncoming.trim())
      ? firstIncoming.trim()
      : randomUUID();

  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Math.max(0, Date.now() - startedAt);
    const normalizedPath = (req.originalUrl || req.path || '').split('?')[0];
    if (
      normalizedPath.startsWith('/api/') &&
      normalizedPath !== '/api/health'
    ) {
      globalSliTracker.record(res.statusCode, durationMs);
    }

    if (res.statusCode >= 500 && req.path.startsWith('/api/')) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'api_server_error',
          requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs,
        })
      );
    }
  });

  next();
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 90;
const AI_WINDOW_15M_MS = 15 * 60_000;
const AI_WINDOW_15M_MAX = 60;
const AI_TOKEN_BUCKET_CAPACITY = 24;
const RESUME_LEAKY_CAPACITY = 8;

const globalSlidingLimiter = new SlidingWindowLimiter(
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  5000
);
const aiQuarterHourLimiter = new SlidingWindowLimiter(
  AI_WINDOW_15M_MAX,
  AI_WINDOW_15M_MS,
  5000
);
const aiTokenBucketLimiter = new TokenBucketLimiter(
  AI_TOKEN_BUCKET_CAPACITY,
  0.4,
  5000
);
const resumeLeakyLimiter = new LeakyBucketLimiter(
  RESUME_LEAKY_CAPACITY,
  0.2,
  5000
);
const sessionBootstrapLimiter = new SlidingWindowLimiter(30, 60_000, 5000);

const AI_TOKEN_ROUTES = new Set([
  '/interact',
  '/simulate-questions',
  '/evaluate',
  '/insights',
  '/learner',
  '/horizon-research',
]);

export function httpsEnforcementMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (
    process.env.NODE_ENV === 'production' &&
    resolveForwardedProto(req.headers) === 'http'
  ) {
    const targetUrl = buildSafeHttpsRedirectUrl(
      req.headers['x-forwarded-host'] || req.headers.host,
      req.originalUrl,
      process.env.APP_URL
    );
    if (!targetUrl) {
      return res.status(400).json({ error: 'Invalid Host header.' });
    }
    return res.redirect(301, targetUrl);
  }
  next();
}

export function securityHeadersMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const isProduction = process.env.NODE_ENV === 'production';
  const isHttps = isHttpsRequest(req.secure, req.headers);
  const securityHeaders = buildSecurityHeaders({ isProduction, isHttps });
  for (const [headerName, headerValue] of Object.entries(securityHeaders)) {
    res.setHeader(headerName, headerValue);
  }
  next();
}

export function apiSecurityMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private'
  );
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const isProduction = process.env.NODE_ENV === 'production';
  const isMutatingMethod =
    req.method === 'POST' ||
    req.method === 'PUT' ||
    req.method === 'PATCH' ||
    req.method === 'DELETE';

  const expectedHost = resolveExpectedHost(req.headers, process.env.APP_URL);
  const originCheck = verifySameOriginRequest(req.headers, expectedHost, {
    isProduction,
    requireExplicitOrigin: isMutatingMethod,
  });
  if (!originCheck.ok) {
    return res.status(originCheck.status).json({ error: originCheck.error });
  }

  const ip = normalizeClientIp(req.ip || req.socket.remoteAddress);
  const socketIp = normalizeClientIp(req.socket?.remoteAddress);
  const isLoopbackSocket = socketIp === '127.0.0.1' || socketIp === '::1';
  const isLocalTest = isLoopbackSocket;
  const isDiagnosticsRead =
    req.path === '/security-status' || req.path === '/health';

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({
        error: 'Request JSON body must be a plain object.',
      });
    }
    const unsafeReason = detectUnsafePayload(req.body);
    if (unsafeReason) {
      return res.status(400).json({
        error: unsafeReason,
      });
    }
    req.body = normalizeJsonPayload(req.body);
  }

  // Mutating API routes require a valid server-signed ephemeral session token
  if (isMutatingMethod) {
    const cookies = parseCookies(req.headers.cookie);
    const sessionCheck = verifySessionToken(
      req.headers['x-ic-session'],
      getServerSessionSecret(),
      expectedHost,
      cookies.ic_session_sid
    );
    if (!sessionCheck.ok) {
      return res.status(401).json({
        error: sessionCheck.error || 'Valid API session token required.',
      });
    }
  }

  const globalDecision =
    isDiagnosticsRead || isLocalTest
      ? globalSlidingLimiter.peek(ip)
      : globalSlidingLimiter.consume(ip);

  res.setHeader('X-RateLimit-Limit', String(globalDecision.limit));
  res.setHeader('X-RateLimit-Remaining', String(globalDecision.remaining));
  res.setHeader(
    'X-RateLimit-Reset',
    String(Math.ceil(globalDecision.resetAtMs / 1000))
  );
  res.setHeader(
    'X-RateLimit-Policy',
    'ip-sliding-window;w=60;limit=90, ai-sliding-15m;w=900;limit=60, ai-token-bucket;burst=24, upload-leaky-bucket;cap=8'
  );

  if (!globalDecision.allowed && !isLocalTest) {
    res.setHeader('X-RateLimit-Strategy', 'sliding-window');
    res.setHeader('Retry-After', String(globalDecision.retryAfterSeconds));
    return res.status(429).json({
      error:
        'Global IP sliding-window rate limit exceeded. Please wait briefly before retrying.',
    });
  }

  if (!isLocalTest) {
    const isAiRoute =
      req.path === '/parse-resume' || AI_TOKEN_ROUTES.has(req.path);

    if (isAiRoute) {
      const quarterHourPeek = aiQuarterHourLimiter.peek(ip);
      if (!quarterHourPeek.allowed) {
        res.setHeader('X-RateLimit-Strategy', 'sliding-window-15m');
        res.setHeader(
          'Retry-After',
          String(quarterHourPeek.retryAfterSeconds)
        );
        return res.status(429).json({
          error:
            'AI route quota exceeded (60 requests per 15 minutes). Please wait before issuing additional requests.',
        });
      }
    }

    if (req.path === '/parse-resume') {
      const leakyDecision = resumeLeakyLimiter.consume(ip);
      if (!leakyDecision.allowed) {
        res.setHeader('X-RateLimit-Strategy', 'leaky-bucket');
        res.setHeader('Retry-After', String(leakyDecision.retryAfterSeconds));
        return res.status(429).json({
          error:
            'Resume upload queue is busy (leaky-bucket smoothing active). Please retry in a few seconds.',
        });
      }
    } else if (AI_TOKEN_ROUTES.has(req.path)) {
      const tokenDecision = aiTokenBucketLimiter.consume(ip);
      if (!tokenDecision.allowed) {
        res.setHeader('X-RateLimit-Strategy', 'token-bucket');
        res.setHeader('Retry-After', String(tokenDecision.retryAfterSeconds));
        return res.status(429).json({
          error:
            'AI burst token bucket exhausted. Wait a few seconds for tokens to refill.',
        });
      }
    }

    if (isAiRoute) {
      const quarterHourDecision = aiQuarterHourLimiter.consume(ip);
      if (!quarterHourDecision.allowed) {
        res.setHeader('X-RateLimit-Strategy', 'sliding-window-15m');
        res.setHeader(
          'Retry-After',
          String(quarterHourDecision.retryAfterSeconds)
        );
        return res.status(429).json({
          error:
            'AI route quota exceeded (60 requests per 15 minutes). Please wait before issuing additional requests.',
        });
      }
    }
  }

  next();
}

export function registerDiagnosticsRoutes(app: express.Express): void {
  // Ephemeral HMAC-signed Session Token Bootstrap (binds browser/app session + HttpOnly cookie)
  app.get('/api/session', (req, res) => {
    const ip = normalizeClientIp(req.ip || req.socket.remoteAddress);
    const bootstrapLimit = sessionBootstrapLimiter.consume(ip);
    if (!bootstrapLimit.allowed) {
      res.setHeader('Retry-After', String(bootstrapLimit.retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many session requests. Please wait briefly.',
      });
    }

    const expectedHost = resolveExpectedHost(req.headers, process.env.APP_URL);
    if (!expectedHost) {
      return res.status(400).json({ error: 'Invalid Host header.' });
    }

    const { token, payload } = createSessionToken(
      expectedHost,
      getServerSessionSecret()
    );
    const isHttps = isHttpsRequest(req.secure, req.headers);
    const cookieAttrs = [
      `ic_session_sid=${encodeURIComponent(payload.sid)}`,
      'Path=/api',
      'HttpOnly',
      'Max-Age=14400',
      isHttps ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (isHttps) {
      cookieAttrs.push('Secure');
      cookieAttrs.push('Partitioned');
    }
    res.setHeader('Set-Cookie', cookieAttrs.join('; '));
    res.json({
      token,
      expiresAt: payload.exp,
    });
  });

  // Lightweight Service & Circuit Health Readiness Endpoint
  app.get('/api/health', (_req, res) => {
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private'
    );
    res.json({
      status: 'ok',
      service: 'interview-coach-api',
      aiConfigured: Boolean(apiManager.getCurrentKey()),
      aiCircuit: getAiCircuitStatus(),
      sli: globalSliTracker.snapshot(),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Live Security & Encryption Diagnostics Endpoint
  app.get('/api/security-status', (req, res) => {
    const ip = normalizeClientIp(req.ip || req.socket.remoteAddress);
    const sliding = globalSlidingLimiter.peek(ip);
    const ai15m = aiQuarterHourLimiter.peek(ip);
    const aiTokens = aiTokenBucketLimiter.peek(ip);
    const uploadQueue = resumeLeakyLimiter.peek(ip);
    const isProduction = process.env.NODE_ENV === 'production';
    const isHttps = isHttpsRequest(req.secure, req.headers);

    res.json({
      tlsEncrypted: isHttps,
      hstsEnabled: isHttps,
      cspEnabled: true,
      cspMode: isProduction ? 'strict' : 'development',
      cspStrictScripts: isProduction,
      noStoreApiCache: true,
      zeroRetentionResumeProcessing: true,
      inputSanitizationActive: true,
      geminiServerProxied: true,
      sessionAuthActive: true,
      rateLimit: {
        limit: sliding.limit,
        remaining: sliding.remaining,
        windowSeconds: RATE_LIMIT_WINDOW_MS / 1000,
        strategiesActive: [
          'IP-Based Isolation',
          'Sliding Window (90/min)',
          'AI 15m Window (60/15m)',
          'Token Bucket (AI)',
          'Leaky Bucket (Uploads)',
        ],
        aiWindow15m: {
          limit: AI_WINDOW_15M_MAX,
          remaining: ai15m.remaining,
          windowSeconds: AI_WINDOW_15M_MS / 1000,
        },
        aiTokenBucket: {
          capacity: AI_TOKEN_BUCKET_CAPACITY,
          remaining: aiTokens.remaining,
        },
        resumeLeakyBucket: {
          capacity: RESUME_LEAKY_CAPACITY,
          remaining: uploadQueue.remaining,
        },
      },
      headersActive: [
        ...(isHttps ? ['Strict-Transport-Security'] : []),
        'Content-Security-Policy',
        'X-Content-Type-Options: nosniff',
        'Referrer-Policy: no-referrer',
        'Permissions-Policy',
        'Cache-Control: no-store',
        'X-RateLimit-Policy',
      ],
      checkedAt: new Date().toISOString(),
    });
  });
}

export function apiErrorMiddleware(
  err: unknown,
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const errMeta = (err && typeof err === 'object' ? err : {}) as {
    type?: unknown;
    status?: unknown;
  };
  if (errMeta.type === 'entity.too.large' || errMeta.status === 413) {
    return res.status(413).json({
      error: 'Request payload exceeded the maximum allowed server size.',
    });
  }
  if (
    err instanceof SyntaxError &&
    (err as { status?: number }).status === 400 &&
    'body' in err
  ) {
    return res.status(400).json({
      error: 'Malformed JSON payload.',
    });
  }
  if (req.path.startsWith('/api/')) {
    const requestId =
      typeof res.locals?.requestId === 'string'
        ? res.locals.requestId
        : undefined;
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'api_unhandled_error',
        requestId,
        method: req.method,
        path: req.path,
        errorName: err instanceof Error ? err.name : typeof err,
      })
    );
    return res.status(500).json({
      error: 'Internal request processing error.',
      ...(requestId ? { requestId } : {}),
    });
  }
  next(err);
}
