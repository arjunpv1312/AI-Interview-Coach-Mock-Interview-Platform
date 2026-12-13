import { createHash } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { GenerateContentParameters, GenerateContentResponse } from '@google/genai';
import { apiManager } from '../lib/ApiManager';

export type RetriedGenerateContentResponse = GenerateContentResponse & {
  _attemptIndex?: number;
  _modelUsed?: string;
};

const aiClientCache = new Map<string, GoogleGenAI>();

const DEFAULT_QUOTA_COOLDOWN_MS = 45_000;
const keyCooldownUntil = new Map<string, number>();

function fingerprintKey(apiKey: string): string {
  return createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
}

function pruneExpiredCooldowns(now = Date.now()): void {
  for (const [fp, until] of keyCooldownUntil.entries()) {
    if (until <= now) {
      keyCooldownUntil.delete(fp);
    }
  }
}

function isQuotaErrorText(errString: string): boolean {
  return (
    errString.includes('429') ||
    errString.includes('Quota') ||
    errString.includes('ResourceExhausted') ||
    errString.includes('Too Many Requests') ||
    errString.includes('QUOTA_CIRCUIT_OPEN')
  );
}

export class AiQuotaCircuitOpenError extends Error {
  readonly code = 'QUOTA_CIRCUIT_OPEN';
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(
      `Gemini quota circuit breaker open; retry after ${retryAfterSeconds}s`
    );
    this.name = 'AiQuotaCircuitOpenError';
    this.retryAfterSeconds = Math.max(1, retryAfterSeconds);
  }
}

export function markKeyQuotaCooldown(
  apiKey: string,
  cooldownMs = DEFAULT_QUOTA_COOLDOWN_MS,
  now = Date.now()
): void {
  if (!apiKey) return;
  pruneExpiredCooldowns(now);
  const boundedMs = Math.max(1_000, Math.min(300_000, cooldownMs));
  keyCooldownUntil.set(fingerprintKey(apiKey), now + boundedMs);
}

export function getAiCircuitStatus(now = Date.now()): {
  open: boolean;
  configuredKeys: number;
  cooledDownKeys: number;
  retryAfterSeconds: number;
} {
  pruneExpiredCooldowns(now);
  const configuredKeys = apiManager.getKeysLength();
  if (configuredKeys === 0) {
    return {
      open: false,
      configuredKeys: 0,
      cooledDownKeys: 0,
      retryAfterSeconds: 0,
    };
  }
  const cooledDownKeys = Math.min(configuredKeys, keyCooldownUntil.size);
  const allOpen =
    keyCooldownUntil.size > 0 && cooledDownKeys >= configuredKeys;
  let retryAfterSeconds = 0;
  if (allOpen) {
    let earliestExpiry = Infinity;
    for (const until of keyCooldownUntil.values()) {
      if (until < earliestExpiry) earliestExpiry = until;
    }
    if (Number.isFinite(earliestExpiry) && earliestExpiry > now) {
      retryAfterSeconds = Math.max(
        1,
        Math.ceil((earliestExpiry - now) / 1000)
      );
    }
  }
  return {
    open: allOpen,
    configuredKeys,
    cooledDownKeys,
    retryAfterSeconds,
  };
}

export function resetAiQuotaCircuitForTesting(): void {
  keyCooldownUntil.clear();
}

function selectActiveNonCooledKey(now = Date.now()): string {
  pruneExpiredCooldowns(now);
  const totalKeys = apiManager.getKeysLength();
  if (totalKeys <= 0) {
    throw new Error('Missing API Key');
  }

  let earliestCooldownUntil = Infinity;
  for (let i = 0; i < totalKeys; i++) {
    const candidate = apiManager.getCurrentKey();
    if (!candidate) break;
    const until = keyCooldownUntil.get(fingerprintKey(candidate));
    if (!until || until <= now) {
      return candidate;
    }
    if (until < earliestCooldownUntil) {
      earliestCooldownUntil = until;
    }
    if (totalKeys > 1) {
      apiManager.nextKey();
    }
  }

  const waitSec = Number.isFinite(earliestCooldownUntil)
    ? Math.max(1, Math.ceil((earliestCooldownUntil - now) / 1000))
    : 30;
  throw new AiQuotaCircuitOpenError(waitSec);
}

export function getCachedAiClient(apiKey: string): GoogleGenAI {
  let client = aiClientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    if (aiClientCache.size > 16) aiClientCache.clear();
    aiClientCache.set(apiKey, client);
  }
  return client;
}

