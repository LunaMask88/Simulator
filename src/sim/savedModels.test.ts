import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSavedModelRecord,
  isValidSavedModelId,
  mergeSavedModels,
  removeSavedModelFromList,
  sanitizeForStorage,
  upsertSavedModelInList,
} from './savedModels.ts';
import type { SimModel } from './types.ts';

function makeDummyModel(overrides: Partial<SimModel> = {}): SimModel {
  return {
    id: 'test-model-1',
    name: '测试产线模型',
    description: '用于保存单元测试',
    nodes: [
      {
        id: 'n1',
        type: 'input',
        name: '到达',
        x: 100,
        y: 100,
        config: {
          entityType: '订单',
          entityColor: '#2563EB',
          arrivalDist: { type: 'exponential', mean: 5, formula: undefined },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [],
        },
      },
      {
        id: 'n2',
        type: 'output',
        name: '完成',
        x: 300,
        y: 100,
        config: { recordStats: true },
      },
    ],
    edges: [{ id: 'e1', sourceId: 'n1', sourcePort: 'out', targetId: 'n2' }],
    resources: [
      {
        id: 'r1',
        name: '工位A',
        capacity: 2,
        costPerHour: 120,
        color: '#2563EB',
      },
    ],
    settings: {
      horizon: 480,
      seed: 1001,
      timeUnit: 'min',
      maxEvents: 50000,
    },
    ...overrides,
  };
}

test('sanitizeForStorage strips undefined recursively and preserves null', () => {
  const cleaned = sanitizeForStorage({
    a: 1,
    b: undefined,
    c: null,
    nested: { x: 'ok', y: undefined, arr: [1, undefined, 2] },
  });
  assert.equal('b' in cleaned, false);
  assert.equal(cleaned.c, null);
  assert.equal('y' in cleaned.nested, false);
  assert.deepEqual(cleaned.nested.arr, [1, 2]);
});

test('buildSavedModelRecord generates valid Firestore doc ID and counts', () => {
  const model = makeDummyModel();
  const record = buildSavedModelRecord({
    model,
    source: 'ai',
    name: '  AI 生成产线优化  ',
    description: '包含自定义参数',
  });

  assert.equal(isValidSavedModelId(record.id), true);
  assert.equal(record.name, 'AI 生成产线优化');
  assert.equal(record.source, 'ai');
  assert.equal(record.nodeCount, 2);
  assert.equal(record.edgeCount, 1);
  assert.equal(record.resourceCount, 1);
  assert.equal(record.model.name, 'AI 生成产线优化');
});

test('upsert, merge, and remove saved model list helpers work deterministically', () => {
  const base = makeDummyModel();
  const recA = buildSavedModelRecord({
    model: base,
    source: 'manual',
    name: '模型A',
    existingId: 'sm_test_a',
  });
  const recB = buildSavedModelRecord({
    model: base,
    source: 'ai',
    name: '模型B',
    existingId: 'sm_test_b',
  });

  let list = upsertSavedModelInList([], recA);
  list = upsertSavedModelInList(list, recB);
  assert.equal(list.length, 2);

  const cloudVersionA = {
    ...recA,
    name: '模型A (云端更新)',
    updatedAt: '2099-01-01T00:00:00.000Z',
  };
  const merged = mergeSavedModels(list, [cloudVersionA]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'sm_test_a');
  assert.equal(merged[0].syncedToCloud, true);
  assert.equal(merged[0].name, '模型A (云端更新)');

  const afterRemove = removeSavedModelFromList(merged, 'sm_test_a');
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, 'sm_test_b');
});

test('buildSavedModelRecord preserves day timeUnit and pinnedCharts', () => {
  const model = makeDummyModel({
    settings: { horizon: 7, seed: 42, timeUnit: 'day', maxEvents: 10000 },
    pinnedCharts: [
      {
        id: 'pc-1',
        title: 'WIP 监控',
        metric: {
          id: 'builtin:wip',
          label: '系统 WIP',
          source: 'builtin',
          key: 'wip',
          color: '#2563EB',
        },
        x: 120,
        y: 220,
        attachedNodeId: 'n1',
      },
    ],
  });
  const record = buildSavedModelRecord({
    model,
    source: 'manual',
    name: '七天模型',
  });
  assert.equal(record.model.settings.timeUnit, 'day');
  assert.equal(record.model.pinnedCharts?.length, 1);
  assert.equal(record.model.pinnedCharts?.[0].attachedNodeId, 'n1');
});

