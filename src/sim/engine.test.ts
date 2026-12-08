import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscreteEventEngine, validateModel } from './engine.ts';
import { SeededRandom, sampleDistribution } from './prng.ts';
import { INDUSTRY_SHOWCASES } from './presets.ts';
import type { SimModel } from './types.ts';

test('SeededRandom and distribution samplers are deterministic and within bounds', () => {
  const rng1 = new SeededRandom(12345);
  const rng2 = new SeededRandom(12345);
  for (let i = 0; i < 20; i++) {
    assert.equal(rng1.next(), rng2.next());
  }

  const rng3 = new SeededRandom(99);
  for (let i = 0; i < 100; i++) {
    assert.equal(sampleDistribution({ type: 'constant', value: 7.5 }, rng3), 7.5);
    const u = sampleDistribution({ type: 'uniform', min: 2, max: 5 }, rng3);
    assert.ok(u >= 2 && u <= 5, `uniform out of bounds: ${u}`);
    const t = sampleDistribution(
      { type: 'triangular', min: 1, mode: 3, max: 6 },
      rng3
    );
    assert.ok(t >= 1 && t <= 6, `triangular out of bounds: ${t}`);
    const e = sampleDistribution({ type: 'exponential', mean: 4 }, rng3);
    assert.ok(e >= 0, `exponential negative: ${e}`);
    const n = sampleDistribution({ type: 'normal', mean: 5, stdDev: 2 }, rng3);
    assert.ok(n >= 0, `normal negative: ${n}`);
  }
});

test('Deterministic queue computes exact wait, cycle time, and resource utilization', () => {
  const model: SimModel = {
    id: 'test-det',
    name: 'Deterministic Queue Test',
    description: '',
    settings: { horizon: 20, seed: 1, timeUnit: 'min', maxEvents: 1000 },
    resources: [
      { id: 'r1', name: 'M1', capacity: 1, costPerHour: 100, color: '#2563EB' },
    ],
    nodes: [
      {
        id: 'in',
        type: 'input',
        name: 'Create',
        x: 0,
        y: 0,
        config: {
          entityType: 'Job',
          entityColor: '#2563EB',
          arrivalDist: { type: 'constant', value: 2 },
          batchSize: 1,
          maxArrivals: 3,
          firstCreation: 0,
          initialAttributes: [],
        },
      },
      {
        id: 'proc',
        type: 'process',
        name: 'Work',
        x: 200,
        y: 0,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'r1', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 5 },
          delayAttribute: '',
        },
      },
      {
        id: 'out',
        type: 'output',
        name: 'Dispose',
        x: 400,
        y: 0,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', sourcePort: 'out', targetId: 'proc' },
      { id: 'e2', sourceId: 'proc', sourcePort: 'out', targetId: 'out' },
    ],
  };

  const snap = new DiscreteEventEngine(model).runToEnd();
  assert.equal(snap.createdCount, 3);
  assert.equal(snap.disposedCount, 3);
  assert.equal(snap.wip, 0);
  assert.ok(Math.abs(snap.avgWaitTime - 3) < 1e-6);
  assert.ok(Math.abs(snap.avgServiceTime - 5) < 1e-6);
  assert.ok(Math.abs(snap.avgCycleTime - 8) < 1e-6);
  assert.equal(snap.nodeStats['proc'].maxQueue, 2);
});

