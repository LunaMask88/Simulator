import type { EntityRecord, SimModel, SimNode, SimSnapshot } from './types.ts';

function escHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function summarizeNodeConfig(node: SimNode): string {
  switch (node.type) {
    case 'input':
      return `实体=${node.config.entityType}; 到达=${node.config.arrivalDist.type}${
        node.config.arrivalDist.formula ? `(${node.config.arrivalDist.formula})` : ''
      }; 批量=${node.config.batchSize}`;
    case 'process':
      return `动作=${node.config.action}; 耗时=${
        node.config.delaySource === 'attribute'
          ? `attr.${node.config.delayAttribute}`
          : node.config.delayDist.type
      }`;
    case 'assign':
      return node.config.assignments
        .map((r) => `${r.target === 'attribute' ? r.key : r.target}:${r.operator}`)
        .join('; ');
    case 'decide':
      return node.config.mode === 'probability'
        ? `概率=${node.config.probability}%`
        : node.config.mode === 'formula'
        ? `公式=${node.config.formulaExpression ?? ''}`
        : `${node.config.attributeKey} ${node.config.comparator} ${node.config.compareValue}`;
    case 'batch':
      return `批量=${node.config.batchSize}; ${node.config.batchType}; 规则=${node.config.rule}`;
    case 'disbatch':
      return `模式=${node.config.mode}`;
    case 'hold':
      return `模式=${node.config.mode}; 排序=${node.config.queueDiscipline}`;
    case 'pickup':
      return `最大拾取=${node.config.maxQuantity}; 停靠=${node.config.dwellTime}`;
    case 'variable':
      return node.config.rules
        .map((r) => `${r.variableName} ${r.operator}`)
        .join('; ');
    case 'custom':
      return `函数=${node.config.functionName}; 语句=${node.config.statements
        .map((s) => `${s.targetType}.${s.targetKey}=${s.mode === 'empirical' ? '[实测]' : s.expression}`)
        .join('; ')}`;
    case 'output':
      return `统计=${node.config.recordStats ? '是' : '否'}`;
  }
}

function buildTopologySvg(model: SimModel, snapshot: SimSnapshot): string {
  if (model.nodes.length === 0) {
    return '<svg viewBox="0 0 600 180" width="100%" height="180"></svg>';
  }
  const nodeW = 152;
  const nodeH = 66;
  const minX = Math.min(...model.nodes.map((n) => n.x)) - 40;
  const minY = Math.min(...model.nodes.map((n) => n.y)) - 40;
  const maxX = Math.max(...model.nodes.map((n) => n.x + nodeW)) + 40;
  const maxY = Math.max(...model.nodes.map((n) => n.y + nodeH)) + 40;
  const vbW = Math.max(480, maxX - minX);
  const vbH = Math.max(220, maxY - minY);

  const nodeMap = new Map(model.nodes.map((n) => [n.id, n]));

  const edgesSvg = model.edges
    .map((e) => {
      const s = nodeMap.get(e.sourceId);
      const t = nodeMap.get(e.targetId);
      if (!s || !t) return '';
      const sx = s.x + nodeW;
      const sy =
        e.sourcePort === 'true'
          ? s.y + nodeH * 0.32
          : e.sourcePort === 'false'
          ? s.y + nodeH * 0.72
          : s.y + nodeH * 0.5;
      const tx = t.x;
      const ty = t.y + nodeH * 0.5;
      const cx = Math.max(42, Math.abs(tx - sx) * 0.45);
      const stroke =
        e.sourcePort === 'true'
          ? '#059669'
          : e.sourcePort === 'false'
          ? '#D97706'
          : '#64748B';
      return `<path d="M ${sx} ${sy} C ${sx + cx} ${sy}, ${tx - cx} ${ty}, ${tx} ${ty}" fill="none" stroke="${stroke}" stroke-width="2" />`;
    })
    .join('');

  const typeColors: Record<SimNode['type'], string> = {
    input: '#2563EB',
    process: '#4F46E5',
    assign: '#0284C7',
    decide: '#D97706',
    batch: '#0D9488',
    disbatch: '#0891B2',
    hold: '#EA580C',
    pickup: '#7C3AED',
    variable: '#0EA5E9',
    custom: '#C026D3',
    output: '#059669',
  };

  const nodesSvg = model.nodes
    .map((n) => {
      const st = snapshot.nodeStats[n.id];
      const accent = typeColors[n.type] ?? '#334155';
      const subText = st ? `入 ${st.entries} · 出 ${st.exits}` : n.type.toUpperCase();
      return `<g transform="translate(${n.x},${n.y})">
        <rect width="${nodeW}" height="${nodeH}" rx="8" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
        <rect width="6" height="${nodeH}" rx="2" fill="${accent}" />
        <text x="14" y="20" font-size="10" font-family="ui-monospace,monospace" fill="${accent}" font-weight="700">${escHtml(
          n.type.toUpperCase()
        )}</text>
        <text x="14" y="38" font-size="12" font-family="sans-serif" fill="#0F172A" font-weight="600">${escHtml(
          n.name.slice(0, 14)
        )}</text>
        <text x="14" y="55" font-size="10" font-family="ui-monospace,monospace" fill="#64748B">${escHtml(
          subText
        )}</text>
      </g>`;
    })
    .join('');

  return `<svg viewBox="${minX} ${minY} ${vbW} ${vbH}" width="100%" style="max-height:420px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;">
    ${edgesSvg}
    ${nodesSvg}
  </svg>`;
}

