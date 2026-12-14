import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  Firestore,
} from 'firebase/firestore';
import { GrowthStage, GrowthStagePackConfig } from '../types';
import { getDbInstance } from './storageService';
import {
  CLASSIC_PACK_ID,
  DEFAULT_GROWTH_PACK_ID,
  getGrowthStagePackById,
  inferStagePackId,
} from '../constants/growthStagePacks';

const LOCAL_LEGACY_STAGES_KEY = 'soundbook_growth_stages_v1';
const LOCAL_PACK_STAGES_PREFIX = 'soundbook_growth_stages_pack_v2_';
const LOCAL_ACTIVE_PACK_KEY = 'soundbook_active_growth_pack_v1';

/** 當成長階段設定或啟用套組更新時，廣播給左下角成長精靈與其他元件 */
export const GROWTH_STAGES_CHANGED_EVENT = 'soundbook-growth-stages-changed';

export const DEFAULT_GROWTH_STAGES: GrowthStage[] =
  getGrowthStagePackById(CLASSIC_PACK_ID).stages;

export function sortGrowthStages(stages: GrowthStage[]): GrowthStage[] {
  return [...stages].sort((a, b) => {
    if (a.minMinutes !== b.minMinutes) return a.minMinutes - b.minMinutes;
    if (a.order !== b.order) return a.order - b.order;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function notifyGrowthStagesChanged(packId?: string, stages?: GrowthStage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(GROWTH_STAGES_CHANGED_EVENT, { detail: { packId, stages } })
    );
  } catch {
    // ignore
  }
}

export function getLocalActiveGrowthPackId(): string {
  try {
    const raw = localStorage.getItem(LOCAL_ACTIVE_PACK_KEY);
    if (raw) return getGrowthStagePackById(raw).id;
  } catch {
    // ignore
  }
  return DEFAULT_GROWTH_PACK_ID;
}

function writeLocalActiveGrowthPackId(packId: string): void {
  try {
    localStorage.setItem(LOCAL_ACTIVE_PACK_KEY, packId);
  } catch {
    // ignore
  }
}

function getLocalPackKey(packId: string): string {
  return `${LOCAL_PACK_STAGES_PREFIX}${packId}`;
}

function readLocalGrowthStages(packId: string): GrowthStage[] {
  try {
    const raw = localStorage.getItem(getLocalPackKey(packId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (s) => s && typeof s.id === 'string' && typeof s.name === 'string'
        );
      }
    }
    // 向下相容舊版第 1 套本機鍵值
    if (packId === CLASSIC_PACK_ID) {
      const legacyRaw = localStorage.getItem(LOCAL_LEGACY_STAGES_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
            .map((s) => ({ ...s, packId: CLASSIC_PACK_ID }));
        }
      }
    }
    return [];
  } catch {
    return [];
  }
}

function writeLocalGrowthStages(packId: string, stages: GrowthStage[]): void {
  try {
    const sorted = sortGrowthStages(stages.map((s) => ({ ...s, packId })));
    localStorage.setItem(getLocalPackKey(packId), JSON.stringify(sorted));
  } catch (e) {
    console.warn('儲存本機成長階段設定失敗:', e);
  }
}

