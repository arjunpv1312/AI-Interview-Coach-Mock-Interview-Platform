export interface HorizonPillar {
  id: string;
  eraCode: string;
  title: string;
  horizonShift: string;
  summary: string;
  keyBreakthroughs: string[];
  applicationImpact: string;
}

export interface AlgorithmEvolutionCase {
  id: string;
  domain: string;
  problem: string;
  bruteForce2026: {
    complexity: string;
    approach: string;
    bottleneck: string;
  };
  optimal2026: {
    complexity: string;
    approach: string;
    gain: string;
  };
  horizon5026: {
    complexity: string;
    approach: string;
    paradigm: string;
  };
}

export interface FrontierTrack {
  id: string;
  title: string;
  company: string;
  role: string;
  type: 'System Design' | 'Technical' | 'Behavioural';
  experience: number;
  difficulty: 'Hard' | 'Medium';
  focusTopics: string;
  summary: string;
}

export const HORIZON_5026_PILLARS: HorizonPillar[] = [
  {
    id: 'substrate',
    eraCode: '01',
    title: 'Reversible Photonic & Topological Compute',
    horizonShift: 'From Silicon Transistors to Zero-Heat Optical Lattices',
    summary:
      'Over 3,000 years, classical CMOS transistor scaling hits thermodynamic walls (Landauer limit). Year 5026 systems compute via reversible optical interference and topological braiding, trading heat dissipation for coherent energy recycling.',
    keyBreakthroughs: [
      'Reversible logic gates approach zero energy loss per bit transition',
      'Non-volatile holographic phase memory unifies RAM and archival storage',
      'Sub-millimeter photonic interconnects eliminate copper serialization overhead',
    ],
    applicationImpact:
      'Applications never cold-boot or page from disk; persistent state remains instantaneously addressable inside unified fabric memory.',
  },
  {
    id: 'algorithms',
    eraCode: '02',
    title: 'Proof-Carrying & Sub-Linear Intent Algorithms',
    horizonShift: 'From Imperative Brute-Force Loops to Verified Synthesis',
    summary:
      'Brute-force O(N²) traversal and fragile hand-tuned heuristics are extinct. Every Year 5026 computation carries a compact zero-knowledge cryptographic proof verifying complexity bounds, termination, and invariant safety before execution.',
    keyBreakthroughs: [
      'Intent compilers synthesize optimal graph and index plans from formal constraints',
      'Sub-linear probabilistic and quantum-walk indexing scales across planetary datasets',
      'Automated formal proofs replace brittle manual unit and regression suites',
    ],
    applicationImpact:
      'Codebases shrink by orders of magnitude: engineers author invariants and failure budgets rather than boilerplate CRUD wiring.',
  },
  {
    id: 'ai-mesh',
    eraCode: '03',
    title: 'Self-Healing Autonomous AI Meshes',
    horizonShift: 'From Prompted Chatbots to Co-Evolving Systems Custodians',
    summary:
      'In Year 5026, AI is no longer a stateless request-response oracle. Ambient neuro-symbolic meshes continuously sense grey failures, migrate stateful workloads ahead of physical degradation, and formally negotiate schema changes across centuries.',
    keyBreakthroughs: [
      'Causal world-model verification prevents hallucinated actions in production meshes',
      'Autonomous strangler-fig migrations retire legacy protocols without human downtime',
      'Explainable deterministic audit trails bind every autonomous decision to safety bounds',
    ],
    applicationImpact:
      'Zero-downtime systems run across decades without manual on-call firefighting; human architects focus purely on intent, ethics, and trade-offs.',
  },
  {
    id: 'ephemeral-apps',
    eraCode: '04',
    title: 'Life of an Application / Website in Year 5026',
    horizonShift: 'From Static Websites to Ephemeral Semantic Projections',
    summary:
      'Fixed URLs, rigid HTML pages, and monolithic client bundles vanish. In Year 5026, an "application" is a live semantic capability negotiated between a user’s local cryptographic vault and remote verified compute—projecting an adaptive interface built specifically for the immediate cognitive goal.',
    keyBreakthroughs: [
      'Intent-driven spatial & accessible UI synthesis adapts contrast, modality, and pacing live',
      'Zero-install capability streams materialize tools instantly and dissolve cleanly after completion',
      'Continuous cryptographic provenance verifies every rendered calculation against tampering',
    ],
    applicationImpact:
      'Users no longer hunt through nested menus; the workspace reshapes dynamically around the task while preserving strict accessibility and privacy guarantees.',
  },
  {
    id: 'sovereignty',
    eraCode: '05',
    title: 'Post-Quantum Zero-Knowledge Sovereignty',
    horizonShift: 'From Centralized Data Lakes to Local Cryptographic Custody',
    summary:
      'By Year 5026, raw PII never leaves personal custody. Applications compute over encrypted zero-knowledge commitments and homomorphic tokens, proving eligibility, skill mastery, or payment integrity without ever exposing underlying secrets.',
    keyBreakthroughs: [
      'Lattice- and isogeny-hardened non-extractable hardware-bound identity proofs',
      'Zero-knowledge credential attestations replace plaintext resumes and transcripts',
      'Ephemeral memory enclaves guarantee mathematical zero-retention processing',
    ],
    applicationImpact:
      'Breaches become mathematically inert—centralized servers hold zero raw user credentials or personal histories to exfiltrate.',
  },
];

