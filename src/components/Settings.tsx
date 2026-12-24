import React, { useState, useEffect } from 'react';
import { User, Bell, Shield, Cloud, Info, LogOut, ChevronRight, Moon, Sun, Trash2, RefreshCw, X, CheckCircle, EyeOff, Eye, History, Database, Loader2, Pause, Play, ChevronDown, Download, Zap, Activity, Wifi, AlertCircle, Laptop, LifeBuoy, FileText, ShieldCheck, ExternalLink, MessageSquare } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { FileItem } from '../types';
import { Button } from '@/components/ui/button';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Capacitor } from '@capacitor/core';
import { isCloudflareEdgeEnabled, setCloudflareEdgeEnabled, pingCloudflareWorker, pingRenderBackend, CLOUDFLARE_WORKER_URL } from '../services/edgeStreamService';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://g-drive-vault-api.onrender.com';

import { TransferState } from './TransferManager';
const isVersionOlder = (current: string, latest: string): boolean => {
  const cParts = current.split('.').map(Number);
  const lParts = latest.split('.').map(Number);
  for (let i = 0; i < Math.max(cParts.length, lParts.length); i++) {
    const cVal = cParts[i] || 0;
    const lVal = lParts[i] || 0;
    if (lVal > cVal) return true;
    if (cVal > lVal) return false;
  }
  return false;
};

interface SettingsProps {
  user: any;
  setUser?: (user: any) => void;
  isDarkMode?: boolean;
  setIsDarkMode?: (val: boolean) => void;
  themeMode?: 'system' | 'light' | 'dark';
  setThemeMode?: (mode: 'system' | 'light' | 'dark') => void;
  onLogout: () => void;
  trashedFiles: FileItem[];
  hiddenFiles: FileItem[];
  onRestore: (id: string) => void;
  onUnhide: (ids: string[]) => void;
  onPermanentDelete: (id: string) => void;
  transfers: TransferState[];
  onClearTransfers: () => void;
  isDownloadEnabled: boolean;
  setIsDownloadEnabled: (val: boolean) => void;
  isNotificationEnabled: boolean;
  setIsNotificationEnabled: (val: boolean) => void;
  onCancelTransfer?: (id: string) => void;
  onPauseTransfer?: (id: string) => void;
  onResumeTransfer?: (id: string) => void;
  defaultOpenTransfers?: boolean;
  onCloseTransfers?: () => void;
  onOpenTransfers?: () => void;
  currentVersion?: string;
  updateInfo?: any;
  onSwitchAccount?: () => void;
  activeDownloads?: any[];
  onCancelDownload?: (id: string) => void;
  onPauseDownload?: (id: string) => void;
  onResumeDownload?: (id: string) => void;
}

