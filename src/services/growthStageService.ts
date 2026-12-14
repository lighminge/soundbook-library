import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  Firestore,
} from 'firebase/firestore';
import { GrowthStage } from '../types';
import { getDbInstance } from './storageService';
import { DEFAULT_GROWTH_STAGES_100 } from '../constants/defaultGrowthStages';

const LOCAL_GROWTH_STAGES_KEY = 'soundbook_growth_stages_v1';

/** 當成長階段設定更新時廣播給左下角成長精靈與其他元件 */
export const GROWTH_STAGES_CHANGED_EVENT = 'soundbook-growth-stages-changed';

export const DEFAULT_GROWTH_STAGES: GrowthStage[] = DEFAULT_GROWTH_STAGES_100;

export function sortGrowthStages(stages: GrowthStage[]): GrowthStage[] {
  return [...stages].sort((a, b) => {
    if (a.minMinutes !== b.minMinutes) return a.minMinutes - b.minMinutes;
    if (a.order !== b.order) return a.order - b.order;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function notifyGrowthStagesChanged(stages?: GrowthStage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(GROWTH_STAGES_CHANGED_EVENT, { detail: { stages } })
    );
  } catch {
    // ignore
  }
}

function readLocalGrowthStages(): GrowthStage[] {
  try {
    const raw = localStorage.getItem(LOCAL_GROWTH_STAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string');
  } catch {
    return [];
  }
}

function writeLocalGrowthStages(stages: GrowthStage[]): void {
  try {
    localStorage.setItem(LOCAL_GROWTH_STAGES_KEY, JSON.stringify(sortGrowthStages(stages)));
  } catch (e) {
    console.warn('儲存本機成長階段設定失敗:', e);
  }
}

function sanitizeStage(stage: GrowthStage): GrowthStage {
  const now = new Date().toISOString();
  const minMinutes = Math.min(
    1000000,
    Math.max(0, Math.round(Number(stage.minMinutes) || 0))
  );
  const order = Math.min(10000, Math.max(0, Math.round(Number(stage.order) || 0)));
  return {
    id: String(stage.id).trim().slice(0, 120),
    name: String(stage.name || '未命名階段').trim().slice(0, 60) || '未命名階段',
    minMinutes,
    icon: String(stage.icon || 'Sprout').trim().slice(0, 60) || 'Sprout',
    themeColor: String(stage.themeColor || '#2E7D32').trim().slice(0, 30) || '#2E7D32',
    description: String(stage.description || '').trim().slice(0, 300),
    order,
    createdAt: stage.createdAt || now,
    updatedAt: now,
  };
}

/** 檢查是否為舊版預設的 6 階段資料（stage_1 ~ stage_6），若是則自動無縫升級至新版 100 階段 */
function isLegacySixStageSeed(stages: GrowthStage[]): boolean {
  if (stages.length !== 6) return false;
  const legacyIds = new Set(['stage_1', 'stage_2', 'stage_3', 'stage_4', 'stage_5', 'stage_6']);
  return stages.every((s) => legacyIds.has(s.id));
}

/** 使用 Firestore writeBatch 批次寫入與刪除（每次最多 400 筆，大幅加快 100 階段寫入速度） */
async function batchSyncStagesToFirestore(
  db: Firestore,
  stagesToSet: GrowthStage[],
  idsToDelete: string[] = []
): Promise<void> {
  const ops: Array<{ type: 'set'; stage: GrowthStage } | { type: 'delete'; id: string }> = [
    ...idsToDelete.map((id) => ({ type: 'delete' as const, id })),
    ...stagesToSet.map((stage) => ({ type: 'set' as const, stage: sanitizeStage(stage) })),
  ];
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'delete') {
        batch.delete(doc(db, 'growthStages', op.id));
      } else {
        batch.set(doc(db, 'growthStages', op.stage.id), op.stage);
      }
    }
    await batch.commit();
  }
}

/**
 * 載入所有成長階段設定（優先從雲端 Firestore 讀取；若為空或為舊版 6 階段種子則自動升級至預設 100 階段）
 */
