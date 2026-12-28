import fs from 'node:fs';
import path from 'node:path';

export interface PackageManifestLike {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

export interface LockPackageEntryLike {
  version?: string;
  resolved?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface PackageLockLike {
  name?: string;
  version?: string;
  lockfileVersion?: number;
  packages?: Record<string, LockPackageEntryLike>;
}

export interface IntegrityCheckResult {
  ok: boolean;
  errors: string[];
}

const DISALLOWED_FOREIGN_LOCKFILES = [
  'bun.lockb',
  'yarn.lock',
  'pnpm-lock.yaml',
];

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Google API key', regex: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { label: 'OpenAI/generic sk key', regex: /\bsk-[0-9A-Za-z_-]{16,}\b/ },
  { label: 'GitHub token', regex: /\bgh[pousr]_[0-9A-Za-z]{16,}\b/ },
  { label: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
];

const IGNORED_SCAN_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.git',
  '.aistudio',
]);

const SKIPPED_SCAN_FILES = new Set([
  'package-lock.json',
  'bun.lock',
]);

const SCANNABLE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.md',
  '.yml',
  '.yaml',
  '.xml',
  '.example',
]);

const MAX_SCAN_FILE_BYTES = 2 * 1024 * 1024;

const REQUIRED_GITIGNORE_RULES = [
  '.env*',
  '!.env.example',
  'firebase-applet-config.json',
];