export default function Settings({ user, setUser, isDarkMode = false, setIsDarkMode, themeMode: propThemeMode, setThemeMode: propSetThemeMode, onLogout, trashedFiles, hiddenFiles, onRestore, onUnhide, onPermanentDelete, transfers, onClearTransfers, isDownloadEnabled, setIsDownloadEnabled, isNotificationEnabled, setIsNotificationEnabled, onCancelTransfer, onPauseTransfer, onResumeTransfer, defaultOpenTransfers, onCloseTransfers, onOpenTransfers, currentVersion = '1.0.0', updateInfo, onSwitchAccount, activeDownloads = [], onCancelDownload, onPauseDownload, onResumeDownload }: SettingsProps) {
  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
      </div>
    );
  }

  const [isTrashOpen, setIsTrashOpen] = useState(false);
  const [isHiddenOpen, setIsHiddenOpen] = useState(false);
  const [isTransfersOpen, setIsTransfersOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSecurityOpen, setIsSecurityOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [cfEdgeEnabled, setCfEdgeEnabled] = useState(isCloudflareEdgeEnabled());
  const [cfLatency, setCfLatency] = useState<any>({ status: 'active', message: 'Ready' });
  const [renderLatency, setRenderLatency] = useState<any>({ status: 'active', message: 'Ready' });
  const [isTestingLatency, setIsTestingLatency] = useState(false);

  const currentThemeMode: 'system' | 'light' | 'dark' = propThemeMode || (isDarkMode ? 'dark' : 'light');
  const handleSelectTheme = (mode: 'system' | 'light' | 'dark') => {
    if (propSetThemeMode) {
      propSetThemeMode(mode);
    } else if (setIsDarkMode) {
      setIsDarkMode(mode === 'dark');
    }
  };

  const runDiagnostics = async () => {
    setIsTestingLatency(true);
    setCfLatency({ status: 'testing', message: 'Testing Edge latency...' });
    setRenderLatency({ status: 'testing', message: 'Testing Server latency...' });
    try {
      const [cfRes, renderRes] = await Promise.all([
        pingCloudflareWorker(),
        pingRenderBackend(API_BASE_URL)
      ]);
      setCfLatency(cfRes);
      setRenderLatency(renderRes);
    } catch {
      setCfLatency({ status: 'not_active', message: 'Failed' });
      setRenderLatency({ status: 'not_active', message: 'Failed' });
    } finally {
      setIsTestingLatency(false);
    }
  };

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedHiddenIds, setSelectedHiddenIds] = useState<string[]>([]);
  
  // Profile state
  const [displayName, setDisplayName] = useState(user?.name || '');
  const [uploadHistory, setUploadHistory] = useState<any[]>([]);
  const [downloadHistory, setDownloadHistory] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'uploads' | 'downloads'>('uploads');

  // Load upload history from localStorage
  React.useEffect(() => {
    try {
      const hist = JSON.parse(localStorage.getItem('drive_vault_upload_history') || '[]');
      setUploadHistory(hist);
    } catch {}
  }, [transfers]);

  // Load download history from localStorage
  React.useEffect(() => {
    try {
      const hist = JSON.parse(localStorage.getItem('drive_vault_download_history') || '[]');
      setDownloadHistory(hist);
    } catch {}
  }, [activeDownloads]);

  // Sync completion event listener
  React.useEffect(() => {
    const handleSync = () => {
      try {
        setUploadHistory(JSON.parse(localStorage.getItem('drive_vault_upload_history') || '[]'));
        setDownloadHistory(JSON.parse(localStorage.getItem('drive_vault_download_history') || '[]'));
      } catch {}
    };
    window.addEventListener('vault-transfers-synced', handleSync);
    return () => window.removeEventListener('vault-transfers-synced', handleSync);
  }, []);

  const clearDownloadHistory = () => {
    localStorage.removeItem('drive_vault_download_history');
    setDownloadHistory([]);
    toast.success('Download history cleared');
  };

  const deleteDownloadHistoryItem = (id: string, idx: number) => {
    const updated = downloadHistory.filter((_, i) => i !== idx);
    setDownloadHistory(updated);
    try {
      localStorage.setItem('drive_vault_download_history', JSON.stringify(updated));
    } catch {}
  };

  // Sync isTransfersOpen from external props
  React.useEffect(() => {
    if (defaultOpenTransfers) {
      setIsTransfersOpen(true);
    }
  }, [defaultOpenTransfers]);

  const activeUploads = (transfers || []).filter(t => t.type === 'upload' && (t.status === 'uploading' || t.status === 'pending' || t.status === 'paused'));

  const clearUploadHistory = () => {
    localStorage.removeItem('drive_vault_upload_history');
    setUploadHistory([]);
    toast.success('Upload history cleared');
  };

  const deleteHistoryItem = (id: string, idx: number) => {
    const updated = uploadHistory.filter((_, i) => i !== idx);
    setUploadHistory(updated);
    try {
      localStorage.setItem('drive_vault_upload_history', JSON.stringify(updated));
    } catch {}
  };

  // Notifications state
  const [notifPush, setNotifPush] = useState(true);
  const [notifEmail, setNotifEmail] = useState(true);
  const [notifSharedActivity, setNotifSharedActivity] = useState(false);
  const [notifSecurity, setNotifSecurity] = useState(true);

  // Security & Privacy state
  const [secBiometric, setSecBiometric] = useState(() => {
    const saved = localStorage.getItem('drive_vault_biometric_enabled');
    return saved !== null ? saved === 'true' : false;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleHiddenSelect = (id: string) => {
    setSelectedHiddenIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleBulkRestore = async () => {
    try {
      if (!trashedFiles) return;
      const idsToRestore = selectedIds.length > 0 ? selectedIds : (trashedFiles || []).map(f => f.id);
      if (idsToRestore.length === 0) return;
      
      await Promise.all(idsToRestore.map(id => onRestore?.(id)));
      setSelectedIds([]);
      toast.success(`Restored ${idsToRestore.length} items`);
    } catch (err) {
      toast.error('Failed to restore some items');
    }
  };

  const handleBulkDelete = async () => {
    try {
      if (!trashedFiles) return;
      const idsToDelete = selectedIds.length > 0 ? selectedIds : (trashedFiles || []).map(f => f.id);
      if (idsToDelete.length === 0) return;

      await Promise.all(idsToDelete.map(id => onPermanentDelete?.(id)));
      setSelectedIds([]);
      toast.success(`Permanently deleted ${idsToDelete.length} items`);
    } catch (err) {
      toast.error('Failed to delete some items');
    }
  };

  const handleBulkUnhide = async () => {
    try {
      if (!hiddenFiles) return;
      const idsToUnhide = selectedHiddenIds.length > 0 ? selectedHiddenIds : (hiddenFiles || []).map(f => f.id);
      if (idsToUnhide.length === 0) return;
      
      await onUnhide?.(idsToUnhide);
      setSelectedHiddenIds([]);
    } catch (err) {
      toast.error('Failed to unhide some items');
    }
  };

  const sectionedMenu = [
    {
      title: 'Vault & Storage',
      items: [
        {
          icon: History,
          label: 'Transfer History',
          desc: 'Completed uploads & downloads log',
          color: 'text-sky-500',
          bg: 'bg-sky-500/10',
          badge: (uploadHistory.length + downloadHistory.length) > 0 ? `${uploadHistory.length + downloadHistory.length} total` : undefined,
          onClick: () => {
            if (onOpenTransfers) onOpenTransfers();
            else setIsTransfersOpen(true);
          }
        },
        {
          icon: Trash2,
          label: 'Trash Bin',
          desc: 'Manage and restore deleted files',
          color: 'text-rose-500',
          bg: 'bg-rose-500/10',
          badge: (trashedFiles || []).length > 0 ? `${(trashedFiles || []).length} items` : undefined,
          badgeColor: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
          onClick: () => setIsTrashOpen(true)
        },
        {
          icon: EyeOff,
          label: 'Hidden Files',
          desc: 'Protected & vaulted private items',
          color: 'text-indigo-500',
          bg: 'bg-indigo-500/10',
          badge: (hiddenFiles || []).length > 0 ? `${(hiddenFiles || []).length} items` : undefined,
          badgeColor: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
          onClick: () => setIsHiddenOpen(true)
        },
        {
          icon: Shield,
          label: 'Security & Privacy',
          desc: 'Biometrics and account security',
          color: 'text-emerald-500',
          bg: 'bg-emerald-500/10',
          hideOnWeb: true,
          onClick: () => setIsSecurityOpen(true)
        },
      ]
    },
    {
      title: 'Preferences',
      items: [
        {
          icon: Database,
          label: 'File Permission',
          desc: 'Allow file downloads and local saves',
          color: 'text-blue-500',
          bg: 'bg-blue-500/10',
          toggle: true,
          checked: isDownloadEnabled,
          onChange: setIsDownloadEnabled
        },
        {
          isThemeSelector: true,
          label: 'Theme Appearance',
        },
      ]
    },
    {
      title: 'Support & Legal',
      items: [
        {
          icon: LifeBuoy,
          label: 'Help & Support',
          desc: 'Report an issue, feedback & developer contact',
          color: 'text-teal-500',
          bg: 'bg-teal-500/10',
          onClick: () => setIsSupportOpen(true)
        },
        {
          icon: ShieldCheck,
          label: 'Privacy Policy',
          desc: 'How DriveVault protects your data & OAuth tokens',
          color: 'text-blue-500',
          bg: 'bg-blue-500/10',
          onClick: () => window.open('/privacy-policy', '_blank', 'noopener,noreferrer')
        },
        {
          icon: FileText,
          label: 'Terms of Service',
          desc: 'Usage terms and Google Drive API compliance',
          color: 'text-violet-500',
          bg: 'bg-violet-500/10',
          onClick: () => window.open('/terms-of-service', '_blank', 'noopener,noreferrer')
        },
      ]
    }
  ];

  // CENTRAL BACK GESTURE HANDLING FOR SETTINGS SUB-VIEWS
  useEffect(() => {
    const handleVaultBack = (e: any) => {
      // Check which sub-view is open and close it if found
      if (isTrashOpen) { e.preventDefault(); setIsTrashOpen(false); return; }
      if (isHiddenOpen) { e.preventDefault(); setIsHiddenOpen(false); return; }
      if (isTransfersOpen) { e.preventDefault(); setIsTransfersOpen(false); return; }
      if (isProfileOpen) { e.preventDefault(); setIsProfileOpen(false); return; }
      if (isNotificationsOpen) { e.preventDefault(); setIsNotificationsOpen(false); return; }
      if (isSecurityOpen) { e.preventDefault(); setIsSecurityOpen(false); return; }
      if (isSupportOpen) { e.preventDefault(); setIsSupportOpen(false); return; }
      if (isDiagnosticsOpen) { e.preventDefault(); setIsDiagnosticsOpen(false); return; }
    };

    window.addEventListener('vault-back', handleVaultBack);
    return () => window.removeEventListener('vault-back', handleVaultBack);
  }, [isTrashOpen, isHiddenOpen, isTransfersOpen, isProfileOpen, isNotificationsOpen, isSecurityOpen, isSupportOpen, isDiagnosticsOpen]);

  return (
    <div className="p-4 md:p-10 pb-6 md:pb-8 space-y-6 md:space-y-8 max-w-4xl mx-auto w-full transition-colors">
      <header className="space-y-4">
        <h1 className="text-2xl md:text-3xl font-black text-foreground tracking-tight">Settings</h1>
        
        <Card className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600/10 via-indigo-600/5 to-transparent border-blue-500/20 shadow-sm">
          <CardContent className="p-5 flex items-center gap-4">
            <Avatar className="w-16 h-16 rounded-full ring-2 ring-blue-500/25 shadow-md">
              <AvatarImage src={user?.picture} referrerPolicy="no-referrer" />
              <AvatarFallback className="bg-gradient-to-tr from-blue-600 to-indigo-600 text-white text-2xl font-bold rounded-full">
                {user?.name?.[0] || 'U'}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-foreground text-base md:text-lg truncate">{user?.name || 'User'}</h3>
                <Badge variant="secondary" className="text-[10px] font-bold bg-primary/10 text-primary border-primary/20 shrink-0">
                  Google
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground truncate mt-0.5">{user?.email || 'No email provided'}</p>
            </div>

            {onSwitchAccount && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl bg-card/80 hover:bg-muted text-foreground font-medium text-xs flex items-center gap-1 shrink-0 border-border/80 shadow-xs"
                onClick={onSwitchAccount}
                title="Switch Google Account"
              >
                <span>Switch</span>
                <ChevronDown size={14} />
              </Button>
            )}
          </CardContent>
        </Card>
      </header>

      <div className="space-y-6">
        {sectionedMenu.map((section, sIdx) => {
          const visibleItems = section.items.filter((item: any) => !(item.hideOnWeb && !Capacitor.isNativePlatform()));
          if (visibleItems.length === 0) return null;
          return (
            <div key={sIdx} className="space-y-2.5">
              <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                {section.title}
              </h2>
              <Card className="bg-card/95 rounded-3xl border-border/80 divide-y divide-border/60 shadow-sm overflow-hidden py-0 gap-0">
                {visibleItems.map((rawItem, idx) => {
                  const item = rawItem as any;
                  if (item.isThemeSelector) {
                    return (
                      <div key={idx} className="p-4 space-y-3">
                        <div className="flex items-center gap-3.5">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            currentThemeMode === 'dark' ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-400' :
                            currentThemeMode === 'light' ? 'bg-amber-500/15 text-amber-500' :
                            'bg-blue-500/15 text-blue-500'
                          }`}>
                            {currentThemeMode === 'dark' ? <Moon size={20} /> : currentThemeMode === 'light' ? <Sun size={20} /> : <Laptop size={20} />}
                          </div>
                          <div className="flex-1 min-w-0 text-left">
                            <p className="font-semibold text-sm text-foreground">Theme Appearance</p>
                            <p className="text-[11px] text-muted-foreground font-medium truncate mt-0.5">
                              {currentThemeMode === 'system' ? 'Follows device appearance automatically' :
                               currentThemeMode === 'dark' ? 'High-contrast dark theme active' : 'Clean light theme active'}
                            </p>
                          </div>
                          <Badge variant="secondary" className={`text-[10px] font-bold capitalize shrink-0 ${
                            currentThemeMode === 'system' ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' :
                            currentThemeMode === 'light' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' :
                            'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20'
                          }`}>
                            {currentThemeMode === 'system' ? 'System' : currentThemeMode}
                          </Badge>
                        </div>

                        {/* Segmented 3-Way Selector: System Default | Light | Dark */}
                        <div className="grid grid-cols-3 gap-2 p-1.5 bg-muted/80 rounded-2xl border border-border/60">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => handleSelectTheme('system')}
                            className={`h-9 flex items-center justify-center gap-2 rounded-xl text-xs transition-all ${
                              currentThemeMode === 'system'
                                ? 'bg-card text-primary shadow-sm border border-border/80 font-bold hover:bg-card'
                                : 'text-muted-foreground hover:text-foreground font-semibold'
                            }`}
                          >
                            <Laptop size={14} className={currentThemeMode === 'system' ? 'text-primary' : ''} />
                            <span>System</span>
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => handleSelectTheme('light')}
                            className={`h-9 flex items-center justify-center gap-2 rounded-xl text-xs transition-all ${
                              currentThemeMode === 'light'
                                ? 'bg-card text-amber-600 dark:text-amber-400 shadow-sm border border-border/80 font-bold hover:bg-card'
                                : 'text-muted-foreground hover:text-foreground font-semibold'
                            }`}
                          >
                            <Sun size={14} className={currentThemeMode === 'light' ? 'text-amber-500' : ''} />
                            <span>Light</span>
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => handleSelectTheme('dark')}
                            className={`h-9 flex items-center justify-center gap-2 rounded-xl text-xs transition-all ${
                              currentThemeMode === 'dark'
                                ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-sm border border-border/80 font-bold hover:bg-card'
                                : 'text-muted-foreground hover:text-foreground font-semibold'
                            }`}
                          >
                            <Moon size={14} className={currentThemeMode === 'dark' ? 'text-indigo-400' : ''} />
                            <span>Dark</span>
                          </Button>
                        </div>
                      </div>
                    );
                  }

                  const Icon = item.icon || Info;
                  return (
                    <div
                      key={idx}
                      onClick={item.onClick}
                      className={`w-full flex items-center gap-3.5 p-4 transition-colors ${
                        item.onClick 
                          ? 'cursor-pointer hover:bg-muted/60 active:bg-muted' 
                          : ''
                      }`}
                    >
                      <div className={`w-10 h-10 ${item.bg || ''} ${item.color || ''} rounded-xl flex items-center justify-center shrink-0`}>
                        <Icon size={20} />
                      </div>
                      <div className="flex-1 min-w-0 text-left">
                        <p className="font-semibold text-sm text-foreground truncate">{item.label}</p>
                        {item.desc && <p className="text-[11px] text-muted-foreground font-medium truncate mt-0.5">{item.desc}</p>}
                      </div>
                      {item.badge && (
                        <Badge variant="secondary" className={`text-[10px] font-bold ${item.badgeColor || 'bg-muted text-muted-foreground'}`}>
                          {item.badge}
                        </Badge>
                      )}
                      {item.toggle ? (
                        <Switch 
                          checked={item.checked !== undefined ? item.checked : isDarkMode} 
                          onCheckedChange={item.onChange || setIsDarkMode}
                          className="data-[state=checked]:bg-primary"
                        />
                      ) : (
                        <ChevronRight size={18} className="text-muted-foreground/60 shrink-0" />
                      )}
                    </div>
                  );
                })}
              </Card>
            </div>
          );
        })}
      </div>


      {/* MODALS - Changed from AnimatePresence to standard conditional rendering to fix black screen */}
      {isTrashOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:p-6 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-3xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 flex items-center justify-between border-b dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
              <h2 className="text-xl font-bold">Trash Bin</h2>
              <div className="flex items-center gap-2">
                {(trashedFiles || []).length > 0 && (
                  <>
                    <Button variant="outline" size="sm" onClick={handleBulkRestore} className="rounded-xl gap-2 text-blue-600 border-blue-200">
                      <RefreshCw size={16} /> {selectedIds.length > 0 ? 'Restore Selected' : 'Restore All'}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleBulkDelete} className="rounded-xl gap-2 text-red-600 border-red-200">
                      <Trash2 size={16} /> {selectedIds.length > 0 ? 'Delete Selected' : 'Empty Trash'}
                    </Button>
                  </>
                )}
                <Button variant="ghost" size="icon" onClick={() => setIsTrashOpen(false)} className="rounded-full ml-2">
                  <X size={20} />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-3">
              {(trashedFiles || []).length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
                  <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                    <Trash2 size={40} />
                  </div>
                  <p className="font-medium">Trash is empty</p>
                </div>
              ) : (
                (trashedFiles || []).map((file) => (
                  <div
                    key={file.id || Math.random()}
                    onClick={() => toggleSelect(file.id)}
                    className={`flex items-center gap-4 p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                      selectedIds.includes(file.id) 
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' 
                        : 'border-transparent bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
                      selectedIds.includes(file.id) ? 'bg-blue-500 border-blue-500' : 'border-slate-200 dark:border-slate-700'
                    }`}>
                      {selectedIds.includes(file.id) && <CheckCircle size={14} className="text-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium truncate">{file.name || 'Untitled'}</h4>
                      <p className="text-xs text-slate-500">{file.type === 'folder' ? 'Folder' : file.size} • Trashed on {file.date}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {isHiddenOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:p-6 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-3xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 flex items-center justify-between border-b dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
              <h2 className="text-xl font-bold">Hidden Files</h2>
              <div className="flex items-center gap-2">
                {(hiddenFiles || []).length > 0 && (
                  <Button variant="outline" size="sm" onClick={handleBulkUnhide} className="rounded-xl gap-2 text-indigo-600 border-indigo-200">
                    <Eye size={16} /> {selectedHiddenIds.length > 0 ? 'Unhide Selected' : 'Unhide All'}
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => setIsHiddenOpen(false)} className="rounded-full ml-2">
                  <X size={20} />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-3">
              {(hiddenFiles || []).length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
                  <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                    <EyeOff size={40} />
                  </div>
                  <p className="font-medium">No hidden files</p>
                </div>
              ) : (
                (hiddenFiles || []).map((file) => (
                  <div
                    key={file.id || Math.random()}
                    onClick={() => toggleHiddenSelect(file.id)}
                    className={`flex items-center gap-4 p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                      selectedHiddenIds.includes(file.id) 
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20' 
                        : 'border-transparent bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-colors ${
                      selectedHiddenIds.includes(file.id) ? 'bg-indigo-500 border-indigo-500' : 'border-slate-200 dark:border-slate-700'
                    }`}>
                      {selectedHiddenIds.includes(file.id) && <CheckCircle size={14} className="text-white" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-medium truncate">{file.name || 'Untitled'}</h4>
                      <p className="text-xs text-slate-500">{file.type === 'folder' ? 'Folder' : file.size} • Hidden</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {isTransfersOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:p-6 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-3xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <div>
                <h2 className="text-xl font-bold">Transfer History</h2>
                <p className="text-xs text-slate-400">
                  {activeTab === 'uploads' ? `${uploadHistory.length} uploads` : `${downloadHistory.length} downloads`} recorded
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activeTab === 'uploads' && uploadHistory.length > 0 && (
                  <Button variant="outline" size="sm" onClick={clearUploadHistory} className="rounded-xl text-slate-500 border-slate-200">
                    Clear All
                  </Button>
                )}
                {activeTab === 'downloads' && downloadHistory.length > 0 && (
                  <Button variant="outline" size="sm" onClick={clearDownloadHistory} className="rounded-xl text-slate-500 border-slate-200">
                    Clear All
                  </Button>
                )}
                <Button variant="ghost" size="icon" onClick={() => {
                   setIsTransfersOpen(false);
                   if (onCloseTransfers) onCloseTransfers();
                 }} className="rounded-full ml-2">
                  <X size={20} />
                </Button>
              </div>
            </div>

            {/* Sliding Tab selector */}
            <div className="px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex bg-slate-100 dark:bg-slate-950 p-1 rounded-2xl">
                <button
                  onClick={() => setActiveTab('uploads')}
                  className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 ${activeTab === 'uploads' ? 'bg-white dark:bg-slate-900 text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                  <Cloud size={15} />
                  Uploads
                </button>
                <button
                  onClick={() => setActiveTab('downloads')}
                  className={`flex-1 py-2.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 ${activeTab === 'downloads' ? 'bg-white dark:bg-slate-900 text-blue-500 shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                >
                  <Download size={15} />
                  Downloads
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2">
              {activeTab === 'uploads' ? (
                activeUploads.length === 0 && uploadHistory.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4 py-16">
                    <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                      <Cloud size={40} className="text-slate-400" />
                    </div>
                    <p className="font-semibold text-sm">No uploads yet</p>
                    <p className="text-xs text-center text-slate-400">Your upload history will appear here</p>
                  </div>
                ) : (
                  <>
                    {activeUploads.map(t => {
                      const speedStr = t.speed ? (t.speed > 1048576 ? `${(t.speed/1048576).toFixed(1)} MB/s` : `${(t.speed/1024).toFixed(0)} KB/s`) : 'Calculating...';
                      const timeStr = t.remainingSeconds ? (t.remainingSeconds > 60 ? `${Math.floor(t.remainingSeconds/60)}m ${Math.round(t.remainingSeconds%60)}s left` : `${Math.round(t.remainingSeconds)}s left`) : '';
                      return (
                        <div key={t.id} className="flex flex-col gap-2 p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 shadow-sm relative overflow-hidden">
                          <div className="flex items-center gap-3">
                            {(t.status === 'uploading' || t.status === 'paused') && (
                              <button
                                onClick={() => {
                                  if (t.status === 'uploading' && onPauseTransfer) onPauseTransfer(t.id);
                                  else if (t.status === 'paused' && onResumeTransfer) onResumeTransfer(t.id);
                                }}
                                className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400 hover:bg-blue-200 dark:hover:bg-blue-800 transition active:scale-95 cursor-pointer"
                                title={t.status === 'uploading' ? 'Pause Upload' : 'Resume Upload'}
                              >
                                {t.status === 'uploading' ? (
                                  <Pause size={18} fill="currentColor" />
                                ) : (
                                  <Play size={18} className="ml-0.5" fill="currentColor" />
                                )}
                              </button>
                            )}
                            {t.status === 'pending' && (
                              <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0">
                                <Loader2 size={20} className="text-blue-500 animate-spin" />
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{t.name}</p>
                              <div className="flex items-center justify-between mt-1 text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                                <span>{t.status === 'paused' ? 'Paused' : (t.status === 'pending' ? 'Starting...' : `${speedStr} • ${timeStr}`)}</span>
                                <span>{t.progress}%</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {onCancelTransfer && (
                                <button
                                  onClick={() => onCancelTransfer(t.id)}
                                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-red-100 dark:hover:bg-red-900/30 flex items-center justify-center text-slate-400 hover:text-red-500 transition-all active:scale-90"
                                  title="Cancel Upload"
                                >
                                  <X size={16} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="w-full bg-blue-100 dark:bg-blue-900/30 rounded-full h-1.5 mt-1 overflow-hidden">
                            <motion.div 
                              className={`h-full rounded-full ${t.status === 'paused' ? 'bg-amber-500' : 'bg-blue-500'}`}
                              initial={{ width: 0 }}
                              animate={{ width: `${t.progress}%` }}
                              transition={{ duration: 0.2 }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {uploadHistory.map((item, idx) => {
                      const date = new Date(item.date);
                      const dateStr = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                      const timeStr = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
                      const sizeStr = item.size ? (item.size > 1048576 ? `${(item.size/1048576).toFixed(1)} MB` : item.size > 1024 ? `${(item.size/1024).toFixed(0)} KB` : `${item.size} B`) : '';
                      return (
                        <div key={item.id || idx} className="flex items-center gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm group">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center shrink-0">
                            <Cloud size={20} className="text-blue-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{item.name}</p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {item.folderName || 'My Drive'} {sizeStr ? `• ${sizeStr}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <p className="text-[10px] font-semibold text-slate-500">{dateStr}</p>
                              <p className="text-[10px] text-slate-400">{timeStr}</p>
                            </div>
                            <button
                              onClick={() => deleteHistoryItem(item.id, idx)}
                              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-100 dark:hover:bg-red-900/30 flex items-center justify-center text-slate-400 hover:text-red-500 transition-all active:scale-90"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )
              ) : (
                activeDownloads.length === 0 && downloadHistory.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4 py-16">
                    <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                      <Download size={40} className="text-slate-400" />
                    </div>
                    <p className="font-semibold text-sm">No downloads yet</p>
                    <p className="text-xs text-center text-slate-400">Your download history will appear here</p>
                  </div>
                ) : (
                  <>
                    {activeDownloads.map(t => {
                      return (
                        <div key={t.id} className="flex flex-col gap-2 p-4 rounded-2xl bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-900/30 shadow-sm relative overflow-hidden">
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => {
                                if (t.status === 'paused' && onResumeDownload) onResumeDownload(t.id);
                                else if (onPauseDownload) onPauseDownload(t.id);
                              }}
                              className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center shrink-0 text-blue-600 dark:text-blue-400 hover:bg-blue-200 dark:hover:bg-blue-800 transition active:scale-95 cursor-pointer"
                              title={t.status === 'paused' ? 'Resume Download' : 'Pause Download'}
                            >
                              {t.status === 'paused' ? (
                                <Play size={18} className="ml-0.5" fill="currentColor" />
                              ) : (
                                <Pause size={18} fill="currentColor" />
                              )}
                            </button>
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{t.name}</p>
                              <div className="flex items-center justify-between mt-1 text-[10px] text-blue-600 dark:text-blue-400 font-medium">
                                <span>{t.status === 'paused' ? 'Paused' : `${t.speed || 'Calculating...'} ${t.eta ? `• ${t.eta}` : ''} ${t.sizeText ? `• ${t.sizeText}` : ''}`}</span>
                                <span>{t.progress}%</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {onCancelDownload && (
                                <button
                                  onClick={() => onCancelDownload(t.id)}
                                  className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-red-100 dark:hover:bg-red-900/30 flex items-center justify-center text-slate-400 hover:text-red-500 transition-all active:scale-90"
                                  title="Cancel Download"
                                >
                                  <X size={16} />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="w-full bg-blue-100 dark:bg-blue-900/30 rounded-full h-1.5 mt-1 overflow-hidden">
                            <motion.div 
                              className={`h-full rounded-full ${t.status === 'paused' ? 'bg-amber-500' : 'bg-blue-500'}`}
                              initial={{ width: 0 }}
                              animate={{ width: `${t.progress}%` }}
                              transition={{ duration: 0.2 }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {downloadHistory.map((item, idx) => {
                      const date = new Date(item.date);
                      const dateStr = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                      const timeStr = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
                      const sizeStr = item.size ? (item.size > 1048576 ? `${(item.size/1048576).toFixed(1)} MB` : item.size > 1024 ? `${(item.size/1024).toFixed(0)} KB` : `${item.size} B`) : '';
                      return (
                        <div key={item.id || idx} className="flex items-center gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm group">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center shrink-0">
                            <Download size={20} className="text-blue-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{item.name}</p>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {sizeStr ? `Size: ${sizeStr}` : 'Completed'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <p className="text-[10px] font-semibold text-slate-500">{dateStr}</p>
                              <p className="text-[10px] text-slate-400">{timeStr}</p>
                            </div>
                            <button
                              onClick={() => deleteDownloadHistoryItem(item.id, idx)}
                              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-red-100 dark:hover:bg-red-900/30 flex items-center justify-center text-slate-400 hover:text-red-500 transition-all active:scale-90"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {isProfileOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:py-10 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-2xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <h2 className="text-xl font-bold">Profile Settings</h2>
              <Button variant="ghost" size="icon" onClick={() => setIsProfileOpen(false)} className="rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                <X size={20} />
              </Button>
            </div>
            
            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-8 bg-slate-50 dark:bg-slate-950">
              {/* Cover & Avatar Section */}
              <div className="relative rounded-3xl bg-white dark:bg-slate-900 shadow-sm border border-slate-100 dark:border-slate-800 overflow-hidden pb-8">
                <div className="h-32 bg-gradient-to-r from-blue-500 to-indigo-600 w-full"></div>
                <div className="px-8 relative">
                  <div className="absolute -top-12 left-1/2 -translate-x-1/2">
                    <Avatar className="w-24 h-24 rounded-full ring-4 ring-white dark:ring-slate-900 shadow-lg bg-white dark:bg-slate-900">
                      <AvatarImage src={user?.picture} referrerPolicy="no-referrer" />
                      <AvatarFallback className="bg-blue-600 text-white text-3xl font-bold">{user?.name?.[0] || 'U'}</AvatarFallback>
                    </Avatar>
                  </div>
                  <div className="pt-16 text-center">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white">{displayName || 'User'}</h3>
                    <p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-1">{user?.email || 'No email'}</p>
                  </div>
                </div>
              </div>

              {/* Form Section */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-800 space-y-5">
                <div className="space-y-2">
                  <Label className="text-slate-700 dark:text-slate-300 font-semibold ml-1">Display Name</Label>
                  <Input 
                    value={displayName} 
                    onChange={(e) => setDisplayName(e.target.value)} 
                    className="rounded-2xl border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 px-5 h-14 w-full focus-visible:ring-blue-500" 
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-slate-700 dark:text-slate-300 font-semibold ml-1">Email Address</Label>
                  <Input defaultValue={user?.email} disabled className="rounded-2xl bg-slate-100/50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 px-5 h-14 w-full text-slate-500" />
                  <p className="text-xs text-slate-400 ml-1 mt-1">Email addresses cannot be changed.</p>
                </div>
              </div>

              <div className="pt-2">
                <Button 
                  onClick={() => {
                    if (setUser) {
                      const updatedUser = { ...user, name: displayName };
                      setUser(updatedUser);
                      localStorage.setItem('drive_vault_user', JSON.stringify(updatedUser));
                    }
                    toast.success('Profile updated'); 
                    setIsProfileOpen(false);
                  }} 
                  className="w-full h-14 rounded-2xl bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-500/25 font-bold text-lg transition-all active:scale-[0.98]"
                >
                  Save Changes
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isNotificationsOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:py-10 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-2xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <h2 className="text-xl font-bold">Notifications</h2>
              <Button variant="ghost" size="icon" onClick={() => setIsNotificationsOpen(false)} className="rounded-full"><X size={20} /></Button>
            </div>
            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-4">
              {([
                { label: 'Push Notifications', desc: 'Receive alerts on your device', checked: notifPush, onChange: setNotifPush },
                { label: 'Email Alerts', desc: 'Get updates in your inbox', checked: notifEmail, onChange: setNotifEmail },
                { label: 'Shared File Activity', desc: 'When someone edits your file', checked: notifSharedActivity, onChange: setNotifSharedActivity },
                { label: 'Security Alerts', desc: 'Unusual login detection', checked: notifSecurity, onChange: setNotifSecurity }
              ] as { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }[]).map((n, i) => (
                <div key={i} className="flex items-center justify-between p-4 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800">
                  <div className="space-y-0.5">
                    <p className="font-medium">{n.label}</p>
                    <p className="text-xs text-slate-500">{n.desc}</p>
                  </div>
                  <Switch checked={n.checked} onCheckedChange={n.onChange} className="data-[state=checked]:bg-blue-600" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {isSecurityOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:py-10 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-2xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <h2 className="text-xl font-bold">Security & Privacy</h2>
              <Button variant="ghost" size="icon" onClick={() => setIsSecurityOpen(false)} className="rounded-full"><X size={20} /></Button>
            </div>
            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-4">
              <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center gap-3 text-blue-600 font-semibold mb-2">
                  <Shield size={20} />
                  <h3>Account Security</h3>
                </div>
                <div className="flex items-center justify-between">
                  <Label>Biometric Login</Label>
                  <Switch 
                    checked={secBiometric} 
                    onCheckedChange={(val) => {
                      setSecBiometric(val);
                      localStorage.setItem('drive_vault_biometric_enabled', String(val));
                    }} 
                    className="data-[state=checked]:bg-blue-600" 
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isDiagnosticsOpen && (
        <div className="fixed inset-0 z-[500] bg-slate-50 dark:bg-slate-950 md:bg-slate-900/50 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:py-10 transition-all">
          <div className="w-full h-full md:h-auto md:max-h-full md:max-w-2xl bg-slate-50 dark:bg-slate-950 md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800">
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                  <Activity size={20} />
                </div>
                <div>
                  <h2 className="text-xl font-bold">Edge & Server Diagnostics</h2>
                  <p className="text-xs text-slate-500">Live latency & edge acceleration status</p>
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setIsDiagnosticsOpen(false)} className="rounded-full"><X size={20} /></Button>
            </div>
            
            <div className="flex-1 overflow-y-auto no-scrollbar p-6 space-y-4">
              {/* Cloudflare Edge Card */}
              <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center font-bold">
                      <Zap size={18} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100">Cloudflare Edge Streamer</h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-300 dark:border-amber-800">
                          {cfLatency.latencyMs ? `${cfLatency.latencyMs}ms` : cfLatency.status === 'testing' ? 'Testing...' : 'Active'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-mono truncate max-w-[260px] md:max-w-md">{CLOUDFLARE_WORKER_URL}</p>
                    </div>
                  </div>
                  <Switch 
                    checked={cfEdgeEnabled} 
                    onCheckedChange={(val) => {
                      setCfEdgeEnabled(val);
                      setCloudflareEdgeEnabled(val);
                      toast.success(val ? 'Cloudflare Edge CDN Enabled' : 'Cloudflare Edge CDN Disabled');
                    }}
                    className="data-[state=checked]:bg-amber-500"
                  />
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Powers ultra-fast byte-range video/audio streaming and rapid direct file downloads through Cloudflare's global edge network (330+ cities worldwide).
                </p>
              </div>

              {/* Render Server Card */}
              <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center font-bold">
                      <Cloud size={18} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900 dark:text-slate-100">Render Cloud Server</h3>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400 border border-blue-300 dark:border-blue-800">
                          {renderLatency.latencyMs ? `${renderLatency.latencyMs}ms` : renderLatency.status === 'testing' ? 'Testing...' : 'Active'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 font-mono truncate max-w-[260px] md:max-w-md">{API_BASE_URL}</p>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Main backend for Google OAuth, database storage, folder ZIP streaming generation, file metadata, and security tokens.
                </p>
              </div>

              {/* Run Test Button */}
              <Button 
                onClick={runDiagnostics} 
                disabled={isTestingLatency}
                className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-800 dark:hover:bg-slate-700 font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                {isTestingLatency ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Pinging Edge and Backend...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={16} />
                    <span>Run Speed & Health Test</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {isSupportOpen && (
        <div className="fixed inset-0 z-[500] bg-background md:bg-black/60 md:backdrop-blur-sm flex flex-col md:items-center md:justify-center md:p-6 transition-all">
          <div className="w-full h-full md:h-auto md:max-w-md bg-card/95 backdrop-blur-xl md:rounded-3xl md:shadow-2xl flex flex-col overflow-hidden border border-border/80">
            <div className="p-5 flex items-center justify-between border-b border-border/70 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-teal-500/10 text-teal-500 flex items-center justify-center">
                  <LifeBuoy size={18} />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground">Help & Support</h2>
                  <p className="text-[11px] text-muted-foreground">DriveVault v{currentVersion}</p>
                </div>
              </div>
              <Button variant="ghost" size="icon-sm" onClick={() => setIsSupportOpen(false)} className="rounded-full">
                <X size={18} />
              </Button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto">
              <Button
                variant="outline"
                onClick={() => window.open('https://github.com/Rupam852/G-Drive-Vault/issues', '_blank', 'noopener,noreferrer')}
                className="w-full h-auto justify-between p-4 rounded-2xl border-border/70 bg-muted/40 hover:bg-muted"
              >
                <div className="flex items-center gap-3 text-left">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <MessageSquare size={17} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Report a Bug or Request Feature</p>
                    <p className="text-[11px] text-muted-foreground">Open an issue on GitHub</p>
                  </div>
                </div>
                <ExternalLink size={15} className="text-muted-foreground shrink-0" />
              </Button>

              <Button
                variant="outline"
                onClick={() => window.open('https://link-flow-program.vercel.app/rupam-bairagya', '_blank', 'noopener,noreferrer')}
                className="w-full h-auto justify-between p-4 rounded-2xl border-border/70 bg-muted/40 hover:bg-muted"
              >
                <div className="flex items-center gap-3 text-left">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                    <User size={17} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Contact Developer</p>
                    <p className="text-[11px] text-muted-foreground">Rupam Bairagya • Portfolio & Links</p>
                  </div>
                </div>
                <ExternalLink size={15} className="text-muted-foreground shrink-0" />
              </Button>

              <div className="p-4 rounded-2xl bg-muted/50 border border-border/60 space-y-1.5 text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">Quick Tip</p>
                <p className="leading-relaxed">
                  If files or storage look out of date, tap <span className="font-semibold text-foreground">Sync Drive</span> on the Dashboard to fetch fresh data from Google Drive.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      <Button
        variant="destructive"
        onClick={onLogout}
        className="w-full h-12 rounded-2xl bg-destructive/10 text-destructive hover:bg-destructive/15 border border-destructive/20 font-bold gap-2.5 shadow-xs"
      >
        <LogOut size={18} />
        <span>Log Out</span>
      </Button>

      <div className="text-center">
        <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-bold">Drive Vault v{currentVersion}</p>
      </div>
    </div>
  );
}

