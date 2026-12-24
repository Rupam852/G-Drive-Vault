import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FileItem } from '../types';
import { Image, Video, FileText, Music, File, Trash2, Share2, Info, Calendar, HardDrive, Maximize2, Minimize2, X, ExternalLink, RefreshCw, Download, Smartphone, FileArchive, FileQuestion, Zap, Gauge, Cloud } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { getCloudflareStreamUrl, isEdgeCdnUrl } from '../services/edgeStreamService';
import { YouTubeWebPlayer } from './YouTubeWebPlayer';
import { YouTubeWebAudioPlayer } from './YouTubeWebAudioPlayer';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://g-drive-vault-api.onrender.com';

interface FileDetailsProps {
  file: FileItem | null;
  isOpen: boolean;
  tokens: any;
  onClose: () => void;
  onDelete: (id: string) => void;
  onShare?: (id: string) => void;
  onDownload: (file: FileItem) => void;
}

const iconMap = {
  image: Image,
  video: Video,
  document: FileText,
  audio: Music,
  apk: Smartphone,
  archive: FileArchive,
  other: FileQuestion,
};

/** For images: instant direct URL. For video/audio: proxy ticket URL (range-request support). */
function getImageUrl(file: FileItem, tokens: any): string | null {
  const accessToken = tokens?.access_token;
  if (!accessToken) return null;
  // High-res thumbnail (no auth needed)
  if (file.thumbnail) return file.thumbnail.replace('=s220', '=s1600');
  // Fallback: direct API with token
  return `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&access_token=${accessToken}`;
}


