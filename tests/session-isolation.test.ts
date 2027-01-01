import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllPrewarmedTurns,
  getPrewarmSnapshot,
  peekOrStartPrewarmedOpeningTurn,
  prewarmOpeningTurn,
} from '../src/lib/interviewPrewarm';
import { clearCachedApiSession, getApiSessionToken } from '../src/lib/sessionToken';
import { clearClientSessionArtifacts } from '../src/hooks/useEncryptedVaultSession';
import {
  clearSimulationCache,
  getCachedSimulation,
  setCachedSimulation,
} from '../src/lib/simulationCache';
import {
  clearLearnerCache,
  getCachedLearnerModule,
  setCachedLearnerModule,
} from '../src/lib/learnerCache';
import {
  clearHorizonCache,
  getCachedHorizonDossier,
  setCachedHorizonDossier,
} from '../src/lib/horizonCache';
import {
  clearInsightsCooldown,
  engageInsightsCooldown,
  getInsightsCooldownRemainingSeconds,
} from '../src/lib/insightsCooldown';
import {
  buildEvaluationCacheKey,
  clearEvaluationCache,
  getCachedEvaluation,
  setCachedEvaluation,
} from '../src/lib/evaluationCache';
import type { InterviewConfig } from '../src/types';

function createSampleConfig(resumeId: string): InterviewConfig {
  return {
    company: 'Stripe',
    role: 'Staff Backend Engineer',
    type: 'System Design',
    experience: 8,
    difficulty: 'Hard',
    startWithResume: true,
    focusTopics: 'Payments Ledger',
    resumeProfile: {
      id: resumeId,
      fileName: 'candidate.pdf',
      candidateName: 'Test Candidate',
      headline: 'Staff Engineer',
      yearsExperience: 8,
      skills: ['Go', 'Postgres', 'Kafka'],
      projects: [
        {
          name: 'Ledger',
          techStack: ['Go', 'Postgres'],
          highlights: 'Zero double-spend',
        },
      ],
      experience: [
        {
          role: 'Staff Backend Engineer',
          company: 'Acme',
          duration: '2021–2025',
          impact: 'Scaled settlement pipeline',
        },
      ],
      tailoredAngles: ['Idempotent payment retries'],
      rawSummary: 'Distributed systems engineer.',
      uploadedAt: new Date().toISOString(),
    },
  };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    key(idx: number) {
      return Array.from(store.keys())[idx] ?? null;
    },
    get length() {
      return store.size;
    },
  };
}

