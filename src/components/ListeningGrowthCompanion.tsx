import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { CurrentUser, GrowthStage } from '../types';
import { getGrowthStagePackById } from '../constants/growthStagePacks';
import {
  GROWTH_STAGES_CHANGED_EVENT,
  formatListeningDurationZh,
  getLocalActiveGrowthPackId,
  loadActiveGrowthPackId,
  loadGrowthStages,
  resolveGrowthProgress,
} from '../services/growthStageService';
import {
  PLAY_LIVE_SECONDS_EVENT,
  PLAY_LOGS_CHANGED_EVENT,
  PLAY_STARTED_EVENT,
  getGuestTotalPlayedSeconds,
  getUserTotalPlayedSeconds,
  loadPlayLogs,
} from '../services/playStatsService';
import { getAnimatedGifIcon } from './DashboardView';

interface ListeningGrowthCompanionProps {
  currentUser: CurrentUser | null;
}

const MINIMIZED_PREF_KEY = 'soundbook_growth_companion_minimized_v1';
const SELECTED_STAGE_PREF_PREFIX = 'soundbook_growth_selected_stage_v2_';

function getSelectedStageStorageKey(
  user: CurrentUser | null,
  packId: string
): string | null {
  if (!user) return null;
  const isGuest = user.role === 'guest' || Boolean(user.isGuest);
  return `${SELECTED_STAGE_PREF_PREFIX}${isGuest ? 'guest' : user.id}_${packId}`;
}

/**
 * 左下角「聽讀成長 2D 動態夥伴」懸浮元件
 * - 支援多組 2D 成長動圖套組（第 1 套 100 階、第 2 套關都 151 寶可夢及未來第 3、4 套）
 * - 支援所有登入使用者（一般帳號、管理者與訪客模式；訪客自動合併累計全體訪客播放時數）
 * - 支援於詳情圖鑑中自由切換已解鎖外觀、播放語音檔時彈出 2 秒漫畫對話框
 */
