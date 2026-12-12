import React, { useEffect, useState } from 'react';
import {
  Library,
  LayoutDashboard,
  Radio,
  FolderKanban,
  Tags,
  Settings,
  Github,
  Database,
  HardDrive,
  Users,
  LogOut,
  Shield,
  User as UserIcon,
  Compass,
  LayoutTemplate,
  ArrowUp,
  Loader2,
  Lock,
  X,
} from 'lucide-react';
import { AudioItem, Category, CurrentUser, LoginScreenConfig } from './types';
import {
  AUDIO_ITEM_MIME_REPAIRED_EVENT,
  deleteCategoryItem,
  getLocalLoginScreenConfig,
  isGoogleDriveConfigured,
  loadLibraryData,
  loadLoginScreenConfig,
  removeAudioItem,
  saveAudioItem,
  saveCategoryItem,
} from './services/storageService';
import {
  getCurrentSessionUser,
  loadSystemUsers,
  logout,
  GUEST_USER,
  loginAsGuest,
  recordLoginLog,
} from './services/authService';
import { LoginView } from './components/LoginView';
import { SystemManagementView, SystemSubTab } from './components/SystemManagementView';
import { DashboardView } from './components/DashboardView';
import { ScreeningRoomView } from './components/ScreeningRoomView';
import { AudioLibraryView } from './components/AudioLibraryView';
import { CatalogManagementView } from './components/CatalogManagementView';
import { CloudSettingsModal } from './components/CloudSettingsModal';

type NavTab = 'dashboard' | 'screening' | 'library' | 'catalog' | 'system';

/**
 * 全系統通用「回到頂部」浮動功能按鈕：
 * 當頁面垂直滾動超過 250px 時自動淡入顯示，
 * 點擊後以平滑動畫 (behavior: 'smooth') 滾動回頁面頂端。
 */
const ScrollToTopButton: React.FC = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 250) {
        setIsVisible(true);
      } else {
        setIsVisible(false);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleScrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      aria-label="回到頂部"
      title="回到頂部"
      className={`fixed z-40 p-3 sm:p-3.5 rounded-full bg-[#3A2518]/90 hover:bg-[#5C3A1B] text-[#FAF5EC] border-2 border-[#D4A373]/60 shadow-2xl backdrop-blur-sm cursor-pointer transition-all duration-300 hover:scale-110 active:scale-95 group focus:outline-none focus:ring-2 focus:ring-amber-400 ${
        isVisible
          ? 'opacity-100 translate-y-0 pointer-events-auto'
          : 'opacity-0 translate-y-6 pointer-events-none'
      } bottom-20 sm:bottom-8 right-5 sm:right-8`}
    >
      <ArrowUp className="w-5 h-5 sm:w-5.5 sm:h-5.5 text-amber-200 group-hover:-translate-y-1 transition-transform stroke-[2.5]" />
      <span className="sr-only">回到頂部</span>
    </button>
  );
};

