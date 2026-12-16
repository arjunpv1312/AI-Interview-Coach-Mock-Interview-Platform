import { ResumeProfile } from '../types';

export type QualitySeverity = 'warning' | 'advisory' | 'passed';

export interface ResumeQualityAlert {
  id: string;
  title: string;
  severity: QualitySeverity;
  detail: string;
  suggestion: string;
}

export interface ResumeQualityAnalysis {
  alerts: ResumeQualityAlert[];
  recommendedTopics: string[];
  metricsCount: number;
  verbCount: number;
}

export const STRONG_ACTION_VERBS = [
  'architected',
  'designed',
  'built',
  'engineered',
  'implemented',
  'optimized',
  'reduced',
  'scaled',
  'led',
  'shipped',
  'deployed',
  'automated',
  'migrated',
  'refactored',
  'eliminated',
  'accelerated',
  'secured',
  'streamlined',
  'spearheaded',
  'orchestrated',
  'launched',
  'delivered',
  'improved',
  'created',
] as const;

export const WEAK_PHRASES = [
  'responsible for',
  'helped with',
  'worked on',
  'assisted with',
  'duties included',
  'participated in',
] as const;

export function extractMetricsCount(corpus: string): number {
  if (typeof corpus !== 'string' || !corpus) return 0;
  const matches = corpus.match(
    /(?:\b\d+(?:\.\d+)?%|\$[\d,]+(?:\.\d+)?[kmb]?|\b\d+(?:\.\d+)?x\b|\b\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|seconds|min|mins|users|customers|req\/s|rps|qps|tps|gb|tb|mb|k|m|b)\b)/gi
  );
  return matches ? matches.length : 0;
}

function addUniqueTopics(target: string[], candidates: string[]) {
  const seen = new Set(target.map((t) => t.toLowerCase()));
  for (const candidate of candidates) {
    const clean = candidate.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      target.push(clean);
    }
  }
}

