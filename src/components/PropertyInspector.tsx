import { useMemo, useState } from 'react';
import { AlertTriangle, BookmarkPlus, Check, Code2, Plus, Sigma, Trash2, Unlink } from 'lucide-react';
import { DistributionEditor } from './DistributionEditor';
import { EmpiricalDataEditor } from './EmpiricalDataEditor';
import {
  evaluateSafeFormula,
  extractReferencedIdentifiers,
  validateSafeFormula,
} from '../sim/expr';
import type {
  AssignNode,
  AssignmentRule,
  AttributeInit,
  BatchNode,
  CustomModuleTemplate,
  CustomNode,
  CustomStatement,
  DecideComparator,
  DecideNode,
  DisbatchNode,
  GlobalVariableDef,
  HoldMode,
  HoldNode,
  InputNode,
  ModelValidationIssue,
  NumberType,
  OutputNode,
  PickupNode,
  ProcessAction,
  ProcessNode,
  QueueDiscipline,
  ResourceDef,
  SimEdge,
  SimNode,
  SimSettings,
  SimSnapshot,
  VariableNode,
  VariableRule,
} from '../sim/types';

interface PropertyInspectorProps {
  selectedNode: SimNode | null;
  selectedEdge: SimEdge | null;
  allNodes: SimNode[];
  resources: ResourceDef[];
  variables?: GlobalVariableDef[];
  settings: SimSettings;
  snapshot: SimSnapshot;
  validationIssues: ModelValidationIssue[];
  onUpdateNode: (node: SimNode) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onUpdateSettings: (next: SimSettings) => void;
  onUpdateVariables?: (next: GlobalVariableDef[]) => void;
  onSaveCustomTemplate?: (tpl: CustomModuleTemplate) => void;
  onOpenEntityRecords?: () => void;
}

const ENTITY_COLORS = [
  '#2563EB',
  '#059669',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#0891B2',
];

