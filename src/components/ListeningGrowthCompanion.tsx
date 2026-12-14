import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
  Search,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { CurrentUser, GrowthStage } from '../types';
import {
  DEFAULT_GROWTH_STAGES,
  GROWTH_STAGES_CHANGED_EVENT,
  formatListeningDurationZh,
  loadGrowthStages,
  resolveGrowthProgress,
} from '../services/growthStageService';
import {
  PLAY_LIVE_SECONDS_EVENT,
  PLAY_LOGS_CHANGED_EVENT,
  getUserTotalPlayedSeconds,
  loadPlayLogs,
} from '../services/playStatsService';
import { getAnimatedGifIcon } from './DashboardView';

interface ListeningGrowthCompanionProps {
  currentUser: CurrentUser | null;
}

const MINIMIZED_PREF_KEY = 'soundbook_growth_companion_minimized_v1';

/**
 * 帳號專屬左下角「聽讀成長 2D 動態精靈」懸浮元件
 * - 僅於使用帳號登入後顯示（訪客模式與未登入不顯示）
 * - 固定呈現於畫面左下角，依據帳號累計播放時數即時成長並切換對應階段之 2D 動態圖案
 * - 點擊可展開完整成長路線圖、目前累計時數與距離下一階段剩餘分鐘數（具備視窗高度自適應捲動，不裁切頂部）
 */