export async function generateContentWithRetry(
  options: Omit<GenerateContentParameters, 'model'> & { model?: string },
  timeoutMs = 20000
): Promise<RetriedGenerateContentResponse> {
  // Fail fast if every configured key is already inside a 429 cooldown window
  selectActiveNonCooledKey();

  let attempts = 0;
  const maxRetries = Math.max(3, Math.min(6, apiManager.getKeysLength() * 2 + 1));
  const deadlineAt = Date.now() + Math.max(timeoutMs + 3000, 22000);

  const primaryModel = options.model || 'gemini-4-hydrogen';
  const fallbackModel =
    primaryModel === 'gemini-3.1-flash-lite'
      ? 'gemini-4-hydrogen'
      : 'gemini-3.1-flash-lite';
  const modelsToTry = [primaryModel, fallbackModel];

  while (attempts < maxRetries && Date.now() < deadlineAt) {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let activeKey = '';
    try {
      activeKey = selectActiveNonCooledKey();
      const ai = getCachedAiClient(activeKey);

      const currentModel = modelsToTry[attempts % modelsToTry.length];
      const controller = new AbortController();
      const currentConfig = options.config ? { ...options.config } : {};
      if (
        currentModel === 'gemini-4-hydrogen' &&
        currentConfig?.thinkingConfig?.thinkingLevel === ThinkingLevel.MINIMAL
      ) {
        currentConfig.thinkingConfig = {
          ...currentConfig.thinkingConfig,
          thinkingLevel: ThinkingLevel.LOW,
        };
      }
      currentConfig.abortSignal = controller.signal;

      const currentOptions = {
        ...options,
        model: currentModel,
        config: currentConfig,
      };

      const remainingBudgetMs = Math.max(2500, deadlineAt - Date.now());
      const attemptTimeoutMs = Math.min(timeoutMs, remainingBudgetMs);

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort();
          reject(new Error('Request timeout'));
        }, attemptTimeoutMs);
      });

      const res = (await Promise.race([
        ai.models.generateContent(currentOptions),
        timeoutPromise,
      ])) as RetriedGenerateContentResponse;
      if (timeoutId) clearTimeout(timeoutId);
      if (res && typeof res === 'object') {
        res._attemptIndex = attempts;
        res._modelUsed = currentModel;
      }
      return res;
    } catch (error: unknown) {
      if (timeoutId) clearTimeout(timeoutId);
      if (error instanceof AiQuotaCircuitOpenError) {
        throw error;
      }
      const errMsg = error instanceof Error ? error.message : String(error || '');
      const errString = errMsg.slice(0, 800);
      attempts++;

      if (isQuotaErrorText(errString) && activeKey) {
        markKeyQuotaCooldown(activeKey);
        const circuit = getAiCircuitStatus();
        if (circuit.open || apiManager.getKeysLength() <= 1) {
          throw error;
        }
      }

      if (attempts >= maxRetries || apiManager.getKeysLength() === 0 || Date.now() >= deadlineAt) {
        throw error;
      }

      if (
        errString.includes('API_KEY_INVALID') ||
        errString.includes('403')
      ) {
        apiManager.removeCurrentKey();
        continue;
      } else if (
        errString.includes('404') ||
        errString.includes('NOT_FOUND') ||
        errString.includes('Request timeout')
      ) {
        continue;
      } else if (isQuotaErrorText(errString) || errString.includes('503')) {
        apiManager.nextKey();
        await new Promise((r) => setTimeout(r, 800));
      } else {
        apiManager.nextKey();
      }
    }
  }
  throw new Error('Failed after retries');
}

export function classifyAiError(error: unknown): {
  status: 429 | 502 | 503;
  quotaExceeded: boolean;
  code: string;
  userMessage: string;
  retryAfterSeconds?: number;
} {
  if (error instanceof AiQuotaCircuitOpenError) {
    return {
      status: 429,
      quotaExceeded: true,
      code: 'QUOTA_CIRCUIT_OPEN',
      retryAfterSeconds: error.retryAfterSeconds,
      userMessage: `Gemini API quota cooldown active after repeated rate-limit responses. Please wait ~${error.retryAfterSeconds}s and retry.`,
    };
  }

  let serialized = '';
  try {
    serialized =
      error && typeof error === 'object'
        ? JSON.stringify(error, Object.getOwnPropertyNames(error))
        : '';
  } catch {
    serialized = '';
  }
  const errMessage =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown })?.message === 'string'
        ? (error as { message: string }).message
        : String(error || '');
  const errString = `${errMessage} ${serialized}`;

  if (isQuotaErrorText(errString)) {
    const circuit = getAiCircuitStatus();
    return {
      status: 429,
      quotaExceeded: true,
      code: 'QUOTA_EXCEEDED',
      retryAfterSeconds: circuit.retryAfterSeconds || 45,
      userMessage:
        'Gemini API free tier daily request limit (20 requests/day) exceeded. Please check https://aistudio.google.com/docs/rate-limits or retry after quota reset.',
    };
  }

  if (
    errString.includes('Missing API Key') ||
    errString.includes('403') ||
    errString.includes('API_KEY_INVALID') ||
    errString.includes('PERMISSION_DENIED')
  ) {
    return {
      status: 503,
      quotaExceeded: false,
      code: 'AI_KEY_UNAVAILABLE',
      userMessage:
        'AI service configuration requires a valid Gemini API Key. Please check server secrets.',
    };
  }

  return {
    status: 502,
    quotaExceeded: false,
    code: 'AI_UPSTREAM_ERROR',
    userMessage:
      'Temporary AI service interruption. Please wait a moment and retry.',
  };
}
