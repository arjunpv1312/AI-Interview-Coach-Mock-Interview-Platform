import { FileText, Globe } from 'lucide-react';

export function AppFooter() {
  return (
    <footer className="w-full mt-auto py-6 sm:py-8 px-4 sm:px-6 border-t border-[#e4ddf5] dark:border-[#26193f] bg-white dark:bg-black text-center text-[#5a5170] dark:text-[#a69cbe] relative z-10">
      <div className="max-w-7xl mx-auto flex flex-col items-center justify-center space-y-4 min-w-0">
        <nav aria-label="External links">
          <ul className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
            <li>
              <a
                href="https://www.linkedin.com/in/arjun-pv1312"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center p-2.5 bg-[#faf8ff] dark:bg-[#08050f] hover:bg-violet-600 hover:text-white rounded-xl transition-colors border border-[#e4ddf5] dark:border-[#26193f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                aria-label="LinkedIn (opens in new tab)"
                title="LinkedIn"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="w-4 h-4"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
              </a>
            </li>
            <li>
              <a
                href="https://personal-portfolio--serenayt06.replit.app"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center p-2.5 bg-[#faf8ff] dark:bg-[#08050f] hover:bg-violet-600 hover:text-white rounded-xl transition-colors border border-[#e4ddf5] dark:border-[#26193f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                aria-label="Portfolio (opens in new tab)"
                title="Portfolio"
              >
                <Globe className="w-4 h-4" aria-hidden="true" />
              </a>
            </li>
            <li>
              <a
                href="https://ais-pre-dy4l4r6gvgehsxaprdkgra-893539578143.asia-southeast1.run.app/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center p-2.5 bg-[#faf8ff] dark:bg-[#08050f] hover:bg-violet-600 hover:text-white rounded-xl transition-colors border border-[#e4ddf5] dark:border-[#26193f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-black"
                aria-label="AI Resume Analyzer (opens in new tab)"
                title="AI Resume Analyzer"
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </nav>
        <p className="text-xs text-[#5a5170] dark:text-[#a69cbe] leading-relaxed break-words min-w-0">
          Created by Arjun PV · InterviewCoach · AES-256-GCM Encrypted
        </p>
      </div>
    </footer>
  );
}