export async function loadGrowthStages(): Promise<GrowthStage[]> {
  const db = getDbInstance();
  if (db) {
    try {
      const snap = await getDocs(collection(db, 'growthStages'));
      if (!snap.empty) {
        const cloudStages = sortGrowthStages(
          snap.docs
            .map((d) => d.data() as GrowthStage)
            .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
        );
        if (cloudStages.length > 0) {
          // 若仍為初版預設 6 階段，自動升級至完整的 100 階段並批次同步雲端
          if (isLegacySixStageSeed(cloudStages)) {
            const upgraded = sortGrowthStages(DEFAULT_GROWTH_STAGES_100);
            writeLocalGrowthStages(upgraded);
            await batchSyncStagesToFirestore(db, upgraded).catch((err) =>
              console.warn('自動升級雲端 100 成長階段失敗:', err)
            );
            notifyGrowthStagesChanged(upgraded);
            return upgraded;
          }
          writeLocalGrowthStages(cloudStages);
          return cloudStages;
        }
      }
      // 若雲端為空，檢查本機是否已有自訂設定（排除舊版 6 階段），否則種入預設 100 階段並批次寫入雲端
      const local = readLocalGrowthStages();
      const seed = sortGrowthStages(
        local.length > 0 && !isLegacySixStageSeed(local) ? local : DEFAULT_GROWTH_STAGES_100
      );
      writeLocalGrowthStages(seed);
      await batchSyncStagesToFirestore(db, seed).catch((err) =>
        console.warn('初始化雲端 100 成長階段失敗:', err)
      );
      return seed;
    } catch (e) {
      console.warn('從 Firestore 讀取成長階段設定失敗，改用本機設定:', e);
    }
  }

  const local = readLocalGrowthStages();
  if (local.length > 0 && !isLegacySixStageSeed(local)) {
    return sortGrowthStages(local);
  }
  const defaults = sortGrowthStages(DEFAULT_GROWTH_STAGES_100);
  writeLocalGrowthStages(defaults);
  return defaults;
}

/**
 * 新增或更新單一成長階段（同步本機與 Firestore）
 */
export async function saveGrowthStage(stage: GrowthStage): Promise<GrowthStage[]> {
  const clean = sanitizeStage(stage);
  const current = readLocalGrowthStages();
  const baseList = current.length > 0 ? current : [...DEFAULT_GROWTH_STAGES_100];
  const existsIdx = baseList.findIndex((s) => s.id === clean.id);
  const nextList =
    existsIdx >= 0
      ? baseList.map((s) =>
          s.id === clean.id ? { ...clean, createdAt: s.createdAt || clean.createdAt } : s
        )
      : [...baseList, clean];

  const sorted = sortGrowthStages(nextList);
  writeLocalGrowthStages(sorted);

  const db = getDbInstance();
  if (db) {
    try {
      const toWrite =
        existsIdx >= 0
          ? { ...clean, createdAt: baseList[existsIdx].createdAt || clean.createdAt }
          : clean;
      await setDoc(doc(db, 'growthStages', toWrite.id), toWrite);
    } catch (e) {
      console.warn('儲存成長階段至 Firestore 失敗，已保存在本機:', e);
    }
  }

  notifyGrowthStagesChanged(sorted);
  return sorted;
}

/**
 * 批次儲存多個或全部成長階段（使用 Firestore writeBatch 原子同步，適用於批次修改時數、衝突自動順延、拖曳排序）
 */
export async function saveAllGrowthStages(stages: GrowthStage[]): Promise<GrowthStage[]> {
  const sanitized = sortGrowthStages(stages.map((s) => sanitizeStage(s)));
  writeLocalGrowthStages(sanitized);

  const db = getDbInstance();
  if (db) {
    try {
      await batchSyncStagesToFirestore(db, sanitized);
    } catch (e) {
      console.warn('批次儲存成長階段至 Firestore 失敗，已保存在本機:', e);
    }
  }

  notifyGrowthStagesChanged(sanitized);
  return sanitized;
}

export interface ConflictShiftItem {
  stage: GrowthStage;
  oldMinutes: number;
  newMinutes: number;
  delta: number;
}

export interface ConflictCascadePlan {
  hasConflict: boolean;
  conflictWith: GrowthStage | null;
  suggestedStep: number;
  usedStep: number;
  affected: ConflictShiftItem[];
  resultingStages: GrowthStage[];
}

