import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AppUser, GrowthStage, PlayLogRecord } from '../types';
import { GROWTH_TIER_RANGES } from '../constants/defaultGrowthStages';
import {
  DEFAULT_GROWTH_STAGES,
  deleteGrowthStage,
  formatListeningDurationZh,
  loadGrowthStages,
  resetDefaultGrowthStages,
  resolveGrowthProgress,
  saveGrowthStage,
} from '../services/growthStageService';
import { getUserTotalPlayedSeconds, loadPlayLogs } from '../services/playStatsService';
import {
  CategoryGifIconPicker,
  CategoryThemeColorPicker,
  getAnimatedGifIcon,
} from './DashboardView';

interface GrowthStagesSettingsPanelProps {
  users: AppUser[];
}

const MINUTE_PRESETS = [0, 10, 30, 60, 100, 300, 500, 1000, 3000, 10000];

export const GrowthStagesSettingsPanel: React.FC<GrowthStagesSettingsPanelProps> = ({
  users,
}) => {
  const [stages, setStages] = useState<GrowthStage[]>(DEFAULT_GROWTH_STAGES);
  const [playLogs, setPlayLogs] = useState<PlayLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // 100 階段快速分區、搜尋與分頁狀態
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

  // 刪除與重置確認狀態
  const [pendingDeleteStage, setPendingDeleteStage] = useState<GrowthStage | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);

  const fetchAll = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [loadedStages, loadedLogs] = await Promise.all([
        loadGrowthStages(),
        loadPlayLogs(),
      ]);
      setStages(loadedStages);
      setPlayLogs(loadedLogs);
    } catch (err: any) {
      setErrorMsg(err?.message || '載入成長階段設定失敗');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTierId, stageSearch, pageSize]);

  const indexedStages = useMemo(
    () => stages.map((stage, idx) => ({ stage, idx, lv: idx + 1 })),
    [stages]
  );

  const filteredIndexedStages = useMemo(() => {
    const tier = GROWTH_TIER_RANGES.find((t) => t.id === activeTierId);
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
        String(lv) === q ||
        String(stage.minMinutes).includes(q)
      );
    });
  }, [indexedStages, activeTierId, stageSearch]);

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

  const openAddForm = () => {
    const maxMin = stages.reduce((acc, s) => Math.max(acc, s.minMinutes), 0);
    const suggestedMin = maxMin === 0 ? 100 : maxMin + 100;
    setEditingStageId(null);
    setStageName('');
    setMinMinutes(String(suggestedMin));
    setIcon('Sparkles');
    setThemeColor('#8B5A2B');
    setDescription(`累計聆聽滿 ${suggestedMin.toLocaleString()} 分鐘即可進化到此階段！`);
    setErrorMsg('');
    setSuccessMsg('');
    setIsFormOpen(true);
  };

  const openEditForm = (stage: GrowthStage) => {
    setEditingStageId(stage.id);
    setStageName(stage.name);
    setMinMinutes(String(stage.minMinutes));
    setIcon(stage.icon);
    setThemeColor(stage.themeColor || '#2E7D32');
    setDescription(stage.description || '');
    setErrorMsg('');
    setSuccessMsg('');
    setIsFormOpen(true);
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
      setErrorMsg('請填寫成長階段名稱（例如：書閣小貓、智慧貓頭鷹）。');
      return;
    }
    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 1000000) {
      setErrorMsg('達標播放時數請輸入 0 至 1,000,000 之間的整數分鐘數。');
      return;
    }

    const duplicateMin = stages.find(
      (s) => s.minMinutes === parsedMinutes && s.id !== editingStageId
    );
    if (duplicateMin) {
      setErrorMsg(
        `已有階段「${duplicateMin.name}」使用 ${parsedMinutes.toLocaleString()} 分鐘作為門檻，請設定不同的分鐘數以便系統明確判斷升級階段。`
      );
      return;
    }

    setSaving(true);
    try {
      const existing = editingStageId
        ? stages.find((s) => s.id === editingStageId)
        : null;
      const now = new Date().toISOString();
      const targetStage: GrowthStage = {
        id: existing
          ? existing.id
          : `stage_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        minMinutes: parsedMinutes,
        icon: icon || 'Sprout',
        themeColor: themeColor || '#2E7D32',
        description: description.trim(),
        order: existing ? existing.order : stages.length + 1,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const next = await saveGrowthStage(targetStage);
      setStages(next);
      setIsFormOpen(false);
      setEditingStageId(null);
      setSuccessMsg(
        existing
          ? `✅ 已更新成長階段「${cleanName}」（門檻 ${parsedMinutes.toLocaleString()} 分鐘），並即時同步至左下角 2D 動態夥伴！`
          : `✅ 已新增成長階段「${cleanName}」（門檻 ${parsedMinutes.toLocaleString()} 分鐘），並同步至雲端資料庫！`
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
      const next = await deleteGrowthStage(target.id);
      setStages(next);
      setPendingDeleteStage(null);
      setSuccessMsg(`🗑️ 已刪除成長階段「${target.name}」。`);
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
      const next = await resetDefaultGrowthStages();
      setStages(next);
      setIsFormOpen(false);
      setEditingStageId(null);
      setActiveTierId('all');
      setStageSearch('');
      setCurrentPage(1);
      setSuccessMsg('✅ 已恢復系統預設的 100 個聽讀成長階段，並批次同步至雲端！');
    } catch (err: any) {
      setErrorMsg(err?.message || '恢復預設成長階段失敗');
    } finally {
      setSaving(false);
    }
  };

  // 計算各註冊帳號目前的成長進度
  const userProgressList = useMemo(() => {
    return users
      .map((u) => {
        const totalSeconds = getUserTotalPlayedSeconds(playLogs, u.id, u.username);
        const progress = resolveGrowthProgress(totalSeconds, stages);
        return { user: u, progress };
      })
      .sort((a, b) => b.progress.totalSeconds - a.progress.totalSeconds);
  }, [users, playLogs, stages]);

  const previewMinutes = Math.max(0, Math.round(Number(minMinutes) || 0));

  return (
    <div className="space-y-6">
      {/* 主設定面板 */}
      <div className="bg-[#FFFDF9] border border-[#DEC8B0] rounded-2xl shadow-md overflow-hidden">
        {/* 標頭列 */}
        <div className="px-6 py-4 bg-[#FAF4E8] border-b border-[#E5D9C5] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-700/15 flex items-center justify-center border border-emerald-700/30 shrink-0 p-1">
              {getAnimatedGifIcon('Sprout', 'w-full h-full')}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold font-serif-tc text-[#2C221E]">
                  成長階段設定（左下角 2D 動態夥伴）
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-[#8B5A2B] text-[#FFFDF9]">
                  共 {stages.length} 階
                </span>
              </div>
              <p className="text-xs text-[#6E5D4F] mt-0.5">
                內建完整 100 階段聽讀成長路線，可自由編輯各階段的達標播放分鐘數與 500 款 2D 動態圖案（例如滿 100 分鐘進化至下一階段）
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#F5EBD8] text-[#6E4D2F] border border-[#D4C2A8] text-xs font-semibold transition cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>恢復預設 100 階段</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-xs">
                <span className="font-semibold text-amber-900">確定重置為預設 100 階？</span>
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

          {/* 視覺化成長進化路線預覽列（搭配十大篇快速分區切換） */}
          <div className="rounded-2xl bg-gradient-to-br from-[#FAF3E6] to-[#F3E7D2] border border-[#E2D1B7] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#8B5A2B]" />
                <span className="text-xs sm:text-sm font-bold text-[#3A271C]">
                  成長進化路線總覽（目前顯示 {filteredIndexedStages.length} / {stages.length} 個階段，自動依分鐘數排序）
                </span>
              </div>
              <span className="text-[11px] text-[#7D6652]">
                點擊任一階段卡片即可快速編輯門檻與 2D 動圖
              </span>
            </div>

            {/* 10 大成長篇章快速切換按鈕列 */}
            <div className="flex flex-wrap gap-1.5">
              {GROWTH_TIER_RANGES.map((tier) => {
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
                <span>載入 100 階成長設定中...</span>
              </div>
            ) : filteredIndexedStages.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#8B735B]">
                目前篩選條件下沒有符合的成長階段
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-2">
                {filteredIndexedStages.map(({ stage, lv }, listIdx) => (
                  <React.Fragment key={stage.id}>
                    <button
                      type="button"
                      onClick={() => openEditForm(stage)}
                      className="shrink-0 flex flex-col items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/90 hover:bg-white border border-[#E0CEB4] hover:border-[#8B5A2B] shadow-xs hover:shadow-md transition cursor-pointer min-w-[112px]"
                      title={`點擊編輯 Lv.${lv} ${stage.name}`}
                    >
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-[#261A13] text-[#F6D38B]">
                        Lv.{lv}
                      </span>
                      <div
                        className="w-12 h-12 rounded-xl p-1 flex items-center justify-center shadow-sm ring-1 ring-black/10"
                        style={{ backgroundColor: stage.themeColor }}
                      >
                        {getAnimatedGifIcon(stage.icon, 'w-full h-full')}
                      </div>
                      <span className="text-xs font-bold text-[#2C221E] text-center truncate max-w-[100px]">
                        {stage.name}
                      </span>
                      <span className="text-[10px] font-mono font-semibold text-[#8B5A2B] bg-[#FAF1E2] px-2 py-0.5 rounded-md border border-[#E6D4B8]">
                        {stage.minMinutes === 0
                          ? '0 分鐘起'
                          : `滿 ${stage.minMinutes.toLocaleString()} 分`}
                      </span>
                    </button>
                    {listIdx < filteredIndexedStages.length - 1 && (
                      <ArrowRight className="w-4 h-4 text-[#B09270] shrink-0" />
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>

          {/* 新增 / 編輯成長階段表單 */}
          {isFormOpen && (
            <form
              onSubmit={handleSaveStage}
              className="rounded-2xl bg-[#FAF6EE] border-2 border-[#C8A882] p-5 space-y-5 shadow-md"
            >
              <div className="flex items-center justify-between border-b border-[#E5D6BC] pb-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#8B5A2B]" />
                  <h4 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E]">
                    {editingStageId ? '編輯成長階段設定' : '新增成長階段'}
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
                        placeholder="例如：書閣小貓、智慧貓頭鷹"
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
                      placeholder="例如：累計聆聽滿 100 分鐘！悠然漫步於有聲書閣的忠實書友。"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#C8B598] bg-white text-xs sm:text-sm focus:outline-none focus:border-[#8B5A2B]"
                    />
                  </div>

                  {/* 500 款 2D GIF 動圖選擇器 */}
                  <div className="bg-white rounded-xl p-3.5 border border-[#E2D3BC]">
                    <CategoryGifIconPicker
                      value={icon}
                      onChange={setIcon}
                      themeColor={themeColor}
                      label="選擇此階段專屬的 2D 動態圖案（共 500 款 12 幀循環動圖）"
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
                      💡 提示：當登入帳號的累計播放時間達到{' '}
                      <strong className="text-[#F6D38B]">
                        {previewMinutes.toLocaleString()} 分鐘
                      </strong>{' '}
                      時，畫面左下角就會自動切換成這個 2D 動態圖案並跳出升級慶祝提示！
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
                    placeholder="搜尋名稱、Lv.50、圖示或分鐘數..."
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
                      {/* 左側代表色條 */}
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

      {/* 各帳號目前成長進度總覽 */}
      <div className="bg-[#FFFDF9] border border-[#DEC8B0] rounded-2xl shadow-md overflow-hidden">
        <div className="px-6 py-4 bg-[#FAF4E8] border-b border-[#E5D9C5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600/15 flex items-center justify-center border border-amber-600/30 shrink-0 p-1">
              {getAnimatedGifIcon('Trophy', 'w-full h-full')}
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold font-serif-tc text-[#2C221E] flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#8B5A2B]" />
                <span>各帳號目前成長階段一覽</span>
              </h3>
              <p className="text-xs text-[#6E5D4F]">
                依據系統播放紀錄即時彙整每個帳號的累計聆聽時數與目前所處成長階段
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white border border-[#DFCEB4] text-xs font-bold text-[#6E5D4F]">
            共 {userProgressList.length} 個帳號
          </span>
        </div>

        <div className="p-5">
          {userProgressList.length === 0 ? (
            <p className="text-center text-xs text-[#8B735B] py-6">尚無註冊帳號資料</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {userProgressList.map(({ user, progress }) => (
                <div
                  key={user.id}
                  className="flex items-center gap-3 p-3.5 rounded-xl bg-[#FAF7F0] border border-[#E5D8C3]"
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
                        {user.displayName}
                      </span>
                      <span className="text-[10px] font-mono text-[#8B735B]">
                        (@{user.username})
                      </span>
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