export const ALGORITHM_EVOLUTION_CASES: AlgorithmEvolutionCase[] = [
  {
    id: 'search-routing',
    domain: 'High-Dimensional Knowledge Retrieval',
    problem: 'Finding top-K semantically valid answers across 10^15 records',
    bruteForce2026: {
      complexity: 'O(N · D) linear scan',
      approach: 'Exhaustive cosine scan across unindexed flat vectors',
      bottleneck: 'Seconds to minutes per query; massive compute & RAM waste',
    },
    optimal2026: {
      complexity: 'O(log N · M) HNSW + quantization',
      approach: 'Hierarchical navigable small-world graphs with product quantization',
      gain: 'Sub-15ms p99 retrieval with bounded memory footprint',
    },
    horizon5026: {
      complexity: 'O(log log N) optical associative',
      approach: 'Coherent photonic associative wave matching with proof-of-recall',
      paradigm: 'Single-cycle associative resonance with cryptographic completeness',
    },
  },
  {
    id: 'distributed-consensus',
    domain: 'Global State Synchronization',
    problem: 'Ordering concurrent transactions across interplanetary distances',
    bruteForce2026: {
      complexity: 'O(N²) broadcast lock',
      approach: 'Synchronous two-phase global lock across every replica',
      bottleneck: 'Availability collapses on any single-node partition or spike',
    },
    optimal2026: {
      complexity: 'O(N) Raft/Paxos + bounded clocks',
      approach: 'Partitioned shard quorums with hybrid logical clocks & lease reads',
      gain: 'High throughput inside regional cells with strict serializability',
    },
    horizon5026: {
      complexity: 'O(1) local invariant + causal merge',
      approach: 'CRDT-lattice semantic state proofs with entanglement-synced epochs',
      paradigm: 'Zero-stall local finality merged mathematically without rollback',
    },
  },
  {
    id: 'verification-testing',
    domain: 'Software Reliability & Security',
    problem: 'Guaranteeing zero memory bugs, auth bypasses, or race hazards',
    bruteForce2026: {
      complexity: 'Exponential path fuzzing',
      approach: 'Ad-hoc manual QA + blind random fuzzing after deployment',
      bottleneck: 'Misses rare race conditions & zero-day auth bypasses in prod',
    },
    optimal2026: {
      complexity: 'Static AST + property testing',
      approach: 'Type-safe boundaries, constant-time crypto, and automated CI checks',
      gain: 'Catches entire classes of injection & state bugs pre-merge',
    },
    horizon5026: {
      complexity: 'O(1) runtime proof check',
      approach: 'Intent compiler emits formally proven execution certificates',
      paradigm: 'Invalid security or concurrency states are unrepresentable at compile time',
    },
  },
  {
    id: 'interface-rendering',
    domain: 'Application Delivery & UX',
    problem: 'Delivering personalized, accessible workspaces across any device',
    bruteForce2026: {
      complexity: 'O(DOM) full re-render',
      approach: 'Heavy monolithic bundles re-hydrating static templates on every route',
      bottleneck: 'Layout shift, slow TTI, rigid one-size-fits-all screens',
    },
    optimal2026: {
      complexity: 'O(Δ) fine-grained signals',
      approach: 'Compositor-only GPU motion, WCAG AA tokens, and pre-warmed streams',
      gain: 'Instant responsiveness, zero layout thrash, full accessibility',
    },
    horizon5026: {
      complexity: 'Intent-bound spatial projection',
      approach: 'Ephemeral semantic UI synthesized around live cognitive goal & vault state',
      paradigm: 'No static pages—interfaces assemble, adapt, and dissolve cleanly',
    },
  },
];

