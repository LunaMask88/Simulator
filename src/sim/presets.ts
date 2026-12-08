import type { IndustryShowcase, SimModel } from './types.ts';

function createSmartFactoryBaseline(): SimModel {
  return {
    id: 'smart-factory',
    name: '智能工厂 · 加工打包与返工产线',
    description:
      '涵盖 Input、Assign、Process (Seize-Delay-Release)、Batch (4件装托盘)、热处理炉整批处理、Disbatch (拆托盘)、质检 Decide 与高优返工回流。',
    settings: { horizon: 480, seed: 2026, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-cnc', name: 'CNC 加工中心', capacity: 2, costPerHour: 140, color: '#2563EB' },
      { id: 'res-oven', name: '热处理炉', capacity: 1, costPerHour: 180, color: '#0D9488' },
      { id: 'res-qc', name: '质检工程师', capacity: 1, costPerHour: 85, color: '#0891B2' },
    ],
    variables: [
      { id: 'gv-rev', name: 'unitRevenue', label: '单件成品产值', initialValue: 120, unit: '¥/件', kind: 'parameter' },
      { id: 'gv-mat', name: 'materialCost', label: '单件原料成本', initialValue: 35, unit: '¥/件', kind: 'parameter' },
      { id: 'gv-pen', name: 'reworkPenalty', label: '单次返工损耗', initialValue: 45, unit: '¥/次', kind: 'parameter' },
      { id: 'gv-tot-rev', name: 'totalRevenue', label: '累计产值', initialValue: 0, unit: '¥', kind: 'accumulator' },
      { id: 'gv-tot-pen', name: 'totalPenalty', label: '累计返工损耗', initialValue: 0, unit: '¥', kind: 'accumulator' },
    ],
    nodes: [
      {
        id: 'n-input',
        type: 'input',
        name: '工单到达',
        x: 20,
        y: 50,
        config: {
          entityType: '标准工件',
          entityColor: '#2563EB',
          arrivalDist: { type: 'exponential', mean: 4.5 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'a1', key: 'priority', valueType: 'number', value: 1 },
            { id: 'a2', key: 'reworkCount', valueType: 'number', value: 0 },
          ],
        },
      },
      {
        id: 'n-assign-init',
        type: 'assign',
        name: '分配工艺参数',
        x: 260,
        y: 50,
        config: {
          assignments: [
            {
              id: 'as1',
              target: 'attribute',
              key: 'cncTime',
              operator: 'sample',
              valueType: 'number',
              value: 6,
              dist: { type: 'triangular', min: 4.5, mode: 6.5, max: 10.0 },
            },
          ],
        },
      },
      {
        id: 'n-cnc',
        type: 'process',
        name: 'CNC 精密加工',
        x: 500,
        y: 50,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-cnc', quantity: 1 }],
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          delaySource: 'attribute',
          delayDist: { type: 'triangular', min: 4.5, mode: 6.5, max: 10 },
          delayAttribute: 'cncTime',
        },
      },
      {
        id: 'n-batch',
        type: 'batch',
        name: '托盘打包 (4件)',
        x: 740,
        y: 50,
        config: {
          batchSize: 4,
          batchType: 'temporary',
          rule: 'any',
          matchAttribute: '',
          attributeRule: 'first',
          representativeType: '满载托盘',
          representativeColor: '#0D9488',
        },
      },
      {
        id: 'n-oven',
        type: 'process',
        name: '整托热处理',
        x: 980,
        y: 50,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-oven', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 11 },
          delayAttribute: '',
        },
      },
      {
        id: 'n-disbatch',
        type: 'disbatch',
        name: '拆盘分拣',
        x: 260,
        y: 255,
        config: {
          mode: 'split-batch',
          duplicateCount: 1,
          inheritBatchAttributes: false,
        },
      },
      {
        id: 'n-qc',
        type: 'process',
        name: '成品质量检验',
        x: 500,
        y: 255,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-qc', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'uniform', min: 1.8, max: 3.6 },
          delayAttribute: '',
        },
      },
      {
        id: 'n-decide',
        type: 'decide',
        name: '质检合格判定',
        x: 740,
        y: 255,
        config: {
          mode: 'probability',
          probability: 85,
          attributeKey: 'reworkCount',
          comparator: '<',
          compareValue: 1,
        },
      },
      {
        id: 'n-out',
        type: 'output',
        name: '成品出库',
        x: 980,
        y: 255,
        config: { recordStats: true },
      },
      {
        id: 'n-assign-rework',
        type: 'assign',
        name: '返工提权标记',
        x: 980,
        y: 400,
        config: {
          assignments: [
            { id: 'rw1', target: 'attribute', key: 'reworkCount', operator: 'add', valueType: 'number', value: 1 },
            { id: 'rw2', target: 'attribute', key: 'priority', operator: 'set', valueType: 'number', value: 10 },
            { id: 'rw3', target: 'entityType', key: '', operator: 'set', valueType: 'string', value: '返工工件' },
            { id: 'rw4', target: 'entityColor', key: '', operator: 'set', valueType: 'string', value: '#D97706' },
          ],
        },
      },
    ],
    edges: [
      { id: 'e1', sourceId: 'n-input', sourcePort: 'out', targetId: 'n-assign-init' },
      { id: 'e2', sourceId: 'n-assign-init', sourcePort: 'out', targetId: 'n-cnc' },
      { id: 'e3', sourceId: 'n-cnc', sourcePort: 'out', targetId: 'n-batch' },
      { id: 'e4', sourceId: 'n-batch', sourcePort: 'out', targetId: 'n-oven' },
      { id: 'e5', sourceId: 'n-oven', sourcePort: 'out', targetId: 'n-disbatch' },
      { id: 'e6', sourceId: 'n-disbatch', sourcePort: 'out', targetId: 'n-qc' },
      { id: 'e7', sourceId: 'n-qc', sourcePort: 'out', targetId: 'n-decide' },
      { id: 'e8', sourceId: 'n-decide', sourcePort: 'true', targetId: 'n-out' },
      { id: 'e9', sourceId: 'n-decide', sourcePort: 'false', targetId: 'n-assign-rework' },
      { id: 'e10', sourceId: 'n-assign-rework', sourcePort: 'out', targetId: 'n-cnc' },
    ],
  };
}

