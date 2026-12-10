import type { SimEvent, WorkUnit } from '../../types/events';
import type {
  SimComponent,
  SimContext,
  ComponentConfig,
  ComponentMetrics,
} from '../../types/components';
import type { ServerConfig } from '../../types/configs';
import { createDepartureToOrigin, sampleDistribution, applyLoadDependentLatency } from './shared';

/**
 * Server component: processes work units with configurable service time,
 * concurrency limits, load-dependent latency, and failure state handling.
 *
 * Has no internal queue — rejects arrivals when all concurrency slots are full.
 * Use an explicit Queue component upstream for buffering.
 *
 * With a downstream connection, the server does its own work, then calls the
 * downstream component and holds the request's slot until it answers, then
 * passes that answer (success or failure) back to the sender.
 */
export class Server implements SimComponent {
  readonly id: string;
  readonly type = 'server' as const;
  readonly config: ComponentConfig;

  private serverConfig: ServerConfig;

  // Concurrency tracking
  private activeCount: number = 0;

  // Requests forwarded downstream: workUnitId → the component that sent them here
  private awaitingDownstream: Map<string, string> = new Map();

  // Failure states
  private crashed: boolean = false;
  private latencySpikeMultiplier: number = 1;
  private cpuReductionPercent: number = 0;
  private errorRate: number = 0;

  // Metrics
  private tpsProcessed: number = 0;
  private totalRejected: number = 0;

  constructor(id: string, serverConfig: ServerConfig) {
    this.id = id;
    this.serverConfig = serverConfig;
    this.config = { type: 'server', ...serverConfig };
  }

  handleEvent(event: SimEvent, context: SimContext): SimEvent[] {
    if (event.kind === 'arrival') {
      return this.handleArrival(event, context);
    } else if (event.kind === 'departure') {
      return this.handleDeparture(event, context);
    }
    return [];
  }

  private handleArrival(event: SimEvent, context: SimContext): SimEvent[] {
    if (this.crashed) {
      this.totalRejected++;
      return [createDepartureToOrigin(event.workUnit, context, true)];
    }

    // Random error injection: fail a percentage of requests
    if (this.errorRate > 0 && context.random() < this.errorRate) {
      this.totalRejected++;
      return [createDepartureToOrigin(event.workUnit, context, true)];
    }

    const effectiveLimit = this.getEffectiveConcurrencyLimit();

    if (this.activeCount >= effectiveLimit) {
      this.totalRejected++;
      return [createDepartureToOrigin(event.workUnit, context, true)];
    }

    return this.startProcessing(event.workUnit, context);
  }

  private handleDeparture(event: SimEvent, context: SimContext): SimEvent[] {
    const workUnit = event.workUnit;

    // The downstream component answered a request this server forwarded:
    // free the slot and pass the answer, success or failure, to the sender.
    const sender = this.awaitingDownstream.get(workUnit.id);
    if (sender !== undefined) {
      this.awaitingDownstream.delete(workUnit.id);
      return this.finish({ ...workUnit, originClientId: sender }, context, workUnit.metadata['failed'] === true);
    }

    // This server's own work is done. With a downstream component, call it
    // and keep the slot until it answers; otherwise answer the sender now.
    const downstreamIds = context.getDownstream(this.id);
    if (downstreamIds.length > 0) {
      this.awaitingDownstream.set(workUnit.id, workUnit.originClientId);
      context.scheduleEvent({
        id: context.nextId(),
        timestamp: context.currentTime,
        targetComponentId: downstreamIds[0],
        workUnit: { ...workUnit, originClientId: this.id },
        kind: 'arrival',
      });
      return [];
    }

    return this.finish(workUnit, context, false);
  }

  private finish(workUnit: WorkUnit, context: SimContext, failed: boolean): SimEvent[] {
    this.activeCount--;
    this.tpsProcessed++;
    this.recordUtilization(context);

    return [createDepartureToOrigin(workUnit, context, failed)];
  }

  private startProcessing(workUnit: WorkUnit, context: SimContext): SimEvent[] {
    this.activeCount++;
    this.recordUtilization(context);

    const serviceTime = this.computeServiceTime(context);
    const departureEvent: SimEvent = {
      id: context.nextId(),
      timestamp: context.currentTime + serviceTime,
      targetComponentId: this.id,
      workUnit,
      kind: 'departure',
    };

    context.scheduleEvent(departureEvent);
    return [];
  }

  private computeServiceTime(context: SimContext): number {
    let base = sampleDistribution(this.serverConfig.serviceTimeDistribution, context);

    if (this.serverConfig.loadDependentLatency) {
      base = applyLoadDependentLatency(base, this.getUtilization(), this.serverConfig.loadDependentLatency);
    }

    base *= this.latencySpikeMultiplier;
    return base;
  }

  private getEffectiveConcurrencyLimit(): number {
    const base = this.serverConfig.concurrencyLimit;
    if (this.cpuReductionPercent > 0) {
      return Math.max(1, Math.floor(base * (1 - this.cpuReductionPercent / 100)));
    }
    return base;
  }

  private getUtilization(): number {
    const effectiveLimit = this.getEffectiveConcurrencyLimit();
    if (effectiveLimit === 0) return 1;
    return this.activeCount / effectiveLimit;
  }

  private recordUtilization(context: SimContext): void {
    context.recordMetric(this.id, 'utilization', this.getUtilization(), context.currentTime);
  }

  setCrashed(crashed: boolean): void { this.crashed = crashed; }
  setLatencySpike(multiplier: number): void { this.latencySpikeMultiplier = multiplier; }
  setCpuReduction(reductionPercent: number): void { this.cpuReductionPercent = reductionPercent; }
  setErrorRate(rate: number): void { this.errorRate = rate; }

  getMetrics(): ComponentMetrics {
    return {
      activeCount: this.activeCount,
      utilization: this.getUtilization(),
      tpsProcessed: this.tpsProcessed,
      totalRejected: this.totalRejected,
      crashed: this.crashed ? 1 : 0,
      latencySpikeMultiplier: this.latencySpikeMultiplier,
      cpuReductionPercent: this.cpuReductionPercent,
      errorRate: this.errorRate,
    };
  }

  reset(): void {
    this.activeCount = 0;
    this.awaitingDownstream.clear();
    this.crashed = false;
    this.latencySpikeMultiplier = 1;
    this.cpuReductionPercent = 0;
    this.errorRate = 0;
    this.tpsProcessed = 0;
    this.totalRejected = 0;
  }
}
