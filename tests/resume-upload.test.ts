import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isActiveUploadRequest,
  validateResumeFileSelection,
} from '../src/hooks/useResumeUpload';

test('validateResumeFileSelection enforces extension allowlist, legacy .doc error, empty rejection, and 8 MB bound', () => {
  const validPdf = validateResumeFileSelection({ name: 'Resume_2026.PDF', size: 240_000 });
  assert.equal(validPdf.ok, true);
  if (validPdf.ok) assert.equal(validPdf.kind, 'pdf');

  const validDocx = validateResumeFileSelection({ name: 'CV.docx', size: 12_000 });
  assert.equal(validDocx.ok, true);
  if (validDocx.ok) assert.equal(validDocx.kind, 'docx');

  const validTxt = validateResumeFileSelection({ name: 'notes.txt', size: 1024 });
  assert.equal(validTxt.ok, true);
  if (validTxt.ok) assert.equal(validTxt.kind, 'txt');

  const legacyDoc = validateResumeFileSelection({ name: 'old_cv.doc', size: 10_000 });
  assert.equal(legacyDoc.ok, false);
  if (!legacyDoc.ok) {
    assert.equal(legacyDoc.stage, 'FORMAT_CHECK');
    assert.ok(legacyDoc.error.includes('.doc'));
  }

  const exeFile = validateResumeFileSelection({ name: 'payload.exe', size: 5000 });
  assert.equal(exeFile.ok, false);
  if (!exeFile.ok) assert.equal(exeFile.stage, 'FORMAT_CHECK');

  const emptyFile = validateResumeFileSelection({ name: 'empty.pdf', size: 0 });
  assert.equal(emptyFile.ok, false);
  if (!emptyFile.ok) assert.equal(emptyFile.stage, 'SIZE_CHECK');

  const oversizedFile = validateResumeFileSelection({
    name: 'huge.pdf',
    size: 8 * 1024 * 1024 + 1,
  });
  assert.equal(oversizedFile.ok, false);
  if (!oversizedFile.ok) assert.equal(oversizedFile.stage, 'SIZE_CHECK');

  for (const invalidSize of [NaN, -1, Infinity]) {
    const invalidFile = validateResumeFileSelection({
      name: 'bad-size.pdf',
      size: invalidSize,
    });
    assert.equal(invalidFile.ok, false);
    if (!invalidFile.ok) assert.equal(invalidFile.stage, 'SIZE_CHECK');
  }
});

test('isActiveUploadRequest blocks stale, aborted, superseded, and unmounted resolutions', () => {
  // Active matching generation & mounted -> true
  assert.equal(isActiveUploadRequest(true, 3, 3, false), true);

  // Superseded by newer upload generation -> false
  assert.equal(isActiveUploadRequest(true, 4, 3, false), false);

  // Explicitly aborted (e.g. cleared) -> false
  assert.equal(isActiveUploadRequest(true, 3, 3, true), false);

  // Unmounted mid-flight -> false
  assert.equal(isActiveUploadRequest(false, 3, 3, false), false);
});