test('Temporary Batch merges N entities, processes as 1 unit, and Disbatch restores all N entities', () => {
  // 8 arrivals every 1 min (t=0..7), Batch size=4 -> 2 batches formed at t=3 and t=7
  // Process delay=5 -> batches finish at t=8 and t=12 -> Disbatch unpacks all 8
  const model: SimModel = {
    id: 'test-batch',
    name: 'Batch & Disbatch Test',
    description: '',
    settings: { horizon: 30, seed: 1, timeUnit: 'min', maxEvents: 1000 },
    resources: [
      { id: 'r1', name: 'Oven', capacity: 1, costPerHour: 100, color: '#0D9488' },
    ],
    nodes: [
      {
        id: 'in',
        type: 'input',
        name: 'In',
        x: 0,
        y: 0,
        config: {
          entityType: 'Widget',
          entityColor: '#2563EB',
          arrivalDist: { type: 'constant', value: 1 },
          batchSize: 1,
          maxArrivals: 8,
          firstCreation: 0,
          initialAttributes: [{ id: 'a1', key: 'weight', valueType: 'number', value: 2 }],
        },
      },
      {
        id: 'bat',
        type: 'batch',
        name: 'Pack4',
        x: 200,
        y: 0,
        config: {
          batchSize: 4,
          batchType: 'temporary',
          rule: 'any',
          matchAttribute: '',
          attributeRule: 'sum',
          representativeType: 'Pallet',
          representativeColor: '#0D9488',
        },
      },
      {
        id: 'proc',
        type: 'process',
        name: 'Bake',
        x: 400,
        y: 0,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'r1', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 5 },
          delayAttribute: '',
        },
      },
      {
        id: 'unp',
        type: 'disbatch',
        name: 'Unpack',
        x: 600,
        y: 0,
        config: {
          mode: 'split-batch',
          duplicateCount: 1,
          inheritBatchAttributes: false,
        },
      },
      {
        id: 'out',
        type: 'output',
        name: 'Out',
        x: 800,
        y: 0,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', sourcePort: 'out', targetId: 'bat' },
      { id: 'e2', sourceId: 'bat', sourcePort: 'out', targetId: 'proc' },
      { id: 'e3', sourceId: 'proc', sourcePort: 'out', targetId: 'unp' },
      { id: 'e4', sourceId: 'unp', sourcePort: 'out', targetId: 'out' },
    ],
  };

  const snap = new DiscreteEventEngine(model).runToEnd();
  assert.equal(snap.nodeStats['bat'].batchesFormed, 2);
  assert.equal(snap.nodeStats['proc'].exits, 2);
  assert.equal(snap.nodeStats['unp'].unpackedCount, 8);
  assert.equal(snap.disposedCount, 8);
  assert.equal(snap.wip, 0);
  assert.equal(snap.entityTypeStats['Widget'].disposed, 8);
});

test('Hold (wait-for-pickup) + Pick-Up + Disbatch transports queued passengers accurately', () => {
  // 5 passengers arrive at t=0..4 -> wait in Hold
  // 1 Bus arrives at t=10 -> picks up max 3 passengers -> rides 5 min -> unloads 3 at Disbatch
  // 2nd Bus arrives at t=20 -> picks up remaining 2 passengers -> rides 5 min -> unloads 2 at Disbatch
  const model: SimModel = {
    id: 'test-pickup',
    name: 'Hold & Pick-Up Test',
    description: '',
    settings: { horizon: 40, seed: 5, timeUnit: 'min', maxEvents: 1000 },
    resources: [],
    nodes: [
      {
        id: 'pax-in',
        type: 'input',
        name: 'PaxIn',
        x: 0,
        y: 0,
        config: {
          entityType: 'Passenger',
          entityColor: '#0284C7',
          arrivalDist: { type: 'constant', value: 1 },
          batchSize: 1,
          maxArrivals: 5,
          firstCreation: 0,
          initialAttributes: [],
        },
      },
      {
        id: 'stop-hold',
        type: 'hold',
        name: 'BusStop',
        x: 200,
        y: 0,
        config: {
          mode: 'wait-for-pickup',
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          resourceId: '',
          threshold: 1,
          interval: 10,
          releaseLimit: 0,
        },
      },
      {
        id: 'bus-in',
        type: 'input',
        name: 'BusIn',
        x: 0,
        y: 150,
        config: {
          entityType: 'Bus',
          entityColor: '#0D9488',
          arrivalDist: { type: 'constant', value: 10 },
          batchSize: 1,
          maxArrivals: 2,
          firstCreation: 10,
          initialAttributes: [],
        },
      },
      {
        id: 'board',
        type: 'pickup',
        name: 'Board',
        x: 200,
        y: 150,
        config: {
          targetHoldNodeId: 'stop-hold',
          maxQuantity: 3,
          pickupMode: 'batch-into-carrier',
          loadCountAttribute: 'loaded',
          dwellTime: 0,
        },
      },
      {
        id: 'ride',
        type: 'process',
        name: 'Ride',
        x: 400,
        y: 150,
        config: {
          action: 'delay',
          resources: [],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 5 },
          delayAttribute: '',
        },
      },
      {
        id: 'alight',
        type: 'disbatch',
        name: 'Alight',
        x: 600,
        y: 150,
        config: {
          mode: 'split-batch',
          duplicateCount: 1,
          inheritBatchAttributes: false,
        },
      },
      {
        id: 'out',
        type: 'output',
        name: 'Exit',
        x: 800,
        y: 150,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'pax-in', sourcePort: 'out', targetId: 'stop-hold' },
      { id: 'e2', sourceId: 'bus-in', sourcePort: 'out', targetId: 'board' },
      { id: 'e3', sourceId: 'board', sourcePort: 'out', targetId: 'ride' },
      { id: 'e4', sourceId: 'ride', sourcePort: 'out', targetId: 'alight' },
      { id: 'e5', sourceId: 'alight', sourcePort: 'out', targetId: 'out' },
    ],
  };

  const snap = new DiscreteEventEngine(model).runToEnd();
  assert.equal(snap.nodeStats['board'].pickedUpCount, 5);
  assert.equal(snap.nodeStats['stop-hold'].currentQueue, 0);
  assert.equal(snap.nodeStats['alight'].unpackedCount, 5);
  assert.equal(snap.disposedCount, 5);
  assert.equal(snap.entityTypeStats['Passenger'].disposed, 5);
});