export function analyzeResumeQuality(
  resume: ResumeProfile | null | undefined,
  rawText: string | null | undefined,
  uploadedFileName: string | null | undefined,
  uploadedFileSize: number | null | undefined,
  targetRole: string,
  roundType: string
): ResumeQualityAnalysis {
  const corpusParts: string[] = [];
  if (rawText) corpusParts.push(rawText);
  if (resume?.rawSummary) corpusParts.push(resume.rawSummary);
  if (resume?.headline) corpusParts.push(resume.headline);
  resume?.projects?.forEach((p) => {
    corpusParts.push(p.name, p.highlights, ...(p.techStack || []));
  });
  resume?.experience?.forEach((e) => {
    corpusParts.push(e.role, e.company, e.duration, e.impact);
  });

  const corpus = corpusParts.filter(Boolean).join(' ');
  const lowerCorpus = corpus.toLowerCase();

  const metricsCount = extractMetricsCount(corpus);
  const matchedVerbs = STRONG_ACTION_VERBS.filter((verb) =>
    new RegExp(`\\b${verb}\\b`, 'i').test(lowerCorpus)
  );
  const weakMatches = WEAK_PHRASES.filter((phrase) =>
    lowerCorpus.includes(phrase)
  );

  const alerts: ResumeQualityAlert[] = [];

  // 1. Quantified Metrics Check
  if (metricsCount === 0) {
    alerts.push({
      id: 'missing-metrics',
      title: 'Missing Quantified Metrics',
      severity: 'warning',
      detail:
        'No measurable numbers (%, latency ms, throughput req/s, scale, or revenue impact) were detected in your resume text.',
      suggestion:
        'Expect the interviewer to ask for concrete before/after baselines. Prepare specific numbers for your top 2 projects.',
    });
  } else if (metricsCount === 1) {
    alerts.push({
      id: 'light-metrics',
      title: 'Limited Metric Coverage (1 Metric Detected)',
      severity: 'advisory',
      detail:
        'Only one quantified outcome was found across your summary and project highlights.',
      suggestion:
        'Add p95 latency, error-rate reductions, or user/team scale figures to strengthen senior credibility.',
    });
  } else {
    alerts.push({
      id: 'metrics-passed',
      title: `Quantified Impact Present (${metricsCount} Metrics)`,
      severity: 'passed',
      detail:
        'Measurable outcomes detected across your project or experience descriptions.',
      suggestion:
        'Be ready to explain how each metric was benchmarked and verified.',
    });
  }

  // 2. Action Verbs & Ownership Language Check
  if (matchedVerbs.length < 2 || weakMatches.length > 0) {
    alerts.push({
      id: 'action-verbs',
      title:
        weakMatches.length > 0
          ? 'Passive Ownership Phrasing Detected'
          : 'Low Action-Verb Density',
      severity: 'warning',
      detail:
        weakMatches.length > 0
          ? `Found passive wording (${weakMatches.slice(0, 2).map((w) => `"${w}"`).join(', ')}) alongside ${matchedVerbs.length} strong engineering action verbs.`
          : `Only ${matchedVerbs.length} high-ownership engineering action verb${matchedVerbs.length === 1 ? '' : 's'} detected.`,
      suggestion:
        'Frame answers with first-person ownership verbs like Architected, Reduced, Migrated, Automated, or Scaled.',
    });
  } else {
    alerts.push({
      id: 'verbs-passed',
      title: `Strong Ownership Verbs (${matchedVerbs.length} Detected)`,
      severity: 'passed',
      detail: `Active engineering verbs detected (${matchedVerbs.slice(0, 4).join(', ')}).`,
      suggestion:
        'Maintain first-person ("I designed...") clarity during behavioral probes.',
    });
  }

  // 3. Project Depth & Architecture Context Check
  const projectsCount = resume?.projects?.length || 0;
  const experienceCount = resume?.experience?.length || 0;
  const longestHighlight = (resume?.projects || []).reduce(
    (max, p) => Math.max(max, (p.highlights || '').trim().length),
    0
  );

  if (resume && projectsCount === 0 && experienceCount === 0) {
    alerts.push({
      id: 'missing-projects',
      title: 'No Structured Projects or Roles Extracted',
      severity: 'warning',
      detail:
        'The parser could not isolate concrete project bullets or employment entries for Turn 1 probing.',
      suggestion:
        'Add Specific Focus Topics on the right or re-upload a text-selectable PDF/DOCX with clear bullet sections.',
    });
  } else if (resume && projectsCount > 0 && longestHighlight < 45) {
    alerts.push({
      id: 'short-highlights',
      title: 'Brief Project Descriptions',
      severity: 'advisory',
      detail:
        'Extracted project highlights are very brief, which may lead to broader architectural probing.',
      suggestion:
        'Be ready to walk through system bottlenecks, trade-offs, and failure modes verbally.',
    });
  } else if (resume) {
    alerts.push({
      id: 'projects-passed',
      title: `Project & Experience Anchors Ready (${projectsCount + experienceCount} Entries)`,
      severity: 'passed',
      detail:
        'Structured project and experience bullets are ready to anchor Turn 1 interviewer follow-ups.',
      suggestion: 'Review your flagship system diagram mentally before starting.',
    });
  }

  // 4. Skills Coverage & Role Alignment
  const skills = resume?.skills || [];
  const lowerSkills = skills.map((s) => s.toLowerCase());
  const roleLower = (targetRole || '').toLowerCase();
  const recommendedTopics: string[] = [];

  if (
    roleLower.includes('frontend') &&
    !lowerSkills.some(
      (s) => s.includes('react') || s.includes('typescript') || s.includes('css')
    )
  ) {
    addUniqueTopics(recommendedTopics, ['React concurrency', 'Web performance']);
  }
  if (
    (roleLower.includes('backend') ||
      roleLower.includes('system') ||
      roleLower.includes('full stack') ||
      roleLower.includes('fullstack')) &&
    !lowerSkills.some(
      (s) => s.includes('sql') || s.includes('redis') || s.includes('kafka')
    )
  ) {
    addUniqueTopics(recommendedTopics, [
      'Distributed caching',
      'Database indexing',
    ]);
  }
  if (
    (roleLower.includes('ml') ||
      roleLower.includes('machine learning') ||
      roleLower.includes('ai')) &&
    !lowerSkills.some(
      (s) =>
        s.includes('pytorch') ||
        s.includes('tensorflow') ||
        s.includes('llm') ||
        s.includes('rag')
    )
  ) {
    addUniqueTopics(recommendedTopics, [
      'Model evaluation pipelines',
      'Inference latency',
    ]);
  }
  if (
    (roleLower.includes('sre') ||
      roleLower.includes('devops') ||
      roleLower.includes('platform') ||
      roleLower.includes('cloud')) &&
    !lowerSkills.some(
      (s) =>
        s.includes('kubernetes') ||
        s.includes('terraform') ||
        s.includes('docker') ||
        s.includes('aws')
    )
  ) {
    addUniqueTopics(recommendedTopics, [
      'SLO alerting',
      'Multi-region failover',
    ]);
  }
  if (roundType === 'System Design') {
    addUniqueTopics(recommendedTopics, [
      'Sharding & replication',
      'Rate limiting',
    ]);
  } else if (roundType === 'Behavioural') {
    addUniqueTopics(recommendedTopics, [
      'Cross-functional alignment',
      'Post-incident ownership',
    ]);
  }

  if (resume && skills.length < 4) {
    alerts.push({
      id: 'sparse-skills',
      title: `Sparse Technical Stack (${skills.length} Skills Found)`,
      severity: 'warning',
      detail:
        'Fewer than 4 distinct technical skills were detected, limiting tailored follow-up breadth.',
      suggestion:
        'Apply suggested focus topics below or upload a resume with an explicit Skills section.',
    });
  } else if (recommendedTopics.length > 0 && resume) {
    alerts.push({
      id: 'role-alignment',
      title: `Target Gap for ${targetRole || 'Target Role'}`,
      severity: 'advisory',
      detail: `Your resume stack did not explicitly surface key ${roundType.toLowerCase()} areas (${recommendedTopics.join(', ')}).`,
      suggestion:
        'Apply these topics to Specific Focus Topics so your mock session still drills them.',
    });
  } else if (resume) {
    alerts.push({
      id: 'skills-passed',
      title: `Technical Stack Coverage (${skills.length} Skills)`,
      severity: 'passed',
      detail:
        'Detected stack provides clear anchors for targeted coding and design probes.',
      suggestion: 'Keep high-level trade-offs crisp across your top stack items.',
    });
  }

  // 5. File Hygiene / Summary Check
  if (
    uploadedFileSize !== null &&
    uploadedFileSize !== undefined &&
    uploadedFileName &&
    !uploadedFileName.toLowerCase().endsWith('.txt') &&
    uploadedFileSize < 1500
  ) {
    alerts.push({
      id: 'tiny-binary-file',
      title: 'Unusually Small Document Size',
      severity: 'advisory',
      detail: `${uploadedFileName} is ${(uploadedFileSize / 1024).toFixed(1)} KB, which may indicate minimal selectable text.`,
      suggestion: 'Verify extracted projects above before starting.',
    });
  }

  return {
    alerts,
    recommendedTopics:
      recommendedTopics.length > 0
        ? recommendedTopics
        : skills.slice(0, 3),
    metricsCount,
    verbCount: matchedVerbs.length,
  };
}