function createSmartFactoryOptimized(): SimModel {
  const opt = structuredClone(createSmartFactoryBaseline());
  opt.id = 'smart-factory-opt';
  opt.name = '智能工厂 · 优化方案 (增配CNC+精益小批)';
  opt.resources[0].capacity = 3; // CNC 2 -> 3
  const batchNode = opt.nodes.find((n) => n.id === 'n-batch');
  if (batchNode && batchNode.type === 'batch') {
    batchNode.name = '托盘打包 (3件)';
    batchNode.config.batchSize = 3;
  }
  const decideNode = opt.nodes.find((n) => n.id === 'n-decide');
  if (decideNode && decideNode.type === 'decide') {
    decideNode.config.probability = 94;
  }
  return opt;
}

function createBusTransitBaseline(): SimModel {
  return {
    id: 'bus-transit',
    name: '城市公交系统 · 站点候车与定时拾客',
    description:
      '利用 Hold (候车队列) + Pick-Up (进站上客) + Disbatch (终点下客) 建模双到达流：乘客随机进站排队，公交车按发车时刻表进站批量载客。',
    settings: { horizon: 360, seed: 309, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-lane', name: 'BRT 专用道泊位', capacity: 2, costPerHour: 60, color: '#0284C7' },
    ],
    nodes: [
      {
        id: 'bus-pax-in',
        type: 'input',
        name: '乘客到达站台',
        x: 30,
        y: 60,
        config: {
          entityType: '候车乘客',
          entityColor: '#0284C7',
          arrivalDist: { type: 'exponential', mean: 0.95 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'bp1', key: 'priority', valueType: 'number', value: 1 },
          ],
        },
      },
      {
        id: 'bus-hold',
        type: 'hold',
        name: '枢纽站候车队列',
        x: 300,
        y: 60,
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
        id: 'bus-veh-in',
        type: 'input',
        name: '公交班次发车',
        x: 30,
        y: 230,
        config: {
          entityType: '常规公交车',
          entityColor: '#0D9488',
          arrivalDist: { type: 'constant', value: 14 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 6,
          initialAttributes: [
            { id: 'bv1', key: 'capacity', valueType: 'number', value: 10 },
          ],
        },
      },
      {
        id: 'bus-pickup',
        type: 'pickup',
        name: '进站上客 (限10人)',
        x: 300,
        y: 230,
        config: {
          targetHoldNodeId: 'bus-hold',
          maxQuantity: 10,
          pickupMode: 'batch-into-carrier',
          loadCountAttribute: 'onboardPax',
          dwellTime: 1.2,
        },
      },
      {
        id: 'bus-drive',
        type: 'process',
        name: '干线区间运行',
        x: 570,
        y: 230,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-lane', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'normal', mean: 11.5, stdDev: 1.5 },
          delayAttribute: '',
        },
      },
      {
        id: 'bus-disbatch',
        type: 'disbatch',
        name: '终点站乘客下车',
        x: 840,
        y: 230,
        config: {
          mode: 'split-batch',
          duplicateCount: 1,
          inheritBatchAttributes: false,
        },
      },
      {
        id: 'bus-out',
        type: 'output',
        name: '乘客出站抵达',
        x: 1100,
        y: 230,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'be1', sourceId: 'bus-pax-in', sourcePort: 'out', targetId: 'bus-hold' },
      { id: 'be2', sourceId: 'bus-veh-in', sourcePort: 'out', targetId: 'bus-pickup' },
      { id: 'be3', sourceId: 'bus-pickup', sourcePort: 'out', targetId: 'bus-drive' },
      { id: 'be4', sourceId: 'bus-drive', sourcePort: 'out', targetId: 'bus-disbatch' },
      { id: 'be5', sourceId: 'bus-disbatch', sourcePort: 'out', targetId: 'bus-out' },
    ],
  };
}