export const ListeningGrowthCompanion: React.FC<ListeningGrowthCompanionProps> = ({
  currentUser,
}) => {
  const isAccountUser = Boolean(
    currentUser && currentUser.role !== 'guest' && !currentUser.isGuest
  );

  const [stages, setStages] = useState<GrowthStage[]>(DEFAULT_GROWTH_STAGES);
  const [storedSeconds, setStoredSeconds] = useState<number>(0);
  const [liveSeconds, setLiveSeconds] = useState<number>(0);
  const [isDetailsOpen, setIsDetailsOpen] = useState<boolean>(false);
  const [roadmapFilter, setRoadmapFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [roadmapSearch, setRoadmapSearch] = useState<string>('');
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

  const prevLevelRef = useRef<number | null>(null);
  const hasLoadedInitialRef = useRef<boolean>(false);

  const refreshData = useCallback(async () => {
    if (!isAccountUser || !currentUser) return;
    try {
      const [loadedStages, logs] = await Promise.all([
        loadGrowthStages(),
        loadPlayLogs(),
      ]);
      setStages(loadedStages);
      const userSeconds = getUserTotalPlayedSeconds(
        logs,
        currentUser.id,
        currentUser.username
      );
      setStoredSeconds(userSeconds);
    } catch {
      // ignore
    }
  }, [isAccountUser, currentUser]);

  // 切換帳號或初次掛載時載入階段設定與累計時數
  useEffect(() => {
    hasLoadedInitialRef.current = false;
    prevLevelRef.current = null;
    setLiveSeconds(0);
    setLevelUpBanner(null);
    if (!isAccountUser) return;
    refreshData().then(() => {
      hasLoadedInitialRef.current = true;
    });
  }, [isAccountUser, currentUser?.id, currentUser?.username, refreshData]);

  // 監聽播放紀錄異動、成長階段設定異動、與放映室即時播放秒數事件
  useEffect(() => {
    if (!isAccountUser) return;

    const handleLogsChanged = () => {
      refreshData();
    };
    const handleStagesChanged = (e: Event) => {
      const custom = e as CustomEvent<{ stages?: GrowthStage[] }>;
      if (custom?.detail?.stages && custom.detail.stages.length > 0) {
        setStages(custom.detail.stages);
      } else {
        loadGrowthStages().then(setStages).catch(() => {});
      }
    };
    const handleLiveSeconds = (e: Event) => {
      const custom = e as CustomEvent<{ unflushedSeconds?: number }>;
      const delta = Number(custom?.detail?.unflushedSeconds ?? 0);
      setLiveSeconds(Number.isFinite(delta) && delta > 0 ? delta : 0);
    };

    window.addEventListener(PLAY_LOGS_CHANGED_EVENT, handleLogsChanged);
    window.addEventListener(GROWTH_STAGES_CHANGED_EVENT, handleStagesChanged);
    window.addEventListener(PLAY_LIVE_SECONDS_EVENT, handleLiveSeconds);

    return () => {
      window.removeEventListener(PLAY_LOGS_CHANGED_EVENT, handleLogsChanged);
      window.removeEventListener(GROWTH_STAGES_CHANGED_EVENT, handleStagesChanged);
      window.removeEventListener(PLAY_LIVE_SECONDS_EVENT, handleLiveSeconds);
    };
  }, [isAccountUser, refreshData]);

  const progress = useMemo(
    () => resolveGrowthProgress(storedSeconds + liveSeconds, stages),
    [storedSeconds, liveSeconds, stages]
  );

  // 偵測即時升級並顯示慶祝提示
  useEffect(() => {
    if (!isAccountUser || !hasLoadedInitialRef.current) return;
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
    isAccountUser,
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
          `lv.${lv}`.includes(q) ||
          `lv${lv}`.includes(q) ||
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

  if (!isAccountUser || !currentUser) return null;

  const {
    currentStage,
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

      {/* 展開的詳細成長歷程與路線圖卡片（高度嚴格受視窗上限約束，確保頂部標頭永不被裁切） */}
      {isDetailsOpen && (
        <div
          style={{ maxHeight: 'min(560px, calc(100vh - 132px))' }}
          className="pointer-events-auto w-[320px] sm:w-[360px] max-w-[calc(100vw-1.75rem)] rounded-2xl bg-[#FFFDF9] border-2 border-[#C8A882] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* 頂部深木質標頭（固定不捲動、絕不裁切） */}
          <div className="shrink-0 bg-gradient-to-r from-[#261A13] via-[#3B271B] to-[#4E3526] text-[#FAF5EC] px-4 py-3 flex items-center justify-between gap-2 border-b border-[#6C4B32]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-md ring-2 ring-[#E6C594]/50"
                style={{ backgroundColor: currentStage.themeColor }}
              >
                {getAnimatedGifIcon(currentStage.icon, 'w-full h-full')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono bg-[#D4A373]/25 text-[#F6D38B] border border-[#D4A373]/40">
                    Lv.{levelNumber} / {progress.stages.length}
                  </span>
                  <span className="text-[11px] text-[#D8C2A9] truncate">
                    {currentUser.displayName} 的夥伴
                  </span>
                </div>
                <h4 className="text-sm sm:text-base font-bold font-serif-tc text-white truncate mt-0.5">
                  {currentStage.name}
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

          {/* 內部自適應捲動主體（小螢幕與矮視窗也能完整滑動查看所有內容） */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {/* 進度摘要區 */}
            <div className="p-3.5 space-y-2.5 bg-[#FAF4E8]/75 border-b border-[#E7DAC3]">
              {currentStage.description && (
                <p className="text-xs text-[#5A4636] leading-relaxed bg-white/85 px-3 py-2 rounded-xl border border-[#E5D7C0]">
                  {currentStage.description}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div className="bg-white rounded-xl p-2.5 border border-[#E5D7C0]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7D6652] font-semibold">
                    <Clock className="w-3 h-3 text-[#8B5A2B]" />
                    <span>累計播放時數</span>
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
                      backgroundColor: currentStage.themeColor,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 完整成長階段圖鑑（支援狀態篩選與快速搜尋 100 階） */}
            <div className="p-3.5 bg-[#FFFDF9] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#3A271C]">
                  成長階段圖鑑（共 {progress.stages.length} 階）
                </span>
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
                  placeholder="搜尋階段名稱、等級 (如 Lv.50) 或分鐘數..."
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
                    const isCurrent = idx === progress.currentStageIndex;
                    const isUnlocked = idx <= progress.currentStageIndex;
                    return (
                      <div
                        key={st.id}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border transition ${
                          isCurrent
                            ? 'bg-[#FFF7E6] border-[#D4A373] shadow-xs'
                            : isUnlocked
                            ? 'bg-[#FAF6EE] border-[#E5D7C0]'
                            : 'bg-[#F6F3EE]/70 border-[#EAE2D6] opacity-80'
                        }`}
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
                            {isCurrent && (
                              <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-600 text-white shrink-0">
                                目前
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[#7D6652] mt-0.5">
                            {st.minMinutes === 0
                              ? '帳號登入初始階段（0 分鐘）'
                              : `累計播放滿 ${st.minMinutes.toLocaleString()} 分鐘解鎖`}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {isUnlocked ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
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
              backgroundColor: currentStage.themeColor,
              boxShadow: `0 10px 24px -6px ${currentStage.themeColor}88, 0 0 0 2px rgba(255,253,249,0.85)`,
            }}
            title={`Lv.${levelNumber} ${currentStage.name}（已累計 ${roundedMinutes} 分鐘）— 點擊查看成長路線`}
          >
            {getAnimatedGifIcon(currentStage.icon, 'w-full h-full')}
            <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold font-mono bg-[#261A13] text-[#F6D38B] border border-[#E6C594] shadow">
              Lv.{levelNumber}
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
          className="pointer-events-auto group flex items-center gap-3 pl-2 pr-3 py-2 rounded-2xl bg-[#FFFDF9]/95 backdrop-blur-md border-2 border-[#D4B48C] shadow-xl hover:shadow-2xl hover:-translate-y-0.5 transition-all cursor-pointer max-w-[265px] sm:max-w-[290px]"
          title="點擊檢視完整聽讀成長階段圖鑑"
        >
          {/* 2D 動態成長圖案核心徽章 */}
          <div className="relative shrink-0">
            <div
              className="w-13 h-13 sm:w-14 sm:h-14 rounded-xl p-1 flex items-center justify-center shadow-md ring-2 ring-[#F1D3A2]/70 transition-transform duration-300 group-hover:scale-105"
              style={{
                backgroundColor: currentStage.themeColor,
                boxShadow: `0 6px 16px -4px ${currentStage.themeColor}80`,
              }}
            >
              {getAnimatedGifIcon(currentStage.icon, 'w-full h-full')}
            </div>
            <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-extrabold font-mono bg-[#261A13] text-[#F6D38B] border border-[#E6C594] shadow-sm leading-tight">
              Lv.{levelNumber}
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
              <span className="text-xs sm:text-sm font-bold font-serif-tc text-[#2C221E] truncate">
                {currentStage.name}
              </span>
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
                  backgroundColor: currentStage.themeColor,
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
