import type { Architecture, SimulationConfig } from '../types';

export interface Example {
  id: string;
  name: string;
  description: string;
  architecture: Architecture;
  simulationConfig: SimulationConfig;
}

/**
 * Metastable Failure via Retry Amplification
 *
 * Topology: Client → Load Balancer → Queue → Server (×2)
 *
 * The client sends traffic at a rate that keeps both servers near 70% utilization.
 * At t=5 one server crashes for 2 seconds. During the outage the surviving server
 * is overwhelmed, requests fail, and the client's aggressive retry strategy (fixed-3)
 * amplifies load. When the crashed server recovers at t=7, the retry storm has
 * already pushed both servers past their capacity. The system enters a metastable
 * failure state where retries sustain the overload indefinitely.
 */
const metastableRetry: Example = {
  id: 'metastable-retry',
  name: 'Metastable Failure (Retry Storm)',
  description:
    'A short server crash triggers retry amplification that sustains overload long after recovery. ' +
    'Demonstrates how aggressive retries create a positive feedback loop.',
  architecture: {
    schemaVersion: 1,
    name: 'Metastable Retry Storm',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'Web Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 70 },
          retryStrategy: { type: 'fixed-n', maxRetries: 3 },
          targetComponentId: 'lb-1',
          timeout: 1,
        },
      },
      {
        id: 'lb-1',
        type: 'load-balancer',
        label: 'Load Balancer',
        position: { x: 250, y: 200 },
        config: {
          type: 'load-balancer',
          strategy: 'round-robin',
        },
      },
      {
        id: 'queue-a',
        type: 'queue',
        label: 'Queue A',
        position: { x: 450, y: 100 },
        config: {
          type: 'queue',
          maxCapacity: 10000,
          maxConcurrency: 5,
        },
      },
      {
        id: 'queue-b',
        type: 'queue',
        label: 'Queue B',
        position: { x: 450, y: 300 },
        config: {
          type: 'queue',
          maxCapacity: 10000,
          maxConcurrency: 5,
        },
      },
      {
        id: 'srv-1',
        type: 'server',
        label: 'Server A',
        position: { x: 650, y: 100 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.1 },
          concurrencyLimit: 5,
        },
      },
      {
        id: 'srv-2',
        type: 'server',
        label: 'Server B',
        position: { x: 650, y: 300 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.1 },
          concurrencyLimit: 5,
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'lb-1' },
      { id: 'conn-2', sourceId: 'lb-1', targetId: 'queue-a' },
      { id: 'conn-3', sourceId: 'lb-1', targetId: 'queue-b' },
      { id: 'conn-4', sourceId: 'queue-a', targetId: 'srv-1' },
      { id: 'conn-5', sourceId: 'queue-b', targetId: 'srv-2' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Metastable Retry Storm',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
    failureScenarios: [
      {
        type: 'server-crash',
        targetId: 'srv-1',
        triggerTime: 5,
        recoveryTime: 10,
      },
    ],
  },
};

/**
 * GC Pressure / Capacity Death Spiral
 *
 * Topology: Client → Queue → Server (with burst client)
 *
 * Models the Twitter GC case study from the metastable failures paper.
 * The server uses exponential load-dependent latency to model GC pauses:
 * as utilization rises, latency grows super-linearly (modeling increased
 * GC pressure and stop-the-world pauses). A burst of extra traffic at t=10
 * pushes utilization past the tipping point. Latency spikes cause timeouts,
 * retries amplify load, and the exponential latency scaling prevents recovery
 * even after the burst ends — combining workload amplification (retries) with
 * capacity degradation (load-dependent latency).
 */