export function PropertyInspector({
  selectedNode,
  selectedEdge,
  allNodes,
  resources,
  variables = [],
  settings,
  snapshot,
  validationIssues,
  onUpdateNode,
  onDeleteNode,
  onDeleteEdge,
  onUpdateSettings,
  onUpdateVariables,
  onSaveCustomTemplate,
  onOpenEntityRecords,
}: PropertyInspectorProps) {
  if (selectedEdge) {
    const src = allNodes.find((n) => n.id === selectedEdge.sourceId);
    const dst = allNodes.find((n) => n.id === selectedEdge.targetId);
    return (
      <aside className="w-[336px] shrink-0 bg-white border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">连线属性</h2>
          <span className="text-xs font-mono text-slate-400">EDGE</span>
        </div>
        <div className="p-4 space-y-4 flex-1 overflow-y-auto">
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">源模块</span>
              <span className="font-medium text-slate-900">
                {src?.name ?? selectedEdge.sourceId}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">输出端口</span>
              <span className="font-mono text-slate-800">{selectedEdge.sourcePort}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">目标模块</span>
              <span className="font-medium text-slate-900">
                {dst?.name ?? selectedEdge.targetId}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDeleteEdge(selectedEdge.id)}
            className="w-full h-9 px-3 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>断开此连线</span>
          </button>
        </div>
      </aside>
    );
  }

  if (!selectedNode) {
    return (
      <aside className="w-[336px] shrink-0 bg-white border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">仿真全局设置</h2>
          <span className="text-xs font-mono text-slate-400">MODEL</span>
        </div>

        <div className="p-4 space-y-5 flex-1 overflow-y-auto">
          <div className="space-y-3">
            <div>
              <label
                htmlFor="sim-horizon"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                仿真时长 (Horizon)
              </label>
              <div className="flex gap-2">
                <input
                  id="sim-horizon"
                  type="number"
                  min={1}
                  max={100000}
                  step={
                    settings.timeUnit === 'day'
                      ? 1
                      : settings.timeUnit === 'hr'
                      ? 2
                      : 30
                  }
                  value={settings.horizon}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      horizon: Math.max(1, Number(e.target.value) || 480),
                    })
                  }
                  className="flex-1 h-8 px-2.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                <select
                  aria-label="时间单位"
                  value={settings.timeUnit}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      timeUnit: e.target.value as SimSettings['timeUnit'],
                    })
                  }
                  className="w-20 h-8 px-2 text-xs font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  <option value="sec">sec</option>
                  <option value="min">min</option>
                  <option value="hr">hr</option>
                  <option value="day">day</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="sim-seed"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                随机数种子 (Random Seed)
              </label>
              <input
                id="sim-seed"
                type="number"
                min={1}
                step={1}
                value={settings.seed}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    seed: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                  })
                }
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                相同种子可完全复现随机到达与处理采样序列。
              </p>
            </div>
          </div>

          {/* Model Validation Issues */}
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-800">模型校验</h3>
              {onUpdateVariables && (() => {
                const missingNames = Array.from(
                  new Set(
                    validationIssues
                      .map((iss) => iss.message.match(/未知变量:\s*"([A-Za-z_][A-Za-z0-9_]*)"/)?.[1])
                      .filter((name): name is string => Boolean(name && !name.startsWith('attr.') && !name.startsWith('attr_')))
                  )
                ).filter((name) => !variables.some((v) => v.name === name));
                if (missingNames.length === 0) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      const additions: GlobalVariableDef[] = missingNames.map((name, idx) => ({
                        id: `gv-${Date.now()}-${idx}`,
                        name,
                        label: name,
                        initialValue: /price|cost|fee|rate|unit|budget|limit/i.test(name) ? 30 : 0,
                        unit: '',
                        kind: /price|cost|fee|rate|unit|budget|limit/i.test(name) ? 'parameter' : 'accumulator',
                      }));
                      onUpdateVariables([...variables, ...additions]);
                    }}
                    className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    + 一键注册未知变量 ({missingNames.length})
                  </button>
                );
              })()}
            </div>
            {validationIssues.length === 0 ? (
              <p className="text-xs text-emerald-700">
                拓扑结构与资源绑定完整，可直接运行仿真。
              </p>
            ) : (
              <ul className="space-y-1.5">
                {validationIssues.map((iss, idx) => (
                  <li
                    key={idx}
                    className={`text-xs flex items-start gap-1.5 ${
                      iss.severity === 'error'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{iss.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Global Variables Manager */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Sigma className="w-3.5 h-3.5 text-sky-600" />
                <span>模型全局变量 (Variables)</span>
              </h3>
              {onUpdateVariables && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = variables.length + 1;
                    const newVar: GlobalVariableDef = {
                      id: `gv-${Date.now()}-${idx}`,
                      name: `var${idx}`,
                      label: `业务指标 ${idx}`,
                      initialValue: 0,
                      unit: '¥',
                      kind: 'accumulator',
                    };
                    onUpdateVariables([...variables, newVar]);
                  }}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新增变量</span>
                </button>
              )}
            </div>

            {variables.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                暂无全局变量。可定义成本、单价、收益或罚金参数，供 Variable / Custom 模块读写并在优化器中作为指标或决策变量。
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                {variables.map((v, idx) => {
                  const liveVal = snapshot.variables?.[v.name] ?? v.initialValue;
                  const numType: NumberType =
                    v.numberType === 'integer' ? 'integer' : 'decimal';
                  const patchVar = (patch: Partial<GlobalVariableDef>) => {
                    if (!onUpdateVariables) return;
                    const next = [...variables];
                    next[idx] = { ...v, ...patch };
                    onUpdateVariables(next);
                  };
                  return (
                    <div
                      key={v.id}
                      className="p-2 rounded border border-slate-200 bg-slate-50/70 space-y-1.5"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          aria-label={`变量标识 ${idx + 1}`}
                          value={v.name}
                          onChange={(e) =>
                            patchVar({
                              name: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                            })
                          }
                          placeholder="变量名"
                          className="w-[116px] shrink-0 h-6 px-1.5 text-[11px] font-mono bg-white border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          aria-label={`变量说明 ${idx + 1}`}
                          value={v.label}
                          onChange={(e) => patchVar({ label: e.target.value })}
                          placeholder="中文说明"
                          className="flex-1 min-w-0 h-6 px-1.5 text-[11px] bg-white border border-slate-200 rounded"
                        />
                        {onUpdateVariables && (
                          <button
                            type="button"
                            aria-label={`删除全局变量 ${v.name}`}
                            onClick={() =>
                              onUpdateVariables(
                                variables.filter((item) => item.id !== v.id)
                              )
                            }
                            className="p-0.5 shrink-0 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`变量类型 ${v.name}`}
                          value={v.kind}
                          onChange={(e) =>
                            patchVar({
                              kind: e.target.value as GlobalVariableDef['kind'],
                            })
                          }
                          className="h-6 px-1 text-[10px] bg-white border border-slate-200 rounded"
                        >
                          <option value="parameter">参数 (可优化)</option>
                          <option value="accumulator">累计指标</option>
                        </select>
                        <select
                          aria-label={`数值属性 ${v.name}`}
                          value={numType}
                          onChange={(e) => {
                            const nextType = e.target.value as NumberType;
                            patchVar({
                              numberType: nextType,
                              initialValue:
                                nextType === 'integer'
                                  ? Math.round(v.initialValue)
                                  : v.initialValue,
                            });
                          }}
                          className="h-6 px-1 text-[10px] bg-white border border-slate-200 rounded cursor-pointer"
                        >
                          <option value="decimal">小数</option>
                          <option value="integer">整数</option>
                        </select>
                        <input
                          type="number"
                          aria-label={`变量初值 ${v.name}`}
                          step={numType === 'integer' ? 1 : 'any'}
                          value={v.initialValue}
                          onChange={(e) => {
                            const raw = Number(e.target.value) || 0;
                            patchVar({
                              initialValue:
                                numType === 'integer' ? Math.round(raw) : raw,
                            });
                          }}
                          className="w-14 h-6 px-1.5 text-[11px] font-mono tabular-nums bg-white border border-slate-200 rounded"
                        />
                        <input
                          type="text"
                          aria-label={`变量单位 ${v.name}`}
                          value={v.unit}
                          onChange={(e) => patchVar({ unit: e.target.value })}
                          placeholder="单位"
                          className="w-9 h-6 px-1 text-[10px] font-mono bg-white border border-slate-200 rounded"
                        />
                        <span className="ml-auto text-[11px] font-mono tabular-nums text-sky-700 font-semibold whitespace-nowrap">
                          =
                          {Number.isFinite(liveVal)
                            ? numType === 'integer'
                              ? String(Math.round(liveVal))
                              : Math.abs(liveVal) >= 100
                              ? liveVal.toFixed(0)
                              : liveVal.toFixed(1)
                            : '0'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live Active Entities Peek */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                系统内活跃实体 (WIP)
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {snapshot.activeEntities.length} 个
              </span>
            </div>
            {snapshot.activeEntities.length === 0 ? (
              <p className="text-xs text-slate-400">
                点击画布中任意模块可编辑参数；运行仿真后此处实时显示在制实体的属性状态。
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {snapshot.activeEntities.slice(0, 12).map((ent) => {
                  const nodeName =
                    allNodes.find((n) => n.id === ent.currentNodeId)?.name ?? '流转中';
                  const attrEntries = Object.entries(ent.attributes);
                  return (
                    <div
                      key={ent.id}
                      className="p-2 rounded border border-slate-200 bg-slate-50/70 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-slate-800 flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full inline-block"
                            style={{ backgroundColor: ent.color }}
                          />
                          #{ent.id} {ent.entityType}
                        </span>
                        <span className="text-slate-500 truncate max-w-[110px]">
                          {nodeName}
                        </span>
                      </div>
                      {attrEntries.length > 0 && (
                        <div className="font-mono text-[10px] text-slate-600 flex flex-wrap gap-x-2.5 gap-y-0.5">
                          {attrEntries.map(([k, v]) => (
                            <span key={k}>
                              {k}={String(v)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  }

  const { knownFormulaVars, formulaSampleVars } = useMemo(() => {
    const vars = new Set<string>([
      'clock',
      'wip',
      'created',
      'disposed',
      'arrivals',
      'entityId',
      'entityWait',
      'waitTime',
      'entityService',
      'entityAge',
      'cycleTime',
      'batchSize',
      'queueLen',
      'attr.priority',
      'attr_priority',
      'priority',
      ...variables.map((v) => v.name).filter(Boolean),
    ]);
    const samples: Record<string, number> = {
      'attr.priority': 2,
      attr_priority: 2,
      priority: 2,
    };

    const addAttr = (rawKey: string, val = 1) => {
      const k = rawKey.trim();
      if (!k) return;
      vars.add(`attr.${k}`);
      vars.add(`attr_${k}`);
      vars.add(k);
      if (!(k in samples)) samples[k] = val;
      if (!(`attr.${k}` in samples)) samples[`attr.${k}`] = val;
      if (!(`attr_${k}` in samples)) samples[`attr_${k}`] = val;
    };

    for (const mn of allNodes) {
      if (mn.type === 'input') {
        for (const ia of mn.config.initialAttributes) {
          addAttr(
            ia.key,
            ia.valueType === 'number' && typeof ia.value === 'number' ? ia.value : 1
          );
        }
      } else if (mn.type === 'assign') {
        for (const r of mn.config.assignments) {
          if (r.target === 'attribute') {
            addAttr(r.key, typeof r.value === 'number' ? r.value : 1);
          }
        }
      } else if (mn.type === 'custom') {
        for (const st of mn.config.statements) {
          if (st.targetType === 'attribute') {
            addAttr(st.targetKey, 1);
          }
        }
      }
    }

    for (const v of variables) {
      if (v.name) samples[v.name] = v.initialValue;
    }

    return {
      knownFormulaVars: Array.from(vars),
      formulaSampleVars: samples,
    };
  }, [allNodes, variables]);

  const nodeStats = snapshot.nodeStats[selectedNode.id];

  return (
    <aside className="w-[336px] shrink-0 bg-white border-l border-slate-200 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 truncate">
            模块参数配置
          </h2>
          <p className="text-[11px] font-mono text-slate-400">
            {selectedNode.type.toUpperCase()} · {selectedNode.id}
          </p>
        </div>
        <button
          type="button"
          aria-label={`删除模块 ${selectedNode.name}`}
          onClick={() => onDeleteNode(selectedNode.id)}
          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Form Body */}
      <div className="p-4 space-y-5 flex-1 overflow-y-auto">
        {/* Common Name */}
        <div>
          <label
            htmlFor="node-name-input"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            模块名称
          </label>
          <input
            id="node-name-input"
            type="text"
            value={selectedNode.name}
            onChange={(e) =>
              onUpdateNode({ ...selectedNode, name: e.target.value })
            }
            className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>

        {/* INPUT INSPECTOR */}
        {selectedNode.type === 'input' && (
          <InputInspectorSection
            node={selectedNode}
            timeUnit={settings.timeUnit}
            knownFormulaVars={knownFormulaVars}
            formulaSampleVars={formulaSampleVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* PROCESS INSPECTOR */}
        {selectedNode.type === 'process' && (
          <ProcessInspectorSection
            node={selectedNode}
            resources={resources}
            timeUnit={settings.timeUnit}
            knownFormulaVars={knownFormulaVars}
            formulaSampleVars={formulaSampleVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* ASSIGN INSPECTOR */}
        {selectedNode.type === 'assign' && (
          <AssignInspectorSection
            node={selectedNode}
            knownFormulaVars={knownFormulaVars}
            formulaSampleVars={formulaSampleVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* DECIDE INSPECTOR */}
        {selectedNode.type === 'decide' && (
          <DecideInspectorSection
            node={selectedNode}
            knownFormulaVars={knownFormulaVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* BATCH INSPECTOR */}
        {selectedNode.type === 'batch' && (
          <BatchInspectorSection
            node={selectedNode}
            knownFormulaVars={knownFormulaVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* DISBATCH INSPECTOR */}
        {selectedNode.type === 'disbatch' && (
          <DisbatchInspectorSection
            node={selectedNode}
            knownFormulaVars={knownFormulaVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* HOLD INSPECTOR */}
        {selectedNode.type === 'hold' && (
          <HoldInspectorSection
            node={selectedNode}
            resources={resources}
            timeUnit={settings.timeUnit}
            knownFormulaVars={knownFormulaVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* PICK-UP INSPECTOR */}
        {selectedNode.type === 'pickup' && (
          <PickupInspectorSection
            node={selectedNode}
            allNodes={allNodes}
            timeUnit={settings.timeUnit}
            knownFormulaVars={knownFormulaVars}
            onUpdate={onUpdateNode}
          />
        )}

        {/* VARIABLE INSPECTOR */}
        {selectedNode.type === 'variable' && (
          <VariableInspectorSection
            node={selectedNode}
            variables={variables}
            knownFormulaVars={knownFormulaVars}
            snapshot={snapshot}
            onUpdate={onUpdateNode}
            onUpdateVariables={onUpdateVariables}
          />
        )}

        {/* CUSTOM FUNCTION INSPECTOR */}
        {selectedNode.type === 'custom' && (
          <CustomInspectorSection
            node={selectedNode}
            variables={variables}
            knownFormulaVars={knownFormulaVars}
            formulaSampleVars={formulaSampleVars}
            timeUnit={settings.timeUnit}
            onUpdate={onUpdateNode}
            onUpdateVariables={onUpdateVariables}
            onSaveCustomTemplate={onSaveCustomTemplate}
          />
        )}

        {/* OUTPUT INSPECTOR */}
        {selectedNode.type === 'output' && (
          <OutputInspectorSection
            node={selectedNode}
            snapshot={snapshot}
            timeUnit={settings.timeUnit}
            onUpdate={onUpdateNode}
            onOpenEntityRecords={onOpenEntityRecords}
          />
        )}

        {/* Live Runtime Metrics for Selected Node */}
        {nodeStats && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <h3 className="text-xs font-semibold text-slate-800">实时运行统计</h3>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">进入 / 离开</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900">
                  {nodeStats.entries} / {nodeStats.exits}
                </div>
              </div>
              {selectedNode.type === 'process' && (
                <>
                  <div>
                    <div className="text-[11px] text-slate-500">当前 / 最大队列</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {nodeStats.currentQueue} / {nodeStats.maxQueue}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">平均等待时间</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {nodeStats.avgWaitTime.toFixed(2)} {settings.timeUnit}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">平均处理时间</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {nodeStats.avgServiceTime.toFixed(2)} {settings.timeUnit}
                    </div>
                  </div>
                </>
              )}
              {selectedNode.type === 'batch' && (
                <>
                  <div>
                    <div className="text-[11px] text-slate-500">当前缓存 / 成批数</div>
                    <div className="font-mono tabular-nums font-semibold text-teal-700">
                      {nodeStats.currentQueue} / {nodeStats.batchesFormed} 批
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">平均组批等待</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {nodeStats.avgWaitTime.toFixed(2)} {settings.timeUnit}
                    </div>
                  </div>
                </>
              )}
              {selectedNode.type === 'disbatch' && (
                <div>
                  <div className="text-[11px] text-slate-500">拆包释放子实体</div>
                  <div className="font-mono tabular-nums font-semibold text-cyan-700">
                    {nodeStats.unpackedCount} 件
                  </div>
                </div>
              )}
              {selectedNode.type === 'hold' && (
                <>
                  <div>
                    <div className="text-[11px] text-slate-500">当前 / 最大候队</div>
                    <div className="font-mono tabular-nums font-semibold text-orange-700">
                      {nodeStats.currentQueue} / {nodeStats.maxQueue}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">平均排队等待</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {nodeStats.avgWaitTime.toFixed(2)} {settings.timeUnit}
                    </div>
                  </div>
                </>
              )}
              {selectedNode.type === 'pickup' && (
                <div>
                  <div className="text-[11px] text-slate-500">累计拾取装载</div>
                  <div className="font-mono tabular-nums font-semibold text-indigo-700">
                    {nodeStats.pickedUpCount} 件
                  </div>
                </div>
              )}
              {selectedNode.type === 'decide' && (
                <div>
                  <div className="text-[11px] text-slate-500">True / False 计数</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {nodeStats.trueCount} / {nodeStats.falseCount}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function InputInspectorSection({
  node,
  timeUnit,
  knownFormulaVars,
  formulaSampleVars,
  onUpdate,
}: {
  node: InputNode;
  timeUnit: SimSettings['timeUnit'];
  knownFormulaVars: string[];
  formulaSampleVars: Record<string, number>;
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<InputNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const addInitAttr = () => {
    const next: AttributeInit = {
      id: `attr-${Date.now()}`,
      key: `attr${cfg.initialAttributes.length + 1}`,
      valueType: 'number',
      value: 1,
    };
    updateCfg({ initialAttributes: [...cfg.initialAttributes, next] });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor="input-entity-type"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            实体类型 (Entity Type)
          </label>
          <input
            id="input-entity-type"
            type="text"
            value={cfg.entityType}
            onChange={(e) => updateCfg({ entityType: e.target.value })}
            className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
          />
        </div>
        <div>
          <span className="block text-xs font-medium text-slate-600 mb-1">
            实体标识色
          </span>
          <div className="flex items-center gap-1.5 h-8">
            {ENTITY_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`选择实体颜色 ${hex}`}
                onClick={() => updateCfg({ entityColor: hex })}
                style={{ backgroundColor: hex }}
                className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                  cfg.entityColor === hex
                    ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                    : 'hover:scale-110'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100">
        <DistributionEditor
          idPrefix="input-arrival"
          label="到达间隔时间 (Arrival Pattern)"
          unit={timeUnit}
          value={cfg.arrivalDist}
          knownFormulaVars={knownFormulaVars}
          formulaSampleVars={formulaSampleVars}
          onChange={(arrivalDist) => updateCfg({ arrivalDist })}
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label
            htmlFor="input-batch"
            className="block text-[11px] text-slate-500 mb-1"
          >
            单次批量
          </label>
          <input
            id="input-batch"
            type="number"
            min={1}
            value={cfg.batchSize}
            onChange={(e) =>
              updateCfg({ batchSize: Math.max(1, Number(e.target.value) || 1) })
            }
            className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
        <div>
          <label
            htmlFor="input-first"
            className="block text-[11px] text-slate-500 mb-1"
          >
            首次到达
          </label>
          <input
            id="input-first"
            type="number"
            min={0}
            step={0.5}
            value={cfg.firstCreation}
            onChange={(e) =>
              updateCfg({ firstCreation: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
        <div>
          <label
            htmlFor="input-max"
            className="block text-[11px] text-slate-500 mb-1"
          >
            最大批次
          </label>
          <input
            id="input-max"
            type="number"
            min={1}
            placeholder="不限"
            value={cfg.maxArrivals ?? ''}
            onChange={(e) =>
              updateCfg({
                maxArrivals:
                  e.target.value === ''
                    ? null
                    : Math.max(1, Number(e.target.value) || 1),
              })
            }
            className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
      </div>

      {/* Initial Attributes */}
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700">
            初始实体属性 (Attributes)
          </span>
          <button
            type="button"
            onClick={addInitAttr}
            className="text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加属性</span>
          </button>
        </div>

        {cfg.initialAttributes.length === 0 ? (
          <p className="text-[11px] text-slate-400">暂无初始属性。</p>
        ) : (
          <div className="space-y-2">
            {cfg.initialAttributes.map((attr, idx) => {
              const attrFormulaErr =
                attr.valueType === 'formula'
                  ? validateSafeFormula(attr.expression || '', knownFormulaVars, {
                      allowUnknownAttr: true,
                    })
                  : null;
              return (
                <div
                  key={attr.id}
                  className="p-2 rounded border border-slate-200 bg-slate-50/60 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="属性名"
                      placeholder="属性名"
                      value={attr.key}
                      onChange={(e) => {
                        const next = [...cfg.initialAttributes];
                        next[idx] = { ...attr, key: e.target.value };
                        updateCfg({ initialAttributes: next });
                      }}
                      className="flex-1 h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                    />
                    <select
                      aria-label="属性值类型"
                      value={attr.valueType}
                      onChange={(e) => {
                        const vt = e.target.value as AttributeInit['valueType'];
                        const next = [...cfg.initialAttributes];
                        next[idx] = {
                          ...attr,
                          valueType: vt,
                          dist:
                            vt === 'distribution'
                              ? attr.dist ?? { type: 'uniform', min: 1, max: 10 }
                              : undefined,
                          expression:
                            vt === 'formula'
                              ? attr.expression ?? 'if(rand() < 0.3, 2, 1)'
                              : attr.expression,
                          empirical:
                            vt === 'empirical'
                              ? attr.empirical ?? {
                                  mode: 'sequence-loop',
                                  values: [1, 2, 1, 3, 2, 1],
                                }
                              : attr.empirical,
                        };
                        updateCfg({ initialAttributes: next });
                      }}
                      className="h-7 px-1.5 text-[11px] bg-white border border-slate-200 rounded"
                    >
                      <option value="number">数值</option>
                      <option value="string">文本</option>
                      <option value="distribution">随机分布</option>
                      <option value="empirical">导入实测数据</option>
                      <option value="formula">自定义函数</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`移除初始属性 ${attr.key}`}
                      onClick={() =>
                        updateCfg({
                          initialAttributes: cfg.initialAttributes.filter(
                            (a) => a.id !== attr.id
                          ),
                        })
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {attr.valueType === 'distribution' ? (
                    <DistributionEditor
                      idPrefix={`init-attr-${attr.id}`}
                      label="随机初始值 / 实测数据"
                      value={attr.dist ?? { type: 'uniform', min: 1, max: 10 }}
                      knownFormulaVars={knownFormulaVars}
                      formulaSampleVars={formulaSampleVars}
                      onChange={(dist) => {
                        const next = [...cfg.initialAttributes];
                        next[idx] = { ...attr, dist, numberType: dist.numberType };
                        updateCfg({ initialAttributes: next });
                      }}
                    />
                  ) : attr.valueType === 'empirical' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-500">实测属性数值类型</span>
                        <select
                          aria-label={`初始属性实测数值类型 ${attr.key}`}
                          value={attr.numberType === 'integer' ? 'integer' : 'decimal'}
                          onChange={(e) => {
                            const next = [...cfg.initialAttributes];
                            next[idx] = {
                              ...attr,
                              numberType: e.target.value as NumberType,
                            };
                            updateCfg({ initialAttributes: next });
                          }}
                          className="h-6 px-1.5 text-[10px] bg-white border border-slate-200 rounded shrink-0"
                        >
                          <option value="decimal">小数</option>
                          <option value="integer">整数</option>
                        </select>
                      </div>
                      <EmpiricalDataEditor
                        idPrefix={`init-emp-${attr.id}`}
                        label={`属性 ${attr.key || 'attr'} 实测数据`}
                        value={attr.empirical}
                        onChange={(empirical) => {
                          const next = [...cfg.initialAttributes];
                          next[idx] = { ...attr, empirical };
                          updateCfg({ initialAttributes: next });
                        }}
                      />
                    </div>
                  ) : attr.valueType === 'formula' ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="初始属性公式"
                          value={attr.expression ?? ''}
                          onChange={(e) => {
                            const next = [...cfg.initialAttributes];
                            next[idx] = { ...attr, expression: e.target.value };
                            updateCfg({ initialAttributes: next });
                          }}
                          placeholder="如: if(rand() < 0.25, 2, 1)"
                          className={`flex-1 min-w-0 h-7 px-2 text-xs font-mono bg-white border rounded ${
                            attrFormulaErr ? 'border-rose-400' : 'border-slate-200'
                          }`}
                        />
                        <select
                          aria-label={`初始属性数值类型 ${attr.key}`}
                          value={attr.numberType === 'integer' ? 'integer' : 'decimal'}
                          onChange={(e) => {
                            const next = [...cfg.initialAttributes];
                            next[idx] = {
                              ...attr,
                              numberType: e.target.value as NumberType,
                            };
                            updateCfg({ initialAttributes: next });
                          }}
                          className="h-7 px-1 text-[11px] bg-white border border-slate-200 rounded shrink-0"
                        >
                          <option value="decimal">小数</option>
                          <option value="integer">整数</option>
                        </select>
                      </div>
                      {attrFormulaErr && (
                        <p className="text-[10px] text-rose-600">{attrFormulaErr}</p>
                      )}
                    </div>
                  ) : attr.valueType === 'number' ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        aria-label="初始属性值"
                        step={attr.numberType === 'integer' ? 1 : 'any'}
                        value={attr.value ?? 0}
                        onChange={(e) => {
                          const raw = Number(e.target.value);
                          const next = [...cfg.initialAttributes];
                          next[idx] = {
                            ...attr,
                            value:
                              attr.numberType === 'integer'
                                ? Math.round(raw || 0)
                                : raw,
                          };
                          updateCfg({ initialAttributes: next });
                        }}
                        className="flex-1 min-w-0 h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                      />
                      <select
                        aria-label={`初始属性数值类型 ${attr.key}`}
                        value={attr.numberType === 'integer' ? 'integer' : 'decimal'}
                        onChange={(e) => {
                          const nt = e.target.value as NumberType;
                          const next = [...cfg.initialAttributes];
                          next[idx] = {
                            ...attr,
                            numberType: nt,
                            value:
                              nt === 'integer'
                                ? Math.round(Number(attr.value) || 0)
                                : attr.value,
                          };
                          updateCfg({ initialAttributes: next });
                        }}
                        className="h-7 px-1.5 text-[11px] bg-white border border-slate-200 rounded shrink-0"
                      >
                        <option value="decimal">小数</option>
                        <option value="integer">整数</option>
                      </select>
                    </div>
                  ) : (
                    <input
                      type="text"
                      aria-label="初始属性值"
                      value={attr.value ?? ''}
                      onChange={(e) => {
                        const next = [...cfg.initialAttributes];
                        next[idx] = {
                          ...attr,
                          value: e.target.value,
                        };
                        updateCfg({ initialAttributes: next });
                      }}
                      className="w-full h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ProcessInspectorSection({
  node,
  resources,
  timeUnit,
  knownFormulaVars,
  formulaSampleVars,
  onUpdate,
}: {
  node: ProcessNode;
  resources: ResourceDef[];
  timeUnit: SimSettings['timeUnit'];
  knownFormulaVars: string[];
  formulaSampleVars: Record<string, number>;
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<ProcessNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const usesResources = cfg.action !== 'delay';

  const addResourceReq = () => {
    if (resources.length === 0) return;
    const unused =
      resources.find((r) => !cfg.resources.some((req) => req.resourceId === r.id)) ??
      resources[0];
    updateCfg({
      resources: [...cfg.resources, { resourceId: unused.id, quantity: 1 }],
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="process-action"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          逻辑动作 (Logic Action)
        </label>
        <select
          id="process-action"
          value={cfg.action}
          onChange={(e) =>
            updateCfg({ action: e.target.value as ProcessAction })
          }
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        >
          <option value="seize-delay-release">
            Seize Delay Release (占用 → 处理 → 释放)
          </option>
          <option value="seize-delay">Seize Delay (占用 → 处理，保留资源)</option>
          <option value="delay-release">Delay Release (处理 → 释放已占资源)</option>
          <option value="delay">Delay (仅纯延时处理)</option>
        </select>
      </div>

      {/* Resource Bindings */}
      {usesResources && (
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">
              耗用资源 (Resources)
            </span>
            <button
              type="button"
              onClick={addResourceReq}
              disabled={resources.length === 0}
              className="text-xs text-blue-600 hover:text-blue-800 disabled:text-slate-400 font-medium flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>绑定资源</span>
            </button>
          </div>

          {cfg.resources.length === 0 ? (
            <p className="text-[11px] text-amber-700">
              当前未绑定资源，请点击“绑定资源”从资源池中选取。
            </p>
          ) : (
            <div className="space-y-1.5">
              {cfg.resources.map((req, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <select
                    aria-label="选择资源"
                    value={req.resourceId}
                    onChange={(e) => {
                      const next = [...cfg.resources];
                      next[idx] = { ...req, resourceId: e.target.value };
                      updateCfg({ resources: next });
                    }}
                    className="flex-1 h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
                  >
                    {resources.map((res) => (
                      <option key={res.id} value={res.id}>
                        {res.name} (容量 {res.capacity})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    aria-label="资源占用数量"
                    min={1}
                    value={req.quantity}
                    onChange={(e) => {
                      const next = [...cfg.resources];
                      next[idx] = {
                        ...req,
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      };
                      updateCfg({ resources: next });
                    }}
                    className="w-14 h-8 px-2 text-xs font-mono tabular-nums text-center border border-slate-200 rounded-md"
                  />
                  <button
                    type="button"
                    aria-label="移除资源绑定"
                    onClick={() =>
                      updateCfg({
                        resources: cfg.resources.filter((_, i) => i !== idx),
                      })
                    }
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Queue Discipline */}
      {(cfg.action === 'seize-delay' || cfg.action === 'seize-delay-release') && (
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div>
            <label
              htmlFor="process-queue-rule"
              className="block text-xs font-medium text-slate-600 mb-1"
            >
              排队规则 (Queue Discipline)
            </label>
            <select
              id="process-queue-rule"
              value={cfg.queueDiscipline}
              onChange={(e) =>
                updateCfg({
                  queueDiscipline: e.target.value as QueueDiscipline,
                })
              }
              className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="fifo">FIFO (先到先服务)</option>
              <option value="lifo">LIFO (后到先服务)</option>
              <option value="priority-high">按属性高值优先 (Priority High)</option>
              <option value="priority-low">按属性低值优先 (Priority Low)</option>
            </select>
          </div>
          {(cfg.queueDiscipline === 'priority-high' ||
            cfg.queueDiscipline === 'priority-low') && (
            <div>
              <label
                htmlFor="process-prio-attr"
                className="block text-[11px] text-slate-500 mb-1"
              >
                优先级依据属性名
              </label>
              <input
                id="process-prio-attr"
                type="text"
                value={cfg.priorityAttribute}
                onChange={(e) => updateCfg({ priorityAttribute: e.target.value })}
                className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
          )}
        </div>
      )}

      {/* Delay Time Source */}
      <div className="pt-3 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700">处理时间来源</span>
          <div className="inline-flex bg-slate-100 p-0.5 rounded-md">
            <button
              type="button"
              onClick={() => updateCfg({ delaySource: 'distribution' })}
              className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                cfg.delaySource === 'distribution'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              分布/函数/数据
            </button>
            <button
              type="button"
              onClick={() => updateCfg({ delaySource: 'attribute' })}
              className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                cfg.delaySource === 'attribute'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              实体属性
            </button>
          </div>
        </div>

        {cfg.delaySource === 'distribution' ? (
          <DistributionEditor
            idPrefix="process-delay"
            label="处理耗时分布 / 自定义函数 / 实测"
            unit={timeUnit}
            value={cfg.delayDist}
            knownFormulaVars={knownFormulaVars}
            formulaSampleVars={formulaSampleVars}
            onChange={(delayDist) => updateCfg({ delayDist })}
          />
        ) : (
          <div>
            <label
              htmlFor="process-delay-attr"
              className="block text-[11px] text-slate-500 mb-1"
            >
              读取实体数值属性名 (如 cncTime)
            </label>
            <input
              id="process-delay-attr"
              type="text"
              value={cfg.delayAttribute}
              onChange={(e) => updateCfg({ delayAttribute: e.target.value })}
              placeholder="例如: cncTime"
              className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
        )}
      </div>
    </div>
  );
}

function AssignInspectorSection({
  node,
  knownFormulaVars,
  formulaSampleVars,
  onUpdate,
}: {
  node: AssignNode;
  knownFormulaVars: string[];
  formulaSampleVars: Record<string, number>;
  onUpdate: (next: SimNode) => void;
}) {
  const rules = node.config.assignments;
  const setRules = (assignments: AssignmentRule[]) =>
    onUpdate({ ...node, config: { assignments } });

  const addRule = () => {
    setRules([
      ...rules,
      {
        id: `rule-${Date.now()}`,
        target: 'attribute',
        key: 'priority',
        operator: 'set',
        valueType: 'number',
        value: 5,
      },
    ]);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-700">
          属性赋值规则 (按序执行)
        </span>
        <button
          type="button"
          onClick={addRule}
          className="text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center gap-0.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>新增赋值</span>
        </button>
      </div>

      {rules.length === 0 ? (
        <p className="text-xs text-slate-400">
          暂无赋值规则。点击“新增赋值”为经过的实体写入或修改属性。
        </p>
      ) : (
        <div className="space-y-2.5">
          {rules.map((rule, idx) => {
            const updateRule = (patch: Partial<AssignmentRule>) => {
              const next = [...rules];
              next[idx] = { ...rule, ...patch };
              setRules(next);
            };
            const ruleFormulaErr =
              rule.operator === 'formula'
                ? validateSafeFormula(rule.expression || '', knownFormulaVars, {
                    allowUnknownAttr: true,
                  })
                : null;
            return (
              <div
                key={rule.id}
                className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <select
                    aria-label="赋值目标"
                    value={rule.target}
                    onChange={(e) =>
                      updateRule({
                        target: e.target.value as AssignmentRule['target'],
                      })
                    }
                    className="flex-1 h-7 px-2 text-xs bg-white border border-slate-200 rounded"
                  >
                    <option value="attribute">实体属性 (Attribute)</option>
                    <option value="entityType">实体类型 (Entity Type)</option>
                    <option value="entityColor">实体标识色 (Color)</option>
                  </select>
                  <button
                    type="button"
                    aria-label={`删除赋值规则 ${idx + 1}`}
                    onClick={() =>
                      setRules(rules.filter((r) => r.id !== rule.id))
                    }
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {rule.target === 'attribute' && (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        aria-label="目标属性名"
                        placeholder="属性名"
                        value={rule.key}
                        onChange={(e) => updateRule({ key: e.target.value })}
                        className="h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                      />
                      <select
                        aria-label="赋值运算符"
                        value={rule.operator}
                        onChange={(e) => {
                          const op = e.target.value as AssignmentRule['operator'];
                          updateRule({
                            operator: op,
                            dist:
                              op === 'sample'
                                ? rule.dist ?? { type: 'uniform', min: 1, max: 5 }
                                : rule.dist,
                            expression:
                              op === 'formula'
                                ? rule.expression ?? 'attr.priority + 1'
                                : rule.expression,
                            empirical:
                              op === 'empirical'
                                ? rule.empirical ?? {
                                    mode: 'sequence-loop',
                                    values: [1, 2, 1, 3, 2],
                                  }
                                : rule.empirical,
                          });
                        }}
                        className="h-7 px-1.5 text-xs bg-white border border-slate-200 rounded"
                      >
                        <option value="set">设为 (=)</option>
                        <option value="add">增加 (+=)</option>
                        <option value="sub">减少 (-=)</option>
                        <option value="mul">乘以 (*=)</option>
                        <option value="sample">随机采样</option>
                        <option value="empirical">导入实测数据</option>
                        <option value="formula">自定义公式 (=)</option>
                      </select>
                    </div>

                    {rule.operator === 'sample' ? (
                      <DistributionEditor
                        idPrefix={`asg-${rule.id}`}
                        label="采样分布 / 实测数据"
                        value={rule.dist ?? { type: 'uniform', min: 1, max: 5 }}
                        knownFormulaVars={knownFormulaVars}
                        formulaSampleVars={formulaSampleVars}
                        onChange={(dist) => updateRule({ dist, numberType: dist.numberType })}
                      />
                    ) : rule.operator === 'empirical' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500">实测赋值数值类型</span>
                          <select
                            aria-label={`赋值实测数值属性 ${idx + 1}`}
                            value={rule.numberType === 'integer' ? 'integer' : 'decimal'}
                            onChange={(e) =>
                              updateRule({
                                numberType: e.target.value as NumberType,
                              })
                            }
                            className="h-6 px-1.5 text-[10px] bg-white border border-slate-200 rounded shrink-0"
                          >
                            <option value="decimal">小数</option>
                            <option value="integer">整数</option>
                          </select>
                        </div>
                        <EmpiricalDataEditor
                          idPrefix={`asg-emp-${rule.id}`}
                          label={`属性 ${rule.key || 'attr'} 实测值`}
                          value={rule.empirical}
                          onChange={(empirical) => updateRule({ empirical })}
                        />
                      </div>
                    ) : rule.operator === 'formula' ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label="赋值公式"
                            value={rule.expression ?? ''}
                            onChange={(e) => updateRule({ expression: e.target.value })}
                            placeholder="如: if(cycleTime > 10, attr.priority + 2, 1)"
                            className={`flex-1 min-w-0 h-7 px-2 text-xs font-mono bg-white border rounded ${
                              ruleFormulaErr ? 'border-rose-400' : 'border-slate-200'
                            }`}
                          />
                          <select
                            aria-label={`赋值数值属性 ${idx + 1}`}
                            value={rule.numberType === 'integer' ? 'integer' : 'decimal'}
                            onChange={(e) =>
                              updateRule({
                                numberType: e.target.value as NumberType,
                              })
                            }
                            className="h-7 px-1 text-[11px] bg-white border border-slate-200 rounded shrink-0"
                          >
                            <option value="decimal">小数</option>
                            <option value="integer">整数</option>
                          </select>
                        </div>
                        {ruleFormulaErr && (
                          <p className="text-[10px] text-rose-600">{ruleFormulaErr}</p>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {rule.operator === 'set' && (
                          <select
                            aria-label="值类型"
                            value={rule.valueType}
                            onChange={(e) =>
                              updateRule({
                                valueType: e.target.value as 'number' | 'string',
                              })
                            }
                            className="h-7 px-1.5 text-[11px] bg-white border border-slate-200 rounded"
                          >
                            <option value="number">数值</option>
                            <option value="string">文本</option>
                          </select>
                        )}
                        {(rule.operator !== 'set' || rule.valueType === 'number') && (
                          <select
                            aria-label={`赋值数值属性 ${idx + 1}`}
                            value={rule.numberType === 'integer' ? 'integer' : 'decimal'}
                            onChange={(e) => {
                              const nt = e.target.value as NumberType;
                              updateRule({
                                numberType: nt,
                                value:
                                  nt === 'integer'
                                    ? Math.round(Number(rule.value) || 0)
                                    : rule.value,
                              });
                            }}
                            className="h-7 px-1 text-[11px] bg-white border border-slate-200 rounded shrink-0"
                          >
                            <option value="decimal">小数</option>
                            <option value="integer">整数</option>
                          </select>
                        )}
                        <input
                          type={
                            rule.operator !== 'set' || rule.valueType === 'number'
                              ? 'number'
                              : 'text'
                          }
                          aria-label="赋值数值"
                          step={
                            (rule.operator !== 'set' || rule.valueType === 'number') &&
                            rule.numberType === 'integer'
                              ? 1
                              : 'any'
                          }
                          value={rule.value}
                          onChange={(e) => {
                            const isNumeric =
                              rule.operator !== 'set' || rule.valueType === 'number';
                            if (!isNumeric) {
                              updateRule({ value: e.target.value });
                              return;
                            }
                            const raw = Number(e.target.value);
                            updateRule({
                              value:
                                rule.numberType === 'integer'
                                  ? Math.round(raw || 0)
                                  : raw,
                            });
                          }}
                          className="flex-1 min-w-0 h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                        />
                      </div>
                    )}
                  </>
                )}

                {rule.target === 'entityType' && (
                  <input
                    type="text"
                    aria-label="新实体类型"
                    value={String(rule.value)}
                    onChange={(e) => updateRule({ value: e.target.value })}
                    placeholder="例如: 返工工件"
                    className="w-full h-7 px-2 text-xs bg-white border border-slate-200 rounded"
                  />
                )}

                {rule.target === 'entityColor' && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {ENTITY_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`赋值颜色 ${hex}`}
                        onClick={() => updateRule({ value: hex })}
                        style={{ backgroundColor: hex }}
                        className={`w-5 h-5 rounded-full cursor-pointer ${
                          rule.value === hex ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                        }`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const DECIDE_FORMULA_CHIPS = [
  { label: '周期超时分流', expr: 'cycleTime > 15 || attr.priority >= 2' },
  { label: '高在制分流', expr: 'wip > 6 && rand() < 0.5' },
  { label: '按概率表达式', expr: 'rand() < 0.35' },
];

function DecideInspectorSection({
  node,
  knownFormulaVars,
  onUpdate,
}: {
  node: DecideNode;
  knownFormulaVars: string[];
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<DecideNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const decideFormulaErr =
    cfg.mode === 'formula'
      ? validateSafeFormula(cfg.formulaExpression || '', knownFormulaVars, {
          allowUnknownAttr: true,
        })
      : null;

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="decide-mode"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          分流判定方式
        </label>
        <select
          id="decide-mode"
          value={cfg.mode}
          onChange={(e) => {
            const nextMode = e.target.value as DecideNode['config']['mode'];
            updateCfg({
              mode: nextMode,
              formulaExpression:
                nextMode === 'formula'
                  ? cfg.formulaExpression ?? 'attr.priority >= 2 && cycleTime < 20'
                  : cfg.formulaExpression,
              empiricalData:
                nextMode === 'empirical'
                  ? cfg.empiricalData ?? {
                      mode: 'sequence-loop',
                      values: [1, 0, 1, 1, 0, 0, 1, 0],
                    }
                  : cfg.empiricalData,
            });
          }}
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="probability">按概率分流 (2-Way by Chance)</option>
          <option value="attribute">按实体属性条件 (2-Way by Condition)</option>
          <option value="formula">自定义判断函数 (Formula)</option>
          <option value="empirical">导入实测分流数据 (0/1 Trace)</option>
        </select>
      </div>

      {cfg.mode === 'probability' && (
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="decide-prob" className="font-medium text-slate-600">
              True 分支概率
            </label>
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              {cfg.probability}% / False {100 - cfg.probability}%
            </span>
          </div>
          <input
            id="decide-prob"
            type="range"
            min={0}
            max={100}
            step={1}
            value={cfg.probability}
            onChange={(e) => updateCfg({ probability: Number(e.target.value) })}
            className="w-full accent-blue-600"
          />
        </div>
      )}

      {cfg.mode === 'attribute' && (
        <div className="space-y-2.5">
          <div>
            <label
              htmlFor="decide-attr-key"
              className="block text-[11px] text-slate-500 mb-1"
            >
              实体属性名
            </label>
            <input
              id="decide-attr-key"
              type="text"
              value={cfg.attributeKey}
              onChange={(e) => updateCfg({ attributeKey: e.target.value })}
              className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="decide-op"
                className="block text-[11px] text-slate-500 mb-1"
              >
                比较符
              </label>
              <select
                id="decide-op"
                value={cfg.comparator}
                onChange={(e) =>
                  updateCfg({ comparator: e.target.value as DecideComparator })
                }
                className="w-full h-8 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md"
              >
                <option value="==">==</option>
                <option value="!=">!=</option>
                <option value=">">&gt;</option>
                <option value=">=">&gt;=</option>
                <option value="<">&lt;</option>
                <option value="<=">&lt;=</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="decide-val"
                className="block text-[11px] text-slate-500 mb-1"
              >
                比较值
              </label>
              <input
                id="decide-val"
                type="text"
                value={String(cfg.compareValue)}
                onChange={(e) => updateCfg({ compareValue: e.target.value })}
                className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
          </div>
        </div>
      )}

      {cfg.mode === 'formula' && (
        <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2">
          <label
            htmlFor="decide-formula-expr"
            className="block text-[11px] font-medium text-slate-700"
          >
            自定义布尔/数值判断公式（结果 &gt; 0 走 True 分支）
          </label>
          <input
            id="decide-formula-expr"
            type="text"
            value={cfg.formulaExpression ?? ''}
            onChange={(e) => updateCfg({ formulaExpression: e.target.value })}
            placeholder="如: attr.priority >= 2 || wip > 5"
            className={`w-full h-8 px-2.5 text-xs font-mono bg-white border rounded ${
              decideFormulaErr ? 'border-rose-400' : 'border-slate-200'
            }`}
          />
          {decideFormulaErr && (
            <p className="text-[10px] text-rose-600">{decideFormulaErr}</p>
          )}
          <div className="flex flex-wrap gap-1">
            {DECIDE_FORMULA_CHIPS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => updateCfg({ formulaExpression: c.expr })}
                className="px-1.5 py-0.5 text-[10px] rounded border border-slate-200 bg-white hover:bg-blue-50 text-slate-600 cursor-pointer"
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {cfg.mode === 'empirical' && (
        <EmpiricalDataEditor
          idPrefix="decide-emp"
          label="实测分流序列 (非0走True, 0走False)"
          value={cfg.empiricalData}
          onChange={(empiricalData) => updateCfg({ empiricalData })}
          placeholder="输入 1/0 序列或导入 CSV 列，如：1, 0, 1, 1, 0"
          hint="大于 0 的记录进入 True 上端口，等于 0 的记录进入 False 下端口。"
        />
      )}

      <div className="text-[11px] text-slate-500 space-y-1 pt-2 border-t border-slate-100">
        <div>右侧上端口 (绿): True 条件成立出口</div>
        <div>右侧下端口 (琥珀): False 条件不成立出口</div>
      </div>
    </div>
  );
}

function BatchInspectorSection({
  node,
  knownFormulaVars,
  onUpdate,
}: {
  node: BatchNode;
  knownFormulaVars: string[];
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<BatchNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const batchFormulaErr =
    cfg.rule === 'formula'
      ? validateSafeFormula(cfg.matchFormula || '', knownFormulaVars, {
          allowUnknownAttr: true,
        })
      : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="batch-size"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            打包批量 (Batch Size)
          </label>
          <input
            id="batch-size"
            type="number"
            min={2}
            max={100}
            value={cfg.batchSize}
            onChange={(e) =>
              updateCfg({ batchSize: Math.max(2, Number(e.target.value) || 2) })
            }
            className="w-full h-8 px-2.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
        <div>
          <label
            htmlFor="batch-type"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            打包类型
          </label>
          <select
            id="batch-type"
            value={cfg.batchType}
            onChange={(e) =>
              updateCfg({
                batchType: e.target.value as BatchNode['config']['batchType'],
              })
            }
            className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
          >
            <option value="temporary">临时打包 (可拆包)</option>
            <option value="permanent">永久合并 (不可拆)</option>
          </select>
        </div>
      </div>

      <div>
        <label
          htmlFor="batch-rule"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          组批匹配规则
        </label>
        <select
          id="batch-rule"
          value={cfg.rule}
          onChange={(e) => {
            const nextRule = e.target.value as BatchNode['config']['rule'];
            updateCfg({
              rule: nextRule,
              matchFormula:
                nextRule === 'formula'
                  ? cfg.matchFormula ?? 'attr.priority >= 2 ? 1 : 0'
                  : cfg.matchFormula,
              matchEmpirical:
                nextRule === 'empirical'
                  ? cfg.matchEmpirical ?? {
                      mode: 'sequence-loop',
                      values: [1, 1, 2, 2, 1, 2],
                    }
                  : cfg.matchEmpirical,
            });
          }}
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="any">任意实体凑满成批 (Any Entity)</option>
          <option value="by-attribute">按相同属性值分组 (By Attribute)</option>
          <option value="formula">按自定义函数分组 (By Formula)</option>
          <option value="empirical">按实测分组数据 (Empirical)</option>
        </select>
      </div>

      {cfg.rule === 'by-attribute' && (
        <div>
          <label
            htmlFor="batch-match-attr"
            className="block text-[11px] text-slate-500 mb-1"
          >
            分组依据属性名
          </label>
          <input
            id="batch-match-attr"
            type="text"
            value={cfg.matchAttribute}
            onChange={(e) => updateCfg({ matchAttribute: e.target.value })}
            placeholder="例如: batchCode"
            className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
          />
        </div>
      )}

      {cfg.rule === 'formula' && (
        <div className="space-y-1">
          <label
            htmlFor="batch-match-formula"
            className="block text-[11px] text-slate-500"
          >
            自定义分组键函数（相同计算结果实体编入同一组）
          </label>
          <input
            id="batch-match-formula"
            type="text"
            value={cfg.matchFormula ?? ''}
            onChange={(e) => updateCfg({ matchFormula: e.target.value })}
            placeholder="例如: attr.priority >= 2 ? 1 : 0"
            className={`w-full h-8 px-2.5 text-xs font-mono border rounded-md ${
              batchFormulaErr ? 'border-rose-400' : 'border-slate-200'
            }`}
          />
          {batchFormulaErr && (
            <p className="text-[10px] text-rose-600">{batchFormulaErr}</p>
          )}
        </div>
      )}

      {cfg.rule === 'empirical' && (
        <EmpiricalDataEditor
          idPrefix={`batch-emp-${node.id}`}
          label="实测分组编码序列"
          value={cfg.matchEmpirical}
          onChange={(matchEmpirical) => updateCfg({ matchEmpirical })}
          hint="相同数值的实体将归为一组，凑满 Batch Size 后自动打包放行。"
        />
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="batch-rep-type"
            className="block text-[11px] text-slate-500 mb-1"
          >
            打包后实体名称
          </label>
          <input
            id="batch-rep-type"
            type="text"
            value={cfg.representativeType}
            onChange={(e) => updateCfg({ representativeType: e.target.value })}
            className="w-full h-8 px-2 text-xs border border-slate-200 rounded-md"
          />
        </div>
        <div>
          <label
            htmlFor="batch-attr-rule"
            className="block text-[11px] text-slate-500 mb-1"
          >
            代表属性保留方式
          </label>
          <select
            id="batch-attr-rule"
            value={cfg.attributeRule}
            onChange={(e) =>
              updateCfg({
                attributeRule: e.target.value as BatchNode['config']['attributeRule'],
              })
            }
            className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
          >
            <option value="first">继承首个实体</option>
            <option value="last">继承末个实体</option>
            <option value="sum">数值属性求和</option>
          </select>
        </div>
      </div>
    </div>
  );
}

function DisbatchInspectorSection({
  node,
  knownFormulaVars,
  onUpdate,
}: {
  node: DisbatchNode;
  knownFormulaVars: string[];
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<DisbatchNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const dupMode =
    cfg.duplicateMode ?? (cfg.duplicateFormula?.trim() ? 'formula' : 'count');

  const dupFormulaErr =
    cfg.mode === 'duplicate' && dupMode === 'formula' && cfg.duplicateFormula?.trim()
      ? validateSafeFormula(cfg.duplicateFormula, knownFormulaVars, {
          allowUnknownAttr: true,
        })
      : null;

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="disbatch-mode"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          拆包 / 分离模式
        </label>
        <select
          id="disbatch-mode"
          value={cfg.mode}
          onChange={(e) =>
            updateCfg({ mode: e.target.value as DisbatchNode['config']['mode'] })
          }
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="split-batch">拆分已有批次 / 载体下客 (Split Batch)</option>
          <option value="duplicate">复制分离原始实体 (Duplicate Original)</option>
        </select>
      </div>

      {cfg.mode === 'split-batch' ? (
        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.inheritBatchAttributes}
            onChange={(e) =>
              updateCfg({ inheritBatchAttributes: e.target.checked })
            }
            className="rounded border-slate-300 text-blue-600"
          />
          <span>子实体继承打包期间被修改的批次属性</span>
        </label>
      ) : (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="disbatch-dup-mode"
              className="block text-[11px] text-slate-500 mb-1"
            >
              复制份数来源
            </label>
            <select
              id="disbatch-dup-mode"
              value={dupMode}
              onChange={(e) => {
                const nextDupMode = e.target.value as 'count' | 'formula' | 'empirical';
                updateCfg({
                  duplicateMode: nextDupMode,
                  duplicateEmpirical:
                    nextDupMode === 'empirical'
                      ? cfg.duplicateEmpirical ?? {
                          mode: 'sequence-loop',
                          values: [1, 2, 1, 3, 2],
                        }
                      : cfg.duplicateEmpirical,
                });
              }}
              className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="count">固定复制份数 (Fixed Count)</option>
              <option value="formula">自定义公式 (Formula)</option>
              <option value="empirical">导入实测复制份数 (Empirical)</option>
            </select>
          </div>

          {dupMode === 'count' && (
            <div>
              <label
                htmlFor="disbatch-dup-count"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                额外复制份数
              </label>
              <input
                id="disbatch-dup-count"
                type="number"
                min={1}
                max={20}
                value={cfg.duplicateCount}
                onChange={(e) =>
                  updateCfg({
                    duplicateCount: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
              />
            </div>
          )}

          {dupMode === 'formula' && (
            <div className="space-y-1">
              <label
                htmlFor="disbatch-dup-formula"
                className="block text-[11px] text-slate-500"
              >
                动态复制份数函数
              </label>
              <input
                id="disbatch-dup-formula"
                type="text"
                value={cfg.duplicateFormula ?? ''}
                onChange={(e) => updateCfg({ duplicateFormula: e.target.value })}
                placeholder="如: max(1, attr.priority)"
                className={`w-full h-8 px-2.5 text-xs font-mono border rounded-md ${
                  dupFormulaErr ? 'border-rose-400' : 'border-slate-200'
                }`}
              />
              {dupFormulaErr && (
                <p className="text-[10px] text-rose-600">{dupFormulaErr}</p>
              )}
            </div>
          )}

          {dupMode === 'empirical' && (
            <EmpiricalDataEditor
              idPrefix={`disbatch-emp-${node.id}`}
              label="实测复制份数序列"
              value={cfg.duplicateEmpirical}
              onChange={(duplicateEmpirical) => updateCfg({ duplicateEmpirical })}
              hint="每次进入拆包模块时，取对应实测整数份数生成下游子实体。"
            />
          )}
        </div>
      )}
    </div>
  );
}

function HoldInspectorSection({
  node,
  resources,
  timeUnit,
  knownFormulaVars,
  onUpdate,
}: {
  node: HoldNode;
  resources: ResourceDef[];
  timeUnit: SimSettings['timeUnit'];
  knownFormulaVars: string[];
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<HoldNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const holdFormulaErr =
    cfg.mode === 'formula'
      ? validateSafeFormula(cfg.releaseFormula || '', knownFormulaVars, {
          allowUnknownAttr: true,
        })
      : null;

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="hold-mode"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          放行触发方式 (Hold Type)
        </label>
        <select
          id="hold-mode"
          value={cfg.mode}
          onChange={(e) => {
            const nextMode = e.target.value as HoldMode;
            updateCfg({
              mode: nextMode,
              releaseFormula:
                nextMode === 'formula'
                  ? cfg.releaseFormula ?? 'queueLen >= 3 || wip < 8'
                  : cfg.releaseFormula,
              releaseEmpirical:
                nextMode === 'empirical'
                  ? cfg.releaseEmpirical ?? {
                      mode: 'sequence-loop',
                      values: [1, 0, 1, 1, 0, 1],
                    }
                  : cfg.releaseEmpirical,
            });
          }}
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="wait-for-pickup">等待 Pick-Up 拾取 (候车/货架)</option>
          <option value="resource-available">扫描条件: 指定资源空闲时放行</option>
          <option value="queue-threshold">扫描条件: 队列凑满阈值放行</option>
          <option value="wip-below">扫描条件: 下游 WIP 低于上限放行</option>
          <option value="clock-interval">定时闸门: 固定时间周期放行</option>
          <option value="formula">自定义放行条件 (Custom Formula)</option>
          <option value="empirical">实测放行条件 (Empirical Trace &gt; 0)</option>
        </select>
      </div>

      <div>
        <label
          htmlFor="hold-queue-rule"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          队列排序规则 (Queue Discipline)
        </label>
        <select
          id="hold-queue-rule"
          value={cfg.queueDiscipline}
          onChange={(e) =>
            updateCfg({ queueDiscipline: e.target.value as QueueDiscipline })
          }
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="fifo">FIFO (先到先服务)</option>
          <option value="lifo">LIFO (后到先服务)</option>
          <option value="priority-high">按属性高值优先 (Priority High)</option>
          <option value="priority-low">按属性低值优先 (Priority Low)</option>
        </select>
      </div>

      {(cfg.queueDiscipline === 'priority-high' ||
        cfg.queueDiscipline === 'priority-low') && (
        <div>
          <label
            htmlFor="hold-prio-attr"
            className="block text-[11px] text-slate-500 mb-1"
          >
            优先级属性名
          </label>
          <input
            id="hold-prio-attr"
            type="text"
            value={cfg.priorityAttribute}
            onChange={(e) => updateCfg({ priorityAttribute: e.target.value })}
            className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
          />
        </div>
      )}

      {cfg.mode === 'resource-available' && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <div>
            <label
              htmlFor="hold-res"
              className="block text-[11px] text-slate-500 mb-1"
            >
              监控目标资源
            </label>
            <select
              id="hold-res"
              value={cfg.resourceId}
              onChange={(e) => updateCfg({ resourceId: e.target.value })}
              className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
            >
              <option value="">-- 请选择资源 --</option>
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} (容量 {r.capacity})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="hold-thresh-res"
                className="block text-[11px] text-slate-500 mb-1"
              >
                最少空闲数
              </label>
              <input
                id="hold-thresh-res"
                type="number"
                min={1}
                value={cfg.threshold}
                onChange={(e) =>
                  updateCfg({ threshold: Math.max(1, Number(e.target.value) || 1) })
                }
                className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label
                htmlFor="hold-rel-limit"
                className="block text-[11px] text-slate-500 mb-1"
              >
                单次放行上限 (0=全放)
              </label>
              <input
                id="hold-rel-limit"
                type="number"
                min={0}
                value={cfg.releaseLimit}
                onChange={(e) =>
                  updateCfg({
                    releaseLimit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
          </div>
        </div>
      )}

      {(cfg.mode === 'queue-threshold' || cfg.mode === 'wip-below') && (
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
          <div>
            <label
              htmlFor="hold-thresh"
              className="block text-[11px] text-slate-500 mb-1"
            >
              {cfg.mode === 'queue-threshold' ? '放行队列阈值' : '下游 WIP 上限'}
            </label>
            <input
              id="hold-thresh"
              type="number"
              min={1}
              value={cfg.threshold}
              onChange={(e) =>
                updateCfg({ threshold: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label
              htmlFor="hold-limit-2"
              className="block text-[11px] text-slate-500 mb-1"
            >
              单次放行上限
            </label>
            <input
              id="hold-limit-2"
              type="number"
              min={0}
              value={cfg.releaseLimit}
              onChange={(e) =>
                updateCfg({
                  releaseLimit: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>
      )}

      {cfg.mode === 'clock-interval' && (
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
          <div>
            <label
              htmlFor="hold-interval"
              className="block text-[11px] text-slate-500 mb-1"
            >
              放行周期 ({timeUnit})
            </label>
            <input
              id="hold-interval"
              type="number"
              min={0.5}
              step={1}
              value={cfg.interval}
              onChange={(e) =>
                updateCfg({ interval: Math.max(0.5, Number(e.target.value) || 5) })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label
              htmlFor="hold-limit-3"
              className="block text-[11px] text-slate-500 mb-1"
            >
              单次放行 (0=全放)
            </label>
            <input
              id="hold-limit-3"
              type="number"
              min={0}
              value={cfg.releaseLimit}
              onChange={(e) =>
                updateCfg({
                  releaseLimit: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>
      )}

      {cfg.mode === 'formula' && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <div className="space-y-1">
            <label
              htmlFor="hold-release-formula"
              className="block text-[11px] text-slate-600 font-medium"
            >
              自定义放行判断公式 (&gt; 0 时放行队首实体)
            </label>
            <input
              id="hold-release-formula"
              type="text"
              value={cfg.releaseFormula ?? ''}
              onChange={(e) => updateCfg({ releaseFormula: e.target.value })}
              placeholder="如: queueLen >= 3 || attr.priority >= 3"
              className={`w-full h-8 px-2.5 text-xs font-mono border rounded-md ${
                holdFormulaErr ? 'border-rose-400' : 'border-slate-200'
              }`}
            />
            {holdFormulaErr && (
              <p className="text-[10px] text-rose-600">{holdFormulaErr}</p>
            )}
            <p className="text-[10px] text-slate-400">
              可用 <code className="font-mono">queueLen, wip, clock, attr.*</code> 等变量。
            </p>
          </div>
          <div>
            <label
              htmlFor="hold-limit-4"
              className="block text-[11px] text-slate-500 mb-1"
            >
              单次放行上限 (0=全放)
            </label>
            <input
              id="hold-limit-4"
              type="number"
              min={0}
              value={cfg.releaseLimit}
              onChange={(e) =>
                updateCfg({
                  releaseLimit: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>
      )}

      {cfg.mode === 'empirical' && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <EmpiricalDataEditor
            idPrefix={`hold-emp-${node.id}`}
            label="实测放行闸门信号 (>0 放行)"
            value={cfg.releaseEmpirical}
            onChange={(releaseEmpirical) => updateCfg({ releaseEmpirical })}
            hint="当读取到的样本值大于 0 时按单次放行上限放行排队实体。"
          />
          <div>
            <label
              htmlFor="hold-limit-5"
              className="block text-[11px] text-slate-500 mb-1"
            >
              单次放行上限 (0=全放)
            </label>
            <input
              id="hold-limit-5"
              type="number"
              min={0}
              value={cfg.releaseLimit}
              onChange={(e) =>
                updateCfg({
                  releaseLimit: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full h-8 px-2 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function PickupInspectorSection({
  node,
  allNodes,
  timeUnit,
  knownFormulaVars,
  onUpdate,
}: {
  node: PickupNode;
  allNodes: SimNode[];
  timeUnit: SimSettings['timeUnit'];
  knownFormulaVars: string[];
  onUpdate: (next: SimNode) => void;
}) {
  const cfg = node.config;
  const updateCfg = (patch: Partial<PickupNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });
  const holdNodes = allNodes.filter((n) => n.type === 'hold');

  const dwellMode =
    cfg.dwellMode ?? (cfg.dwellFormula?.trim() ? 'formula' : 'fixed');

  const dwellFormulaErr =
    dwellMode === 'formula' && cfg.dwellFormula?.trim()
      ? validateSafeFormula(cfg.dwellFormula, knownFormulaVars, {
          allowUnknownAttr: true,
        })
      : null;

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="pickup-hold"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          关联拾取队列 (Target Hold Queue)
        </label>
        <select
          id="pickup-hold"
          value={cfg.targetHoldNodeId}
          onChange={(e) => updateCfg({ targetHoldNodeId: e.target.value })}
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="">-- 请选择 Hold 模块 --</option>
          {holdNodes.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label
            htmlFor="pickup-max"
            className="block text-[11px] text-slate-500 mb-1"
          >
            最大拾取量 (Max Qty)
          </label>
          <input
            id="pickup-max"
            type="number"
            min={1}
            max={200}
            value={cfg.maxQuantity}
            onChange={(e) =>
              updateCfg({ maxQuantity: Math.max(1, Number(e.target.value) || 1) })
            }
            className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
        <div>
          <label
            htmlFor="pickup-dwell-mode"
            className="block text-[11px] text-slate-500 mb-1"
          >
            装卸耗时方式
          </label>
          <select
            id="pickup-dwell-mode"
            value={dwellMode}
            onChange={(e) => {
              const nextM = e.target.value as 'fixed' | 'formula' | 'empirical';
              updateCfg({
                dwellMode: nextM,
                dwellEmpirical:
                  nextM === 'empirical'
                    ? cfg.dwellEmpirical ?? {
                        mode: 'random-sample',
                        values: [0.8, 1.2, 1.0, 1.5, 0.9],
                      }
                    : cfg.dwellEmpirical,
              });
            }}
            className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
          >
            <option value="fixed">固定停靠耗时</option>
            <option value="formula">动态耗时公式</option>
            <option value="empirical">导入实测耗时</option>
          </select>
        </div>
      </div>

      {dwellMode === 'fixed' && (
        <div>
          <label
            htmlFor="pickup-dwell"
            className="block text-[11px] text-slate-500 mb-1"
          >
            固定停靠耗时 ({timeUnit})
          </label>
          <input
            id="pickup-dwell"
            type="number"
            min={0}
            step={0.5}
            value={cfg.dwellTime}
            onChange={(e) =>
              updateCfg({ dwellTime: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-full h-8 px-2 text-xs font-mono tabular-nums border border-slate-200 rounded-md"
          />
        </div>
      )}

      {dwellMode === 'formula' && (
        <div className="space-y-1">
          <label
            htmlFor="pickup-dwell-formula"
            className="block text-[11px] text-slate-500"
          >
            动态装卸耗时公式 ({timeUnit})
          </label>
          <input
            id="pickup-dwell-formula"
            type="text"
            value={cfg.dwellFormula ?? ''}
            onChange={(e) => updateCfg({ dwellFormula: e.target.value })}
            placeholder="如: 0.5 + 0.2 * batchSize"
            className={`w-full h-8 px-2.5 text-xs font-mono border rounded-md ${
              dwellFormulaErr ? 'border-rose-400' : 'border-slate-200'
            }`}
          />
          {dwellFormulaErr && (
            <p className="text-[10px] text-rose-600">{dwellFormulaErr}</p>
          )}
        </div>
      )}

      {dwellMode === 'empirical' && (
        <EmpiricalDataEditor
          idPrefix={`pickup-emp-${node.id}`}
          label="实测装卸停靠耗时"
          unit={timeUnit}
          value={cfg.dwellEmpirical}
          onChange={(dwellEmpirical) => updateCfg({ dwellEmpirical })}
        />
      )}

      <div>
        <label
          htmlFor="pickup-mode"
          className="block text-xs font-medium text-slate-600 mb-1"
        >
          拾取后承载方式
        </label>
        <select
          id="pickup-mode"
          value={cfg.pickupMode}
          onChange={(e) =>
            updateCfg({
              pickupMode: e.target.value as PickupNode['config']['pickupMode'],
            })
          }
          className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
        >
          <option value="batch-into-carrier">
            装入载体随行 (后续由 Disbatch 下客/拆包)
          </option>
          <option value="release-together">协同放行流向下游</option>
        </select>
      </div>

      <div>
        <label
          htmlFor="pickup-load-attr"
          className="block text-[11px] text-slate-500 mb-1"
        >
          记录实载数量的载体属性名
        </label>
        <input
          id="pickup-load-attr"
          type="text"
          value={cfg.loadCountAttribute}
          onChange={(e) => updateCfg({ loadCountAttribute: e.target.value })}
          placeholder="例如: onboardPax"
          className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md"
        />
      </div>
    </div>
  );
}

function OutputInspectorSection({
  node,
  snapshot,
  timeUnit,
  onUpdate,
  onOpenEntityRecords,
}: {
  node: OutputNode;
  snapshot: SimSnapshot;
  timeUnit: SimSettings['timeUnit'];
  onUpdate: (next: SimNode) => void;
  onOpenEntityRecords?: () => void;
}) {
  const recentNodeRecords = useMemo(
    () =>
      (snapshot.entityRecords ?? [])
        .filter((r) => r.status === 'disposed' && (!r.outputNodeId || r.outputNodeId === node.id))
        .slice(-5)
        .reverse(),
    [snapshot.entityRecords, node.id]
  );

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
        <input
          type="checkbox"
          checked={node.config.recordStats}
          onChange={(e) =>
            onUpdate({
              ...node,
              config: { recordStats: e.target.checked },
            })
          }
          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <span>计入系统实体周期与吞吐统计 (Record Entity Statistics)</span>
      </label>
      <p className="text-[11px] text-slate-500 leading-relaxed">
        实体进入 Output (Dispose) 模块后将释放残留占用资源、记录从创建到离开的总驻留周期 (Cycle Time) 并生成单实体明细输出记录。
      </p>

      <div className="pt-2 border-t border-slate-100 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700">
            最近输出实体明细 ({recentNodeRecords.length})
          </span>
          {onOpenEntityRecords && (
            <button
              type="button"
              onClick={onOpenEntityRecords}
              className="text-[11px] font-medium text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              查看完整 Output 表 →
            </button>
          )}
        </div>
        {recentNodeRecords.length === 0 ? (
          <p className="text-[11px] text-slate-400">运行仿真后，此处显示最新完工离开的实体明细。</p>
        ) : (
          <div className="space-y-1.5">
            {recentNodeRecords.map((rec) => (
              <div
                key={rec.id}
                className="p-2 rounded border border-slate-200 bg-slate-50/70 text-[11px] space-y-0.5"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-semibold text-slate-800">
                    #{rec.id} {rec.entityType}
                  </span>
                  <span className="text-emerald-700">
                    周期 {rec.cycleTime.toFixed(2)} {timeUnit}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  等待 {rec.waitTime.toFixed(2)} · 服务 {rec.serviceTime.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function VariableInspectorSection({
  node,
  variables,
  knownFormulaVars,
  snapshot,
  onUpdate,
  onUpdateVariables,
}: {
  node: VariableNode;
  variables: GlobalVariableDef[];
  knownFormulaVars: string[];
  snapshot: SimSnapshot;
  onUpdate: (next: SimNode) => void;
  onUpdateVariables?: (next: GlobalVariableDef[]) => void;
}) {
  const rules = node.config.rules;
  const setRules = (nextRules: VariableRule[]) =>
    onUpdate({ ...node, config: { rules: nextRules } });

  const knownVarNames = knownFormulaVars;

  const addRule = () => {
    const defaultVar =
      variables.find((v) => v.kind === 'accumulator')?.name ??
      variables[0]?.name ??
      'totalCost';
    setRules([
      ...rules,
      {
        id: `vr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        variableName: defaultVar,
        operator: 'add',
        value: 10,
        expression: '',
      },
    ]);
  };

  const quickCreateGlobalVar = (varName: string) => {
    if (!onUpdateVariables || !varName.trim()) return;
    if (variables.some((v) => v.name === varName.trim())) return;
    onUpdateVariables([
      ...variables,
      {
        id: `gv-${Date.now()}`,
        name: varName.trim(),
        label: varName.trim(),
        initialValue: 0,
        unit: '¥',
        kind: 'accumulator',
      },
    ]);
  };

  return (
    <div className="space-y-4">
      <div className="p-2.5 rounded-md bg-sky-50/70 border border-sky-200/80 text-[11px] text-sky-900 leading-relaxed">
        实体流经此模块时，按顺序更新系统全局变量（如累加营收、原料成本、超时罚金等）。公式中可直接引用全局变量名、<code className="font-mono">clock</code>、<code className="font-mono">cycleTime</code> 或实体属性 <code className="font-mono">attr.xxx</code>。
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700">
            变量更新规则 ({rules.length})
          </span>
          <button
            type="button"
            onClick={addRule}
            className="text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增规则</span>
          </button>
        </div>

        {rules.length === 0 ? (
          <p className="text-xs text-slate-400">
            暂无更新规则，点击“新增规则”配置全局变量计算逻辑。
          </p>
        ) : (
          <div className="space-y-2.5">
            {rules.map((rule, idx) => {
              const updateRule = (patch: Partial<VariableRule>) => {
                const next = [...rules];
                next[idx] = { ...rule, ...patch };
                setRules(next);
              };
              const isDefined = variables.some((v) => v.name === rule.variableName);
              const formulaErr =
                rule.operator === 'formula'
                  ? validateSafeFormula(rule.expression || '', knownVarNames, {
                      allowUnknownAttr: true,
                    })
                  : null;
              const liveVal = snapshot.variables?.[rule.variableName];

              return (
                <div
                  key={rule.id}
                  className="p-2.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-2"
                >
                  <div className="flex items-center gap-1.5">
                    {variables.length > 0 ? (
                      <select
                        aria-label={`选择全局变量 ${idx + 1}`}
                        value={isDefined ? rule.variableName : '__custom__'}
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            updateRule({ variableName: e.target.value });
                          }
                        }}
                        className="flex-1 min-w-0 h-7 px-1.5 text-xs font-mono bg-white border border-slate-200 rounded"
                      >
                        {variables.map((v) => (
                          <option key={v.id} value={v.name}>
                            {v.name} ({v.label})
                          </option>
                        ))}
                        {!isDefined && (
                          <option value="__custom__">{rule.variableName} (未注册)</option>
                        )}
                      </select>
                    ) : (
                      <input
                        type="text"
                        aria-label={`目标变量名 ${idx + 1}`}
                        value={rule.variableName}
                        onChange={(e) =>
                          updateRule({
                            variableName: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                          })
                        }
                        placeholder="变量名"
                        className="flex-1 h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                      />
                    )}
                    <select
                      aria-label={`变量运算 ${idx + 1}`}
                      value={rule.operator}
                      onChange={(e) => {
                        const op = e.target.value as VariableRule['operator'];
                        updateRule({
                          operator: op,
                          empirical:
                            op === 'empirical'
                              ? rule.empirical ?? {
                                  mode: 'sequence-loop',
                                  values: [10, 12, 15, 11, 14],
                                }
                              : rule.empirical,
                        });
                      }}
                      className="w-24 h-7 px-1 text-xs bg-white border border-slate-200 rounded"
                    >
                      <option value="add">累加 (+=)</option>
                      <option value="sub">扣减 (-=)</option>
                      <option value="set">设为 (=)</option>
                      <option value="mul">倍乘 (*=)</option>
                      <option value="formula">公式 (=)</option>
                      <option value="empirical">实测数据 (Import)</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`删除变量规则 ${idx + 1}`}
                      onClick={() => setRules(rules.filter((r) => r.id !== rule.id))}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {rule.operator === 'formula' ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        aria-label={`变量公式 ${idx + 1}`}
                        value={rule.expression ?? ''}
                        onChange={(e) => updateRule({ expression: e.target.value })}
                        placeholder="如: totalRevenue + unitRevenue - materialCost"
                        className={`w-full h-7 px-2 text-xs font-mono bg-white border rounded ${
                          formulaErr ? 'border-rose-400' : 'border-slate-200'
                        }`}
                      />
                      {formulaErr && (
                        <p className="text-[10px] text-rose-600">{formulaErr}</p>
                      )}
                    </div>
                  ) : rule.operator === 'empirical' ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-slate-500">实测写入方式</span>
                        <select
                          aria-label={`实测写入方式 ${idx + 1}`}
                          value={rule.empiricalOp ?? 'set'}
                          onChange={(e) =>
                            updateRule({ empiricalOp: e.target.value as 'set' | 'add' })
                          }
                          className="h-6 px-1.5 text-[10px] bg-white border border-slate-200 rounded"
                        >
                          <option value="set">设为 (=)</option>
                          <option value="add">累加 (+=)</option>
                        </select>
                      </div>
                      <EmpiricalDataEditor
                        idPrefix={`var-emp-${rule.id}`}
                        label={`${rule.variableName || '变量'} 实测序列`}
                        value={rule.empirical}
                        onChange={(empirical) => updateRule({ empirical })}
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        aria-label={`变量变动值 ${idx + 1}`}
                        step="any"
                        value={rule.value}
                        onChange={(e) =>
                          updateRule({ value: Number(e.target.value) || 0 })
                        }
                        className="flex-1 h-7 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded"
                      />
                      {liveVal !== undefined && (
                        <span className="text-[11px] font-mono tabular-nums text-sky-700 shrink-0">
                          当前 {liveVal.toFixed(1)}
                        </span>
                      )}
                    </div>
                  )}

                  {!isDefined && onUpdateVariables && rule.variableName.trim() && (
                    <button
                      type="button"
                      onClick={() => quickCreateGlobalVar(rule.variableName)}
                      className="text-[11px] text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                    >
                      + 将 “{rule.variableName}” 注册为全局变量
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const CUSTOM_FUNCTION_PRESETS: Array<{
  title: string;
  functionName: string;
  description: string;
  delayExpression: string;
  statements: Omit<CustomStatement, 'id'>[];
  requiredVariables?: Array<Omit<GlobalVariableDef, 'id'>>;
}> = [
  {
    title: '单件利润核算',
    functionName: 'profitLedger',
    description: '累加单件营收并按优先级计算加急附加费',
    delayExpression: '',
    statements: [
      {
        targetType: 'variable',
        targetKey: 'totalRevenue',
        expression: 'totalRevenue + max(unitRevenue, 20) + if(attr.priority >= 2, 15, 0)',
      },
      {
        targetType: 'attribute',
        targetKey: 'billed',
        expression: '1',
      },
    ],
    requiredVariables: [
      {
        name: 'unitRevenue',
        label: '单件基础营收',
        initialValue: 35,
        unit: '¥',
        kind: 'parameter',
      },
      {
        name: 'totalRevenue',
        label: '累计营收',
        initialValue: 0,
        unit: '¥',
        kind: 'accumulator',
      },
    ],
  },
  {
    title: '等待超时提权与罚金',
    functionName: 'slaEscalation',
    description: '实体驻留超过 15 分钟时提升优先级并记超时罚金',
    delayExpression: '',
    statements: [
      {
        targetType: 'attribute',
        targetKey: 'priority',
        expression: 'if(cycleTime > 15, attr.priority + 5, attr.priority)',
      },
      {
        targetType: 'variable',
        targetKey: 'totalPenalty',
        expression: 'totalPenalty + if(cycleTime > 15, 25, 0)',
      },
    ],
    requiredVariables: [
      {
        name: 'totalPenalty',
        label: '超时累计罚金',
        initialValue: 0,
        unit: '¥',
        kind: 'accumulator',
      },
    ],
  },
  {
    title: '按批次动态耗时',
    functionName: 'dynamicInspection',
    description: '依据实体批量与优先级动态计算检验耗时',
    delayExpression: 'clamp(1.2 + 0.4 * batchSize - 0.1 * attr.priority, 0.5, 10)',
    statements: [
      {
        targetType: 'attribute',
        targetKey: 'inspected',
        expression: '1',
      },
    ],
  },
];

function CustomInspectorSection({
  node,
  variables,
  knownFormulaVars,
  formulaSampleVars,
  timeUnit,
  onUpdate,
  onUpdateVariables,
  onSaveCustomTemplate,
}: {
  node: CustomNode;
  variables: GlobalVariableDef[];
  knownFormulaVars: string[];
  formulaSampleVars: Record<string, number>;
  timeUnit: SimSettings['timeUnit'];
  onUpdate: (next: SimNode) => void;
  onUpdateVariables?: (next: GlobalVariableDef[]) => void;
  onSaveCustomTemplate?: (tpl: CustomModuleTemplate) => void;
}) {
  const [savedToast, setSavedToast] = useState(false);
  const cfg = node.config;
  const updateCfg = (patch: Partial<CustomNode['config']>) =>
    onUpdate({ ...node, config: { ...cfg, ...patch } });

  const definedVarSet = new Set(variables.map((v) => v.name));

  const quickRegisterGlobalVar = (varName: string) => {
    if (!onUpdateVariables || !varName.trim()) return;
    const clean = varName.trim();
    if (definedVarSet.has(clean)) return;
    const isParam = /price|cost|fee|rate|unit|budget|limit/i.test(clean);
    onUpdateVariables([
      ...variables,
      {
        id: `gv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        name: clean,
        label: clean,
        initialValue: isParam ? 30 : 0,
        unit: '¥',
        kind: isParam ? 'parameter' : 'accumulator',
      },
    ]);
  };

  // Sequential scope tracking matching DiscreteEventEngine.validateModel
  const statementEvaluations = (() => {
    const scope = new Set<string>(knownFormulaVars);
    return cfg.statements.map((st) => {
      const scopeList = Array.from(scope);
      const isEmp = st.mode === 'empirical';
      const err = isEmp
        ? null
        : validateSafeFormula(st.expression, scopeList, {
            allowUnknownAttr: true,
          });

      const missingGlobals = new Set<string>();
      if (!isEmp) {
        const refs = extractReferencedIdentifiers(st.expression);
        for (const id of refs) {
          if (id.startsWith('attr.') || id.startsWith('attr_')) continue;
          if (!scope.has(id)) {
            missingGlobals.add(id);
          }
        }
      }
      if (
        st.targetType === 'variable' &&
        st.targetKey.trim() &&
        !definedVarSet.has(st.targetKey.trim())
      ) {
        missingGlobals.add(st.targetKey.trim());
      }

      const key = st.targetKey.trim();
      if (key) {
        if (st.targetType === 'variable') {
          scope.add(key);
        } else {
          scope.add(`attr.${key}`);
          scope.add(`attr_${key}`);
          scope.add(key);
        }
      }

      return { err, missingGlobals: Array.from(missingGlobals), scopeAfter: Array.from(scope) };
    });
  })();

  const finalScopeVars =
    statementEvaluations.length > 0
      ? statementEvaluations[statementEvaluations.length - 1].scopeAfter
      : knownFormulaVars;

  const isDelayEmp = cfg.delayMode === 'empirical';
  const delayErr =
    !isDelayEmp && cfg.delayExpression.trim()
      ? validateSafeFormula(cfg.delayExpression, finalScopeVars, {
          allowUnknownAttr: true,
        })
      : null;

  const delayMissingGlobals =
    !isDelayEmp && cfg.delayExpression.trim()
      ? extractReferencedIdentifiers(cfg.delayExpression).filter(
          (id) =>
            !id.startsWith('attr.') &&
            !id.startsWith('attr_') &&
            !finalScopeVars.includes(id)
        )
      : [];

  const addStatement = () => {
    const nextStmt: CustomStatement = {
      id: `cs-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      targetType: 'attribute',
      targetKey: 'score',
      mode: 'formula',
      expression: 'attr.priority * 10 + cycleTime',
    };
    updateCfg({ statements: [...cfg.statements, nextStmt] });
  };

  // Dry-run preview with synced entity + model context
  const samplePreview = (() => {
    const ctx: Record<string, number> = {
      clock: 60,
      wip: 4,
      created: 20,
      disposed: 16,
      arrivals: 20,
      entityId: 12,
      entityWait: 6.2,
      waitTime: 6.2,
      entityService: 5.0,
      entityAge: 18.5,
      cycleTime: 18.5,
      batchSize: 1,
      queueLen: 2,
      'attr.priority': 2,
      attr_priority: 2,
      priority: 2,
      ...formulaSampleVars,
    };
    for (const v of variables) {
      ctx[v.name] = v.initialValue;
    }
    const outputs: Array<{ target: string; value: string; error?: boolean }> = [];
    for (const st of cfg.statements) {
      const key = st.targetKey.trim();
      const displayTarget = st.targetType === 'attribute' ? `attr.${key}` : key;
      const effType =
        st.numberType ??
        (st.targetType === 'variable'
          ? variables.find((v) => v.name === key)?.numberType
          : undefined);
      if (st.mode === 'empirical') {
        const vals = st.empirical?.values ?? [];
        const previewNum = vals[0] ?? 0;
        const formatted =
          effType === 'integer' ? Math.round(previewNum) : Number(previewNum.toFixed(2));
        if (key) {
          if (st.targetType === 'attribute') {
            ctx[`attr.${key}`] = formatted;
            ctx[`attr_${key}`] = formatted;
            ctx[key] = formatted;
          } else {
            ctx[key] = formatted;
          }
        }
        outputs.push({
          target: displayTarget,
          value: `${formatted} (实测首条, 共${vals.length}条)`,
        });
        continue;
      }
      try {
        const val = evaluateSafeFormula(st.expression, ctx, {
          allowUnknownAttr: true,
        });
        const formatted =
          effType === 'integer' ? Math.round(val) : Number(val.toFixed(2));
        if (key) {
          if (st.targetType === 'attribute') {
            ctx[`attr.${key}`] = formatted;
            ctx[`attr_${key}`] = formatted;
            ctx[key] = formatted;
          } else {
            ctx[key] = formatted;
          }
        }
        outputs.push({
          target: displayTarget,
          value: effType === 'integer' ? String(formatted) : val.toFixed(2),
        });
      } catch (err) {
        outputs.push({
          target: `${st.targetType === 'attribute' ? 'attr.' : ''}${st.targetKey}`,
          value: err instanceof Error ? err.message : '语法错误',
          error: true,
        });
      }
    }
    let delayText: string | null = null;
    let delayIsError = false;
    if (isDelayEmp) {
      const vals = cfg.delayEmpirical?.values ?? [];
      delayText =
        vals.length > 0
          ? `${vals[0].toFixed(2)} ${timeUnit} (实测首条, 共${vals.length}条)`
          : '未导入数据';
    } else if (cfg.delayExpression.trim()) {
      try {
        delayText = `${Math.max(
          0,
          evaluateSafeFormula(cfg.delayExpression, ctx, { allowUnknownAttr: true })
        ).toFixed(2)} ${timeUnit}`;
      } catch (err) {
        delayText = err instanceof Error ? err.message : '公式错误';
        delayIsError = true;
      }
    }
    return { outputs, delayText, delayIsError };
  })();

  const handleApplyPreset = (p: (typeof CUSTOM_FUNCTION_PRESETS)[number]) => {
    if (onUpdateVariables && p.requiredVariables && p.requiredVariables.length > 0) {
      const additions: GlobalVariableDef[] = [];
      for (const req of p.requiredVariables) {
        if (!variables.some((v) => v.name === req.name)) {
          additions.push({
            ...req,
            id: `gv-${Date.now()}-${additions.length}`,
          });
        }
      }
      if (additions.length > 0) {
        onUpdateVariables([...variables, ...additions]);
      }
    }
    updateCfg({
      functionName: p.functionName,
      description: p.description,
      delayExpression: p.delayExpression,
      statements: p.statements.map((s, i) => ({
        ...s,
        id: `cs-${Date.now()}-${i}`,
      })),
    });
  };

  const handleSaveTemplate = () => {
    if (!onSaveCustomTemplate) return;
    onSaveCustomTemplate({
      id: `tpl-${Date.now()}`,
      name: node.name || cfg.functionName || '自定义模块',
      config: JSON.parse(JSON.stringify(cfg)),
    });
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <div>
          <label
            htmlFor="custom-fn-name"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            功能函数名 (Function Name)
          </label>
          <input
            id="custom-fn-name"
            type="text"
            value={cfg.functionName}
            onChange={(e) =>
              updateCfg({
                functionName: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
              })
            }
            placeholder="例如: calcProfit"
            className="w-full h-8 px-2.5 text-xs font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label
            htmlFor="custom-fn-desc"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            逻辑说明
          </label>
          <input
            id="custom-fn-desc"
            type="text"
            value={cfg.description}
            onChange={(e) => updateCfg({ description: e.target.value })}
            placeholder="描述该自定义模块完成的业务规则"
            className="w-full h-8 px-2.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Built-in Function Presets */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-medium text-slate-500">
          一键套用常用逻辑函数（自动补全所需全局变量）
        </span>
        <div className="flex flex-wrap gap-1.5">
          {CUSTOM_FUNCTION_PRESETS.map((p) => (
            <button
              key={p.functionName}
              type="button"
              onClick={() => handleApplyPreset(p)}
              className="px-2 py-1 text-[11px] rounded border border-slate-200 bg-slate-50 hover:bg-fuchsia-50 hover:border-fuchsia-300 text-slate-700 cursor-pointer"
            >
              {p.title}
            </button>
          ))}
        </div>
      </div>

      {/* Statements */}
      <div className="pt-3 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-700 flex items-center gap-1">
            <Code2 className="w-3.5 h-3.5 text-fuchsia-600" />
            <span>函数执行语句 ({cfg.statements.length})</span>
          </span>
          <button
            type="button"
            onClick={addStatement}
            className="text-xs text-blue-600 hover:text-blue-800 font-medium flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加语句</span>
          </button>
        </div>

        <p className="text-[10px] text-slate-500 leading-relaxed">
          支持四则、取模 <code className="font-mono">%</code>、逻辑 <code className="font-mono">&amp;&amp; || !</code>、三元 <code className="font-mono">?:</code> 与函数 <code className="font-mono">if/min/max/clamp/sqrt/pow/uniform/normal</code>。内置变量：<code className="font-mono">clock, wip, arrivals, cycleTime, waitTime, batchSize, attr.*</code>。
        </p>

        {cfg.statements.length === 0 ? (
          <p className="text-xs text-slate-400">暂无执行语句。</p>
        ) : (
          <div className="space-y-2">
            {cfg.statements.map((st, idx) => {
              const patchStmt = (patch: Partial<CustomStatement>) => {
                const next = [...cfg.statements];
                next[idx] = { ...st, ...patch };
                updateCfg({ statements: next });
              };
              const stmtEval = statementEvaluations[idx];
              const stmtErr = stmtEval?.err ?? null;
              const missingVars = stmtEval?.missingGlobals ?? [];
              return (
                <div
                  key={st.id}
                  className="p-2 rounded border border-slate-200 bg-slate-50/70 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label={`语句 ${idx + 1} 作用域`}
                      value={st.targetType}
                      onChange={(e) =>
                        patchStmt({
                          targetType: e.target.value as CustomStatement['targetType'],
                        })
                      }
                      className="h-7 px-1.5 text-[11px] bg-white border border-slate-200 rounded"
                    >
                      <option value="attribute">实体属性</option>
                      <option value="variable">全局变量</option>
                    </select>
                    <input
                      type="text"
                      aria-label={`语句 ${idx + 1} 目标名`}
                      value={st.targetKey}
                      onChange={(e) =>
                        patchStmt({
                          targetKey: e.target.value.replace(/[^A-Za-z0-9_]/g, ''),
                        })
                      }
                      placeholder="目标名"
                      className="flex-1 min-w-0 h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded"
                    />
                    <select
                      aria-label={`语句 ${idx + 1} 数值属性`}
                      value={st.numberType === 'integer' ? 'integer' : 'decimal'}
                      onChange={(e) =>
                        patchStmt({
                          numberType: e.target.value as NumberType,
                        })
                      }
                      className="h-7 px-1 text-[10px] bg-white border border-slate-200 rounded shrink-0"
                    >
                      <option value="decimal">小数</option>
                      <option value="integer">整数</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`删除语句 ${idx + 1}`}
                      onClick={() =>
                        updateCfg({
                          statements: cfg.statements.filter((item) => item.id !== st.id),
                        })
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="inline-flex bg-slate-100 p-0.5 rounded">
                      <button
                        type="button"
                        onClick={() => patchStmt({ mode: 'formula' })}
                        className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${
                          st.mode !== 'empirical'
                            ? 'bg-white text-slate-900 shadow-2xs font-medium'
                            : 'text-slate-600'
                        }`}
                      >
                        公式表达式
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchStmt({
                            mode: 'empirical',
                            empirical: st.empirical ?? {
                              mode: 'sequence-loop',
                              values: [1, 2, 1.5, 3, 2],
                            },
                          })
                        }
                        className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${
                          st.mode === 'empirical'
                            ? 'bg-white text-blue-700 shadow-2xs font-medium'
                            : 'text-slate-600'
                        }`}
                      >
                        导入实测数据
                      </button>
                    </div>
                  </div>
                  {st.mode === 'empirical' ? (
                    <EmpiricalDataEditor
                      idPrefix={`custom-stmt-emp-${st.id}`}
                      label={`${st.targetKey || '目标'} 实测值序列`}
                      value={st.empirical}
                      onChange={(empirical) => patchStmt({ empirical })}
                    />
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-mono text-slate-400">=</span>
                        <input
                          type="text"
                          aria-label={`语句 ${idx + 1} 表达式`}
                          value={st.expression}
                          onChange={(e) => patchStmt({ expression: e.target.value })}
                          placeholder="例如: if(cycleTime > 15, 2, 1)"
                          className={`flex-1 h-7 px-2 text-xs font-mono bg-white border rounded ${
                            stmtErr ? 'border-rose-400' : 'border-slate-200'
                          }`}
                        />
                      </div>
                      {stmtErr && <p className="text-[10px] text-rose-600">{stmtErr}</p>}
                    </>
                  )}
                  {onUpdateVariables && missingVars.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {missingVars.map((mv) => (
                        <button
                          key={mv}
                          type="button"
                          onClick={() => quickRegisterGlobalVar(mv)}
                          className="text-[11px] text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                        >
                          + 将 “{mv}” 注册为全局变量
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional Dynamic Delay Expression */}
      <div className="pt-3 border-t border-slate-100 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="custom-delay-expr"
            className="text-xs font-medium text-slate-600"
          >
            函数执行延时 ({timeUnit})
          </label>
          <div className="inline-flex bg-slate-100 p-0.5 rounded">
            <button
              type="button"
              onClick={() => updateCfg({ delayMode: 'formula' })}
              className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${
                !isDelayEmp
                  ? 'bg-white text-slate-900 shadow-2xs font-medium'
                  : 'text-slate-600'
              }`}
            >
              公式
            </button>
            <button
              type="button"
              onClick={() =>
                updateCfg({
                  delayMode: 'empirical',
                  delayEmpirical: cfg.delayEmpirical ?? {
                    mode: 'random-sample',
                    values: [1.2, 2.0, 1.5, 2.4, 1.8],
                  },
                })
              }
              className={`px-1.5 py-0.5 text-[10px] rounded cursor-pointer ${
                isDelayEmp
                  ? 'bg-white text-blue-700 shadow-2xs font-medium'
                  : 'text-slate-600'
              }`}
            >
              实测数据
            </button>
          </div>
        </div>
        {isDelayEmp ? (
          <EmpiricalDataEditor
            idPrefix={`custom-delay-emp-${node.id}`}
            label="实测延时序列"
            unit={timeUnit}
            value={cfg.delayEmpirical}
            onChange={(delayEmpirical) => updateCfg({ delayEmpirical })}
          />
        ) : (
          <>
            <input
              id="custom-delay-expr"
              type="text"
              value={cfg.delayExpression}
              onChange={(e) => updateCfg({ delayExpression: e.target.value })}
              placeholder="留空为 0 耗时；如: 1 + 0.5 * batchSize"
              className={`w-full h-8 px-2.5 text-xs font-mono border rounded-md ${
                delayErr ? 'border-rose-400' : 'border-slate-200'
              }`}
            />
            {delayErr && <p className="text-[10px] text-rose-600">{delayErr}</p>}
            {onUpdateVariables && delayMissingGlobals.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {delayMissingGlobals.map((mv) => (
                  <button
                    key={mv}
                    type="button"
                    onClick={() => quickRegisterGlobalVar(mv)}
                    className="text-[11px] text-blue-600 hover:text-blue-800 font-medium cursor-pointer"
                  >
                    + 将 “{mv}” 注册为全局变量
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sample Dry-Run Verification */}
      <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 space-y-1">
        <div className="text-[10px] font-medium text-slate-500">
          试算预览 (clock=60, wip=4, cycleTime=18.5, attr.priority=2)
        </div>
        <div className="font-mono text-[11px] space-y-0.5">
          {samplePreview.outputs.map((o, i) => (
            <div
              key={i}
              className={o.error ? 'text-rose-600' : 'text-slate-700'}
            >
              {o.target} → <strong>{o.value}</strong>
            </div>
          ))}
          {samplePreview.delayText && (
            <div className={samplePreview.delayIsError ? 'text-rose-600' : 'text-fuchsia-700'}>
              动态延时 → <strong>{samplePreview.delayText}</strong>
            </div>
          )}
        </div>
      </div>

      {/* Save Reusable Template */}
      {onSaveCustomTemplate && (
        <button
          type="button"
          onClick={handleSaveTemplate}
          className="w-full h-8 px-3 text-xs font-medium text-fuchsia-700 bg-fuchsia-50 hover:bg-fuchsia-100 border border-fuchsia-200 rounded-md flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          {savedToast ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>已保存到左侧「我的自定义模块」</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>保存为可复用自定义模块</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