/**
 * 偵測單一階段儲存時是否與其他階段的累計分鐘數衝突；
 * 若衝突，自動將所有受影響的後續階段依 step 順延加時，確保 100% 無重複且嚴格遞增。
 */
export function computeConflictCascade(
  currentStages: GrowthStage[],
  candidateStage: GrowthStage,
  customStep?: number
): ConflictCascadePlan {
  const others = sortGrowthStages(
    currentStages.filter((s) => s.id !== candidateStage.id)
  );
  const conflictIdx = others.findIndex(
    (s) => s.minMinutes === candidateStage.minMinutes
  );

  if (conflictIdx === -1) {
    return {
      hasConflict: false,
      conflictWith: null,
      suggestedStep: 10,
      usedStep: 10,
      affected: [],
      resultingStages: sortGrowthStages([...others, candidateStage]),
    };
  }

  const conflictWith = others[conflictIdx];
  const gapAfter =
    conflictIdx + 1 < others.length
      ? others[conflictIdx + 1].minMinutes - conflictWith.minMinutes
      : 0;
  const gapBefore =
    conflictIdx - 1 >= 0
      ? conflictWith.minMinutes - others[conflictIdx - 1].minMinutes
      : 0;
  const suggestedStep = Math.max(
    1,
    gapAfter > 0 ? gapAfter : gapBefore > 0 ? gapBefore : 10
  );
  const usedStep = Math.max(
    1,
    Math.min(100000, Math.round(Number(customStep) || suggestedStep))
  );

  const now = new Date().toISOString();
  const updatedOthers = [...others];
  const affected: ConflictShiftItem[] = [];
  let prevMin = candidateStage.minMinutes;

  for (let i = conflictIdx; i < updatedOthers.length; i++) {
    const st = updatedOthers[i];
    if (st.minMinutes <= prevMin) {
      const nextMin = Math.min(1000000, prevMin + usedStep);
      const delta = nextMin - st.minMinutes;
      const shifted: GrowthStage = {
        ...st,
        minMinutes: nextMin,
        updatedAt: now,
      };
      updatedOthers[i] = shifted;
      affected.push({
        stage: shifted,
        oldMinutes: st.minMinutes,
        newMinutes: nextMin,
        delta,
      });
      prevMin = nextMin;
    } else {
      break;
    }
  }

  const resultingStages = sortGrowthStages([...updatedOthers, candidateStage]).map(
    (s, idx) => ({ ...s, order: idx + 1 })
  );

  return {
    hasConflict: true,
    conflictWith,
    suggestedStep,
    usedStep,
    affected,
    resultingStages,
  };
}

/**
 * 拖曳更改成長階段順序：保留原有各階時數里程碑梯度，將拖曳的階段移至目標位置並自動更新各階等級與累計分鐘數
 */
