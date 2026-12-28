import React, { useId } from 'react';
import { ResumeProfile } from '../../types';
import {
  hasSystemModifierKey,
  isComposingShortcutEvent,
} from '../../lib/keyboardShortcuts';
import { FileText, X } from 'lucide-react';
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

  const skills = Array.isArray(resume?.skills)
    ? resume.skills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const projects = Array.isArray(resume?.projects)
    ? resume.projects.filter(
        (p) => Boolean(p && typeof p.name === 'string' && p.name.trim().length > 0)
      )
    : [];
  const tailoredAngles = Array.isArray(resume?.tailoredAngles)
    ? resume.tailoredAngles.filter(
        (angle): angle is string => typeof angle === 'string' && angle.trim().length > 0
      )
    : [];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      e.key === 'Escape' &&
      !e.repeat &&
      !isComposingShortcutEvent(e.nativeEvent) &&
      !hasSystemModifierKey(e.nativeEvent)
    ) {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && resume && (
        <motion.div
          role="region"
          aria-labelledby={titleId}
          onKeyDown={handleKeyDown}
          initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          className="amoled-surface rounded-2xl p-5 border-violet-500/35"
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#140f1f] dark:text-white min-w-0">
              <FileText
                size={16}
                aria-hidden="true"
                className="text-violet-700 dark:text-violet-400 shrink-0"
              />
              <span id={titleId} className="truncate">
                Active Resume Reference · {resume.candidateName || 'Candidate'} (
                {resume.fileName || 'resume'})
              </span>
            </div>
            <button
              type="button"
              aria-label="Close resume drawer"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-violet-700 dark:text-violet-400">
                Core Skills
              </div>
              <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed break-words">
                {skills.slice(0, 12).join(' · ') || 'None parsed'}
              </p>
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-purple-700 dark:text-purple-400">
                Highlighted Projects
              </div>
              {projects.length > 0 ? (
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {projects.slice(0, 3).map((p, idx) => (
                    <li key={`${p.name}-${idx}`} className="truncate">
                      · {p.name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#5a5170] dark:text-[#a69cbe]">None parsed</p>
              )}
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-violet-700 dark:text-violet-300">
                Targeted Probe Angles
              </div>
              {tailoredAngles.length > 0 ? (
                <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                  {tailoredAngles.slice(0, 2).map((angle, idx) => (
                    <li key={`${angle}-${idx}`} className="line-clamp-2 break-words">
                      · {angle}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#5a5170] dark:text-[#a69cbe]">None parsed</p>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
