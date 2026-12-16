import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeResumeQuality,
  buildResumeChecklistMarkdown,
  extractMetricsCount,
} from '../src/lib/resumeQuality';
import type { ResumeProfile } from '../src/types';

function makeSampleResume(overrides: Partial<ResumeProfile> = {}): ResumeProfile {
  return {
    id: 'res_1',
    fileName: 'Staff_Backend_Resume.pdf',
    uploadedAt: '2026-12-16T00:00:00.000Z',
    candidateName: 'Priya Nair',
    headline: 'Staff Backend Engineer',
    yearsExperience: 8,
    skills: ['Go', 'PostgreSQL', 'Redis', 'Kafka', 'Kubernetes'],
    projects: [
      {
        name: 'Distributed Rate Limiter',
        techStack: ['Go', 'Redis'],
        highlights:
          'Architected a sliding-window limiter handling 45k qps and reduced p95 latency by 38% across 12 services.',
      },
    ],
    experience: [
      {
        role: 'Senior Engineer',
        company: 'Stripe',
        duration: '2022–2026',
        impact: 'Scaled webhook fanout to 3x throughput and eliminated $1.2M/yr egress overhead.',
      },
    ],
    tailoredAngles: ['Token bucket vs sliding window log'],
    rawSummary: 'Scaled payment APIs and automated multi-region failover.',
    ...overrides,
  };
}

test('extractMetricsCount counts percentages, currency, multipliers, and latency/throughput units', () => {
  assert.equal(
    extractMetricsCount(
      'Reduced p99 latency by 42% (18ms) at 25k qps, saving $2.5M/yr with 3x throughput.'
    ),
    5
  );
  assert.equal(extractMetricsCount('Built APIs for enterprise teams.'), 0);
});

test('analyzeResumeQuality detects metrics/verb strengths, passive phrasing, sparse resumes, and role gaps', () => {
  const strong = analyzeResumeQuality(
    makeSampleResume(),
    null,
    'Staff_Backend_Resume.pdf',
    64_000,
    'Staff Backend Engineer',
    'System Design'
  );
  assert.ok(strong.metricsCount >= 4);
  assert.ok(strong.verbCount >= 4);
  assert.equal(
    strong.alerts.some((a) => a.id === 'metrics-passed'),
    true
  );
  assert.equal(
    strong.alerts.some((a) => a.id === 'verbs-passed'),
    true
  );
  assert.ok(strong.recommendedTopics.includes('Sharding & replication'));

  // Weak passive resume targeting ML + Behavioural
  const weak = analyzeResumeQuality(
    makeSampleResume({
      skills: ['Python', 'SQL'],
      projects: [],
      experience: [],
      rawSummary: 'Responsible for internal dashboards and worked on scripts.',
    }),
    'Responsible for internal dashboards and worked on scripts.',
    'tiny.pdf',
    900,
    'ML Engineer',
    'Behavioural'
  );
  assert.equal(weak.metricsCount, 0);
  assert.equal(
    weak.alerts.some((a) => a.id === 'missing-metrics'),
    true
  );
  assert.equal(
    weak.alerts.some((a) => a.id === 'action-verbs'),
    true
  );
  assert.equal(
    weak.alerts.some((a) => a.id === 'missing-projects'),
    true
  );
  assert.equal(
    weak.alerts.some((a) => a.id === 'tiny-binary-file'),
    true
  );
  assert.ok(weak.recommendedTopics.includes('Model evaluation pipelines'));
  assert.ok(weak.recommendedTopics.includes('Cross-functional alignment'));
});

test('buildResumeChecklistMarkdown produces clean slug filenames and sanitized markdown checkboxes', () => {
  const analysis = analyzeResumeQuality(
    makeSampleResume({
      skills: ['Go', 'Docker'],
      rawSummary: 'Worked on APIs.',
      projects: [],
      experience: [],
    }),
    'Worked on APIs.',
    'My Resume (Final)!!.pdf',
    12_000,
    'Backend\nEngineer',
    'Technical'
  );

  const output = buildResumeChecklistMarkdown({
    fileLabel: 'My Resume (Final)!!.pdf',
    targetRole: 'Backend\nEngineer',
    roundType: 'Technical',
    analysis,
    generatedAtIso: '2026-12-16T01:00:00.000Z',
  });

  assert.equal(output.fileName, 'my-resume-final-improvement-checklist.md');
  assert.ok(output.markdown.includes('- Target Role: Backend Engineer'));
  assert.ok(output.markdown.includes('- [ ] **[Priority]'));
  assert.ok(output.markdown.includes('## Recommended Interview Focus Topics'));
});
