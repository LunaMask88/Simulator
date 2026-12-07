import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DiscreteEventEngine, validateModel } from './engine';
import { evaluateSafeFormula, validateSafeFormula } from './expr';
import { normalizeGeneratedModel } from './modelLayout';
import {
  buildDefaultOptimizationConfig,
  listAvailableVariables,
  runOptimizationSync,
} from './optimizer';
import type { SimModel } from './types';

describe('Safe Formula Expression Evaluator (expr.ts)', () => {
  it('evaluates arithmetic, comparisons, dotted attributes, and allowlisted functions', () => {
    const ctx = {
      unitRevenue: 45,
      materialCost: 12,
      cycleTime: 18,
      'attr.priority': 3,
    };
    assert.equal(evaluateSafeFormula('unitRevenue - materialCost', ctx), 33);
    assert.equal(
      evaluateSafeFormula('if(cycleTime > 15, attr.priority * 10, 0)', ctx),
      30
    );
    assert.equal(evaluateSafeFormula('clamp(cycleTime, 0, 10)', ctx), 10);
    assert.equal(evaluateSafeFormula('max(10, min(20, 15))', ctx), 15);
  });

  it('rejects disallowed functions, malformed syntax, and injection payloads', () => {
    assert.ok(validateSafeFormula('alert(1)', []) !== null);
    assert.ok(validateSafeFormula('constructor.prototype', []) !== null);
    assert.ok(validateSafeFormula('1 + * 2', []) !== null);
    assert.ok(validateSafeFormula('', []) !== null);
    assert.equal(
      validateSafeFormula('totalRevenue - resourceCost', [
        'totalRevenue',
        'resourceCost',
      ]),
      null
    );
  });
});

describe('Variable & Custom Function Modules in DES Engine + Optimizer', () => {
  const buildModelWithVarAndCustom = (): SimModel => ({
    id: 'test-var-custom',
    name: '变量与自定义函数测试模型',
    description: '测试 Variable 与 Custom 节点联动',
    settings: { horizon: 60, timeUnit: 'min', seed: 42, maxEvents: 10000 },
    resources: [
      {
        id: 'r-op',
        name: '工位技师',
        capacity: 1,
        costPerHour: 60,
        color: '#2563EB',
      },
    ],
    variables: [
      {
        id: 'v-price',
        name: 'unitPrice',
        label: '单件售价',
        initialValue: 100,
        unit: '¥',
        kind: 'parameter',
      },
      {
        id: 'v-rev',
        name: 'totalRevenue',
        label: '累计营收',
        initialValue: 0,
        unit: '¥',
        kind: 'accumulator',
      },
      {
        id: 'v-pen',
        name: 'totalPenalty',
        label: '超时罚金',
        initialValue: 0,
        unit: '¥',
        kind: 'accumulator',
      },
    ],
    nodes: [
      {
        id: 'n-in',
        type: 'input',
        name: '订单到达',
        x: 60,
        y: 120,
        config: {
          entityType: '订单',
          entityColor: '#2563EB',
          arrivalDist: { type: 'constant', value: 5 },
          batchSize: 1,
          maxArrivals: 10,
          firstCreation: 0,
          initialAttributes: [
            { id: 'a1', key: 'priority', valueType: 'number', value: 2 },
          ],
        },
      },
      {
        id: 'n-proc',
        type: 'process',
        name: '加工工位',
        x: 300,
        y: 120,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'r-op', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 6 },
          delayAttribute: '',
        },
      },
      {
        id: 'n-custom',
        type: 'custom',
        name: 'SLA 核算函数',
        x: 540,
        y: 120,
        config: {
          functionName: 'slaCheck',
          description: '周期超 8 分钟记罚金，并带 1 分钟复核延时',
          statements: [
            {
              id: 'cs1',
              targetType: 'variable',
              targetKey: 'totalPenalty',
              expression: 'totalPenalty + if(cycleTime > 8, 20, 0)',
            },
            {
              id: 'cs2',
              targetType: 'attribute',
              targetKey: 'checked',
              expression: '1',
            },
          ],
          delayExpression: '1',
        },
      },
      {
        id: 'n-var',
        type: 'variable',
        name: '营收累加',
        x: 780,
        y: 120,
        config: {
          rules: [
            {
              id: 'vr1',
              variableName: 'totalRevenue',
              operator: 'formula',
              value: 0,
              expression: 'totalRevenue + unitPrice',
            },
          ],
        },
      },
      {
        id: 'n-out',
        type: 'output',
        name: '交付离开',
        x: 1020,
        y: 120,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'n-in', sourcePort: 'out', targetId: 'n-proc' },
      { id: 'e2', sourceId: 'n-proc', sourcePort: 'out', targetId: 'n-custom' },
      { id: 'e3', sourceId: 'n-custom', sourcePort: 'out', targetId: 'n-var' },
      { id: 'e4', sourceId: 'n-var', sourcePort: 'out', targetId: 'n-out' },
    ],
  });

  it('executes Variable and Custom nodes accurately during DES simulation', () => {
    const model = buildModelWithVarAndCustom();
    assert.equal(
      validateModel(model).filter((i) => i.severity === 'error').length,
      0
    );

    const engine = new DiscreteEventEngine(model);
    const snap = engine.runToEnd();

    assert.ok(snap.disposedCount >= 8, 'Expected at least 8 orders disposed');
    assert.equal(snap.variables.totalRevenue, snap.disposedCount * 100);
    assert.ok(
      snap.variables.totalPenalty > 0,
      'With capacity 1 and service time 6 > arrival 5, queue builds and triggers SLA penalty'
    );
    assert.ok(
      snap.trace.some((t) => t.category === 'variable'),
      'Expected variable trace entries'
    );
    assert.ok(
      snap.trace.some((t) => t.category === 'custom'),
      'Expected custom function trace entries'
    );
  });

  it('exposes parameter global variables and optimizes net profit using global variables', () => {
    const model = buildModelWithVarAndCustom();
    const available = listAvailableVariables(model);
    assert.ok(
      available.some(
        (v) =>
          v.kind === 'global_variable' &&
          (v.targetId === 'v-price' || v.targetId === 'unitPrice')
      ),
      'Parameter global variable unitPrice should be listed as an optimization variable'
    );

    const cfg = buildDefaultOptimizationConfig(model);
    cfg.objective = {
      mode: 'custom',
      metric: 'avgCycleTime',
      direction: 'maximize',
      customFormula: 'totalRevenue - resourceCost - totalPenalty',
    };
    cfg.guardrails = [
      {
        id: 'gr-pen',
        enabled: true,
        metric: 'var:totalPenalty',
        operator: '<=',
        threshold: 0,
      },
    ];
    cfg.maxEvaluations = 10;

    const res = runOptimizationSync(model, cfg);
    assert.ok(res.bestFeasible !== null, 'Adding capacity should eliminate SLA penalty');
    assert.equal(res.bestFeasible!.metrics.variables.totalPenalty, 0);
    assert.ok(
      res.bestFeasible!.objectiveValue > res.baseline.objectiveValue,
      'Optimized net profit should beat baseline'
    );
  });
});

