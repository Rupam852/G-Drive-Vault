
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
const UploadNotification = registerPlugin<any>('UploadNotification');
import { NativeBiometric } from '@capgo/capacitor-native-biometric';
import { Shield, Cloud } from 'lucide-react';
import Dashboard from './components/Dashboard';
import FileExplorer from './components/FileExplorer';
import Settings from './components/Settings';
import BottomNav from './components/BottomNav';
import Sidebar from './components/Sidebar';
import MoveDialog from './components/MoveDialog';
import ManageAccessDialog from './components/ManageAccessDialog';
import ShareDialog from './components/ShareDialog';
import InfoDialog from './components/InfoDialog';
import { TransferState } from './components/TransferManager';
import { formatBytes } from './utils';
import TransfersModal from './components/TransfersModal';
import SignOutLoadingDialog from './components/SignOutLoadingDialog';
import Login from './components/Login';
import { FileItem } from './types';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import ServerWakeupPopup, { WakeStatus } from './components/ServerWakeupPopup';

// Define API Base URL for mobile and production environments
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://g-drive-vault-api.onrender.com';
const CURRENT_VERSION = '1.5.3';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes local cache TTL

interface CachedFolderEntry {
  data: FileItem[];
  ts: number;
}

interface CachedMeta {
  storageInfo?: any;
  storageInfoTs?: number;
  storageBreakdown?: any;
  storageBreakdownTs?: number;
  recentFiles?: FileItem[];
  recentFilesTs?: number;
  trashedFiles?: FileItem[];
  trashedFilesTs?: number;
  hiddenFiles?: FileItem[];
  hiddenFilesTs?: number;
}

function getCachePrefix(email?: string | null): string {
  return `drive_vault_cache_v1_${(email || 'default').toLowerCase()}`;
}

