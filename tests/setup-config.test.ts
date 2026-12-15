import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FOCUS_TOPICS_LENGTH,
  buildInitialSetupConfig,
  capFocusTopicsInput,
  clampExperienceYears,
  finalizeSetupConfigForLaunch,
  getPrefillConfigSignature,
  getResumeProfileSignature,
  isSetupConfigPrewarmReady,
  normalizeFocusTopics,
  syncSetupConfigWithExternalProps,
} from '../src/lib/setupConfig';
import type { ResumeProfile } from '../src/types';

function sampleResume(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    id: 'res-1',
    fileName: 'ada-resume.pdf',
    uploadedAt: '2026-12-01T10:00:00.000Z',
    candidateName: 'Ada Lovelace',
    headline: 'Staff Distributed Systems Engineer',
    yearsExperience: 9,
    skills: ['Go', 'Raft', 'Kubernetes'],
    projects: [
      {
        name: 'Multi-Region Lock Manager',
        techStack: ['Go', 'Raft'],
        highlights: 'Sub-10ms cross-AZ consensus leases.',
      },
    ],
    experience: [
      {
        role: 'Staff Engineer',
        company: 'CloudScale',
        duration: '2021-2026',
        impact: 'Led multi-region storage control plane.',
      },
    ],
    tailoredAngles: ['Consensus failovers', 'Tail-latency SLOs'],
    rawSummary: 'Distributed systems architect.',
    ...overrides,
  };
}

test('buildInitialSetupConfig clamps experience, bounds focus topics, and applies resume/prefill defaults', () => {
  const resume = sampleResume({ yearsExperience: 42 });
  const initial = buildInitialSetupConfig(resume, {
    company: '  Stripe  ',
    role: ' Staff Engineer ',
    type: 'System Design',
    experience: -5,
    difficulty: 'Hard',
    focusTopics: `  distributed   systems \n ${'x'.repeat(350)} `,
    strictMode: true,
  });

  assert.equal(initial.company, 'Stripe');
  assert.equal(initial.role, 'Staff Engineer');
  assert.equal(initial.type, 'System Design');
  assert.equal(initial.experience, 0);
  assert.equal(initial.difficulty, 'Hard');
  assert.equal(initial.strictMode, true);
  assert.equal(initial.resumeProfile?.id, 'res-1');
  assert.equal(initial.focusTopics?.length, MAX_FOCUS_TOPICS_LENGTH);
  assert.ok(!initial.focusTopics?.includes('\n'));

  const fromResumeExp = buildInitialSetupConfig(
    sampleResume({ yearsExperience: 42 }),
    null
  );
  assert.equal(fromResumeExp.experience, 25);
  assert.equal(clampExperienceYears('abc', 3), 3);
  assert.equal(capFocusTopicsInput('line1\nline2').includes('\n'), false);
  assert.equal(normalizeFocusTopics('  a   b  '), 'a b');
});

test('syncSetupConfigWithExternalProps syncs hydrated resumes, external clears, and new prefill updates without unnecessary churn', () => {
  const base = buildInitialSetupConfig(null, null);
  const unchanged = syncSetupConfigWithExternalProps(base, {
    savedResume: null,
    prevSavedResumeSig: getResumeProfileSignature(null),
    prefillConfig: null,
    prevPrefillSig: getPrefillConfigSignature(null),
  });
  assert.equal(unchanged, base);

  // Late vault hydration brings a resume while experience is still at default 3
  const hydratedResume = sampleResume({ yearsExperience: 8 });
  const afterHydration = syncSetupConfigWithExternalProps(base, {
    savedResume: hydratedResume,
    prevSavedResumeSig: getResumeProfileSignature(null),
    prefillConfig: null,
    prevPrefillSig: getPrefillConfigSignature(null),
  });
  assert.equal(afterHydration.resumeProfile?.id, 'res-1');
  assert.equal(afterHydration.experience, 8);

  // Incoming prefill config updates targeted round fields without wiping resume
  const nextPrefill = {
    company: 'Meta',
    role: 'Production Engineer',
    type: 'Behavioural',
    difficulty: 'Hard',
    experience: 14,
    focusTopics: 'Incident response',
    strictMode: true,
  };
  const afterPrefill = syncSetupConfigWithExternalProps(afterHydration, {
    savedResume: hydratedResume,
    prevSavedResumeSig: getResumeProfileSignature(hydratedResume),
    prefillConfig: nextPrefill,
    prevPrefillSig: getPrefillConfigSignature(null),
  });
  assert.equal(afterPrefill.company, 'Meta');
  assert.equal(afterPrefill.role, 'Production Engineer');
  assert.equal(afterPrefill.type, 'Behavioural');
  assert.equal(afterPrefill.experience, 14);
  assert.equal(afterPrefill.strictMode, true);
  assert.equal(afterPrefill.focusTopics, 'Incident response');
  assert.equal(afterPrefill.resumeProfile?.id, 'res-1');

  // External resume clear removes resumeProfile without erasing chosen round fields
  const afterClear = syncSetupConfigWithExternalProps(afterPrefill, {
    savedResume: null,
    prevSavedResumeSig: getResumeProfileSignature(hydratedResume),
    prefillConfig: nextPrefill,
    prevPrefillSig: getPrefillConfigSignature(nextPrefill),
  });
  assert.equal(afterClear.resumeProfile, null);
  assert.equal(afterClear.company, 'Meta');
});

test('finalizeSetupConfigForLaunch normalizes fields and validates prewarm readiness', () => {
  const withoutResume = finalizeSetupConfigForLaunch({
    company: ' Google ',
    role: ' Software Engineer ',
    type: ' Technical ',
    experience: 30,
    difficulty: 'Medium',
    resumeProfile: null,
    startWithResume: true,
    strictMode: false,
    focusTopics: '  caching \n sharding  ',
  });

  assert.equal(withoutResume.company, 'Google');
  assert.equal(withoutResume.role, 'Software Engineer');
  assert.equal(withoutResume.experience, 25);
  assert.equal(withoutResume.startWithResume, false);
  assert.equal(withoutResume.focusTopics, 'caching sharding');
  assert.equal(isSetupConfigPrewarmReady(withoutResume), true);

  assert.equal(
    isSetupConfigPrewarmReady({ ...withoutResume, company: '   ' }),
    false
  );
});