export const ListeningGrowthCompanion: React.FC<ListeningGrowthCompanionProps> = ({
  currentUser,
}) => {
  const isLoggedIn = Boolean(currentUser);
  const isGuestUser = Boolean(
    currentUser && (currentUser.role === 'guest' || currentUser.isGuest)
  );

  const [activePackId, setActivePackId] = useState<string>(() =>
    getLocalActiveGrowthPackId()
  );
  const [stages, setStages] = useState<GrowthStage[]>(
    () => getGrowthStagePackById(getLocalActiveGrowthPackId()).stages
  );
  const [storedSeconds, setStoredSeconds] = useState<number>(0);
  const [liveSeconds, setLiveSeconds] = useState<number>(0);
  const [isDetailsOpen, setIsDetailsOpen] = useState<boolean>(false);
  const [roadmapFilter, setRoadmapFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [roadmapSearch, setRoadmapSearch] = useState<string>('');
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  const [isMinimized, setIsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MINIMIZED_PREF_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [levelUpBanner, setLevelUpBanner] = useState<{
    levelNumber: number;
    stageName: string;
    icon: string;
    themeColor: string;
  } | null>(null);
  const [speechBubble, setSpeechBubble] = useState<{
    title: string;
    key: number;
  } | null>(null);

  const prevLevelRef = useRef<number | null>(null);
  const prevPackRef = useRef<string>(activePackId);
  const hasLoadedInitialRef = useRef<boolean>(false);
  const speechTimerRef = useRef<number | null>(null);

  const loadSelectedStageForPack = useCallback(
    (packId: string) => {
      const key = getSelectedStageStorageKey(currentUser, packId);
      if (!key) {
        setSelectedStageId(null);
        return;
      }
      try {
        setSelectedStageId(localStorage.getItem(key) || null);
      } catch {
        setSelectedStageId(null);
      }
    },
    [currentUser]
  );

  const refreshData = useCallback(async () => {
    if (!isLoggedIn || !currentUser) return;
    try {
      const packId = await loadActiveGrowthPackId();
      const [loadedStages, logs] = await Promise.all([
        loadGrowthStages(packId),
        loadPlayLogs(),
      ]);
      setActivePackId(packId);
      setStages(loadedStages);
      loadSelectedStageForPack(packId);
      const userSeconds = isGuestUser
        ? getGuestTotalPlayedSeconds(logs)
        : getUserTotalPlayedSeconds(logs, currentUser.id, currentUser.username);
      setStoredSeconds(userSeconds);
    } catch {
      // ignore
    }
  }, [isLoggedIn, isGuestUser, currentUser, loadSelectedStageForPack]);

  // 切換帳號或初次掛載時載入目前啟用套組、階段設定與累計時數
  useEffect(() => {
    hasLoadedInitialRef.current = false;
    prevLevelRef.current = null;
    setLiveSeconds(0);
    setLevelUpBanner(null);

    if (!isLoggedIn) {
      setSelectedStageId(null);
      return;
    }
    refreshData().then(() => {
      hasLoadedInitialRef.current = true;
    });
  }, [isLoggedIn, isGuestUser, currentUser, refreshData]);

  // 監聽播放紀錄異動、成長階段／套組設定異動、即時秒數與播放開始漫畫對話框事件
  useEffect(() => {
    if (!isLoggedIn) return;

    const handleLogsChanged = () => {
      refreshData();
    };
    const handleStagesChanged = (e: Event) => {
      const custom = e as CustomEvent<{ packId?: string; stages?: GrowthStage[] }>;
      const nextPackId = custom?.detail?.packId || getLocalActiveGrowthPackId();
      setActivePackId(nextPackId);
      loadSelectedStageForPack(nextPackId);
      if (custom?.detail?.stages && custom.detail.stages.length > 0) {
        setStages(custom.detail.stages);
      } else {
        loadGrowthStages(nextPackId).then(setStages).catch(() => {});
      }
    };
    const handleLiveSeconds = (e: Event) => {
      const custom = e as CustomEvent<{ unflushedSeconds?: number }>;
      const delta = Number(custom?.detail?.unflushedSeconds ?? 0);
      setLiveSeconds(Number.isFinite(delta) && delta > 0 ? delta : 0);
    };
    const handlePlayStarted = (e: Event) => {
      const custom = e as CustomEvent<{ title?: string }>;
      const title = (custom?.detail?.title || '').trim();
      if (!title) return;
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current);
      }
      setSpeechBubble({ title, key: Date.now() });
      speechTimerRef.current = window.setTimeout(() => {
        setSpeechBubble(null);
        speechTimerRef.current = null;
      }, 2200);
    };

    window.addEventListener(PLAY_LOGS_CHANGED_EVENT, handleLogsChanged);
    window.addEventListener(GROWTH_STAGES_CHANGED_EVENT, handleStagesChanged);
    window.addEventListener(PLAY_LIVE_SECONDS_EVENT, handleLiveSeconds);
    window.addEventListener(PLAY_STARTED_EVENT, handlePlayStarted);

    return () => {
      window.removeEventListener(PLAY_LOGS_CHANGED_EVENT, handleLogsChanged);
      window.removeEventListener(GROWTH_STAGES_CHANGED_EVENT, handleStagesChanged);
      window.removeEventListener(PLAY_LIVE_SECONDS_EVENT, handleLiveSeconds);
      window.removeEventListener(PLAY_STARTED_EVENT, handlePlayStarted);
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
    };
  }, [isLoggedIn, refreshData, loadSelectedStageForPack]);

  const activePack = useMemo(
    () => getGrowthStagePackById(activePackId),
    [activePackId]
  );

  const progress = useMemo(
    () => resolveGrowthProgress(storedSeconds + liveSeconds, stages),
    [storedSeconds, liveSeconds, stages]
  );

  // 解析目前要顯示的 2D 動態夥伴
  const { displayedStage, displayedLevel, isUsingCustomUnlocked } = useMemo(() => {
    if (selectedStageId) {
      const idx = progress.stages.findIndex((s) => s.id === selectedStageId);
      if (idx >= 0 && idx <= progress.currentStageIndex) {
        return {
          displayedStage: progress.stages[idx],
          displayedLevel: idx + 1,
          isUsingCustomUnlocked: idx !== progress.currentStageIndex,
        };
      }
    }
    return {
      displayedStage: progress.currentStage,
      displayedLevel: progress.levelNumber,
      isUsingCustomUnlocked: false,
    };
  }, [selectedStageId, progress]);

  const handleSelectUnlockedStage = (stageId: string | null) => {
    setSelectedStageId(stageId);
    const key = getSelectedStageStorageKey(currentUser, activePackId);
    if (!key) return;
    try {
      if (stageId) {
        localStorage.setItem(key, stageId);
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  };

  // 偵測同套組內即時升級並顯示慶祝提示（切換套組時重置基準，不誤報升級）
  useEffect(() => {
    if (!isLoggedIn || !hasLoadedInitialRef.current) return;
    if (prevPackRef.current !== activePackId) {
      prevPackRef.current = activePackId;
      prevLevelRef.current = progress.levelNumber;
      return;
    }
    const prev = prevLevelRef.current;
    if (prev !== null && progress.levelNumber > prev) {
      setLevelUpBanner({
        levelNumber: progress.levelNumber,
        stageName: progress.currentStage.name,
        icon: progress.currentStage.icon,
        themeColor: progress.currentStage.themeColor,
      });
      const timer = window.setTimeout(() => setLevelUpBanner(null), 8000);
      prevLevelRef.current = progress.levelNumber;
      return () => window.clearTimeout(timer);
    }
    prevLevelRef.current = progress.levelNumber;
  }, [
    isLoggedIn,
    activePackId,
    progress.levelNumber,
    progress.currentStage.name,
    progress.currentStage.icon,
    progress.currentStage.themeColor,
  ]);

  const filteredRoadmapStages = useMemo(() => {
    const q = roadmapSearch.trim().toLowerCase();
    return progress.stages
      .map((st, idx) => ({ st, idx, lv: idx + 1 }))
      .filter(({ st, idx, lv }) => {
        if (roadmapFilter === 'unlocked' && idx > progress.currentStageIndex) return false;
        if (roadmapFilter === 'locked' && idx <= progress.currentStageIndex) return false;
        if (!q) return true;
        return (
          st.name.toLowerCase().includes(q) ||
          (st.description || '').toLowerCase().includes(q) ||
          `lv.${lv}`.includes(q) ||
          `lv${lv}`.includes(q) ||
          `#${String(lv).padStart(3, '0')}`.includes(q) ||
          String(lv) === q ||
          String(st.minMinutes).includes(q)
        );
      });
  }, [progress.stages, progress.currentStageIndex, roadmapFilter, roadmapSearch]);

  const toggleMinimized = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMinimized((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MINIMIZED_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  if (!isLoggedIn || !currentUser) return null;

  const {
    nextStage,
    levelNumber,
    totalSeconds,
    totalMinutes,
    progressPercent,
    remainingMinutes,
    isMaxStage,
  } = progress;

  const roundedMinutes = Math.floor(totalMinutes);
  const roundedRemaining = Math.max(1, Math.ceil(remainingMinutes));
  const isActivelyListening = liveSeconds > 0;

  return (
    <div
      className={`fixed bottom-4 left-3.5 sm:bottom-5 sm:left-5 flex flex-col items-start gap-2.5 select-none pointer-events-none ${
        isDetailsOpen ? 'z-50' : 'z-40'
      }`}
    >
      {/* 播放語音檔時的漫畫風格對話框（彈出顯示目前播放檔名，約 2 秒後自動消失） */}
      {speechBubble && !isDetailsOpen && (
        <div
          key={speechBubble.key}
          role="status"
          aria-live="polite"
          className="animate-comic-speech pointer-events-none relative ml-1 mb-1 max-w-[270px] sm:max-w-[310px]"
        >
          <div className="relative rounded-2xl bg-[#FFFDF8] border-[2.5px] border-[#261A13] px-3.5 py-2.5 shadow-[4px_4px_0_#261A13]">
            <div className="flex items-center gap-1.5 text-[10px] font-extrabold tracking-wide text-[#8B5A2B]">
              <span className="inline-block animate-bounce">🎵</span>
              <span>正在播放語音檔！</span>
            </div>
            <p className="text-xs sm:text-[13px] font-bold font-serif-tc text-[#261A13] leading-snug mt-0.5 line-clamp-2 break-words">
              《{speechBubble.title}》
            </p>
          </div>
          <svg
            width="24"
            height="14"
            viewBox="0 0 24 14"
            className="block ml-5 -mt-[2.5px] drop-shadow-[3px_2px_0_#261A13]"
            aria-hidden="true"
          >
            <path
              d="M2 0 L8 12 L21 0 Z"
              fill="#FFFDF8"
              stroke="#261A13"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <line x1="3" y1="0" x2="20" y2="0" stroke="#FFFDF8" strokeWidth="3.5" />
          </svg>
        </div>
      )}

      {/* 升級慶祝浮動提示 */}
      {levelUpBanner && !isDetailsOpen && (
        <div
          className="pointer-events-auto max-w-[300px] rounded-2xl bg-gradient-to-r from-[#2D1D14] via-[#4A2F1D] to-[#2D1D14] text-[#FFFDF9] border-2 border-[#E6C594] shadow-2xl px-3.5 py-2.5 flex items-center gap-3 animate-bounce"
          role="status"
        >
          <div
            className="w-11 h-11 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-md ring-2 ring-[#F1D3A2]/60"
            style={{ backgroundColor: levelUpBanner.themeColor }}
          >
            {getAnimatedGifIcon(levelUpBanner.icon, 'w-full h-full')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 text-[11px] font-bold text-[#F6D38B]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>聽讀成長進化！</span>
            </div>
            <p className="text-xs font-bold text-white truncate">
              解鎖 Lv.{levelUpBanner.levelNumber} · {levelUpBanner.stageName}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLevelUpBanner(null)}
            className="p-1 rounded-lg hover:bg-white/10 text-[#E6C594] cursor-pointer"
            title="關閉提示"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 展開的詳細成長歷程與路線圖卡片 */}
      {isDetailsOpen && (
        <div
          style={{ maxHeight: 'min(580px, calc(100vh - 132px))' }}
          className="pointer-events-auto w-[325px] sm:w-[370px] max-w-[calc(100vw-1.75rem)] rounded-2xl bg-[#FFFDF9] border-2 border-[#C8A882] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* 頂部深木質標頭（固定不捲動、絕不裁切） */}
          <div className="shrink-0 bg-gradient-to-r from-[#261A13] via-[#3B271B] to-[#4E3526] text-[#FAF5EC] px-4 py-3 flex items-center justify-between gap-2 border-b border-[#6C4B32]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-md ring-2 ring-[#E6C594]/50"
                style={{ backgroundColor: displayedStage.themeColor }}
              >
                {getAnimatedGifIcon(displayedStage.icon, 'w-full h-full')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono bg-[#D4A373]/25 text-[#F6D38B] border border-[#D4A373]/40">
                    Lv.{displayedLevel} / {progress.stages.length}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-white/10 text-[#F1D3A2] truncate max-w-[130px]">
                    {activePack.shortName}
                  </span>
                </div>
                <h4 className="text-sm sm:text-base font-bold font-serif-tc text-white truncate mt-0.5">
                  {displayedStage.name}
                </h4>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsDetailsOpen(false)}
              className="p-1.5 rounded-lg text-[#D8C2A9] hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
              title="收合詳細面板"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 內部自適應捲動主體 */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {/* 進度摘要區 */}
            <div className="p-3.5 space-y-2.5 bg-[#FAF4E8]/75 border-b border-[#E7DAC3]">
              {isGuestUser && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                  <Users className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>訪客模式：累計合併所有訪客的播放時數共同成長！</span>
                </div>
              )}

              {isUsingCustomUnlocked && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                  <span className="font-semibold truncate">
                    ✨ 自選圖鑑中（實際最高 Lv.{levelNumber}）
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSelectUnlockedStage(null)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>切回最高階</span>
                  </button>
                </div>
              )}

              {displayedStage.description && (
                <p className="text-xs text-[#5A4636] leading-relaxed bg-white/85 px-3 py-2 rounded-xl border border-[#E5D7C0]">
                  {displayedStage.description}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white rounded-xl p-2.5 border border-[#E5D7C0]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7D6652] font-semibold">
                    <Clock className="w-3 h-3 text-[#8B5A2B]" />
                    <span>{isGuestUser ? '全體訪客時數' : '累計播放時數'}</span>
                    {isActivelyListening && (
                      <span
                        className="ml-auto inline-flex items-center gap-0.5 text-[9px] text-emerald-700 font-bold"
                        title="正在即時累計播放時數"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                        聆聽中
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[#2C221E] mt-0.5">
                    {formatListeningDurationZh(totalSeconds)}
                  </div>
                  <div className="text-[10px] text-[#8B735B] font-mono">
                    約 {totalMinutes.toFixed(1)} 分鐘
                  </div>
                </div>

                <div className="bg-white rounded-xl p-2.5 border border-[#E5D7C0]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7D6652] font-semibold">
                    <Trophy className="w-3 h-3 text-amber-600" />
                    <span>下一成長階段</span>
                  </div>
                  {isMaxStage || !nextStage ? (
                    <>
                      <div className="text-sm font-bold text-amber-700 mt-0.5">
                        已達最高殿堂
                      </div>
                      <div className="text-[10px] text-[#8B735B]">
                        全 {progress.stages.length} 階段皆已解鎖
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-bold text-[#2C221E] truncate mt-0.5">
                        {nextStage.name}
                      </div>
                      <div className="text-[10px] text-[#8B5A2B] font-semibold">
                        還差約 {roundedRemaining.toLocaleString()} 分鐘
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* 視覺化成長進度條 */}
              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#5C3A1B] mb-1">
                  <span>
                    {isMaxStage || !nextStage
                      ? '滿級完成度 100%'
                      : `升級進度（${roundedMinutes.toLocaleString()} / ${nextStage.minMinutes.toLocaleString()} 分鐘）`}
                  </span>
                  <span className="font-mono text-[#8B5A2B]">
                    {Math.round(progressPercent)}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E8DBC5] overflow-hidden shadow-inner">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(isMaxStage ? 100 : 3, progressPercent)}%`,
                      backgroundColor: displayedStage.themeColor,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 完整成長階段圖鑑（已解鎖項目可點擊自由切換顯示） */}
            <div className="p-3.5 bg-[#FFFDF9] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <span className="text-xs font-bold text-[#3A271C]">
                    成長階段圖鑑（共 {progress.stages.length} 階）
                  </span>
                  <p className="text-[10px] text-[#8B735B]">
                    點擊任一「已解鎖」圖鑑即可自由切換左下角顯示
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'unlocked', label: `已解鎖(${levelNumber})` },
                      {
                        id: 'locked',
                        label: `未解鎖(${Math.max(0, progress.stages.length - levelNumber)})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setRoadmapFilter(tab.id)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                        roadmapFilter === tab.id
                          ? 'bg-[#8B5A2B] text-white'
                          : 'bg-[#FAF4E8] text-[#6E5D4F] border border-[#E2D3BC] hover:bg-[#EFE2CC]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8B735B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={roadmapSearch}
                  onChange={(e) => setRoadmapSearch(e.target.value)}
                  placeholder="搜尋名稱、#025、Lv.50 或分鐘數..."
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-[#DECBB0] bg-[#FAF7F2] text-xs focus:outline-none focus:border-[#8B5A2B] focus:bg-white"
                />
                {roadmapSearch && (
                  <button
                    type="button"
                    onClick={() => setRoadmapSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8B735B] hover:text-[#2C221E] cursor-pointer"
                    title="清除搜尋"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {filteredRoadmapStages.length === 0 ? (
                  <div className="text-center text-xs text-[#8B735B] py-4">
                    沒有符合條件的成長階段
                  </div>
                ) : (
                  filteredRoadmapStages.map(({ st, idx, lv }) => {
                    const isHighestUnlocked = idx === progress.currentStageIndex;
                    const isUnlocked = idx <= progress.currentStageIndex;
                    const isDisplayed = st.id === displayedStage.id;

                    return (
                      <div
                        key={st.id}
                        onClick={() => {
                          if (!isUnlocked) return;
                          handleSelectUnlockedStage(
                            isHighestUnlocked ? null : st.id
                          );
                        }}
                        role={isUnlocked ? 'button' : undefined}
                        tabIndex={isUnlocked ? 0 : undefined}
                        onKeyDown={(e) => {
                          if (!isUnlocked) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectUnlockedStage(
                              isHighestUnlocked ? null : st.id
                            );
                          }
                        }}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border transition ${
                          isDisplayed
                            ? 'bg-[#FFF5DF] border-[#C88D44] ring-1 ring-[#D4A373]/60 shadow-xs'
                            : isUnlocked
                            ? 'bg-[#FAF6EE] border-[#E5D7C0] hover:border-[#B68449] hover:bg-[#FFF9EC] cursor-pointer'
                            : 'bg-[#F6F3EE]/70 border-[#EAE2D6] opacity-80'
                        }`}
                        title={
                          isUnlocked
                            ? isDisplayed
                              ? '目前左下角顯示中'
                              : `點擊切換左下角為 Lv.${lv} ${st.name}`
                            : `累計滿 ${st.minMinutes.toLocaleString()} 分鐘即可解鎖`
                        }
                      >
                        <div
                          className={`w-10 h-10 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-xs ${
                            isUnlocked ? '' : 'grayscale opacity-70'
                          }`}
                          style={{ backgroundColor: st.themeColor }}
                        >
                          {getAnimatedGifIcon(st.icon, 'w-full h-full')}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded bg-[#2C221E] text-[#F6D38B] shrink-0">
                              Lv.{lv}
                            </span>
                            <span className="text-xs font-bold text-[#2C221E] truncate">
                              {st.name}
                            </span>
                            {isHighestUnlocked && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                                最高階
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#7D6652] mt-0.5">
                            {st.minMinutes === 0
                              ? '登入初始階段（0 分鐘）'
                              : `累計播放滿 ${st.minMinutes.toLocaleString()} 分鐘解鎖`}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {isDisplayed ? (
                            <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold shadow-xs">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>顯示中</span>
                            </span>
                          ) : isUnlocked ? (
                            <span className="inline-flex items-center px-2 py-1 rounded-lg bg-white hover:bg-[#8B5A2B] hover:text-white text-[#6E4D2F] border border-[#D4B895] text-[10px] font-bold transition">
                              切換
                            </span>
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[#A59482]" />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 左下角常駐 2D 動態成長徽章（展開條狀 / 迷你圓徽雙模式） */}
      {isMinimized ? (
        <div className="pointer-events-auto relative group">
          <button
            type="button"
            onClick={() => setIsDetailsOpen((prev) => !prev)}
            className="relative w-15 h-15 rounded-2xl p-1.5 shadow-xl border-2 border-[#E6C594] transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center"
            style={{
              backgroundColor: displayedStage.themeColor,
              boxShadow: `0 10px 24px -6px ${displayedStage.themeColor}88, 0 0 0 2px rgba(255,253,249,0.85)`,
            }}
            title={`Lv.${displayedLevel} ${displayedStage.name}（已累計 ${roundedMinutes.toLocaleString()} 分鐘）— 點擊查看與切換已解鎖圖鑑`}
          >
            {getAnimatedGifIcon(displayedStage.icon, 'w-full h-full')}
            <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold font-mono bg-[#261A13] text-[#F6D38B] border border-[#E6C594] shadow">
              Lv.{displayedLevel}
            </span>
            {isActivelyListening && (
              <span className="absolute -bottom-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white animate-pulse" />
            )}
          </button>
          <button
            type="button"
            onClick={toggleMinimized}
            className="absolute -top-2 -left-2 w-5 h-5 rounded-full bg-[#FFFDF9] border border-[#C8A882] text-[#5C3A1B] hover:bg-[#FAF0DC] shadow flex items-center justify-center cursor-pointer"
            title="展開進度資訊列"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div
          onClick={() => setIsDetailsOpen((prev) => !prev)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsDetailsOpen((prev) => !prev);
            }
          }}
          className="pointer-events-auto group flex items-center gap-3 pl-2 pr-3 py-2 rounded-2xl bg-[#FFFDF9]/95 backdrop-blur-md border-2 border-[#D4B48C] shadow-xl hover:shadow-2xl hover:-translate-y-0.5 transition-all cursor-pointer max-w-[270px] sm:max-w-[295px]"
          title="點擊檢視完整聽讀成長圖鑑與切換已解鎖外觀"
        >
          {/* 2D 動態成長圖案核心徽章 */}
          <div className="relative shrink-0">
            <div
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-xl p-1 flex items-center justify-center shadow-md ring-2 ring-[#F1D3A2]/70 transition-transform duration-300 group-hover:scale-105"
              style={{
                backgroundColor: displayedStage.themeColor,
                boxShadow: `0 6px 16px -4px ${displayedStage.themeColor}80`,
              }}
            >
              {getAnimatedGifIcon(displayedStage.icon, 'w-full h-full')}
            </div>
            <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-extrabold font-mono bg-[#261A13] text-[#F6D38B] border border-[#E6C594] shadow-sm leading-tight">
              Lv.{displayedLevel}
            </span>
            {isActivelyListening && (
              <span
                className="absolute -bottom-1 -right-1 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white animate-pulse"
                title="播放中：時數即時成長中"
              />
            )}
          </div>

          {/* 階段名稱與即時進度條 */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-xs sm:text-sm font-bold font-serif-tc text-[#2C221E] truncate">
                  {displayedStage.name}
                </span>
                {isGuestUser && (
                  <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                    訪客
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={toggleMinimized}
                className="p-0.5 rounded-md text-[#8B735B] hover:text-[#2C221E] hover:bg-[#EFE4D2] transition cursor-pointer shrink-0"
                title="縮小為僅顯示 2D 動態圖案"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between text-[10px] text-[#7D6652] mt-0.5 gap-2">
              <span className="font-mono font-semibold text-[#5C3A1B]">
                {isMaxStage || !nextStage
                  ? `已聆聽 ${roundedMinutes.toLocaleString()} 分 · 滿級`
                  : `${roundedMinutes.toLocaleString()} / ${nextStage.minMinutes.toLocaleString()} 分鐘`}
              </span>
              {!isMaxStage && nextStage && (
                <span className="text-[10px] font-mono text-[#8B5A2B] font-bold">
                  {Math.round(progressPercent)}%
                </span>
              )}
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#E8DBC5] overflow-hidden mt-1">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(isMaxStage ? 100 : 4, progressPercent)}%`,
                  backgroundColor: displayedStage.themeColor,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[9px] text-[#9A8470] mt-0.5">
              <span className="truncate">
                {isMaxStage || !nextStage
                  ? '🏆 最高階段達成'
                  : `下一階：${nextStage.name}`}
              </span>
              <span className="shrink-0 ml-1 text-[#8B5A2B] font-semibold">
                {isDetailsOpen ? '收合' : '詳情'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
