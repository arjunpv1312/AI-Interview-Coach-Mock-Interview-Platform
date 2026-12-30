import React, { useId, useState } from 'react';
import { ResumeProfile } from '../../types';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../../lib/keyboardShortcuts';
import { AlertCircle, FileText, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface LiveResumeDrawerProps {
  open: boolean;
  resume?: ResumeProfile | null;
  onClose: () => void;
}

export function LiveResumeDrawer({
  open,
  resume,
  onClose,
}: LiveResumeDrawerProps) {
  const titleId = useId();
  const prefersReducedMotion = useReducedMotion();
  const [closeError, setCloseError] = useState<string | null>(null);

  const safeCandidateName =
    typeof resume?.candidateName === 'string' && resume.candidateName.trim()
      ? resume.candidateName.trim()
      : 'Candidate';
  const safeFileName =
    typeof resume?.fileName === 'string' && resume.fileName.trim()
      ? resume.fileName.trim()
      : 'resume';
  const skills = Array.isArray(resume?.skills)
    ? resume.skills
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
    : [];
  const projects = Array.isArray(resume?.projects)
    ? resume.projects
        .filter(
          (p) => Boolean(p && typeof p.name === 'string' && p.name.trim().length > 0)
        )
        .map((p) => ({ ...p, name: p.name.trim() }))
    : [];
  const tailoredAngles = Array.isArray(resume?.tailoredAngles)
    ? resume.tailoredAngles
        .filter(
          (angle): angle is string =>
            typeof angle === 'string' && angle.trim().length > 0
        )
        .map((angle) => angle.trim())
    : [];

  const remainingSkills = Math.max(0, skills.length - 12);
  const remainingProjects = Math.max(0, projects.length - 3);
  const remainingAngles = Math.max(0, tailoredAngles.length - 2);

  const handleClose = () => {
    setCloseError(null);
    try {
      onClose();
    } catch {
      setCloseError('Unable to close the resume drawer right now.');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === 'Escape' &&
      !e.repeat &&
      !isComposingShortcutEvent(e.nativeEvent) &&
      !hasSystemModifierKey(e.nativeEvent)
    ) {
      e.preventDefault();
      e.stopPropagation();
      handleClose();
    }
  };

  return (
    <AnimatePresence>
      {open && resume && (
        <motion.section
          role="region"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
          className="amoled-surface rounded-2xl p-4 sm:p-5 border-violet-500/35 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <div className="flex items-start justify-between gap-3 mb-3 min-w-0">
            <div className="flex items-start gap-2 text-sm font-bold text-[#140f1f] dark:text-white min-w-0">
              <FileText
                size={16}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0 mt-0.5"
              />
              <h2 id={titleId} className="min-w-0 break-words leading-snug">
                Active Resume Reference · {safeCandidateName} ({safeFileName})
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close resume drawer"
              onClick={handleClose}
              className="p-1.5 rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {closeError && (
            <div
              role="alert"
              className="mb-3 flex items-start justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle
                  size={14}
                  aria-hidden="true"
                  className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400"
                />
                <span className="min-w-0 break-words">{closeError}</span>
              </div>
              <button
                type="button"
                onClick={() => setCloseError(null)}
                aria-label="Dismiss resume drawer error"
                className="p-0.5 rounded-md hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 text-xs min-w-0">
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3 sm:p-3.5 space-y-1.5 min-w-0">
              <h3 className="font-semibold text-violet-700 dark:text-violet-400">
                Core Skills
              </h3>
              <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                {skills.length > 0 ? (
                  <>
                    {skills.slice(0, 12).join(' · ')}
                    {remainingSkills > 0 ? ` (+${remainingSkills} more)` : ''}
                  </>
                ) : (
                  'None parsed'
                )}
              </p>
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3 sm:p-3.5 space-y-1.5 min-w-0">
              <h3 className="font-semibold text-purple-700 dark:text-purple-400">
                Highlighted Projects
              </h3>
              {projects.length > 0 ? (
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {projects.slice(0, 3).map((p, idx) => (
                    <li key={`${p.name}-${idx}`} className="break-words min-w-0">
                      · {p.name}
                    </li>
                  ))}
                  {remainingProjects > 0 && (
                    <li className="text-[#5a5170] dark:text-[#a69cbe]">
                      +{remainingProjects} more project
                      {remainingProjects === 1 ? '' : 's'}
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-[#5a5170] dark:text-[#a69cbe]">None parsed</p>
              )}
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3 sm:p-3.5 space-y-1.5 min-w-0">
              <h3 className="font-semibold text-violet-700 dark:text-violet-300">
                Targeted Probe Angles
              </h3>
              {tailoredAngles.length > 0 ? (
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {tailoredAngles.slice(0, 2).map((angle, idx) => (
                    <li
                      key={`${angle}-${idx}`}
                      className="line-clamp-2 break-words min-w-0"
                    >
                      · {angle}
                    </li>
                  ))}
                  {remainingAngles > 0 && (
                    <li className="text-[#5a5170] dark:text-[#a69cbe]">
                      +{remainingAngles} more angle
                      {remainingAngles === 1 ? '' : 's'}
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-[#5a5170] dark:text-[#a69cbe]">None parsed</p>
              )}
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