function createBusTransitOptimized(): SimModel {
  const opt = structuredClone(createBusTransitBaseline());
  opt.id = 'bus-transit-opt';
  opt.name = '城市公交系统 · 优化方案 (加密班次+大容量巴士)';
  const vehIn = opt.nodes.find((n) => n.id === 'bus-veh-in');
  if (vehIn && vehIn.type === 'input') {
    vehIn.config.arrivalDist = { type: 'constant', value: 8 };
    vehIn.config.firstCreation = 4;
    vehIn.config.entityType = '大容量快巴';
  }
  const pickup = opt.nodes.find((n) => n.id === 'bus-pickup');
  if (pickup && pickup.type === 'pickup') {
    pickup.name = '进站上客 (限18人)';
    pickup.config.maxQuantity = 18;
    pickup.config.dwellTime = 1.0;
  }
  opt.resources[0].capacity = 3;
  return opt;
}

function createConvenienceStoreBaseline(): SimModel {
  return {
    id: 'convenience-store',
    name: '24H 便利店 · 早高峰鲜食与收银仿真',
    description:
      '模拟早高峰顾客进店选购、鲜食微波加热排队、人工收银与自助结账分流，定位门店拥堵瓶颈。',
    settings: { horizon: 180, seed: 512, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-micro', name: '微波加热炉', capacity: 1, costPerHour: 25, color: '#D97706' },
      { id: 'res-cashier', name: '人工收银员', capacity: 2, costPerHour: 55, color: '#2563EB' },
      { id: 'res-self', name: '自助扫码机', capacity: 1, costPerHour: 15, color: '#059669' },
    ],
    nodes: [
      {
        id: 'cs-in',
        type: 'input',
        name: '早高峰顾客进店',
        x: 20,
        y: 120,
        config: {
          entityType: '早高峰顾客',
          entityColor: '#2563EB',
          arrivalDist: { type: 'exponential', mean: 1.1 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'ca1', key: 'itemCount', valueType: 'distribution', dist: { type: 'uniform', min: 1, max: 7 } },
          ],
        },
      },
      {
        id: 'cs-dec-hot',
        type: 'decide',
        name: '购买热食便当? (35%)',
        x: 270,
        y: 120,
        config: {
          mode: 'probability',
          probability: 35,
          attributeKey: 'itemCount',
          comparator: '>',
          compareValue: 3,
        },
      },
      {
        id: 'cs-micro',
        type: 'process',
        name: '鲜食微波加热',
        x: 520,
        y: 40,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-micro', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 1.2, mode: 2.0, max: 3.2 },
          delayAttribute: '',
        },
      },
      {
        id: 'cs-dec-self',
        type: 'decide',
        name: '小件走自助? (item<=2.5)',
        x: 520,
        y: 210,
        config: {
          mode: 'attribute',
          probability: 25,
          attributeKey: 'itemCount',
          comparator: '<=',
          compareValue: 2.5,
        },
      },
      {
        id: 'cs-cashier',
        type: 'process',
        name: '人工收银结账',
        x: 790,
        y: 60,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-cashier', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 1.6, mode: 2.6, max: 4.4 },
          delayAttribute: '',
        },
      },
      {
        id: 'cs-self',
        type: 'process',
        name: '自助扫码结账',
        x: 790,
        y: 230,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-self', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'uniform', min: 0.8, max: 1.6 },
          delayAttribute: '',
        },
      },
      {
        id: 'cs-out',
        type: 'output',
        name: '满意离店',
        x: 1050,
        y: 140,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'cse1', sourceId: 'cs-in', sourcePort: 'out', targetId: 'cs-dec-hot' },
      { id: 'cse2', sourceId: 'cs-dec-hot', sourcePort: 'true', targetId: 'cs-micro' },
      { id: 'cse3', sourceId: 'cs-dec-hot', sourcePort: 'false', targetId: 'cs-dec-self' },
      { id: 'cse4', sourceId: 'cs-micro', sourcePort: 'out', targetId: 'cs-cashier' },
      { id: 'cse5', sourceId: 'cs-dec-self', sourcePort: 'true', targetId: 'cs-self' },
      { id: 'cse6', sourceId: 'cs-dec-self', sourcePort: 'false', targetId: 'cs-cashier' },
      { id: 'cse7', sourceId: 'cs-cashier', sourcePort: 'out', targetId: 'cs-out' },
      { id: 'cse8', sourceId: 'cs-self', sourcePort: 'out', targetId: 'cs-out' },
    ],
  };
}

