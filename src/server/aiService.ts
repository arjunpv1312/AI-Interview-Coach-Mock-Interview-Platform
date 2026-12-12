import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { GenerateContentParameters, GenerateContentResponse } from '@google/genai';
import { apiManager } from '../lib/ApiManager';

export type RetriedGenerateContentResponse = GenerateContentResponse & {
  _attemptIndex?: number;
  _modelUsed?: string;
};

const aiClientCache = new Map<string, GoogleGenAI>();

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
    try {
      const apiKey = apiManager.getCurrentKey();
      if (!apiKey) throw new Error('Missing API Key');
      const ai = getCachedAiClient(apiKey);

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
      const errMsg = error instanceof Error ? error.message : String(error || '');
      const errString = errMsg.slice(0, 800);
      attempts++;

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
      } else if (
        errString.includes('429') ||
        errString.includes('Quota') ||
        errString.includes('ResourceExhausted') ||
        errString.includes('Too Many Requests') ||
        errString.includes('503')
      ) {
        // When only one key is configured and quota is exhausted, fail fast instead of burning retries
        if (
          apiManager.getKeysLength() <= 1 &&
          (errString.includes('Quota') || errString.includes('ResourceExhausted'))
        ) {
          throw error;
        }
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
} {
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

  if (
    errString.includes('429') ||
    errString.includes('Quota') ||
    errString.includes('ResourceExhausted') ||
    errString.includes('Too Many Requests')
  ) {
    return {
      status: 429,
      quotaExceeded: true,
      code: 'QUOTA_EXCEEDED',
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
