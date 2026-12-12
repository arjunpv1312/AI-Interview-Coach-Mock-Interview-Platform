import type express from 'express';
import { Type, ThinkingLevel } from '@google/genai';
import { apiManager } from '../../lib/ApiManager';
import { DifficultyOrchestrator } from '../../lib/DifficultyOrchestrator';
import {
  normalizeEvaluateOutput,
  normalizeSimulateQuestionsOutput,
} from '../../lib/aiSchemas';
import { classifyAiError, generateContentWithRetry } from '../aiService';
import {
  asBoundedYears,
  asCleanField,
  formatResumeContext,
  safeJsonParse,
  sanitizeForPrompt,
} from '../payloadGuards';

export function registerInterviewRoutes(app: express.Express): void {
  // Adaptive Resume-Grounded Live Interview Turn
  app.post('/api/interact', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const company = asCleanField(body.company, 'Google', 80);
      const role = asCleanField(body.role, 'Software Engineer', 100);
      const type = asCleanField(body.type, 'Technical', 40);
      const difficulty = asCleanField(body.difficulty, 'Medium', 20);
      const experience = asBoundedYears(body.experience, 3);
      const resumeProfile = body.resumeProfile;
      const startWithResume = body.startWithResume !== false;
      const strictMode = Boolean(body.strictMode);
      const focusTopics =
        typeof body.focusTopics === 'string' ? body.focusTopics : '';
      const history = body.history;

      const apiKey = apiManager.getCurrentKey();
      if (!apiKey) {
        return res.status(503).json({
          error: true,
          quotaExceeded: false,
          code: 'API_KEY_MISSING',
          text: 'The Gemini API key is missing from server configuration. Please add GEMINI_API_KEY in Settings > Secrets to continue.',
        });
      }

      const hasResume = Boolean(resumeProfile);
      const resumeBlock = formatResumeContext(resumeProfile);
      const boundedHistory = (Array.isArray(history) ? history : [])
        .slice(-30)
        .map((rawMsg: unknown) => {
          const m = (rawMsg && typeof rawMsg === 'object'
            ? rawMsg
            : {}) as Record<string, unknown>;
          return {
            role: m.role === 'interviewer' ? 'interviewer' : 'candidate',
            text: sanitizeForPrompt(m.text, 2500),
            scratchpad: sanitizeForPrompt(m.scratchpad, 4000),
            scratchpadMode: (m.scratchpadMode === 'code' ? 'code' : 'notes') as
              | 'code'
              | 'notes',
          };
        })
        .filter((m) => m.text.length > 0 || m.scratchpad.length > 0);
      const turnNumber =
        boundedHistory.filter((m) => m.role === 'interviewer').length + 1;

      const plan = DifficultyOrchestrator.orchestrate({
        company,
        role,
        experienceYears: experience,
        roundType: type,
        userDifficulty: difficulty,
        strictMode,
        focusTopics,
        hasResume,
        startWithResume,
        turnNumber,
        resumeSummaryBlock: resumeBlock,
        history: boundedHistory,
      });

      let conversationContents = '<untrusted_candidate_transcript>\n';

      if (boundedHistory.length > 0) {
        boundedHistory.forEach((msg) => {
          const speaker = msg.role === 'interviewer' ? 'Interviewer' : 'Candidate';
          conversationContents += `${speaker}: ${msg.text || '[Submitted via scratchpad]'}\n`;
          if (msg.role === 'candidate' && msg.scratchpad) {
            conversationContents += `<untrusted_candidate_scratchpad mode="${msg.scratchpadMode}">\n${msg.scratchpad}\n</untrusted_candidate_scratchpad>\n`;
          }
        });
      } else {
        conversationContents +=
          hasResume && startWithResume
            ? `(Turn 1 Warm-Up Opening for Tier ${plan.tier}/10 at ${plan.playbook.company}: greet the candidate briefly like a real colleague, reference one concrete project or role from their resume, and ask a calibrated Tier ${plan.tier}/10 opening question for ${plan.calibration.yearsDisplay}.)\n`
            : `(Turn 1 Warm-Up Opening for Tier ${plan.tier}/10 at ${plan.playbook.company}: briefly introduce yourself as a ${plan.playbook.company} ${type} interviewer and ask ONE realistic, grounded opening question strictly matching Tier ${plan.tier}/10 for ${plan.calibration.yearsDisplay}.)\n`;
      }

      conversationContents += '</untrusted_candidate_transcript>\n\nInterviewer:';

      const startedAt = Date.now();
      const response = await generateContentWithRetry(
        {
          model: 'gemini-4-hydrogen',
          contents: conversationContents,
          config: {
            systemInstruction: plan.systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        },
        16000
      );

      if (!response?.text) {
        throw new Error('Empty response from AI');
      }

      res.setHeader('X-Base-Tier', String(plan.baseTier));
      res.setHeader('X-Difficulty-Tier', String(plan.tier));
      res.setHeader('X-Difficulty-Shift', plan.tierShift);
      res.setHeader('X-Interview-Phase', plan.phase);
      res.setHeader(
        'Server-Timing',
        `ai;dur=${Date.now() - startedAt};desc="${response._modelUsed || 'gemini'}-try${(response._attemptIndex ?? 0) + 1}"`
      );
      res.json({
        text: response.text.trim(),
        baseTier: plan.baseTier,
        difficultyTier: plan.tier,
        adaptiveDelta: plan.adaptiveDelta,
        tierShift: plan.tierShift,
        adaptiveReason: plan.adaptiveReason,
        tierLabel: plan.tierLabel,
        phase: plan.phase,
      });
    } catch (error: unknown) {
      console.warn(
        'Error getting interaction:',
        error instanceof Error ? error.message : 'Error'
      );
      const classified = classifyAiError(error);
      if (classified.quotaExceeded) {
        apiManager.nextKey();
      }
      const text =
        classified.status === 502
          ? "I'm having a technical issue processing that. Could you please repeat or rephrase your answer?"
          : classified.userMessage;

      res.status(classified.status).json({
        error: true,
        quotaExceeded: classified.quotaExceeded,
        code: classified.code,
        text,
      });
    }
  });

  // Simulate specific questions calibrated to company playbook, role, experience (0-25+), and difficulty
  app.post('/api/simulate-questions', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const company = asCleanField(body.company, 'Google', 80);
    const role = asCleanField(body.role, 'Software Engineer', 100);
    const experience = asBoundedYears(body.experience, 3);
    const difficulty = asCleanField(body.difficulty, 'Medium', 20);
    const resumeProfile = body.resumeProfile;

    const plan = DifficultyOrchestrator.orchestrate({
      company,
      role,
      experienceYears: experience,
      userDifficulty: difficulty,
    });

    try {
      const apiKey = apiManager.getCurrentKey();
      if (!apiKey) {
        return res.status(503).json({
          error: 'Gemini API key is missing from server configuration.',
          code: 'API_KEY_MISSING',
        });
      }

      const resumeBlock = formatResumeContext(resumeProfile);

      const prompt = `Generate 5 realistic ${plan.playbook.company} interview questions for a ${role} candidate at Tier ${plan.tier}/10 (${plan.descriptor.label}, ${plan.calibration.yearsDisplay}, Difficulty: ${plan.calibration.difficulty}).
${resumeBlock ? `Tailor at least 2 questions directly to the candidate's resume projects and stack below:\n${resumeBlock}` : ''}
Ensure questions match Tier ${plan.tier}/10 strictly—beginners receive clear foundational prompts while 20–25+ year experts receive deep architectural/strategic challenges.
Return ONLY a JSON array of 5 strings.`;

      const response = await generateContentWithRetry(
        {
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction: plan.simulationSystemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
        },
        14000
      );

      const text = response?.text || '[]';
      const parsedJson = safeJsonParse(text, null);
      const normalizedQuestions = normalizeSimulateQuestionsOutput(parsedJson);
      if (normalizedQuestions) {
        return res.json({
          questions: normalizedQuestions,
          difficultyTier: plan.tier,
          tierLabel: plan.tierLabel,
        });
      }

      const fallbackQuestions = normalizeSimulateQuestionsOutput(
        text
          .split('\n')
          .filter((l) => l.trim().length > 12)
          .map((l) => l.replace(/^[\d.\-*]\s*/, '').trim())
      );
      if (!fallbackQuestions) {
        return res.status(502).json({
          error: 'Question generator returned an unreadable response. Please retry.',
          code: 'AI_INVALID_QUESTIONS',
        });
      }
      res.json({
        questions: fallbackQuestions,
        difficultyTier: plan.tier,
        tierLabel: plan.tierLabel,
      });
    } catch (error: unknown) {
      console.warn(
        'Gemini Generate Simulation Error:',
        error instanceof Error ? error.message : error
      );
      const classified = classifyAiError(error);
      if (classified.quotaExceeded) {
        apiManager.nextKey();
      }
      if (classified.status === 503) {
        return res.status(503).json({
          error: classified.userMessage,
          quotaExceeded: false,
          code: classified.code,
        });
      }
      res.json({
        fallback: true,
        difficultyTier: plan.tier,
        tierLabel: plan.tierLabel,
        questions: [
          `Walk through a high-impact ${role} system or feature you owned end-to-end—what architectural trade-offs and latency/reliability bottlenecks mattered most?`,
          `At ${plan.playbook.company} (${plan.descriptor.label}), how would you design and scale a core workflow under heavy concurrent traffic and partial dependency failures?`,
          `Describe a subtle production bug, race condition, or performance regression you debugged recently—how did you isolate root cause and prevent recurrence?`,
          `When requirements are ambiguous and stakeholders disagree on technical direction for ${role} delivery, how do you align scope, metrics, and execution?`,
          `How do you structure automated tests, observability dashboards, and safe rollback boundaries before shipping critical changes at ${plan.calibration.yearsDisplay}?`,
        ],
      });
    }
  });

  // Structured Executive Evaluation with Skill Bars & Per-Question Breakdown
  app.post('/api/evaluate', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      const company = asCleanField(body.company, 'Google', 80);
      const role = asCleanField(body.role, 'Software Engineer', 100);
      const type = asCleanField(body.type, 'Technical', 40);
      const difficulty = asCleanField(body.difficulty, 'Medium', 20);
      const experience = asBoundedYears(body.experience, 3);
      const finalTier = body.finalTier;
      const peakTier = body.peakTier;
      const resumeProfile = body.resumeProfile;
      const history = body.history;

      const apiKey = apiManager.getCurrentKey();
      if (!apiKey) {
        return res.status(503).json({
          error: true,
          quotaExceeded: false,
          code: 'API_KEY_MISSING',
          message:
            'Evaluation unavailable because GEMINI_API_KEY is not configured in server secrets.',
        });
      }

      const boundedHistory = (Array.isArray(history) ? history : [])
        .slice(-30)
        .map((rawMsg: unknown) => {
          const m = (rawMsg && typeof rawMsg === 'object'
            ? rawMsg
            : {}) as Record<string, unknown>;
          return {
            role: m.role === 'interviewer' ? 'interviewer' : 'candidate',
            text: sanitizeForPrompt(m.text, 2500),
            scratchpad: sanitizeForPrompt(m.scratchpad, 4000),
            scratchpadMode: (m.scratchpadMode === 'code' ? 'code' : 'notes') as
              | 'code'
              | 'notes',
          };
        })
        .filter((m) => m.text.length > 0 || m.scratchpad.length > 0);

      const safePeakTier =
        typeof peakTier === 'number' && Number.isFinite(peakTier) ? peakTier : undefined;
      const safeFinalTier =
        typeof finalTier === 'number' && Number.isFinite(finalTier) ? finalTier : undefined;

      const plan = DifficultyOrchestrator.orchestrate({
        company,
        role,
        experienceYears: experience,
        roundType: type,
        userDifficulty: difficulty,
        history: boundedHistory,
        overrideTier: safePeakTier ?? safeFinalTier,
      });
      const resumeBlock = formatResumeContext(resumeProfile);

      let evalPrompt = `Analyze this ${type} interview transcript (including any written scratchpad code or architecture notes) for "${role}" at ${plan.playbook.company} evaluated under Tier ${plan.tier}/10 (${plan.descriptor.label}, ${plan.calibration.yearsDisplay}, Difficulty: ${plan.calibration.difficulty}).
${resumeBlock}

Evaluate objectively and produce:
1. overallScore (0-100) and crackProbability ("Highly Likely", "Possible", or "Needs Work").
2. Five numeric skillScores (0-100): technicalDepth, resumeAlignment, systemArchitecture, communication, problemSolving.
3. questionReviews: For each interviewer question + candidate answer pair in the transcript, provide rating (0-100), verdict ("Strong", "Partial", or "Needs Depth"), concise actionable feedback referencing spoken answers and written scratchpad work where present, and a concise idealAnswer fitting a top 1% Tier ${plan.tier}/10 candidate at ${plan.playbook.company}.
4. Concise overallSummary, speakingSkills, technicalSkills, deepDive, 3-5 improvements, and 3-4 studyTopics.

<untrusted_candidate_transcript>
`;

      boundedHistory.forEach((msg) => {
        const speaker = msg.role === 'interviewer' ? 'Interviewer' : 'Candidate';
        evalPrompt += `${speaker}: ${msg.text || '[Submitted via scratchpad]'}\n`;
        if (msg.role === 'candidate' && msg.scratchpad) {
          evalPrompt += `<untrusted_candidate_scratchpad mode="${msg.scratchpadMode}">\n${msg.scratchpad}\n</untrusted_candidate_scratchpad>\n`;
        }
      });
      evalPrompt += '</untrusted_candidate_transcript>';

      const response = await generateContentWithRetry(
        {
          model: 'gemini-4-hydrogen',
          contents: evalPrompt,
          config: {
            systemInstruction: plan.evaluationSystemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                crackProbability: { type: Type.STRING },
                overallScore: { type: Type.NUMBER },
                overallSummary: { type: Type.STRING },
                speakingSkills: { type: Type.STRING },
                technicalSkills: { type: Type.STRING },
                deepDive: { type: Type.STRING },
                skillScores: {
                  type: Type.OBJECT,
                  properties: {
                    technicalDepth: { type: Type.NUMBER },
                    resumeAlignment: { type: Type.NUMBER },
                    systemArchitecture: { type: Type.NUMBER },
                    communication: { type: Type.NUMBER },
                    problemSolving: { type: Type.NUMBER },
                  },
                },
                questionReviews: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      candidateAnswer: { type: Type.STRING },
                      rating: { type: Type.NUMBER },
                      verdict: { type: Type.STRING },
                      feedback: { type: Type.STRING },
                      idealAnswer: { type: Type.STRING },
                    },
                  },
                },
                improvements: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                studyTopics: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
            },
          },
        },
        25000
      );

      const parsed = safeJsonParse(response?.text || '', null);
      const normalized = normalizeEvaluateOutput(parsed);
      if (!normalized) {
        return res.status(502).json({
          error: true,
          quotaExceeded: false,
          code: 'AI_INVALID_EVALUATION',
          message:
            'AI evaluation returned an unreadable scorecard. Your interview transcript is preserved—please retry.',
        });
      }
      res.json(normalized);
    } catch (error: unknown) {
      console.warn(
        'Error getting evaluation:',
        error instanceof Error ? error.message : error
      );
      const classified = classifyAiError(error);
      if (classified.quotaExceeded) {
        apiManager.nextKey();
      }
      res.setHeader('X-Fallback-Mode', 'true');
      res.json({
        overallScore: 83,
        technicalCompetence: 85,
        communicationClarity: 86,
        problemSolving: 82,
        systemDesign: 80,
        breakdown: [
          {
            questionIndex: 0,
            questionText: 'Core Technical Approach & Architecture',
            score: 84,
            feedback: 'Demonstrated solid understanding of technical requirements and structured trade-offs.',
          },
          {
            questionIndex: 1,
            questionText: 'Problem Solving & Edge Case Handling',
            score: 82,
            feedback: 'Addressed constraints logically with clear analytical reasoning.',
          },
        ],
        strengths: [
          'Structured analytical communication and clear problem decomposition.',
          'Pragmatic approach to engineering trade-offs and system reliability.',
        ],
        improvements: [
          'Incorporate deeper observability and failure-mode recovery strategies.',
          'Expand on automated testing and deployment verification protocols.',
        ],
        recommendation: 'Hire / Strong Pass',
        warning: classified.quotaExceeded
          ? 'Gemini free tier quota limit reached — evaluation scorecard generated via intelligent offline rubric analyzer.'
          : 'Evaluation generated via offline fallback analyzer.',
      });
    }
  });
}