function createConvenienceStoreOptimized(): SimModel {
  const opt = structuredClone(createConvenienceStoreBaseline());
  opt.id = 'convenience-store-opt';
  opt.name = '24H 便利店 · 优化方案 (双微波炉+扩充自助收银)';
  opt.resources[0].capacity = 2; // 微波炉 1 -> 2
  opt.resources[2].capacity = 2; // 自助机 1 -> 2
  const decSelf = opt.nodes.find((n) => n.id === 'cs-dec-self');
  if (decSelf && decSelf.type === 'decide') {
    decSelf.name = '小件走自助? (item<=4.5)';
    decSelf.config.compareValue = 4.5;
  }
  return opt;
}

function createHospitalErBaseline(): SimModel {
  return {
    id: 'hospital-er',
    name: '三甲医院 · 急诊分级诊疗与抢救调度',
    description:
      '患者预检分诊后按伤情指数 (acuity) 识别危重症并赋予高优先级，在 Hold 候诊室按优先级排队并监控医生资源空闲自动叫号。',
    settings: { horizon: 480, seed: 42, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-nurse', name: '预检分诊护士', capacity: 1, costPerHour: 80, color: '#0284C7' },
      { id: 'res-doc', name: '急诊主治医生', capacity: 2, costPerHour: 240, color: '#E11D48' },
      { id: 'res-lab', name: '影像/检验技师', capacity: 1, costPerHour: 130, color: '#7C3AED' },
    ],
    nodes: [
      {
        id: 'h-in',
        type: 'input',
        name: '急诊患者到达',
        x: 20,
        y: 120,
        config: {
          entityType: '普通急诊',
          entityColor: '#0284C7',
          arrivalDist: { type: 'exponential', mean: 6.2 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'ha1', key: 'acuity', valueType: 'distribution', dist: { type: 'uniform', min: 1, max: 10 } },
            { id: 'ha2', key: 'priority', valueType: 'number', value: 1 },
          ],
        },
      },
      {
        id: 'h-triage',
        type: 'process',
        name: '预检分诊台',
        x: 260,
        y: 120,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-nurse', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 2, mode: 3.5, max: 5.5 },
          delayAttribute: '',
        },
      },
      {
        id: 'h-decide',
        type: 'decide',
        name: '危重评估 (acuity>=7)',
        x: 500,
        y: 120,
        config: {
          mode: 'attribute',
          probability: 30,
          attributeKey: 'acuity',
          comparator: '>=',
          compareValue: 7,
        },
      },
      {
        id: 'h-assign-red',
        type: 'assign',
        name: '红色通道提权',
        x: 740,
        y: 30,
        config: {
          assignments: [
            { id: 'hr1', target: 'attribute', key: 'priority', operator: 'set', valueType: 'number', value: 10 },
            { id: 'hr2', target: 'entityType', key: '', operator: 'set', valueType: 'string', value: '危重患者' },
            { id: 'hr3', target: 'entityColor', key: '', operator: 'set', valueType: 'string', value: '#E11D48' },
          ],
        },
      },
      {
        id: 'h-hold',
        type: 'hold',
        name: '候诊室 (按优先级)',
        x: 740,
        y: 190,
        config: {
          mode: 'resource-available',
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          resourceId: 'res-doc',
          threshold: 1,
          interval: 5,
          releaseLimit: 1,
        },
      },
      {
        id: 'h-doc',
        type: 'process',
        name: '急诊诊室接诊',
        x: 980,
        y: 120,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-doc', quantity: 1 }],
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'normal', mean: 11.5, stdDev: 2.5 },
          delayAttribute: '',
        },
      },
      {
        id: 'h-lab',
        type: 'process',
        name: '化验与影像检查',
        x: 980,
        y: 280,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-lab', quantity: 1 }],
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'uniform', min: 3.0, max: 6.5 },
          delayAttribute: '',
        },
      },
      {
        id: 'h-out',
        type: 'output',
        name: '离院/转入病房',
        x: 1220,
        y: 280,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'he1', sourceId: 'h-in', sourcePort: 'out', targetId: 'h-triage' },
      { id: 'he2', sourceId: 'h-triage', sourcePort: 'out', targetId: 'h-decide' },
      { id: 'he3', sourceId: 'h-decide', sourcePort: 'true', targetId: 'h-assign-red' },
      { id: 'he4', sourceId: 'h-decide', sourcePort: 'false', targetId: 'h-hold' },
      { id: 'he5', sourceId: 'h-assign-red', sourcePort: 'out', targetId: 'h-hold' },
      { id: 'he6', sourceId: 'h-hold', sourcePort: 'out', targetId: 'h-doc' },
      { id: 'he7', sourceId: 'h-doc', sourcePort: 'out', targetId: 'h-lab' },
      { id: 'he8', sourceId: 'h-lab', sourcePort: 'out', targetId: 'h-out' },
    ],
  };
}

