import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useState, useEffect } from 'react';
import { FileItem } from '../types';
import { X, Link, Users, Loader2, UserPlus, ShieldAlert, Check, Shield, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

interface PermissionList {
  id: string;
  emailAddress?: string;
  role: string;
  type: string;
  displayName?: string;
  photoLink?: string;
}

interface ShareDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onManageAccess: () => void;
  file: FileItem | null;
  tokens: any;
}

export default function ShareDialog({ isOpen, onClose, onManageAccess, file, tokens }: ShareDialogProps) {
  const [permissions, setPermissions] = useState<PermissionList[]>([]);
  const [loading, setLoading] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<'reader' | 'writer'>('reader');
  const [addingEmail, setAddingEmail] = useState(false);

  // Android Hardware Back Gesture support
  useEffect(() => {
    if (!isOpen) return;

    const handleVaultBack = (e: any) => {
      e.preventDefault();
      onClose(); // Screen 1 back gesture closes the dialog completely
    };

    window.addEventListener('vault-back', handleVaultBack);
    return () => window.removeEventListener('vault-back', handleVaultBack);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen && file && tokens) {
      fetchPermissions();
    } else {
      setPermissions([]);
      setNewEmail('');
    }
  }, [isOpen, file, tokens]);

  const fetchPermissions = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/drive/files/${file.id}/permissions`, {
        headers: { 'x-goog-tokens': JSON.stringify(tokens) },
        credentials: 'include'
      });
      if (res.ok) {
        setPermissions(await res.json());
      }
    } catch (err) {
      console.error('Error fetching permissions in ShareDialog:', err);
    }
    setLoading(false);
  };

  const handleAddAccess = async () => {
    if (!newEmail || !file || !newEmail.includes('@')) {
      toast.error('Please enter a valid email address');
      return;
    }
    setAddingEmail(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/drive/files/${file.id}/permissions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-tokens': JSON.stringify(tokens)
        },
        body: JSON.stringify({ emailAddress: newEmail, role: newRole }),
        credentials: 'include'
      });
      if (res.ok) {
        toast.success(`Access granted to ${newEmail} as ${newRole === 'reader' ? 'Viewer' : 'Editor'}`);
        setNewEmail('');
        fetchPermissions();
      } else {
        toast.error('Failed to add access');
      }
    } catch (err) {
      toast.error('Error adding access');
    }
    setAddingEmail(false);
  };

  const handleCopyLink = () => {
    if (!file) return;
    const link = file.webViewLink ||
      (file.type === 'folder'
        ? `https://drive.google.com/drive/folders/${file.id}?usp=sharing`
        : `https://drive.google.com/file/d/${file.id}/view?usp=sharing`);
    navigator.clipboard.writeText(link).then(() => {
      toast.success('📋 Link copied to clipboard!');
    }).catch(() => {
      toast.error('Failed to copy link');
    });
  };

  if (!file) return null;

  const owner = permissions.find(p => p.role === 'owner');
  const sharedUsers = permissions.filter(p => p.role !== 'owner' && p.type === 'user');
  const anyoneAccess = permissions.find(p => p.type === 'anyone');

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[94vw] sm:max-w-md bg-card/95 backdrop-blur-xl border border-border/80 rounded-3xl p-6 overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200 [&>button.absolute]:hidden">
        
        {/* Custom Header */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/70 w-full min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0">
              <UserPlus size={18} />
            </div>
            <DialogTitle className="text-base sm:text-lg font-bold text-foreground truncate min-w-0 flex-1" title={`Share "${file.name}"`}>
              Share "{file.name}"
            </DialogTitle>
          </div>
          
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            className="rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
            aria-label="Close dialog"
          >
            <X size={16} />
          </Button>
        </div>

        {/* Content */}
        <div className="mt-5 space-y-6 min-w-0 w-full">
          
          {/* Add People Section */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
              Add people and groups
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  placeholder="Add email address"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="rounded-2xl border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 focus-visible:ring-blue-500 pr-24"
                  onKeyDown={(e) => e.key === 'Enter' && handleAddAccess()}
                />
                
                {/* Role Switcher */}
                <DropdownMenu>
                  <DropdownMenuTrigger className="absolute right-1.5 top-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-xl border border-border/60 bg-card text-xs font-semibold px-2.5 text-foreground hover:bg-muted cursor-pointer transition-colors">
                    <span>{newRole === 'writer' ? 'Editor' : 'Viewer'}</span>
                    <ChevronDown size={13} className="text-muted-foreground" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[120px]">
                    <DropdownMenuItem onClick={() => setNewRole('reader')} className="justify-between">
                      <span>Viewer</span>
                      {newRole === 'reader' && <Check size={14} className="text-primary" />}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setNewRole('writer')} className="justify-between">
                      <span>Editor</span>
                      {newRole === 'writer' && <Check size={14} className="text-primary" />}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <Button
                onClick={handleAddAccess}
                disabled={addingEmail || !newEmail}
                className="rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-semibold shrink-0 px-4"
              >
                {addingEmail ? <Loader2 size={16} className="animate-spin" /> : 'Share'}
              </Button>
            </div>
          </div>

          {/* Quick Access Overview */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
              <Users size={14} />
              People with access
            </h4>
            
            <div className="flex items-center gap-2">
              {loading ? (
                <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                  <Loader2 size={14} className="animate-spin text-blue-500" />
                  <span>Loading access list...</span>
                </div>
              ) : (
                <div className="flex -space-x-2.5 overflow-hidden">
                  {/* Owner Avatar */}
                  {owner && (
                    <div className="w-8 h-8 rounded-full border-2 border-white dark:border-slate-900 bg-blue-600 text-white flex items-center justify-center text-xs font-bold uppercase cursor-pointer" title={`${owner.displayName || 'Owner'} (Owner)`}>
                      {owner.photoLink ? (
                        <img src={owner.photoLink} alt="Owner" className="w-full h-full rounded-full" />
                      ) : (
                        owner.displayName?.[0] || 'O'
                      )}
                    </div>
                  )}

                  {/* Shared Users */}
                  {sharedUsers.slice(0, 3).map((u) => (
                    <div key={u.id} className="w-8 h-8 rounded-full border-2 border-white dark:border-slate-900 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-xs font-bold uppercase" title={`${u.displayName || u.emailAddress} (${u.role})`}>
                      {u.photoLink ? (
                        <img src={u.photoLink} alt="User" className="w-full h-full rounded-full" />
                      ) : (
                        u.displayName?.[0] || u.emailAddress?.[0] || 'U'
                      )}
                    </div>
                  ))}

                  {/* Overflow */}
                  {sharedUsers.length > 3 && (
                    <div className="w-8 h-8 rounded-full border-2 border-white dark:border-slate-900 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center text-xs font-semibold">
                      +{sharedUsers.length - 3}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* General Access Overview */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/40 flex items-start gap-3">
            <div className="shrink-0 w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 mt-0.5">
              {anyoneAccess ? <Shield className="text-emerald-500" size={20} /> : <ShieldAlert className="text-amber-500" size={20} />}
            </div>
            
            <div className="min-w-0 flex-1">
              <h5 className="text-xs font-bold text-slate-700 dark:text-slate-200">General access</h5>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {anyoneAccess ? (
                  <span>
                    <strong>Anyone with the link</strong> can{' '}
                    {anyoneAccess.role === 'writer' ? 'Edit' : 'View'}
                  </span>
                ) : (
                  <span>
                    <strong>Restricted</strong> • Only people added can open with the link
                  </span>
                )}
              </p>
              
              <button
                onClick={onManageAccess}
                className="text-xs font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 mt-2 block transition-colors"
              >
                Manage access
              </button>
            </div>
          </div>

        </div>

        {/* Footer */}
        <DialogFooter className="mt-6 flex flex-row items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800/60 pt-4 w-full">
          <Button
            variant="outline"
            onClick={handleCopyLink}
            className="rounded-2xl border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 gap-2 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/40 active:scale-95 transition-all py-2 px-4 text-xs"
          >
            <Link size={14} />
            Copy link
          </Button>

          <Button
            onClick={onClose}
            className="rounded-2xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-semibold px-6 active:scale-95 transition-all text-xs"
          >
            Done
          </Button>
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
}
