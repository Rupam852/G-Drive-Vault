import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FolderOpen, Eye, Download, Archive, Star, Edit2,
  Move, Share2, Info, EyeOff, Trash2, X,
  Image, Video, FileText, Music, Smartphone, Folder,
  FileQuestion, FileArchive, File as GenericFile, ChevronRight
} from 'lucide-react';
import { FileItem } from '@/src/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface FileActionBottomSheetProps {
  file: FileItem | null;
  isOpen: boolean;
  onClose: () => void;
  onOpen: (file: FileItem) => void;
  onDownload: (file: FileItem) => void;
  onRename: (file: FileItem) => void;
  onMove?: (file: FileItem) => void;
  onStar?: (id: string, starred: boolean) => void;
  onShare?: (id: string) => void;
  onDelete?: (id: string) => void;
  onShowInfo?: (file: FileItem) => void;
  onHide?: (id: string) => void;
  onSelect?: (file: FileItem) => void;
}

const iconMap: Record<string, any> = {
  image: Image,
  video: Video,
  document: FileText,
  audio: Music,
  apk: Smartphone,
  folder: Folder,
  archive: FileArchive,
  other: FileQuestion,
};

const categoryThemeMap: Record<string, { textColor: string; bgColor: string }> = {
  image: { textColor: 'text-blue-500 dark:text-blue-400', bgColor: 'bg-blue-500/10' },
  video: { textColor: 'text-purple-500 dark:text-purple-400', bgColor: 'bg-purple-500/10' },
  document: { textColor: 'text-amber-500 dark:text-amber-400', bgColor: 'bg-amber-500/10' },
  audio: { textColor: 'text-emerald-500 dark:text-emerald-400', bgColor: 'bg-emerald-500/10' },
  apk: { textColor: 'text-teal-500 dark:text-teal-400', bgColor: 'bg-teal-500/10' },
  folder: { textColor: 'text-yellow-500 dark:text-yellow-400', bgColor: 'bg-yellow-500/10' },
  archive: { textColor: 'text-rose-500 dark:text-rose-400', bgColor: 'bg-rose-500/10' },
  other: { textColor: 'text-muted-foreground', bgColor: 'bg-muted' },
};

interface CompactRowProps {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  destructive?: boolean;
  onClick: () => void;
}