describe('AI Generated Model Normalizer & Auto-Layout (modelLayout.ts)', () => {
  it('sanitizes raw AI JSON and computes non-overlapping coordinates', () => {
    const raw = {
      name: '精品咖啡店早高峰',
      description: 'AI 生成示例',
      settings: { horizon: 240, timeUnit: 'min', seed: 99 },
      resources: [
        { id: 'r1', name: '咖啡师', capacity: 2, costPerHour: 60 },
      ],
      variables: [
        { name: 'unitRevenue', label: '单杯营收', initialValue: 32, unit: '¥', kind: 'parameter' },
        { name: 'totalRevenue', label: '总营收', initialValue: 0, unit: '¥', kind: 'accumulator' },
      ],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '顾客进店',
          config: {
            entityType: '顾客',
            arrivalDist: { type: 'exponential', mean: 2.5 },
          },
        },
        {
          id: 'p1',
          type: 'process',
          name: '制作咖啡',
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'r1', quantity: 1 }],
            delayDist: { type: 'triangular', min: 1.5, mode: 2.5, max: 4 },
          },
        },
        {
          id: 'v1',
          type: 'variable',
          name: '营收累加',
          config: {
            rules: [
              { variableName: 'totalRevenue', operator: 'formula', expression: 'totalRevenue + unitRevenue' },
            ],
          },
        },
        { id: 'out1', type: 'output', name: '取餐离店', config: { recordStats: true } },
      ],
      edges: [
        { sourceId: 'in1', sourcePort: 'out', targetId: 'p1' },
        { sourceId: 'p1', sourcePort: 'out', targetId: 'v1' },
        { sourceId: 'v1', sourcePort: 'out', targetId: 'out1' },
      ],
    };

    const normalized = normalizeGeneratedModel(raw);
    const errors = validateModel(normalized).filter((i) => i.severity === 'error');
    assert.equal(errors.length, 0, `Unexpected validation errors: ${JSON.stringify(errors)}`);

    const xs = normalized.nodes.map((n) => n.x);
    assert.ok(xs[0] < xs[1] && xs[1] < xs[2] && xs[2] < xs[3]);

    const snap = new DiscreteEventEngine(normalized).runToEnd();
    assert.ok(snap.disposedCount > 20);
    assert.equal(snap.variables.totalRevenue, snap.disposedCount * 32);
  });
});
