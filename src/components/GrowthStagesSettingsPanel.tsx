import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  GripVertical,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AppUser, GrowthStage, PlayLogRecord } from '../types';
import {
  GROWTH_STAGE_PACKS,
  getGrowthStagePackById,
} from '../constants/growthStagePacks';
import {
  ConflictCascadePlan,
  computeConflictCascade,
  deleteGrowthStage,
  formatListeningDurationZh,
  getLocalActiveGrowthPackId,
  loadActiveGrowthPackId,
  loadGrowthStages,
  reorderStagesByDrag,
  resetDefaultGrowthStages,
  resolveGrowthProgress,
  saveAllGrowthStages,
  saveGrowthStage,
  setActiveGrowthPackId,
} from '../services/growthStageService';
import {
  getGuestTotalPlayedSeconds,
  getUserTotalPlayedSeconds,
  loadPlayLogs,
} from '../services/playStatsService';
import {
  CategoryGifIconPicker,
  CategoryThemeColorPicker,
  getAnimatedGifIcon,
} from './DashboardView';

interface GrowthStagesSettingsPanelProps {
  users: AppUser[];
}

const MINUTE_PRESETS = [0, 10, 30, 60, 100, 300, 500, 1000, 3000, 10000];
const BATCH_INTERVAL_PRESETS = [5, 10, 15, 20, 30, 60, 100, 120];
const CONFLICT_STEP_PRESETS = [5, 10, 20, 30, 60, 100];

