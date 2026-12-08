import test from 'node:test';
import assert from 'node:assert/strict';
import { clonePreset } from './presets.ts';
import {
  applyCandidateToModel,
  buildDefaultOptimizationConfig,
  evaluateGuardrails,
  evaluateModelMetrics,
  evaluateSafeExpression,
  runOptimizationSync,
  validateCustomFormula,
  type EvaluatedMetrics,
  type OptimizationConfig,
} from './optimizer.ts';

test('evaluateSafeExpression evaluates arithmetic precedence, parentheses, unary minus, and rejects invalid formulas', () => {
  const vars = {
    resourceCost: 3000,
    avgCycleTime: 25,
    avgWaitTime: 10,
    disposedCount: 100,
  };

  assert.equal(evaluateSafeExpression('resourceCost + 40 * avgCycleTime', vars), 4000);
  assert.equal(evaluateSafeExpression('(resourceCost - 500) / disposedCount', vars), 25);
  assert.equal(evaluateSafeExpression('-avgWaitTime + 15', vars), 5);

  assert.equal(validateCustomFormula('resourceCost + 25 * avgCycleTime'), null);
  assert.notEqual(validateCustomFormula('unknownMetric + 10'), null);
  assert.notEqual(validateCustomFormula('(resourceCost + 10'), null);
  assert.notEqual(validateCustomFormula('resourceCost; alert(1)'), null);
});

test('evaluateGuardrails enforces <=, >=, <, > constraints and computes violation gaps', () => {
  const metrics: EvaluatedMetrics = {
    avgCycleTime: 48,
    avgWaitTime: 18,
    resourceCost: 4500,
    unitCost: 45,
    disposedCount: 100,
    throughputPerHour: 12.5,
    maxSystemQueue: 12,
    avgUtilization: 78,
    maxUtilization: 92,
    wip: 6,
    totalCapacity: 4,
    variables: {},
  };

  const passRes = evaluateGuardrails(
    [
      { id: 'g1', enabled: true, metric: 'resourceCost', operator: '<=', threshold: 5000 },
      { id: 'g2', enabled: true, metric: 'disposedCount', operator: '>=', threshold: 95 },
      { id: 'g3', enabled: false, metric: 'avgWaitTime', operator: '<=', threshold: 5 },
    ],
    metrics
  );
  assert.equal(passRes.feasible, true);
  assert.equal(passRes.violations.length, 0);

  const failRes = evaluateGuardrails(
    [
      { id: 'g1', enabled: true, metric: 'resourceCost', operator: '<=', threshold: 4000 },
      { id: 'g2', enabled: true, metric: 'avgCycleTime', operator: '<', threshold: 48 },
    ],
    metrics
  );
  assert.equal(failRes.feasible, false);
  assert.equal(failRes.violations.length, 2);
  assert.ok(failRes.violationScore > 0);
});

test('Min Cycle Time optimization on Smart Factory respects resourceCost guardrail and improves over baseline', () => {
  const model = clonePreset('smart-factory');
  const config = buildDefaultOptimizationConfig(model);
  // Default budget guardrail is ~1.45x baseline cost; baseline cost = (2*140 + 1*180 + 1*85)*8 = 4360 -> cap ~6300
  config.objective = {
    mode: 'preset',
    metric: 'avgCycleTime',
    direction: 'minimize',
    customFormula: '',
  };
  config.maxEvaluations = 32;

  const res = runOptimizationSync(model, config);
  assert.ok(res.candidates.length >= 10);
  assert.ok(res.bestFeasible, 'Expected at least one feasible candidate');
  assert.ok(
    res.bestFeasible.metrics.avgCycleTime < res.baseline.metrics.avgCycleTime,
    `Expected optimized cycle time (${res.bestFeasible.metrics.avgCycleTime.toFixed(2)}) < baseline (${res.baseline.metrics.avgCycleTime.toFixed(2)})`
  );

  // Verify applying candidate reproduces exact metrics
  const applied = applyCandidateToModel(model, config.variables, res.bestFeasible.values);
  const reEvaluated = evaluateModelMetrics(applied, config.replications);
  assert.ok(
    Math.abs(reEvaluated.avgCycleTime - res.bestFeasible.metrics.avgCycleTime) < 1e-6,
    'Re-evaluating applied model must match candidate metrics exactly'
  );
  assert.equal(reEvaluated.resourceCost, res.bestFeasible.metrics.resourceCost);
});

test('Min Cost optimization under Cycle Time guardrail finds feasible low-cost configuration', () => {
  const model = clonePreset('smart-factory');
  const baseConfig = buildDefaultOptimizationConfig(model);
  const config: OptimizationConfig = {
    ...baseConfig,
    objective: {
      mode: 'preset',
      metric: 'resourceCost',
      direction: 'minimize',
      customFormula: '',
    },
    guardrails: [
      { id: 'gr-ct', enabled: true, metric: 'avgCycleTime', operator: '<=', threshold: 44 },
      { id: 'gr-tp', enabled: true, metric: 'disposedCount', operator: '>=', threshold: 104 },
    ],
    maxEvaluations: 36,
  };

  const res = runOptimizationSync(model, config);
  assert.ok(res.bestFeasible, 'Expected a feasible configuration meeting cycle time <= 44');
  assert.ok(res.bestFeasible.metrics.avgCycleTime <= 44);
  assert.ok(res.bestFeasible.metrics.disposedCount >= 104);

  // Confirm no other feasible candidate has strictly lower cost
  const feasibleCands = res.candidates.filter((c) => c.feasible);
  const minFeasibleCost = Math.min(...feasibleCands.map((c) => c.metrics.resourceCost));
  assert.equal(res.bestFeasible.metrics.resourceCost, minFeasibleCost);
});

test('Custom formula optimization on Bus Transit tunes dispatch interval and pickup capacity', () => {
  const model = clonePreset('bus-transit');
  const config = buildDefaultOptimizationConfig(model);
  config.objective = {
    mode: 'custom',
    metric: 'avgWaitTime',
    direction: 'minimize',
    customFormula: 'avgWaitTime * 2 + maxSystemQueue * 0.5',
  };
  config.guardrails = [
    { id: 'gr-pax', enabled: true, metric: 'disposedCount', operator: '>=', threshold: 280 },
  ];
  config.maxEvaluations = 28;

  const res = runOptimizationSync(model, config);
  assert.ok(res.bestFeasible, 'Bus transit optimizer should find feasible schedule');
  assert.ok(res.bestFeasible.metrics.disposedCount >= 280);
  assert.ok(
    res.bestFeasible.objectiveValue < res.baseline.objectiveValue,
    `Expected custom objective (${res.bestFeasible.objectiveValue.toFixed(2)}) < baseline (${res.baseline.objectiveValue.toFixed(2)})`
  );
});