const gcDeathSpiral: Example = {
  id: 'gc-death-spiral',
  name: 'GC Pressure Death Spiral',
  description:
    'A traffic burst pushes a server past its GC tipping point. Exponential latency scaling ' +
    'causes timeouts, retries amplify load, and the system cannot recover.',
  architecture: {
    schemaVersion: 1,
    name: 'GC Pressure Death Spiral',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'Steady Traffic',
        position: { x: 50, y: 150 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 80 },
          retryStrategy: { type: 'fixed-n', maxRetries: 3 },
          targetComponentId: 'queue-1',
          timeout: 1,
        },
      },
      {
        id: 'client-2',
        type: 'client',
        label: 'Traffic Burst',
        position: { x: 50, y: 300 },
        config: {
          type: 'client',
          trafficPattern: { type: 'burst', count: 100, atTime: 10 },
          retryStrategy: { type: 'none' },
          targetComponentId: 'queue-1',
        },
      },
      {
        id: 'queue-1',
        type: 'queue',
        label: 'Request Queue',
        position: { x: 250, y: 200 },
        config: {
          type: 'queue',
          maxCapacity: 200,
          maxConcurrency: 10,
        },
      },
      {
        id: 'srv-1',
        type: 'server',
        label: 'App Server (GC-sensitive)',
        position: { x: 450, y: 200 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.008 },
          concurrencyLimit: 10,
          loadDependentLatency: { mode: 'exponential', factor: 4 },
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'queue-1' },
      { id: 'conn-2', sourceId: 'client-2', targetId: 'queue-1' },
      { id: 'conn-3', sourceId: 'queue-1', targetId: 'srv-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'GC Pressure Death Spiral',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
    failureScenarios: [],
  },
};

/**
 * Connection Pool Exhaustion
 *
 * Topology: Client → Queue → Server → Database
 *
 * The server proxies requests to a database with a limited connection pool.
 * A latency spike on the DB at t=8 causes connections to be held longer,
 * exhausting the pool. The queue fills as requests wait for server capacity.
 * Client timeouts trigger retries, adding more load. Even after the DB
 * latency spike ends at t=13, the backed-up queue keeps the DB at high
 * utilization via load-dependent latency, and retries sustain the overload
 * — the pool never drains.
 */
const connectionPoolExhaustion: Example = {
  id: 'connection-pool-exhaustion',
  name: 'Connection Pool Exhaustion',
  description:
    'A DB latency spike drains the connection pool. Backed-up requests and retries ' +
    'keep the pool saturated long after the spike ends.',
  architecture: {
    schemaVersion: 1,
    name: 'Connection Pool Exhaustion',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'App Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 150 },
          retryStrategy: { type: 'fixed-n', maxRetries: 2 },
          targetComponentId: 'queue-1',
          timeout: 1.5,
        },
      },
      {
        id: 'queue-1',
        type: 'queue',
        label: 'Request Queue',
        position: { x: 250, y: 200 },
        config: {
          type: 'queue',
          maxCapacity: 500,
          maxConcurrency: 50,
        },
      },
      {
        id: 'srv-1',
        type: 'server',
        label: 'App Server',
        position: { x: 450, y: 200 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.002 },
          concurrencyLimit: 50,
        },
      },
      {
        id: 'db-1',
        type: 'database',
        label: 'Database',
        position: { x: 650, y: 200 },
        config: {
          type: 'database',
          readLatencyDistribution: { type: 'exponential', mean: 0.005 },
          writeLatencyDistribution: { type: 'exponential', mean: 0.01 },
          connectionPoolSize: 20,
          loadDependentLatency: { mode: 'polynomial', factor: 4, exponent: 3 },
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'queue-1' },
      { id: 'conn-2', sourceId: 'queue-1', targetId: 'srv-1' },
      { id: 'conn-3', sourceId: 'srv-1', targetId: 'db-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Connection Pool Exhaustion',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 42,
    failureScenarios: [
      {
        type: 'latency-spike',
        targetId: 'db-1',
        triggerTime: 8,
        duration: 5,
        factor: 15,
      },
    ],
  },
};

/**
 * Cache Stampede
 *
 * Topology: Client → Cache → Queue → Database
 *
 * The client generates traffic for 100 distinct keys (customers). The cache
 * stores entries with a 5-second TTL and a max size of 80 entries (LRU eviction).
 * In steady state most requests hit the cache. At t=10 a latency spike on the
 * database causes miss traffic to queue up. The queue's bounded capacity triggers
 * load shedding, and the database's load-dependent latency creates a feedback
 * loop. Even after the spike ends, queued requests sustain elevated latency and
 * cache entries expire faster than they can be refilled — a classic stampede.
 */
