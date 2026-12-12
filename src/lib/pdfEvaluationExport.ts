import { jsPDF } from 'jspdf';
import { InterviewSession, QuestionReview } from '../types';
import { sanitizeDownloadFilename } from './shareCodec';

export interface EvaluationPdfSkillMetric {
  label: string;
  value: number;
}

export interface EvaluationPdfInput {
  session: InterviewSession;
  evaluation: {
    overallScore?: number;
    crackProbability?: string;
    overallSummary?: string;
    speakingSkills?: string;
    technicalSkills?: string;
    deepDive?: string;
    improvements?: string[];
    studyTopics?: string[];
  };
  skillRows: EvaluationPdfSkillMetric[];
  questionReviews: QuestionReview[];
  tierDisplay: string;
}

type RgbColor = [number, number, number];

const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const MARGIN_X_MM = 15;
const CONTENT_WIDTH_MM = PAGE_WIDTH_MM - MARGIN_X_MM * 2;
const TOP_MARGIN_MM = 16;
const BOTTOM_LIMIT_MM = 278;

const COLORS: {
  brandPrimary: RgbColor;
  brandAccent: RgbColor;
  brandTint: RgbColor;
  surfaceTint: RgbColor;
  borderLight: RgbColor;
  trackBg: RgbColor;
  inkDark: RgbColor;
  inkBody: RgbColor;
  inkMuted: RgbColor;
  green: RgbColor;
  greenTint: RgbColor;
  rose: RgbColor;
  roseTint: RgbColor;
  amber: RgbColor;
} = {
  brandPrimary: [91, 33, 182],
  brandAccent: [109, 40, 217],
  brandTint: [245, 243, 255],
  surfaceTint: [250, 248, 255],
  borderLight: [224, 215, 243],
  trackBg: [237, 233, 254],
  inkDark: [20, 15, 31],
  inkBody: [54, 47, 71],
  inkMuted: [90, 81, 112],
  green: [4, 120, 87],
  greenTint: [236, 253, 245],
  rose: [190, 18, 60],
  roseTint: [255, 241, 242],
  amber: [180, 83, 9],
};

/**
 * Normalizes strings into clean WinAnsi-safe text for built-in jsPDF Helvetica fonts
 * while preserving paragraph breaks and ASCII technical notation.
 */
export function toPdfSafeText(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\r\n/g, '\n')
    .replace(/[\u2192\u2794\u21D2]/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2014/g, ' -- ')
    .replace(/[\u2013\u2212]/g, '-')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u00B7]/g, '-')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2248/g, '~=')
    .replace(/[^\x09\x0A\x20-\xFF]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim();
}

export function buildEvaluationPdfFilename(company: string, role?: string): string {
  const safeCompany = sanitizeDownloadFilename(
    String(company || 'session').toLowerCase(),
    'session'
  );
  const safeRole = role
    ? sanitizeDownloadFilename(String(role).toLowerCase(), '')
    : '';
  return safeRole && safeRole !== 'session'
    ? `interview-summary-${safeCompany}-${safeRole}.pdf`
    : `interview-summary-${safeCompany}.pdf`;
}

function getScoreTone(score: number): {
  fg: RgbColor;
  tint: RgbColor;
  label: string;
} {
  if (score >= 80) {
    return { fg: COLORS.green, tint: COLORS.greenTint, label: 'Strong' };
  }
  if (score >= 60) {
    return { fg: COLORS.brandPrimary, tint: COLORS.brandTint, label: 'Proficient' };
  }
  return { fg: COLORS.rose, tint: COLORS.roseTint, label: 'Needs Focus' };
}

function getReadinessTone(probability: string, overallScore: number): {
  fg: RgbColor;
  tint: RgbColor;
} {
  const lower = probability.toLowerCase();
  if (lower.includes('high') || (!lower && overallScore >= 80)) {
    return { fg: COLORS.green, tint: COLORS.greenTint };
  }
  if (lower.includes('possible') || (!lower && overallScore >= 60)) {
    return { fg: COLORS.brandPrimary, tint: COLORS.brandTint };
  }
  return { fg: COLORS.rose, tint: COLORS.roseTint };
}

