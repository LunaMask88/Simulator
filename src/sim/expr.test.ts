import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEmpiricalText, summarizeDataFileForAI } from './dataImport.ts';
import { DiscreteEventEngine, validateModel } from './engine.ts';
import { evaluateSafeFormula, extractReferencedIdentifiers, validateSafeFormula } from './expr.ts';
import { buildModelHtmlDocument } from './exportHtml.ts';
import { evaluateMetricAtPoint, formatChartAxisValue } from './liveMetrics.ts';
import {
  normalizeGeneratedModel,
  normalizeModifiedModelPreservingLayout,
} from './modelLayout.ts';
import {
  applyCandidateToModel,
  buildDefaultOptimizationConfig,
  getVariableDomainValues,
  isDecisionVarInteger,
  listAvailableVariables,
  runOptimizationSync,
} from './optimizer.ts';
import { sampleDistribution, SeededRandom } from './prng.ts';
import type { LiveMetricSeries, SimModel } from './types.ts';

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

  it('supports logical, modulo, ternary, boolean literals, math and deterministic RNG functions', () => {
    const ctx = { wip: 6, clock: 25, 'attr.vip': 1 };
    assert.equal(evaluateSafeFormula('clock % 10', ctx), 5);
    assert.equal(evaluateSafeFormula('wip >= 5 && attr.vip == 1', ctx), 1);
    assert.equal(evaluateSafeFormula('!(wip > 10) || false', ctx), 1);
    assert.equal(evaluateSafeFormula('true && attr.vip ? 42 : 0', ctx), 42);
    assert.equal(evaluateSafeFormula('sqrt(16) + pow(2, 3) + Math.max(1, 5)', ctx), 17);

    const rngA = new SeededRandom(123);
    const rngB = new SeededRandom(123);
    const drawA = evaluateSafeFormula('uniform(2, 5)', ctx, { rng: rngA });
    const drawB = evaluateSafeFormula('uniform(2, 5)', ctx, { rng: rngB });
    assert.equal(drawA, drawB);
    assert.ok(drawA >= 2 && drawA <= 5);

    const idents = extractReferencedIdentifiers('totalCost + max(unitFee, 5) + attr.priority');
    assert.deepEqual(idents.sort(), ['attr.priority', 'totalCost', 'unitFee'].sort());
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

describe('Empirical Data Importer (dataImport.ts)', () => {
  it('parses multi-column CSV, timestamps, JSON arrays and builds AI file summaries', () => {
    const csv = `orderId,serviceMin,arrivalTime\n101,3.2,08:00:00\n102,4.8,08:02:30\n103,2.5,08:06:00`;
    const serviceCol = parseEmpiricalText(csv, { columnIndex: 1 });
    assert.deepEqual(serviceCol.values, [3.2, 4.8, 2.5]);
    assert.equal(serviceCol.columns.length, 3);
    assert.ok(serviceCol.summary && Math.abs(serviceCol.summary.mean - 3.5) < 1e-6);

    const tsCol = parseEmpiricalText(csv, { columnIndex: 2 });
    assert.equal(tsCol.isTimestampLike, true);
    assert.deepEqual(tsCol.values, [2.5, 3.5]);

    const jsonArr = parseEmpiricalText('[1.5, 2.5, 3.5]');
    assert.deepEqual(jsonArr.values, [1.5, 2.5, 3.5]);

    const aiSummary = summarizeDataFileForAI('ops.csv', csv);
    assert.equal(aiSummary.kind, 'tabular-data');
    assert.deepEqual(aiSummary.columnNames, ['orderId', 'serviceMin', 'arrivalTime']);
    assert.ok(aiSummary.summary.includes('serviceMin'));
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

  it('validates sequential Custom scope and runs empirical trace replay + Decide formula routing', () => {
    const model: SimModel = {
      id: 'empirical-formula-suite',
      name: '实测与公式全模块测试',
      description: '测试实测回放、自定义公式分流与顺序作用域',
      settings: { horizon: 60, timeUnit: 'min', seed: 11, maxEvents: 5000 },
      resources: [
        { id: 'r1', name: '检测台', capacity: 2, costPerHour: 50, color: '#2563EB' },
      ],
      variables: [],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '实测到达',
          x: 60,
          y: 120,
          config: {
            entityType: '工单',
            entityColor: '#2563EB',
            arrivalDist: {
              type: 'empirical',
              empirical: { mode: 'sequence-loop', values: [4, 6] },
            },
            batchSize: 1,
            maxArrivals: 6,
            firstCreation: 0,
            initialAttributes: [
              { id: 'ia1', key: 'priority', valueType: 'formula', expression: 'if(arrivals % 2 == 0, 2, 1)' },
            ],
          },
        },
        {
          id: 'c1',
          type: 'custom',
          name: '顺序作用域函数',
          x: 260,
          y: 120,
          config: {
            functionName: 'seqScope',
            description: '语句2引用语句1新建的属性与变量',
            statements: [
              { id: 's1', targetType: 'attribute', targetKey: 'tier', expression: 'attr.priority * 10' },
              { id: 's2', targetType: 'variable', targetKey: 'tierSum', expression: 'attr.tier + arrivals' },
            ],
            delayExpression: 'attr.tier > 15 ? 0.5 : 0.2',
          },
        },
        {
          id: 'p1',
          type: 'process',
          name: '公式处理工位',
          x: 460,
          y: 120,
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'r1', quantity: 1 }],
            queueDiscipline: 'fifo',
            priorityAttribute: 'priority',
            delaySource: 'distribution',
            delayDist: { type: 'formula', formula: '1.5 + attr.priority * 0.5' },
            delayAttribute: '',
          },
        },
        {
          id: 'd1',
          type: 'decide',
          name: '实测分流',
          x: 660,
          y: 120,
          config: {
            mode: 'empirical',
            probability: 50,
            attributeKey: 'priority',
            comparator: '>=',
            compareValue: 2,
            empiricalData: { mode: 'sequence-loop', values: [1, 0] },
          },
        },
        { id: 'out-true', type: 'output', name: '通道A', x: 860, y: 60, config: { recordStats: true } },
        { id: 'out-false', type: 'output', name: '通道B', x: 860, y: 180, config: { recordStats: true } },
      ],
      edges: [
        { id: 'e1', sourceId: 'in1', sourcePort: 'out', targetId: 'c1' },
        { id: 'e2', sourceId: 'c1', sourcePort: 'out', targetId: 'p1' },
        { id: 'e3', sourceId: 'p1', sourcePort: 'out', targetId: 'd1' },
        { id: 'e4', sourceId: 'd1', sourcePort: 'true', targetId: 'out-true' },
        { id: 'e5', sourceId: 'd1', sourcePort: 'false', targetId: 'out-false' },
      ],
    };

    const errs = validateModel(model).filter((i) => i.severity === 'error');
    assert.equal(errs.length, 0, `Unexpected validation errors: ${JSON.stringify(errs)}`);

    const snap = new DiscreteEventEngine(model).runToEnd();
    assert.equal(snap.disposedCount, 6);
    assert.equal(snap.nodeStats['d1'].trueCount, 3);
    assert.equal(snap.nodeStats['d1'].falseCount, 3);
  });

  it('supports day timeUnit, records global variables in timeSeries, and evaluates custom live metric formulas', () => {
    const model: SimModel = {
      id: 'day-unit-test',
      name: '七天仓储日度仿真',
      description: '验证 day 时间单位与自定义实时曲线指标',
      settings: { horizon: 7, timeUnit: 'day', seed: 77, maxEvents: 10000 },
      resources: [
        { id: 'r1', name: '分拣线', capacity: 1, costPerHour: 100, color: '#2563EB' },
      ],
      variables: [
        { id: 'v1', name: 'totalRevenue', label: '累计营收', initialValue: 0, unit: '¥', kind: 'accumulator' },
      ],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '每日订单',
          x: 50,
          y: 100,
          config: {
            entityType: '订单',
            entityColor: '#2563EB',
            arrivalDist: { type: 'constant', value: 0.5 },
            batchSize: 1,
            maxArrivals: 14,
            firstCreation: 0,
            initialAttributes: [
              { id: 'ia1', key: 'weight', valueType: 'number', value: 5 },
            ],
          },
        },
        {
          id: 'c1',
          type: 'custom',
          name: '日营收核算',
          x: 250,
          y: 100,
          config: {
            functionName: 'calcRev',
            description: '使用已声明属性 weight（裸名）累加营收',
            delayExpression: '',
            statements: [
              {
                id: 's1',
                targetType: 'variable',
                targetKey: 'totalRevenue',
                expression: 'totalRevenue + weight * 10',
              },
            ],
          },
        },
        {
          id: 'p1',
          type: 'process',
          name: '分拣作业',
          x: 450,
          y: 100,
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'r1', quantity: 1 }],
            queueDiscipline: 'fifo',
            priorityAttribute: 'priority',
            delaySource: 'distribution',
            delayDist: { type: 'constant', value: 0.25 },
            delayAttribute: '',
          },
        },
        { id: 'out1', type: 'output', name: '完成出库', config: { recordStats: true }, x: 650, y: 100 },
      ],
      edges: [
        { id: 'e1', sourceId: 'in1', sourcePort: 'out', targetId: 'c1' },
        { id: 'e2', sourceId: 'c1', sourcePort: 'out', targetId: 'p1' },
        { id: 'e3', sourceId: 'p1', sourcePort: 'out', targetId: 'out1' },
      ],
    };

    const errs = validateModel(model).filter((i) => i.severity === 'error');
    assert.equal(errs.length, 0, `Expected no errors for declared bare attr + day unit: ${JSON.stringify(errs)}`);

    const snap = new DiscreteEventEngine(model).runToEnd();
    assert.equal(snap.horizon, 7);
    assert.equal(snap.disposedCount, 14);
    assert.equal(snap.variables.totalRevenue, 14 * 50);
    assert.ok(snap.timeSeries.length >= 10);

    const lastPt = snap.timeSeries[snap.timeSeries.length - 1];
    assert.equal(lastPt.variables?.totalRevenue, 700);

    const formulaMetric: LiveMetricSeries = {
      id: 'formula:net',
      label: '营收加在制',
      source: 'formula',
      key: 'totalRevenue + wip * 10',
      color: '#059669',
    };
    assert.equal(evaluateMetricAtPoint(formulaMetric, lastPt), 700);

    // Position preservation test for AI chat edits
    const modified = normalizeModifiedModelPreservingLayout(
      {
        ...model,
        settings: { horizon: 10, seed: 77, timeUnit: 'day' },
      },
      model
    );
    assert.equal(modified.id, model.id);
    assert.equal(modified.settings.timeUnit, 'day');
    assert.equal(modified.nodes[0].x, 50);
    assert.equal(modified.nodes[0].y, 100);
  });
});

