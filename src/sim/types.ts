export type NodeType =
  | 'input'
  | 'process'
  | 'assign'
  | 'decide'
  | 'batch'
  | 'disbatch'
  | 'hold'
  | 'pickup'
  | 'variable'
  | 'custom'
  | 'output';

export type DistributionType =
  | 'constant'
  | 'exponential'
  | 'uniform'
  | 'normal'
  | 'triangular'
  | 'formula'
  | 'empirical';

export type EmpiricalMode = 'sequence-loop' | 'random-sample';

export interface EmpiricalDataConfig {
  mode: EmpiricalMode;
  values: number[];
  dataName?: string;
  sourceUnit?: string;
}

export type NumberType = 'integer' | 'decimal';

export interface DistributionConfig {
  type: DistributionType;
  numberType?: NumberType;
  value?: number; // constant
  mean?: number; // exponential, normal
  stdDev?: number; // normal
  min?: number; // uniform, triangular
  mode?: number; // triangular
  max?: number; // uniform, triangular
  formula?: string; // custom formula expression
  empirical?: EmpiricalDataConfig; // real imported data trace / empirical sample
}

export type AttributeValue = number | string;

export interface AttributeInit {
  id: string;
  key: string;
  valueType: 'number' | 'string' | 'distribution' | 'formula' | 'empirical';
  numberType?: NumberType;
  value?: AttributeValue;
  dist?: DistributionConfig;
  expression?: string;
  empirical?: EmpiricalDataConfig;
}

export type ProcessAction =
  | 'delay'
  | 'seize-delay'
  | 'seize-delay-release'
  | 'delay-release';

export type QueueDiscipline =
  | 'fifo'
  | 'lifo'
  | 'priority-high'
  | 'priority-low';

export interface ResourceRequirement {
  resourceId: string;
  quantity: number;
}

export interface AssignmentRule {
  id: string;
  target: 'attribute' | 'entityType' | 'entityColor';
  key: string;
  operator: 'set' | 'add' | 'sub' | 'mul' | 'sample' | 'formula' | 'empirical';
  valueType: 'number' | 'string';
  numberType?: NumberType;
  value: AttributeValue;
  dist?: DistributionConfig;
  expression?: string;
  empirical?: EmpiricalDataConfig;
}

export type DecideComparator = '==' | '!=' | '>' | '>=' | '<' | '<=';

export interface InputConfig {
  entityType: string;
  entityColor: string;
  arrivalDist: DistributionConfig;
  batchSize: number;
  maxArrivals: number | null;
  firstCreation: number;
  initialAttributes: AttributeInit[];
}

export interface ProcessConfig {
  action: ProcessAction;
  resources: ResourceRequirement[];
  queueDiscipline: QueueDiscipline;
  priorityAttribute: string;
  delaySource: 'distribution' | 'attribute';
  delayDist: DistributionConfig;
  delayAttribute: string;
}

export interface AssignConfig {
  assignments: AssignmentRule[];
}

export interface DecideConfig {
  mode: 'probability' | 'attribute' | 'formula' | 'empirical';
  probability: number; // 0 to 100
  attributeKey: string;
  comparator: DecideComparator;
  compareValue: AttributeValue;
  formulaExpression?: string;
  empiricalData?: EmpiricalDataConfig;
}

export interface BatchConfig {
  batchSize: number;
  batchType: 'temporary' | 'permanent';
  rule: 'any' | 'by-attribute' | 'formula' | 'empirical';
  matchAttribute: string;
  matchFormula?: string;
  matchEmpirical?: EmpiricalDataConfig;
  attributeRule: 'first' | 'last' | 'sum';
  representativeType: string;
  representativeColor: string;
}

export interface DisbatchConfig {
  mode: 'split-batch' | 'duplicate';
  duplicateCount: number;
  duplicateMode?: 'count' | 'formula' | 'empirical';
  duplicateFormula?: string;
  duplicateEmpirical?: EmpiricalDataConfig;
  inheritBatchAttributes: boolean;
}

export type HoldMode =
  | 'wait-for-pickup'
  | 'resource-available'
  | 'queue-threshold'
  | 'wip-below'
  | 'clock-interval'
  | 'formula'
  | 'empirical';

export interface HoldConfig {
  mode: HoldMode;
  queueDiscipline: QueueDiscipline;
  priorityAttribute: string;
  resourceId: string; // for resource-available
  threshold: number; // min free units / queue threshold / wip cap
  interval: number; // for clock-interval
  releaseLimit: number; // max entities released per trigger (0 = all)
  releaseFormula?: string;
  releaseEmpirical?: EmpiricalDataConfig;
}

export interface PickupConfig {
  targetHoldNodeId: string;
  maxQuantity: number;
  pickupMode: 'batch-into-carrier' | 'release-together';
  loadCountAttribute: string;
  dwellTime: number; // loading delay per visit
  dwellMode?: 'fixed' | 'formula' | 'empirical';
  dwellFormula?: string;
  dwellEmpirical?: EmpiricalDataConfig;
}