export const FRONTIER_5026_TRACKS: FrontierTrack[] = [
  {
    id: 'frontier-consensus',
    title: 'Post-Silicon Intent & Causal Consensus Architecture',
    company: 'OpenAI',
    role: 'Distinguished Systems Architect',
    type: 'System Design',
    experience: 20,
    difficulty: 'Hard',
    focusTopics:
      'Year 5026 frontier: Causal CRDT lattices, zero-knowledge state proofs, sub-50ms regional sovereignty, and self-healing autonomous failover',
    summary:
      'Design a sovereign semantic compute mesh that eliminates brute-force global locking and preserves zero-knowledge auditability.',
  },
  {
    id: 'frontier-algorithms',
    title: 'Sub-Linear Algorithms & Proof-Carrying Verification',
    company: 'Google',
    role: 'Principal Engineer',
    type: 'Technical',
    experience: 14,
    difficulty: 'Hard',
    focusTopics:
      'Year 5026 frontier: Replacing O(N^2) brute force with O(log N) indexed graphs, formal invariant proofs, and lock-free concurrency',
    summary:
      'Eliminate naive quadratic bottlenecks and prove lock-free, constant-time cryptographic invariants under adversarial load.',
  },
  {
    id: 'frontier-ephemeral-ui',
    title: 'Ephemeral Semantic Interfaces & Human-AI Governance',
    company: 'Anthropic',
    role: 'Staff AI Engineer',
    type: 'Behavioural',
    experience: 10,
    difficulty: 'Medium',
    focusTopics:
      'Year 5026 frontier: Ephemeral intent-driven applications, WCAG accessibility invariants, and zero-trust user custody',
    summary:
      'Architect autonomous AI workflows that synthesize adaptive applications safely while keeping humans in sovereign control.',
  },
];

export const CURRENT_2026_TRACKS: FrontierTrack[] = [
  {
    id: 'current-consensus',
    title: 'Multi-Region Quorum, Sharding & Distributed Locks',
    company: 'OpenAI',
    role: 'Staff Backend Engineer',
    type: 'System Design',
    experience: 10,
    difficulty: 'Hard',
    focusTopics:
      'Year 2026 production architecture: Raft quorum leases, hybrid logical clocks, partition recovery, and idempotent distributed pipelines',
    summary:
      'Design a globally replicated inference & stateful workflow backbone balancing p99 latency, failover, and strict consistency.',
  },
  {
    id: 'current-algorithms',
    title: 'Lock-Free Concurrency, HNSW Indexing & Latency Budgets',
    company: 'Google',
    role: 'Senior Software Engineer',
    type: 'Technical',
    experience: 7,
    difficulty: 'Hard',
    focusTopics:
      'Year 2026 optimal algorithms: HNSW vector indexing, wait-free ring buffers, bounded rate limiters, and O(N log N) stream aggregation',
    summary:
      'Refactor quadratic bottlenecks into sub-linear retrieval structures and lock-free concurrent pipelines under burst load.',
  },
  {
    id: 'current-ephemeral-ui',
    title: 'Accessible Reactive UI, Safety Guardrails & AI UX',
    company: 'Anthropic',
    role: 'Senior Frontend Engineer',
    type: 'Behavioural',
    experience: 6,
    difficulty: 'Medium',
    focusTopics:
      'Year 2026 production craft: Streaming AI interfaces, WCAG AA accessibility compliance, Web Crypto client vaults, and human-in-the-loop safety',
    summary:
      'Navigate high-stakes product trade-offs around deterministic trust boundaries, streaming latency, and inclusive accessibility.',
  },
];