describe('Parameter NumberType (integer vs decimal) across Engine, Distributions & Optimizer', () => {
  it('enforces integer sampling in sampleDistribution when numberType === "integer"', () => {
    const rngInt = new SeededRandom(42);
    for (let i = 0; i < 20; i++) {
      const val = sampleDistribution(
        { type: 'uniform', min: 1.2, max: 5.8, numberType: 'integer' },
        rngInt
      );
      assert.equal(Number.isInteger(val), true, `Expected integer, got ${val}`);
      assert.ok(val >= 1 && val <= 6);
    }

    const rngDec = new SeededRandom(42);
    const decValues = Array.from({ length: 10 }, () =>
      sampleDistribution({ type: 'uniform', min: 1.2, max: 5.8, numberType: 'decimal' }, rngDec)
    );
    assert.ok(
      decValues.some((v) => !Number.isInteger(v)),
      'Expected decimal samples to retain fractional part'
    );
  });

  it('rounds global variables, input attributes, assign rules, and custom statements marked as integer', () => {
    const model: SimModel = {
      id: 'int-dec-engine',
      name: '整数与小数属性验证',
      description: '验证各模块 integer / decimal 数值属性',
      settings: { horizon: 20, timeUnit: 'min', seed: 7, maxEvents: 5000 },
      resources: [{ id: 'r1', name: '窗口', capacity: 1, costPerHour: 30, color: '#2563EB' }],
      variables: [
        {
          id: 'gv-int',
          name: 'intCounter',
          label: '整数计数器',
          initialValue: 2.7,
          unit: '件',
          kind: 'accumulator',
          numberType: 'integer',
        },
        {
          id: 'gv-dec',
          name: 'decRatio',
          label: '小数系数',
          initialValue: 1.35,
          unit: '',
          kind: 'parameter',
          numberType: 'decimal',
        },
      ],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '到达',
          x: 60,
          y: 120,
          config: {
            entityType: '工单',
            entityColor: '#2563EB',
            arrivalDist: { type: 'constant', value: 4 },
            batchSize: 1,
            maxArrivals: 3,
            firstCreation: 0,
            initialAttributes: [
              { id: 'a1', key: 'lots', valueType: 'number', value: 3.6, numberType: 'integer' },
              {
                id: 'a2',
                key: 'weight',
                valueType: 'formula',
                expression: '1.25 + decRatio',
                numberType: 'decimal',
              },
            ],
          },
        },
        {
          id: 'as1',
          type: 'assign',
          name: '属性赋值',
          x: 240,
          y: 120,
          config: {
            assignments: [
              {
                id: 'asg1',
                target: 'attribute',
                key: 'lots',
                operator: 'add',
                valueType: 'number',
                value: 1.4,
                numberType: 'integer',
              },
              {
                id: 'asg2',
                target: 'attribute',
                key: 'score',
                operator: 'formula',
                valueType: 'number',
                value: 0,
                expression: 'attr.lots * decRatio',
                numberType: 'integer',
              },
            ],
          },
        },
        {
          id: 'c1',
          type: 'custom',
          name: '自定义函数',
          x: 420,
          y: 120,
          config: {
            functionName: 'tally',
            description: '',
            delayExpression: '',
            statements: [
              {
                id: 'st1',
                targetType: 'variable',
                targetKey: 'intCounter',
                expression: 'intCounter + 1.49',
                numberType: 'integer',
              },
              {
                id: 'st2',
                targetType: 'attribute',
                targetKey: 'finalScore',
                expression: 'attr.score + 0.5',
                numberType: 'decimal',
              },
            ],
          },
        },
        { id: 'out1', type: 'output', name: '离开', x: 600, y: 120, config: { recordStats: true } },
      ],
      edges: [
        { id: 'e1', sourceId: 'in1', sourcePort: 'out', targetId: 'as1' },
        { id: 'e2', sourceId: 'as1', sourcePort: 'out', targetId: 'c1' },
        { id: 'e3', sourceId: 'c1', sourcePort: 'out', targetId: 'out1' },
      ],
    };

    const snap = new DiscreteEventEngine(model).runToEnd();
    assert.equal(snap.disposedCount, 3);
    // initial 2.7 -> rounded to 3, then 3 times +1.49 -> round(4.49)=4, round(5.49)=5, round(6.49)=6
    assert.equal(snap.variables.intCounter, 6);
    assert.equal(snap.variables.decRatio, 1.35);

    const normalized = normalizeGeneratedModel(model);
    assert.equal(normalized.variables?.[0]?.numberType, 'integer');
    assert.equal(normalized.variables?.[1]?.numberType, 'decimal');
  });

  it('respects numberType integer vs decimal in Optimizer domain values and candidate application', () => {
    const model: SimModel = {
      id: 'opt-int-dec',
      name: '优化器整数小数参数',
      description: '测试优化器决策变量数值属性',
      settings: { horizon: 40, timeUnit: 'min', seed: 1, maxEvents: 5000 },
      resources: [{ id: 'r1', name: '柜台', capacity: 2, costPerHour: 50, color: '#2563EB' }],
      variables: [
        {
          id: 'gv-batch',
          name: 'packUnits',
          label: '包装件数',
          initialValue: 3,
          unit: '件',
          kind: 'parameter',
          numberType: 'integer',
        },
        {
          id: 'gv-price',
          name: 'unitPrice',
          label: '单件售价',
          initialValue: 12.5,
          unit: '¥',
          kind: 'parameter',
          numberType: 'decimal',
        },
      ],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '到达',
          x: 60,
          y: 120,
          config: {
            entityType: '订单',
            entityColor: '#2563EB',
            arrivalDist: { type: 'constant', value: 4 },
            batchSize: 1,
            maxArrivals: 8,
            firstCreation: 0,
            initialAttributes: [],
          },
        },
        {
          id: 'p1',
          type: 'process',
          name: '处理',
          x: 260,
          y: 120,
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'r1', quantity: 1 }],
            queueDiscipline: 'fifo',
            priorityAttribute: 'priority',
            delaySource: 'distribution',
            delayDist: { type: 'constant', value: 3 },
            delayAttribute: '',
          },
        },
        { id: 'out1', type: 'output', name: '离开', x: 460, y: 120, config: { recordStats: true } },
      ],
      edges: [
        { id: 'e1', sourceId: 'in1', sourcePort: 'out', targetId: 'p1' },
        { id: 'e2', sourceId: 'p1', sourcePort: 'out', targetId: 'out1' },
      ],
    };

    const available = listAvailableVariables(model);
    const intOpt = available.find((o) => o.targetId === 'gv-batch');
    const decOpt = available.find((o) => o.targetId === 'gv-price');
    const capOpt = available.find((o) => o.kind === 'resource_capacity');

    assert.equal(intOpt?.numberType, 'integer');
    assert.equal(decOpt?.numberType, 'decimal');
    assert.equal(capOpt?.integerLocked, true);
    assert.equal(isDecisionVarInteger(intOpt!), true);
    assert.equal(isDecisionVarInteger(decOpt!), false);

    const intDomain = getVariableDomainValues({
      id: 'd1',
      label: '包装件数',
      kind: 'global_variable',
      targetId: 'gv-batch',
      currentValue: 3,
      unit: '件',
      min: 1.4,
      max: 4.6,
      step: 0.7,
      enabled: true,
      numberType: 'integer',
    });
    assert.ok(intDomain.every((x) => Number.isInteger(x)));

    const decDomain = getVariableDomainValues({
      id: 'd2',
      label: '单件售价',
      kind: 'global_variable',
      targetId: 'gv-price',
      currentValue: 12.5,
      unit: '¥',
      min: 10.5,
      max: 12.0,
      step: 0.5,
      enabled: true,
      numberType: 'decimal',
    });
    assert.deepEqual(decDomain, [10.5, 11, 11.5, 12]);

    const applied = applyCandidateToModel(
      model,
      [
        {
          id: 'd1',
          label: '包装件数',
          kind: 'global_variable',
          targetId: 'gv-batch',
          currentValue: 3,
          unit: '件',
          min: 1,
          max: 5,
          step: 1,
          enabled: true,
          numberType: 'integer',
        },
      ],
      { d1: 4.8 }
    );
    assert.equal(applied.variables?.find((v) => v.id === 'gv-batch')?.initialValue, 5);
  });
});

