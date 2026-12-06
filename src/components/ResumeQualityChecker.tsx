import React, { useMemo, useState } from 'react';
import { ResumeProfile } from '../types';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Info,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

export type QualitySeverity = 'warning' | 'advisory' | 'passed';

export interface ResumeQualityAlert {
  id: string;
  title: string;
  severity: QualitySeverity;
  detail: string;
  suggestion: string;
}

interface ResumeQualityCheckerProps {
  resume: ResumeProfile | null | undefined;
  rawText?: string | null;
  uploadedFileName?: string | null;
  uploadedFileSize?: number | null;
  parsing?: boolean;
  targetRole: string;
  roundType: string;
  onApplyFocusTopics?: (topics: string) => void;
}

const STRONG_ACTION_VERBS = [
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
];

const WEAK_PHRASES = [
  'responsible for',
  'helped with',
  'worked on',
  'assisted with',
  'duties included',
  'participated in',
];

function extractMetricsCount(corpus: string): number {
  const matches = corpus.match(
    /(?:\b\d+(?:\.\d+)?%|\$[\d,]+(?:\.\d+)?[kmb]?|\b\d+(?:\.\d+)?x\b|\b\d+(?:\.\d+)?\s*(?:ms|s|sec|secs|seconds|min|mins|users|customers|req\/s|rps|qps|tps|gb|tb|mb|k|m|b)\b)/gi
  );
  return matches ? matches.length : 0;
}