export function createEvaluationSummaryPdf(input: EvaluationPdfInput): {
  pdf: jsPDF;
  filename: string;
} {
  const { session, evaluation, skillRows, questionReviews, tierDisplay } = input;
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const company = toPdfSafeText(session.company) || 'Interview Session';
  const role = toPdfSafeText(session.role) || 'Candidate';
  const roundType = toPdfSafeText(session.type) || 'Technical';
  const difficulty = toPdfSafeText(session.difficulty) || 'Medium';
  const expText =
    session.experience !== undefined
      ? session.experience >= 25
        ? '25+ yrs'
        : `${session.experience} yrs`
      : '';
  const overallScore = Math.max(
    0,
    Math.min(100, Math.round(Number(evaluation.overallScore ?? 0)))
  );
  const readiness = toPdfSafeText(evaluation.crackProbability) || 'Evaluated';
  const readinessTone = getReadinessTone(readiness, overallScore);
  const overallTone = getScoreTone(overallScore);

  const generatedDate = (() => {
    const parsed = session.startTime ? new Date(session.startTime) : new Date();
    const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  })();

  let cursorY = TOP_MARGIN_MM;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > BOTTOM_LIMIT_MM) {
      pdf.addPage();
      cursorY = TOP_MARGIN_MM;
    }
  };

  const drawSectionHeading = (title: string, subtitle?: string) => {
    ensureSpace(14);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(...COLORS.brandPrimary);
    pdf.text(toPdfSafeText(title), MARGIN_X_MM, cursorY);

    if (subtitle) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(...COLORS.inkMuted);
      pdf.text(
        toPdfSafeText(subtitle),
        MARGIN_X_MM + CONTENT_WIDTH_MM,
        cursorY,
        { align: 'right' }
      );
    }

    cursorY += 2.2;
    pdf.setDrawColor(...COLORS.borderLight);
    pdf.setLineWidth(0.35);
    pdf.line(MARGIN_X_MM, cursorY, MARGIN_X_MM + CONTENT_WIDTH_MM, cursorY);
    cursorY += 5.5;
  };

  const renderWrappedLines = (
    text: string,
    x: number,
    maxWidth: number,
    lineHeightMm = 4.6,
    fontSize = 9.5,
    color: RgbColor = COLORS.inkBody,
    fontStyle: 'normal' | 'bold' = 'normal'
  ) => {
    const safe = toPdfSafeText(text);
    if (!safe) return;
    pdf.setFont('helvetica', fontStyle);
    pdf.setFontSize(fontSize);
    pdf.setTextColor(...color);

    const paragraphs = safe.split(/\n+/).filter((p) => p.trim().length > 0);
    paragraphs.forEach((para, idx) => {
      const lines = pdf.splitTextToSize(para, maxWidth) as string[];
      for (const line of lines) {
        ensureSpace(lineHeightMm + 1);
        pdf.text(line, x, cursorY);
        cursorY += lineHeightMm;
      }
      if (idx < paragraphs.length - 1) {
        cursorY += 1.6;
      }
    });
  };

  // --- HEADER SUMMARY BANNER ---
  const metaParts = [
    roundType,
    expText,
    toPdfSafeText(tierDisplay),
    difficulty,
    session.resumeProfile?.fileName
      ? `Resume: ${toPdfSafeText(session.resumeProfile.fileName)}`
      : '',
  ].filter(Boolean);
  const metaLine = metaParts.join('  |  ');
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  const metaWrapped = pdf.splitTextToSize(metaLine, CONTENT_WIDTH_MM - 54) as string[];

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  const titleWrapped = pdf.splitTextToSize(
    `${company} - ${role}`,
    CONTENT_WIDTH_MM - 54
  ) as string[];

  const bannerHeight = Math.max(
    36,
    18 + titleWrapped.length * 6 + metaWrapped.length * 4.2 + 8
  );

  pdf.setFillColor(...COLORS.surfaceTint);
  pdf.setDrawColor(...COLORS.borderLight);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(
    MARGIN_X_MM,
    cursorY,
    CONTENT_WIDTH_MM,
    bannerHeight,
    3,
    3,
    'FD'
  );

  // Left violet accent bar
  pdf.setFillColor(...COLORS.brandPrimary);
  pdf.roundedRect(MARGIN_X_MM, cursorY, 2.5, bannerHeight, 1.5, 1.5, 'F');

  const headerLeftX = MARGIN_X_MM + 6.5;
  let bannerY = cursorY + 7;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.brandAccent);
  pdf.text('INTERVIEWCOACH  |  EXECUTIVE EVALUATION SUMMARY', headerLeftX, bannerY);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(...COLORS.inkMuted);
  pdf.text(
    `Date: ${generatedDate}`,
    MARGIN_X_MM + CONTENT_WIDTH_MM - 4,
    bannerY,
    { align: 'right' }
  );

  bannerY += 6.5;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(...COLORS.inkDark);
  for (const tLine of titleWrapped) {
    pdf.text(tLine, headerLeftX, bannerY);
    bannerY += 6;
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(...COLORS.inkMuted);
  for (const mLine of metaWrapped) {
    pdf.text(mLine, headerLeftX, bannerY);
    bannerY += 4.2;
  }

  bannerY += 1.5;
  pdf.setFillColor(...readinessTone.tint);
  pdf.setDrawColor(...readinessTone.fg);
  pdf.setLineWidth(0.25);
  const badgeText = `Hire Readiness: ${readiness}`;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  const badgeWidth = Math.min(CONTENT_WIDTH_MM - 58, pdf.getTextWidth(badgeText) + 7);
  pdf.roundedRect(headerLeftX, bannerY - 3.6, badgeWidth, 5.6, 1.5, 1.5, 'FD');
  pdf.setTextColor(...readinessTone.fg);
  pdf.text(badgeText, headerLeftX + 3.5, bannerY + 0.3);

  // Right-hand score box
  const scoreBoxW = 42;
  const scoreBoxH = 22;
  const scoreBoxX = MARGIN_X_MM + CONTENT_WIDTH_MM - scoreBoxW - 4;
  const scoreBoxY = cursorY + 10.5;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(...COLORS.borderLight);
  pdf.setLineWidth(0.35);
  pdf.roundedRect(scoreBoxX, scoreBoxY, scoreBoxW, scoreBoxH, 2.5, 2.5, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7);
  pdf.setTextColor(...COLORS.inkMuted);
  pdf.text('OVERALL SCORE', scoreBoxX + scoreBoxW / 2, scoreBoxY + 5.5, {
    align: 'center',
  });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(...overallTone.fg);
  pdf.text(`${overallScore}`, scoreBoxX + scoreBoxW / 2 - 4.5, scoreBoxY + 15.5, {
    align: 'center',
  });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(...COLORS.inkMuted);
  pdf.text('/ 100', scoreBoxX + scoreBoxW / 2 + 5.5, scoreBoxY + 15.2, {
    align: 'center',
  });

  cursorY += bannerHeight + 8;

  // --- SECTION 1: COMPETENCY SCORE METRICS ---
  drawSectionHeading('Competency Score Metrics', '0-100 Scale');

  const safeSkillRows = skillRows.length
    ? skillRows
    : [{ label: 'Overall Performance', value: overallScore }];

  const metricBarX = MARGIN_X_MM + 52;
  const metricBarW = 86;
  const metricBarH = 3.2;

  for (const metric of safeSkillRows) {
    ensureSpace(9.5);
    const val = Math.max(0, Math.min(100, Math.round(Number(metric.value ?? 0))));
    const tone = getScoreTone(val);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.inkDark);
    pdf.text(toPdfSafeText(metric.label), MARGIN_X_MM, cursorY);

    // Track bar
    pdf.setFillColor(...COLORS.trackBg);
    pdf.roundedRect(metricBarX, cursorY - 2.7, metricBarW, metricBarH, 1.2, 1.2, 'F');

    // Fill bar
    const fillW = Math.max(val > 0 ? 2.4 : 0, (metricBarW * val) / 100);
    if (fillW > 0) {
      pdf.setFillColor(...tone.fg);
      pdf.roundedRect(metricBarX, cursorY - 2.7, fillW, metricBarH, 1.2, 1.2, 'F');
    }

    // Numeric score & tier status right-aligned
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.inkDark);
    pdf.text(`${val}%`, MARGIN_X_MM + CONTENT_WIDTH_MM - 26, cursorY, {
      align: 'right',
    });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(...tone.fg);
    pdf.text(tone.label, MARGIN_X_MM + CONTENT_WIDTH_MM, cursorY, {
      align: 'right',
    });

    cursorY += 7.5;
  }

  cursorY += 3;

  // --- SECTION 2: EXECUTIVE TAKEAWAY & ASSESSMENTS ---
  drawSectionHeading('Executive Summary & Assessments');

  const summaryBlocks: { heading: string; content?: string }[] = [
    { heading: 'Executive Takeaway', content: evaluation.overallSummary },
    { heading: 'Communication Clarity', content: evaluation.speakingSkills },
    { heading: 'Technical Accuracy', content: evaluation.technicalSkills },
  ];

  for (const block of summaryBlocks) {
    const cleanContent = toPdfSafeText(block.content);
    if (!cleanContent) continue;
    ensureSpace(14);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(...COLORS.inkDark);
    pdf.text(block.heading, MARGIN_X_MM, cursorY);
    cursorY += 4.6;
    renderWrappedLines(cleanContent, MARGIN_X_MM, CONTENT_WIDTH_MM, 4.5, 9.2, COLORS.inkBody);
    cursorY += 3;
  }

  // --- SECTION 3: PRIORITY IMPROVEMENTS & TARGETED STUDY TOPICS ---
  const improvements = Array.isArray(evaluation.improvements)
    ? evaluation.improvements.map(toPdfSafeText).filter(Boolean)
    : [];
  const studyTopics = Array.isArray(evaluation.studyTopics)
    ? evaluation.studyTopics.map(toPdfSafeText).filter(Boolean)
    : [];

  if (improvements.length > 0 || studyTopics.length > 0) {
    drawSectionHeading('Action Plan & Study Roadmap');

    if (improvements.length > 0) {
      ensureSpace(10);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(...COLORS.amber);
      pdf.text('Priority Improvements', MARGIN_X_MM, cursorY);
      cursorY += 4.8;

      improvements.forEach((item, idx) => {
        const lines = pdf.splitTextToSize(item, CONTENT_WIDTH_MM - 9) as string[];
        ensureSpace(lines.length * 4.5 + 2);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.8);
        pdf.setTextColor(...COLORS.brandPrimary);
        pdf.text(`0${idx + 1}`, MARGIN_X_MM, cursorY);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.2);
        pdf.setTextColor(...COLORS.inkBody);
        lines.forEach((line) => {
          pdf.text(line, MARGIN_X_MM + 8, cursorY);
          cursorY += 4.5;
        });
        cursorY += 1.4;
      });
      cursorY += 2.5;
    }

    if (studyTopics.length > 0) {
      ensureSpace(10);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.5);
      pdf.setTextColor(...COLORS.brandPrimary);
      pdf.text('Targeted Study Topics', MARGIN_X_MM, cursorY);
      cursorY += 4.8;

      studyTopics.forEach((topic, idx) => {
        const lines = pdf.splitTextToSize(topic, CONTENT_WIDTH_MM - 9) as string[];
        ensureSpace(lines.length * 4.5 + 2);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.8);
        pdf.setTextColor(...COLORS.brandAccent);
        pdf.text(`0${idx + 1}`, MARGIN_X_MM, cursorY);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.2);
        pdf.setTextColor(...COLORS.inkBody);
        lines.forEach((line) => {
          pdf.text(line, MARGIN_X_MM + 8, cursorY);
          cursorY += 4.5;
        });
        cursorY += 1.4;
      });
      cursorY += 2.5;
    }
  }

  // --- SECTION 4: COMPREHENSIVE DEEP-DIVE ANALYSIS ---
  const deepDiveText = toPdfSafeText(evaluation.deepDive);
  if (deepDiveText) {
    drawSectionHeading('Comprehensive Deep-Dive Analysis');
    renderWrappedLines(deepDiveText, MARGIN_X_MM, CONTENT_WIDTH_MM, 4.6, 9.2, COLORS.inkBody);
    cursorY += 3;
  }

  // --- SECTION 5: QUESTION-BY-QUESTION BREAKDOWN ---
  if (questionReviews.length > 0) {
    drawSectionHeading(
      'Question-by-Question Evaluation Breakdown',
      `${questionReviews.length} ${questionReviews.length === 1 ? 'Question' : 'Questions'}`
    );

    questionReviews.forEach((item, idx) => {
      const rating = Math.max(0, Math.min(100, Math.round(Number(item.rating ?? overallScore))));
      const tone = getScoreTone(rating);
      const verdictText = toPdfSafeText(item.verdict) || tone.label;
      const questionText = toPdfSafeText(item.question) || `Question ${idx + 1}`;

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.8);
      const qLines = pdf.splitTextToSize(questionText, CONTENT_WIDTH_MM - 6) as string[];

      // Keep the Q header bar + question text together on the same page
      ensureSpace(14 + qLines.length * 4.6);

      // Header bar for question
      pdf.setFillColor(...COLORS.surfaceTint);
      pdf.setDrawColor(...COLORS.borderLight);
      pdf.setLineWidth(0.3);
      pdf.roundedRect(MARGIN_X_MM, cursorY - 3.6, CONTENT_WIDTH_MM, 6.2, 1.2, 1.2, 'FD');

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.8);
      pdf.setTextColor(...COLORS.brandPrimary);
      pdf.text(`Q${idx + 1}`, MARGIN_X_MM + 3, cursorY + 0.5);

      pdf.setTextColor(...tone.fg);
      pdf.text(verdictText, MARGIN_X_MM + 13, cursorY + 0.5);

      pdf.setTextColor(...COLORS.inkDark);
      pdf.text(`${rating} / 100`, MARGIN_X_MM + CONTENT_WIDTH_MM - 3, cursorY + 0.5, {
        align: 'right',
      });

      cursorY += 6.5;

      // Question Prompt
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9.8);
      pdf.setTextColor(...COLORS.inkDark);
      for (const line of qLines) {
        pdf.text(line, MARGIN_X_MM + 1.5, cursorY);
        cursorY += 4.6;
      }
      cursorY += 1.8;

      const subBlocks: {
        label: string;
        body: string;
        labelColor: RgbColor;
      }[] = [
        {
          label: 'Your Response',
          body: toPdfSafeText(item.candidateAnswer) || 'No candidate response recorded.',
          labelColor: COLORS.inkMuted,
        },
        {
          label: 'Interviewer Critique',
          body: toPdfSafeText(item.feedback) || 'No detailed critique provided.',
          labelColor: COLORS.amber,
        },
        {
          label: 'Ideal Benchmark Answer',
          body: toPdfSafeText(item.idealAnswer) || 'No benchmark guidance provided.',
          labelColor: COLORS.brandPrimary,
        },
      ];

      for (const sub of subBlocks) {
        ensureSpace(10);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8.4);
        pdf.setTextColor(...sub.labelColor);
        pdf.text(sub.label, MARGIN_X_MM + 3, cursorY);
        cursorY += 4.1;
        renderWrappedLines(
          sub.body,
          MARGIN_X_MM + 3,
          CONTENT_WIDTH_MM - 5,
          4.4,
          8.9,
          COLORS.inkBody
        );
        cursorY += 1.6;
      }

      cursorY += 4;
    });
  }

  // --- RUNNING FOOTERS ON EVERY PAGE ---
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setDrawColor(...COLORS.borderLight);
    pdf.setLineWidth(0.25);
    pdf.line(MARGIN_X_MM, PAGE_HEIGHT_MM - 13, MARGIN_X_MM + CONTENT_WIDTH_MM, PAGE_HEIGHT_MM - 13);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(...COLORS.inkMuted);
    pdf.text(
      `InterviewCoach Executive Evaluation  |  ${company} (${role})`,
      MARGIN_X_MM,
      PAGE_HEIGHT_MM - 8.5
    );
    pdf.text(
      `Page ${p} of ${totalPages}`,
      MARGIN_X_MM + CONTENT_WIDTH_MM,
      PAGE_HEIGHT_MM - 8.5,
      { align: 'right' }
    );
  }

  return {
    pdf,
    filename: buildEvaluationPdfFilename(session.company, session.role),
  };
}

export function downloadEvaluationSummaryPdf(input: EvaluationPdfInput): string {
  const { pdf, filename } = createEvaluationSummaryPdf(input);
  pdf.save(filename);
  return filename;
}