export function App() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(() => getCurrentSessionUser());
  const [sharedRestrictedNotice, setSharedRestrictedNotice] = useState<string | null>(null);

  // 初次載入若有帶 audioId 且尚未登入，先進行驗證以確認該分類是否開放訪客瀏覽
  const [isVerifyingShareAccess, setIsVerifyingShareAccess] = useState<boolean>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      return Boolean(urlParams.get('audioId') && !getCurrentSessionUser());
    } catch {
      return false;
    }
  });

  const [loginScreenConfig, setLoginScreenConfig] = useState<LoginScreenConfig>(() =>
    getLocalLoginScreenConfig()
  );

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const tabFromUrl = urlParams.get('tab');
      if (tabFromUrl === 'screening' || tabFromUrl === 'dashboard') {
        return tabFromUrl;
      }
    } catch {
      // ignore
    }
    return 'dashboard';
  });
  const [systemInitialSubTab, setSystemInitialSubTab] = useState<SystemSubTab>('accounts');
  const [categories, setCategories] = useState<Category[]>([]);
  const [audioItems, setAudioItems] = useState<AudioItem[]>([]);
  const [dataSource, setDataSource] = useState<'firebase' | 'local'>('local');
  const [driveConnected, setDriveConnected] = useState<boolean>(false);

  const isGuest = currentUser?.role === 'guest' || currentUser?.isGuest === true;
  const isAdmin = currentUser?.role === 'admin';

  // 放映室目前選取播放的語音檔與分類篩選
  const [activeAudioForPlayback, setActiveAudioForPlayback] = useState<AudioItem | null>(null);
  const [screeningCategoryFilter, setScreeningCategoryFilter] = useState<string>('all');
  // 放映室「搜尋館藏語音」重置計數器（直接點選放映室或由新書上架播放時保持未輸入查詢狀態）
  const [screeningSearchResetNonce, setScreeningSearchResetNonce] = useState<number>(0);
  // 放映室啟動隨機播放時帶入的自訂播放佇列與自動播放標記
  const [screeningInitialPlaylistIds, setScreeningInitialPlaylistIds] = useState<string[]>([]);
  const [screeningInitialAutoPlay, setScreeningInitialAutoPlay] = useState<boolean>(false);

  const handleStartShufflePlayback = (items: AudioItem[], categoryId?: string) => {
    if (!items || items.length === 0) return;
    const shuffled = [...items].sort(() => Math.random() - 0.5);
    setActiveAudioForPlayback(shuffled[0]);
    setScreeningInitialPlaylistIds(shuffled.map((i) => i.id));
    setScreeningInitialAutoPlay(true);
    setScreeningCategoryFilter(categoryId || 'all');
    if (!categoryId || categoryId === 'all') {
      setScreeningSearchResetNonce((n) => n + 1);
    }
    setActiveTab('screening');
  };

  // 手動選取多筆語音檔後，依選取順序當作播放清單一併到放映室播放
  const handleStartPlaylistPlayback = (items: AudioItem[], categoryId?: string) => {
    if (!items || items.length === 0) return;
    setActiveAudioForPlayback(items[0]);
    setScreeningInitialPlaylistIds(items.map((i) => i.id));
    setScreeningInitialAutoPlay(true);
    setScreeningCategoryFilter(categoryId || 'all');
    if (!categoryId || categoryId === 'all') {
      setScreeningSearchResetNonce((n) => n + 1);
    }
    setActiveTab('screening');
  };

  // 語音檔案庫目前選取編輯的語音檔與預設上傳分類
  const [editingAudioItem, setEditingAudioItem] = useState<AudioItem | null>(null);
  const [defaultUploadCategoryId, setDefaultUploadCategoryId] = useState<string | undefined>(
    undefined
  );

  // 雲端設定 Modal
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);

  const reloadAllData = async () => {
    const res = await loadLibraryData();
    setCategories(res.categories);
    setAudioItems(res.audioItems);
    setDataSource(res.source);
    setDriveConnected(isGoogleDriveConfigured());
    loadLoginScreenConfig()
      .then((cfg) => setLoginScreenConfig(cfg))
      .catch(() => {});
    loadSystemUsers()
      .then(() => {
        const latest = getCurrentSessionUser();
        if (latest) setCurrentUser(latest);
      })
      .catch(() => {});

    // 支援跨裝置投放 / 連結分享時直接定位至指定語音作品
    const urlParams = new URLSearchParams(window.location.search);
    const audioIdFromUrl = urlParams.get('audioId');
    if (audioIdFromUrl) {
      const target = res.audioItems.find((i) => i.id === audioIdFromUrl);
      const targetCat = target ? res.categories.find((c) => c.id === target.categoryId) : null;
      const isCatAllowed = Boolean(targetCat?.allowGuest);
      const isItemAllowed = target ? target.allowGuest !== false : false;
      const isAllowedForGuest = isCatAllowed && isItemAllowed;

      if (target && isAllowedForGuest) {
        // 該作品與所屬分類皆已開啟「開放訪客瀏覽」：若尚未登入，自動為其以訪客登入，直接觀看放映
        if (!getCurrentSessionUser()) {
          const guest = loginAsGuest({
            isSharedLink: true,
            sharedAudioId: target.id,
            sharedAudioTitle: target.title,
            message: `透過分享連結進入觀看《${target.title}》（訪客模式）`,
          });
          setCurrentUser(guest);
        } else {
          // 若已有工作階段（訪客或已登入人員），檢查是否已記錄本次分享存取日誌，避免重複寫入
          const sessionLogKey = `logged_share_access_${target.id}`;
          if (!sessionStorage.getItem(sessionLogKey)) {
            sessionStorage.setItem(sessionLogKey, '1');
            const sessionUser = getCurrentSessionUser();
            if (sessionUser) {
              recordLoginLog({
                userId: sessionUser.id,
                username: sessionUser.username,
                displayName: sessionUser.displayName,
                role: sessionUser.role,
                status: 'success',
                isSharedLink: true,
                sharedAudioId: target.id,
                sharedAudioTitle: target.title,
                message: `透過分享連結進入觀看《${target.title}》`,
              }).catch(() => {});
            }
          }
        }
        setActiveAudioForPlayback(target);
        setActiveTab('screening');
        setScreeningInitialAutoPlay(true);
        setSharedRestrictedNotice(null);
        setIsVerifyingShareAccess(false);
        return;
      } else if (target && !isAllowedForGuest) {
        // 該作品本身或所屬分類「未開放訪客瀏覽」！嚴格禁止訪客直接存取
        const restrictionTargetLabel = !isCatAllowed
          ? `所屬分類「${targetCat?.name || '未指定'}」未開放訪客瀏覽`
          : '已設定為未開放訪客瀏覽';
        const sessionUser = getCurrentSessionUser();
        if (!sessionUser) {
          // 未登入者：維持未登入狀態，顯示登入驗證畫面要求登入授權人員帳號
          setSharedRestrictedNotice(
            `您透過分享連結存取的作品《${target.title}》${restrictionTargetLabel}，請先登入具備權限之人員帳號後觀看放映。`
          );
        } else if (sessionUser.isGuest) {
          // 目前為訪客身分：提示未開放訪客瀏覽
          setSharedRestrictedNotice(
            `此語音作品《${target.title}》${restrictionTargetLabel}，請登出訪客並使用授權人員帳號登入。`
          );
        } else {
          // 已登入的人員/管理員：擁有存取權限，正常播放
          const sessionLogKey = `logged_share_access_${target.id}`;
          if (!sessionStorage.getItem(sessionLogKey)) {
            sessionStorage.setItem(sessionLogKey, '1');
            recordLoginLog({
              userId: sessionUser.id,
              username: sessionUser.username,
              displayName: sessionUser.displayName,
              role: sessionUser.role,
              status: 'success',
              isSharedLink: true,
              sharedAudioId: target.id,
              sharedAudioTitle: target.title,
              message: `透過分享連結進入觀看《${target.title}》`,
            }).catch(() => {});
          }
          setActiveAudioForPlayback(target);
          setActiveTab('screening');
          setScreeningInitialAutoPlay(true);
          setSharedRestrictedNotice(null);
        }
        setIsVerifyingShareAccess(false);
        return;
      }
    }

    setIsVerifyingShareAccess(false);

    if (!activeAudioForPlayback && res.audioItems.length > 0) {
      setActiveAudioForPlayback(res.audioItems[0]);
    }
  };

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const tabFromUrl = urlParams.get('tab');
    if (urlParams.get('autoplay') === '1' || urlParams.get('shared') === '1') {
      setScreeningInitialAutoPlay(true);
    }
    if (!urlParams.has('audioId')) {
      if (
        tabFromUrl === 'screening' ||
        tabFromUrl === 'dashboard' ||
        (!isGuest && (tabFromUrl === 'library' || tabFromUrl === 'catalog')) ||
        (isAdmin && tabFromUrl === 'system')
      ) {
        setActiveTab(tabFromUrl as any);
      }
    }
    reloadAllData();
  }, []);

  // 當背景自癒檢查發現先前重新上傳替換語音檔之 mimeType 與實際上傳之 audioChunks 不一致並完成修正時，即時更新前端語音清單
  useEffect(() => {
    const handleMimeRepaired = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; mimeType: string }>).detail;
      if (!detail || !detail.id || !detail.mimeType) return;
      setAudioItems((prev) =>
        prev.map((a) =>
          a.id === detail.id ? { ...a, mimeType: detail.mimeType } : a
        )
      );
      setActiveAudioForPlayback((prev) =>
        prev && prev.id === detail.id ? { ...prev, mimeType: detail.mimeType } : prev
      );
    };
    window.addEventListener(AUDIO_ITEM_MIME_REPAIRED_EVENT, handleMimeRepaired);
    return () => window.removeEventListener(AUDIO_ITEM_MIME_REPAIRED_EVENT, handleMimeRepaired);
  }, []);

  // 訪客與權限模式保護：若處於訪客模式且目前頁籤為上傳或管理，或非管理員進入系統管理，自動導回總覽
  useEffect(() => {
    if (isGuest && (activeTab === 'library' || activeTab === 'catalog' || activeTab === 'system')) {
      setActiveTab('dashboard');
    } else if (!isAdmin && activeTab === 'system') {
      setActiveTab('dashboard');
    }
  }, [isGuest, isAdmin, activeTab]);

  // 依「是否開啟訪客瀏覽 (allowGuest)」嚴格過濾訪客可見的館藏分類與語音檔
  const visibleCategoriesForUser = React.useMemo(
    () => (isGuest ? categories.filter((c) => Boolean(c.allowGuest)) : categories),
    [isGuest, categories]
  );

  const visibleAudioItemsForUser = React.useMemo(() => {
    if (!isGuest) return audioItems;
    const allowedCatIds = new Set(visibleCategoriesForUser.map((c) => c.id));
    return audioItems.filter((a) => allowedCatIds.has(a.categoryId) && a.allowGuest !== false);
  }, [isGuest, audioItems, visibleCategoriesForUser]);

  useEffect(() => {
    if (!isGuest) return;
    if (
      activeAudioForPlayback &&
      !visibleAudioItemsForUser.some((a) => a.id === activeAudioForPlayback.id)
    ) {
      setActiveAudioForPlayback(visibleAudioItemsForUser[0] || null);
    } else if (!activeAudioForPlayback && visibleAudioItemsForUser.length > 0) {
      setActiveAudioForPlayback(visibleAudioItemsForUser[0]);
    }
  }, [isGuest, visibleAudioItemsForUser, activeAudioForPlayback]);

  // 新增分類
  const handleAddCategory = async (
    newCatData: Omit<Category, 'id' | 'createdAt' | 'order'>
  ) => {
    const newCat: Category = {
      ...newCatData,
      id: `cat_${Date.now()}`,
      order: categories.length + 1,
      createdAt: new Date().toISOString(),
    };
    const nextCats = [...categories, newCat];
    setCategories(nextCats);
    await saveCategoryItem(newCat, nextCats);
  };

  // 修改館藏分類
  const handleUpdateCategory = async (updatedCat: Category) => {
    const nextCats = categories.map((c) => (c.id === updatedCat.id ? updatedCat : c));
    setCategories(nextCats);
    await saveCategoryItem(updatedCat, nextCats);
  };

  // 移動館藏分類排列順序
  const handleReorderCategories = async (nextCategories: Category[]) => {
    setCategories(nextCategories);
    await Promise.all(
      nextCategories.map((cat) => saveCategoryItem(cat, nextCategories))
    );
  };

  // 刪除館藏分類（並將該分類下的語音檔自動遷移至指定分類）
  const handleDeleteCategory = async (
    categoryId: string,
    migrateToCategoryId?: string
  ) => {
    const remainingCats = categories
      .filter((c) => c.id !== categoryId)
      .map((c, idx) => ({ ...c, order: idx + 1 }));
    setCategories(remainingCats);
    await deleteCategoryItem(categoryId, remainingCats);

    const fallbackCatId = migrateToCategoryId || remainingCats[0]?.id;
    if (fallbackCatId) {
      const affectedItems = audioItems.filter((a) => a.categoryId === categoryId);
      if (affectedItems.length > 0) {
        const nextItems = audioItems.map((a) =>
          a.categoryId === categoryId
            ? {
                ...a,
                categoryId: fallbackCatId,
                updatedAt: new Date().toISOString(),
              }
            : a
        );
        setAudioItems(nextItems);
        await Promise.all(
          nextItems
            .filter((a) => affectedItems.some((old) => old.id === a.id))
            .map((item) => saveAudioItem(item, nextItems))
        );
      }
    }
  };

  // 批次移動語音檔至指定館藏分類
  const handleBatchMoveAudioCategory = async (
    itemIds: string[],
    targetCategoryId: string
  ) => {
    const idSet = new Set(itemIds);
    const now = new Date().toISOString();
    const nextItems = audioItems.map((a) =>
      idSet.has(a.id)
        ? { ...a, categoryId: targetCategoryId, updatedAt: now }
        : a
    );
    setAudioItems(nextItems);
    const updatedList = nextItems.filter((a) => idSet.has(a.id));
    await Promise.all(updatedList.map((item) => saveAudioItem(item, nextItems)));
  };

  // 從所有語音檔中移除指定類別標籤
  const handleRemoveTagFromAllAudioItems = async (tagToRemove: string) => {
    const clean = tagToRemove.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const affectedIds = new Set<string>();
    const nextItems = audioItems.map((a) => {
      const currentTags = a.tags || [];
      if (currentTags.includes(clean)) {
        affectedIds.add(a.id);
        return {
          ...a,
          tags: currentTags.filter((t) => t !== clean),
          updatedAt: now,
        };
      }
      return a;
    });

    if (affectedIds.size > 0) {
      setAudioItems(nextItems);
      const updatedList = nextItems.filter((a) => affectedIds.has(a.id));
      await Promise.all(updatedList.map((item) => saveAudioItem(item, nextItems)));
    }
  };

  // 批次將所有語音檔中的指定類別標籤更名（若新名稱已存在則合併去重）
  const handleRenameTagInAllAudioItems = async (
    oldTagName: string,
    newTagName: string
  ): Promise<number> => {
    const cleanOld = oldTagName.trim();
    const cleanNew = newTagName.trim();
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return 0;
    const now = new Date().toISOString();
    const affectedIds = new Set<string>();
    const nextItems = audioItems.map((a) => {
      const currentTags = a.tags || [];
      if (currentTags.includes(cleanOld)) {
        affectedIds.add(a.id);
        const renamed = Array.from(
          new Set(currentTags.map((t) => (t === cleanOld ? cleanNew : t)))
        );
        return { ...a, tags: renamed, updatedAt: now };
      }
      return a;
    });
    if (affectedIds.size > 0) {
      setAudioItems(nextItems);
      if (activeAudioForPlayback && affectedIds.has(activeAudioForPlayback.id)) {
        const synced = nextItems.find((a) => a.id === activeAudioForPlayback.id);
        if (synced) setActiveAudioForPlayback(synced);
      }
      const updatedList = nextItems.filter((a) => affectedIds.has(a.id));
      await Promise.all(updatedList.map((item) => saveAudioItem(item, nextItems)));
    }
    return affectedIds.size;
  };

  // 批次將所有指定舊主講人的語音檔同步更新為新主講人名稱
  const handleRenameSpeakerInAllAudioItems = async (
    oldSpeakerName: string,
    newSpeakerName: string
  ): Promise<number> => {
    const cleanOld = oldSpeakerName.trim();
    const cleanNew = newSpeakerName.trim();
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return 0;

    const now = new Date().toISOString();
    const updatedList: AudioItem[] = [];
    let latestAllItems: AudioItem[] = [];

    setAudioItems((prev) => {
      const nextItems = prev.map((a) => {
        if ((a.speaker || '').trim() === cleanOld) {
          const updated: AudioItem = {
            ...a,
            speaker: cleanNew,
            updatedAt: now,
          };
          updatedList.push(updated);
          return updated;
        }
        return a;
      });
      latestAllItems = nextItems;
      return nextItems;
    });

    if (activeAudioForPlayback && (activeAudioForPlayback.speaker || '').trim() === cleanOld) {
      setActiveAudioForPlayback({
        ...activeAudioForPlayback,
        speaker: cleanNew,
        updatedAt: now,
      });
    }

    if (updatedList.length > 0) {
      const allToPersist =
        latestAllItems.length > 0
          ? latestAllItems
          : audioItems.map((a) =>
              (a.speaker || '').trim() === cleanOld
                ? { ...a, speaker: cleanNew, updatedAt: now }
                : a
            );
      await Promise.all(updatedList.map((item) => saveAudioItem(item, allToPersist)));
    }
    return updatedList.length;
  };

  // 批次從所有語音檔中解除指定主講人
  const handleRemoveSpeakerFromAllAudioItems = async (
    speakerToRemove: string
  ): Promise<number> => {
    const cleanTarget = speakerToRemove.trim();
    if (!cleanTarget) return 0;

    const now = new Date().toISOString();
    const updatedList: AudioItem[] = [];
    let latestAllItems: AudioItem[] = [];

    setAudioItems((prev) => {
      const nextItems = prev.map((a) => {
        if ((a.speaker || '').trim() === cleanTarget) {
          const updated: AudioItem = {
            ...a,
            speaker: undefined,
            updatedAt: now,
          };
          updatedList.push(updated);
          return updated;
        }
        return a;
      });
      latestAllItems = nextItems;
      return nextItems;
    });

    if (activeAudioForPlayback && (activeAudioForPlayback.speaker || '').trim() === cleanTarget) {
      setActiveAudioForPlayback({
        ...activeAudioForPlayback,
        speaker: undefined,
        updatedAt: now,
      });
    }

    if (updatedList.length > 0) {
      const allToPersist =
        latestAllItems.length > 0
          ? latestAllItems
          : audioItems.map((a) =>
              (a.speaker || '').trim() === cleanTarget
                ? { ...a, speaker: undefined, updatedAt: now }
                : a
            );
      await Promise.all(updatedList.map((item) => saveAudioItem(item, allToPersist)));
    }
    return updatedList.length;
  };

  // 儲存（新增或更新）語音檔
  const handleSaveAudioItem = async (item: AudioItem) => {
    let computedNextItems: AudioItem[] = [];
    setAudioItems((prev) => {
      const exists = prev.some((a) => a.id === item.id);
      const nextItems = exists
        ? prev.map((a) => (a.id === item.id ? item : a))
        : [item, ...prev];
      computedNextItems = nextItems;
      return nextItems;
    });
    setActiveAudioForPlayback(item);
    const itemsToSave =
      computedNextItems.length > 0
        ? computedNextItems
        : audioItems.some((a) => a.id === item.id)
        ? audioItems.map((a) => (a.id === item.id ? item : a))
        : [item, ...audioItems];
    await saveAudioItem(item, itemsToSave);
  };

  // 刪除語音檔（同時刪除 Firebase 資料與 Google 雲端硬碟內的實體檔案）
  const handleDeleteAudioItem = async (itemId: string) => {
    const targetItem = audioItems.find((a) => a.id === itemId);
    const nextItems = audioItems.filter((a) => a.id !== itemId);
    setAudioItems(nextItems);
    if (activeAudioForPlayback?.id === itemId) {
      setActiveAudioForPlayback(nextItems[0] || null);
    }
    return await removeAudioItem(itemId, nextItems, targetItem);
  };

  // 驗證分享觀看權限中提示畫面（初次載入帶有 audioId 且尚未登入時）
  if (isVerifyingShareAccess) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F6F1E7] text-[#2C221E] p-4">
        <div className="parchment-card p-8 rounded-2xl shadow-xl max-w-sm w-full text-center space-y-4 border border-[#D5C5AE]">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-[#8B5A2B] mx-auto flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#8B5A2B]" />
          </div>
          <div>
            <h3 className="font-bold font-serif-tc text-lg text-[#2C221E]">聲書閣放映室</h3>
            <p className="text-xs text-[#7A6855] mt-1">正在確認分享作品與觀看權限...</p>
          </div>
        </div>
      </div>
    );
  }

  // 登入驗證防護：若尚未登入，顯示系統登入驗證畫面
  if (!currentUser) {
    return (
      <LoginView
        noticeMessage={sharedRestrictedNotice}
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          reloadAllData();
        }}
        onGuestLogin={() => {
          const guest = getCurrentSessionUser() || GUEST_USER;
          setCurrentUser(guest);
          setActiveTab('dashboard');
          reloadAllData();
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col text-[#2C221E]">
      {/* 頂部圖書館實木簷飾導覽列 */}
      <header className="sticky top-0 z-40 w-full library-header-wood text-[#FAF5EC]">
        <div className="w-full px-3 sm:px-5 lg:px-6 min-h-18 py-2.5 flex flex-wrap items-center justify-start gap-2.5 sm:gap-3.5">
          {/* 左側品牌藏書徽章（與所有上方功能按鈕相同文字大小） */}
          <div
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 cursor-pointer shrink-0 mr-1 group"
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F1D3A2] via-[#D4A373] to-[#8B5A2B] flex items-center justify-center text-[#241710] shadow-md ring-1 ring-[#F5DFC0]/60 group-hover:scale-105 transition-transform shrink-0">
              <Library className="w-5 h-5 stroke-[2.2]" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="font-bold font-serif-tc text-base sm:text-lg tracking-widest text-[#FAF5EC] whitespace-nowrap">
                聲書閣
              </span>
              <span className="hidden xl:block text-[10px] tracking-[0.2em] text-[#D4A373]/90 font-serif-tc">
                SOUNDBOOK PAVILION
              </span>
            </div>
          </div>

          {/* 主功能切換頁籤 (桌面版，靠左對齊，加大文字尺寸) */}
          <nav className="hidden lg:flex flex-wrap items-center gap-1.5 bg-[#180F0A]/90 p-1.5 rounded-xl border border-[#4A3427]/80 shadow-inner">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`px-3.5 py-2 rounded-lg font-bold font-serif-tc text-base sm:text-lg tracking-wide flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'dashboard'
                  ? 'bg-gradient-to-b from-[#E7BF8F] to-[#C8935A] text-[#23160F] shadow-sm ring-1 ring-[#F5DFC0]/60'
                  : 'text-[#E6D7C3] hover:bg-white/10'
              }`}
            >
              <LayoutDashboard className="w-5 h-5 shrink-0 stroke-[2.2]" />
              <span>館藏總覽</span>
            </button>

            <button
              onClick={() => {
                setScreeningCategoryFilter('all');
                setScreeningInitialPlaylistIds([]);
                setScreeningSearchResetNonce((n) => n + 1);
                setActiveTab('screening');
              }}
              className={`px-3.5 py-2 rounded-lg font-bold font-serif-tc text-base sm:text-lg tracking-wide flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                activeTab === 'screening'
                  ? 'bg-gradient-to-b from-[#E7BF8F] to-[#C8935A] text-[#23160F] shadow-sm ring-1 ring-[#F5DFC0]/60'
                  : 'text-[#E6D7C3] hover:bg-white/10'
              }`}
            >
              <Radio className="w-5 h-5 shrink-0 stroke-[2.2]" />
              <span>放映室</span>
            </button>

            {!isGuest && (
              <>
                <button
                  onClick={() => {
                    setEditingAudioItem(null);
                    setActiveTab('library');
                  }}
                  className={`px-3.5 py-2 rounded-lg font-bold font-serif-tc text-base sm:text-lg tracking-wide flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === 'library'
                      ? 'bg-gradient-to-b from-[#E7BF8F] to-[#C8935A] text-[#23160F] shadow-sm ring-1 ring-[#F5DFC0]/60'
                      : 'text-[#E6D7C3] hover:bg-white/10'
                  }`}
                >
                  <FolderKanban className="w-5 h-5 shrink-0 stroke-[2.2]" />
                  <span>語音檔案庫</span>
                </button>

                <button
                  onClick={() => setActiveTab('catalog')}
                  className={`px-3.5 py-2 rounded-lg font-bold font-serif-tc text-base sm:text-lg tracking-wide flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === 'catalog'
                      ? 'bg-gradient-to-b from-[#E7BF8F] to-[#C8935A] text-[#23160F] shadow-sm ring-1 ring-[#F5DFC0]/60'
                      : 'text-[#E6D7C3] hover:bg-white/10'
                  }`}
                >
                  <Tags className="w-5 h-5 shrink-0 stroke-[2.2]" />
                  <span>館藏資料管理</span>
                </button>
              </>
            )}
          </nav>

          {/* 系統管理、登入人員與登出按鈕（靠左對齊，系統管理位於登入人員左方） */}
          <div className="flex flex-wrap items-center justify-start gap-2 sm:gap-2.5">
            {/* 系統管理按鈕（位於登入人員的左方，限管理員） */}
            {isAdmin && (
              <button
                onClick={() => {
                  setSystemInitialSubTab('accounts');
                  setActiveTab('system');
                }}
                className={`px-3.5 py-2 rounded-xl border font-bold font-serif-tc text-base sm:text-lg flex items-center gap-2 transition cursor-pointer shadow-xs whitespace-nowrap ${
                  activeTab === 'system'
                    ? 'bg-[#D4A373] text-[#261A13] border-[#E6C594] shadow-sm'
                    : 'bg-amber-600/30 hover:bg-amber-600/40 border-amber-500/40 text-amber-200'
                }`}
                title="系統管理（帳號管理、系統登入畫面維護、雲端連線）"
              >
                <Shield
                  className={`w-5 h-5 shrink-0 ${
                    activeTab === 'system' ? 'text-[#261A13]' : 'text-amber-400'
                  }`}
                />
                <span>系統管理</span>
              </button>
            )}

            {/* 使用者身分徽章（登入人員） */}
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/40 border border-[#4A3427] text-base sm:text-lg font-serif-tc whitespace-nowrap">
              {isAdmin ? (
                <>
                  <Shield className="w-5 h-5 text-amber-400 shrink-0" />
                  <span className="text-amber-200 font-bold truncate max-w-[180px]">
                    {currentUser.displayName || currentUser.username}
                  </span>
                </>
              ) : isGuest ? (
                <>
                  <Compass className="w-5 h-5 text-amber-300 shrink-0" />
                  <span className="text-[#E6D7C3] font-bold">訪客模式</span>
                </>
              ) : (
                <>
                  <UserIcon className="w-5 h-5 text-stone-300 shrink-0" />
                  <span className="text-[#E6D7C3] font-bold truncate max-w-[180px]">
                    {currentUser.displayName || currentUser.username}
                  </span>
                </>
              )}
            </div>

            {/* 登出按鈕 */}
            <button
              onClick={() => {
                logout();
                setCurrentUser(null);
              }}
              className="px-3.5 py-2 rounded-xl bg-red-950/40 hover:bg-red-900/60 border border-red-800/40 text-base sm:text-lg font-bold font-serif-tc text-red-200 flex items-center gap-2 transition cursor-pointer whitespace-nowrap"
              title="登出系統"
            >
              <LogOut className="w-5 h-5 text-red-400 shrink-0" />
              <span>登出</span>
            </button>
          </div>
        </div>
      </header>

      {/* 平板與手機版頂部次導覽列 */}
      <div className="lg:hidden bg-[#332219] text-[#FAF5EC] px-2 sm:px-3 py-2 flex items-center justify-around gap-1.5 border-b border-[#4A3427]">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`flex-1 py-2 px-1 rounded-lg text-sm sm:text-base font-bold font-serif-tc tracking-wider flex items-center justify-center gap-1.5 transition ${
            activeTab === 'dashboard' ? 'bg-[#D4A373] text-[#261A13]' : 'text-[#E6D7C3]'
          }`}
        >
          <LayoutDashboard className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
          <span>總覽</span>
        </button>
        <button
          onClick={() => {
            setScreeningCategoryFilter('all');
            setScreeningInitialPlaylistIds([]);
            setScreeningSearchResetNonce((n) => n + 1);
            setActiveTab('screening');
          }}
          className={`flex-1 py-2 px-1 rounded-lg text-sm sm:text-base font-bold font-serif-tc tracking-wider flex items-center justify-center gap-1.5 transition ${
            activeTab === 'screening' ? 'bg-[#D4A373] text-[#261A13]' : 'text-[#E6D7C3]'
          }`}
        >
          <Radio className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
          <span>放映室</span>
        </button>
        {!isGuest && (
          <>
            <button
              onClick={() => {
                setEditingAudioItem(null);
                setActiveTab('library');
              }}
              className={`flex-1 py-2 px-1 rounded-lg text-sm sm:text-base font-bold font-serif-tc tracking-wider flex items-center justify-center gap-1.5 transition ${
                activeTab === 'library' ? 'bg-[#D4A373] text-[#261A13]' : 'text-[#E6D7C3]'
              }`}
            >
              <FolderKanban className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
              <span>語音檔案庫</span>
            </button>
            <button
              onClick={() => setActiveTab('catalog')}
              className={`flex-1 py-2 px-1 rounded-lg text-sm sm:text-base font-bold font-serif-tc tracking-wider flex items-center justify-center gap-1.5 transition ${
                activeTab === 'catalog' ? 'bg-[#D4A373] text-[#261A13]' : 'text-[#E6D7C3]'
              }`}
            >
              <Tags className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
              <span>館藏管理</span>
            </button>
            {isAdmin && (
              <button
                onClick={() => setActiveTab('system')}
                className={`flex-1 py-2 px-1 rounded-lg text-sm sm:text-base font-bold font-serif-tc tracking-wider flex items-center justify-center gap-1.5 transition ${
                  activeTab === 'system' ? 'bg-[#D4A373] text-[#261A13]' : 'text-[#E6D7C3]'
                }`}
              >
                <Shield className="w-4.5 h-4.5 shrink-0 stroke-[2.2]" />
                <span>系統管理</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* 主內容區 */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {/* 訪客存取未開放作品之權限提示橫幅 */}
        {sharedRestrictedNotice && isGuest && (
          <div className="mb-6 p-4 rounded-2xl bg-[#3E2C22] text-[#FAF5EC] border-2 border-amber-400/50 shadow-xl flex items-start justify-between gap-3 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-start gap-2.5">
              <Lock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-bold text-amber-200">館藏權限提醒</p>
                <p className="text-white/85 leading-relaxed">{sharedRestrictedNotice}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSharedRestrictedNotice(null)}
              className="p-1 rounded hover:bg-white/10 text-white/60 hover:text-white cursor-pointer"
              title="關閉"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {activeTab === 'dashboard' && (
          <DashboardView
            categories={visibleCategoriesForUser}
            audioItems={visibleAudioItemsForUser}
            dataSource={dataSource}
            driveConnected={driveConnected}
            isGuest={isGuest}
            onSelectForPlayback={(item) => {
              setActiveAudioForPlayback(item);
              setScreeningInitialPlaylistIds([]);
              setScreeningInitialAutoPlay(true);
              setScreeningCategoryFilter('all');
              setScreeningSearchResetNonce((n) => n + 1);
              setActiveTab('screening');
            }}
            onSelectForEdit={(item) => {
              setEditingAudioItem(item);
              setActiveTab('library');
            }}
            onNavigateToUpload={(catId) => {
              setDefaultUploadCategoryId(catId);
              setEditingAudioItem(null);
              setActiveTab('library');
            }}
            onNavigateToScreeningCategory={(catId) => {
              setScreeningCategoryFilter(catId);
              const firstInCat = visibleAudioItemsForUser.find((a) => a.categoryId === catId);
              if (firstInCat) setActiveAudioForPlayback(firstInCat);
              setActiveTab('screening');
            }}
            onStartShufflePlayback={handleStartShufflePlayback}
            onStartPlaylistPlayback={handleStartPlaylistPlayback}
            onAddCategory={handleAddCategory}
            onOpenCloudSettings={() => {
              if (isAdmin) {
                setSystemInitialSubTab('cloud');
                setActiveTab('system');
              } else {
                setIsCloudModalOpen(true);
              }
            }}
          />
        )}

        {activeTab === 'screening' && (
          <ScreeningRoomView
            categories={visibleCategoriesForUser}
            audioItems={visibleAudioItemsForUser}
            activeAudio={activeAudioForPlayback}
            initialCategoryFilter={screeningCategoryFilter}
            resetSearchNonce={screeningSearchResetNonce}
            initialPlaylistIds={screeningInitialPlaylistIds}
            initialAutoPlay={screeningInitialAutoPlay}
            isGuest={isGuest}
            onClearInitialPlaylist={() => {
              setScreeningInitialPlaylistIds([]);
              setScreeningInitialAutoPlay(false);
            }}
            onSelectAudio={(item) => setActiveAudioForPlayback(item)}
            onEditAudio={(item) => {
              setEditingAudioItem(item);
              setActiveTab('library');
            }}
            onSaveAudioItem={handleSaveAudioItem}
          />
        )}

        {activeTab === 'library' && !isGuest && (
          <AudioLibraryView
            categories={categories}
            audioItems={audioItems}
            editingItem={editingAudioItem}
            defaultUploadCategoryId={defaultUploadCategoryId}
            onSaveAudioItem={handleSaveAudioItem}
            onDeleteAudioItem={handleDeleteAudioItem}
            onPlayInScreeningRoom={(item) => {
              setActiveAudioForPlayback(item);
              setScreeningInitialPlaylistIds([]);
              setScreeningInitialAutoPlay(true);
              setScreeningCategoryFilter(item.categoryId || 'all');
              setActiveTab('screening');
            }}
            onClearEditing={() => setEditingAudioItem(null)}
          />
        )}

        {activeTab === 'catalog' && !isGuest && (
          <CatalogManagementView
            categories={categories}
            audioItems={audioItems}
            onAddCategory={handleAddCategory}
            onUpdateCategory={handleUpdateCategory}
            onReorderCategories={handleReorderCategories}
            onDeleteCategory={handleDeleteCategory}
            onSaveAudioItem={handleSaveAudioItem}
            onBatchMoveAudioCategory={handleBatchMoveAudioCategory}
            onRemoveTagFromAllAudioItems={handleRemoveTagFromAllAudioItems}
            onRenameTagInAllAudioItems={handleRenameTagInAllAudioItems}
            onRenameSpeakerInAllAudioItems={handleRenameSpeakerInAllAudioItems}
            onRemoveSpeakerFromAllAudioItems={handleRemoveSpeakerFromAllAudioItems}
            onPlayInScreeningRoom={(item) => {
              setActiveAudioForPlayback(item);
              setScreeningInitialPlaylistIds([]);
              setScreeningInitialAutoPlay(true);
              setScreeningCategoryFilter(item.categoryId || 'all');
              setActiveTab('screening');
            }}
            onEditInAudioLibrary={(item) => {
              setEditingAudioItem(item);
              setActiveTab('library');
            }}
          />
        )}

        {activeTab === 'system' && isAdmin && (
          <SystemManagementView
            currentUserId={currentUser.id}
            loginConfig={loginScreenConfig}
            onUpdateLoginConfig={setLoginScreenConfig}
            onCloudSaved={reloadAllData}
            onUserUpdated={() => {
              const latest = getCurrentSessionUser();
              if (latest) setCurrentUser(latest);
            }}
            initialSubTab={systemInitialSubTab}
            audioItems={audioItems}
            categories={categories}
          />
        )}
      </main>

      {/* 頁尾資訊（圖書館木質底座與黃銅飾線） */}
      <footer className="library-header-wood text-[#C8B5A0] border-t border-[#5A3B27] py-6 px-4 text-xs relative">
        <div className="absolute top-0 inset-x-0 h-[1.5px] library-brass-trim pointer-events-none" />
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#D4A373]/15 border border-[#D4A373]/40 flex items-center justify-center">
              <Library className="w-4 h-4 text-[#F1D3A2]" />
            </div>
            <span className="font-serif-tc font-bold text-[#FAF5EC] tracking-wider">
              聲書閣 SoundBook Pavilion
            </span>
            <span className="text-[#C8B5A0]/80">— 典藏數位有聲圖書館</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <span className="flex items-center gap-1">
              <Github className="w-3.5 h-3.5 text-[#D4A373]" />
              GitHub: <code>soundbook-library</code>
            </span>
            <span className="flex items-center gap-1">
              <Database className="w-3.5 h-3.5 text-[#D4A373]" />
              Firebase: <code>soundbook-library-db</code>
            </span>
            <span className="flex items-center gap-1">
              <HardDrive className="w-3.5 h-3.5 text-[#D4A373]" />
              Storage: <code>Google Drive Cloud</code>
            </span>
          </div>
        </div>
      </footer>

      {/* 雲端設定精靈 Modal */}
      <CloudSettingsModal
        isOpen={isCloudModalOpen}
        onClose={() => setIsCloudModalOpen(false)}
        onSaved={reloadAllData}
      />

      {/* 全系統所有頁面通用「回到頂部」浮動按鈕 */}
      <ScrollToTopButton />
    </div>
  );
}

export default App;
