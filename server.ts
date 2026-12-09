import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { validateModel } from './src/sim/engine.ts';
import {
  normalizeGeneratedModel,
  normalizeModifiedModelPreservingLayout,
} from './src/sim/modelLayout.ts';
import type { SimModel } from './src/sim/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SYSTEM_INSTRUCTION = `你是一位资深离散事件系统仿真专家（精通 Arena、FlexSim 与工业工程建模）。
请根据用户的自然语言业务需求，生成一个完整、可直接运行且参数合理的离散事件仿真模型 JSON。

必须严格输出单个 JSON 对象（不要 markdown 代码块、不要多余说明），字段结构如下：
{
  "name": "简短模型名称（中文，<=24字）",
  "description": "一句话说明建模逻辑与瓶颈观察点",
  "settings": { "horizon": 480, "seed": 2026, "timeUnit": "min" }, // timeUnit 支持 "sec" | "min" | "hr" | "day"
  "resources": [
    { "id": "res-1", "name": "资源中文名", "capacity": 2, "costPerHour": 80, "color": "#2563EB" }
  ],
  "variables": [
    { "id": "gv-1", "name": "unitRevenue", "label": "单件营收", "initialValue": 35, "unit": "¥", "kind": "parameter", "numberType": "decimal" },
    { "id": "gv-2", "name": "totalRevenue", "label": "累计营收", "initialValue": 0, "unit": "¥", "kind": "accumulator", "numberType": "integer" }
  ],
  "nodes": [
    {
      "id": "n-in",
      "type": "input",
      "name": "实体到达（简短中文业务名）",
      "config": {}
    }
    // 每个 node 必须包含 id, type, name(具体中文步骤名称，如"收银点单"、"咖啡制作"、"累加营收"、"离开系统"), config
    // 支持的 node.type 及对应 config 格式如下：
    // 1. "input": config: { entityType, entityColor, arrivalDist, batchSize, maxArrivals: null, firstCreation: 0, initialAttributes: [{ id, key, valueType: "number"|"string"|"distribution", value, dist }] }
    // 2. "process": config: { action: "seize-delay-release"|"delay", resources: [{ resourceId, quantity: 1 }], queueDiscipline: "fifo"|"lifo"|"priority-high"|"priority-low", priorityAttribute: "priority", delaySource: "distribution"|"attribute", delayDist, delayAttribute: "" }
    // 3. "assign": config: { assignments: [{ id, target: "attribute"|"entityType"|"entityColor", key, operator: "set"|"add"|"sub"|"mul"|"sample", valueType: "number"|"string", value, dist }] }
    // 4. "decide": config: { mode: "probability"|"attribute", probability: 75, attributeKey: "priority", comparator: ">=", compareValue: 5 } (注意：decide 的出线必须使用 sourcePort: "true" 和 "false")
    // 5. "batch": config: { batchSize: 4, batchType: "temporary"|"permanent", rule: "any"|"by-attribute", matchAttribute: "", attributeRule: "first"|"last"|"sum", representativeType: "打包批次", representativeColor: "#0D9488" }
    // 6. "disbatch": config: { mode: "split-batch"|"duplicate", duplicateCount: 1, inheritBatchAttributes: false }
    // 7. "hold": config: { mode: "wait-for-pickup"|"resource-available"|"queue-threshold"|"wip-below"|"clock-interval", queueDiscipline: "fifo"|"priority-high", priorityAttribute: "priority", resourceId, threshold: 1, interval: 10, releaseLimit: 0 }
    // 8. "pickup": config: { targetHoldNodeId, maxQuantity: 10, pickupMode: "batch-into-carrier"|"release-together", loadCountAttribute: "loadCount", dwellTime: 1 }
    // 9. "variable": config: { rules: [{ id, variableName, operator: "add"|"sub"|"set"|"mul"|"formula", value: 1, expression: "totalRevenue + unitRevenue" }] }
    // 10. "custom": config: { functionName, description, delayExpression: "0", statements: [{ id, targetType: "attribute"|"variable", targetKey, expression }] }
    // 11. "output": config: { recordStats: true }
  ],
  "edges": [
    { "id": "e1", "sourceId": "n-in", "sourcePort": "out", "targetId": "n-p1" }
  ]
}

分布对象 (arrivalDist / delayDist) 格式（可选附加 "numberType": "integer" | "decimal" 约束输出整数或小数）：
- { "type": "constant", "value": 5 }
- { "type": "exponential", "mean": 2.5 }
- { "type": "uniform", "min": 1.5, "max": 4.0 }
- { "type": "normal", "mean": 4.0, "stdDev": 0.8 }
- { "type": "triangular", "min": 2.0, "mode": 3.5, "max": 6.0 }

