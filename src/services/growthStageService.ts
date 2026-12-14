import { collection, doc, getDocs, setDoc, deleteDoc } from 'firebase/firestore';
import { GrowthStage } from '../types';
import { getDbInstance } from './storageService';

const LOCAL_GROWTH_STAGES_KEY = 'soundbook_growth_stages_v1';

/** 當成長階段設定更新時廣播給左下角成長精靈與其他元件 */
export const GROWTH_STAGES_CHANGED_EVENT = 'soundbook-growth-stages-changed';

export const DEFAULT_GROWTH_STAGES: GrowthStage[] = [
  {
    id: 'stage_1',
    name: '初綻嫩芽',
    minMinutes: 0,
    icon: 'Sprout',
    themeColor: '#2E7D32',
    description: '剛踏入聲書閣的聽讀新芽，開啟美好的有聲旅程！',
    order: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'stage_2',
    name: '靈動幼兔',
    minMinutes: 30,
    icon: 'Rabbit',
    themeColor: '#1E6B7B',
    description: '累計聆聽滿 30 分鐘，耳朵越來越靈敏囉！',
    order: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'stage_3',
    name: '書閣小貓',
    minMinutes: 100,
    icon: 'Cat',
    themeColor: '#B86B2B',
    description: '突破 100 分鐘！悠然漫步於有聲書閣的忠實書友。',
    order: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'stage_4',
    name: '智慧貓頭鷹',
    minMinutes: 300,
    icon: 'Owl',
    themeColor: '#5B4B8A',
    description: '累計聆聽達 300 分鐘，博覽群聲、洞見非凡智慧！',
    order: 4,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'stage_5',
    name: '夢幻獨角獸',
    minMinutes: 600,
    icon: 'Unicorn',
    themeColor: '#9C2766',
    description: '累計聆聽滿 600 分鐘，散發純淨靈感的傳說級聽讀家！',
    order: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'stage_6',
    name: '祥瑞飛龍',
    minMinutes: 1000,
    icon: 'Dragon',
    themeColor: '#9E2A2B',
    description: '跨越千分殿堂！遨遊聲海的最高榮耀守護神獸。',
    order: 6,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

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

/**
 * 載入所有成長階段設定（優先從雲端 Firestore 讀取；若雲端尚無資料則自動初始化預設階段並同步）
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
          writeLocalGrowthStages(cloudStages);
          return cloudStages;
        }
      }
      // 若雲端為空，檢查本機是否已有設定，否則種入預設 6 階段並嘗試寫入雲端
      const local = readLocalGrowthStages();
      const seed = sortGrowthStages(local.length > 0 ? local : DEFAULT_GROWTH_STAGES);
      writeLocalGrowthStages(seed);
      await Promise.all(
        seed.map((s) =>
          setDoc(doc(db, 'growthStages', s.id), sanitizeStage(s)).catch((err) =>
            console.warn('初始化雲端成長階段失敗:', err)
          )
        )
      );
      return seed;
    } catch (e) {
      console.warn('從 Firestore 讀取成長階段設定失敗，改用本機設定:', e);
    }
  }

  const local = readLocalGrowthStages();
  if (local.length > 0) {
    return sortGrowthStages(local);
  }
  const defaults = sortGrowthStages(DEFAULT_GROWTH_STAGES);
  writeLocalGrowthStages(defaults);
  return defaults;
}

/**
 * 新增或更新單一成長階段（同步本機與 Firestore）
 */
export async function saveGrowthStage(stage: GrowthStage): Promise<GrowthStage[]> {
  const clean = sanitizeStage(stage);
  const current = readLocalGrowthStages();
  const baseList = current.length > 0 ? current : [...DEFAULT_GROWTH_STAGES];
  const existsIdx = baseList.findIndex((s) => s.id === clean.id);
  const nextList =
    existsIdx >= 0
      ? baseList.map((s) => (s.id === clean.id ? { ...clean, createdAt: s.createdAt || clean.createdAt } : s))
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
 * 刪除指定成長階段（至少保留 1 個階段）
 */
export async function deleteGrowthStage(stageId: string): Promise<GrowthStage[]> {
  const current = readLocalGrowthStages();
  const baseList = current.length > 0 ? current : [...DEFAULT_GROWTH_STAGES];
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
 * 恢復為系統預設的 6 個成長階段（同步覆蓋雲端與本機）
 */
export async function resetDefaultGrowthStages(): Promise<GrowthStage[]> {
  const now = new Date().toISOString();
  const freshDefaults = DEFAULT_GROWTH_STAGES.map((s) => ({
    ...s,
    createdAt: s.createdAt,
    updatedAt: now,
  }));

  const db = getDbInstance();
  if (db) {
    try {
      const snap = await getDocs(collection(db, 'growthStages'));
      const defaultIds = new Set(freshDefaults.map((s) => s.id));
      await Promise.all([
        ...snap.docs
          .filter((d) => !defaultIds.has(d.id))
          .map((d) => deleteDoc(doc(db, 'growthStages', d.id)).catch(() => {})),
        ...freshDefaults.map((s) =>
          setDoc(doc(db, 'growthStages', s.id), sanitizeStage(s)).catch(() => {})
        ),
      ]);
    } catch (e) {
      console.warn('重置雲端成長階段失敗:', e);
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