const cacheStampede: Example = {
  id: 'cache-stampede',
  name: 'Cache Stampede',
  description:
    'A database latency spike causes cache-miss traffic to overwhelm a bounded queue and database. ' +
    'Demonstrates how TTL expiry and queue buildup create a stampede feedback loop.',
  architecture: {
    schemaVersion: 1,
    name: 'Cache Stampede',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'App Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 200 },
          retryStrategy: { type: 'fixed-n', maxRetries: 1 },
          targetComponentId: 'cache-1',
          timeout: 2,
          numKeys: 100,
        },
      },
      {
        id: 'cache-1',
        type: 'cache',
        label: 'App Cache',
        position: { x: 250, y: 200 },
        config: {
          type: 'cache',
          hitRate: 0.0,
          downstreamComponentId: 'queue-1',
          ttl: 5,
          maxSize: 80,
          evictionPolicy: 'lru' as const,
        },
      },
      {
        id: 'queue-1',
        type: 'queue',
        label: 'DB Queue',
        position: { x: 450, y: 200 },
        config: {
          type: 'queue',
          maxCapacity: 100,
          maxConcurrency: 20,
          loadSheddingThreshold: 80,
        },
      },
      {
        id: 'db-1',
        type: 'database',
        label: 'Primary DB',
        position: { x: 650, y: 200 },
        config: {
          type: 'database',
          readLatencyDistribution: { type: 'exponential', mean: 0.005 },
          writeLatencyDistribution: { type: 'exponential', mean: 0.01 },
          connectionPoolSize: 20,
          loadDependentLatency: { mode: 'polynomial', factor: 3, exponent: 2 },
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'cache-1' },
      { id: 'conn-2', sourceId: 'cache-1', targetId: 'queue-1' },
      { id: 'conn-3', sourceId: 'queue-1', targetId: 'db-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Cache Stampede',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 123,
    failureScenarios: [
      {
        type: 'latency-spike',
        targetId: 'db-1',
        triggerTime: 10,
        duration: 5,
        factor: 20,
      },
    ],
  },
};

/**
 * Cache Flush Metastability
 *
 * Topology: Client → Cache → Database
 *
 * The client generates traffic for 50 distinct keys. The cache has a large
 * capacity and long TTL, so in steady state nearly everything is a hit and
 * the database is lightly loaded. At t=10 the cache is flushed. All 50 keys
 * become misses simultaneously, flooding the database. The database's
 * load-dependent latency (polynomial) causes service times to spike as
 * utilization jumps. Requests take so long they time out (2s), and the cache
 * does not store an answer that arrives after its client gave up, so the
 * cache never gets refilled — creating a metastable failure where the
 * system cannot recover even though the original disruption was instantaneous.
 * The TTL (1000s) outlasts the run so entries filled together at start-up do
 * not all expire together, and a 0.2s read lets the database warm the cache
 * as traffic ramps up: without the flush the system stays healthy.
 */
const cacheFlush: Example = {
  id: 'cache-flush',
  name: 'Cache Flush Metastability',
  description:
    'Flushing a warm cache floods the database with misses. Load-dependent latency causes ' +
    'timeouts before responses return, preventing cache refill — a metastable failure.',
  architecture: {
    schemaVersion: 1,
    name: 'Cache Flush Metastability',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'App Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 300, rampUpTime: 8 },
          retryStrategy: { type: 'fixed-n', maxRetries: 2 },
          targetComponentId: 'cache-1',
          timeout: 2,
          numKeys: 50,
        },
      },
      {
        id: 'cache-1',
        type: 'cache',
        label: 'App Cache',
        position: { x: 300, y: 200 },
        config: {
          type: 'cache',
          hitRate: 0.0,
          downstreamComponentId: 'db-1',
          ttl: 1000,
          maxSize: 200,
          evictionPolicy: 'lru' as const,
        },
      },
      {
        id: 'db-1',
        type: 'database',
        label: 'Primary DB',
        position: { x: 550, y: 200 },
        config: {
          type: 'database',
          readLatencyDistribution: { type: 'exponential', mean: 0.2 },
          writeLatencyDistribution: { type: 'exponential', mean: 0.2 },
          connectionPoolSize: 30,
          loadDependentLatency: { mode: 'polynomial', factor: 5, exponent: 3 },
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'cache-1' },
      { id: 'conn-2', sourceId: 'cache-1', targetId: 'db-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Cache Flush Metastability',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 77,
    failureScenarios: [
      {
        type: 'cache-flush',
        targetId: 'cache-1',
        triggerTime: 10,
      },
    ],
  },
};