describe('Empirical Data Across Modules, Entity Records, Axis Formats & HTML Export', () => {
  it('supports empirical trace data in Input attributes, Assign, Batch, Variable, Custom statements/delay and captures EntityRecords', () => {
    const model: SimModel = {
      id: 'all-empirical-entity-records',
      name: '全模块实测导入与实体输出验证',
      description: '验证 Input/Assign/Variable/Custom 实测导入与逐实体明细表',
      settings: { horizon: 30, timeUnit: 'min', seed: 15, maxEvents: 5000 },
      resources: [
        { id: 'r1', name: '工作站', capacity: 1, costPerHour: 60, color: '#2563EB' },
      ],
      variables: [
        {
          id: 'v-score',
          name: 'scoreAcc',
          label: '累计得分',
          initialValue: 0,
          unit: '分',
          kind: 'accumulator',
          numberType: 'decimal',
        },
      ],
      nodes: [
        {
          id: 'in1',
          type: 'input',
          name: '实测订单到达',
          x: 40,
          y: 120,
          config: {
            entityType: '订单',
            entityColor: '#2563EB',
            arrivalDist: {
              type: 'empirical',
              empirical: { mode: 'sequence-loop', values: [3, 5] },
            },
            batchSize: 1,
            maxArrivals: 4,
            firstCreation: 0,
            initialAttributes: [
              {
                id: 'ia1',
                key: 'priority',
                valueType: 'empirical',
                value: 1,
                numberType: 'integer',
                empirical: { mode: 'sequence-loop', values: [10, 20, 30, 40] },
              },
            ],
          },
        },
        {
          id: 'as1',
          type: 'assign',
          name: '实测属性赋值',
          x: 240,
          y: 120,
          config: {
            assignments: [
              {
                id: 'ar1',
                target: 'attribute',
                key: 'grade',
                operator: 'empirical',
                valueType: 'number',
                value: 0,
                empirical: { mode: 'sequence-loop', values: [1.5, 2.5] },
              },
            ],
          },
        },
        {
          id: 'p1',
          type: 'process',
          name: '工站加工',
          x: 440,
          y: 120,
          config: {
            action: 'seize-delay-release',
            resources: [{ resourceId: 'r1', quantity: 1 }],
            queueDiscipline: 'fifo',
            priorityAttribute: 'priority',
            delaySource: 'distribution',
            delayDist: { type: 'constant', value: 2 },
            delayAttribute: '',
          },
        },
        {
          id: 'v1',
          type: 'variable',
          name: '实测变量累加',
          x: 640,
          y: 120,
          config: {
            rules: [
              {
                id: 'vr1',
                variableName: 'scoreAcc',
                operator: 'empirical',
                value: 0,
                empirical: { mode: 'sequence-loop', values: [5, 10] },
              },
            ],
          },
        },
        {
          id: 'c1',
          type: 'custom',
          name: '实测函数与延时',
          x: 840,
          y: 120,
          config: {
            functionName: 'empCustom',
            description: '语句和延时均用实测序列',
            statements: [
              {
                id: 'cs1',
                targetType: 'attribute',
                targetKey: 'customVal',
                mode: 'empirical',
                expression: '',
                empirical: { mode: 'sequence-loop', values: [100, 200] },
              },
            ],
            delayMode: 'empirical',
            delayExpression: '',
            delayEmpirical: { mode: 'sequence-loop', values: [1, 2] },
          },
        },
        {
          id: 'out1',
          type: 'output',
          name: '交付出口',
          x: 1040,
          y: 120,
          config: { recordStats: true },
        },
      ],
      edges: [
        { id: 'e1', sourceId: 'in1', sourcePort: 'out', targetId: 'as1' },
        { id: 'e2', sourceId: 'as1', sourcePort: 'out', targetId: 'p1' },
        { id: 'e3', sourceId: 'p1', sourcePort: 'out', targetId: 'v1' },
        { id: 'e4', sourceId: 'v1', sourcePort: 'out', targetId: 'c1' },
        { id: 'e5', sourceId: 'c1', sourcePort: 'out', targetId: 'out1' },
      ],
    };

    const issues = validateModel(model).filter((i) => i.severity === 'error');
    assert.equal(issues.length, 0, `Expected 0 errors, got: ${JSON.stringify(issues)}`);

    const snap = new DiscreteEventEngine(model).runToEnd();
    assert.equal(snap.disposedCount, 4);
    assert.equal(snap.variables.scoreAcc, 10);
    assert.equal(snap.entityRecords.length, 4);

    const first = snap.entityRecords[0];
    assert.equal(first.status, 'disposed');
    assert.equal(first.attributes.priority, 10);
    assert.equal(first.attributes.grade, 1.5);
    assert.equal(first.attributes.customVal, 100);
    assert.equal(first.outputNodeName, '交付出口');
    assert.ok(first.serviceTime >= 3);

    const second = snap.entityRecords[1];
    assert.equal(second.attributes.priority, 20);
    assert.equal(second.attributes.grade, 2.5);
    assert.equal(second.attributes.customVal, 200);

    const skippedSnap = new DiscreteEventEngine(model, { skipEntityRecords: true }).runToEnd();
    assert.equal(skippedSnap.entityRecords.length, 0);
    assert.equal(skippedSnap.disposedCount, 4);

    const html = buildModelHtmlDocument(model, snap);
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes(model.name));
    assert.ok(html.includes('交付出口'));
    assert.ok(html.includes('flowsim-archive-json'));
  });

  it('formats chart X/Y axis values across integer, decimal, percent, currency, and clock formats', () => {
    assert.equal(formatChartAxisValue(12.6, 'integer', { unit: '件' }), '13件');
    assert.equal(formatChartAxisValue(3.456, 'decimal1'), '3.5');
    assert.equal(formatChartAxisValue(3.456, 'decimal2', { unit: 's' }), '3.46s');
    assert.equal(
      formatChartAxisValue(0.75, 'percent', { maxAxisVal: 1 }),
      '75%'
    );
    assert.equal(formatChartAxisValue(120, 'currency'), '¥120.0');
    assert.equal(formatChartAxisValue(90, 'clock', { timeUnit: 'min' }), '01:30');
    assert.equal(formatChartAxisValue(1.5, 'clock', { timeUnit: 'day' }), 'D1 12h');
  });
});



