import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  scanWorkspaceForSecrets,
  validateBunLockParity,
  validateEnvExampleHygiene,
  validateGitignoreHygiene,
  validateLockfileGovernance,
  validatePackageLockParity,
  verifyWorkspaceSupplyChain,
} from '../scripts/releaseIntegrity';

test('validateLockfileGovernance requires package-lock.json and rejects conflicting foreign lockfiles', () => {
  const valid = validateLockfileGovernance(['package.json', 'package-lock.json']);
  assert.equal(valid.ok, true);

  const conflict = validateLockfileGovernance([
    'package.json',
    'package-lock.json',
    'yarn.lock',
  ]);
  assert.equal(conflict.ok, false);
  assert.ok(conflict.errors.some((e) => e.includes('yarn.lock')));

  const missing = validateLockfileGovernance(['package.json']);
  assert.equal(missing.ok, false);

  const bunParityMismatch = validateBunLockParity(
    { dependencies: { react: '^19.0.1' }, devDependencies: { '@types/react': '^19.3.3' } },
    '{"workspaces":{"":{"dependencies":{"react":"^19.0.1",},"devDependencies":{},},},}'
  );
  assert.equal(bunParityMismatch.ok, false);
  assert.ok(bunParityMismatch.errors.some((e) => e.includes('@types/react')));
});

test('validatePackageLockParity detects dependency drift, spec mismatch, and missing integrity hashes', () => {
  const valid = validatePackageLockParity(
    {
      dependencies: { react: '^19.0.1' },
      devDependencies: { '@types/react': '^19.3.3' },
    },
    {
      lockfileVersion: 3,
      packages: {
        '': {
          dependencies: { react: '^19.0.1' },
          devDependencies: { '@types/react': '^19.3.3' },
        },
        'node_modules/react': {
          version: '19.0.1',
          integrity: 'sha512-abc',
        },
        'node_modules/@types/react': {
          version: '19.3.3',
          integrity: 'sha512-def',
        },
      },
    }
  );
  assert.equal(valid.ok, true);

  const missingDevDep = validatePackageLockParity(
    {
      dependencies: { react: '^19.0.1' },
      devDependencies: { '@types/react': '^19.3.3' },
    },
    {
      lockfileVersion: 3,
      packages: {
        '': {
          dependencies: { react: '^19.0.1' },
          devDependencies: {},
        },
        'node_modules/react': {
          version: '19.0.1',
          integrity: 'sha512-abc',
        },
      },
    }
  );
  assert.equal(missingDevDep.ok, false);
  assert.ok(missingDevDep.errors.some((e) => e.includes('@types/react')));

  const missingIntegrity = validatePackageLockParity(
    { dependencies: { react: '^19.0.1' } },
    {
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { react: '^19.0.1' } },
        'node_modules/react': { version: '19.0.1' },
      },
    }
  );
  assert.equal(missingIntegrity.ok, false);
  assert.ok(missingIntegrity.errors.some((e) => e.includes('integrity hash')));
});

test('validateEnvExampleHygiene rejects hardcoded credential patterns while allowing placeholders', () => {
  assert.equal(
    validateEnvExampleHygiene('GEMINI_API_KEY="MY_GEMINI_API_KEY"\nAPP_URL="MY_APP_URL"').ok,
    true
  );

  const syntheticGoogleKey = ['AIza', 'SyDUMMY', '1234567890ABCDEFGHIJ'].join('');
  const leakedGoogleKey = validateEnvExampleHygiene(
    `GEMINI_API_KEY="${syntheticGoogleKey}"`
  );
  assert.equal(leakedGoogleKey.ok, false);
});

test('validateGitignoreHygiene enforces .env* and firebase-applet-config.json ignore rules', () => {
  const valid = validateGitignoreHygiene(
    'node_modules/\n.env*\n!.env.example\nfirebase-applet-config.json\n'
  );
  assert.equal(valid.ok, true);

  const missingFirebase = validateGitignoreHygiene('.env*\n!.env.example\n');
  assert.equal(missingFirebase.ok, false);
  assert.ok(missingFirebase.errors.some((e) => e.includes('firebase-applet-config.json')));
});

test('scanWorkspaceForSecrets flags embedded key patterns without echoing secret values', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-secret-scan-'));
  try {
    const syntheticKey = ['AIza', 'SyTEST', '0987654321ZYXWVUTSRQ'].join('');
    fs.writeFileSync(
      path.join(tmpDir, 'firebase-applet-config.json'),
      JSON.stringify({ apiKey: syntheticKey }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      `GEMINI_API_KEY="${syntheticKey}"\n`,
      'utf8'
    );

    const scan = scanWorkspaceForSecrets(tmpDir);
    assert.equal(scan.ok, false);
    assert.ok(scan.errors.some((e) => e.includes('firebase-applet-config.json')));
    assert.ok(!scan.errors.some((e) => e.includes('.env')));
    assert.ok(!scan.errors.some((e) => e.includes(syntheticKey)));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifyWorkspaceSupplyChain passes on live repository with single package-lock.json and full dependency parity', () => {
  const result = verifyWorkspaceSupplyChain(path.resolve(process.cwd()));
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
});