export type TemporalDomainId =
  | 'compute'
  | 'algorithms'
  | 'ai-mesh'
  | 'applications'
  | 'sovereignty';

export interface TemporalDiscoveryNode {
  id: string;
  eraYear: 2026 | 3026 | 4026 | 5026;
  domain: TemporalDomainId;
  domainLabel: string;
  name: string;
  maturity: 'Production' | 'Emerging' | 'Discovered' | 'Theoretical';
  complexityOrMetric: string;
  summary: string;
  breakthroughMechanism: string;
  applicationImpact: string;
  prerequisiteIds: string[];
  interviewPromptSeed: {
    company: string;
    role: string;
    type: 'System Design' | 'Technical' | 'Behavioural';
    difficulty: 'Medium' | 'Hard';
    experience: number;
    focusTopics: string;
  };
}

export const TEMPORAL_DOMAINS: {
  id: TemporalDomainId;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'compute', label: 'Compute Substrate', shortLabel: 'Substrate' },
  { id: 'algorithms', label: 'Algorithmic Synthesis', shortLabel: 'Algorithms' },
  { id: 'ai-mesh', label: 'Autonomous AI Meshes', shortLabel: 'AI Mesh' },
  { id: 'applications', label: 'Application Delivery', shortLabel: 'Apps & UI' },
  { id: 'sovereignty', label: 'Zero-Knowledge Custody', shortLabel: 'Security' },
];