export interface VariableRule {
  id: string;
  variableName: string; // matches GlobalVariableDef.name
  operator: 'set' | 'add' | 'sub' | 'mul' | 'formula' | 'empirical';
  value: number;
  expression?: string;
  empirical?: EmpiricalDataConfig;
  empiricalOp?: 'set' | 'add';
}

export interface VariableConfig {
  rules: VariableRule[];
}

export interface CustomStatement {
  id: string;
  targetType: 'attribute' | 'variable';
  targetKey: string;
  numberType?: NumberType;
  mode?: 'formula' | 'empirical';
  expression: string;
  empirical?: EmpiricalDataConfig;
}

export interface CustomConfig {
  functionName: string;
  description: string;
  delayMode?: 'formula' | 'empirical';
  delayExpression: string; // e.g. "0" or "max(0.5, 2 + attr.priority * 0.2)"
  delayEmpirical?: EmpiricalDataConfig;
  statements: CustomStatement[];
}

export interface CustomModuleTemplate {
  id: string;
  name: string;
  config: CustomConfig;
}

export interface GlobalVariableDef {
  id: string;
  name: string; // formula identifier, e.g. unitRevenue, totalCostPenalty
  label: string; // human label, e.g. 单件营收
  initialValue: number;
  unit: string;
  kind: 'parameter' | 'accumulator';
  numberType?: NumberType;
  description?: string;
}

export interface OutputConfig {
  recordStats: boolean;
}

export interface SimNodeBase {
  id: string;
  type: NodeType;
  name: string;
  x: number;
  y: number;
}

export interface InputNode extends SimNodeBase {
  type: 'input';
  config: InputConfig;
}

export interface ProcessNode extends SimNodeBase {
  type: 'process';
  config: ProcessConfig;
}

export interface AssignNode extends SimNodeBase {
  type: 'assign';
  config: AssignConfig;
}

export interface DecideNode extends SimNodeBase {
  type: 'decide';
  config: DecideConfig;
}

export interface BatchNode extends SimNodeBase {
  type: 'batch';
  config: BatchConfig;
}

export interface DisbatchNode extends SimNodeBase {
  type: 'disbatch';
  config: DisbatchConfig;
}

export interface HoldNode extends SimNodeBase {
  type: 'hold';
  config: HoldConfig;
}

export interface PickupNode extends SimNodeBase {
  type: 'pickup';
  config: PickupConfig;
}

export interface VariableNode extends SimNodeBase {
  type: 'variable';
  config: VariableConfig;
}

export interface CustomNode extends SimNodeBase {
  type: 'custom';
  config: CustomConfig;
}

export interface OutputNode extends SimNodeBase {
  type: 'output';
  config: OutputConfig;
}

export type SimNode =
  | InputNode
  | ProcessNode
  | AssignNode
  | DecideNode
  | BatchNode
  | DisbatchNode
  | HoldNode
  | PickupNode
  | VariableNode
  | CustomNode
  | OutputNode;

export type EdgePort = 'out' | 'true' | 'false';

export interface SimEdge {
  id: string;
  sourceId: string;
  sourcePort: EdgePort;
  targetId: string;
}

export interface ResourceDef {
  id: string;
  name: string;
  capacity: number;
  costPerHour: number;
  color: string;
}

export type TimeUnit = 'min' | 'sec' | 'hr' | 'day';

export interface SimSettings {
  horizon: number; // simulation stop time in TimeUnit
  seed: number;
  timeUnit: TimeUnit;
  maxEvents: number;
}

export interface LiveMetricSeries {
  id: string;
  label: string;
  source: 'builtin' | 'variable' | 'resource' | 'formula';
  key: string;
  color: string;
  unit?: string;
}

export type ChartAxisFormat =
  | 'auto'
  | 'integer'
  | 'decimal1'
  | 'decimal2'
  | 'percent'
  | 'currency'
  | 'clock';

export interface ChartDisplayOptions {
  width?: number;
  height?: number;
  xAxisFormat?: ChartAxisFormat;
  yAxisFormat?: ChartAxisFormat;
  xUnit?: string;
  yUnit?: string;
  yMin?: number | null;
  yMax?: number | null;
  xTicks?: number;
  yTicks?: number;
}

export interface PinnedCanvasChart {
  id: string;
  title: string;
  metric: LiveMetricSeries;
  x: number;
  y: number;
  attachedNodeId?: string;
  display?: ChartDisplayOptions;
}

export interface SimModel {
  id: string;
  name: string;
  description: string;
  nodes: SimNode[];
  edges: SimEdge[];
  resources: ResourceDef[];
  variables?: GlobalVariableDef[];
  pinnedCharts?: PinnedCanvasChart[];
  settings: SimSettings;
}