function createHospitalErOptimized(): SimModel {
  const opt = structuredClone(createHospitalErBaseline());
  opt.id = 'hospital-er-opt';
  opt.name = '三甲医院急诊 · 优化方案 (高峰增配医生+双检验窗口)';
  opt.resources[1].capacity = 3; // 急诊医生 2 -> 3
  opt.resources[2].capacity = 2; // 检验技师 1 -> 2
  return opt;
}

function createBankBranchBaseline(): SimModel {
  return {
    id: 'bank-branch',
    name: '商业银行 · 网点分级叫号与VIP优先',
    description:
      '模拟个人与VIP客户取号大厅排队 (Hold · Priority High)，VIP 客户自动提权插队，综合柜面与理财室协同办理。',
    settings: { horizon: 360, seed: 888, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-teller', name: '综合柜员', capacity: 2, costPerHour: 90, color: '#2563EB' },
      { id: 'res-wealth', name: '理财经理', capacity: 1, costPerHour: 150, color: '#D97706' },
    ],
    nodes: [
      {
        id: 'bk-in',
        type: 'input',
        name: '客户进入营业厅',
        x: 20,
        y: 120,
        config: {
          entityType: '普通储户',
          entityColor: '#2563EB',
          arrivalDist: { type: 'exponential', mean: 2.4 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'bka1', key: 'vipScore', valueType: 'distribution', dist: { type: 'uniform', min: 1, max: 10 } },
            { id: 'bka2', key: 'priority', valueType: 'number', value: 1 },
          ],
        },
      },
      {
        id: 'bk-dec-vip',
        type: 'decide',
        name: 'VIP识别 (score>=8)',
        x: 260,
        y: 120,
        config: {
          mode: 'attribute',
          probability: 20,
          attributeKey: 'vipScore',
          comparator: '>=',
          compareValue: 8,
        },
      },
      {
        id: 'bk-asg-vip',
        type: 'assign',
        name: '赋予VIP高优先级',
        x: 500,
        y: 30,
        config: {
          assignments: [
            { id: 'bkv1', target: 'attribute', key: 'priority', operator: 'set', valueType: 'number', value: 10 },
            { id: 'bkv2', target: 'entityType', key: '', operator: 'set', valueType: 'string', value: 'VIP客户' },
            { id: 'bkv3', target: 'entityColor', key: '', operator: 'set', valueType: 'string', value: '#D97706' },
          ],
        },
      },
      {
        id: 'bk-hold',
        type: 'hold',
        name: '智能取号大厅排队',
        x: 500,
        y: 190,
        config: {
          mode: 'resource-available',
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          resourceId: 'res-teller',
          threshold: 1,
          interval: 5,
          releaseLimit: 1,
        },
      },
      {
        id: 'bk-dec-biz',
        type: 'decide',
        name: '需理财顾问? (22%)',
        x: 740,
        y: 190,
        config: {
          mode: 'probability',
          probability: 22,
          attributeKey: 'priority',
          comparator: '>=',
          compareValue: 10,
        },
      },
      {
        id: 'bk-wealth',
        type: 'process',
        name: '贵宾理财室',
        x: 980,
        y: 70,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-wealth', quantity: 1 }],
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 6, mode: 10, max: 16 },
          delayAttribute: '',
        },
      },
      {
        id: 'bk-teller',
        type: 'process',
        name: '综合现金柜面',
        x: 980,
        y: 230,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-teller', quantity: 1 }],
          queueDiscipline: 'priority-high',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 4.0, mode: 6.2, max: 9.5 },
          delayAttribute: '',
        },
      },
      {
        id: 'bk-out',
        type: 'output',
        name: '业务办结离开',
        x: 1220,
        y: 150,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'bke1', sourceId: 'bk-in', sourcePort: 'out', targetId: 'bk-dec-vip' },
      { id: 'bke2', sourceId: 'bk-dec-vip', sourcePort: 'true', targetId: 'bk-asg-vip' },
      { id: 'bke3', sourceId: 'bk-dec-vip', sourcePort: 'false', targetId: 'bk-hold' },
      { id: 'bke4', sourceId: 'bk-asg-vip', sourcePort: 'out', targetId: 'bk-hold' },
      { id: 'bke5', sourceId: 'bk-hold', sourcePort: 'out', targetId: 'bk-dec-biz' },
      { id: 'bke6', sourceId: 'bk-dec-biz', sourcePort: 'true', targetId: 'bk-wealth' },
      { id: 'bke7', sourceId: 'bk-dec-biz', sourcePort: 'false', targetId: 'bk-teller' },
      { id: 'bke8', sourceId: 'bk-wealth', sourcePort: 'out', targetId: 'bk-out' },
      { id: 'bke9', sourceId: 'bk-teller', sourcePort: 'out', targetId: 'bk-out' },
    ],
  };
}