export const TEMPORAL_DISCOVERY_NODES: TemporalDiscoveryNode[] = [
  // Epoch 2026 (Production Baseline)
  {
    id: 'silicon-cmos-2026',
    eraYear: 2026,
    domain: 'compute',
    domainLabel: 'Compute Substrate',
    name: '3nm FinFET & HBM3e Clusters',
    maturity: 'Production',
    complexityOrMetric: '~10^-11 J / bit op',
    summary:
      'Irreversible CMOS transistor switching bound by thermal dissipation envelopes and copper interconnect latency.',
    breakthroughMechanism:
      'Chiplets stacked over silicon interposers maximize local bandwidth while fighting dark-silicon power walls.',
    applicationImpact:
      'Requires explicit memory hierarchies, cold-start warming, and server cluster autoscaling.',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Nvidia',
      role: 'Staff Systems Engineer',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 8,
      focusTopics: 'HBM bandwidth bottlenecks, NUMA-aware scheduling, and GPU cluster interconnects',
    },
  },
  {
    id: 'hnsw-raft-2026',
    eraYear: 2026,
    domain: 'algorithms',
    domainLabel: 'Algorithmic Synthesis',
    name: 'HNSW Indexing & Raft Quorums',
    maturity: 'Production',
    complexityOrMetric: 'O(log N) search · O(N) quorum',
    summary:
      'Classical optimal retrieval and strong-consistency consensus replacing quadratic brute-force scans and global two-phase locks.',
    breakthroughMechanism:
      'Multi-layer navigable small-world proximity graphs paired with leader-lease quorum heartbeats.',
    applicationImpact:
      'Powers sub-15ms vector search and regionally resilient transactional databases.',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Google',
      role: 'Senior Software Engineer',
      type: 'Technical',
      difficulty: 'Hard',
      experience: 7,
      focusTopics: 'HNSW recall vs latency trade-offs, Raft leader leases, and split-brain prevention',
    },
  },
  {
    id: 'tool-agents-2026',
    eraYear: 2026,
    domain: 'ai-mesh',
    domainLabel: 'Autonomous AI Meshes',
    name: 'Server-Proxied Reasoning Agents',
    maturity: 'Production',
    complexityOrMetric: 'Bounded tool-call loops',
    summary:
      'Stateless structured-schema LLM orchestrators guarded by server rate limiters and deterministic validators.',
    breakthroughMechanism:
      'Separates reasoning generation from typed schema enforcement and explicit human confirmation gates.',
    applicationImpact:
      'Adapts live interview difficulty dynamically without exposing upstream credentials or raw system prompts.',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Anthropic',
      role: 'Staff AI Engineer',
      type: 'System Design',
      difficulty: 'Medium',
      experience: 7,
      focusTopics: 'Deterministic tool boundaries, prompt injection isolation, and quota-resilient routing',
    },
  },
  {
    id: 'spa-edge-2026',
    eraYear: 2026,
    domain: 'applications',
    domainLabel: 'Application Delivery',
    name: 'Reactive Edge Web Applications',
    maturity: 'Production',
    complexityOrMetric: 'O(Delta) DOM updates',
    summary:
      'Componentized SPAs with compositor-only animations, WCAG AA contrast tokens, and zero-retention parsing routes.',
    breakthroughMechanism:
      'Fine-grained state diffing eliminates full-page reloads while keeping accessible keyboard/screen-reader trees intact.',
    applicationImpact:
      'Delivers sub-second interactive studios backed by local encrypted user vaults.',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Vercel',
      role: 'Staff Frontend Engineer',
      type: 'Technical',
      difficulty: 'Medium',
      experience: 6,
      focusTopics: 'Fine-grained reactivity, compositor-only motion budgets, and WCAG AA multi-theme contrast',
    },
  },
  {
    id: 'aes-pbkdf2-2026',
    eraYear: 2026,
    domain: 'sovereignty',
    domainLabel: 'Zero-Knowledge Custody',
    name: 'AES-256-GCM Local CryptoVault',
    maturity: 'Production',
    complexityOrMetric: '120k PBKDF2 rounds · Non-extractable key',
    summary:
      'Client-controlled IndexedDB non-extractable Web Crypto keys encrypting user profiles and resumes locally.',
    breakthroughMechanism:
      'Pairs 96-bit random IV per write with constant-time credential verification and strict provider isolation.',
    applicationImpact:
      'Eliminates plaintext PII storage in server databases or unencrypted browser storage.',
    prerequisiteIds: [],
    interviewPromptSeed: {
      company: 'Cloudflare',
      role: 'Senior Security Engineer',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 8,
      focusTopics: 'Non-extractable WebCrypto keys, AES-GCM IV hygiene, and zero-retention document parsing',
    },
  },

  // Epoch 3026 (Discovered / Emerging)
  {
    id: 'photonic-waveguide-3026',
    eraYear: 3026,
    domain: 'compute',
    domainLabel: 'Compute Substrate',
    name: 'Integrated Silicon-Nitride Photonics',
    maturity: 'Emerging',
    complexityOrMetric: '99.4% lower wire heat',
    summary:
      'Replaces copper bus serialization with multiplexed optical waveguides computing matrix transforms directly in light interference.',
    breakthroughMechanism:
      'Mach-Zehnder interferometer meshes execute linear algebra passively at the speed of light inside dielectric cores.',
    applicationImpact:
      'Cross-rack inference latency collapses below microsecond thresholds with near-zero cooling overhead.',
    prerequisiteIds: ['silicon-cmos-2026'],
    interviewPromptSeed: {
      company: 'OpenAI',
      role: 'Principal Hardware-Software Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 12,
      focusTopics: 'Optical-electrical boundary buffers, thermal drift calibration, and photonic inference pipelines',
    },
  },
  {
    id: 'crdt-lattices-3026',
    eraYear: 3026,
    domain: 'algorithms',
    domainLabel: 'Algorithmic Synthesis',
    name: 'Verifiable Causal CRDT Lattices',
    maturity: 'Discovered',
    complexityOrMetric: 'O(1) local merge finality',
    summary:
      'Replaces cross-continent synchronous quorum locks with algebraic join-semilattice state synchronization.',
    breakthroughMechanism:
      'Every mutation carries a compact partial-order vector proof guaranteeing associative, commutative convergence.',
    applicationImpact:
      'Applications work identically offline or across inter-orbital links without merge conflicts or rollbacks.',
    prerequisiteIds: ['hnsw-raft-2026'],
    interviewPromptSeed: {
      company: 'Stripe',
      role: 'Principal Distributed Systems Engineer',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 12,
      focusTopics: 'Invariant-preserving CRDTs, causal epochs, and bounded ledger reconciliation',
    },
  },
  {
    id: 'neuro-symbolic-custodians-3026',
    eraYear: 3026,
    domain: 'ai-mesh',
    domainLabel: 'Autonomous AI Meshes',
    name: 'Neuro-Symbolic Grey-Failure Custodians',
    maturity: 'Discovered',
    complexityOrMetric: 'Pre-fault migration < 12ms',
    summary:
      'AI custodians detect micro-degradation patterns hours before outage and verify remediations with formal SMT solvers.',
    breakthroughMechanism:
      'Combines causal anomaly models with formal state-machine proof checkers so autonomous mitigations never violate SLAs.',
    applicationImpact:
      'Eliminates 3 AM incident paging while keeping complete deterministic audit logs of every automated action.',
    prerequisiteIds: ['tool-agents-2026', 'hnsw-raft-2026'],
    interviewPromptSeed: {
      company: 'Datadog',
      role: 'Staff Reliability Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 11,
      focusTopics: 'Grey-failure detection, SMT-verified auto-remediation, and blast-radius circuit breakers',
    },
  },
  {
    id: 'pqc-lattice-zk-3026',
    eraYear: 3026,
    domain: 'sovereignty',
    domainLabel: 'Zero-Knowledge Custody',
    name: 'Post-Quantum Recursive ZK Credentials',
    maturity: 'Discovered',
    complexityOrMetric: 'O(1) recursive proof verification',
    summary:
      'Replaces plaintext resumes and static certificates with lattice-hardened zero-knowledge skill & history proofs.',
    breakthroughMechanism:
      'Recursively folds thousands of work artifacts and benchmark evaluations into a single quantum-resistant attestation.',
    applicationImpact:
      'Candidates prove exact project ownership and engineering depth without exposing proprietary employer source details.',
    prerequisiteIds: ['aes-pbkdf2-2026'],
    interviewPromptSeed: {
      company: 'Cloudflare',
      role: 'Principal Cryptography Engineer',
      type: 'Technical',
      difficulty: 'Hard',
      experience: 12,
      focusTopics: 'Post-quantum lattice signatures, recursive STARK proof folding, and selective disclosure',
    },
  },

  // Epoch 4026 (Discovered / Theoretical)
  {
    id: 'reversible-adiabatic-4026',
    eraYear: 4026,
    domain: 'compute',
    domainLabel: 'Compute Substrate',
    name: 'Reversible Adiabatic Logic Fabrics',
    maturity: 'Discovered',
    complexityOrMetric: 'Sub-Landauer energy recycling',
    summary:
      'Bijective computation preserves information reversibility across cycles, recycling field energy instead of burning bits into heat.',
    breakthroughMechanism:
      'Uncomputes intermediate scratch registers symmetrically back to ground state after emitting output state.',
    applicationImpact:
      'Enables dense planetary-scale simulation substrates that run complex verification graphs continuously at minimal energy cost.',
    prerequisiteIds: ['photonic-waveguide-3026'],
    interviewPromptSeed: {
      company: 'Google',
      role: 'Distinguished Systems Researcher',
      type: 'Technical',
      difficulty: 'Hard',
      experience: 16,
      focusTopics: 'Reversible memory garbage uncomputation and thermodynamic-aware algorithm design',
    },
  },
  {
    id: 'intent-synthesis-4026',
    eraYear: 4026,
    domain: 'applications',
    domainLabel: 'Application Delivery',
    name: 'Intent-Compiled Capability Streams',
    maturity: 'Discovered',
    complexityOrMetric: 'Zero static bundle overhead',
    summary:
      'Fixed routes and hand-wired CRUD views dissolve into real-time capability projections compiled directly from user goals.',
    breakthroughMechanism:
      'Client cognitive constraints + accessibility invariants compile negotiated UI graphs on the fly with deterministic verification.',
    applicationImpact:
      'Eliminates bloated client bundles and nested navigation trees while guaranteeing WCAG legibility across every modality.',
    prerequisiteIds: ['spa-edge-2026', 'neuro-symbolic-custodians-3026'],
    interviewPromptSeed: {
      company: 'Figma',
      role: 'Principal UI Systems Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 14,
      focusTopics: 'Constraint-based UI compilation, deterministic accessibility invariants, and streaming capabilities',
    },
  },
  {
    id: 'sublinear-proof-4026',
    eraYear: 4026,
    domain: 'algorithms',
    domainLabel: 'Algorithmic Synthesis',
    name: 'Proof-Carrying Intent Synthesis',
    maturity: 'Discovered',
    complexityOrMetric: 'O(log log N) associative index',
    summary:
      'Engineers state invariants and worst-case latency budgets while synthesis compilers emit provably terminating sub-linear code.',
    breakthroughMechanism:
      'Embeds complexity and memory-safety certificates inside executable bytecode verified in constant time at admission.',
    applicationImpact:
      'Eliminates entire categories of O(N^2) regressions, race conditions, and memory leaks before deployment.',
    prerequisiteIds: ['crdt-lattices-3026', 'pqc-lattice-zk-3026'],
    interviewPromptSeed: {
      company: 'Meta',
      role: 'Principal Compiler & Infra Architect',
      type: 'Technical',
      difficulty: 'Hard',
      experience: 15,
      focusTopics: 'Proof-carrying code admission, sub-linear associative indexing, and formal termination proofs',
    },
  },

  // Epoch 5026 (Year 5026 Horizon)
  {
    id: 'topological-hologram-5026',
    eraYear: 5026,
    domain: 'compute',
    domainLabel: 'Compute Substrate',
    name: 'Topological Optical-Hologram Unified Memory',
    maturity: 'Theoretical',
    complexityOrMetric: '0-copy RAM/archive continuum',
    summary:
      'Topological braiding and holographic phase storage unify volatile compute registers and thousand-year persistent archives.',
    breakthroughMechanism:
      'Non-Abelian anyonic braids protect coherent state against environmental noise without active cooling overhead.',
    applicationImpact:
      'Applications never cold-boot, serialize JSON to disk, or hydrate caches—state persists directly inside the unified substrate.',
    prerequisiteIds: ['reversible-adiabatic-4026'],
    interviewPromptSeed: {
      company: 'OpenAI',
      role: 'Distinguished Systems Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 22,
      focusTopics: 'Zero-serialization persistent memory architectures and fault-tolerant topological state continuity',
    },
  },
  {
    id: 'associative-resonance-5026',
    eraYear: 5026,
    domain: 'algorithms',
    domainLabel: 'Algorithmic Synthesis',
    name: 'Coherent Optical Associative Resonance',
    maturity: 'Theoretical',
    complexityOrMetric: 'O(log log N) + ZK recall proof',
    summary:
      'Queries resolve by holographic wave interference across 10^15+ records with cryptographic completeness guarantees.',
    breakthroughMechanism:
      'Encodes query constraints as phase fronts across associative lattices, collapsing multi-hop search into constant interference cycles.',
    applicationImpact:
      'Exhaustive brute-force scanning is strictly forbidden; every query produces both minimal latency and mathematical completeness.',
    prerequisiteIds: ['sublinear-proof-4026', 'reversible-adiabatic-4026'],
    interviewPromptSeed: {
      company: 'Google',
      role: 'Fellow Systems & Algorithms Architect',
      type: 'Technical',
      difficulty: 'Hard',
      experience: 25,
      focusTopics: 'Sub-logarithmic indexing invariants, verified recall bounds, and eliminating brute-force fallback paths',
    },
  },
  {
    id: 'autonomous-custodian-mesh-5026',
    eraYear: 5026,
    domain: 'ai-mesh',
    domainLabel: 'Autonomous AI Meshes',
    name: 'Self-Healing Centennial AI Custodians',
    maturity: 'Theoretical',
    complexityOrMetric: 'Autonomous zero-downtime strangler evolution',
    summary:
      'Causal neuro-symbolic meshes negotiate protocol upgrades, retire legacy schemas, and isolate faults seamlessly across centuries.',
    breakthroughMechanism:
      'Dual-running semantic adapters prove behavioral equivalence under formal world-model bounds before shifting traffic.',
    applicationImpact:
      'Human architects govern ethics, privacy boundaries, and strategic goals while infrastructure evolves autonomously.',
    prerequisiteIds: ['neuro-symbolic-custodians-3026', 'sublinear-proof-4026'],
    interviewPromptSeed: {
      company: 'Anthropic',
      role: 'Distinguished AI Safety Architect',
      type: 'Behavioural',
      difficulty: 'Hard',
      experience: 20,
      focusTopics: 'Autonomous schema evolution governance, causal safety invariants, and human override sovereignty',
    },
  },
  {
    id: 'ephemeral-semantic-app-5026',
    eraYear: 5026,
    domain: 'applications',
    domainLabel: 'Application Delivery',
    name: 'Ephemeral Semantic Projections (Post-Website Era)',
    maturity: 'Theoretical',
    complexityOrMetric: 'Zero fixed URLs · Live intent UI',
    summary:
      'Websites as static pages disappear; applications materialize momentarily as sovereign capability workspaces tailored to cognitive intent.',
    breakthroughMechanism:
      'Local sovereign vaults negotiate verifiable semantic contracts with remote compute, projecting accessible interfaces that dissolve cleanly on exit.',
    applicationImpact:
      'Zero persistent tracking cookies, zero bloat bundles, and instant cross-modality adaptation backed by mathematical UI guarantees.',
    prerequisiteIds: ['intent-synthesis-4026', 'autonomous-custodian-mesh-5026'],
    interviewPromptSeed: {
      company: 'Anthropic',
      role: 'Staff AI Engineer',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 18,
      focusTopics: 'Ephemeral semantic UI synthesis, zero-retention session projections, and accessible determinism',
    },
  },
  {
    id: 'enclave-zk-sovereignty-5026',
    eraYear: 5026,
    domain: 'sovereignty',
    domainLabel: 'Zero-Knowledge Custody',
    name: 'Homomorphic Zero-Retention Enclave Custody',
    maturity: 'Theoretical',
    complexityOrMetric: '0 bytes raw PII transmitted',
    summary:
      'Remote services compute exclusively over homomorphic commitments and hardware-bound zero-knowledge attestations.',
    breakthroughMechanism:
      'Ephemeral optical enclaves evaluate encrypted predicates and emit verifiable receipts without ever materializing plaintext.',
    applicationImpact:
      'Centralized data breaches become mathematically inert—only users hold non-extractable identity roots.',
    prerequisiteIds: ['pqc-lattice-zk-3026', 'sublinear-proof-4026'],
    interviewPromptSeed: {
      company: 'Apple',
      role: 'Principal Privacy & Enclave Architect',
      type: 'System Design',
      difficulty: 'Hard',
      experience: 20,
      focusTopics: 'Homomorphic evaluation bounds, non-extractable identity custody, and breach-inert architectures',
    },
  },
];