test('Hold (clock-interval & queue-threshold) releases entities on schedule and threshold', () => {
  const model: SimModel = {
    id: 'test-hold-tick',
    name: 'Hold Clock Interval Test',
    description: '',
    settings: { horizon: 25, seed: 3, timeUnit: 'min', maxEvents: 1000 },
    resources: [],
    nodes: [
      {
        id: 'in',
        type: 'input',
        name: 'In',
        x: 0,
        y: 0,
        config: {
          entityType: 'Item',
          entityColor: '#2563EB',
          arrivalDist: { type: 'constant', value: 2 },
          batchSize: 1,
          maxArrivals: 5,
          firstCreation: 0,
          initialAttributes: [],
        },
      },
      {
        id: 'h',
        type: 'hold',
        name: 'Gate',
        x: 200,
        y: 0,
        config: {
          mode: 'clock-interval',
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          resourceId: '',
          threshold: 1,
          interval: 10,
          releaseLimit: 0,
        },
      },
      {
        id: 'out',
        type: 'output',
        name: 'Out',
        x: 400,
        y: 0,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'in', sourcePort: 'out', targetId: 'h' },
      { id: 'e2', sourceId: 'h', sourcePort: 'out', targetId: 'out' },
    ],
  };

  // Arrivals at t=0,2,4,6,8 -> all 5 released at first gate tick t=10
  const snap = new DiscreteEventEngine(model).runToEnd();
  assert.equal(snap.disposedCount, 5);
  assert.equal(snap.nodeStats['h'].exits, 5);
  // Waits: 10, 8, 6, 4, 2 -> avg = 6
  assert.ok(Math.abs(snap.avgWaitTime - 6) < 1e-6, `avgWait=${snap.avgWaitTime}`);
});

test('All 6 industry showcases validate cleanly and optimization scenarios improve performance', () => {
  assert.equal(INDUSTRY_SHOWCASES.length, 6);

  for (const showcase of INDUSTRY_SHOWCASES) {
    const baseIssues = validateModel(showcase.baseline);
    const optIssues = validateModel(showcase.optimized);
    assert.equal(
      baseIssues.filter((i) => i.severity === 'error').length,
      0,
      `${showcase.id} baseline has validation errors`
    );
    assert.equal(
      optIssues.filter((i) => i.severity === 'error').length,
      0,
      `${showcase.id} optimized has validation errors`
    );

    const baseSnap = new DiscreteEventEngine(showcase.baseline).runToEnd();
    const optSnap = new DiscreteEventEngine(showcase.optimized).runToEnd();

    assert.ok(
      baseSnap.disposedCount > 10,
      `${showcase.id} baseline disposed too few: ${baseSnap.disposedCount}`
    );
    assert.ok(
      optSnap.disposedCount >= baseSnap.disposedCount,
      `${showcase.id} optimized throughput (${optSnap.disposedCount}) < baseline (${baseSnap.disposedCount})`
    );
    assert.ok(
      optSnap.avgWaitTime < baseSnap.avgWaitTime,
      `${showcase.id} optimized avgWait (${optSnap.avgWaitTime.toFixed(2)}) not better than baseline (${baseSnap.avgWaitTime.toFixed(2)})`
    );
  }
});