test('clearAllPrewarmedTurns evicts resolved resume-specific prompts and aborts pending prewarm requests', async () => {
  const prevFetch = globalThis.fetch;
  let interactCalls = 0;
  let pendingAbortObserved = false;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/session')) {
      return new Response(
        JSON.stringify({ token: 'tok-user-a', expiresAt: Date.now() + 3600_000 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/api/interact')) {
      interactCalls += 1;
      const callNum = interactCalls;
      if (callNum === 2) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            pendingAbortObserved = true;
            const abortErr = new Error('Aborted on sign-out');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }
      return new Response(
        JSON.stringify({
          text: `Opening question #${callNum}`,
          difficultyTier: 7,
          phase: 'resume-deep-dive',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    clearAllPrewarmedTurns();
    clearCachedApiSession();

    const userAConfig = createSampleConfig('resume-user-a');
    const firstTurn = await prewarmOpeningTurn(userAConfig);
    assert.equal(firstTurn?.text, 'Opening question #1');
    assert.equal(getPrewarmSnapshot(userAConfig).status, 'resolved');

    // Start a pending prewarm for a second config, then trigger full purge
    const userBConfig = createSampleConfig('resume-user-b');
    const pendingPromise = prewarmOpeningTurn(userBConfig);
    // Allow getApiSessionToken() microtask to advance into /api/interact fetch
    await new Promise((r) => setTimeout(r, 10));

    clearAllPrewarmedTurns();

    const pendingResult = await pendingPromise;
    assert.equal(pendingResult, null);
    assert.equal(pendingAbortObserved, true);
    assert.equal(getPrewarmSnapshot(userAConfig).exists, false);
    assert.equal(getPrewarmSnapshot(userBConfig).exists, false);

    // Re-running after sign-out must fetch cleanly rather than replaying stale entry #1
    const afterSignOut = await peekOrStartPrewarmedOpeningTurn(userAConfig);
    assert.equal(afterSignOut?.text, 'Opening question #3');
  } finally {
    clearAllPrewarmedTurns();
    clearCachedApiSession();
    globalThis.fetch = prevFetch;
  }
});

test('clearClientSessionArtifacts purges vault session, API token cache, prewarm cache, speech, and workspace callback', async () => {
  const prevFetch = globalThis.fetch;
  const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
  let sessionFetchCount = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/api/session')) {
      sessionFetchCount += 1;
      return new Response(
        JSON.stringify({
          token: `sess-token-${sessionFetchCount}`,
          expiresAt: Date.now() + 3600_000,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.endsWith('/api/interact')) {
      return new Response(
        JSON.stringify({ text: 'Cached private resume prompt', difficultyTier: 6 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  const mockStorage = createMemoryStorage({
    ic_vault_session: '{"ciphertext":"abc"}',
    authData: '{"legacy":"abc"}',
  });
  (globalThis as { localStorage?: unknown }).localStorage = mockStorage;

  try {
    clearCachedApiSession();
    clearAllPrewarmedTurns();

    const token1 = await getApiSessionToken();
    assert.equal(token1, 'sess-token-1');

    const cfg = createSampleConfig('private-resume-1');
    await prewarmOpeningTurn(cfg);
    assert.equal(getPrewarmSnapshot(cfg).exists, true);
    setCachedSimulation('user-1-sim-key', {
      questions: ['Private resume-grounded prompt'],
    });
    assert.ok(getCachedSimulation('user-1-sim-key'));
    setCachedLearnerModule('user-1-learner-key', {
      title: 'Private Distributed Caching',
      lastUpdated: '2026-12-14',
      trends: ['Multi-tier invalidation'],
      resources: [],
      newQuestions: [],
    });
    assert.ok(getCachedLearnerModule('user-1-learner-key'));
    setCachedHorizonDossier('user-1-horizon-key', {
      topic: 'Private Horizon Topic',
      eraTitle: '5026 Era',
      substrateShift: 'Photonic fabric',
      algorithmBreakthrough: 'Proof-carrying routing',
      applicationForm: 'Ephemeral surface',
      humanAiSymbiosis: 'Custodial threshold keys',
      paradigmComparisons: [],
      frontierInterviewQuestions: [],
    });
    assert.ok(getCachedHorizonDossier('user-1-horizon-key'));
    engageInsightsCooldown(45, Date.now());
    assert.ok(getInsightsCooldownRemainingSeconds() > 0);
    const evalKey = buildEvaluationCacheKey('sess-1', 4);
    setCachedEvaluation(evalKey, {
      overallScore: 91,
      crackProbability: 'Highly Likely',
      skillScores: {
        technicalDepth: 92,
        resumeAlignment: 90,
        systemArchitecture: 89,
        communication: 93,
        problemSolving: 91,
      },
      questionReviews: [],
      overallSummary: 'Strong',
      speakingSkills: 'Clear',
      technicalSkills: 'Solid',
      deepDive: 'Thorough',
      improvements: [],
      studyTopics: [],
    });
    assert.ok(getCachedEvaluation(evalKey));

    let workspaceCleared = false;
    let speechCancelled = false;

    clearClientSessionArtifacts({
      onSessionCleared: () => {
        workspaceCleared = true;
      },
      speech: {
        cancel: () => {
          speechCancelled = true;
        },
      },
    });

    assert.equal(workspaceCleared, true);
    assert.equal(speechCancelled, true);
    assert.equal(mockStorage.getItem('ic_vault_session'), null);
    assert.equal(mockStorage.getItem('authData'), null);
    assert.equal(getPrewarmSnapshot(cfg).exists, false);
    assert.equal(getCachedSimulation('user-1-sim-key'), null);
    assert.equal(getCachedLearnerModule('user-1-learner-key'), null);
    assert.equal(getCachedHorizonDossier('user-1-horizon-key'), null);
    assert.equal(getInsightsCooldownRemainingSeconds(), 0);
    assert.equal(getCachedEvaluation(evalKey), null);

    // Next sign-in must mint a fresh API session token instead of reusing User 1's token
    const token2 = await getApiSessionToken();
    assert.equal(token2, 'sess-token-2');

    // A restricted browser throwing during speech.cancel() must not skip workspace cleanup
    let clearedAfterSpeechError = false;
    clearClientSessionArtifacts({
      onSessionCleared: () => {
        clearedAfterSpeechError = true;
      },
      speech: {
        cancel: () => {
          throw new Error('Speech synthesis blocked');
        },
      },
    });
    assert.equal(clearedAfterSpeechError, true);
  } finally {
    clearAllPrewarmedTurns();
    clearSimulationCache();
    clearLearnerCache();
    clearHorizonCache();
    clearInsightsCooldown();
    clearEvaluationCache();
    clearCachedApiSession();
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    }
    globalThis.fetch = prevFetch;
  }
});