export function buildModelHtmlDocument(model: SimModel, snapshot: SimSnapshot): string {
  const unit = model.settings.timeUnit;
  const records: EntityRecord[] = snapshot.entityRecords ?? [];
  const exportedAt = new Date().toLocaleString('zh-CN');
  const topologySvg = buildTopologySvg(model, snapshot);

  const safeArchiveJson = JSON.stringify({ model, exportedAt }, null, 2).replace(
    /</g,
    '\\u003c'
  );
  const safeRecordsJson = JSON.stringify(records).replace(/</g, '\\u003c');

  const varsRows = (model.variables ?? [])
    .map((v) => {
      const finalVal = snapshot.variables?.[v.name] ?? v.initialValue;
      return `<tr>
        <td class="mono">${escHtml(v.name)}</td>
        <td>${escHtml(v.label)}</td>
        <td>${v.kind === 'parameter' ? '参数' : '累计指标'} / ${
        v.numberType === 'integer' ? '整数' : '小数'
      }</td>
        <td class="mono num">${escHtml(v.initialValue)} ${escHtml(v.unit)}</td>
        <td class="mono num">${escHtml(Number(finalVal).toFixed(2))} ${escHtml(v.unit)}</td>
      </tr>`;
    })
    .join('');

  const nodeRows = model.nodes
    .map((n) => {
      const st = snapshot.nodeStats[n.id];
      return `<tr>
        <td>${escHtml(n.name)}</td>
        <td class="mono">${escHtml(n.type.toUpperCase())}</td>
        <td class="mono">${escHtml(summarizeNodeConfig(n))}</td>
        <td class="mono num">${st ? `${st.entries} / ${st.exits}` : '-'}</td>
        <td class="mono num">${st ? st.avgWaitTime.toFixed(2) : '-'}</td>
      </tr>`;
    })
    .join('');

  const resourceRows = Object.values(snapshot.resourceStats)
    .map(
      (r) => `<tr>
        <td>${escHtml(r.name)}</td>
        <td class="mono num">${r.capacity}</td>
        <td class="mono num">${r.totalSeizes} / ${r.totalReleases}</td>
        <td class="mono num">${(r.utilization * 100).toFixed(1)}%</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(model.name)} · FlowSim 仿真模型与结果报告</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0F172A; background: #F8FAFC; line-height: 1.5; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 28px 20px 56px; }
    .header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 1px solid #CBD5E1; padding-bottom: 16px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 22px; }
    .sub { color: #64748B; font-size: 13px; margin-top: 4px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .card { background: #FFF; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 16px; margin-bottom: 18px; }
    .kpi-label { font-size: 12px; color: #64748B; }
    .kpi-val { font-size: 22px; font-weight: 700; font-family: ui-monospace, monospace; margin-top: 4px; }
    h2 { font-size: 15px; margin: 0 0 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #F1F5F9; vertical-align: top; }
    th { background: #F8FAFC; color: #475569; font-weight: 600; border-bottom: 1px solid #E2E8F0; }
    .mono { font-family: ui-monospace, Menlo, monospace; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
    input, select, button { height: 32px; padding: 0 10px; font-size: 12px; border: 1px solid #CBD5E1; border-radius: 6px; background: #FFF; color: #0F172A; }
    button { background: #2563EB; color: #FFF; border-color: #2563EB; cursor: pointer; font-weight: 500; }
    button.sec { background: #FFF; color: #0F172A; border-color: #CBD5E1; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <h1>${escHtml(model.name)}</h1>
        <div class="sub">${escHtml(model.description || '离散事件仿真系统')} · 仿真时长 ${snapshot.clock.toFixed(
          2
        )} / ${snapshot.horizon} ${escHtml(unit)} · 导出时间 ${escHtml(exportedAt)}</div>
      </div>
      <div style="display:flex;gap:8px;">
        <button type="button" class="sec" onclick="downloadJsonArchive()">下载模型 JSON</button>
        <button type="button" onclick="downloadEntityCsv()">导出实体明细 CSV</button>
      </div>
    </div>

    <div class="kpis">
      <div class="card"><div class="kpi-label">系统总完工产出</div><div class="kpi-val">${snapshot.disposedCount} 件</div></div>
      <div class="card"><div class="kpi-label">平均驻留周期</div><div class="kpi-val">${snapshot.avgCycleTime.toFixed(2)} ${escHtml(unit)}</div></div>
      <div class="card"><div class="kpi-label">平均排队等待</div><div class="kpi-val">${snapshot.avgWaitTime.toFixed(2)} ${escHtml(unit)}</div></div>
      <div class="card"><div class="kpi-label">在制 WIP / 累计创建</div><div class="kpi-val">${snapshot.wip} / ${snapshot.createdCount}</div></div>
    </div>

    <div class="card">
      <h2>仿真拓扑流程视图</h2>
      ${topologySvg}
    </div>

    <div class="card">
      <h2>资源与全局变量总览</h2>
      <table>
        <thead><tr><th>资源名</th><th class="num">容量</th><th class="num">占用 / 释放</th><th class="num">利用率</th></tr></thead>
        <tbody>${resourceRows || '<tr><td colspan="4">无资源配置</td></tr>'}</tbody>
      </table>
      ${
        varsRows
          ? `<h2 style="margin-top:16px;">全局变量 (Variables)</h2>
             <table><thead><tr><th>标识</th><th>名称</th><th>类型/数值属性</th><th class="num">初值</th><th class="num">终值</th></tr></thead><tbody>${varsRows}</tbody></table>`
          : ''
      }
    </div>

    <div class="card">
      <h2>模块配置与公式总表 (${model.nodes.length} 个模块)</h2>
      <table>
        <thead><tr><th>模块名称</th><th>类型</th><th>核心配置 / 函数公式</th><th class="num">进 / 出</th><th class="num">平均等待 (${escHtml(unit)})</th></tr></thead>
        <tbody>${nodeRows}</tbody>
      </table>
    </div>

    <div class="card">
      <h2>实体明细输出记录 (By Entity Record · 共 ${records.length} 条)</h2>
      <div class="toolbar">
        <input id="ent-q" type="text" placeholder="搜索 #ID / 实体类型 / 属性..." oninput="renderEntities()" style="min-width:220px;" />
        <select id="ent-st" onchange="renderEntities()">
          <option value="all">全部状态</option>
          <option value="disposed">已完工离开</option>
          <option value="active">在制中 (WIP)</option>
        </select>
        <span id="ent-count" class="sub" style="margin-left:auto;"></span>
      </div>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>#ID</th>
              <th>类型</th>
              <th>状态</th>
              <th class="num">到达</th>
              <th class="num">离开</th>
              <th class="num">周期 (${escHtml(unit)})</th>
              <th class="num">等待</th>
              <th class="num">服务</th>
              <th>出口 / 当前节点</th>
              <th>实体属性</th>
            </tr>
          </thead>
          <tbody id="ent-body"></tbody>
        </table>
      </div>
    </div>
  </div>

  <script type="application/json" id="flowsim-model-json">${safeArchiveJson}</script>
  <script>
    var RECORDS = ${safeRecordsJson};
    function esc(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
    function renderEntities(){
      var q = (document.getElementById('ent-q').value || '').trim().toLowerCase();
      var st = document.getElementById('ent-st').value;
      var list = RECORDS.filter(function(r){
        if(st !== 'all' && r.status !== st) return false;
        if(!q) return true;
        var hay = ('#' + r.id + ' ' + r.entityType + ' ' + (r.outputNodeName || '') + ' ' + JSON.stringify(r.attributes || {})).toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      document.getElementById('ent-count').textContent = '匹配 ' + list.length + ' / ' + RECORDS.length + ' 条 (预览前 300 条)';
      var rows = list.slice(0, 300).map(function(r){
        var attrs = Object.entries(r.attributes || {}).map(function(p){ return p[0] + '=' + p[1]; }).join(', ');
        return '<tr>' +
          '<td class="mono">#' + r.id + '</td>' +
          '<td>' + esc(r.entityType) + '</td>' +
          '<td>' + (r.status === 'disposed' ? '已完工' : '在制') + '</td>' +
          '<td class="mono num">' + Number(r.createdAt).toFixed(2) + '</td>' +
          '<td class="mono num">' + (r.disposedAt != null ? Number(r.disposedAt).toFixed(2) : '-') + '</td>' +
          '<td class="mono num">' + Number(r.cycleTime).toFixed(2) + '</td>' +
          '<td class="mono num">' + Number(r.waitTime).toFixed(2) + '</td>' +
          '<td class="mono num">' + Number(r.serviceTime).toFixed(2) + '</td>' +
          '<td>' + esc(r.outputNodeName || r.currentNodeName || '-') + '</td>' +
          '<td class="mono">' + esc(attrs || '-') + '</td>' +
        '</tr>';
      }).join('');
      document.getElementById('ent-body').innerHTML = rows || '<tr><td colspan="10">无匹配记录</td></tr>';
    }
    function downloadEntityCsv(){
      var keysSet = {};
      RECORDS.forEach(function(r){ Object.keys(r.attributes||{}).forEach(function(k){ keysSet[k]=1; }); });
      var attrKeys = Object.keys(keysSet);
      var header = ['EntityID','EntityType','Status','CreatedAt','DisposedAt','CycleTime','WaitTime','ServiceTime','Node','VisitedCount'].concat(attrKeys.map(function(k){ return 'attr.'+k; }));
      var lines = [header.join(',')];
      RECORDS.forEach(function(r){
        var base = [r.id, r.entityType, r.status, r.createdAt.toFixed(3), r.disposedAt!=null?r.disposedAt.toFixed(3):'', r.cycleTime.toFixed(3), r.waitTime.toFixed(3), r.serviceTime.toFixed(3), r.outputNodeName||r.currentNodeName||'', r.visitedCount];
        attrKeys.forEach(function(k){ base.push((r.attributes||{})[k] != null ? (r.attributes||{})[k] : ''); });
        lines.push(base.map(function(c){ return '"' + String(c).replace(/"/g,'""') + '"'; }).join(','));
      });
      var blob = new Blob(['\\uFEFF' + lines.join('\\n')], { type: 'text/csv;charset=utf-8;' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'flowsim-entities-${escHtml(model.id)}.csv';
      a.click();
    }
    function downloadJsonArchive(){
      var txt = document.getElementById('flowsim-model-json').textContent;
      var blob = new Blob([txt], { type: 'application/json;charset=utf-8;' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'flowsim-model-${escHtml(model.id)}.json';
      a.click();
    }
    renderEntities();
  </script>
</body>
</html>`;
}

export function downloadModelHtml(model: SimModel, snapshot: SimSnapshot): void {
  const html = buildModelHtmlDocument(model, snapshot);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (model.name || model.id || 'flowsim-model')
    .replace(/[^\w\u4e00-\u9fa5-]+/g, '_')
    .slice(0, 48);
  a.href = url;
  a.download = `${safeName}-report.html`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
