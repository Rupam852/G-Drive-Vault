import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FileItem } from '../types';
import { Folder, Move, Check } from 'lucide-react';
import { useState } from 'react';

interface MoveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (newParentId: string) => void;
  file: FileItem | null;
  folders: FileItem[];
  currentFolderId: string;
}

export default function MoveDialog({ isOpen, onClose, onConfirm, file, folders, currentFolderId }: MoveDialogProps) {
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');

  const handleConfirm = () => {
    if (selectedFolderId) {
      onConfirm(selectedFolderId);
      onClose();
      setSelectedFolderId('');
    }
  };

  if (!file) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[440px] w-[92vw] bg-card/95 backdrop-blur-xl border border-border/80 rounded-3xl p-6 shadow-2xl">
        <DialogHeader className="pb-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-500 shrink-0">
              <Move size={18} />
            </div>
            <div className="min-w-0 flex-1 text-left">
              <DialogTitle className="text-base font-bold text-foreground truncate">
                Move "{file.name}"
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">Select a destination folder</p>
            </div>
          </div>
        </DialogHeader>

        <div className="py-3">
          <div className="max-h-64 overflow-y-auto space-y-1.5 p-2 bg-muted/40 border border-border/70 rounded-2xl">
            <Button
              variant="ghost"
              onClick={() => setSelectedFolderId('root')}
              className={`w-full h-11 justify-start gap-3 px-3 rounded-xl text-left ${
                selectedFolderId === 'root'
                  ? 'bg-primary/10 text-primary border border-primary/30 hover:bg-primary/15'
                  : 'hover:bg-muted/80 text-foreground'
              }`}
            >
              <Folder size={18} className={selectedFolderId === 'root' ? 'text-primary' : 'text-amber-500'} />
              <span className="font-semibold text-sm flex-1 truncate">My Drive (Root)</span>
              {currentFolderId === 'root' && <Badge variant="secondary" className="text-[10px]">Current</Badge>}
              {selectedFolderId === 'root' && <Check size={15} className="text-primary shrink-0" />}
            </Button>

            {folders.filter(f => f.id !== file.id).map(folder => {
              const isSelected = selectedFolderId === folder.id;
              return (
                <Button
                  key={folder.id}
                  variant="ghost"
                  onClick={() => setSelectedFolderId(folder.id)}
                  className={`w-full h-11 justify-start gap-3 px-3 rounded-xl text-left ${
                    isSelected
                      ? 'bg-primary/10 text-primary border border-primary/30 hover:bg-primary/15'
                      : 'hover:bg-muted/80 text-foreground'
                  }`}
                >
                  <Folder size={18} className={isSelected ? 'text-primary' : 'text-amber-500'} />
                  <span className="font-semibold text-sm flex-1 truncate">{folder.name}</span>
                  {currentFolderId === folder.id && <Badge variant="secondary" className="text-[10px]">Current</Badge>}
                  {isSelected && <Check size={15} className="text-primary shrink-0" />}
                </Button>
              );
            })}

            {folders.filter(f => f.id !== file.id).length === 0 && (
              <p className="text-center text-xs text-muted-foreground py-5">No other folders available here.</p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={onClose} className="rounded-xl flex-1 sm:flex-initial">Cancel</Button>
          <Button onClick={handleConfirm} disabled={!selectedFolderId || selectedFolderId === currentFolderId} className="rounded-xl flex-1 sm:flex-initial font-semibold">
            Move Here
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