/**
 * Timeout Cascade at High Utilization
 *
 * Topology: Client → Queue → Server
 *
 * The client sends 100 req/s to a server with 10 concurrency slots and
 * 0.1s mean (exponential) service time — exactly 100% theoretical capacity.
 * Because exponential service times have high variance, the queue periodically
 * builds up. With a 1-second client timeout, queued requests start timing out
 * before they can be served, causing bursts of failures even though the server
 * is never "down". The system oscillates between healthy and degraded states,
 * demonstrating how operating near full utilization with variable latency
 * creates intermittent unavailability without any explicit failure.
 */
const timeoutCascade: Example = {
  id: 'timeout-cascade',
  name: 'Timeout Cascade at High Utilization',
  description:
    'A server running at ~100% utilization with exponential service times causes periodic queue ' +
    'buildup and client timeouts — intermittent unavailability with no explicit failure.',
  architecture: {
    schemaVersion: 1,
    name: 'Timeout Cascade at High Utilization',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 100 },
          retryStrategy: { type: 'none' },
          targetComponentId: 'queue-1',
          timeout: 1,
        },
      },
      {
        id: 'queue-1',
        type: 'queue',
        label: 'Request Queue',
        position: { x: 250, y: 200 },
        config: {
          type: 'queue',
          maxConcurrency: 10,
        },
      },
      {
        id: 'srv-1',
        type: 'server',
        label: 'Server',
        position: { x: 450, y: 200 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.1 },
          concurrencyLimit: 10,
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'queue-1' },
      { id: 'conn-2', sourceId: 'queue-1', targetId: 'srv-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Timeout Cascade at High Utilization',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 1031691469,
    failureScenarios: [],
  },
};

/**
 * Load Balancer Sinkholing
 *
 * Topology: Client → Load Balancer (least-connections) → [Server A, Server B, Server C]
 *
 * Three servers behind a least-connections load balancer, all comfortably below
 * capacity. At t=8, Server A crashes. A crashed server rejects requests instantly
 * (zero processing time), so its connection count drops to zero — making it appear
 * to be the *most available* backend. The least-connections algorithm routes nearly
 * all traffic to the crashed server, starving the two healthy servers of work.
 * Goodput collapses despite 2/3 of capacity being perfectly healthy.
 *
 * This is the "sinkholing" pattern from Meta's link imbalance postmortem: the
 * reliability feature (smart load balancing) becomes the sustaining effect.
 * Token-bucket retries self-limit, preventing a full retry storm — but goodput
 * stays low until the crash recovers at t=18.
 */
const lbSinkholing: Example = {
  id: 'lb-sinkholing',
  name: 'Load Balancer Sinkholing',
  description:
    'A crashed server rejects instantly, appearing "least loaded" to the LB. ' +
    'Least-connections routing funnels traffic into the failed server, starving healthy ones.',
  architecture: {
    schemaVersion: 1,
    name: 'Load Balancer Sinkholing',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 150 },
          retryStrategy: { type: 'token-bucket', capacity: 10, depositAmount: 1 },
          targetComponentId: 'lb-1',
          timeout: 2,
        },
      },
      {
        id: 'lb-1',
        type: 'load-balancer',
        label: 'LB (least-conn)',
        position: { x: 250, y: 200 },
        config: {
          type: 'load-balancer',
          strategy: 'least-connections',
        },
      },
      {
        id: 'srv-a',
        type: 'server',
        label: 'Server A',
        position: { x: 500, y: 80 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.05 },
          concurrencyLimit: 20,
        },
      },
      {
        id: 'srv-b',
        type: 'server',
        label: 'Server B',
        position: { x: 500, y: 200 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.05 },
          concurrencyLimit: 20,
        },
      },
      {
        id: 'srv-c',
        type: 'server',
        label: 'Server C',
        position: { x: 500, y: 320 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.05 },
          concurrencyLimit: 20,
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'lb-1' },
      { id: 'conn-2', sourceId: 'lb-1', targetId: 'srv-a' },
      { id: 'conn-3', sourceId: 'lb-1', targetId: 'srv-b' },
      { id: 'conn-4', sourceId: 'lb-1', targetId: 'srv-c' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Load Balancer Sinkholing',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 314159,
    failureScenarios: [
      {
        type: 'server-crash',
        targetId: 'srv-a',
        triggerTime: 8,
        recoveryTime: 18,
      },
    ],
  },
};