function cleanChecklistText(value: string): string {
  return value.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
}

export function buildResumeChecklistMarkdown(input: {
  fileLabel: string;
  targetRole: string;
  roundType: string;
  analysis: ResumeQualityAnalysis;
  generatedAtIso?: string;
}): { fileName: string; markdown: string } {
  const safeFileLabel =
    (input.fileLabel || 'resume')
      .replace(/[^\w.\- ]+/g, '')
      .trim() || 'resume';
  const baseSlug =
    safeFileLabel
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'resume';

  const alertItems = input.analysis.alerts.filter(
    (a) => a.severity !== 'passed'
  );
  const passedItems = input.analysis.alerts.filter(
    (a) => a.severity === 'passed'
  );

  const lines: string[] = [
    `# Resume Improvement Checklist — ${safeFileLabel}`,
    '',
    `- Generated: ${input.generatedAtIso || new Date().toISOString()}`,
    `- Target Role: ${cleanChecklistText(input.targetRole || 'Software Engineer')}`,
    `- Interview Round: ${cleanChecklistText(input.roundType || 'Technical')}`,
    `- Summary: ${alertItems.length} Actionable Alert(s) | ${passedItems.length} Passed | ${input.analysis.metricsCount} Metrics | ${input.analysis.verbCount} Action Verbs`,
    '',
    '## Actionable Improvements',
    '',
  ];

  if (alertItems.length === 0) {
    lines.push(
      '- [x] No critical resume gaps detected for the selected role and round.'
    );
  } else {
    alertItems.forEach((item) => {
      const tag = item.severity === 'warning' ? 'Priority' : 'Advisory';
      lines.push(`- [ ] **[${tag}] ${cleanChecklistText(item.title)}**`);
      lines.push(`  - Finding: ${cleanChecklistText(item.detail)}`);
      lines.push(`  - Action: ${cleanChecklistText(item.suggestion)}`);
    });
  }

  if (passedItems.length > 0) {
    lines.push('', '## Verified Readiness Checks', '');
    passedItems.forEach((item) => {
      lines.push(
        `- [x] **${cleanChecklistText(item.title)}** — ${cleanChecklistText(item.detail)}`
      );
    });
  }

  if (input.analysis.recommendedTopics.length > 0) {
    lines.push('', '## Recommended Interview Focus Topics', '');
    input.analysis.recommendedTopics.forEach((topic) => {
      lines.push(`- [ ] Drill concept: ${cleanChecklistText(topic)}`);
    });
  }

  return {
    fileName: `${baseSlug}-improvement-checklist.md`,
    markdown: `${lines.join('\n')}\n`,
  };
}
