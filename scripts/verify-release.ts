import { execFileSync } from 'node:child_process';
import { verifyWorkspaceSupplyChain } from './releaseIntegrity';

const rootDir = process.cwd();

console.info('[ReleaseVerify] Step 1/4: Checking lockfile parity & secret hygiene...');
const supplyChain = verifyWorkspaceSupplyChain(rootDir);
if (!supplyChain.ok) {
  console.error('[ReleaseVerify] Supply-chain verification failed:');
  for (const err of supplyChain.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}
console.info('[ReleaseVerify] Supply-chain & lockfile parity OK.');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const stages: Array<{ label: string; args: string[] }> = [
  { label: 'Step 2/4: Running strict TypeScript check (npm run lint)', args: ['run', 'lint'] },
  { label: 'Step 3/4: Running full automated test suite (npm test)', args: ['test'] },
  { label: 'Step 4/4: Running production bundle build (npm run build)', args: ['run', 'build'] },
];

for (const stage of stages) {
  console.info(`[ReleaseVerify] ${stage.label}...`);
  execFileSync(npmCmd, stage.args, { cwd: rootDir, stdio: 'inherit' });
}

console.info('[ReleaseVerify] All release integrity gates passed.');