export function reorderStagesByDrag(
  currentStages: GrowthStage[],
  fromStageId: string,
  toStageId: string
): {
  nextStages: GrowthStage[];
  movedStage: GrowthStage;
  fromLevel: number;
  toLevel: number;
  newMinutes: number;
} | null {
  if (!fromStageId || !toStageId || fromStageId === toStageId) return null;
  const sorted = sortGrowthStages(currentStages);
  const fromIdx = sorted.findIndex((s) => s.id === fromStageId);
  const toIdx = sorted.findIndex((s) => s.id === toStageId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;

  const timeSlots = sorted.map((s) => s.minMinutes);
  const reordered = [...sorted];
  const [moved] = reordered.splice(fromIdx, 1);
  reordered.splice(toIdx, 0, moved);

  const now = new Date().toISOString();
  const nextStages = reordered.map((st, idx) => {
    const targetMinutes = timeSlots[idx];
    const targetOrder = idx + 1;
    const changed = st.minMinutes !== targetMinutes || st.order !== targetOrder;
    return changed
      ? { ...st, minMinutes: targetMinutes, order: targetOrder, updatedAt: now }
      : st;
  });

  return {
    nextStages,
    movedStage: nextStages[toIdx],
    fromLevel: fromIdx + 1,
    toLevel: toIdx + 1,
    newMinutes: timeSlots[toIdx],
  };
}

/**
 * 刪除指定成長階段（至少保留 1 個階段）
 */
export async function deleteGrowthStage(stageId: string): Promise<GrowthStage[]> {
  const current = readLocalGrowthStages();
  const baseList = current.length > 0 ? current : [...DEFAULT_GROWTH_STAGES_100];
  if (baseList.length <= 1) {
    return sortGrowthStages(baseList);
  }
  const nextList = sortGrowthStages(baseList.filter((s) => s.id !== stageId));
  writeLocalGrowthStages(nextList);

  const db = getDbInstance();
  if (db) {
    try {
      await deleteDoc(doc(db, 'growthStages', stageId));
    } catch (e) {
      console.warn('從 Firestore 刪除成長階段失敗:', e);
    }
  }

  notifyGrowthStagesChanged(nextList);
  return nextList;
}

/**
 * 恢復為系統預設的 100 個成長階段（使用 writeBatch 原子同步覆蓋雲端與本機）
 */
export async function resetDefaultGrowthStages(): Promise<GrowthStage[]> {
  const now = new Date().toISOString();
  const freshDefaults = DEFAULT_GROWTH_STAGES_100.map((s) => ({
    ...s,
    createdAt: s.createdAt,
    updatedAt: now,
  }));

  const db = getDbInstance();
  if (db) {
    try {
      const snap = await getDocs(collection(db, 'growthStages'));
      const defaultIds = new Set(freshDefaults.map((s) => s.id));
      const extraIds = snap.docs.filter((d) => !defaultIds.has(d.id)).map((d) => d.id);
      await batchSyncStagesToFirestore(db, freshDefaults, extraIds);
    } catch (e) {
      console.warn('重置雲端 100 成長階段失敗:', e);
    }
  }

  const sorted = sortGrowthStages(freshDefaults);
  writeLocalGrowthStages(sorted);
  notifyGrowthStagesChanged(sorted);
  return sorted;
}

export interface GrowthProgressResult {
  stages: GrowthStage[];
  currentStage: GrowthStage;
  currentStageIndex: number; // 0-based
  levelNumber: number; // 1-based
  nextStage: GrowthStage | null;
  totalSeconds: number;
  totalMinutes: number; // 帶小數的精確分鐘數
  progressPercent: number; // 0 ~ 100
  remainingMinutes: number; // 距離下一階段還差幾分鐘（已達最高階則為 0）
  isMaxStage: boolean;
}

/**
 * 根據帳號累計播放秒數與成長階段設定，計算目前階段與升級進度
 */
export function resolveGrowthProgress(
  totalSeconds: number,
  rawStages: GrowthStage[]
): GrowthProgressResult {
  const safeSeconds = Math.max(0, Number.isFinite(totalSeconds) ? totalSeconds : 0);
  const totalMinutes = safeSeconds / 60;
  const stages = sortGrowthStages(
    rawStages && rawStages.length > 0 ? rawStages : DEFAULT_GROWTH_STAGES_100
  );

  let currentIdx = 0;
  for (let i = 0; i < stages.length; i++) {
    if (totalMinutes >= stages[i].minMinutes) {
      currentIdx = i;
    } else {
      break;
    }
  }

  const currentStage = stages[currentIdx];
  const nextStage = currentIdx + 1 < stages.length ? stages[currentIdx + 1] : null;
  const isMaxStage = !nextStage;

  let progressPercent = 100;
  let remainingMinutes = 0;
  if (nextStage) {
    const span = Math.max(0.001, nextStage.minMinutes - currentStage.minMinutes);
    const gained = Math.max(0, totalMinutes - currentStage.minMinutes);
    progressPercent = Math.min(100, Math.max(0, (gained / span) * 100));
    remainingMinutes = Math.max(0, nextStage.minMinutes - totalMinutes);
  }

  return {
    stages,
    currentStage,
    currentStageIndex: currentIdx,
    levelNumber: currentIdx + 1,
    nextStage,
    totalSeconds: safeSeconds,
    totalMinutes,
    progressPercent,
    remainingMinutes,
    isMaxStage,
  };
}

/** 將秒數格式化為友善中文時長（如：2 小時 15 分、42 分 18 秒） */
export function formatListeningDurationZh(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return `${hours} 小時 ${mins} 分`;
  }
  if (mins > 0) {
    return remSec > 0 ? `${mins} 分 ${remSec} 秒` : `${mins} 分鐘`;
  }
  return `${remSec} 秒`;
}