function CompactRow({ icon, iconBg, label, destructive = false, onClick }: CompactRowProps) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className={`w-full h-11 flex items-center justify-start gap-3 px-3 rounded-xl text-left group transition-all ${
        destructive
          ? 'hover:bg-destructive/10 text-destructive hover:text-destructive'
          : 'hover:bg-muted/70 text-foreground'
      }`}
    >
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconBg}`}>
        {icon}
      </div>
      <span className={`font-semibold text-sm flex-1 truncate ${destructive ? 'text-destructive' : 'text-foreground'}`}>
        {label}
      </span>
      {!destructive && (
        <ChevronRight size={15} className="text-muted-foreground/50 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
      )}
    </Button>
  );
}

export default function FileActionBottomSheet({
  file,
  isOpen,
  onClose,
  onOpen,
  onDownload,
  onRename,
  onMove,
  onStar,
  onShare,
  onDelete,
  onShowInfo,
  onHide,
}: FileActionBottomSheetProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleBack = () => onClose();
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('vault-back', handleBack);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('vault-back', handleBack);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !file) return null;

  const isFolder = file.type === 'folder';
  const IconComponent = iconMap[file.type] || GenericFile;
  const theme = categoryThemeMap[file.type] || categoryThemeMap.other;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        />

        {/* Modal / Sheet Container */}
        <motion.div
          initial={{ y: '100%', opacity: 0.85 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 32, stiffness: 380 }}
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full sm:max-w-sm bg-card/95 backdrop-blur-xl rounded-t-[28px] sm:rounded-3xl shadow-2xl border border-border/80 overflow-hidden flex flex-col"
        >
          {/* Mobile Drag Pill */}
          <div className="pt-3 pb-1 flex justify-center sm:hidden shrink-0">
            <div className="w-12 h-1.5 bg-muted-foreground/30 rounded-full" />
          </div>

          {/* File Header */}
          <div className="p-4 border-b border-border/70 shrink-0">
            <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-muted/60 border border-border/60">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.bgColor} ${theme.textColor}`}>
                <IconComponent size={20} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="font-bold text-foreground text-sm truncate leading-snug">
                    {file.name}
                  </h3>
                  <Badge variant="secondary" className="text-[9px] uppercase tracking-wider shrink-0">
                    {file.type}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground font-medium mt-0.5">
                  {isFolder ? 'Folder' : file.size} {file.date ? `• ${file.date}` : ''}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                className="rounded-full text-muted-foreground hover:text-foreground shrink-0"
                aria-label="Close action sheet"
              >
                <X size={16} />
              </Button>
            </div>

            {/* Quick Action Bar (4 primary actions in 1 compact row) */}
            <div className="grid grid-cols-4 gap-2 mt-3">
              <Button
                variant="outline"
                onClick={() => { onClose(); onOpen(file); }}
                className="h-auto flex-col gap-1.5 py-2.5 px-2 rounded-2xl bg-muted/40 border-border/60 hover:bg-primary/10 hover:text-primary hover:border-primary/30"
              >
                {isFolder ? <FolderOpen size={18} className="text-blue-500" /> : <Eye size={18} className="text-blue-500" />}
                <span className="text-[11px] font-semibold">{isFolder ? 'Open' : 'Preview'}</span>
              </Button>

              <Button
                variant="outline"
                onClick={() => { onClose(); onDownload(file); }}
                className="h-auto flex-col gap-1.5 py-2.5 px-2 rounded-2xl bg-muted/40 border-border/60 hover:bg-teal-500/10 hover:text-teal-500 hover:border-teal-500/30"
              >
                {isFolder ? <Archive size={18} className="text-amber-500" /> : <Download size={18} className="text-teal-500" />}
                <span className="text-[11px] font-semibold">{isFolder ? 'ZIP' : 'Save'}</span>
              </Button>

              {onShare && (
                <Button
                  variant="outline"
                  onClick={() => { onClose(); onShare(file.id); }}
                  className="h-auto flex-col gap-1.5 py-2.5 px-2 rounded-2xl bg-muted/40 border-border/60 hover:bg-emerald-500/10 hover:text-emerald-500 hover:border-emerald-500/30"
                >
                  <Share2 size={18} className="text-emerald-500" />
                  <span className="text-[11px] font-semibold">Share</span>
                </Button>
              )}

              {onStar && (
                <Button
                  variant="outline"
                  onClick={() => { onClose(); onStar(file.id, !file.starred); }}
                  className={`h-auto flex-col gap-1.5 py-2.5 px-2 rounded-2xl border-border/60 ${
                    file.starred
                      ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                      : 'bg-muted/40 hover:bg-amber-500/10 hover:text-amber-500 hover:border-amber-500/30'
                  }`}
                >
                  <Star size={18} className={file.starred ? 'fill-amber-500 text-amber-500' : 'text-amber-500'} />
                  <span className="text-[11px] font-semibold">{file.starred ? 'Starred' : 'Star'}</span>
                </Button>
              )}
            </div>
          </div>

          {/* Secondary Actions List (Clean & Compact) */}
          <div className="p-2.5 space-y-0.5 overflow-y-auto overscroll-contain">
            <CompactRow
              icon={<Edit2 size={16} />}
              iconBg="bg-indigo-500/10 text-indigo-500"
              label="Rename"
              onClick={() => { onClose(); onRename(file); }}
            />

            {onMove && (
              <CompactRow
                icon={<Move size={16} />}
                iconBg="bg-orange-500/10 text-orange-500"
                label="Move to Folder"
                onClick={() => { onClose(); onMove(file); }}
              />
            )}

            {onShowInfo && (
              <CompactRow
                icon={<Info size={16} />}
                iconBg="bg-amber-500/10 text-amber-500"
                label="Details & Info"
                onClick={() => { onClose(); onShowInfo(file); }}
              />
            )}

            {onHide && (
              <CompactRow
                icon={<EyeOff size={16} />}
                iconBg="bg-muted text-muted-foreground"
                label={file.isHidden ? 'Unhide from Vault' : 'Hide from Explorer'}
                onClick={() => { onClose(); onHide(file.id); }}
              />
            )}

            {onDelete && (
              <>
                <div className="h-px bg-border/70 my-1.5 mx-2" />
                <CompactRow
                  icon={<Trash2 size={16} />}
                  iconBg="bg-destructive/15 text-destructive"
                  label="Move to Trash"
                  destructive
                  onClick={() => { onClose(); onDelete(file.id); }}
                />
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
