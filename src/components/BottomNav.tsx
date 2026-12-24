import { Home, Folder, Settings } from 'lucide-react';
import { motion } from 'motion/react';
import { Button } from '@/components/ui/button';

interface BottomNavProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export default function BottomNav({ activeTab, setActiveTab }: BottomNavProps) {
  const tabs = [
    { id: 'home', icon: Home, label: 'Home' },
    { id: 'files', icon: Folder, label: 'Files' },
    { id: 'settings', icon: Settings, label: 'Settings' },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 bg-card/90 backdrop-blur-xl border-t border-border px-2 sm:px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-around items-center z-50 transition-colors md:hidden shadow-[0_-4px_24px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_24px_rgba(0,0,0,0.35)]"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <Button
            key={tab.id}
            variant="ghost"
            onClick={() => setActiveTab(tab.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`h-auto flex-col items-center gap-1 relative px-5 py-2 rounded-2xl transition-all ${
              isActive
                ? 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'
                : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
            }`}
          >
            <motion.div
              animate={{ scale: isActive ? 1.12 : 1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              className="p-0.5"
            >
              <Icon size={22} />
            </motion.div>
            <span className={`text-[10px] font-semibold tracking-tight ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
              {tab.label}
            </span>
            {isActive && (
              <motion.div
                layoutId="activeTab"
                className="absolute -top-0.5 w-6 h-1 bg-primary rounded-full"
              />
            )}
          </Button>
        );
      })}
    </nav>
  );
}