export const GrowthStagesSettingsPanel: React.FC<GrowthStagesSettingsPanelProps> = ({
  users,
}) => {
  // 多組 2D 動圖套組狀態（activePackId = 全系統目前啟用；viewingPackId = 管理者目前檢視／編輯中的套組）
  const [activePackId, setActivePackIdState] = useState<string>(() =>
    getLocalActiveGrowthPackId()
  );
  const [viewingPackId, setViewingPackId] = useState<string>(() =>
    getLocalActiveGrowthPackId()
  );
  const [switchingPackId, setSwitchingPackId] = useState<string | null>(null);

  const viewingPack = useMemo(
    () => getGrowthStagePackById(viewingPackId),
    [viewingPackId]
  );

  const [stages, setStages] = useState<GrowthStage[]>(() => viewingPack.stages);
  const [playLogs, setPlayLogs] = useState<PlayLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // 分區、搜尋與分頁狀態
  const [activeTierId, setActiveTierId] = useState<string>('all');
  const [stageSearch, setStageSearch] = useState<string>('');
  const [pageSize, setPageSize] = useState<number>(20);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // 新增 / 編輯表單狀態
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [stageName, setStageName] = useState<string>('');
  const [minMinutes, setMinMinutes] = useState<string>('100');
  const [icon, setIcon] = useState<string>('Cat');
  const [themeColor, setThemeColor] = useState<string>('#B86B2B');
  const [description, setDescription] = useState<string>('');

  // 批次修改累計播放時數 Modal 狀態
  const [isBatchModalOpen, setIsBatchModalOpen] = useState<boolean>(false);
  const [batchMode, setBatchMode] = useState<'fixed' | 'progressive'>('fixed');
  const [batchStartMinutes, setBatchStartMinutes] = useState<string>('0');
  const [batchInterval, setBatchInterval] = useState<string>('30');
  const [batchTierBonus, setBatchTierBonus] = useState<string>('10');
  const [batchFromLevel, setBatchFromLevel] = useState<string>('1');
  const [batchToLevel, setBatchToLevel] = useState<string>('100');

  // 時數衝突自動順延確認 Modal 狀態
  const [pendingConflictCandidate, setPendingConflictCandidate] =
    useState<GrowthStage | null>(null);
  const [conflictShiftStep, setConflictShiftStep] = useState<string>('10');

  // 拖曳排序與表單自動捲動狀態
  const [draggingStageId, setDraggingStageId] = useState<string | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const justDraggedRef = useRef<boolean>(false);
  const formSectionRef = useRef<HTMLFormElement | null>(null);
  const [scrollToFormNonce, setScrollToFormNonce] = useState<number>(0);

  // 刪除與重置確認狀態
  const [pendingDeleteStage, setPendingDeleteStage] = useState<GrowthStage | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  // 初次掛載：讀取目前全系統啟用的套組 ID、該套組階段與播放紀錄
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const [activeId, loadedLogs] = await Promise.all([
          loadActiveGrowthPackId(),
          loadPlayLogs(),
        ]);
        if (cancelled) return;
        setActivePackIdState(activeId);
        setViewingPackId(activeId);
        setPlayLogs(loadedLogs);
        const loadedStages = await loadGrowthStages(activeId);
        if (cancelled) return;
        setStages(loadedStages);
        setBatchToLevel(String(loadedStages.length));
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || '載入成長階段設定失敗');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // 切換檢視／編輯中的套組（不立即改變線上啟用套組，除非點擊「啟用此套組至全系統」）
  const handleSelectViewingPack = async (packId: string) => {
    if (packId === viewingPackId) return;
    setViewingPackId(packId);
    setActiveTierId('all');
    setStageSearch('');
    setCurrentPage(1);
    setIsFormOpen(false);
    setEditingStageId(null);
    setConfirmReset(false);
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const loaded = await loadGrowthStages(packId);
      setStages(loaded);
      setBatchToLevel(String(loaded.length));
    } catch (err: any) {
      setErrorMsg(err?.message || '載入套組成長階段失敗');
    } finally {
      setLoading(false);
    }
  };

  // 將指定套組設為全系統目前啟用的 2D 成長動態圖套組
  const handleActivatePack = async (packId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const pack = getGrowthStagePackById(packId);
    setSwitchingPackId(packId);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { stages: activatedStages } = await setActiveGrowthPackId(packId);
      setActivePackIdState(packId);
      setViewingPackId(packId);
      setStages(activatedStages);
      setActiveTierId('all');
      setStageSearch('');
      setCurrentPage(1);
      setIsFormOpen(false);
      setEditingStageId(null);
      setBatchToLevel(String(activatedStages.length));
      setSuccessMsg(
        `✅ 已將全系統左下角動態夥伴切換為「${pack.name}」（共 ${activatedStages.length} 階），並即時同步至所有裝置！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '切換全系統啟用套組失敗');
    } finally {
      setSwitchingPackId(null);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTierId, stageSearch, pageSize]);

  // 開啟「新增 / 編輯成長階段」表單時，自動平滑捲動至修改表單位置
  useEffect(() => {
    if (!isFormOpen || scrollToFormNonce === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      formSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isFormOpen, scrollToFormNonce]);

  const indexedStages = useMemo(
    () => stages.map((stage, idx) => ({ stage, idx, lv: idx + 1 })),
    [stages]
  );

  const filteredIndexedStages = useMemo(() => {
    const tier = viewingPack.tierRanges.find((t) => t.id === activeTierId);
    const q = stageSearch.trim().toLowerCase();

    return indexedStages.filter(({ stage, lv }) => {
      if (tier && tier.id !== 'all') {
        if (lv < tier.start || lv > tier.end) return false;
      }
      if (!q) return true;
      return (
        stage.name.toLowerCase().includes(q) ||
        stage.icon.toLowerCase().includes(q) ||
        (stage.description || '').toLowerCase().includes(q) ||
        `lv.${lv}`.includes(q) ||
        `lv${lv}`.includes(q) ||
        `#${String(lv).padStart(3, '0')}`.includes(q) ||
        String(lv) === q ||
        String(stage.minMinutes).includes(q)
      );
    });
  }, [indexedStages, viewingPack.tierRanges, activeTierId, stageSearch]);

  const totalPages = Math.max(
    1,
    pageSize >= filteredIndexedStages.length
      ? 1
      : Math.ceil(filteredIndexedStages.length / pageSize)
  );
  const safePage = Math.min(currentPage, totalPages);
  const pagedStages = useMemo(() => {
    if (pageSize >= filteredIndexedStages.length) return filteredIndexedStages;
    const start = (safePage - 1) * pageSize;
    return filteredIndexedStages.slice(start, start + pageSize);
  }, [filteredIndexedStages, safePage, pageSize]);

  // ==========================================
  // 批次修改累計播放時數預覽計算
  // ==========================================
  const batchPreview = useMemo(() => {
    const total = stages.length;
    if (total === 0) {
      return {
        nextStages: [] as GrowthStage[],
        fromLv: 1,
        toLv: 1,
        interval: 30,
        startMin: 0,
        error: '目前沒有階段可修改',
      };
    }
    const startMin = Math.max(0, Math.round(Number(batchStartMinutes) || 0));
    const interval = Math.max(1, Math.round(Number(batchInterval) || 1));
    const tierBonus = Math.max(0, Math.round(Number(batchTierBonus) || 0));
    const fromLv = Math.max(1, Math.min(total, Math.round(Number(batchFromLevel) || 1)));
    const toLv = Math.max(
      fromLv,
      Math.min(total, Math.round(Number(batchToLevel) || total))
    );

    const now = new Date().toISOString();
    const nextStages = stages.map((s) => ({ ...s, packId: viewingPackId }));

    let runningMin =
      fromLv === 1
        ? startMin
        : Math.max(startMin, (nextStages[fromLv - 2]?.minMinutes ?? 0) + interval);

    for (let lv = fromLv; lv <= toLv; lv++) {
      const idx = lv - 1;
      if (lv > fromLv) {
        const tierIndex = Math.floor((lv - fromLv) / 10);
        const step =
          batchMode === 'progressive' ? interval + tierIndex * tierBonus : interval;
        runningMin = Math.min(1000000, runningMin + step);
      }
      nextStages[idx] = {
        ...nextStages[idx],
        minMinutes: Math.min(1000000, runningMin),
        order: lv,
        updatedAt: now,
      };
    }

    for (let idx = toLv; idx < nextStages.length; idx++) {
      const prevMin = nextStages[idx - 1].minMinutes;
      if (nextStages[idx].minMinutes <= prevMin) {
        nextStages[idx] = {
          ...nextStages[idx],
          minMinutes: Math.min(1000000, prevMin + interval),
          order: idx + 1,
          updatedAt: now,
        };
      }
    }

    return { nextStages, fromLv, toLv, interval, startMin, error: '' };
  }, [
    stages,
    viewingPackId,
    batchMode,
    batchStartMinutes,
    batchInterval,
    batchTierBonus,
    batchFromLevel,
    batchToLevel,
  ]);

  const handleApplyBatchMinutes = async () => {
    if (batchPreview.error || batchPreview.nextStages.length === 0) return;
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const saved = await saveAllGrowthStages(batchPreview.nextStages, viewingPackId);
      setStages(saved);
      setIsBatchModalOpen(false);
      setSuccessMsg(
        `✅ 已批次更新「${viewingPack.shortName}」Lv.${batchPreview.fromLv} ～ Lv.${batchPreview.toLv} 的累計播放時數（${
          batchMode === 'fixed'
            ? `每階固定間隔 ${batchPreview.interval} 分鐘`
            : `基礎間隔 ${batchPreview.interval} 分鐘，每 10 階遞增 +${batchTierBonus} 分鐘`
        }），並同步至雲端資料庫！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '批次修改累計播放時數失敗');
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // 衝突順延預覽計算
  // ==========================================
  const conflictPlan: ConflictCascadePlan | null = useMemo(() => {
    if (!pendingConflictCandidate) return null;
    const step = Math.max(1, Math.round(Number(conflictShiftStep) || 10));
    return computeConflictCascade(stages, pendingConflictCandidate, step);
  }, [stages, pendingConflictCandidate, conflictShiftStep]);

  const handleConfirmConflictCascade = async () => {
    if (!conflictPlan || !pendingConflictCandidate) return;
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const next = await saveAllGrowthStages(
        conflictPlan.resultingStages,
        viewingPackId
      );
      setStages(next);
      const savedName = pendingConflictCandidate.name;
      const savedMin = pendingConflictCandidate.minMinutes;
      const shiftedCount = conflictPlan.affected.length;
      setPendingConflictCandidate(null);
      setIsFormOpen(false);
      setEditingStageId(null);
      setSuccessMsg(
        `✅ 已儲存階段「${savedName}」（${savedMin.toLocaleString()} 分鐘），並自動將受影響的 ${shiftedCount} 個階段順延加時且同步雲端！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '自動順延並儲存成長階段失敗');
    } finally {
      setSaving(false);
    }
  };

  // ==========================================
  // 拖曳排序處理
  // ==========================================
  const handleDragStart = (e: React.DragEvent, stageId: string) => {
    setDraggingStageId(stageId);
    setDragOverStageId(null);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', stageId);
    } catch {
      // ignore
    }
  };

  const handleDragOver = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggingStageId && draggingStageId !== targetId && dragOverStageId !== targetId) {
      setDragOverStageId(targetId);
    }
  };

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const fromId = draggingStageId || e.dataTransfer.getData('text/plain');
    setDraggingStageId(null);
    setDragOverStageId(null);
    if (!fromId || fromId === targetId) return;

    const result = reorderStagesByDrag(stages, fromId, targetId);
    if (!result) return;

    justDraggedRef.current = true;
    window.setTimeout(() => {
      justDraggedRef.current = false;
    }, 250);

    setStages(result.nextStages);
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const persisted = await saveAllGrowthStages(result.nextStages, viewingPackId);
      setStages(persisted);
      setSuccessMsg(
        `✅ 已拖曳調整「${result.movedStage.name}」：Lv.${result.fromLevel} ➔ Lv.${result.toLevel}（時數自動更新為 ${result.newMinutes.toLocaleString()} 分鐘），並同步更新相關階段順序與雲端資料庫！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '拖曳排序同步雲端失敗');
    } finally {
      setSaving(false);
    }
  };

  const handleDragEnd = () => {
    setDraggingStageId(null);
    setDragOverStageId(null);
  };

  // ==========================================
  // 單一階段表單操作
  // ==========================================
  const openAddForm = () => {
    const maxMin = stages.reduce((acc, s) => Math.max(acc, s.minMinutes), 0);
    const suggestedMin = maxMin === 0 ? 100 : maxMin + 100;
    setEditingStageId(null);
    setStageName('');
    setMinMinutes(String(suggestedMin));
    setIcon(viewingPack.previewIcon || 'Sparkles');
    setThemeColor(viewingPack.accentColor || '#8B5A2B');
    setDescription(`累計聆聽滿 ${suggestedMin.toLocaleString()} 分鐘即可進化到此階段！`);
    setErrorMsg('');
    setSuccessMsg('');
    setIsFormOpen(true);
    setScrollToFormNonce((n) => n + 1);
  };

  const openEditForm = (stage: GrowthStage) => {
    if (justDraggedRef.current) return;
    setEditingStageId(stage.id);
    setStageName(stage.name);
    setMinMinutes(String(stage.minMinutes));
    setIcon(stage.icon);
    setThemeColor(stage.themeColor || '#2E7D32');
    setDescription(stage.description || '');
    setErrorMsg('');
    setSuccessMsg('');
    setIsFormOpen(true);
    setScrollToFormNonce((n) => n + 1);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingStageId(null);
    setErrorMsg('');
  };

  const handleSaveStage = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanName = stageName.trim();
    const parsedMinutes = Math.round(Number(minMinutes));
    if (!cleanName) {
      setErrorMsg('請填寫成長階段名稱（例如：#025 皮卡丘、書閣小貓）。');
      return;
    }
    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 1000000) {
      setErrorMsg('達標播放時數請輸入 0 至 1,000,000 之間的整數分鐘數。');
      return;
    }

    const existing = editingStageId
      ? stages.find((s) => s.id === editingStageId)
      : null;
    const now = new Date().toISOString();
    const idPrefix = viewingPack.packNumber === 1 ? 'stage' : `${viewingPack.id}_st`;
    const targetStage: GrowthStage = {
      id: existing
        ? existing.id
        : `${idPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      packId: viewingPackId,
      name: cleanName,
      minMinutes: parsedMinutes,
      icon: icon || viewingPack.previewIcon || 'Sprout',
      themeColor: themeColor || '#2E7D32',
      description: description.trim(),
      order: existing ? existing.order : stages.length + 1,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const initialPlan = computeConflictCascade(stages, targetStage);
    if (initialPlan.hasConflict) {
      setConflictShiftStep(String(initialPlan.suggestedStep));
      setPendingConflictCandidate(targetStage);
      return;
    }

    setSaving(true);
    try {
      const next = await saveGrowthStage(targetStage, viewingPackId);
      setStages(next);
      setIsFormOpen(false);
      setEditingStageId(null);
      setSuccessMsg(
        existing
          ? `✅ 已更新「${viewingPack.shortName}」階段「${cleanName}」（門檻 ${parsedMinutes.toLocaleString()} 分鐘）！`
          : `✅ 已新增「${viewingPack.shortName}」階段「${cleanName}」（門檻 ${parsedMinutes.toLocaleString()} 分鐘）！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '儲存成長階段失敗');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteStage) return;
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const target = pendingDeleteStage;
      const next = await deleteGrowthStage(target.id, viewingPackId);
      setStages(next);
      setPendingDeleteStage(null);
      setSuccessMsg(`🗑️ 已從「${viewingPack.shortName}」刪除階段「${target.name}」。`);
    } catch (err: any) {
      setErrorMsg(err?.message || '刪除成長階段失敗');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    setConfirmReset(false);
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const next = await resetDefaultGrowthStages(viewingPackId);
      setStages(next);
      setIsFormOpen(false);
      setEditingStageId(null);
      setActiveTierId('all');
      setStageSearch('');
      setCurrentPage(1);
      setBatchToLevel(String(next.length));
      setSuccessMsg(
        `✅ 已恢復「${viewingPack.name}」為系統預設 ${next.length} 階段，並批次同步至雲端！`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '恢復預設成長階段失敗');
    } finally {
      setSaving(false);
    }
  };

  // 計算各註冊帳號＋全體訪客在目前檢視套組下的成長進度
  const userProgressList = useMemo(() => {
    const accountItems = users.map((u) => {
      const totalSeconds = getUserTotalPlayedSeconds(playLogs, u.id, u.username);
      const progress = resolveGrowthProgress(totalSeconds, stages);
      return {
        id: u.id,
        displayName: u.displayName,
        username: u.username,
        isGuest: false,
        progress,
      };
    });

    const guestSeconds = getGuestTotalPlayedSeconds(playLogs);
    const guestItem = {
      id: '__all_guests__',
      displayName: '全體訪客合計',
      username: 'guest',
      isGuest: true,
      progress: resolveGrowthProgress(guestSeconds, stages),
    };

    return [...accountItems, guestItem].sort(
      (a, b) => b.progress.totalSeconds - a.progress.totalSeconds
    );
  }, [users, playLogs, stages]);

  const previewMinutes = Math.max(0, Math.round(Number(minMinutes) || 0));
  const pickerExtraGroup = useMemo(() => {
    if (!viewingPack.customIcons || viewingPack.customIcons.length === 0) return undefined;
    return {
      id: viewingPack.customIcons[0].group,
      label: `${viewingPack.shortName} (${viewingPack.customIcons.length} 款)`,
    };
  }, [viewingPack]);

  return (
    <div className="space-y-6">
      {/* ========================================================= */}
      {/* 多組 2D 成長動態圖套組管理與切換區塊（可自由擴充第 3、4 套） */}
      {/* ========================================================= */}
      <div className="bg-[#FFFDF9] border border-[#DEC8B0] rounded-2xl shadow-md overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-[#FAF2E4] via-[#F6E9D2] to-[#FAF2E4] border-b border-[#E5D9C5] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#8B5A2B]/15 border border-[#8B5A2B]/30 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5 text-[#8B5A2B]" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E]">
                2D 成長動態圖套組切換（多組獨立架構）
              </h3>
              <p className="text-xs text-[#6E5D4F]">
                每套動圖皆獨立保存各自的階段與時數設定；點選套組卡片可預覽編輯，按下「啟用此套組」立即套用至全系統左下角夥伴
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white border border-[#DFCEB4] text-xs font-bold text-[#6E4D2F] self-start sm:self-auto shrink-0">
            已收錄 {GROWTH_STAGE_PACKS.length} 套動圖主題
          </span>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {GROWTH_STAGE_PACKS.map((pack) => {
            const isSystemActive = activePackId === pack.id;
            const isViewing = viewingPackId === pack.id;
            const isSwitching = switchingPackId === pack.id;

            return (
              <div
                key={pack.id}
                onClick={() => handleSelectViewingPack(pack.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectViewingPack(pack.id);
                  }
                }}
                className={`relative rounded-2xl p-4 border-2 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                  isViewing
                    ? 'bg-[#FFF9EC] border-[#8B5A2B] shadow-md ring-2 ring-[#D4A373]/40'
                    : 'bg-white border-[#E5D8C3] hover:border-[#C29B6F] hover:bg-[#FCF8F0]'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className="w-16 h-16 rounded-2xl p-1.5 flex items-center justify-center shrink-0 shadow-md ring-2 ring-[#F1D3A2]/60"
                    style={{ backgroundColor: pack.accentColor }}
                  >
                    {getAnimatedGifIcon(pack.previewIcon, 'w-full h-full')}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-[#261A13] text-[#F6D38B]">
                        第 {pack.packNumber} 套
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#FAF1E2] text-[#8B5A2B] border border-[#E6D4B8]">
                        {pack.badgeLabel}
                      </span>
                      {isSystemActive && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white shadow-xs">
                          <Check className="w-3 h-3" />
                          <span>全系統啟用中</span>
                        </span>
                      )}
                      {isViewing && !isSystemActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                          檢視編輯中
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E]">
                      {pack.name}
                    </h4>
                    <p className="text-xs text-[#6E5D4F] leading-relaxed">
                      {pack.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#EFE5D4]">
                  <span className="text-[11px] font-semibold text-[#8B735B]">
                    {isViewing ? '👇 下方正顯示此套組的階段設定' : '點擊卡片切換下方檢視與編輯'}
                  </span>
                  {isSystemActive ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>目前線上使用中</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(switchingPackId)}
                      onClick={(e) => handleActivatePack(pack.id, e)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#8B5A2B] hover:bg-[#70461F] text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {isSwitching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>啟用此套組至全系統</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 主設定面板（針對目前選取檢視之套組進行維護） */}
      {/* ========================================================= */}
      <div className="bg-[#FFFDF9] border border-[#DEC8B0] rounded-2xl shadow-md overflow-hidden">
        {/* 標頭列 */}
        <div className="px-6 py-4 bg-[#FAF4E8] border-b border-[#E5D9C5] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center border border-black/10 shrink-0 p-1 shadow-xs"
              style={{ backgroundColor: viewingPack.accentColor }}
            >
              {getAnimatedGifIcon(viewingPack.previewIcon, 'w-full h-full')}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold font-serif-tc text-[#2C221E]">
                  {viewingPack.name}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-[#8B5A2B] text-[#FFFDF9]">
                  目前 {stages.length} 階
                </span>
                {activePackId === viewingPackId ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    全系統啟用中
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    預覽編輯（尚未啟用）
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6E5D4F] mt-0.5">
                支援批次修改全部 {stages.length} 階時數間隔、衝突自動順延加時，以及直接拖曳更改階段圖案與順序
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => {
                setBatchFromLevel('1');
                setBatchToLevel(String(stages.length));
                setIsBatchModalOpen(true);
              }}
              disabled={saving || stages.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>批次修改累計播放時數</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#F5EBD8] text-[#6E4D2F] border border-[#D4C2A8] text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>恢復預設 {viewingPack.stages.length} 階段</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-xs">
                <span className="font-semibold text-amber-900">
                  確定重置本套組為預設 {viewingPack.stages.length} 階？
                </span>
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="px-2 py-0.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer"
                >
                  確定
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-amber-900 font-semibold cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            {!isFormOpen && (
              <button
                type="button"
                onClick={openAddForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8B5A2B] hover:bg-[#70461F] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>新增成長階段</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* 成功 / 錯誤訊息提示 */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* 視覺化成長進化路線預覽列（支援拖曳排序＋自動調整階段與時數） */}
          <div className="rounded-2xl bg-gradient-to-br from-[#FAF3E6] to-[#F3E7D2] border border-[#E2D1B7] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#8B5A2B]" />
                <span className="text-xs sm:text-sm font-bold text-[#3A271C]">
                  成長進化路線總覽（目前顯示 {filteredIndexedStages.length} / {stages.length} 個階段）
                </span>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/90 border border-[#DFCEB4] text-[11px] font-semibold text-[#6E4D2F]">
                <GripVertical className="w-3.5 h-3.5 text-[#8B5A2B]" />
                <span>直接拖曳卡片可調換階段順序並自動更新時數，點擊則開啟編輯</span>
              </span>
            </div>

            {/* 依套組動態顯示快速分區切換按鈕列 */}
            <div className="flex flex-wrap gap-1.5">
              {viewingPack.tierRanges.map((tier) => {
                const active = activeTierId === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setActiveTierId(tier.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      active
                        ? 'bg-[#8B5A2B] text-white shadow-xs'
                        : 'bg-white/90 text-[#5C3A1B] border border-[#DECBB0] hover:bg-[#EFE2CC]'
                    }`}
                  >
                    {tier.label}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#7D6652]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>載入「{viewingPack.shortName}」成長階段中...</span>
              </div>
            ) : filteredIndexedStages.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#8B735B]">
                目前篩選條件下沒有符合的成長階段
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-2 pt-1">
                {filteredIndexedStages.map(({ stage, lv }, listIdx) => {
                  const isDragging = draggingStageId === stage.id;
                  const isDragOver = dragOverStageId === stage.id;
                  return (
                    <React.Fragment key={stage.id}>
                      <div
                        draggable={!saving}
                        onDragStart={(e) => handleDragStart(e, stage.id)}
                        onDragOver={(e) => handleDragOver(e, stage.id)}
                        onDragLeave={() => {
                          if (dragOverStageId === stage.id) setDragOverStageId(null);
                        }}
                        onDrop={(e) => handleDrop(e, stage.id)}
                        onDragEnd={handleDragEnd}
                        onClick={() => openEditForm(stage)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openEditForm(stage);
                          }
                        }}
                        className={`relative shrink-0 flex flex-col items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/95 border transition-all min-w-[118px] select-none ${
                          isDragging
                            ? 'opacity-45 scale-95 border-[#8B5A2B] border-dashed cursor-grabbing'
                            : isDragOver
                            ? 'border-amber-600 ring-2 ring-amber-400 bg-amber-50 scale-105 shadow-lg cursor-grab'
                            : 'border-[#E0CEB4] hover:border-[#8B5A2B] shadow-xs hover:shadow-md cursor-grab active:cursor-grabbing'
                        }`}
                        title={`拖曳可調整 Lv.${lv} ${stage.name} 的階段順序；點擊可編輯細項`}
                      >
                        <div className="w-full flex items-center justify-between gap-1">
                          <GripVertical className="w-3.5 h-3.5 text-[#B89F84] shrink-0" />
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-[#261A13] text-[#F6D38B]">
                            Lv.{lv}
                          </span>
                          <span className="w-3.5" />
                        </div>
                        <div
                          className="w-12 h-12 rounded-xl p-1 flex items-center justify-center shadow-sm ring-1 ring-black/10 pointer-events-none"
                          style={{ backgroundColor: stage.themeColor }}
                        >
                          {getAnimatedGifIcon(stage.icon, 'w-full h-full')}
                        </div>
                        <span className="text-xs font-bold text-[#2C221E] text-center truncate max-w-[104px]">
                          {stage.name}
                        </span>
                        <span className="text-[10px] font-mono font-semibold text-[#8B5A2B] bg-[#FAF1E2] px-2 py-0.5 rounded-md border border-[#E6D4B8]">
                          {stage.minMinutes === 0
                            ? '0 分鐘起'
                            : `滿 ${stage.minMinutes.toLocaleString()} 分`}
                        </span>
                      </div>
                      {listIdx < filteredIndexedStages.length - 1 && (
                        <ArrowRight className="w-4 h-4 text-[#B09270] shrink-0" />
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {/* 新增 / 編輯成長階段表單 */}
          {isFormOpen && (
            <form
              ref={formSectionRef}
              onSubmit={handleSaveStage}
              className="scroll-mt-24 rounded-2xl bg-[#FAF6EE] border-2 border-[#C8A882] p-5 space-y-5 shadow-md"
            >
              <div className="flex items-center justify-between border-b border-[#E5D6BC] pb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#8B5A2B]" />
                  <h4 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E]">
                    {editingStageId
                      ? `編輯成長階段設定（${viewingPack.shortName}）`
                      : `新增成長階段（${viewingPack.shortName}）`}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={closeForm}
                  className="p-1 rounded-lg text-[#7D6652] hover:bg-[#EADBC4] cursor-pointer"
                  title="關閉表單"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* 左側兩欄：文字與數值欄位 */}
                <div className="lg:col-span-2 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#5C3A1B] mb-1">
                        階段名稱 <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={stageName}
                        onChange={(e) => setStageName(e.target.value)}
                        maxLength={60}
                        placeholder="例如：#025 皮卡丘、書閣小貓"
                        className="w-full px-3.5 py-2 rounded-xl border border-[#C8B598] bg-white text-sm focus:outline-none focus:border-[#8B5A2B]"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#5C3A1B] mb-1">
                        達標累計播放時數（分鐘） <span className="text-red-500">*</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          step={1}
                          value={minMinutes}
                          onChange={(e) => setMinMinutes(e.target.value)}
                          placeholder="例如：100"
                          className="w-full px-3.5 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                          required
                        />
                        <span className="text-xs font-bold text-[#6E5D4F] shrink-0">分鐘</span>
                      </div>
                      <p className="text-[10px] text-[#8B735B] mt-1">
                        💡 若與同套組其他階段時數重複，儲存前將跳出提示並自動協助順延受影響的階段時數
                      </p>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {MINUTE_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setMinMinutes(String(preset))}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border transition cursor-pointer ${
                              Number(minMinutes) === preset
                                ? 'bg-[#8B5A2B] text-white border-[#8B5A2B]'
                                : 'bg-white text-[#6E5D4F] border-[#D8C7AE] hover:bg-[#EFE2CC]'
                            }`}
                          >
                            {preset}分
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#5C3A1B] mb-1">
                      階段稱號／鼓勵語（顯示於左下角展開面板）
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      maxLength={300}
                      placeholder="例如：【電系】十萬伏特靈感閃耀！"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#C8B598] bg-white text-xs sm:text-sm focus:outline-none focus:border-[#8B5A2B]"
                    />
                  </div>

                  {/* 支援套組專屬 2D 動圖（如關都 151 寶可夢）＋ 500 款通用動圖選擇器 */}
                  <div className="bg-white rounded-xl p-3.5 border border-[#E2D3BC]">
                    <CategoryGifIconPicker
                      value={icon}
                      onChange={setIcon}
                      themeColor={themeColor}
                      extraIcons={viewingPack.customIcons}
                      extraGroup={pickerExtraGroup}
                      label={
                        viewingPack.customIcons
                          ? `選擇 2D 動態圖案（含 ${viewingPack.shortName} ${viewingPack.customIcons.length} 款 ＋ 500 款通用動圖）`
                          : '選擇此階段專屬的 2D 動態圖案（共 500 款 12 幀循環動圖）'
                      }
                    />
                  </div>

                  {/* 500 款代表色系選擇器 */}
                  <div className="bg-white rounded-xl p-3.5 border border-[#E2D3BC]">
                    <CategoryThemeColorPicker
                      value={themeColor}
                      onChange={setThemeColor}
                      label="選擇此階段的徽章底色與進度條色系（共 500 種）"
                    />
                  </div>
                </div>

                {/* 右側一欄：左下角呈現即時預覽 */}
                <div className="lg:col-span-1">
                  <div className="sticky top-4 rounded-2xl bg-gradient-to-b from-[#2B1D15] to-[#3E2A1E] p-4 text-[#FAF5EC] border border-[#5D412E] shadow-lg space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-[#E0C9AE]">
                      <span className="font-bold">✨ 畫面左下角即時預覽</span>
                      <span className="font-mono">2D GIF</span>
                    </div>

                    <div className="rounded-xl bg-[#EFE6D7] p-4 flex items-end justify-start min-h-[150px] relative overflow-hidden">
                      <div className="absolute top-2 right-2.5 text-[10px] text-[#8B735B] font-semibold">
                        模擬系統畫面左下角
                      </div>
                      <div className="flex items-center gap-3 pl-2 pr-3 py-2 rounded-2xl bg-[#FFFDF9] border-2 border-[#D4B48C] shadow-lg max-w-full">
                        <div className="relative shrink-0">
                          <div
                            className="w-14 h-14 rounded-xl p-1 flex items-center justify-center shadow-md ring-2 ring-[#F1D3A2]/70"
                            style={{ backgroundColor: themeColor }}
                          >
                            {getAnimatedGifIcon(icon, 'w-full h-full')}
                          </div>
                          <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-extrabold font-mono bg-[#261A13] text-[#F6D38B] border border-[#E6C594]">
                            Lv.★
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold font-serif-tc text-[#2C221E] truncate">
                            {stageName.trim() || '未命名成長階段'}
                          </div>
                          <div className="text-[10px] font-mono text-[#5C3A1B] mt-0.5">
                            門檻：滿 {previewMinutes.toLocaleString()} 分鐘
                          </div>
                          <div className="h-1.5 w-28 rounded-full bg-[#E8DBC5] overflow-hidden mt-1.5">
                            <div
                              className="h-full rounded-full w-2/3"
                              style={{ backgroundColor: themeColor }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#D2BCA3] leading-relaxed">
                      💡 提示：當累計播放時間達到{' '}
                      <strong className="text-[#F6D38B]">
                        {previewMinutes.toLocaleString()} 分鐘
                      </strong>{' '}
                      時，畫面左下角就會自動解鎖這個 2D 動態圖案並跳出升級慶祝提示！
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E5D6BC]">
                <button
                  type="button"
                  onClick={closeForm}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-[#F5EBD8] text-[#5C3A1B] border border-[#D4C2A8] text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#8B5A2B] hover:bg-[#70461F] text-white text-xs sm:text-sm font-semibold shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{editingStageId ? '儲存階段修改' : '新增並同步雲端'}</span>
                </button>
              </div>
            </form>
          )}

          {/* 成長階段清單卡片（支援搜尋、篇章篩選與分頁瀏覽） */}
          <div className="space-y-3.5">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
              <h4 className="text-sm font-bold text-[#2C221E] flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-600" />
                <span>
                  已設定的成長階段清單（顯示 {filteredIndexedStages.length} / {stages.length} 階）
                </span>
              </h4>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#8B735B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stageSearch}
                    onChange={(e) => setStageSearch(e.target.value)}
                    placeholder="搜尋名稱、#025、Lv.50 或分鐘數..."
                    className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-[#D5C3A8] bg-white text-xs focus:outline-none focus:border-[#8B5A2B]"
                  />
                  {stageSearch && (
                    <button
                      type="button"
                      onClick={() => setStageSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8B735B] hover:text-[#2C221E] cursor-pointer"
                      title="清除搜尋"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-xl border border-[#D5C3A8] bg-white text-xs font-semibold text-[#5C3A1B] focus:outline-none focus:border-[#8B5A2B] cursor-pointer"
                  title="每頁顯示筆數"
                >
                  <option value={10}>每頁 10 階</option>
                  <option value={20}>每頁 20 階</option>
                  <option value={50}>每頁 50 階</option>
                  <option value={9999}>顯示全部</option>
                </select>
              </div>
            </div>

            {pagedStages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D8C7AE] bg-[#FAF7F0] py-10 text-center text-xs text-[#8B735B]">
                找不到符合「{stageSearch}」的成長階段
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {pagedStages.map(({ stage: st, idx, lv }) => {
                  const next = stages[idx + 1];
                  return (
                    <div
                      key={st.id}
                      className="group relative flex items-center gap-4 p-4 rounded-2xl bg-white border border-[#E5D8C3] hover:border-[#C29B6F] shadow-xs hover:shadow-md transition-all"
                    >
                      <div
                        className="absolute left-0 top-3 bottom-3 w-1.5 rounded-r-full"
                        style={{ backgroundColor: st.themeColor }}
                      />

                      <div
                        className="w-16 h-16 rounded-2xl p-1.5 flex items-center justify-center shrink-0 shadow-md ring-2 ring-[#F1D3A2]/50 ml-1"
                        style={{ backgroundColor: st.themeColor }}
                      >
                        {getAnimatedGifIcon(st.icon, 'w-full h-full')}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold font-mono bg-[#261A13] text-[#F6D38B]">
                            Lv.{lv}
                          </span>
                          <h5 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E] truncate">
                            {st.name}
                          </h5>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FAF2E4] text-[#8B5A2B] border border-[#E6D4B8] font-mono font-bold">
                            <Clock className="w-3 h-3" />
                            {st.minMinutes === 0
                              ? '0 分鐘（初始階段）'
                              : `滿 ${st.minMinutes.toLocaleString()} 分鐘解鎖`}
                          </span>
                          {next && (
                            <span className="text-[11px] text-[#8B735B]">
                              再聽 {(next.minMinutes - st.minMinutes).toLocaleString()} 分升級
                            </span>
                          )}
                        </div>

                        {st.description && (
                          <p className="text-xs text-[#6E5D4F] line-clamp-2">
                            {st.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditForm(st)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FAF4E8] hover:bg-[#EFE2CC] text-[#5C3A1B] border border-[#DFCEB4] text-xs font-semibold transition cursor-pointer"
                          title="編輯此成長階段"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>編輯</span>
                        </button>
                        <button
                          type="button"
                          disabled={stages.length <= 1 || saving}
                          onClick={() => setPendingDeleteStage(st)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          title={
                            stages.length <= 1 ? '系統至少需保留 1 個成長階段' : '刪除此成長階段'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>刪除</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 分頁控制列 */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFE6D5] text-xs text-[#6E5D4F]">
                <span>
                  第 <strong>{safePage}</strong> / {totalPages} 頁（共{' '}
                  {filteredIndexedStages.length} 個階段）
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#D5C3A8] hover:bg-[#FAF2E4] font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>上一頁</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#D5C3A8] hover:bg-[#FAF2E4] font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span>下一頁</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 各帳號與全體訪客目前成長進度總覽 */}
      <div className="bg-[#FFFDF9] border border-[#DEC8B0] rounded-2xl shadow-md overflow-hidden">
        <div className="px-6 py-4 bg-[#FAF4E8] border-b border-[#E5D9C5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600/15 flex items-center justify-center border border-amber-600/30 shrink-0 p-1">
              {getAnimatedGifIcon('Trophy', 'w-full h-full')}
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E] flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#8B5A2B]" />
                <span>各帳號與訪客在「{viewingPack.shortName}」目前進度一覽</span>
              </h3>
              <p className="text-xs text-[#6E5D4F]">
                依據系統播放紀錄即時彙整每個註冊帳號與「全體訪客合計」在此套組下的目前等級與 2D 動態夥伴
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white border border-[#DFCEB4] text-xs font-bold text-[#6E5D4F]">
            共 {userProgressList.length} 筆
          </span>
        </div>

        <div className="p-5">
          {userProgressList.length === 0 ? (
            <p className="text-center text-xs text-[#8B735B] py-6">尚無帳號資料</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {userProgressList.map(({ id, displayName, username, isGuest, progress }) => (
                <div
                  key={id}
                  className={`flex items-center gap-3 p-3.5 rounded-xl border ${
                    isGuest
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-[#FAF7F0] border-[#E5D8C3]'
                  }`}
                >
                  <div
                    className="w-12 h-12 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-sm"
                    style={{ backgroundColor: progress.currentStage.themeColor }}
                  >
                    {getAnimatedGifIcon(progress.currentStage.icon, 'w-full h-full')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-[#2C221E] truncate">
                        {displayName}
                      </span>
                      <span className="text-[10px] font-mono text-[#8B735B]">
                        (@{username})
                      </span>
                      {isGuest && (
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-600 text-white shrink-0">
                          全訪客合計
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-bold font-mono bg-[#261A13] text-[#F6D38B]">
                        Lv.{progress.levelNumber}
                      </span>
                      <span className="text-xs font-semibold text-[#5C3A1B] truncate">
                        {progress.currentStage.name}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[#7D6652] mt-1">
                      <span>累計：{formatListeningDurationZh(progress.totalSeconds)}</span>
                      <span className="font-mono font-bold text-[#8B5A2B]">
                        {progress.isMaxStage
                          ? '滿級'
                          : `${Math.round(progress.progressPercent)}%`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#E8DBC5] overflow-hidden mt-1">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(progress.isMaxStage ? 100 : 4, progress.progressPercent)}%`,
                          backgroundColor: progress.currentStage.themeColor,
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 批次修改累計播放時數 Modal */}
      {/* ========================================================= */}
      {isBatchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border-2 border-[#C8A882] shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="shrink-0 px-5 py-4 bg-gradient-to-r from-[#261A13] via-[#3B271B] to-[#4E3526] text-[#FAF5EC] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-5 h-5 text-[#F6D38B]" />
                <div>
                  <h4 className="text-base font-bold font-serif-tc">
                    批次修改累計播放時數（{viewingPack.shortName}・共 {stages.length} 階）
                  </h4>
                  <p className="text-[11px] text-[#D8C2A9]">
                    一次性重設此套組每個成長階段的升級時數間隔，保留原有圖案與名稱並即時同步雲端
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="p-1.5 rounded-lg text-[#D8C2A9] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setBatchMode('fixed')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    batchMode === 'fixed'
                      ? 'bg-[#FFF7E6] border-[#8B5A2B] ring-1 ring-[#8B5A2B]'
                      : 'bg-white border-[#DFCEB4] hover:bg-[#FAF4E8]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#2C221E]">📏 固定間隔模式</div>
                  <p className="text-[11px] text-[#6E5D4F] mt-0.5">
                    每一階固定增加相同分鐘數（例如 0、30、60、90…）
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode('progressive')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    batchMode === 'progressive'
                      ? 'bg-[#FFF7E6] border-[#8B5A2B] ring-1 ring-[#8B5A2B]'
                      : 'bg-white border-[#DFCEB4] hover:bg-[#FAF4E8]'
                  }`}
                >
                  <div className="text-xs font-bold text-[#2C221E]">
                    📈 階梯遞增模式（前期快、後期漸增）
                  </div>
                  <p className="text-[11px] text-[#6E5D4F] mt-0.5">
                    每進階 10 個等級，自動為每階間隔額外增加指定分鐘數
                  </p>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FAF4E8] p-4 rounded-xl border border-[#E5D7C0]">
                <div>
                  <label className="block text-xs font-bold text-[#5C3A1B] mb-1">
                    起始階段時數（分鐘）
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500000}
                    value={batchStartMinutes}
                    onChange={(e) => setBatchStartMinutes(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#5C3A1B] mb-1">
                    每階間隔時數（分鐘）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={batchInterval}
                    onChange={(e) => setBatchInterval(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {BATCH_INTERVAL_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setBatchInterval(String(p))}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border cursor-pointer ${
                          Number(batchInterval) === p
                            ? 'bg-[#8B5A2B] text-white border-[#8B5A2B]'
                            : 'bg-white text-[#6E5D4F] border-[#D8C7AE] hover:bg-[#EFE2CC]'
                        }`}
                      >
                        +{p}分
                      </button>
                    ))}
                  </div>
                </div>

                {batchMode === 'progressive' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#5C3A1B] mb-1">
                      每經過 10 階，間隔額外增加（分鐘）
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={batchTierBonus}
                      onChange={(e) => setBatchTierBonus(e.target.value)}
                      className="w-full sm:w-48 px-3 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-[#5C3A1B] mb-1">
                    套用起始等級（Lv.）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={stages.length}
                    value={batchFromLevel}
                    onChange={(e) => setBatchFromLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#5C3A1B] mb-1">
                    套用結束等級（Lv.）
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={stages.length}
                    value={batchToLevel}
                    onChange={(e) => setBatchToLevel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#C8B598] bg-white text-sm font-mono focus:outline-none focus:border-[#8B5A2B]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#E5D7C0] bg-white overflow-hidden">
                <div className="px-3.5 py-2 bg-[#FAF4E8] border-b border-[#E5D7C0] flex items-center justify-between text-xs font-bold text-[#3A271C]">
                  <span>
                    套用結果預覽（Lv.{batchPreview.fromLv} ～ Lv.{batchPreview.toLv}）
                  </span>
                  <span className="font-mono text-[#8B5A2B]">
                    最高第 {stages.length} 階：
                    {batchPreview.nextStages[stages.length - 1]?.minMinutes.toLocaleString()}{' '}
                    分鐘
                  </span>
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-[#F1E8D8]">
                  {batchPreview.nextStages.map((nextSt, idx) => {
                    const oldSt = stages[idx];
                    const changed = oldSt && oldSt.minMinutes !== nextSt.minMinutes;
                    return (
                      <div
                        key={nextSt.id}
                        className={`px-3.5 py-1.5 flex items-center justify-between text-xs ${
                          changed ? 'bg-amber-50/40' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-[#261A13] text-[#F6D38B] font-mono text-[10px] font-bold">
                            Lv.{idx + 1}
                          </span>
                          <span className="font-semibold text-[#2C221E] truncate">
                            {nextSt.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono shrink-0">
                          <span className="text-[#8B735B]">
                            {oldSt?.minMinutes.toLocaleString()} 分
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#B09270]" />
                          <span
                            className={`font-bold ${
                              changed ? 'text-[#8B5A2B]' : 'text-[#6E5D4F]'
                            }`}
                          >
                            {nextSt.minMinutes.toLocaleString()} 分
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 bg-[#FAF4E8] border-t border-[#E5D7C0] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-[#F5EBD8] border border-[#D4C2A8] text-xs font-semibold text-[#5C3A1B] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleApplyBatchMinutes}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#8B5A2B] hover:bg-[#70461F] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>確認批次套用並同步雲端</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 時數衝突自動順延確認 Modal */}
      {/* ========================================================= */}
      {pendingConflictCandidate && conflictPlan && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border-2 border-amber-500 shadow-2xl max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="shrink-0 px-5 py-4 bg-gradient-to-r from-amber-800 to-amber-700 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-200 shrink-0" />
                <div>
                  <h4 className="text-base font-bold font-serif-tc">
                    偵測到累計時數衝突 — 自動順延確認
                  </h4>
                  <p className="text-[11px] text-amber-100">
                    您設定的 {pendingConflictCandidate.minMinutes.toLocaleString()} 分鐘與「
                    {conflictPlan.conflictWith?.name}」重複，系統將自動為受影響階段順延加時
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingConflictCandidate(null)}
                className="p-1.5 rounded-lg text-amber-100 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div
                  className="w-11 h-11 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-xs"
                  style={{ backgroundColor: pendingConflictCandidate.themeColor }}
                >
                  {getAnimatedGifIcon(pendingConflictCandidate.icon, 'w-full h-full')}
                </div>
                <div className="text-xs">
                  <div className="font-bold text-[#2C221E]">
                    本次儲存階段：{pendingConflictCandidate.name}
                  </div>
                  <div className="text-amber-900 font-semibold mt-0.5">
                    設定門檻：滿{' '}
                    <span className="font-mono font-bold">
                      {pendingConflictCandidate.minMinutes.toLocaleString()} 分鐘
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-[#FAF4E8] p-3.5 rounded-xl border border-[#E5D7C0] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#5C3A1B]">
                    衝突階段自動順延間距（分鐘）：
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={conflictShiftStep}
                      onChange={(e) => setConflictShiftStep(e.target.value)}
                      className="w-24 px-2.5 py-1 rounded-lg border border-[#C8B598] bg-white text-xs font-mono font-bold focus:outline-none focus:border-[#8B5A2B]"
                    />
                    <span className="text-xs text-[#6E5D4F] font-semibold">分鐘</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {CONFLICT_STEP_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setConflictShiftStep(String(p))}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border cursor-pointer ${
                        Number(conflictShiftStep) === p
                          ? 'bg-[#8B5A2B] text-white border-[#8B5A2B]'
                          : 'bg-white text-[#6E5D4F] border-[#D8C7AE] hover:bg-[#EFE2CC]'
                      }`}
                    >
                      +{p}分
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-[#E5D7C0] bg-white overflow-hidden">
                <div className="px-3.5 py-2 bg-[#FAF4E8] border-b border-[#E5D7C0] text-xs font-bold text-[#3A271C]">
                  確認後將自動順延以下 {conflictPlan.affected.length} 個受影響階段：
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-[#F1E8D8]">
                  {conflictPlan.affected.map(({ stage, oldMinutes, newMinutes, delta }) => (
                    <div
                      key={stage.id}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-7 h-7 rounded-lg p-0.5 flex items-center justify-center shrink-0"
                          style={{ backgroundColor: stage.themeColor }}
                        >
                          {getAnimatedGifIcon(stage.icon, 'w-full h-full')}
                        </div>
                        <span className="font-bold text-[#2C221E] truncate">
                          {stage.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono shrink-0">
                        <span className="text-[#8B735B] line-through">
                          {oldMinutes.toLocaleString()} 分
                        </span>
                        <ArrowRight className="w-3 h-3 text-amber-600" />
                        <span className="font-bold text-emerald-700">
                          {newMinutes.toLocaleString()} 分
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                          +{delta.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 bg-[#FAF4E8] border-t border-[#E5D7C0] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConflictCandidate(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-[#F5EBD8] border border-[#D4C2A8] text-xs font-semibold text-[#5C3A1B] cursor-pointer"
              >
                取消，返回修改
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmConflictCascade}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>確認自動順延並儲存</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 刪除確認 Modal */}
      {pendingDeleteStage && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-2xl border border-[#DEC8B0] shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-xl p-1 flex items-center justify-center shrink-0 shadow-sm"
                style={{ backgroundColor: pendingDeleteStage.themeColor }}
              >
                {getAnimatedGifIcon(pendingDeleteStage.icon, 'w-full h-full')}
              </div>
              <div>
                <h4 className="text-base font-bold text-[#2C221E]">確認刪除此成長階段？</h4>
                <p className="text-xs text-[#6E5D4F] mt-0.5">
                  階段「{pendingDeleteStage.name}」（門檻{' '}
                  {pendingDeleteStage.minMinutes.toLocaleString()} 分鐘）刪除後，系統將自動依剩餘階段重新計算各帳號等級。
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EFE6D5]">
              <button
                type="button"
                onClick={() => setPendingDeleteStage(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-[#FAF4E8] border border-[#D4C2A8] text-xs font-semibold text-[#5C3A1B] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-60"
              >
                確認刪除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
