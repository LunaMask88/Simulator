import type {
  SavedModelRecord,
  SavedModelSource,
  SimModel,
  TimeUnit,
} from './types.ts';

export const SAVED_MODELS_STORAGE_KEY = 'flowsim_saved_models_v1';

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_TIME_UNITS: ReadonlySet<string> = new Set(['min', 'sec', 'hr', 'day']);

export function createSavedModelId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `sm_${Date.now()}_${rand}`;
}

export function isValidSavedModelId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && VALID_ID_RE.test(id);
}

/**
 * Recursively removes undefined values and normalizes non-finite numbers
 * so objects can be stored cleanly in Firestore maps or localStorage.
 */
export function sanitizeForStorage<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForStorage(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = sanitizeForStorage(val);
      }
    }
    return out as T;
  }
  return value;
}

export function sanitizeSimModelForSave(
  rawModel: SimModel,
  overrideName?: string,
  overrideDescription?: string
): SimModel {
  const cleanName = (overrideName ?? rawModel.name ?? '未命名仿真模型')
    .trim()
    .slice(0, 120) || '未命名仿真模型';
  const cleanDesc = (overrideDescription ?? rawModel.description ?? '')
    .trim()
    .slice(0, 600);
  const cleanModelId =
    (rawModel.id || createSavedModelId()).trim().slice(0, 128) ||
    createSavedModelId();

  const rawTimeUnit = rawModel.settings?.timeUnit;
  const timeUnit: TimeUnit = VALID_TIME_UNITS.has(rawTimeUnit)
    ? rawTimeUnit
    : 'min';

  const sanitized: SimModel = {
    id: cleanModelId,
    name: cleanName,
    description: cleanDesc,
    nodes: sanitizeForStorage((rawModel.nodes ?? []).slice(0, 200)),
    edges: sanitizeForStorage((rawModel.edges ?? []).slice(0, 400)),
    resources: sanitizeForStorage((rawModel.resources ?? []).slice(0, 100)),
    settings: {
      horizon:
        Number.isFinite(rawModel.settings?.horizon) && rawModel.settings.horizon > 0
          ? rawModel.settings.horizon
          : 480,
      seed: Number.isFinite(rawModel.settings?.seed) ? rawModel.settings.seed : 1001,
      timeUnit,
      maxEvents:
        Number.isFinite(rawModel.settings?.maxEvents) &&
        rawModel.settings.maxEvents > 0
          ? rawModel.settings.maxEvents
          : 50000,
    },
  };

  if (Array.isArray(rawModel.variables)) {
    sanitized.variables = sanitizeForStorage(rawModel.variables.slice(0, 100));
  }
  if (Array.isArray(rawModel.pinnedCharts)) {
    sanitized.pinnedCharts = sanitizeForStorage(rawModel.pinnedCharts.slice(0, 30));
  }

  return sanitized;
}

export function buildSavedModelRecord(params: {
  model: SimModel;
  source: SavedModelSource;
  name?: string;
  description?: string;
  existingId?: string;
  existingCreatedAt?: string;
  ownerId?: string;
  syncedToCloud?: boolean;
}): SavedModelRecord {
  const nowIso = new Date().toISOString();
  const id =
    params.existingId && isValidSavedModelId(params.existingId)
      ? params.existingId
      : createSavedModelId();
  const sanitizedModel = sanitizeSimModelForSave(
    params.model,
    params.name,
    params.description
  );

  return {
    id,
    name: sanitizedModel.name,
    description: sanitizedModel.description,
    source: params.source,
    nodeCount: sanitizedModel.nodes.length,
    edgeCount: sanitizedModel.edges.length,
    resourceCount: sanitizedModel.resources.length,
    model: sanitizedModel,
    createdAt: params.existingCreatedAt ?? nowIso,
    updatedAt: nowIso,
    ...(params.ownerId ? { ownerId: params.ownerId } : {}),
    ...(params.syncedToCloud !== undefined
      ? { syncedToCloud: params.syncedToCloud }
      : {}),
  };
}

export function sortSavedModels(records: SavedModelRecord[]): SavedModelRecord[] {
  return [...records].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function upsertSavedModelInList(
  list: SavedModelRecord[],
  record: SavedModelRecord
): SavedModelRecord[] {
  const filtered = list.filter((item) => item.id !== record.id);
  return sortSavedModels([record, ...filtered]);
}

export function removeSavedModelFromList(
  list: SavedModelRecord[],
  id: string
): SavedModelRecord[] {
  return list.filter((item) => item.id !== id);
}

export function mergeSavedModels(
  localList: SavedModelRecord[],
  cloudList: SavedModelRecord[]
): SavedModelRecord[] {
  const byId = new Map<string, SavedModelRecord>();
  for (const item of localList) {
    byId.set(item.id, item);
  }
  for (const cloudItem of cloudList) {
    byId.set(cloudItem.id, { ...cloudItem, syncedToCloud: true });
  }
  return sortSavedModels(Array.from(byId.values()));
}

export function loadLocalSavedModels(): SavedModelRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_MODELS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is SavedModelRecord =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        isValidSavedModelId(item.id) &&
        typeof item.name === 'string' &&
        item.model &&
        Array.isArray(item.model.nodes) &&
        Array.isArray(item.model.edges) &&
        Array.isArray(item.model.resources)
    );
    return sortSavedModels(valid);
  } catch {
    return [];
  }
}

export function saveLocalSavedModels(records: SavedModelRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SAVED_MODELS_STORAGE_KEY,
      JSON.stringify(records)
    );
  } catch {
    // ignore storage quota errors
  }
}
