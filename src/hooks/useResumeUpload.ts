import { useCallback, useEffect, useRef, useState } from 'react';
import { generateSecureId } from '../lib/CryptoVault';
import { apiFetch } from '../lib/sessionToken';
import { ResumeProfile } from '../types';
import { DiagnosticLevel, DiagnosticLogEntry } from '../components/ResumeDiagnosticLogs';

const MAX_RESUME_BYTES = 8 * 1024 * 1024;
const PARSE_TIMEOUT_MS = 48_000;

export type ResumeValidationResult =
  | {
      ok: true;
      kind: 'pdf' | 'docx' | 'txt';
      safeName: string;
    }
  | {
      ok: false;
      stage: 'FORMAT_CHECK' | 'SIZE_CHECK';
      error: string;
      detail?: string;
    };

export function validateResumeFileSelection(file: {
  name: string;
  size: number;
}): ResumeValidationResult {
  const rawName = typeof file?.name === 'string' ? file.name : 'resume';
  const safeName = rawName.replace(/[^\w.\- ]+/g, '').slice(0, 90) || 'resume';
  const lower = rawName.toLowerCase();

  const kind: 'pdf' | 'docx' | 'txt' | null = lower.endsWith('.pdf')
    ? 'pdf'
    : lower.endsWith('.docx')
      ? 'docx'
      : lower.endsWith('.txt')
        ? 'txt'
        : null;

  if (!kind) {
    const error = lower.endsWith('.doc')
      ? 'Legacy .doc files are unsupported. Save or export as .docx, .pdf, or .txt.'
      : 'Please upload a PDF, DOCX, or TXT resume file.';
    return {
      ok: false,
      stage: 'FORMAT_CHECK',
      error,
      detail: `Rejected extension on ${safeName}`,
    };
  }

  if (!Number.isFinite(file?.size) || file.size <= 0) {
    return {
      ok: false,
      stage: 'SIZE_CHECK',
      error: 'The selected file is empty.',
    };
  }

  if (file.size > MAX_RESUME_BYTES) {
    return {
      ok: false,
      stage: 'SIZE_CHECK',
      error: 'Resume file must be 8 MB or smaller.',
      detail: `Detected ${(file.size / (1024 * 1024)).toFixed(2)} MB (limit 8.00 MB)`,
    };
  }

  return { ok: true, kind, safeName };
}

export function isActiveUploadRequest(
  isMounted: boolean,
  currentGeneration: number,
  requestGeneration: number,
  aborted: boolean
): boolean {
  return isMounted && !aborted && currentGeneration === requestGeneration;
}