建模约束（必须遵守）：
1. 至少 1 个 input 和 1 个 output，所有节点通过 edges 完整联通，不要留下孤立节点（wait-for-pickup 模式的 hold 除外，它由 pickup 的 targetHoldNodeId 引用）。
2. 所有 process 引用的 resourceId 必须存在于 resources 数组中。
3. 如果涉及营收、成本、罚金或计数统计，请定义对应 variables 并在合适位置加入 variable 或 custom 节点进行实时累加。
4. 节点总数控制在 5~11 个之间，确保到达率与服务率匹配合理（有适度排队现象，方便用户后续用优化器调优）。
5. 合法变量名仅使用英文字母与下划线（如 unitRevenue, totalRevenue, orderCost），公式仅使用 + - * / % ( ) 比较符逻辑符及 min/max/abs/round/clamp/if/sqrt/uniform/exponential/normal/triangular。`;

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

interface GenerateFileContext {
  fileName?: string;
  fileType?: string;
  summary?: string;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/generate-model', async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const rawFile =
      req.body?.fileContext && typeof req.body.fileContext === 'object'
        ? (req.body.fileContext as GenerateFileContext)
        : null;

    const prompt = rawPrompt.trim();
    const fileSummary = typeof rawFile?.summary === 'string' ? rawFile.summary.trim() : '';
    const fileName = typeof rawFile?.fileName === 'string' ? rawFile.fileName.trim() : '';

    if (prompt.length < 4 && fileSummary.length < 4) {
      res.status(400).json({ error: '请输入至少 4 个字的业务流程描述，或导入有效的业务/数据文件。' });
      return;
    }
    if (prompt.length > 8000 || fileSummary.length > 10000) {
      res.status(400).json({ error: '输入内容或文件摘要超过长度上限，请精简后重试。' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: '当前环境未配置 GEMINI_API_KEY，请在 Settings > Secrets 中配置后再试。',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const isTransientBusy = (err: unknown): boolean => {
        const m = err instanceof Error ? err.message : String(err);
        return (
          m.includes('503') ||
          m.includes('UNAVAILABLE') ||
          m.includes('high demand') ||
          m.includes('temporarily')
        );
      };

      const userParts: string[] = [];
      if (prompt) {
        userParts.push(`用户业务建模需求：\n${prompt}`);
      }
      if (fileSummary) {
        userParts.push(
          `导入参考文件${fileName ? `（${fileName}）` : ''}解析内容与数据统计：\n${fileSummary}`
        );
      }
      userParts.push('请生成对应的 FlowSim 离散事件仿真模型 JSON。');

      const callModel = (modelName: string) =>
        ai.models.generateContent({
          model: modelName,
          contents: userParts.join('\n\n'),
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            ...(modelName.startsWith('gemini-4')
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });

      const candidateModels = [
        'gemini-4-hydrogen',
        'gemini-3.1-flash-lite',
      ];
      let response;
      let lastErr: unknown;
      for (let i = 0; i < candidateModels.length; i++) {
        try {
          response = await callModel(candidateModels[i]);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientBusy(err) || i === candidateModels.length - 1) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 700 * (i + 1)));
        }
      }
      if (!response) throw lastErr;

      const text = response.text;
      if (!text || !text.trim()) {
        res.status(502).json({ error: '模型生成返回为空，请换一种描述后重试。' });
        return;
      }

      const parsed = extractJsonObject(text);
      const model = normalizeGeneratedModel(parsed);
      const issues = validateModel(model);

      if (model.nodes.length < 2) {
        res.status(502).json({ error: '生成的模型节点数不足，请补充更清晰的业务流程步骤。' });
        return;
      }

      res.json({
        model,
        issues,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('403') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error: 'API 密钥无效或无权限，请在 Settings > Secrets 中检查您的密钥配置。',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: '当前调用配额已达上限，请稍后再试或在 Settings > Secrets 中更换配额更高的密钥。',
        });
        return;
      }
      if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
        res.status(503).json({
          error: 'AI 建模服务当前请求量较高，请稍候数秒后重新点击「生成画布模板」。',
        });
        return;
      }
      res.status(500).json({
        error: '生成仿真模型失败，请调整描述或稍后重试。',
      });
    }
  });

  app.post('/api/chat-modify-model', async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const rawModel = req.body?.currentModel as SimModel | undefined;
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];

    if (!rawPrompt || rawPrompt.length > 4000) {
      res.status(400).json({ error: '请输入 1~4000 字的对话或修改指令。' });
      return;
    }
    if (!rawModel || !Array.isArray(rawModel.nodes) || !Array.isArray(rawModel.edges)) {
      res.status(400).json({ error: '缺少有效的当前画布模型数据。' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: '当前环境未配置 GEMINI_API_KEY，请在 Settings > Secrets 中配置后再试。',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const chatInstruction = `你是 FlowSim 画布内的离散事件仿真建模助手。用户正在画布建模视图中与你对话，希望询问模型问题或直接修改当前画布上的模型。