/**
 * Goodput Collapse (Stale Queue)
 *
 * Topology: Client → Queue → Server
 *
 * The client sends 90 req/s with a 1-second timeout to a server with 10
 * concurrency slots and 0.1s mean service time — 90% utilization, healthy but
 * near capacity. The queue has no load-shedding and no capacity limit.
 *
 * At t=8, a 3× latency spike hits the server for 8 seconds. Service time
 * jumps to 0.3s mean, dropping throughput from ~100 to ~33 req/s. The server
 * still ACCEPTS all 10 concurrent items (no rejections), they just take 3×
 * longer to complete. The unbounded queue genuinely backs up at ~57 items/s.
 *
 * By t=16 when the spike ends, ~450 stale items are queued. The server
 * recovers to full speed, but with only 10 req/s of excess capacity (100-90),
 * the queue takes ~45 seconds to drain — well past the simulation end.
 * During this entire period the server processes at full speed, but every
 * item it completes was queued far longer than the client's 1-second timeout.
 * High throughput, high utilization, zero goodput — "up but down."
 *
 * No retries are configured — this isolates the stale-queue effect from
 * retry amplification. The 8-second trigger causes a 45+ second collapse.
 */
const goodputCollapse: Example = {
  id: 'goodput-collapse',
  name: 'Goodput Collapse (Stale Queue)',
  description:
    'An 8-second latency spike fills an unbounded queue with stale requests. The server recovers ' +
    'but only has 10% headroom — the backlog takes 45s to drain, all expired work.',
  architecture: {
    schemaVersion: 1,
    name: 'Goodput Collapse (Stale Queue)',
    components: [
      {
        id: 'client-1',
        type: 'client',
        label: 'Client',
        position: { x: 50, y: 200 },
        config: {
          type: 'client',
          trafficPattern: { type: 'open-loop', meanArrivalRate: 90 },
          retryStrategy: { type: 'none' },
          targetComponentId: 'queue-1',
          timeout: 1,
        },
      },
      {
        id: 'queue-1',
        type: 'queue',
        label: 'Request Queue',
        position: { x: 250, y: 200 },
        config: {
          type: 'queue',
          maxConcurrency: 10,
        },
      },
      {
        id: 'srv-1',
        type: 'server',
        label: 'Server',
        position: { x: 450, y: 200 },
        config: {
          type: 'server',
          serviceTimeDistribution: { type: 'exponential', mean: 0.1 },
          concurrencyLimit: 10,
        },
      },
    ],
    connections: [
      { id: 'conn-1', sourceId: 'client-1', targetId: 'queue-1' },
      { id: 'conn-2', sourceId: 'queue-1', targetId: 'srv-1' },
    ],
  },
  simulationConfig: {
    schemaVersion: 1,
    name: 'Goodput Collapse (Stale Queue)',
    endTime: 60,
    metricsWindowSize: 1,
    seed: 271828,
    failureScenarios: [
      {
        type: 'latency-spike',
        targetId: 'srv-1',
        triggerTime: 8,
        duration: 8,
        factor: 3,
      },
    ],
  },
};

/** Find an example by its id, or undefined if not found */
export function findExampleById(id: string): Example | undefined {
  return EXAMPLES.find((ex) => ex.id === id);
}

export const EXAMPLES: Example[] = [
  metastableRetry,
  gcDeathSpiral,
  connectionPoolExhaustion,
  cacheStampede,
  cacheFlush,
  timeoutCascade,
  lbSinkholing,
  goodputCollapse,
];