function readCachedFolders(email?: string | null): Record<string, CachedFolderEntry> {
  try {
    const raw = localStorage.getItem(`${getCachePrefix(email)}_folders`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCachedFolders(email: string | null | undefined, map: Record<string, CachedFolderEntry>) {
  try {
    localStorage.setItem(`${getCachePrefix(email)}_folders`, JSON.stringify(map));
  } catch (e) {
    console.warn('[Cache] Failed to persist folder cache:', e);
  }
}

function readCachedMeta(email?: string | null): CachedMeta {
  try {
    const raw = localStorage.getItem(`${getCachePrefix(email)}_meta`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCachedMeta(email: string | null | undefined, patch: Partial<CachedMeta>) {
  try {
    const current = readCachedMeta(email);
    localStorage.setItem(`${getCachePrefix(email)}_meta`, JSON.stringify({ ...current, ...patch }));
  } catch (e) {
    console.warn('[Cache] Failed to persist meta cache:', e);
  }
}

function clearUserCache(email?: string | null) {
  try {
    localStorage.removeItem(`${getCachePrefix(email)}_folders`);
    localStorage.removeItem(`${getCachePrefix(email)}_meta`);
  } catch {}
}

// Global fetch interceptor to automatically save refreshed OAuth tokens sent by the backend
if (typeof window !== 'undefined') {
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const res = await originalFetch.apply(this, args);
    const refreshed = res.headers.get('x-refreshed-tokens');
    if (refreshed) {
      try {
        const newTokens = JSON.parse(refreshed);
        console.log('[Fetch Interceptor] Auto-saved refreshed OAuth tokens from server.');
        localStorage.setItem('drive_vault_tokens', JSON.stringify(newTokens));
        // Dispatch event so active components (like App.tsx state) can update if they need to
        window.dispatchEvent(new CustomEvent('vault-tokens-refreshed', { detail: newTokens }));
      } catch (e) {
        console.error('Error parsing refreshed tokens header:', e);
      }
    }
    return res;
  };
}

function isVersionOlder(current: string, latest: string): boolean {
  const cParts = current.split('.').map(Number);
  const lParts = latest.split('.').map(Number);
  for (let i = 0; i < Math.max(cParts.length, lParts.length); i++) {
    const cVal = cParts[i] || 0;
    const lVal = lParts[i] || 0;
    if (lVal > cVal) return true;
    if (cVal > lVal) return false;
  }
  return false;
}

export default function App() {
  const [activeTab, setActiveTab] = useState(() => {
    const saved = sessionStorage.getItem('drive_vault_active_tab');
    return saved || 'home';
  });
  const [user, setUser] = useState<any>(() => {
    const saved = localStorage.getItem('drive_vault_user');
    return saved ? JSON.parse(saved) : null;
  });
  const initialEmail = user?.email || null;
  const initialMeta = typeof window !== 'undefined' ? readCachedMeta(initialEmail) : {};
  const initialFolders = typeof window !== 'undefined' ? readCachedFolders(initialEmail) : {};
  const [storageInfo, setStorageInfo] = useState<any>(() => initialMeta.storageInfo ?? null);
  const [tokens, setTokens] = useState<any>(() => {
    const saved = localStorage.getItem('drive_vault_tokens');
    return saved ? JSON.parse(saved) : null;
  });
  const [isLoading, setIsLoading] = useState(() => !(user && tokens));
  const [wakeStatus, setWakeStatus] = useState<WakeStatus | null>(null);
  const retryCount = useRef(0);
  const [files, setFiles] = useState<FileItem[]>(() => {
    const initialKey = `${sessionStorage.getItem('drive_vault_current_folder_id') || 'root'}_${sessionStorage.getItem('drive_vault_file_filter') || 'all'}`;
    return initialFolders[initialKey]?.data || [];
  });
  const [recentFiles, setRecentFiles] = useState<FileItem[]>(() => initialMeta.recentFiles || []);
  const [trashedFiles, setTrashedFiles] = useState<FileItem[]>(() => initialMeta.trashedFiles || []);
  const [hiddenFiles, setHiddenFiles] = useState<FileItem[]>(() => initialMeta.hiddenFiles || []);
  const [autoOpenFile, setAutoOpenFile] = useState<FileItem | null>(null);
  const [updateInfo, setUpdateInfo] = useState<any>(null);
  const [showUpdatePopup, setShowUpdatePopup] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [isAppActive, setIsAppActive] = useState(true);
  const lastResumeTimeRef = useRef(Date.now());

  const initialFileFilter = (() => {
    const saved = sessionStorage.getItem('drive_vault_file_filter');
    return saved || 'all';
  })();
  const [fileFilter, setFileFilter] = useState<string>(initialFileFilter);
  const fileFilterRef = useRef<string>(initialFileFilter);
  const [currentFilter, setCurrentFilter] = useState('all');

  const initialFolderId = (() => {
    const saved = sessionStorage.getItem('drive_vault_current_folder_id');
    return saved || 'root';
  })();
  const [currentFolderId, setCurrentFolderId] = useState<string>(initialFolderId);
  const currentFolderIdRef = useRef<string>(initialFolderId); // always latest, no stale closure
  const folderCacheRef = useRef<Record<string, FileItem[]>>(
    Object.fromEntries(Object.entries(initialFolders).map(([k, v]) => [k, v.data]))
  );
  const folderCacheTsRef = useRef<Record<string, number>>(
    Object.fromEntries(Object.entries(initialFolders).map(([k, v]) => [k, v.ts]))
  );
  const [isFilesLoading, setIsFilesLoading] = useState(false);
  const fetchFilesAbortRef = useRef<AbortController | null>(null);

  const invalidateFolderCache = (folderId?: string) => {
    const email = user?.email;
    const persisted = readCachedFolders(email);
    if (folderId) {
      Object.keys(folderCacheRef.current).forEach(key => {
        if (key.startsWith(`${folderId}_`)) {
          delete folderCacheRef.current[key];
          delete folderCacheTsRef.current[key];
          delete persisted[key];
        }
      });
    } else {
      folderCacheRef.current = {};
      folderCacheTsRef.current = {};
      Object.keys(persisted).forEach(k => delete persisted[k]);
    }
    writeCachedFolders(email, persisted);
    // Mark meta cache stale so next sync or update refreshes storage/recent/trash/hidden
    writeCachedMeta(email, {
      storageInfoTs: 0,
      storageBreakdownTs: 0,
      recentFilesTs: 0,
      trashedFilesTs: 0,
      hiddenFilesTs: 0,
    });
  };
  const [breadcrumb, setBreadcrumb] = useState<{ id: string, name: string }[]>(() => {
    const saved = sessionStorage.getItem('drive_vault_breadcrumb');
    return saved ? JSON.parse(saved) : [{ id: 'root', name: 'My Drive' }];
  });

  useEffect(() => {
    sessionStorage.setItem('drive_vault_active_tab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    sessionStorage.setItem('drive_vault_current_folder_id', currentFolderId);
    currentFolderIdRef.current = currentFolderId;
  }, [currentFolderId]);

  useEffect(() => {
    sessionStorage.setItem('drive_vault_breadcrumb', JSON.stringify(breadcrumb));
  }, [breadcrumb]);

  useEffect(() => {
    sessionStorage.setItem('drive_vault_file_filter', fileFilter);
    fileFilterRef.current = fileFilter;
  }, [fileFilter]);

  useEffect(() => {
    const handleTokensRefreshed = (e: any) => {
      const newTokens = e.detail;
      console.log('[App] React state updating with refreshed tokens:', !!newTokens);
      setTokens(newTokens);
    };
    window.addEventListener('vault-tokens-refreshed', handleTokensRefreshed);
    return () => window.removeEventListener('vault-tokens-refreshed', handleTokensRefreshed);
  }, []);


  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [fileToMove, setFileToMove] = useState<FileItem | null>(null);

  const [sharingState, setSharingState] = useState<'idle' | 'share' | 'manage'>('idle');
  const [fileToShare, setFileToShare] = useState<FileItem | null>(null);

  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [fileForInfo, setFileForInfo] = useState<FileItem | null>(null);

  const handleShowInfo = (file: FileItem) => {
    setFileForInfo(file);
    setIsInfoOpen(true);
  };

  const [transfers, setTransfers] = useState<TransferState[]>([]);
  const [activeDownloads, setActiveDownloads] = useState<{
    id: string;
    name: string;
    progress: number;
    controller: AbortController;
    speed?: string;
    eta?: string;
    sizeText?: string;
    status: 'downloading' | 'paused' | 'completed' | 'error';
    sizeBytes: number;
    isHidden?: boolean;
  }[]>([]);

  const handleCancelDownload = async (dlId: string) => {
    const dl = activeDownloads.find(d => d.id === dlId);
    if (dl) {
      try {
        dl.controller.abort();
      } catch {}
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        try {
          const UploadNotification = Capacitor.registerPlugin<any>('UploadNotification');
          await UploadNotification.cancelNotification({ id: dlId });
        } catch (e) {
          console.warn('Failed to cancel native download:', e);
        }
      }
    }
    setActiveDownloads(prev => prev.filter(d => d.id !== dlId));
    toast.info('Download cancelled');
  };

  const handlePauseDownload = async (dlId: string) => {
    setActiveDownloads(prev => prev.map(d => d.id === dlId ? { ...d, status: 'paused' } : d));
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      try {
        const dl = activeDownloads.find(d => d.id === dlId);
        if (dl) {
          const UploadNotification = Capacitor.registerPlugin<any>('UploadNotification');
          await UploadNotification.showProgressNotification({
            id: dlId,
            title: `Downloading ${dl.name}`,
            progress: dl.progress,
            speedText: 'Paused',
            isPaused: true
          });
        }
      } catch (e) {
        console.warn('Failed to pause native notification:', e);
      }
    }
    toast.info('Download paused');
  };

  const handleResumeDownload = async (dlId: string) => {
    setActiveDownloads(prev => prev.map(d => d.id === dlId ? { ...d, status: 'downloading' } : d));
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      try {
        const dl = activeDownloads.find(d => d.id === dlId);
        if (dl) {
          const UploadNotification = Capacitor.registerPlugin<any>('UploadNotification');
          await UploadNotification.showProgressNotification({
            id: dlId,
            title: `Downloading ${dl.name}`,
            progress: dl.progress,
            speedText: dl.speed || 'Resuming...',
            isPaused: false
          });
        }
      } catch (e) {
        console.warn('Failed to resume native notification:', e);
      }
    }
    toast.info('Download resumed');
  };

  const activeUploadsRef = useRef<{ [key: string]: XMLHttpRequest }>({});
  const uploadSessionsRef = useRef<Record<string, { uploadUrl: string, file: File, currentFolderId: string }>>({});
  const uploadSpeedsRef = useRef<Record<string, number>>({});
  const [defaultOpenTransfers, setDefaultOpenTransfers] = useState(false);
  const [storageBreakdown, setStorageBreakdown] = useState<any>(() => initialMeta.storageBreakdown ?? null);
  const [categorySyncState, setCategorySyncState] = useState<'syncing' | 'synced' | 'idle'>(() =>
    initialMeta.storageBreakdown ? 'idle' : 'syncing'
  );
  const [isDownloadEnabled, setIsDownloadEnabled] = useState(() => {
    const saved = localStorage.getItem('drive_vault_download_permission');
    return saved !== null ? saved === 'true' : true;
  });
  const [isNotificationEnabled, setIsNotificationEnabled] = useState(true);
  const [isTransfersModalOpen, setIsTransfersModalOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutTitle, setSignOutTitle] = useState('Signing out...');
  const [signOutSubtitle, setSignOutSubtitle] = useState('Clearing secure session & cache...');

  // Auto-open TransfersModal whenever an upload or download begins
  const prevUploadsCountRef = useRef(transfers.length);
  useEffect(() => {
    if (transfers.length > prevUploadsCountRef.current) {
      setIsTransfersModalOpen(true);
    }
    prevUploadsCountRef.current = transfers.length;
  }, [transfers.length]);

  const prevDownloadsCountRef = useRef(activeDownloads.length);
  useEffect(() => {
    if (activeDownloads.length > prevDownloadsCountRef.current) {
      setIsTransfersModalOpen(true);
    }
    prevDownloadsCountRef.current = activeDownloads.length;
  }, [activeDownloads.length]);

  // Live active transfers count (Uploads + Downloads)
  const activeUploadsCount = transfers.filter(t => t.status === 'uploading' || t.status === 'pending' || t.status === 'paused').length;
  const activeDownloadsCount = activeDownloads.filter(d => !d.status || d.status === 'downloading' || d.status === 'paused').length;
  const totalActiveTransfers = activeUploadsCount + activeDownloadsCount;

  const handleToggleNotification = async (val: boolean) => {
    setIsNotificationEnabled(val);
    localStorage.setItem('drive_vault_notification_enabled', val.toString());
    if (val && Capacitor.isNativePlatform()) {
      try {
        const state = await UploadNotification.checkPermissions();
        if (state.notifications !== 'granted') {
          const res = await UploadNotification.requestPermissions({ permissions: ['notifications'] });
          if (res.notifications !== 'granted') {
            toast.error('Notification permission denied by system. Please enable it in Android Settings.');
            setIsNotificationEnabled(false);
            localStorage.setItem('drive_vault_notification_enabled', 'false');
          } else {
            toast.success('Upload notifications enabled!');
          }
        }
      } catch (err) {
        console.error('Error requesting notification permission on toggle:', err);
      }
    }
  };

  const mainScrollRef = useRef<HTMLElement>(null);
  const tabScrollPosRef = useRef<Record<string, number>>({});
  const folderScrollPosRef = useRef<Record<string, number>>({});

  const getScrollPos = useCallback(() => {
    return (mainScrollRef.current && mainScrollRef.current.scrollTop > 0)
      ? mainScrollRef.current.scrollTop
      : window.scrollY;
  }, []);

  const setScrollPos = useCallback((pos: number) => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = pos;
    }
    window.scrollTo({ top: pos, behavior: 'instant' });
  }, []);

  // Track scroll position continuously for current tab and current folder
  useEffect(() => {
    const handleScroll = () => {
      const pos = getScrollPos();
      tabScrollPosRef.current[activeTab] = pos;
      if (activeTab === 'files') {
        folderScrollPosRef.current[currentFolderIdRef.current] = pos;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    const mainEl = mainScrollRef.current;
    if (mainEl) {
      mainEl.addEventListener('scroll', handleScroll, { passive: true });
    }

    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (mainEl) {
        mainEl.removeEventListener('scroll', handleScroll);
      }
    };
  }, [activeTab, getScrollPos]);

  // Restore scroll position when switching tabs
  useEffect(() => {
    const saved = tabScrollPosRef.current[activeTab] || 0;
    const timer = setTimeout(() => {
      setScrollPos(saved);
    }, 35);
    return () => clearTimeout(timer);
  }, [activeTab, setScrollPos]);

  // Global Drag & Drop state
  const [isGlobalDragging, setIsGlobalDragging] = useState(false);
  const dragCounter = useRef(0);

  const [themeMode, setThemeMode] = useState<'system' | 'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('themeMode');
      if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
      const oldDark = localStorage.getItem('darkMode');
      if (oldDark !== null) return oldDark === 'true' ? 'dark' : 'light';
      return 'light';
    }
    return 'light';
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  const isDarkMode = themeMode === 'system' ? systemPrefersDark : themeMode === 'dark';

  const handleSetIsDarkMode = (val: boolean) => {
    setThemeMode(val ? 'dark' : 'light');
  };

  const [isUnlocked, setIsUnlocked] = useState(true);
  const isAuthenticatingRef = useRef(false);

  const checkBiometric = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      setIsUnlocked(true);
      return;
    }
    const isEnabled = localStorage.getItem('drive_vault_biometric_enabled') === 'true';
    if (!isEnabled) {
      setIsUnlocked(true);
      return;
    }

    if (isAuthenticatingRef.current) return;

    setIsUnlocked(false);
    isAuthenticatingRef.current = true;

    try {
      const result = await NativeBiometric.isAvailable();
      if (!result.isAvailable) {
        setIsUnlocked(true);
        isAuthenticatingRef.current = false;
        return;
      }

      await NativeBiometric.verifyIdentity({
        reason: "Unlock Drive Vault",
        title: "Authentication Required",
        subtitle: "Please authenticate to access your files",
        description: "Use your biometric or device password",
        useFallback: true
      });
      setIsUnlocked(true);
    } catch (e) {
      console.log('Biometric failed or cancelled', e);
    } finally {
      // Use a timeout before releasing the lock to prevent immediate re-trigger by appStateChange event
      setTimeout(() => {
        isAuthenticatingRef.current = false;
      }, 1000);
    }
  }, []);

  useEffect(() => {
    // Only check biometrics once when the app is freshly launched (cold start)
    checkBiometric();
  }, [checkBiometric]);

  const fetchUser = async (currentTokens?: any) => {
    const activeTokens = currentTokens || tokens;
    // Persist tokens to state immediately so polling/effects don't lose them
    if (currentTokens) {
      setTokens(currentTokens);
      localStorage.setItem('drive_vault_tokens', JSON.stringify(currentTokens));
    }
    console.log('[App] Fetching user profile, using tokens:', !!activeTokens);

    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }

      const controller = new AbortController();
      const fetchTimeout = setTimeout(() => controller.abort(), 45000);

      const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
        headers,
        credentials: 'include',
        signal: controller.signal
      });
      clearTimeout(fetchTimeout);

      console.log('[App] Fetch user response status:', res.status);
      if (res.ok) {
        const data = await res.json();
        console.log('[App] User data received:', data);
        setUser(data);
        localStorage.setItem('drive_vault_user', JSON.stringify(data));

        // Fetch critical initial data in parallel BEFORE removing loading screen to prevent UI stutter/flicker
        await Promise.all([
          fetchFiles(currentFolderIdRef.current || 'root', activeTokens, fileFilterRef.current === 'all' ? undefined : fileFilterRef.current),
          fetchRecentFiles(activeTokens),
          fetchStorage(activeTokens)
        ]).catch(err => console.error('[App] Error in initial batch fetch:', err));

        setIsLoading(false);

        // Defer CPU/Network intensive fetches to eliminate post-login micro-stutter
        setTimeout(() => {
          fetchStorageBreakdown(activeTokens);
        }, 1200);

        setTimeout(() => {
          fetchTrash(activeTokens);
          fetchHiddenFiles(activeTokens);
        }, 2500);
      } else if (res.status === 401) {
        // Explicitly unauthorized - server is awake, but tokens missing/invalid
        console.log('[App] User not authenticated (401)');
        clearUserCache(user?.email);
        setUser(null);
        localStorage.removeItem('drive_vault_user');
        localStorage.removeItem('drive_vault_tokens');

        if (Capacitor.isNativePlatform()) {
          import('@capawesome/capacitor-google-sign-in').then(({ GoogleSignIn }) => {
            GoogleSignIn.signOut().catch(console.error);
          });
        }
        setIsLoading(false);
      } else {
        throw new Error(`Server error: ${res.status}`);
      }
    } catch (err: any) {
      console.error('[App] Fetch user error:', err);
      setIsLoading(false);
    }
  };

  const fetchStorage = async (currentTokens?: any, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    if (!force) {
      const meta = readCachedMeta(email);
      if (meta.storageInfo && meta.storageInfoTs && Date.now() - meta.storageInfoTs < CACHE_TTL_MS) {
        setStorageInfo(meta.storageInfo);
        return;
      }
    }
    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }
      const res = await fetch(`${API_BASE_URL}/api/drive/about`, { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setStorageInfo(data.storageQuota);
        writeCachedMeta(email, { storageInfo: data.storageQuota, storageInfoTs: Date.now() });
      }
    } catch (err) {
      console.error('Error fetching storage:', err);
    }
  };

  const fetchStorageBreakdown = async (currentTokens?: any, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    if (!force) {
      const meta = readCachedMeta(email);
      if (meta.storageBreakdown && meta.storageBreakdownTs && Date.now() - meta.storageBreakdownTs < CACHE_TTL_MS) {
        setStorageBreakdown(meta.storageBreakdown);
        setCategorySyncState('idle');
        return;
      }
    }
    setCategorySyncState('syncing');
    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }
      const res = await fetch(`${API_BASE_URL}/api/drive/breakdown`, { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setStorageBreakdown(data);
        writeCachedMeta(email, { storageBreakdown: data, storageBreakdownTs: Date.now() });
        setCategorySyncState('synced');
        setTimeout(() => {
          setCategorySyncState('idle');
        }, 1100);
      } else {
        setCategorySyncState('idle');
      }
    } catch (err) {
      console.error('Error fetching storage breakdown:', err);
      setCategorySyncState('idle');
    }
  };

  const fetchRecentFiles = async (currentTokens?: any, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    if (!force) {
      const meta = readCachedMeta(email);
      if (meta.recentFiles && meta.recentFilesTs && Date.now() - meta.recentFilesTs < CACHE_TTL_MS) {
        setRecentFiles(meta.recentFiles);
        return;
      }
    }
    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }
      const res = await fetch(`${API_BASE_URL}/api/drive/files?filter=recent`, { headers, credentials: 'include' });
      if (res.ok) {
        const driveFiles = await res.json();
        const mapped = mapDriveFiles(driveFiles);
        setRecentFiles(mapped);
        writeCachedMeta(email, { recentFiles: mapped, recentFilesTs: Date.now() });
      }
    } catch (err) {
      console.error('Error fetching recent files:', err);
    }
  };

  const fetchTrash = async (currentTokens?: any, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    if (!force) {
      const meta = readCachedMeta(email);
      if (meta.trashedFiles && meta.trashedFilesTs && Date.now() - meta.trashedFilesTs < CACHE_TTL_MS) {
        setTrashedFiles(meta.trashedFiles);
        return;
      }
    }
    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }
      const res = await fetch(`${API_BASE_URL}/api/drive/trash`, { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const mapped = mapDriveFiles(data);
        setTrashedFiles(mapped);
        writeCachedMeta(email, { trashedFiles: mapped, trashedFilesTs: Date.now() });
      }
    } catch (err) {
      console.error('Error fetching trash:', err);
    }
  };

  const fetchHiddenFiles = async (currentTokens?: any, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    if (!force) {
      const meta = readCachedMeta(email);
      if (meta.hiddenFiles && meta.hiddenFilesTs && Date.now() - meta.hiddenFilesTs < CACHE_TTL_MS) {
        setHiddenFiles(meta.hiddenFiles);
        return;
      }
    }
    try {
      const headers: any = {};
      if (activeTokens) headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      const res = await fetch(`${API_BASE_URL}/api/drive/hidden`, { headers, credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const mapped = mapDriveFiles(data);
        setHiddenFiles(mapped);
        writeCachedMeta(email, { hiddenFiles: mapped, hiddenFilesTs: Date.now() });
      }
    } catch (err) {
      console.error('Error fetching hidden files:', err);
    }
  };

  const syncCompletedTransfers = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        const res = await UploadNotification.getCompletedTransfers();
        if (res) {
          const { completedUploads, completedDownloads } = res;
          let historyUpdated = false;

          // 1. Process completed uploads
          if (completedUploads && completedUploads.length > 0) {
            const hist = JSON.parse(localStorage.getItem('drive_vault_upload_history') || '[]');
            let addedCount = 0;
            for (const item of completedUploads) {
              if (!hist.some((h: any) => h.id === item.id)) {
                hist.unshift({
                  id: item.id,
                  name: item.name,
                  folderId: item.folderId,
                  folderName: item.folderName,
                  date: item.date,
                  size: item.size
                });
                addedCount++;
              }
            }
            if (addedCount > 0) {
              localStorage.setItem('drive_vault_upload_history', JSON.stringify(hist.slice(0, 200)));
              historyUpdated = true;
            }
          }

          // 2. Process completed downloads
          if (completedDownloads && completedDownloads.length > 0) {
            const hist = JSON.parse(localStorage.getItem('drive_vault_download_history') || '[]');
            let addedCount = 0;
            for (const item of completedDownloads) {
              if (!hist.some((h: any) => h.id === item.id)) {
                hist.unshift({
                  id: item.id,
                  name: item.name,
                  date: item.date,
                  size: item.size,
                  status: 'completed'
                });
                addedCount++;
              }
            }
            if (addedCount > 0) {
              localStorage.setItem('drive_vault_download_history', JSON.stringify(hist.slice(0, 200)));
              historyUpdated = true;
            }
          }

          if (historyUpdated) {
            fetchFiles(currentFolderIdRef.current ?? 'root');
            fetchStorage();
            fetchStorageBreakdown();
            fetchRecentFiles();
            // Dispatch a global event to let components (like Settings history) re-load their list
            window.dispatchEvent(new CustomEvent('vault-transfers-synced'));
          }
        }
      }
    } catch (err) {
      console.error('[Sync] Failed to sync completed transfers from native plugin:', err);
    }
  };

  const mapDriveFiles = (driveFiles: any[]): FileItem[] => {
    return driveFiles.map((f: any) => {
      let type: FileItem['type'] = 'other';
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        type = 'folder';
      } else if (f.mimeType.includes('image')) {
        type = 'image';
      } else if (f.mimeType.includes('video')) {
        type = 'video';
      } else if (f.mimeType.includes('audio')) {
        type = 'audio';
      } else if (f.mimeType.includes('pdf') || f.mimeType.includes('document') || f.mimeType.includes('spreadsheet') || f.mimeType.includes('presentation') || f.mimeType.includes('text/')) {
        type = 'document';
      } else if (f.mimeType === 'application/vnd.android.package-archive' || f.name.toLowerCase().endsWith('.apk')) {
        type = 'apk';
      } else if (f.mimeType.includes('zip') || f.mimeType.includes('rar') || f.mimeType.includes('tar') || f.mimeType.includes('7z')) {
        type = 'archive';
      }

      return {
        id: f.id,
        name: f.name,
        type,
        size: f.size ? formatBytes(parseInt(f.size)) : (type === 'folder' ? 'Folder' : '0 B'),
        sizeBytes: parseInt(f.size || '0'),
        date: new Date(f.modifiedTime || f.createdTime).toLocaleDateString(),
        timestamp: new Date(f.modifiedTime || f.createdTime).getTime(),
        thumbnail: f.thumbnailLink,
        webViewLink: f.webViewLink,
        starred: f.starred,
        shared: f.shared,
        isHidden: f.properties?.isHidden === 'true',
        createdTime: f.createdTime,
        modifiedTime: f.modifiedTime,
        parents: f.parents,
        mimeType: f.mimeType
      };
    });
  };

  const fetchFiles = async (folderId: string = 'root', currentTokens?: any, filter?: string, force: boolean = false) => {
    const activeTokens = currentTokens || tokens;
    const email = user?.email;
    const cacheKey = `${folderId}_${filter || 'all'}`;

    // Cancel in-flight file fetch requests to avoid race conditions when switching quickly
    if (fetchFilesAbortRef.current) {
      fetchFilesAbortRef.current.abort();
    }
    const controller = new AbortController();
    fetchFilesAbortRef.current = controller;

    // Cache-first: render instantly from localStorage/memory cache and skip API call if still fresh
    if (!force && folderCacheRef.current[cacheKey]) {
      setFiles(folderCacheRef.current[cacheKey]);
      setIsFilesLoading(false);
      const cachedTs = folderCacheTsRef.current[cacheKey] || 0;
      if (Date.now() - cachedTs < CACHE_TTL_MS) {
        return;
      }
    } else {
      // If switching to a specific category not yet cached, clear stale items so
      // previous category items don't falsely evaluate to empty folder during fetch
      if (filter && filter !== 'all') {
        setFiles([]);
      }
      setIsFilesLoading(true);
    }

    try {
      const headers: any = {};
      if (activeTokens) {
        headers['x-goog-tokens'] = JSON.stringify(activeTokens);
      }

      let url = `/api/drive/files?folderId=${folderId}`;
      if (filter) url += `&filter=${filter}`;

      const res = await fetch(`${API_BASE_URL}${url}`, {
        headers,
        credentials: 'include',
        signal: controller.signal
      });

      if (res.ok) {
        const driveFiles = await res.json();
        const mappedFiles = mapDriveFiles(driveFiles);
        const now = Date.now();
        
        // Update both the in-memory cache, localStorage cache, and the UI state
        folderCacheRef.current[cacheKey] = mappedFiles;
        folderCacheTsRef.current[cacheKey] = now;
        const persisted = readCachedFolders(email);
        persisted[cacheKey] = { data: mappedFiles, ts: now };
        writeCachedFolders(email, persisted);
        setFiles(mappedFiles);
      } else {
        console.error('[App] Failed to fetch files:', res.status);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('[App] Error fetching files:', err);
      }
    } finally {
      if (fetchFilesAbortRef.current === controller) {
        setIsFilesLoading(false);
      }
    }
  };

  const navigateToFolder = (folderId: string, folderName: string, isBacking: boolean = false) => {
    if (folderId.startsWith('cat_')) return;

    if (!isBacking) {
      // Save current scroll for the folder we are leaving
      const currentScroll = getScrollPos();
      folderScrollPosRef.current[currentFolderIdRef.current] = currentScroll;
      // Newly opened folder starts at top
      folderScrollPosRef.current[folderId] = 0;
    }

    setCurrentFolderId(folderId);
    currentFolderIdRef.current = folderId; // keep ref in sync
    setFileFilter('all');
    fileFilterRef.current = 'all';
    setBreadcrumb(prev => {
      const index = prev.findIndex(b => b.id === folderId);
      let newBreadcrumb = prev;
      if (index !== -1) {
        newBreadcrumb = prev.slice(0, index + 1);
      } else {
        newBreadcrumb = [...prev, { id: folderId, name: folderName }];
      }

      if (!isBacking) {
        window.history.pushState({ folderId, folderName }, '', '');
      }

      return newBreadcrumb;
    });

    fetchFiles(folderId).then(() => {
      if (isBacking) {
        const saved = folderScrollPosRef.current[folderId] || 0;
        setTimeout(() => {
          setScrollPos(saved);
        }, 50);
      } else {
        setScrollPos(0);
      }
    });
  };

  // ── MOUNT ONLY: fetch user + attach event listeners ──────────────────────
  // This runs ONCE. Do NOT add currentFolderId or user here — that would
  // restart the whole effect (and re-add listeners) on every navigation.
  useEffect(() => {
    fetchUser();

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        const newTokens = event.data.tokens;
        if (newTokens) {
          setIsLoading(true);
          setTokens(newTokens);
          localStorage.setItem('drive_vault_tokens', JSON.stringify(newTokens));
          toast.success('Successfully signed in with Google');
          fetchUser(newTokens);
        } else {
          setIsLoading(true);
          toast.success('Successfully signed in with Google');
          setTimeout(() => fetchUser(), 800);
        }
      }
    };

    const handlePopState = (event: PopStateEvent) => {
      if (event.state && event.state.folderId) {
        if (event.state.folderId !== currentFolderIdRef.current) {
          navigateToFolder(event.state.folderId, event.state.folderName, true);
        }
      }
      // Ignore null states. If the file picker or OS triggers a spurious popstate,
      // we don't want to forcefully throw the user out to 'root'.
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('popstate', handlePopState);
    window.history.replaceState({ folderId: 'root', folderName: 'My Drive' }, '', '');

    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []); // ← empty deps: truly runs once on mount

  // ── ANDROID BACK GESTURE / BUTTON ─────────────────────────────────
  // Priority order:
  //   1. Close any open dialog (move/share)
  //   2. Navigate up in folder hierarchy
  //   3. Go back to Home tab
  //   4. Minimize app (don't kill it)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const setupAppBackListener = async () => {
      const listener = await CapApp.addListener('backButton', async ({ canGoBack }) => {
        // Dispatch custom event to see if any sub-component wants to consume the back gesture
        const backEvent = new CustomEvent('vault-back', {
          cancelable: true,
          detail: { canGoBack }
        });
        window.dispatchEvent(backEvent);

        // If a component called preventDefault(), it "consumed" the back press
        if (backEvent.defaultPrevented) return;

        // --- Fallback Global Priorities ---

        // 1. Close global dialogs managed in App.tsx
        if (isTransfersModalOpen) { setIsTransfersModalOpen(false); return; }
        if (isInfoOpen) { setIsInfoOpen(false); return; }
        if (isMoveOpen) { setIsMoveOpen(false); return; }
        if (sharingState === 'manage') { setSharingState('share'); return; }
        if (sharingState === 'share') { setSharingState('idle'); return; }

        // 2. Navigate up in folders (Stay in Files tab context)
        if (breadcrumb.length > 1) {
          const parent = breadcrumb[breadcrumb.length - 2];
          navigateToFolder(parent.id, parent.name, true);
          return;
        }

        // 3. If on a non-home tab, go to home
        if (activeTab !== 'home') {
          setActiveTab('home');
          return;
        }

        // 4. Finally, minimize
        CapApp.minimizeApp();
      });
      return listener;
    };

    const listenerPromise = setupAppBackListener();
    return () => {
      listenerPromise.then(l => l.remove());
    };
  }, [breadcrumb, activeTab, isMoveOpen, sharingState, isInfoOpen, isTransfersModalOpen]);

  // ── BACKGROUND POLLING: only when logged in, paused when screen is off ───
  // Polls every 5 minutes (not 30s) to avoid battery drain and heating.
  // Pauses automatically when the app goes to background (screen off,
  // app switched, etc.) via the Page Visibility API.
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!user || !tokens || !isAppActive) return; // Don't poll if not active or authenticated

    const POLL_MS = 5 * 60 * 1000; // 5 minutes

    const runPoll = () => {
      if (document.hidden || !isAppActive) return; // Skip if app is in background
      fetchStorage();
      fetchRecentFiles();
      // Only send filter if we are in root. In subfolders, we want the whole folder content so local filter works.
      const filterToSend = currentFolderIdRef.current === 'root' ? fileFilterRef.current : undefined;
      fetchFiles(currentFolderIdRef.current, undefined, filterToSend);
      // NOTE: fetchStorageBreakdown intentionally excluded from polling —
      // it scans every file in Drive and is too expensive for background use.
    };

    const startPolling = () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = setInterval(runPoll, POLL_MS);
    };

    const handleVisibilityChange = () => {
      if (document.hidden || !isAppActive) {
        // App went to background — stop polling to save battery
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      } else {
        // App came back to foreground — refresh immediately then restart poll
        runPoll();
        startPolling();
      }
    };

    startPolling();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, tokens, isAppActive]); // Restart/stop polling when active state changes

  // ── RENDER KEEP-ALIVE: Ping every 10 min to prevent cold starts ─────────
  // Render free tier sleeps after 15 min of inactivity causing 401/timeout
  // on next login. This silent ping keeps the server warm.
  useEffect(() => {
    if (!user || !isAppActive) return; // Only ping when logged in and active
    const KEEP_ALIVE_MS = 10 * 60 * 1000; // 10 minutes
    const ping = () => {
      if (document.hidden || !isAppActive) return; // Don't ping if app is in background
      fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: tokens ? { 'x-goog-tokens': JSON.stringify(tokens) } : {},
        credentials: 'include',
      }).catch(() => { }); // Silently ignore errors
    };
    const id = setInterval(ping, KEEP_ALIVE_MS);
    return () => clearInterval(id);
  }, [user, tokens, isAppActive]);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isDarkMode ? '#090D16' : '#F8FAFC');
    }
    localStorage.setItem('themeMode', themeMode);
    localStorage.setItem('darkMode', isDarkMode.toString());
  }, [themeMode, isDarkMode]);

  const handleHideFile = async (id: string) => {
    try {
      const headers: any = {};
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}/hide`, {
        method: 'POST',
        headers,
        credentials: 'include'
      });

      if (res.ok) {
        invalidateFolderCache();
        setFiles(prev => prev.filter(f => f.id !== id));
        setRecentFiles(prev => prev.filter(f => f.id !== id));
        fetchHiddenFiles();
        toast.success('File hidden');
      } else {
        const errText = await res.text();
        throw new Error(errText || 'Server returned an error');
      }
    } catch (err: any) {
      console.error('Error hiding file:', err);
      toast.error('Failed to hide file: ' + err.message);
    }
  };

  // Bulk unhide array
  const handleUnhideFiles = async (ids: string[]) => {
    try {
      const headers: any = {};
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const promises = ids.map(id => fetch(`${API_BASE_URL}/api/drive/files/${id}/unhide`, {
        method: 'POST',
        headers,
        credentials: 'include'
      }));

      await Promise.all(promises);

      // Update hidden files immediately locally
      invalidateFolderCache();
      setHiddenFiles(prev => prev.filter(f => !ids.includes(f.id)));
      fetchFiles(currentFolderId);
      fetchRecentFiles();
      toast.success(`${ids.length} files unhidden`);
    } catch (err) {
      console.error('Error unhiding files:', err);
      toast.error('Failed to unhide files');
    }
  };

  const handleDeleteFile = async (id: string) => {
    try {
      const headers: any = {};
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}`, {
        method: 'DELETE',
        headers,
        credentials: 'include'
      });

      if (res.ok) {
        invalidateFolderCache();
        setFiles(prev => prev.filter(f => f.id !== id));
        fetchRecentFiles();
        fetchTrash();

        // Use a 1.5s delay to let Google Drive index catch up, then fetch real counts
        setTimeout(() => {
          fetchStorage();
          fetchStorageBreakdown();
        }, 1500);

        toast.success('🗑️ Moved to Trash successfully!');
      }
    } catch (err) {
      console.error('Error deleting file:', err);
    }
  };

  const handleRestoreFile = async (id: string) => {
    try {
      const headers: any = {};
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}/restore`, {
        method: 'POST',
        headers,
        credentials: 'include'
      });

      if (res.ok) {
        invalidateFolderCache();
        setTrashedFiles(prev => prev.filter(f => f.id !== id));
        fetchFiles(currentFolderId);
        fetchRecentFiles();

        // Use a 1.5s delay to let Google Drive index catch up, then fetch real counts
        setTimeout(() => {
          fetchStorage();
          fetchStorageBreakdown();
        }, 1500);

        toast.success('🔄 File restored successfully!');
      }
    } catch (err) {
      console.error('Error restoring file:', err);
    }
  };

  const handlePermanentDelete = async (id: string) => {
    try {
      const headers: any = {};
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}/permanent`, {
        method: 'DELETE',
        headers,
        credentials: 'include'
      });

      if (res.ok) {
        invalidateFolderCache();
        setTrashedFiles(prev => prev.filter(f => f.id !== id));
        fetchStorageBreakdown();
        toast.success('💥 File permanently deleted!');
      }
    } catch (err) {
      console.error('Error permanent delete:', err);
    }
  };



  const checkUpdates = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/app/update-info?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        setUpdateInfo(data);
        if (isVersionOlder(CURRENT_VERSION, data.latestVersion)) {
          setShowUpdatePopup(true);
        } else {
          setShowUpdatePopup(false);
        }
      }
    } catch (err) {
      console.error('Failed to check for updates:', err);
    }
  }, []);

  useEffect(() => {
    // Check for updates on mount
    checkUpdates();

    // Request notification permission if native platform
    const requestNotificationPermission = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          const state = await UploadNotification.checkPermissions();
          if (state.notifications !== 'granted') {
            await UploadNotification.requestPermissions({ permissions: ['notifications'] });
          }
        }
      } catch (err) {
        console.error('Error requesting notification permission:', err);
      }
    };
    requestNotificationPermission();

    // Check launch intent on startup
    const checkLaunchIntent = async () => {
      try {
        if (Capacitor.isNativePlatform()) {
          const res = await UploadNotification.checkLaunchIntent();
          if (res && res.openTab === 'settings_history') {
            setActiveTab('settings');
            setDefaultOpenTransfers(true);
          }
        }
      } catch (err) {
        console.error('Error checking native launch intent:', err);
      }
    };
    checkLaunchIntent();
    syncCompletedTransfers();

    // Re-check intent and updates when app comes to foreground
    let appStateListener: any;
    if (Capacitor.isNativePlatform()) {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        setIsAppActive(isActive);
        if (isActive) {
          lastResumeTimeRef.current = Date.now();
          checkLaunchIntent();
          checkUpdates();
          syncCompletedTransfers();
        }
      }).then(l => appStateListener = l);
    }

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        lastResumeTimeRef.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Register active notification callbacks
    let notifListener: any;
    let uploadProgressListener: any;
    let uploadCompleteListener: any;
    let downloadCompleteListener: any;
    try {
      if (Capacitor.isNativePlatform()) {
        UploadNotification.addListener('onNotificationAction', (data: any) => {
          const { action, id } = data;
          if (action === 'pause') {
            handlePauseTransfer(id);
          } else if (action === 'resume') {
            handleResumeTransfer(id);
          } else if (action === 'cancel') {
            handleCancelTransfer(id);
          }
        }).then(l => notifListener = l);

        UploadNotification.addListener('onUploadProgress', (data: any) => {
          const { id, progress, speed, remainingSeconds } = data;
          setTransfers(prev => prev.map(t => t.id === id ? {
            ...t,
            progress: progress,
            speed: speed,
            remainingSeconds: remainingSeconds,
            status: progress === 100 ? 'completed' : 'uploading'
          } : t));
        }).then(l => uploadProgressListener = l);

        UploadNotification.addListener('onUploadComplete', () => {
          syncCompletedTransfers();
        }).then(l => uploadCompleteListener = l);

        UploadNotification.addListener('onDownloadComplete', () => {
          syncCompletedTransfers();
        }).then(l => downloadCompleteListener = l);
      }
    } catch (err) {
      console.error('Error registering native notification action listeners:', err);
    }

    return () => {
      if (appStateListener) appStateListener.remove();
      if (notifListener) notifListener.remove();
      if (uploadProgressListener) uploadProgressListener.remove();
      if (uploadCompleteListener) uploadCompleteListener.remove();
      if (downloadCompleteListener) downloadCompleteListener.remove();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleShareFile = async (idOrFile: string | FileItem) => {
    const targetId = typeof idOrFile === 'string' ? idOrFile : idOrFile?.id;
    const file = (typeof idOrFile === 'object' && idOrFile !== null)
      ? idOrFile
      : (files.find(f => f.id === targetId) || recentFiles.find(f => f.id === targetId));
    if (file) {
      setFileToShare(file);
      setSharingState('share');
    } else {
      toast.error('File not found for sharing');
    }
  };

  const handleTabChange = (tab: string) => {
    setCurrentFilter(tab);
    if (tab === 'all') {
      fetchFiles(currentFolderId);
    } else {
      // Switching to recent/starred/shared resets folder to root
      setBreadcrumb([{ id: 'root', name: 'My Drive' }]);
      setCurrentFolderId('root');
      currentFolderIdRef.current = 'root'; // keep ref in sync
      fetchFiles('root', undefined, tab);
    }
  };

  const performResumableUpload = (transferId: string, uploadUrl: string, file: File, nextByte: number, uploadToFolder: string) => {
    uploadSessionsRef.current[transferId] = { uploadUrl, file, currentFolderId: uploadToFolder };

    // 8MB chunk size to completely prevent bridge bottlenecks and excessive memory usage
    const CHUNK_SIZE = 8 * 1024 * 1024;
    const chunkStart = nextByte;
    const chunkEnd = Math.min(chunkStart + CHUNK_SIZE, file.size);
    const chunkLength = chunkEnd - chunkStart;
    const fileSlice = file.slice(chunkStart, chunkEnd);

    const xhr = new XMLHttpRequest();
    activeUploadsRef.current[transferId] = xhr;

    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Range', `bytes ${chunkStart}-${chunkEnd - 1}/${file.size}`);
    xhr.setRequestHeader('Content-Length', chunkLength.toString());
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    let startTime = Date.now();
    let lastLoaded = 0;
    let lastTime = startTime;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const now = Date.now();
        const timeDiff = (now - lastTime) / 1000;

        if (timeDiff > 0.3 || event.loaded === event.total) {
          const absoluteLoaded = chunkStart + event.loaded;
          const absoluteTotal = file.size;
          const bytesDiff = absoluteLoaded - (lastLoaded + chunkStart);
          
          const prevSpeed = uploadSpeedsRef.current[transferId] || 0;
          let speed = prevSpeed;
          let remainingSeconds = speed > 0 ? (absoluteTotal - absoluteLoaded) / speed : 0;
          
          const isRecentlyResumed = (now - lastResumeTimeRef.current) < 3000;
          if (!isRecentlyResumed) {
            const instantSpeed = timeDiff > 0 ? bytesDiff / timeDiff : 0;
            speed = prevSpeed === 0 ? instantSpeed : (0.15 * instantSpeed) + (0.85 * prevSpeed);
            uploadSpeedsRef.current[transferId] = speed;
            remainingSeconds = speed > 0 ? (absoluteTotal - absoluteLoaded) / speed : 0;
          }

          const progress = Math.round((absoluteLoaded / absoluteTotal) * 100);

          lastLoaded = event.loaded;
          lastTime = now;

          setTransfers(prev => prev.map(t => t.id === transferId ? {
            ...t,
            progress,
            speed,
            remainingSeconds,
            loaded: absoluteLoaded,
            total: absoluteTotal
          } : t));

          // Native notification progress
          try {
            if (Capacitor.isNativePlatform() && isNotificationEnabled) {
              const speedText = speed > 1048576 ? `${(speed / 1048576).toFixed(1)} MB/s` : `${(speed / 1024).toFixed(0)} KB/s`;
              const etaText = remainingSeconds > 60 ? `${Math.floor(remainingSeconds / 60)}m left` : `${Math.round(remainingSeconds)}s left`;

              UploadNotification.showProgressNotification({
                id: transferId,
                title: file.name,
                progress,
                speedText: `${speedText} • ${etaText}`,
                isPaused: false
              });
            }
          } catch { }
        }
      }
    };

    xhr.onload = () => {
      delete activeUploadsRef.current[transferId];
      if (xhr.status === 200 || xhr.status === 201 || xhr.status === 308) {
        if (xhr.status === 200 || xhr.status === 201 || chunkEnd >= file.size) {
          setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'completed', progress: 100 } : t));
          delete uploadSessionsRef.current[transferId];
          delete uploadSpeedsRef.current[transferId];

          try {
            if (Capacitor.isNativePlatform() && isNotificationEnabled) {
              UploadNotification.showSuccessNotification({
                id: transferId,
                title: file.name
              });
            }
          } catch { }

          const folderLabel = uploadToFolder === 'root' ? 'My Drive' : (breadcrumb[breadcrumb.length - 1]?.name || 'Folder');
          const histEntry = { id: transferId, name: file.name, folderId: uploadToFolder, folderName: folderLabel, date: new Date().toISOString(), size: file.size };
          try {
            const hist = JSON.parse(localStorage.getItem('drive_vault_upload_history') || '[]');
            hist.unshift(histEntry);
            localStorage.setItem('drive_vault_upload_history', JSON.stringify(hist.slice(0, 200)));
          } catch { }
          toast.success(`Uploaded ${file.name} to ${folderLabel}`);
          invalidateFolderCache(uploadToFolder);
          if (uploadToFolder === currentFolderIdRef.current) {
            fetchFiles(uploadToFolder, undefined, fileFilterRef.current);
          }
          fetchStorage();
          fetchStorageBreakdown();
          fetchRecentFiles();
          try {
            if (Capacitor.isNativePlatform()) {
              UploadNotification.stopForegroundService({ id: transferId }).catch(() => {});
            }
          } catch {}
        } else {
          // Google resumable redirect response indicates next chunk index range
          let rangeHeader = xhr.getResponseHeader('Range');
          let nextStart = chunkEnd;
          if (rangeHeader) {
            const parts = rangeHeader.split('-');
            if (parts.length > 1) {
              nextStart = parseInt(parts[1], 10) + 1;
            }
          }
          // Recursively push subsequent chunk
          performResumableUpload(transferId, uploadUrl, file, nextStart, uploadToFolder);
        }
      } else {
        delete uploadSpeedsRef.current[transferId];
        setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'error' } : t));
        toast.error(`Failed to upload ${file.name}`);
        try {
          if (Capacitor.isNativePlatform()) {
            UploadNotification.stopForegroundService({ id: transferId }).catch(() => {});
          }
        } catch {}
      }
    };

    xhr.onerror = () => {
      delete activeUploadsRef.current[transferId];
      delete uploadSpeedsRef.current[transferId];
      setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'error' } : t));
      toast.error(`Error uploading ${file.name}`);
      try {
        if (Capacitor.isNativePlatform()) {
          UploadNotification.stopForegroundService({ id: transferId }).catch(() => {});
        }
      } catch {}
    };

    xhr.onabort = () => {
      delete activeUploadsRef.current[transferId];
      delete uploadSpeedsRef.current[transferId];
      try {
        if (Capacitor.isNativePlatform()) {
          UploadNotification.stopForegroundService({ id: transferId }).catch(() => {});
        }
      } catch {}
    };

    xhr.send(fileSlice);
  };

  const handleUploadFileNatively = async (uri: string, name: string, size: number, targetFolderId?: string) => {
    const uploadToFolder = targetFolderId ?? currentFolderIdRef.current ?? 'root';
    const transferId = Math.random().toString(36).substring(7);

    setTransfers(prev => [...prev, {
      id: transferId,
      name: name,
      progress: 0,
      status: 'pending',
      type: 'upload'
    }]);
    setIsTransfersModalOpen(true);

    try {
      setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'uploading' } : t));

      const initRes = await fetch(`${API_BASE_URL}/api/drive/upload-init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(tokens ? { 'x-goog-tokens': JSON.stringify(tokens) } : {})
        },
        body: JSON.stringify({
          parentId: uploadToFolder,
          filename: name
        }),
        credentials: 'include'
      });

      if (!initRes.ok) throw new Error('Failed to initialize upload');
      const { targetFolderId: resolvedFolderId, accessToken } = await initRes.json();

      const sessionRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': 'application/octet-stream',
          'X-Upload-Content-Length': size.toString()
        },
        body: JSON.stringify({
          name: name,
          parents: [resolvedFolderId]
        })
      });

      if (!sessionRes.ok) throw new Error('Failed to start Google Drive upload session');
      const uploadUrl = sessionRes.headers.get('Location');
      if (!uploadUrl) throw new Error('No upload URL returned from Google');

      const folderLabel = uploadToFolder === 'root' ? 'My Drive' : (breadcrumb.find(b => b.id === uploadToFolder)?.name || breadcrumb[breadcrumb.length - 1]?.name || 'Folder');

      UploadNotification.uploadFileNatively({
        id: transferId,
        url: uploadUrl,
        uri: uri,
        filename: name,
        size: size,
        folderId: uploadToFolder,
        folderName: folderLabel
      }).then(() => {
        setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'completed', progress: 100 } : t));
        
        // Save to upload history
        const folderLabel = uploadToFolder === 'root' ? 'My Drive' : (breadcrumb.find(b => b.id === uploadToFolder)?.name || breadcrumb[breadcrumb.length - 1]?.name || 'Folder');
        const histEntry = { id: transferId, name: name, folderId: uploadToFolder, folderName: folderLabel, date: new Date().toISOString(), size: size };
        try {
          const hist = JSON.parse(localStorage.getItem('drive_vault_upload_history') || '[]');
          hist.unshift(histEntry);
          localStorage.setItem('drive_vault_upload_history', JSON.stringify(hist.slice(0, 200)));
        } catch { }

        toast.success(`Uploaded ${name} successfully!`);
        fetchFiles(currentFolderIdRef.current ?? 'root');
        fetchStorage();
        fetchStorageBreakdown();
        fetchRecentFiles();
      }).catch((err: any) => {
        console.error('Native upload failed:', err);
        setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'error' } : t));
        toast.error(`Upload failed: ${err.message || err}`);
      });

    } catch (err: any) {
      console.error('Failed to start native upload:', err);
      setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'error' } : t));
      toast.error(`Upload failed: ${err.message || err}`);
    }
  };

  const handleNativeUploadSelection = async (targetFolderId?: string) => {
    try {
      try {
        const permStatus = await UploadNotification.checkPermissions();
        if (permStatus.notifications !== 'granted') {
          await UploadNotification.requestPermissions();
        }
      } catch (e) {
        console.warn('Notification permission check/request failed:', e);
      }

      const selected = await UploadNotification.selectFileNatively();
      if (!selected || !selected.uri) {
        throw new Error('No file selected');
      }
      handleUploadFileNatively(selected.uri, selected.name, selected.size, targetFolderId);
    } catch (err: any) {
      console.error('Native file selection failed:', err);
      if (err.message && err.message !== 'File selection cancelled') {
        toast.error('File selection failed: ' + err.message);
      }
    }
  };

  const handleUploadFile = async (file: File, relativePath?: string, targetFolderId?: string) => {
    const uploadToFolder = targetFolderId ?? currentFolderIdRef.current ?? 'root';
    const transferId = Math.random().toString(36).substring(7);

    setTransfers(prev => [...prev, {
      id: transferId,
      name: file.name,
      progress: 0,
      status: 'pending',
      type: 'upload'
    }]);
    setIsTransfersModalOpen(true);

    try {
      setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'uploading' } : t));

      const initRes = await fetch(`${API_BASE_URL}/api/drive/upload-init`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(tokens ? { 'x-goog-tokens': JSON.stringify(tokens) } : {})
        },
        body: JSON.stringify({
          parentId: uploadToFolder,
          relativePath: relativePath,
          filename: file.name
        }),
        credentials: 'include'
      });

      if (!initRes.ok) throw new Error('Failed to initialize upload');
      const { targetFolderId, accessToken } = await initRes.json();

      const sessionRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': file.type || 'application/octet-stream',
          'X-Upload-Content-Length': file.size.toString()
        },
        body: JSON.stringify({
          name: file.name,
          parents: [targetFolderId]
        })
      });

      if (!sessionRes.ok) throw new Error('Failed to start Google Drive upload session');
      const uploadUrl = sessionRes.headers.get('Location');
      if (!uploadUrl) throw new Error('No upload URL returned from Google');

      try {
        if (Capacitor.isNativePlatform()) {
          await UploadNotification.startForegroundService({ id: transferId });
        }
      } catch (err) {
        console.warn('Failed to start native foreground service for upload:', err);
      }

      performResumableUpload(transferId, uploadUrl, file, 0, uploadToFolder);
    } catch (err) {
      console.error('Error initiating upload:', err);
      setTransfers(prev => prev.map(t => t.id === transferId ? { ...t, status: 'error' } : t));
      toast.error(`Error uploading ${file.name}`);
      try {
        if (Capacitor.isNativePlatform()) {
          await UploadNotification.stopForegroundService({ id: transferId });
        }
      } catch {}
    }
  };

  const handlePauseTransfer = (id: string) => {
    const xhr = activeUploadsRef.current[id];
    if (xhr) {
      xhr.abort();
    }
    setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'paused' } : t));

    try {
      if (Capacitor.isNativePlatform() && isNotificationEnabled) {
        const transfer = transfers.find(t => t.id === id);
        UploadNotification.showProgressNotification({
          id,
          title: transfer?.name || 'File Upload',
          progress: transfer?.progress || 0,
          speedText: 'Paused',
          isPaused: true
        });
      }
    } catch { }
  };

  const handleResumeTransfer = async (id: string) => {
    const session = uploadSessionsRef.current[id];
    if (!session) {
      toast.error('Cannot resume: Upload session expired');
      return;
    }

    setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'uploading' } : t));

    try {
      if (Capacitor.isNativePlatform()) {
        await UploadNotification.startForegroundService({ id });
      }
    } catch (err) {
      console.warn('Failed to start native foreground service for resume:', err);
    }

    try {
      if (Capacitor.isNativePlatform() && isNotificationEnabled) {
        UploadNotification.showProgressNotification({
          id,
          title: session.file.name,
          progress: transfers.find(t => t.id === id)?.progress || 0,
          speedText: 'Resuming...',
          isPaused: false
        });
      }
    } catch { }

    try {
      const checkRes = await fetch(session.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Range': `bytes */${session.file.size}`
        }
      });

      if (checkRes.status === 200 || checkRes.status === 201) {
        setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'completed', progress: 100 } : t));
        delete uploadSessionsRef.current[id];
        toast.success(`Uploaded ${session.file.name}`);
        try {
          if (Capacitor.isNativePlatform()) {
            await UploadNotification.stopForegroundService({ id });
          }
        } catch {}
        return;
      }

      let nextByte = 0;
      if (checkRes.status === 308) {
        const rangeHeader = checkRes.headers.get('Range');
        if (rangeHeader) {
          const match = rangeHeader.match(/bytes=0-(\d+)/);
          if (match && match[1]) {
            nextByte = parseInt(match[1]) + 1;
          }
        }
      } else {
        throw new Error('Google resumed upload status check failed');
      }

      performResumableUpload(id, session.uploadUrl, session.file, nextByte, session.currentFolderId);
    } catch (err) {
      console.error('Error resuming transfer:', err);
      setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'error' } : t));
      toast.error(`Error resuming upload of ${session.file.name}`);
      try {
        if (Capacitor.isNativePlatform()) {
          await UploadNotification.stopForegroundService({ id });
        }
      } catch {}
    }
  };

  const handleCancelTransfer = (id: string) => {
    const xhr = activeUploadsRef.current[id];
    if (xhr) {
      xhr.abort();
    }
    setTransfers(prev => prev.map(t => t.id === id ? { ...t, status: 'error', name: `${t.name} (Cancelled)` } : t));
    delete uploadSessionsRef.current[id];

    try {
      if (Capacitor.isNativePlatform()) {
        UploadNotification.cancelNotification({ id });
      }
    } catch { }
    toast.error('Upload cancelled');
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (Capacitor.isNativePlatform()) return;
    dragCounter.current++;
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      setIsGlobalDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (Capacitor.isNativePlatform()) return;
    dragCounter.current--;
    if (dragCounter.current === 0) {
      setIsGlobalDragging(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (Capacitor.isNativePlatform()) return;

    setIsGlobalDragging(false);
    dragCounter.current = 0;

    if (!e.dataTransfer) return;

    const items = e.dataTransfer.items;
    if (!items || items.length === 0) return;

    const traverseFileTree = async (item: any, path: string = '') => {
      if (item.isFile) {
        item.file((file: File) => {
          handleUploadFile(file, path + file.name);
        });
      } else if (item.isDirectory) {
        const dirReader = item.createReader();
        const readEntries = () => {
          dirReader.readEntries(async (entries: any[]) => {
            if (entries.length > 0) {
              for (const entry of entries) {
                await traverseFileTree(entry, path + item.name + '/');
              }
              readEntries(); // Read more entries if directory is large
            }
          });
        };
        readEntries();
      }
    };

    for (let i = 0; i < items.length; i++) {
      const item = items[i].webkitGetAsEntry();
      if (item) {
        traverseFileTree(item);
      }
    }
  };

  const handleCreateFolder = async (name: string, targetFolderId?: string) => {
    try {
      const parentId = targetFolderId || currentFolderId;
      const headers: any = { 'Content-Type': 'application/json' };
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/folders`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name, parentId }),
        credentials: 'include'
      });

      if (res.ok) {
        const newFolder = await res.json();
        const mapped = mapDriveFiles([newFolder])[0];
        if (parentId === currentFolderIdRef.current) {
          setFiles(prev => [mapped, ...prev]);
        }
        invalidateFolderCache(parentId);
        toast.success(`📁 Folder "${name}" created successfully!`);
        fetchStorage();
        fetchStorageBreakdown();
        // Delay fetch slightly to allow Google Drive indexing to update the category counts reliably
        setTimeout(() => {
          fetchStorageBreakdown();
        }, 1500);
      }
    } catch (err) {
      console.error('Error creating folder:', err);
      toast.error('❌ Failed to create folder');
    }
  };

  const handleRenameFile = async (id: string, newName: string) => {
    try {
      const headers: any = { 'Content-Type': 'application/json' };
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: newName }),
        credentials: 'include'
      });

      if (res.ok) {
        const updatedFile = await res.json();
        const mapped = mapDriveFiles([updatedFile])[0];
        invalidateFolderCache();
        setFiles(prev => prev.map(f => f.id === id ? { ...f, name: mapped.name } : f));
        setRecentFiles(prev => prev.map(f => f.id === id ? { ...f, name: mapped.name } : f));
        toast.success(`✏️ Renamed to "${newName}" successfully!`);
      }
    } catch (err) {
      console.error('Error renaming file:', err);
      toast.error('❌ Failed to rename');
    }
  };

  const handleStarFile = async (id: string, starred: boolean) => {
    try {
      const headers: any = { 'Content-Type': 'application/json' };
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}/star`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ starred }),
        credentials: 'include'
      });

      if (res.ok) {
        invalidateFolderCache();
        setFiles(prev => prev.map(f => f.id === id ? { ...f, starred } : f));
        setRecentFiles(prev => prev.map(f => f.id === id ? { ...f, starred } : f));
        toast.success(starred ? '⭐ Added to Starred!' : '🌟 Removed from Starred!');
      }
    } catch (err) {
      console.error('Error starring file:', err);
      toast.error('❌ Failed to update star');
    }
  };

  const handleMoveFile = async (newParentId: string, ids?: string[]) => {
    const targetIds = ids || (fileToMove ? [fileToMove.id] : []);
    if (targetIds.length === 0) return;

    const moveCount = targetIds.length;
    let successCount = 0;

    const performMove = async (id: string) => {
      const headers: any = { 'Content-Type': 'application/json' };
      if (tokens) headers['x-goog-tokens'] = JSON.stringify(tokens);

      const res = await fetch(`${API_BASE_URL}/api/drive/files/${id}/move`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          newParentId,
          oldParentId: 'root' // Server handles picking up correct old parents if needed, but 'root' is safe fallback
        }),
        credentials: 'include'
      });
      return res.ok;
    };

    try {
      if (moveCount > 1) toast.loading(`📦 Moving ${moveCount} items...`, { id: 'move-toast' });

      for (const id of targetIds) {
        const success = await performMove(id);
        if (success) successCount++;
      }

      if (successCount > 0) {
        invalidateFolderCache();
        setFiles(prev => prev.filter(f => !targetIds.includes(f.id)));
        setRecentFiles(prev => prev.filter(f => !targetIds.includes(f.id)));
        fetchStorage();
        fetchStorageBreakdown();
        if (moveCount > 1) {
          toast.success(`📦 Moved ${successCount} items successfully!`, { id: 'move-toast' });
        } else {
          toast.success('📦 File moved successfully!');
        }
      } else {
        if (moveCount > 1) toast.error('❌ Failed to move items', { id: 'move-toast' });
        else toast.error('❌ Failed to move file');
      }
    } catch (err) {
      console.error('Error moving files:', err);
      toast.error('Failed to move items');
    } finally {
      setIsMoveOpen(false);
      setFileToMove(null);
    }
  };

  const handleLogout = async () => {
    setIsSigningOut(true);
    setSignOutTitle('Signing out...');
    setSignOutSubtitle('Clearing secure session & cache...');

    const startTime = Date.now();
    try {
      const headers: any = {};
      if (tokens) {
        headers['x-goog-tokens'] = JSON.stringify(tokens);
      }
      await fetch(`${API_BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers,
        credentials: 'include'
      }).catch(() => {});
    } catch (e) {
      console.warn('Logout request failed:', e);
    }

    if (Capacitor.isNativePlatform()) {
      try {
        const { GoogleSignIn } = await import('@capawesome/capacitor-google-sign-in');
        await GoogleSignIn.signOut().catch(console.error);
      } catch (e) {}
    }

    // Match Android app: ensure at least 850ms for smooth spinner animation and transition
    const elapsed = Date.now() - startTime;
    if (elapsed < 850) {
      await new Promise(r => setTimeout(r, 850 - elapsed));
    }

    localStorage.removeItem('drive_vault_user');
    localStorage.removeItem('drive_vault_tokens');
    sessionStorage.removeItem('drive_vault_active_tab');
    sessionStorage.removeItem('drive_vault_current_folder_id');
    sessionStorage.removeItem('drive_vault_breadcrumb');
    sessionStorage.removeItem('drive_vault_file_filter');

    // Reset React state variables back to defaults on logout
    setFiles([]);
    setRecentFiles([]);
    setActiveTab('home');
    setCurrentFolderId('root');
    setBreadcrumb([{ id: 'root', name: 'My Drive' }]);
    setFileFilter('all');
    setTokens(null);
    setUser(null);

    setTimeout(() => {
      setIsSigningOut(false);
      toast.success('Signed out successfully');
    }, 200);
  };

  const handleSwitchAccount = async () => {
    // ── NATIVE (Android / iOS) ────────────────────────────────────────────
    if (Capacitor.isNativePlatform()) {
      try {
        toast.info('Opening account chooser...');

        // Dynamically load GoogleSignIn
        const { GoogleSignIn } = await import('@capawesome/capacitor-google-sign-in');

        // Clear native google sign in cached account session first so chooser always pops up
        await GoogleSignIn.signOut().catch(() => { });

        await GoogleSignIn.initialize({
          clientId: '443871816940-j8ifmrgsd4f0s1to4bttjm3uh93ujl2l.apps.googleusercontent.com',
          scopes: [
            'https://www.googleapis.com/auth/drive',
            'https://www.googleapis.com/auth/userinfo.email',
            'https://www.googleapis.com/auth/userinfo.profile',
          ],
        });

        const result = await GoogleSignIn.signIn();
        if (!result.serverAuthCode) throw new Error('No serverAuthCode returned from Google');

        setIsLoading(true);
        const response = await fetch(`${API_BASE_URL}/api/auth/native`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: result.serverAuthCode }),
        });

        if (!response.ok) {
          throw new Error('Token exchange failed on server');
        }

        const authData = await response.json();
        setTokens(authData.tokens);
        localStorage.setItem('drive_vault_tokens', JSON.stringify(authData.tokens));
        setUser(authData.user);
        localStorage.setItem('drive_vault_user', JSON.stringify(authData.user));
        setIsLoading(false);
        toast.success(`Successfully switched to ${authData.user.name || 'new account'}`);

        // Reload files for the new account
        fetchUser(authData.tokens);
      } catch (error: any) {
        console.error('[Native Switch Account] Error:', error);
        setIsLoading(false);
        toast.error('Switch account failed: ' + (error.message || 'Unknown error'));
      }
      return;
    }

    // ── WEB (Browser popup with prompt=select_account) ─────────────────────
    try {
      toast.info('Opening account chooser...');
      // Open popup immediately to bypass popup blockers
      const popup = window.open('', 'google_oauth', 'width=600,height=700');
      if (!popup) {
        toast.error('Popup was blocked. Please allow popups for this site.');
        return;
      }

      const response = await fetch(`${API_BASE_URL}/api/auth/url`);
      if (!response.ok) {
        popup.close();
        throw new Error('Could not get auth URL from server');
      }
      const { url } = await response.json();

      // Ensure select_account is enforced in the web URL
      const forceSelectUrl = url.includes('prompt=')
        ? url.replace(/prompt=[a-zA-Z_]+/, 'prompt=select_account')
        : `${url}&prompt=select_account`;

      popup.location.href = forceSelectUrl;
    } catch (error) {
      console.error('[Web Switch Account] Error:', error);
      toast.error('Failed to initiate account switcher');
    }
  };

  if (!isUnlocked) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-20 h-20 bg-blue-600 rounded-[1.8rem] flex items-center justify-center mb-6 shadow-lg shadow-blue-500/20">
          <svg viewBox="0 0 108 108" className="w-12 h-12 text-white" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M54 20L84 37V71L54 88L24 71V37L54 20Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
            <path d="M39 64C36 64 34 61.5 34 58.5C34 55.5 36.5 53 39.5 53C40 53 41 53 42 54C43 49 48 46 53 46C57 46 61 49 62 53C62.5 53 63 53 63.5 53C66.5 53 69 55.5 69 58.5C69 61.5 66.5 64 63.5 64H39Z" fill="currentColor" />
            <circle cx="54" cy="31" r="3" fill="currentColor" fillOpacity="0.5" />
          </svg>
        </div>
        <h1 className="text-2xl font-black text-slate-900 dark:text-white mb-2">App Locked</h1>
        <p className="text-slate-500 dark:text-slate-400 text-center mb-10 text-sm font-medium">Please authenticate to access your Drive Vault</p>
        <button
          onClick={checkBiometric}
          className="rounded-2xl px-10 h-14 bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xl shadow-blue-500/30 transition-all active:scale-95"
        >
          Unlock App
        </button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-sans transition-colors">
        <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin mb-4"></div>
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">Loading Drive Vault...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Login 
          onLoginSuccess={fetchUser} 
          isDarkMode={isDarkMode} 
          onToggleTheme={() => handleSetIsDarkMode(!isDarkMode)} 
        />
        <SignOutLoadingDialog
          visible={isSigningOut}
          title={signOutTitle}
          subtitle={signOutSubtitle}
        />
        <Toaster
          theme={isDarkMode ? 'dark' : 'light'}
          position="top-center"
          richColors
          closeButton
          toastOptions={{
            style: {
              background: isDarkMode ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
              backdropFilter: 'blur(16px)',
              border: isDarkMode ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
              color: isDarkMode ? '#fff' : '#0f172a',
              borderRadius: '16px',
              boxShadow: isDarkMode ? '0 20px 25px -5px rgba(0, 0, 0, 0.5)' : '0 10px 25px -5px rgba(0, 0, 0, 0.1)',
              fontSize: '14px',
              fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
              padding: '12px 16px'
            }
          }}
        />
      </>
    );
  }

  const handleCategoryClick = (type: string) => {
    setFileFilter(type);
    setCurrentFolderId('root');
    const catName = type.charAt(0).toUpperCase() + type.slice(1);
    setBreadcrumb([
      { id: 'root', name: 'My Drive' },
      { id: `cat_${type}`, name: catName }
    ]);
    fetchFiles('root', undefined, type); // Pass type so backend searches ALL Drive by mimeType
    setActiveTab('files');
  };

  const handleNavigateToFiles = (targetFolderId?: string, openFile?: FileItem) => {
    setActiveTab('files');
    if (targetFolderId) {
      const folderName = recentFiles.find(f => f.id === targetFolderId)?.name || 'Folder';
      navigateToFolder(targetFolderId, folderName);
    } else if (openFile) {
      setFileFilter('all');
      fileFilterRef.current = 'all';
      if (openFile.parents && openFile.parents.length > 0) {
        const parentId = openFile.parents[0];
        navigateToFolder(parentId, 'My Folder');
      } else {
        navigateToFolder('root', 'My Drive');
      }
      setAutoOpenFile(openFile);
    }
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'home':
        return (
          <Dashboard
            user={user}
            tokens={tokens}
            files={recentFiles}
            storageInfo={storageInfo}
            storageBreakdown={storageBreakdown}
            categorySyncState={categorySyncState}
            onUpload={handleUploadFile}
            onNativeUpload={handleNativeUploadSelection}
            setActiveTab={setActiveTab}
            onRefreshStorage={async () => {
              await Promise.allSettled([
                fetchStorage(undefined, true),
                fetchStorageBreakdown(undefined, true),
                fetchRecentFiles(undefined, true),
                fetchFiles(currentFolderIdRef.current ?? 'root', undefined, fileFilterRef.current === 'all' ? undefined : fileFilterRef.current, true)
              ]);
            }}
            onCategoryClick={handleCategoryClick}
            onCreateFolder={handleCreateFolder}
            onRename={handleRenameFile}
            onDelete={handleDeleteFile}
            onShare={handleShareFile}
            onHide={handleHideFile}
            onStar={handleStarFile}
            onMove={(ids, targetFolderId) => {
              const idList = Array.isArray(ids) ? ids : [ids];
              if (targetFolderId) {
                handleMoveFile(targetFolderId, idList);
              } else {
                const file = recentFiles.find(f => f.id === idList[0]);
                if (file) {
                  setFileToMove(file);
                  setIsMoveOpen(true);
                }
              }
            }}
            onNavigateToFiles={handleNavigateToFiles}
            isDownloadEnabled={isDownloadEnabled}
            onShowInfo={handleShowInfo}
            activeTransfersCount={totalActiveTransfers}
            onTransfersClick={() => setIsTransfersModalOpen(true)}
            activeDownloads={activeDownloads}
            setActiveDownloads={setActiveDownloads}
          />
        );
      case 'files':
        return (
          <FileExplorer
            files={files}
            tokens={tokens}
            breadcrumb={breadcrumb}
            filterType={fileFilter}
            isFilesLoading={isFilesLoading}
            onFilterChange={(newType) => {
              setFileFilter(newType);
              fileFilterRef.current = newType;
              if (currentFolderId === 'root') {
                if (newType === 'all') {
                  setBreadcrumb([{ id: 'root', name: 'My Drive' }]);
                  fetchFiles('root', undefined, undefined);
                } else {
                  const catName = newType.charAt(0).toUpperCase() + newType.slice(1);
                  setBreadcrumb([
                    { id: 'root', name: 'My Drive' },
                    { id: `cat_${newType}`, name: catName }
                  ]);
                  fetchFiles('root', undefined, newType);
                }
              }
            }}
            onNavigate={navigateToFolder}
            onDelete={handleDeleteFile}
            onUpload={handleUploadFile}
            onNativeUpload={handleNativeUploadSelection}
            onCreateFolder={handleCreateFolder}
            onRename={handleRenameFile}
            onShare={handleShareFile}
            onTabChange={handleTabChange}
            onStar={handleStarFile}
            onMove={(ids, targetFolderId) => {
              const idList = Array.isArray(ids) ? ids : [ids];
              if (targetFolderId) {
                handleMoveFile(targetFolderId, idList);
              } else {
                const file = files.find(f => f.id === idList[0]);
                if (file) {
                  setFileToMove(file);
                  setIsMoveOpen(true);
                }
              }
            }}
            onHide={handleHideFile}
            activeSubTab={currentFilter}
            isDownloadEnabled={isDownloadEnabled}
            onShowInfo={handleShowInfo}
            autoOpenFile={autoOpenFile}
            onClearAutoOpenFile={() => setAutoOpenFile(null)}
            activeDownloads={activeDownloads}
            setActiveDownloads={setActiveDownloads}
            onCancelDownload={handleCancelDownload}
            activeTransfersCount={totalActiveTransfers}
            onTransfersClick={() => setIsTransfersModalOpen(true)}
          />
        );

      case 'settings':
        return (
          <Settings
            user={user}
            setUser={setUser}
            isDarkMode={isDarkMode}
            setIsDarkMode={handleSetIsDarkMode}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            onLogout={handleLogout}
            trashedFiles={trashedFiles}
            hiddenFiles={hiddenFiles}
            onRestore={handleRestoreFile}
            onUnhide={handleUnhideFiles}
            onPermanentDelete={handlePermanentDelete}
            transfers={transfers}
            onClearTransfers={() => setTransfers([])}
            isDownloadEnabled={isDownloadEnabled}
            setIsDownloadEnabled={(val) => {
              setIsDownloadEnabled(val);
              localStorage.setItem('drive_vault_download_permission', val.toString());
            }}
            isNotificationEnabled={isNotificationEnabled}
            setIsNotificationEnabled={handleToggleNotification}
            onCancelTransfer={handleCancelTransfer}
            onPauseTransfer={handlePauseTransfer}
            onResumeTransfer={handleResumeTransfer}
            onOpenTransfers={() => setIsTransfersModalOpen(true)}
            defaultOpenTransfers={defaultOpenTransfers}
            onCloseTransfers={() => setDefaultOpenTransfers(false)}
            currentVersion={CURRENT_VERSION}
            updateInfo={updateInfo}
            onSwitchAccount={handleSwitchAccount}
            activeDownloads={activeDownloads}
            onCancelDownload={handleCancelDownload}
            onPauseDownload={handlePauseDownload}
            onResumeDownload={handleResumeDownload}
          />
        );
      default:
        return <Dashboard
          user={user}
          tokens={tokens}
          files={files}
          recentFiles={recentFiles}
          storageInfo={storageInfo}
          storageBreakdown={storageBreakdown}
          categorySyncState={categorySyncState}
          onUpload={handleUploadFile}
          onNativeUpload={handleNativeUploadSelection}
          setActiveTab={setActiveTab}
          onRefreshStorage={async () => {
            await Promise.allSettled([
              fetchStorage(undefined, true),
              fetchStorageBreakdown(undefined, true),
              fetchRecentFiles(undefined, true),
              fetchFiles(currentFolderIdRef.current ?? 'root', undefined, fileFilterRef.current === 'all' ? undefined : fileFilterRef.current, true)
            ]);
          }}
          onDelete={handleDeleteFile}
          onShare={handleShareFile}
          onStar={handleStarFile}
          onMove={(ids, targetFolderId) => {
            const idList = Array.isArray(ids) ? ids : [ids];
            if (targetFolderId) {
              handleMoveFile(targetFolderId, idList);
            } else {
              const file = recentFiles.find(f => f.id === idList[0]);
              if (file) {
                setFileToMove(file);
                setIsMoveOpen(true);
              }
            }
          }}
          onShowInfo={handleShowInfo}
        />;
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 selection:bg-blue-100 transition-colors duration-300"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div className="flex flex-col md:flex-row min-h-screen overflow-hidden">
        {/* Desktop Sidebar */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={(tab) => {
            if (tab === 'files') {
              setFileFilter('all');
              setCurrentFolderId('root');
              setBreadcrumb([{ id: 'root', name: 'My Drive' }]);
              fetchFiles('root');
            }
            setActiveTab(tab);
          }}
          user={user}
          onLogout={handleLogout}
          onSwitchAccount={handleSwitchAccount}
        />

        {/* Main Content Area */}
        <main
          ref={mainScrollRef}
          className="flex-1 relative flex flex-col min-h-screen md:max-h-screen overflow-y-auto w-full md:bg-white dark:md:bg-slate-900 md:shadow-2xl md:shadow-slate-200/50 dark:md:shadow-none"
        >
          {/* Mobile centered container look for mobile widths, full width for desktop widths */}
          <div className="w-full max-w-md mx-auto md:max-w-none md:mx-0 flex-1 flex flex-col">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="flex-1 flex flex-col"
              >
                {renderContent()}
              </motion.div>
            </AnimatePresence>
            <div className="h-24 md:hidden shrink-0" /> {/* Spacer for bottom nav */}
          </div>
        </main>

        <BottomNav activeTab={activeTab} setActiveTab={(tab) => {
          if (tab === 'files') {
            // Reset filter to ALL when nav-bar Files is tapped directly
            setFileFilter('all');
            setCurrentFolderId('root');
            setBreadcrumb([{ id: 'root', name: 'My Drive' }]);
            fetchFiles('root');
          }
          setActiveTab(tab);
        }} />



        <MoveDialog
          isOpen={isMoveOpen}
          onClose={() => {
            setIsMoveOpen(false);
            setTimeout(() => setFileToMove(null), 200);
          }}
          onConfirm={handleMoveFile}
          file={fileToMove}
          folders={files.filter(f => f.type === 'folder')}
          currentFolderId={currentFolderId}
        />

        <ShareDialog
          isOpen={sharingState === 'share'}
          onClose={() => {
            setSharingState('idle');
            setTimeout(() => setFileToShare(null), 200);
          }}
          onManageAccess={() => setSharingState('manage')}
          file={fileToShare}
          tokens={tokens}
        />

        <ManageAccessDialog 
          isOpen={sharingState === 'manage'}
          onClose={() => {
            setSharingState('share');
          }}
          file={fileToShare}
          tokens={tokens}
          user={user}
        />

        <InfoDialog
          isOpen={isInfoOpen}
          onClose={() => {
            setIsInfoOpen(false);
            setTimeout(() => setFileForInfo(null), 200);
          }}
          file={fileForInfo}
          breadcrumb={breadcrumb}
        />

        {/* ── UNIFIED TRANSFERS MODAL (matches Android TransfersBottomSheet) ── */}
        <TransfersModal
          isOpen={isTransfersModalOpen}
          onClose={() => setIsTransfersModalOpen(false)}
          activeUploads={transfers}
          activeDownloads={activeDownloads}
          onPauseUpload={handlePauseTransfer}
          onResumeUpload={handleResumeTransfer}
          onCancelUpload={handleCancelTransfer}
          onPauseDownload={handlePauseDownload}
          onResumeDownload={handleResumeDownload}
          onCancelDownload={handleCancelDownload}
          onClearCompletedTransfers={() => {
            setTransfers(prev => prev.filter(t => t.status !== 'completed'));
          }}
        />

        {/* ── SIGN-OUT LOADING SPINNER DIALOG (matches Android SignOutLoadingDialog.kt) ── */}
        <SignOutLoadingDialog
          visible={isSigningOut}
          title={signOutTitle}
          subtitle={signOutSubtitle}
        />
      </div>

      {/* ── BLOCKING FORCE-UPDATE POPUP ── */}
      <AnimatePresence>
        {Capacitor.isNativePlatform() && showUpdatePopup && updateInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            className="fixed inset-0 z-[10000] bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-6"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 15 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800/80 rounded-[2.5rem] shadow-2xl p-6 md:p-8 max-w-sm w-full text-center space-y-6"
            >
              <div className="w-20 h-20 bg-blue-500/10 dark:bg-blue-500/20 rounded-full flex items-center justify-center text-blue-500 mx-auto animate-[pulse_2s_infinite]">
                <Cloud size={40} className="animate-[bounce_2s_infinite]" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">Update Required</h2>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  A new version of DriveVault is available. Please update to continue.
                </p>
              </div>

              <button
                onClick={() => {
                  if (updateInfo && updateInfo.apkUrl) {
                    window.open(updateInfo.apkUrl, '_system');
                  }
                }}
                className="w-full h-14 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 active:scale-95 transition-all text-white font-bold rounded-2xl shadow-lg shadow-blue-500/20 text-md flex items-center justify-center gap-2"
              >
                Update Now
              </button>

              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                v{CURRENT_VERSION} ➔ v{updateInfo.latestVersion}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <Toaster
        theme={isDarkMode ? 'dark' : 'light'}
        position="top-center"
        richColors
        closeButton
        toastOptions={{
          style: {
            background: isDarkMode ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
            backdropFilter: 'blur(16px)',
            border: isDarkMode ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
            color: isDarkMode ? '#fff' : '#0f172a',
            borderRadius: '16px',
            boxShadow: isDarkMode ? '0 20px 25px -5px rgba(0, 0, 0, 0.5)' : '0 10px 25px -5px rgba(0, 0, 0, 0.1)',
            fontSize: '14px',
            fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
            padding: '12px 16px'
          }
        }}
      />

      {/* Global Drag & Drop Overlay */}
      {isGlobalDragging && (
        <div className="fixed inset-0 z-[9999] bg-blue-500/20 backdrop-blur-md flex items-center justify-center pointer-events-none transition-all">
          <div className="bg-white dark:bg-slate-900 p-10 rounded-[3rem] shadow-2xl flex flex-col items-center border-4 border-blue-500 border-dashed">
            <div className="w-24 h-24 bg-blue-500/20 rounded-full flex items-center justify-center text-blue-500 animate-bounce mb-6">
              <Cloud size={48} />
            </div>
            <h2 className="text-3xl font-black text-slate-900 dark:text-white mb-2">Drop to Upload</h2>
            <p className="text-slate-500 font-medium">Release your files to upload them instantly</p>
          </div>
        </div>
      )}
    </div>
  );
}