function analyzeResumeQuality(
  resume: ResumeProfile | null | undefined,
  rawText: string | null | undefined,
  uploadedFileName: string | null | undefined,
  uploadedFileSize: number | null | undefined,
  targetRole: string,
  roundType: string
): {
  alerts: ResumeQualityAlert[];
  recommendedTopics: string[];
  metricsCount: number;
  verbCount: number;
} {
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
  const roleLower = targetRole.toLowerCase();
  const recommendedTopics: string[] = [];

  if (roleLower.includes('frontend') && !lowerSkills.some((s) => s.includes('react') || s.includes('typescript') || s.includes('css'))) {
    recommendedTopics.push('React concurrency', 'Web performance');
  }
  if ((roleLower.includes('backend') || roleLower.includes('system')) && !lowerSkills.some((s) => s.includes('sql') || s.includes('redis') || s.includes('kafka'))) {
    recommendedTopics.push('Distributed caching', 'Database indexing');
  }
  if (roundType === 'System Design') {
    recommendedTopics.push('Sharding & replication', 'Rate limiting');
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
      title: `Target Gap for ${targetRole}`,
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

export function ResumeQualityChecker({
  resume,
  rawText,
  uploadedFileName,
  uploadedFileSize,
  parsing = false,
  targetRole,
  roundType,
  onApplyFocusTopics,
}: ResumeQualityCheckerProps) {
  const [filter, setFilter] = useState<'all' | 'alerts' | 'passed'>('all');
  const [scanTick, setScanTick] = useState(0);
  const [downloadedNotice, setDownloadedNotice] = useState(false);

  const hasContent = Boolean(resume || (rawText && rawText.trim().length > 0));

  const analysis = useMemo(
    () =>
      analyzeResumeQuality(
        resume,
        rawText,
        uploadedFileName,
        uploadedFileSize,
        targetRole,
        roundType
      ),
    [
      resume,
      rawText,
      uploadedFileName,
      uploadedFileSize,
      targetRole,
      roundType,
      scanTick,
    ]
  );

  const alertItems = analysis.alerts.filter((a) => a.severity !== 'passed');
  const passedItems = analysis.alerts.filter((a) => a.severity === 'passed');

  const visibleAlerts =
    filter === 'alerts'
      ? alertItems
      : filter === 'passed'
        ? passedItems
        : analysis.alerts;

  const handleDownloadChecklist = () => {
    const safeFileLabel = (uploadedFileName || resume?.fileName || 'resume')
      .replace(/[^\w.\- ]+/g, '')
      .trim() || 'resume';
    const baseSlug = safeFileLabel
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'resume';

    const lines: string[] = [
      `# Resume Improvement Checklist — ${safeFileLabel}`,
      '',
      `- Generated: ${new Date().toISOString()}`,
      `- Target Role: ${targetRole}`,
      `- Interview Round: ${roundType}`,
      `- Summary: ${alertItems.length} Actionable Alert(s) | ${passedItems.length} Passed | ${analysis.metricsCount} Metrics | ${analysis.verbCount} Action Verbs`,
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
        lines.push(`- [ ] **[${tag}] ${item.title}**`);
        lines.push(`  - Finding: ${item.detail}`);
        lines.push(`  - Action: ${item.suggestion}`);
      });
    }

    if (passedItems.length > 0) {
      lines.push('', '## Verified Readiness Checks', '');
      passedItems.forEach((item) => {
        lines.push(`- [x] **${item.title}** — ${item.detail}`);
      });
    }

    if (analysis.recommendedTopics.length > 0) {
      lines.push('', '## Recommended Interview Focus Topics', '');
      analysis.recommendedTopics.forEach((topic) => {
        lines.push(`- [ ] Drill concept: ${topic}`);
      });
    }

    const blob = new Blob([lines.join('\n') + '\n'], {
      type: 'text/markdown;charset=utf-8',
    });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${baseSlug}-improvement-checklist.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

    setDownloadedNotice(true);
    window.setTimeout(() => setDownloadedNotice(false), 2500);
  };

  return (
    <section
      aria-label="Resume quality checker"
      className="amoled-surface rounded-2xl p-6 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck
            size={18}
            className="text-violet-700 dark:text-violet-400 shrink-0"
          />
          <div>
            <h2 className="text-base font-bold text-[#140f1f] dark:text-white">
              Resume Quality Checker
            </h2>
            {hasContent && !parsing && (
              <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] tabular-nums mt-0.5">
                {alertItems.length} Actionable Alert
                {alertItems.length === 1 ? '' : 's'} · {passedItems.length}{' '}
                Passed · {analysis.metricsCount} Metrics · {analysis.verbCount}{' '}
                Action Verbs
              </p>
            )}
          </div>
        </div>

        {hasContent && !parsing && (
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleDownloadChecklist}
              aria-label="Download resume improvement checklist"
              className="text-xs font-semibold text-violet-700 dark:text-violet-300 hover:text-violet-900 dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Download size={13} />
              <span>
                {downloadedNotice ? 'Checklist Saved' : 'Download Checklist'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setScanTick((t) => t + 1)}
              aria-label="Re-scan resume quality"
              className="text-xs font-medium text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw size={13} />
              <span>Re-scan</span>
            </button>
          </div>
        )}
      </div>

      {parsing ? (
        <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
          Scanning uploaded file for quantified metrics, ownership action verbs,
          and {targetRole} keyword alignment...
        </div>
      ) : !hasContent ? (
        <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
          Upload a PDF, DOCX, or TXT resume above for an instant pre-interview
          audit covering missing metrics, action verbs, project depth, and{' '}
          {targetRole} alignment.
        </div>
      ) : (
        <>
          {/* Filter Segmented Control */}
          <div
            role="tablist"
            aria-label="Filter quality checks"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#f3effb] dark:bg-[#120b1f] border border-[#e4ddf5] dark:border-[#26193f]"
          >
            {(
              [
                { id: 'all', label: `All (${analysis.alerts.length})` },
                { id: 'alerts', label: `Alerts (${alertItems.length})` },
                { id: 'passed', label: `Passed (${passedItems.length})` },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-white dark:bg-black text-[#140f1f] dark:text-white shadow-sm'
                      : 'text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Alerts List */}
          {visibleAlerts.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] p-4 text-xs text-[#5a5170] dark:text-[#a69cbe]">
              No items match this filter.
            </div>
          ) : (
            <div className="divide-y divide-[#e4ddf5] dark:divide-[#26193f] rounded-xl bg-white dark:bg-black/70 border border-[#e4ddf5] dark:border-[#26193f] overflow-hidden">
              {visibleAlerts.map((item) => {
                const isWarning = item.severity === 'warning';
                const isAdvisory = item.severity === 'advisory';
                return (
                  <div key={item.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#140f1f] dark:text-white">
                        {isWarning ? (
                          <AlertTriangle
                            size={14}
                            className="text-amber-600 dark:text-amber-400 shrink-0"
                          />
                        ) : isAdvisory ? (
                          <Info
                            size={14}
                            className="text-violet-700 dark:text-violet-400 shrink-0"
                          />
                        ) : (
                          <CheckCircle2
                            size={14}
                            className="text-emerald-600 dark:text-emerald-400 shrink-0"
                          />
                        )}
                        <span>{item.title}</span>
                      </div>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          isWarning
                            ? 'text-amber-700 dark:text-amber-400'
                            : isAdvisory
                              ? 'text-violet-700 dark:text-violet-300'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isWarning
                          ? 'Action Needed'
                          : isAdvisory
                            ? 'Improve'
                            : 'Ready'}
                      </span>
                    </div>
                    <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed">
                      {item.detail}
                    </p>
                    <p className="text-[11px] text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                      Tip: {item.suggestion}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* One-click Focus Topic Helper */}
          {alertItems.length > 0 &&
            analysis.recommendedTopics.length > 0 &&
            onApplyFocusTopics && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#5a5170] dark:text-[#a69cbe]">
                  Fill gap with focus drill:{' '}
                  <strong className="text-[#140f1f] dark:text-white font-medium">
                    {analysis.recommendedTopics.join(', ')}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onApplyFocusTopics(analysis.recommendedTopics.join(', '))
                  }
                  className="px-3 py-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles size={13} />
                  <span>Apply Focus Topics</span>
                </button>
              </div>
            )}
        </>
      )}
    </section>
  );
}