function sanitizeStage(stage: GrowthStage, packId: string): GrowthStage {
  const now = new Date().toISOString();
  const minMinutes = Math.min(
    1000000,
    Math.max(0, Math.round(Number(stage.minMinutes) || 0))
  );
  const order = Math.min(10000, Math.max(0, Math.round(Number(stage.order) || 0)));
  return {
    id: String(stage.id).trim().slice(0, 120),
    packId: String(stage.packId || packId).trim().slice(0, 60) || packId,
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

/** 檢查是否為舊版預設的 6 階段資料（stage_1 ~ stage_6），若是則自動無縫升級至新版第 1 套 100 階段 */
function isLegacySixStageSeed(stages: GrowthStage[]): boolean {
  if (stages.length !== 6) return false;
  const legacyIds = new Set([
    'stage_1',
    'stage_2',
    'stage_3',
    'stage_4',
    'stage_5',
    'stage_6',
  ]);
  return stages.every((s) => legacyIds.has(s.id));
}

/** 使用 Firestore writeBatch 批次寫入與刪除（每次最多 400 筆，大幅加快 100~151+ 階段同步速度） */
async function batchSyncStagesToFirestore(
  db: Firestore,
  packId: string,
  stagesToSet: GrowthStage[],
  idsToDelete: string[] = []
): Promise<void> {
  const ops: Array<
    { type: 'set'; stage: GrowthStage } | { type: 'delete'; id: string }
  > = [
    ...idsToDelete.map((id) => ({ type: 'delete' as const, id })),
    ...stagesToSet.map((stage) => ({
      type: 'set' as const,
      stage: sanitizeStage(stage, packId),
    })),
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
 * 讀取目前全系統啟用中的成長動圖套組 ID（優先雲端 Firestore growthPackConfig/active）
 */
export async function loadActiveGrowthPackId(): Promise<string> {
  const db = getDbInstance();
  if (db) {
    try {
      const snap = await getDoc(doc(db, 'growthPackConfig', 'active'));
      if (snap.exists()) {
        const data = snap.data() as GrowthStagePackConfig;
        if (data?.activePackId) {
          const validId = getGrowthStagePackById(data.activePackId).id;
          writeLocalActiveGrowthPackId(validId);
          return validId;
        }
      }
    } catch (e) {
      console.warn('讀取雲端啟用成長套組失敗，改用本機設定:', e);
    }
  }
  return getLocalActiveGrowthPackId();
}

/**
 * 切換全系統啟用的成長動圖套組（寫入 Firestore growthPackConfig/active、確保套組階段就緒並即時廣播給左下角夥伴）
 */
export async function setActiveGrowthPackId(packId: string): Promise<{
  packId: string;
  stages: GrowthStage[];
}> {
  const pack = getGrowthStagePackById(packId);
  writeLocalActiveGrowthPackId(pack.id);

  const db = getDbInstance();
  if (db) {
    try {
      const cfg: GrowthStagePackConfig = {
        id: 'active',
        activePackId: pack.id,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'growthPackConfig', 'active'), cfg);
    } catch (e) {
      console.warn('儲存全系統啟用成長套組至 Firestore 失敗:', e);
    }
  }

  const stages = await loadGrowthStages(pack.id);
  notifyGrowthStagesChanged(pack.id, stages);
  return { packId: pack.id, stages };
}

/**
 * 載入指定套組（若未傳入則自動讀取目前全系統啟用套組）的所有成長階段設定
 */
export async function loadGrowthStages(explicitPackId?: string): Promise<GrowthStage[]> {
  const packId = explicitPackId
    ? getGrowthStagePackById(explicitPackId).id
    : await loadActiveGrowthPackId();
  const pack = getGrowthStagePackById(packId);
  const db = getDbInstance();

  if (db) {
    try {
      const snap = await getDocs(collection(db, 'growthStages'));
      const cloudStagesForPack = sortGrowthStages(
        snap.docs
          .map((d) => d.data() as GrowthStage)
          .filter(
            (s) =>
              s &&
              typeof s.id === 'string' &&
              typeof s.name === 'string' &&
              inferStagePackId(s) === packId
          )
          .map((s) => ({ ...s, packId }))
      );

      if (cloudStagesForPack.length > 0) {
        if (packId === CLASSIC_PACK_ID && isLegacySixStageSeed(cloudStagesForPack)) {
          const upgraded = sortGrowthStages(pack.stages);
          writeLocalGrowthStages(packId, upgraded);
          await batchSyncStagesToFirestore(db, packId, upgraded).catch((err) =>
            console.warn('自動升級雲端第 1 套 100 成長階段失敗:', err)
          );
          return upgraded;
        }
        writeLocalGrowthStages(packId, cloudStagesForPack);
        return cloudStagesForPack;
      }

      // 若雲端尚未初始化此套組，種入該套組的預設階段（絕不影響其他套組資料）
      const local = readLocalGrowthStages(packId);
      const seed = sortGrowthStages(
        local.length > 0 && !(packId === CLASSIC_PACK_ID && isLegacySixStageSeed(local))
          ? local.map((s) => ({ ...s, packId }))
          : pack.stages
      );
      writeLocalGrowthStages(packId, seed);
      await batchSyncStagesToFirestore(db, packId, seed).catch((err) =>
        console.warn(`初始化雲端套組 ${packId} 成長階段失敗:`, err)
      );
      return seed;
    } catch (e) {
      console.warn(`從 Firestore 讀取套組 ${packId} 失敗，改用本機設定:`, e);
    }
  }

  const local = readLocalGrowthStages(packId);
  if (local.length > 0 && !(packId === CLASSIC_PACK_ID && isLegacySixStageSeed(local))) {
    return sortGrowthStages(local);
  }
  const defaults = sortGrowthStages(pack.stages);
  writeLocalGrowthStages(packId, defaults);
  return defaults;
}

/**
 * 新增或更新指定套組的單一成長階段（同步本機與 Firestore）
 */
export async function saveGrowthStage(
  stage: GrowthStage,
  explicitPackId?: string
): Promise<GrowthStage[]> {
  const packId = getGrowthStagePackById(
    explicitPackId || inferStagePackId(stage)
  ).id;
  const pack = getGrowthStagePackById(packId);
  const clean = sanitizeStage(stage, packId);

  const current = readLocalGrowthStages(packId);
  const baseList = current.length > 0 ? current : [...pack.stages];
  const existsIdx = baseList.findIndex((s) => s.id === clean.id);
  const nextList =
    existsIdx >= 0
      ? baseList.map((s) =>
          s.id === clean.id
            ? { ...clean, createdAt: s.createdAt || clean.createdAt }
            : s
        )
      : [...baseList, clean];

  const sorted = sortGrowthStages(nextList);
  writeLocalGrowthStages(packId, sorted);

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

  if (packId === getLocalActiveGrowthPackId()) {
    notifyGrowthStagesChanged(packId, sorted);
  }
  return sorted;
}

/**
 * 批次儲存指定套組的多個或全部成長階段（使用 Firestore writeBatch 原子同步）
 */
export async function saveAllGrowthStages(
  stages: GrowthStage[],
  explicitPackId?: string
): Promise<GrowthStage[]> {
  const packId = getGrowthStagePackById(
    explicitPackId ||
      (stages[0] ? inferStagePackId(stages[0]) : getLocalActiveGrowthPackId())
  ).id;
  const sanitized = sortGrowthStages(stages.map((s) => sanitizeStage(s, packId)));
  writeLocalGrowthStages(packId, sanitized);

  const db = getDbInstance();
  if (db) {
    try {
      await batchSyncStagesToFirestore(db, packId, sanitized);
    } catch (e) {
      console.warn('批次儲存成長階段至 Firestore 失敗，已保存在本機:', e);
    }
  }

  if (packId === getLocalActiveGrowthPackId()) {
    notifyGrowthStagesChanged(packId, sanitized);
  }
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
 * 偵測單一階段儲存時是否與同套組其他階段的累計分鐘數衝突；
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
 * 刪除指定套組內的單一成長階段（至少保留 1 個階段）
 */
export async function deleteGrowthStage(
  stageId: string,
  explicitPackId?: string
): Promise<GrowthStage[]> {
  const packId = getGrowthStagePackById(
    explicitPackId || getLocalActiveGrowthPackId()
  ).id;
  const pack = getGrowthStagePackById(packId);
  const current = readLocalGrowthStages(packId);
  const baseList = current.length > 0 ? current : [...pack.stages];
  if (baseList.length <= 1) {
    return sortGrowthStages(baseList);
  }
  const nextList = sortGrowthStages(baseList.filter((s) => s.id !== stageId));
  writeLocalGrowthStages(packId, nextList);

  const db = getDbInstance();
  if (db) {
    try {
      await deleteDoc(doc(db, 'growthStages', stageId));
    } catch (e) {
      console.warn('從 Firestore 刪除成長階段失敗:', e);
    }
  }

  if (packId === getLocalActiveGrowthPackId()) {
    notifyGrowthStagesChanged(packId, nextList);
  }
  return nextList;
}

/**
 * 恢復指定套組為系統預設階段（僅重置該套組，完全不影響其他已設定之套組）
 */
export async function resetDefaultGrowthStages(
  explicitPackId?: string
): Promise<GrowthStage[]> {
  const packId = getGrowthStagePackById(
    explicitPackId || getLocalActiveGrowthPackId()
  ).id;
  const pack = getGrowthStagePackById(packId);
  const now = new Date().toISOString();
  const freshDefaults = pack.stages.map((s) => ({
    ...s,
    packId,
    createdAt: s.createdAt,
    updatedAt: now,
  }));

  const db = getDbInstance();
  if (db) {
    try {
      const snap = await getDocs(collection(db, 'growthStages'));
      const defaultIds = new Set(freshDefaults.map((s) => s.id));
      const extraIdsInSamePack = snap.docs
        .filter((d) => {
          const data = d.data() as GrowthStage;
          return inferStagePackId(data) === packId && !defaultIds.has(d.id);
        })
        .map((d) => d.id);
      await batchSyncStagesToFirestore(db, packId, freshDefaults, extraIdsInSamePack);
    } catch (e) {
      console.warn(`重置雲端套組 ${packId} 成長階段失敗:`, e);
    }
  }

  const sorted = sortGrowthStages(freshDefaults);
  writeLocalGrowthStages(packId, sorted);
  if (packId === getLocalActiveGrowthPackId()) {
    notifyGrowthStagesChanged(packId, sorted);
  }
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
    rawStages && rawStages.length > 0 ? rawStages : DEFAULT_GROWTH_STAGES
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