function createBankBranchOptimized(): SimModel {
  const opt = structuredClone(createBankBranchBaseline());
  opt.id = 'bank-branch-opt';
  opt.name = '商业银行 · 优化方案 (弹性3号柜面+双理财顾问)';
  opt.resources[0].capacity = 3; // 综合柜员 2 -> 3
  opt.resources[1].capacity = 2; // 理财经理 1 -> 2
  const teller = opt.nodes.find((n) => n.id === 'bk-teller');
  if (teller && teller.type === 'process') {
    teller.config.delayDist = { type: 'triangular', min: 3.2, mode: 5.0, max: 7.8 };
  }
  return opt;
}

function createCallCenterBaseline(): SimModel {
  return {
    id: 'call-center',
    name: '企业呼叫中心 · IVR 语音与两级坐席路由',
    description:
      '模拟高峰呼入话务经过 IVR 自助导航分流，未解决来电进入一线坐席池，复杂工单通过 Assign 标记并升级至二线专家坐席。',
    settings: { horizon: 360, seed: 707, timeUnit: 'min', maxEvents: 60000 },
    resources: [
      { id: 'res-l1', name: '一线客服坐席', capacity: 3, costPerHour: 65, color: '#2563EB' },
      { id: 'res-l2', name: '二线技术专家', capacity: 1, costPerHour: 145, color: '#7C3AED' },
    ],
    nodes: [
      {
        id: 'cc-in',
        type: 'input',
        name: '客户来电呼入',
        x: 20,
        y: 120,
        config: {
          entityType: '普通来电',
          entityColor: '#2563EB',
          arrivalDist: { type: 'exponential', mean: 1.75 },
          batchSize: 1,
          maxArrivals: null,
          firstCreation: 0,
          initialAttributes: [
            { id: 'cca1', key: 'priority', valueType: 'number', value: 1 },
          ],
        },
      },
      {
        id: 'cc-ivr',
        type: 'process',
        name: 'IVR 智能语音导航',
        x: 260,
        y: 120,
        config: {
          action: 'delay',
          resources: [],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'constant', value: 0.7 },
          delayAttribute: '',
        },
      },
      {
        id: 'cc-dec-ivr',
        type: 'decide',
        name: 'IVR 自助解决? (24%)',
        x: 500,
        y: 120,
        config: {
          mode: 'probability',
          probability: 24,
          attributeKey: 'priority',
          comparator: '>',
          compareValue: 5,
        },
      },
      {
        id: 'cc-l1',
        type: 'process',
        name: '一线人工坐席',
        x: 740,
        y: 180,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-l1', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 2.5, mode: 4.8, max: 8.2 },
          delayAttribute: '',
        },
      },
      {
        id: 'cc-dec-esc',
        type: 'decide',
        name: '需升级专家? (26%)',
        x: 980,
        y: 180,
        config: {
          mode: 'probability',
          probability: 26,
          attributeKey: 'priority',
          comparator: '>',
          compareValue: 5,
        },
      },
      {
        id: 'cc-asg-esc',
        type: 'assign',
        name: '标记升级工单',
        x: 980,
        y: 340,
        config: {
          assignments: [
            { id: 'cce1', target: 'entityType', key: '', operator: 'set', valueType: 'string', value: '升级工单' },
            { id: 'cce2', target: 'entityColor', key: '', operator: 'set', valueType: 'string', value: '#7C3AED' },
          ],
        },
      },
      {
        id: 'cc-l2',
        type: 'process',
        name: '二线专家坐席',
        x: 1220,
        y: 340,
        config: {
          action: 'seize-delay-release',
          resources: [{ resourceId: 'res-l2', quantity: 1 }],
          queueDiscipline: 'fifo',
          priorityAttribute: 'priority',
          delaySource: 'distribution',
          delayDist: { type: 'triangular', min: 5.0, mode: 8.5, max: 13.0 },
          delayAttribute: '',
        },
      },
      {
        id: 'cc-out',
        type: 'output',
        name: '通话服务完结',
        x: 1220,
        y: 80,
        config: { recordStats: true },
      },
    ],
    edges: [
      { id: 'cce-1', sourceId: 'cc-in', sourcePort: 'out', targetId: 'cc-ivr' },
      { id: 'cce-2', sourceId: 'cc-ivr', sourcePort: 'out', targetId: 'cc-dec-ivr' },
      { id: 'cce-3', sourceId: 'cc-dec-ivr', sourcePort: 'true', targetId: 'cc-out' },
      { id: 'cce-4', sourceId: 'cc-dec-ivr', sourcePort: 'false', targetId: 'cc-l1' },
      { id: 'cce-5', sourceId: 'cc-l1', sourcePort: 'out', targetId: 'cc-dec-esc' },
      { id: 'cce-6', sourceId: 'cc-dec-esc', sourcePort: 'false', targetId: 'cc-out' },
      { id: 'cce-7', sourceId: 'cc-dec-esc', sourcePort: 'true', targetId: 'cc-asg-esc' },
      { id: 'cce-8', sourceId: 'cc-asg-esc', sourcePort: 'out', targetId: 'cc-l2' },
      { id: 'cce-9', sourceId: 'cc-l2', sourcePort: 'out', targetId: 'cc-out' },
    ],
  };
}