export type SavedModelSource = 'manual' | 'ai';

export interface SavedModelRecord {
  id: string;
  name: string;
  description: string;
  source: SavedModelSource;
  nodeCount: number;
  edgeCount: number;
  resourceCount: number;
  model: SimModel;
  createdAt: string;
  updatedAt: string;
  ownerId?: string;
  syncedToCloud?: boolean;
}

export interface IndustryShowcase {
  id: string;
  category: string;
  title: string;
  summary: string;
  highlights: string[];
  optimizationTitle: string;
  optimizationSummary: string;
  baseline: SimModel;
  optimized: SimModel;
}

export interface SimEntity {
  id: number;
  entityType: string;
  color: string;
  createdAt: number;
  currentNodeId: string | null;
  attributes: Record<string, AttributeValue>;
  heldResources: Record<string, number>;
  totalWaitTime: number;
  totalServiceTime: number;
  disposedAt?: number;
  batchedEntities?: SimEntity[];
  batchOriginType?: 'batch' | 'pickup';
}

export type SimEventType =
  | 'ARRIVAL'
  | 'ENTER_NODE'
  | 'END_DELAY'
  | 'HOLD_TICK'
  | 'END_PICKUP'
  | 'END_CUSTOM';

export interface SimEvent {
  seq: number;
  time: number;
  type: SimEventType;
  nodeId: string;
  entityId?: number;
  batchIndex?: number;
}

export interface TraceEntry {
  id: number;
  time: number;
  category:
    | 'create'
    | 'seize'
    | 'queue'
    | 'delay'
    | 'release'
    | 'assign'
    | 'decide'
    | 'batch'
    | 'disbatch'
    | 'hold'
    | 'pickup'
    | 'variable'
    | 'custom'
    | 'dispose';
  entityId: number;
  entityType: string;
  nodeId: string;
  nodeName: string;
  message: string;
}

export interface ActiveTransit {
  id: string;
  edgeId: string;
  entityId: number;
  entityType: string;
  color: string;
  startTime: number;
  duration: number; // visual duration in sim-time units
}

export interface NodeRuntimeStats {
  nodeId: string;
  entries: number;
  exits: number;
  currentQueue: number;
  maxQueue: number;
  queueArea: number;
  avgQueueLength: number;
  currentInService: number;
  totalWaitTime: number;
  avgWaitTime: number;
  maxWaitTime: number;
  totalServiceTime: number;
  avgServiceTime: number;
  trueCount: number;
  falseCount: number;
  batchesFormed: number;
  unpackedCount: number;
  pickedUpCount: number;
  queuedEntityIds: number[];
  inServiceEntityIds: number[];
}

export interface ResourceRuntimeStats {
  resourceId: string;
  name: string;
  capacity: number;
  busy: number;
  busyArea: number;
  utilization: number; // 0..1
  totalSeizes: number;
  totalReleases: number;
  color: string;
}

export interface EntityTypeStats {
  entityType: string;
  color: string;
  created: number;
  disposed: number;
  totalCycleTime: number;
  avgCycleTime: number;
  minCycleTime: number;
  maxCycleTime: number;
  totalWaitTime: number;
  avgWaitTime: number;
  totalServiceTime: number;
  avgServiceTime: number;
}

export interface TimeSeriesPoint {
  time: number;
  wip: number;
  completed: number;
  totalQueue: number;
  avgUtilization: number;
  throughput: number;
  avgCycleTime: number;
  variables?: Record<string, number>;
  resourceUtils?: Record<string, number>;
}

export interface EntityRecord {
  id: number;
  entityType: string;
  color: string;
  status: 'disposed' | 'active';
  createdAt: number;
  disposedAt: number | null;
  cycleTime: number;
  waitTime: number;
  serviceTime: number;
  outputNodeId?: string;
  outputNodeName?: string;
  currentNodeName?: string;
  visitedCount: number;
  attributes: Record<string, AttributeValue>;
}

export interface SimSnapshot {
  clock: number;
  horizon: number;
  isComplete: boolean;
  eventsProcessed: number;
  createdCount: number;
  disposedCount: number;
  wip: number;
  throughputPerUnit: number;
  avgCycleTime: number;
  avgWaitTime: number;
  avgServiceTime: number;
  maxSystemQueue: number;
  nodeStats: Record<string, NodeRuntimeStats>;
  resourceStats: Record<string, ResourceRuntimeStats>;
  entityTypeStats: Record<string, EntityTypeStats>;
  variables: Record<string, number>;
  activeEntities: SimEntity[];
  entityRecords?: EntityRecord[];
  recentTransits: ActiveTransit[];
  trace: TraceEntry[];
  timeSeries: TimeSeriesPoint[];
}

export interface ModelValidationIssue {
  severity: 'error' | 'warning';
  nodeId?: string;
  message: string;
}