function readFileAsBase64(file: File, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('File read aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }

    const reader = new FileReader();
    const handleAbort = () => {
      try {
        reader.abort();
      } catch {
        // ignore FileReader abort race
      }
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
    };

    if (signal) {
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    reader.onload = () => {
      cleanup();
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => {
      cleanup();
      reject(new Error('Failed to read file.'));
    };
    reader.onabort = () => {
      cleanup();
      const abortErr = new Error('File read aborted.');
      abortErr.name = 'AbortError';
      reject(abortErr);
    };
    try {
      reader.readAsDataURL(file);
    } catch (err) {
      cleanup();
      reject(err instanceof Error ? err : new Error('Failed to read file.'));
    }
  });
}

interface UseResumeUploadOptions {
  saveToProfile: boolean;
  onParsed: (profile: ResumeProfile, persistToVault: boolean) => void;
  onCleared: () => void;
}

export function useResumeUpload({
  saveToProfile,
  onParsed,
  onCleared,
}: UseResumeUploadOptions) {
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [parseNotice, setParseNotice] = useState('');
  const [uploadedFileMeta, setUploadedFileMeta] = useState<{
    name: string;
    size: number;
    rawText: string | null;
  } | null>(null);
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticLogEntry[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const uploadGenerationRef = useRef(0);
  const isMountedRef = useRef(true);
  const saveToProfileRef = useRef(saveToProfile);
  saveToProfileRef.current = saveToProfile;
  const onParsedRef = useRef(onParsed);
  onParsedRef.current = onParsed;
  const onClearedRef = useRef(onCleared);
  onClearedRef.current = onCleared;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      uploadGenerationRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const appendLog = useCallback(
    (
      stage: string,
      level: DiagnosticLevel,
      message: string,
      detail?: string
    ) => {
      if (!isMountedRef.current) return;
      const now = new Date();
      const timestamp =
        now.toTimeString().slice(0, 8) +
        '.' +
        String(now.getMilliseconds()).padStart(3, '0');
      setDiagnosticLogs((prev) =>
        [
          ...prev,
          {
            id: generateSecureId('log'),
            timestamp,
            stage,
            level,
            message,
            detail,
          },
        ].slice(-60)
      );
    },
    []
  );

  const handleResumeFile = useCallback(
    async (file: File) => {
      setParseError('');
      setParseNotice('');

      if (!file || typeof file.name !== 'string') {
        const msg = 'No valid resume file was selected.';
        setParseError(msg);
        appendLog('FORMAT_CHECK', 'error', msg);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      const startedAt = performance.now();
      const safeRawName = file.name.trim() || 'resume';
      const preSafeName =
        safeRawName.replace(/[^\w.\- ]+/g, '').slice(0, 90) || 'resume';
      const safeSizeKb = Number.isFinite(file.size) && file.size >= 0
        ? (file.size / 1024).toFixed(1)
        : 'unknown';
      appendLog(
        'FILE_SELECTED',
        'info',
        `Selected "${preSafeName}" (${safeSizeKb} KB)`,
        `MIME: ${file.type || 'unspecified'}`
      );

      const validation = validateResumeFileSelection(file);
      if (!validation.ok) {
        setParseError(validation.error);
        appendLog(
          validation.stage,
          'error',
          validation.error,
          validation.detail
        );
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      appendLog(
        'VALIDATION_OK',
        'info',
        'Extension and 8 MB file size check passed.'
      );

      // Cancel any superseded in-flight parse request before initiating this generation
      const myGeneration = ++uploadGenerationRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      let timedOut = false;
      let serverRejectLogged = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, PARSE_TIMEOUT_MS);

      setUploadedFileMeta({
        name: safeRawName,
        size: file.size,
        rawText: null,
      });
      setParsing(true);

      try {
        const payload: {
          fileName: string;
          mimeType: string;
          textContent?: string;
          base64Data?: string;
        } = {
          fileName: file.name,
          mimeType: file.type,
        };
        const readStart = performance.now();

        if (validation.kind === 'txt') {
          const textVal = await file.text();
          if (
            !isActiveUploadRequest(
              isMountedRef.current,
              uploadGenerationRef.current,
              myGeneration,
              controller.signal.aborted
            )
          ) {
            return;
          }
          payload.textContent = textVal;
          setUploadedFileMeta({
            name: safeRawName,
            size: file.size,
            rawText: textVal,
          });
          appendLog(
            'CLIENT_READ',
            'info',
            `Read UTF text payload (${textVal.length.toLocaleString()} chars) in ${Math.round(performance.now() - readStart)} ms.`
          );
        } else {
          payload.base64Data = await readFileAsBase64(file, controller.signal);
          if (
            !isActiveUploadRequest(
              isMountedRef.current,
              uploadGenerationRef.current,
              myGeneration,
              controller.signal.aborted
            )
          ) {
            return;
          }
          appendLog(
            'CLIENT_ENCODE',
            'info',
            `Encoded binary document (${payload.base64Data.length.toLocaleString()} Base64 chars) in ${Math.round(performance.now() - readStart)} ms.`
          );
        }

        appendLog(
          'UPLOAD_DISPATCH',
          'info',
          'Sending document to ephemeral memory parser (/api/parse-resume, 48s timeout).'
        );

        const res = await apiFetch('/api/parse-resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        const rawBody = await res.text();
        if (
          !isActiveUploadRequest(
            isMountedRef.current,
            uploadGenerationRef.current,
            myGeneration,
            controller.signal.aborted
          )
        ) {
          return;
        }

        let data: {
          error?: string;
          warning?: string;
          extractionMode?: string;
          profile?: ResumeProfile;
        } = {};
        try {
          data = rawBody
            ? (JSON.parse(rawBody) as {
                error?: string;
                warning?: string;
                extractionMode?: string;
                profile?: ResumeProfile;
              })
            : {};
        } catch {
          throw new Error(
            res.status === 413
              ? 'Resume payload exceeded server upload limit. Try a file under 8 MB.'
              : `Unexpected server response (HTTP ${res.status}). Please retry.`
          );
        }

        if (!res.ok || data.error || !data.profile) {
          const errMsg =
            data.error || `Could not parse resume (HTTP ${res.status}).`;
          serverRejectLogged = true;
          appendLog(
            'SERVER_REJECT',
            'error',
            errMsg,
            `HTTP ${res.status} after ${Math.round(performance.now() - startedAt)} ms`
          );
          throw new Error(errMsg);
        }

        const parsedProfile: ResumeProfile = data.profile;
        if (data.warning) {
          setParseNotice(String(data.warning));
          appendLog(
            'FALLBACK_NOTICE',
            'warn',
            String(data.warning),
            `Mode: ${data.extractionMode || 'smart-fallback'}`
          );
        }

        const skillCount = Array.isArray(parsedProfile.skills)
          ? parsedProfile.skills.length
          : 0;
        const projectCount = Array.isArray(parsedProfile.projects)
          ? parsedProfile.projects.length
          : 0;

        appendLog(
          'PARSE_COMPLETE',
          'success',
          `Extracted ${skillCount} skills and ${projectCount} projects in ${Math.round(performance.now() - startedAt)} ms.`,
          `Pipeline mode: ${data.extractionMode || 'gemini-ai'} · Buffer wiped from server memory`
        );

        try {
          onParsedRef.current(parsedProfile, saveToProfileRef.current);
        } catch (callbackErr: unknown) {
          appendLog(
            'APPLY_PROFILE_ERROR',
            'warn',
            callbackErr instanceof Error && callbackErr.message
              ? callbackErr.message
              : 'Resume parsed, but saving it into the current view failed.'
          );
        }
      } catch (err: unknown) {
        // Ignore stale or intentionally cancelled requests (superseded upload, clear, unmount)
        if (!isMountedRef.current || uploadGenerationRef.current !== myGeneration) {
          return;
        }
        if (err instanceof Error && err.name === 'AbortError') {
          if (!timedOut) return;
          const timeoutMsg =
            'Resume parsing timed out after 48s. Try a smaller PDF or upload as DOCX/TXT.';
          setParseError(timeoutMsg);
          appendLog(
            'TIMEOUT_ABORT',
            'error',
            timeoutMsg,
            `Client AbortController fired at ${Math.round(performance.now() - startedAt)} ms`
          );
        } else {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : 'Failed to parse resume.';
          setParseError(msg);
          if (!serverRejectLogged) {
            appendLog(
              'PARSE_ERROR',
              'error',
              msg,
              `Aborted after ${Math.round(performance.now() - startedAt)} ms`
            );
          }
        }
      } finally {
        clearTimeout(timeoutId);
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        if (isMountedRef.current && uploadGenerationRef.current === myGeneration) {
          setParsing(false);
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        }
      }
    },
    [appendLog]
  );

  const clearResume = useCallback(() => {
    uploadGenerationRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setParsing(false);
    setParseError('');
    setParseNotice('');
    setUploadedFileMeta(null);
    appendLog(
      'RESUME_CLEARED',
      'info',
      'Removed resume from active setup configuration.'
    );
    if (fileInputRef.current) fileInputRef.current.value = '';
    try {
      onClearedRef.current();
    } catch {
      // keep local resume state cleared even if caller callback throws
    }
  }, [appendLog]);

  const clearDiagnosticLogs = useCallback(() => {
    setDiagnosticLogs([]);
  }, []);

  return {
    parsing,
    parseError,
    parseNotice,
    uploadedFileMeta,
    diagnosticLogs,
    clearDiagnosticLogs,
    fileInputRef,
    handleResumeFile,
    clearResume,
  };
}