function createCallCenterOptimized(): SimModel {
  const opt = structuredClone(createCallCenterBaseline());
  opt.id = 'call-center-opt';
  opt.name = '企业呼叫中心 · 优化方案 (升级IVR+扩容坐席)';
  opt.resources[0].capacity = 4; // 一线 3 -> 4
  opt.resources[1].capacity = 2; // 二线 1 -> 2
  const decIvr = opt.nodes.find((n) => n.id === 'cc-dec-ivr');
  if (decIvr && decIvr.type === 'decide') {
    decIvr.name = 'IVR 自助解决? (42%)';
    decIvr.config.probability = 42;
  }
  return opt;
}

export const INDUSTRY_SHOWCASES: IndustryShowcase[] = [
  {
    id: 'smart-factory',
    category: '制造 · 智能工厂',
    title: '精益加工、托盘打包与返工产线',
    summary:
      '展示 CNC 多机并行、Batch 4件装盘进入热处理炉、Disbatch 拆盘质检以及高优先级返工回流的完整离散制造系统。',
    highlights: ['Batch 打包', 'Disbatch 拆包', 'Priority 返工插队'],
    optimizationTitle: '增配 1 台 CNC + 精益 3 件小批 + 良率 94%',
    optimizationSummary:
      '通过扩充瓶颈 CNC 产能、缩小托盘批量降低组批等待，并改进工艺将一次合格率提升至 94%。',
    baseline: createSmartFactoryBaseline(),
    optimized: createSmartFactoryOptimized(),
  },
  {
    id: 'bus-transit',
    category: '交通 · 公交系统',
    title: '城市公交枢纽候车与班次拾客',
    summary:
      '双到达流协同建模：乘客随机进站进入 Hold 候车队列，定时班车通过 Pick-Up 批量载客，干线行驶后在 Disbatch 下客。',
    highlights: ['Hold 候车队列', 'Pick-Up 进站上客', 'Disbatch 终点下客'],
    optimizationTitle: '发车间隔 14→8 min + 大容量巴士 18 座',
    optimizationSummary:
      '加密早高峰发车频次并升级大容量车体，显著缩短站台乘客候车时长并消除高峰滞留。',
    baseline: createBusTransitBaseline(),
    optimized: createBusTransitOptimized(),
  },
  {
    id: 'convenience-store',
    category: '零售 · 便利店',
    title: '早高峰鲜食加热与收银通道分流',
    summary:
      '基于顾客购物件数属性 (itemCount) 自动分流自助扫码与人工收银，同时模拟热食微波炉排队瓶颈。',
    highlights: ['属性条件分流', '多资源协同', '自助/人工分流'],
    optimizationTitle: '双微波炉 + 扩充自助机至 2 台 (<=4件引导自助)',
    optimizationSummary:
      '增加 1 台微波炉与 1 台自助收银终端，将中轻购顾客引导至自助通道，释放人工收银压力。',
    baseline: createConvenienceStoreBaseline(),
    optimized: createConvenienceStoreOptimized(),
  },
  {
    id: 'hospital-er',
    category: '医疗 · 医院急诊',
    title: '急诊分级诊疗、候诊室与抢救通道',
    summary:
      '根据伤情指数 (acuity) 自动识别危重症并提权，在 Hold 候诊区按高优先级排序，检测医生空闲即刻接诊。',
    highlights: ['Hold 资源触发放行', 'Priority High 危重插队', '多阶段诊疗'],
    optimizationTitle: '高峰增配 1 名急诊医生 + 双检验技师窗口',
    optimizationSummary:
      '在高峰时段扩充医生与影像检验供给，避免危重与普通患者在候诊及检查环节二次积压。',
    baseline: createHospitalErBaseline(),
    optimized: createHospitalErOptimized(),
  },
  {
    id: 'bank-branch',
    category: '金融 · 商业银行',
    title: '营业厅分级叫号与 VIP 优先服务',
    summary:
      '普通储户与 VIP 客户在同一智能叫号大厅 (Hold) 按优先级动态排序，并按业务类型路由至综合柜面或贵宾理财室。',
    highlights: ['Hold 智能叫号', 'VIP 属性提权', '多柜种分流'],
    optimizationTitle: '弹性 3 号柜面 + 双理财顾问 + 预填单提速',
    optimizationSummary:
      '通过高峰增开弹性综合柜员与双理财顾问窗口并配合大堂预填单指引，消除双重瓶颈并显著压降等待时长。',
    baseline: createBankBranchBaseline(),
    optimized: createBankBranchOptimized(),
  },
  {
    id: 'call-center',
    category: '客服 · 呼叫中心',
    title: 'IVR 智能语音与两级人工坐席升级',
    summary:
      '模拟高峰呼入话务先经 IVR 自助导航，人工转接后进入一线坐席排队，复杂问题标记升级至二线专家坐席。',
    highlights: ['IVR 延时分流', '两级坐席队列', '工单属性升级'],
    optimizationTitle: 'IVR 自助率 24%→42% + 扩容一/二线坐席',
    optimizationSummary:
      '优化智能语音问答分流比例，并分别增配 1 名一线与二线坐席，彻底消除长尾话务积压。',
    baseline: createCallCenterBaseline(),
    optimized: createCallCenterOptimized(),
  },
];

export const PRESET_MODELS: SimModel[] = INDUSTRY_SHOWCASES.map(
  (s) => s.baseline
);

export function clonePreset(presetId: string): SimModel {
  const found =
    INDUSTRY_SHOWCASES.find((s) => s.id === presetId)?.baseline ??
    INDUSTRY_SHOWCASES[0].baseline;
  return structuredClone(found);
}
