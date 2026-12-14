import { GrowthStage } from '../types';
import { HallIconEntry } from './hallIcons';
import {
  DEFAULT_GROWTH_STAGES_100,
  GROWTH_TIER_RANGES,
} from './defaultGrowthStages';
import {
  DEFAULT_KANTO_STAGES_151,
  KANTO_ICON_CATALOG,
  KANTO_PACK_ID,
  KANTO_TIER_RANGES,
} from './kantoPokemonStages';
import {
  DEFAULT_DQ_HERO_STAGES_100,
  DQ_HERO_ICON_CATALOG,
  DQ_HERO_PACK_ID,
  DQ_HERO_TIER_RANGES,
} from './dqHeroStages';

export interface GrowthTierRange {
  readonly id: string;
  readonly label: string;
  readonly start: number;
  readonly end: number;
}

export interface GrowthStagePack {
  readonly id: string;
  readonly packNumber: number;
  readonly name: string;
  readonly shortName: string;
  readonly badgeLabel: string;
  readonly description: string;
  readonly previewIcon: string;
  readonly accentColor: string;
  readonly stages: GrowthStage[];
  readonly tierRanges: readonly GrowthTierRange[];
  /** 此套組專屬額外 2D 動圖清冊（若為空則使用全站 500 款通用動圖） */
  readonly customIcons?: readonly HallIconEntry[];
  /** 此套組專屬 2D 動圖存放子路徑（相對於 public/icons-gif/） */
  readonly iconSubdir?: string;
}

export const CLASSIC_PACK_ID = 'pack_1_classic_100';
export const DEFAULT_GROWTH_PACK_ID = CLASSIC_PACK_ID;

/**
 * 可擴充的多組 2D 成長動圖套組註冊表
 * 未來新增第 3 套、第 4 套… 只需在此陣列追加一套 GrowthStagePack 物件即可全系統自動支援！
 */
export const GROWTH_STAGE_PACKS: readonly GrowthStagePack[] = [
  {
    id: CLASSIC_PACK_ID,
    packNumber: 1,
    name: '第 1 套：典藏聲書百階（100 階）',
    shortName: '第 1 套・典藏百階',
    badgeLabel: '100 階',
    description: '原版十大篇章 100 階段聽讀成長路線（Lv.1 初綻嫩芽 ～ Lv.100 聲書永恆之冠），搭配 500 款典藏 2D 動圖。',
    previewIcon: 'Sprout',
    accentColor: '#2E7D32',
    stages: DEFAULT_GROWTH_STAGES_100.map((s) => ({ ...s, packId: CLASSIC_PACK_ID })),
    tierRanges: GROWTH_TIER_RANGES,
  },
  {
    id: KANTO_PACK_ID,
    packNumber: 2,
    name: '第 2 套：寶可夢第一世代・關都圖鑑（151 階）',
    shortName: '第 2 套・關都寶可夢',
    badgeLabel: '151 階',
    description: '完整收錄關都地區 151 種寶可夢專屬 12 幀 2D 動態圖（Lv.1 #001 妙蛙種子 ～ Lv.151 #151 夢幻），邊聽書邊收服全圖鑑！',
    previewIcon: 'kanto_025',
    accentColor: '#D99B00',
    stages: DEFAULT_KANTO_STAGES_151,
    tierRanges: KANTO_TIER_RANGES,
    customIcons: KANTO_ICON_CATALOG,
    iconSubdir: 'kanto',
  },
  {
    id: DQ_HERO_PACK_ID,
    packNumber: 3,
    name: '第 3 套：勇者鬥惡龍・傳說勇者（100 階）',
    shortName: '第 3 套・傳說勇者',
    badgeLabel: '100 階',
    description: '鳥山明畫風單一勇者角色全程連貫成長（Lv.1 初心者檜木棒 ～ Lv.100 羅德創世斬），隨等級換裝神鎧、神劍盾牌與 12 幀經典招式特效！',
    previewIcon: 'dq_074',
    accentColor: '#1E40AF',
    stages: DEFAULT_DQ_HERO_STAGES_100,
    tierRanges: DQ_HERO_TIER_RANGES,
    customIcons: DQ_HERO_ICON_CATALOG,
    iconSubdir: 'dq-hero',
  },
];

const PACK_BY_ID = new Map<string, GrowthStagePack>(
  GROWTH_STAGE_PACKS.map((p) => [p.id, p])
);

const PACK_ICON_SUBDIR_MAP = new Map<string, string>();
for (const pack of GROWTH_STAGE_PACKS) {
  if (pack.customIcons && pack.iconSubdir) {
    for (const ic of pack.customIcons) {
      PACK_ICON_SUBDIR_MAP.set(ic.value, pack.iconSubdir);
    }
  }
}

export function getGrowthStagePackById(packId?: string): GrowthStagePack {
  if (packId && PACK_BY_ID.has(packId)) {
    return PACK_BY_ID.get(packId)!;
  }
  return GROWTH_STAGE_PACKS[0];
}

/** 判斷某個 GrowthStage 屬於哪一套組（相容舊資料無 packId 欄位時自動歸類） */
export function inferStagePackId(stage: Pick<GrowthStage, 'id' | 'packId'>): string {
  if (stage.packId && PACK_BY_ID.has(stage.packId)) {
    return stage.packId;
  }
  if (typeof stage.id === 'string') {
    if (stage.id.startsWith('kanto_')) return KANTO_PACK_ID;
    if (stage.id.startsWith('dq_')) return DQ_HERO_PACK_ID;
  }
  return CLASSIC_PACK_ID;
}

/** 取得多組套組專屬 2D GIF 的相對路徑（若非套組專屬圖示則回傳 null） */
export function resolvePackGifIconRelativePath(iconName: string): string | null {
  const subdir = PACK_ICON_SUBDIR_MAP.get(iconName);
  if (!subdir) return null;
  return `icons-gif/${subdir}/${iconName}.gif?v=3`;
}

/** 彙整所有已註冊套組的專屬 2D 動圖清冊（供圖示選擇器檢索） */
export const ALL_PACK_CUSTOM_ICONS: HallIconEntry[] = GROWTH_STAGE_PACKS.flatMap(
  (p) => (p.customIcons ? [...p.customIcons] : [])
);
