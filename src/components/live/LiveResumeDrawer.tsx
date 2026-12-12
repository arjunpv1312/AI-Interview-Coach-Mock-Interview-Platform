import { ResumeProfile } from '../../types';
import { FileText, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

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
  return (
    <AnimatePresence>
      {open && resume && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="amoled-surface rounded-2xl p-5 border-violet-500/35"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#140f1f] dark:text-white">
              <FileText
                size={16}
                className="text-violet-700 dark:text-violet-400"
              />
              <span>
                Active Resume Reference · {resume.candidateName} (
                {resume.fileName})
              </span>
            </div>
            <button
              type="button"
              aria-label="Close resume drawer"
              onClick={onClose}
              className="p-1 text-[#5a5170] dark:text-[#a69cbe] hover:text-[#140f1f] dark:hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-violet-700 dark:text-violet-400">
                Core Skills
              </div>
              <p className="text-[#362f47] dark:text-[#d8d0ea] leading-relaxed">
                {resume.skills.slice(0, 12).join(' · ') || 'None parsed'}
              </p>
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-purple-700 dark:text-purple-400">
                Highlighted Projects
              </div>
              <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                {resume.projects.slice(0, 3).map((p, idx) => (
                  <li key={idx} className="truncate">
                    · {p.name}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-white dark:bg-black border border-[#e4ddf5] dark:border-[#26193f] rounded-xl p-3.5 space-y-1.5">
              <div className="font-semibold text-violet-700 dark:text-violet-300">
                Targeted Probe Angles
              </div>
              <ul className="space-y-1 text-[#362f47] dark:text-[#d8d0ea]">
                {resume.tailoredAngles.slice(0, 2).map((angle, idx) => (
                  <li key={idx} className="line-clamp-2">
                    · {angle}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