export default function FileDetails({ file, isOpen, tokens, onClose, onDelete, onShare, onDownload }: FileDetailsProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rawProxyUrl, setRawProxyUrl] = useState<string | null>(null);
  const [docViewerType, setDocViewerType] = useState<'google' | 'office'>('google');
  const [isLoading, setIsLoading] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isExpanded) setIsExpanded(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isExpanded]);

  // Handle hardware back button for Android
  useEffect(() => {
    if (!isOpen) return;
    const handleVaultBack = (e: any) => {
      e.preventDefault();
      if (isExpanded) setIsExpanded(false);
      else if (showDeleteConfirm) setShowDeleteConfirm(false);
      else onClose();
    };
    window.addEventListener('vault-back', handleVaultBack);
    return () => window.removeEventListener('vault-back', handleVaultBack);
  }, [isOpen, isExpanded, showDeleteConfirm, onClose]);

  // Load preview: images are instant, videos/audio use backend proxy for proper streaming
  useEffect(() => {
    let active = true;
    if (file && isOpen && file.type !== 'folder') {
      setPreviewError(false);
      setPreviewUrl(null);

      if (file.type === 'image') {
        // Images: instant — no server needed
        setIsLoading(false);
        setPreviewUrl(getImageUrl(file, tokens));
      } else if (file.type === 'video' || file.type === 'audio') {
        setIsLoading(true);
        (async () => {
          try {
            // 1. Try Cloudflare Edge CDN first for ultra-fast 0-buffering streaming
            const cfStreamUrl = getCloudflareStreamUrl(file.id, tokens);
            if (cfStreamUrl && active) {
              setPreviewUrl(cfStreamUrl);
              setIsLoading(false);
              return;
            }

            // 2. Fallback to Render backend signed proxy
            const ticketRes = await fetch(`${API_BASE_URL}/api/drive/download/ticket`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tokens }),
            });
            if (ticketRes.ok && active) {
              const { ticketId } = await ticketRes.json();
              const url = `${API_BASE_URL}/api/drive/download/${file.id}?ticket=${ticketId}&inline=true&v=${Date.now()}`;
              setPreviewUrl(url);
            } else if (active) {
              // Direct Google API fallback
              const accessToken = tokens?.access_token;
              if (accessToken) {
                setPreviewUrl(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&access_token=${accessToken}`);
              } else {
                setPreviewError(true);
              }
            }
          } catch {
            if (active) {
              const accessToken = tokens?.access_token;
              if (accessToken) {
                setPreviewUrl(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&access_token=${accessToken}`);
              } else {
                setPreviewError(true);
              }
            }
          } finally {
            if (active) setIsLoading(false);
          }
        })();
      } else if (file.type === 'document') {
        if (file.sizeBytes && file.sizeBytes > 25 * 1024 * 1024) {
          setPreviewError(true);
          setIsLoading(false);
        } else {
          setIsLoading(true);
          (async () => {
            try {
              const isGoogleWorkspaceDoc = file.mimeType?.startsWith('application/vnd.google-apps.');
              const isNativePdf =
                file.name.toLowerCase().endsWith('.pdf') ||
                file.mimeType === 'application/pdf' ||
                isGoogleWorkspaceDoc;

              // Always use backend signed inline URL for documents/PDFs so Content-Disposition: inline
              // is guaranteed and Google Workspace Docs are exported as PDFs cleanly.
              let docStreamUrl: string | null = null;
              try {
                const ticketRes = await fetch(`${API_BASE_URL}/api/drive/download/ticket`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ tokens }),
                });
                if (ticketRes.ok && active) {
                  const { ticketId } = await ticketRes.json();
                  docStreamUrl = `${API_BASE_URL}/api/drive/download/${file.id}?ticket=${ticketId}&inline=true&v=${Date.now()}`;
                }
              } catch (ticketErr) {
                console.warn('Backend ticket fetch failed:', ticketErr);
              }

              if (docStreamUrl && active) {
                setRawProxyUrl(docStreamUrl);

                if (isNativePdf) {
                  // Direct native PDF viewing in browser (zero dependency on Google Docs gview)
                  setPreviewUrl(docStreamUrl);
                } else if (docViewerType === 'office') {
                  const officeUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(docStreamUrl)}`;
                  setPreviewUrl(officeUrl);
                } else {
                  // Use Google Drive's official embed preview instead of legacy docs.google.com/gview
                  // (gview fails on private/tokenized proxy URLs and triggers unwanted file downloads)
                  setPreviewUrl(`https://drive.google.com/file/d/${file.id}/preview`);
                }
              } else if (active) {
                setPreviewError(true);
              }
            } catch {
              if (active) setPreviewError(true);
            } finally {
              if (active) setIsLoading(false);
            }
          })();
        }
      } else {
        // Others: no preview, show "Open with Google Drive"
        setIsLoading(false);
      }
    } else {
      setPreviewUrl(null);
      setRawProxyUrl(null);
      setPreviewError(false);
    }
    return () => { active = false; };
  }, [file?.id, isOpen, retryCount]);

  // Handle switching document viewer engines
  useEffect(() => {
    if (!rawProxyUrl || !file || file.type !== 'document') return;
    const isNativePdf =
      file.name.toLowerCase().endsWith('.pdf') ||
      file.mimeType === 'application/pdf' ||
      file.mimeType?.startsWith('application/vnd.google-apps.');
    if (isNativePdf) return;

    if (docViewerType === 'office') {
      setPreviewUrl(`https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(rawProxyUrl)}`);
    } else {
      setPreviewUrl(`https://drive.google.com/file/d/${file.id}/preview`);
    }
  }, [docViewerType, rawProxyUrl, file]);

  if (!file) return null;

  const Icon = iconMap[file.type as keyof typeof iconMap] || File;

  const handleDelete = () => {
    onDelete(file.id);
    toast.error(`${file.name} deleted`);
    onClose();
  };

  const handleShare = () => {
    if (onShare && file) {
      onShare(file.id);
      onClose();
    }
  };

  const handleOpenInDrive = () => {
    window.open(`https://drive.google.com/file/d/${file.id}/view`, '_blank');
  };

  const handleRetry = () => {
    setPreviewError(false);
    setRetryCount(c => c + 1);
  };

  // Render the actual preview media element
  const renderPreviewContent = (fullscreen = false) => {
    if (isLoading) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center gap-4 p-6">
          <Skeleton className="w-full max-w-md h-44 rounded-2xl bg-slate-800/70" />
          <div className="w-full max-w-md space-y-2">
            <Skeleton className="h-3.5 w-2/3 mx-auto bg-slate-800/70" />
            <Skeleton className="h-2.5 w-1/2 mx-auto bg-slate-800/50" />
          </div>
          <p className="text-xs text-slate-400 font-medium">Loading preview...</p>
        </div>
      );
    }

    if (previewError) {
      const isLargeDoc = file.type === 'document' && file.sizeBytes && file.sizeBytes > 25 * 1024 * 1024;
      return (
        <div className="flex flex-col items-center gap-4 text-slate-400 py-10 px-4">
          <Icon size={56} className="opacity-20 animate-pulse text-blue-500" />
          <div className="text-center space-y-1">
            <p className="text-sm font-bold text-slate-300">
              {isLargeDoc ? 'Document is too large (>25MB)' : 'Preview failed'}
            </p>
            <p className="text-xs text-slate-500 max-w-[280px] mx-auto leading-relaxed">
              {isLargeDoc 
                ? 'Google secure viewer is limited to 25MB. Open it natively or download to view.' 
                : 'Try opening the document securely in Google Drive or download it directly.'}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap justify-center pt-2">
            {!isLargeDoc && (
              <button
                onClick={handleRetry}
                className="flex items-center gap-2 text-xs font-bold text-blue-400 border border-blue-400/30 px-4 py-2 rounded-full hover:bg-blue-400/10 active:scale-95 transition-all"
              >
                <RefreshCw size={12} /> Retry
              </button>
            )}
            <button
              onClick={handleOpenInDrive}
              className="flex items-center gap-2 text-xs font-bold text-slate-300 border border-slate-700 px-4 py-2 rounded-full hover:bg-slate-800 active:scale-95 transition-all"
            >
              <ExternalLink size={12} /> View in Drive
            </button>
            <button
              onClick={() => onDownload(file)}
              className="flex items-center gap-2 text-xs font-bold text-white bg-blue-600 px-4 py-2 rounded-full hover:bg-blue-500 active:scale-95 transition-all shadow-md shadow-blue-500/10"
            >
              <Download size={12} /> Download File
            </button>
          </div>
        </div>
      );
    }

    if (!previewUrl) {
      return (
        <div className="flex flex-col items-center gap-3 py-10 opacity-40">
          <Icon size={64} />
          <p className="text-[10px] uppercase font-bold tracking-[0.2em]">Preview Unavailable</p>
        </div>
      );
    }

    if (file.type === 'image') {
      return (
        <img
          src={previewUrl}
          className={`${fullscreen ? 'max-w-full max-h-full' : 'w-full h-full'} object-contain bg-black`}
          alt={file.name}
          referrerPolicy="no-referrer"
          onError={() => setPreviewError(true)}
          onLoad={() => setIsLoading(false)}
        />
      );
    }

    if (file.type === 'video') {
      return (
        <div className="flex flex-col w-full h-full">
          <div className="flex-1 min-h-0 relative">
            <YouTubeWebPlayer
              src={previewUrl}
              poster={file.thumbnail?.replace('=s220', '=s1000')}
              onError={async () => {
                if (isEdgeCdnUrl(previewUrl)) {
                  console.warn('Edge CDN stream failed, falling back to Render...');
                  try {
                    const ticketRes = await fetch(`${API_BASE_URL}/api/drive/download/ticket`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ tokens }),
                    });
                    if (ticketRes.ok) {
                      const { ticketId } = await ticketRes.json();
                      setPreviewUrl(`${API_BASE_URL}/api/drive/download/${file.id}?ticket=${ticketId}&inline=true&v=${Date.now()}`);
                      return;
                    }
                  } catch {}
                }
                setPreviewError(true);
              }}
            />
          </div>
        </div>
      );
    }

    if (file.type === 'audio') {
      return (
        <div className="flex flex-col items-center gap-4 p-4 w-full min-w-0">
          <YouTubeWebAudioPlayer
            src={previewUrl}
            fileName={file.name}
            fileSize={file.size}
            autoPlay={fullscreen}
            onError={async () => {
              if (isEdgeCdnUrl(previewUrl)) {
                try {
                  const ticketRes = await fetch(`${API_BASE_URL}/api/drive/download/ticket`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ tokens }),
                  });
                  if (ticketRes.ok) {
                    const { ticketId } = await ticketRes.json();
                    setPreviewUrl(`${API_BASE_URL}/api/drive/download/${file.id}?ticket=${ticketId}&inline=true&v=${Date.now()}`);
                    return;
                  }
                } catch {}
              }
              setPreviewError(true);
            }}
          />
        </div>
      );
    }

    if (file.type === 'document' && previewUrl) {
      const isNativePdf =
        file.name.toLowerCase().endsWith('.pdf') ||
        file.mimeType === 'application/pdf' ||
        file.mimeType?.startsWith('application/vnd.google-apps.');
      return (
        <div className="w-full h-full flex flex-col bg-slate-900 rounded-2xl overflow-hidden border border-slate-800">
          {!isNativePdf && (
            <div className="flex items-center justify-between px-3 py-2 bg-slate-800/90 border-b border-slate-700/60 text-xs shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 font-medium text-[11px]">Engine:</span>
                <button
                  type="button"
                  onClick={() => setDocViewerType('google')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    docViewerType === 'google'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  Google Viewer
                </button>
                <button
                  type="button"
                  onClick={() => setDocViewerType('office')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                    docViewerType === 'office'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  Office Online
                </button>
              </div>
            </div>
          )}
          <iframe
            src={previewUrl}
            className="w-full flex-1 min-h-[420px] border-0 bg-white"
            title={file.name}
            allow="autoplay"
          />
        </div>
      );
    }

    if (file.type === 'document') {
      return (
        <div className="flex flex-col items-center gap-5 p-8 w-full min-w-0">
          {/* Document icon with soft gradient glow */}
          <div className="relative shrink-0">
            <div className="absolute inset-0 bg-blue-500/20 rounded-3xl blur-xl" />
            <div className="relative w-24 h-24 rounded-3xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-500/20 flex items-center justify-center text-blue-400 animate-pulse">
              <FileText size={48} />
            </div>
          </div>

          <div className="text-center space-y-1 w-full max-w-full px-4 min-w-0">
            <p className="text-white font-bold text-base break-words break-all leading-tight">{file.name}</p>
            <p className="text-slate-500 text-xs uppercase tracking-widest font-extrabold mt-1">Confidential Document</p>
          </div>

          <button
            onClick={(e) => { e.stopPropagation(); handleOpenInDrive(); }}
            className="flex items-center gap-3 bg-white text-slate-800 font-extrabold px-6 py-4 rounded-2xl shadow-xl hover:shadow-2xl active:scale-95 transition-all text-sm shrink-0"
          >
            <img
              src="https://www.google.com/favicon.ico"
              alt="Google"
              className="w-5 h-5 shrink-0"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
            View Secure Preview
            <ExternalLink size={14} className="text-slate-500 shrink-0" />
          </button>

          <p className="text-slate-500 text-[10px] text-center max-w-[260px] px-4 leading-relaxed">
            Opens instantly in your secure Google client app or system browser using your active device credentials.
          </p>
        </div>
      );
    }

    // Other types → show "Open with Google Drive" box
    return (
      <div className="flex flex-col items-center gap-5 p-8 w-full min-w-0">
        {/* File icon with glow */}
        <div className="relative shrink-0">
          <div className="absolute inset-0 bg-blue-500/20 rounded-3xl blur-xl" />
          <div className="relative w-24 h-24 rounded-3xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <Icon size={48} />
          </div>
        </div>

        <div className="text-center space-y-1 w-full max-w-full px-4 min-w-0">
          <p className="text-white font-bold text-sm break-words break-all">{file.name}</p>
          <p className="text-slate-500 text-xs uppercase tracking-widest font-bold">{file.type}</p>
        </div>

        <button
          onClick={(e) => { e.stopPropagation(); handleOpenInDrive(); }}
          className="flex items-center gap-3 bg-white text-slate-800 font-bold px-6 py-3.5 rounded-2xl shadow-lg hover:shadow-xl active:scale-95 transition-all text-sm shrink-0"
        >
          <img
            src="https://www.google.com/favicon.ico"
            alt="Google"
            className="w-5 h-5 shrink-0"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
          Open with Google Drive
          <ExternalLink size={14} className="text-slate-500 shrink-0" />
        </button>

        <p className="text-slate-600 text-[10px] text-center max-w-full px-4">
          Preview not available for this file type. Open in Google Drive to view.
        </p>
      </div>
    );
  };

  return (
    <>
      <Dialog open={isOpen && !isExpanded} onOpenChange={onClose}>
        <DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90dvh] flex flex-col bg-slate-950 border border-slate-800/80 text-white rounded-3xl overflow-hidden p-0 gap-0 shadow-2xl [&>button]:hidden">
          {/* Clean Top Header: File Name + Fullscreen + Close */}
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800/70 bg-slate-900/70 backdrop-blur-md shrink-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2 bg-blue-500/10 rounded-xl text-blue-400 shrink-0">
                <Icon size={18} />
              </div>
              <h2 className="text-sm sm:text-base font-semibold truncate text-white" title={file.name}>
                {file.name}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsExpanded(true)}
                className="w-9 h-9 rounded-full bg-slate-800/70 hover:bg-slate-700 text-slate-300 hover:text-white"
                title="Fullscreen"
              >
                <Maximize2 size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-slate-800/70 hover:bg-red-500/20 text-slate-300 hover:text-red-400"
                title="Close"
              >
                <X size={17} />
              </Button>
            </div>
          </div>

          {/* Pure File Preview Area */}
          <div className="p-3 sm:p-4 flex-1 min-h-0 flex items-center justify-center bg-slate-950 overflow-hidden">
            <div
              className={`
                ${file.type === 'video' ? 'aspect-video max-h-[75dvh]' : file.type === 'document' ? 'h-[72dvh]' : file.type === 'audio' ? 'py-6' : 'min-h-[300px] max-h-[75dvh]'}
                w-full bg-slate-900/60 rounded-2xl flex items-center justify-center text-slate-500 overflow-hidden border border-slate-800/60 relative group
                ${(file.type !== 'video' && file.type !== 'audio' && file.type !== 'document') ? 'cursor-pointer' : ''}
              `}
              onClick={() => {
                if (!previewError && file.type !== 'video' && file.type !== 'audio' && file.type !== 'document') {
                  setIsExpanded(true);
                }
              }}
            >
              {renderPreviewContent(false)}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* IMMERSIVE FULLSCREEN OVERLAY */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="fixed inset-0 z-[1000] bg-black/95 backdrop-blur-3xl flex flex-col p-3 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3 mb-3 z-10 w-full max-w-7xl mx-auto shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-white/10 rounded-xl text-white shrink-0">
                  <Icon size={18} />
                </div>
                <h2 className="text-white font-semibold truncate text-sm sm:text-base" title={file.name}>
                  {file.name}
                </h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsExpanded(false)}
                  className="h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white"
                  title="Exit Fullscreen"
                >
                  <Minimize2 size={18} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => { setIsExpanded(false); onClose(); }}
                  className="h-10 w-10 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-400"
                  title="Close"
                >
                  <X size={18} />
                </Button>
              </div>
            </div>

            <div className="flex-1 min-h-0 w-full bg-slate-950/70 rounded-3xl overflow-hidden flex items-center justify-center relative max-w-7xl mx-auto border border-white/10 shadow-2xl">
              {renderPreviewContent(true)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* DELETE CONFIRMATION */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent className="bg-slate-900 border border-white/5 rounded-[2rem] p-8 shadow-2xl max-w-[320px]">
          <AlertDialogHeader className="flex flex-col items-center text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center text-red-500 mb-2">
              <Trash2 size={32} />
            </div>
            <AlertDialogTitle className="text-xl font-black text-white">Delete File?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-400 text-sm leading-relaxed">
              Are you sure you want to move <span className="text-white font-bold break-all">"{file.name}"</span> to trash?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex flex-col gap-3 mt-8 sm:flex-col sm:space-x-0">
            <AlertDialogAction
              className="w-full h-14 rounded-2xl bg-red-500 hover:bg-red-600 text-white font-bold text-base shadow-lg shadow-red-500/20 border-none transition-all active:scale-95"
              onClick={handleDelete}
            >
              Delete File
            </AlertDialogAction>
            <AlertDialogCancel
              className="w-full h-14 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-300 border-none font-bold text-base transition-all"
              onClick={() => setShowDeleteConfirm(false)}
            >
              Go Back
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