export function validateLockfileGovernance(
  rootEntries: string[]
): IntegrityCheckResult {
  const errors: string[] = [];
  const entrySet = new Set(rootEntries);

  if (!entrySet.has('package-lock.json')) {
    errors.push('Missing authoritative package-lock.json in workspace root.');
  }

  for (const foreign of DISALLOWED_FOREIGN_LOCKFILES) {
    if (entrySet.has(foreign)) {
      errors.push(
        `Conflicting lockfile detected (${foreign}); use package-lock.json exclusively for reproducible npm builds.`
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

function compareDependencyMaps(
  label: string,
  expected: Record<string, string> | undefined,
  locked: Record<string, string> | undefined,
  errors: string[]
): void {
  const expectedEntries = Object.entries(expected ?? {});
  const lockedMap = locked ?? {};

  for (const [pkg, spec] of expectedEntries) {
    if (!(pkg in lockedMap)) {
      errors.push(
        `${label} "${pkg}" is declared in package.json but missing from package-lock.json root.`
      );
    } else if (lockedMap[pkg] !== spec) {
      errors.push(
        `${label} "${pkg}" spec mismatch: package.json has "${spec}", package-lock.json has "${lockedMap[pkg]}".`
      );
    }
  }

  for (const pkg of Object.keys(lockedMap)) {
    if (!expected || !(pkg in expected)) {
      errors.push(
        `${label} "${pkg}" exists in package-lock.json root but is no longer declared in package.json.`
      );
    }
  }
}

export function validatePackageLockParity(
  manifest: PackageManifestLike,
  lockfile: PackageLockLike
): IntegrityCheckResult {
  const errors: string[] = [];

  if (lockfile.lockfileVersion !== 3) {
    errors.push(
      `Expected package-lock.json lockfileVersion 3, found ${String(lockfile.lockfileVersion)}.`
    );
  }

  const packages = lockfile.packages;
  if (!packages || typeof packages !== 'object' || !packages['']) {
    errors.push('package-lock.json is missing packages[""] root metadata.');
    return { ok: false, errors };
  }

  const lockRoot = packages[''];
  compareDependencyMaps(
    'dependency',
    manifest.dependencies,
    lockRoot.dependencies,
    errors
  );
  compareDependencyMaps(
    'devDependency',
    manifest.devDependencies,
    lockRoot.devDependencies,
    errors
  );

  const directPackages = [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ];

  for (const pkg of directPackages) {
    const entry = packages[`node_modules/${pkg}`];
    if (!entry) {
      errors.push(
        `Locked node_modules/${pkg} entry missing from package-lock.json.`
      );
      continue;
    }
    if (!entry.version) {
      errors.push(`Locked node_modules/${pkg} entry is missing version.`);
    }
    if (!entry.integrity) {
      errors.push(
        `Locked node_modules/${pkg} entry is missing cryptographic integrity hash.`
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateEnvExampleHygiene(
  envExampleContent: string
): IntegrityCheckResult {
  const errors: string[] = [];
  for (const { label, regex } of SECRET_PATTERNS) {
    if (regex.test(envExampleContent)) {
      errors.push(`.env.example contains a real credential pattern (${label}).`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateGitignoreHygiene(
  gitignoreContent: string
): IntegrityCheckResult {
  const errors: string[] = [];
  const rules = new Set(
    gitignoreContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
  );

  for (const required of REQUIRED_GITIGNORE_RULES) {
    if (!rules.has(required)) {
      errors.push(`.gitignore is missing required secret-protection rule "${required}".`);
    }
  }

  return { ok: errors.length === 0, errors };
}

function shouldScanFile(entryName: string): boolean {
  if (SKIPPED_SCAN_FILES.has(entryName)) return false;
  if (entryName.startsWith('.env') && entryName !== '.env.example') return false;
  if (entryName === '.env.example') return false; // Checked separately by validateEnvExampleHygiene
  const ext = path.extname(entryName).toLowerCase();
  return SCANNABLE_EXTENSIONS.has(ext);
}

export function scanWorkspaceForSecrets(rootDir: string): IntegrityCheckResult {
  const errors: string[] = [];
  const resolvedRoot = path.resolve(rootDir);

  const walk = (currentDir: string): void => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_SCAN_DIRS.has(entry.name)) {
          walk(fullPath);
        }
        continue;
      }
      if (!entry.isFile() || !shouldScanFile(entry.name)) continue;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.size > MAX_SCAN_FILE_BYTES) continue;

      let content: string;
      try {
        content = fs.readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }

      const relPath = path.relative(resolvedRoot, fullPath).replace(/\\/g, '/');
      for (const { label, regex } of SECRET_PATTERNS) {
        if (regex.test(content)) {
          errors.push(`Potential credential pattern (${label}) detected in ${relPath}.`);
        }
      }
    }
  };

  walk(resolvedRoot);
  return { ok: errors.length === 0, errors };
}

export function validateBunLockParity(
  manifest: PackageManifestLike,
  bunLockRaw: string
): IntegrityCheckResult {
  const errors: string[] = [];
  try {
    // bun.lock is JSONC with trailing commas
    const sanitized = bunLockRaw.replace(/,(\s*[}\]])/g, '$1');
    const parsed = JSON.parse(sanitized) as {
      workspaces?: Record<
        string,
        {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        }
      >;
    };
    const rootWorkspace = parsed.workspaces?.[''];
    if (!rootWorkspace) {
      return {
        ok: false,
        errors: ['bun.lock is missing workspaces[""] root manifest.'],
      };
    }
    compareDependencyMaps(
      'bun.lock dependency',
      manifest.dependencies,
      rootWorkspace.dependencies,
      errors
    );
    compareDependencyMaps(
      'bun.lock devDependency',
      manifest.devDependencies,
      rootWorkspace.devDependencies,
      errors
    );
  } catch {
    errors.push('bun.lock could not be parsed cleanly.');
  }
  return { ok: errors.length === 0, errors };
}

export function verifyWorkspaceSupplyChain(
  rootDir: string
): IntegrityCheckResult {
  const errors: string[] = [];
  const rootEntries = fs.readdirSync(rootDir);

  const lockGov = validateLockfileGovernance(rootEntries);
  errors.push(...lockGov.errors);

  const pkgPath = path.join(rootDir, 'package.json');
  const lockPath = path.join(rootDir, 'package-lock.json');
  const bunLockPath = path.join(rootDir, 'bun.lock');
  const envExamplePath = path.join(rootDir, '.env.example');

  if (!fs.existsSync(pkgPath)) {
    errors.push('Missing package.json.');
  } else {
    const manifest = JSON.parse(
      fs.readFileSync(pkgPath, 'utf8')
    ) as PackageManifestLike;
    if (fs.existsSync(lockPath)) {
      const lockfile = JSON.parse(
        fs.readFileSync(lockPath, 'utf8')
      ) as PackageLockLike;
      const parity = validatePackageLockParity(manifest, lockfile);
      errors.push(...parity.errors);
    }
    if (fs.existsSync(bunLockPath)) {
      const bunParity = validateBunLockParity(
        manifest,
        fs.readFileSync(bunLockPath, 'utf8')
      );
      errors.push(...bunParity.errors);
    }
  }

  if (fs.existsSync(envExamplePath)) {
    const envExample = fs.readFileSync(envExamplePath, 'utf8');
    const envCheck = validateEnvExampleHygiene(envExample);
    errors.push(...envCheck.errors);
  }

  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    errors.push('Missing .gitignore secret-protection rules.');
  } else {
    const gitignoreCheck = validateGitignoreHygiene(
      fs.readFileSync(gitignorePath, 'utf8')
    );
    errors.push(...gitignoreCheck.errors);
  }

  const secretScan = scanWorkspaceForSecrets(rootDir);
  errors.push(...secretScan.errors);

  return { ok: errors.length === 0, errors };
}