当前模型使用与 FlowSim 完全一致的 JSON Schema（包括 timeUnit 支持 "sec" | "min" | "hr" | "day"；节点支持 input/process/assign/decide/batch/disbatch/hold/pickup/variable/custom/output）。
请严格返回单个 JSON 对象（不要 markdown 代码块），结构如下：
{
  "reply": "简明扼要的中文回复，解释分析结论或你做了哪些修改",
  "shouldModify": true | false,
  "changeSummary": ["变更要点1", "变更要点2"],
  "modifiedModel": { ...仅当 shouldModify 为 true 时提供完整 SimModel JSON... }
}

修改原则：
1. 若用户只是提问、排查报错、分析瓶颈（没有要求改模型），设置 shouldModify: false，省略 modifiedModel，在 reply 给出精准诊断与建议。
2. 若用户要求增删改节点、改参数、改时长单位（如改成 day）、添加变量/自定义函数/分流等，设置 shouldModify: true，在 modifiedModel 中输出完整可运行模型。
3. 保留未被删除的现有节点 id、连线 id 和资源 id，以保持画布排版稳定；新增的节点请确保连线完整联通，且所有自定义公式中的全局变量都在 variables 中注册。
4. 变量、初始属性、赋值规则、自定义语句及分布对象均支持可选字段 "numberType": "integer" | "decimal"（整数或小数）。
5. 合法变量名仅使用英文字母与下划线，公式仅用 + - * / % ( ) 比较符逻辑符及 min/max/abs/round/clamp/if/sqrt/uniform/exponential/normal/triangular。`;

      const compactModel = JSON.stringify({
        name: rawModel.name,
        description: rawModel.description,
        settings: rawModel.settings,
        resources: rawModel.resources,
        variables: rawModel.variables ?? [],
        nodes: rawModel.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          config: n.config,
        })),
        edges: rawModel.edges,
      });

      const historyText = rawHistory
        .slice(-6)
        .map((h: { role?: string; text?: string }) =>
          `${h.role === 'user' ? '用户' : 'AI助手'}: ${String(h.text ?? '').slice(0, 400)}`
        )
        .join('\n');

      const promptBody = [
        `当前画布模型 JSON：\n${compactModel}`,
        historyText ? `近期对话记录：\n${historyText}` : '',
        `用户最新指令：\n${rawPrompt}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const isTransientBusy = (err: unknown): boolean => {
        const m = err instanceof Error ? err.message : String(err);
        return (
          m.includes('503') ||
          m.includes('UNAVAILABLE') ||
          m.includes('high demand') ||
          m.includes('temporarily')
        );
      };

      const callModel = (modelName: string) =>
        ai.models.generateContent({
          model: modelName,
          contents: promptBody,
          config: {
            systemInstruction: chatInstruction,
            responseMimeType: 'application/json',
            ...(modelName.startsWith('gemini-4')
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        });

      const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
      let response;
      let lastErr: unknown;
      for (let i = 0; i < candidateModels.length; i++) {
        try {
          response = await callModel(candidateModels[i]);
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientBusy(err) || i === candidateModels.length - 1) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 700 * (i + 1)));
        }
      }
      if (!response) throw lastErr;

      const text = response.text;
      if (!text || !text.trim()) {
        res.status(502).json({ error: 'AI 助手返回为空，请重试。' });
        return;
      }

      const parsed = extractJsonObject(text) as {
        reply?: unknown;
        shouldModify?: unknown;
        changeSummary?: unknown;
        modifiedModel?: unknown;
      };

      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : '已处理您的请求。';
      const shouldModify = Boolean(parsed.shouldModify && parsed.modifiedModel);
      const changeSummary = Array.isArray(parsed.changeSummary)
        ? parsed.changeSummary.map((s) => String(s)).filter(Boolean).slice(0, 8)
        : [];

      if (shouldModify && parsed.modifiedModel) {
        const nextModel = normalizeModifiedModelPreservingLayout(
          parsed.modifiedModel,
          rawModel
        );
        const issues = validateModel(nextModel);
        res.json({
          reply,
          shouldModify: true,
          changeSummary,
          model: nextModel,
          issues,
        });
        return;
      }

      res.json({
        reply,
        shouldModify: false,
        changeSummary,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('403') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error: 'API 密钥无效或无权限，请在 Settings > Secrets 中检查密钥配置。',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: '当前调用配额已达上限，请稍后再试。',
        });
        return;
      }
      if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
        res.status(503).json({
          error: 'AI 助手服务当前繁忙，请稍候数秒后重试。',
        });
        return;
      }
      res.status(500).json({
        error: 'AI 对话修改失败，请换一种指令后重试。',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

const PORT = Number(process.env.PORT) || 3000;
createApp()
  .then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`FlowSim server running on http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start FlowSim server:', err);
    process.exit(1);
  });
