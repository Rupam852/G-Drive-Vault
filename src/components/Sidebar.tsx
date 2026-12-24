import { Home, Folder, Settings, LogOut, ChevronRight, ChevronsUpDown, UserCheck } from 'lucide-react';
import { motion } from 'motion/react';
import React from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  user: any;
  onLogout: () => void;
  onSwitchAccount?: () => void;
}

export default function Sidebar({ activeTab, setActiveTab, user, onLogout, onSwitchAccount }: SidebarProps) {
  const tabs = [
    { id: 'home', icon: Home, label: 'Dashboard' },
    { id: 'files', icon: Folder, label: 'My Files' },
    { id: 'settings', icon: Settings, label: 'Settings' },
  ];

  const initials = (user?.name || 'DV')
    .split(' ')
    .map((p: string) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside className="hidden md:flex flex-col md:w-64 lg:w-72 shrink-0 h-dvh bg-sidebar border-r border-sidebar-border sticky top-0 transition-colors z-40">
      <div className="p-7">
        <div className="flex items-center gap-3 mb-9">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center text-white">
            <svg viewBox="0 0 108 108" className="w-7 h-7 text-white" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M54 20L84 37V71L54 88L24 71V37L54 20Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
              <path d="M39 64C36 64 34 61.5 34 58.5C34 55.5 36.5 53 39.5 53C40 53 41 53 42 54C43 49 48 46 53 46C57 46 61 49 62 53C62.5 53 63 53 63.5 53C66.5 53 69 55.5 69 58.5C69 61.5 66.5 64 63.5 64H39Z" fill="currentColor" />
              <circle cx="54" cy="31" r="3" fill="currentColor" fillOpacity="0.5" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground leading-none tracking-tight">DriveVault</h1>
            <p className="text-[10px] text-muted-foreground font-medium tracking-widest uppercase mt-1">Encrypted Drive</p>
          </div>
        </div>

        <nav className="space-y-2.5" aria-label="Main navigation">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <Button
                key={tab.id}
                variant="ghost"
                onClick={() => setActiveTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full h-14 justify-start gap-3.5 px-4.5 rounded-2xl transition-all duration-200 group relative
                  ${isActive
                    ? 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary shadow-sm ring-1 ring-primary/15'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                  }
                `}
              >
                <Icon size={22} className={isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground transition-colors'} />
                <span className="font-semibold text-[15px]">{tab.label}</span>
                {isActive && (
                  <motion.div
                    layoutId="sidebarActive"
                    className="absolute left-0 w-1 h-7 bg-primary rounded-r-full"
                  />
                )}
                <ChevronRight size={17} className={`ml-auto transition-all ${isActive ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-2'}`} />
              </Button>
            );
          })}
        </nav>
      </div>

      <div className="mt-auto p-4 border-t border-sidebar-border/80">
        <DropdownMenu>
          <DropdownMenuTrigger className="w-full flex items-center gap-3 p-3 rounded-2xl bg-muted/60 border border-border/60 hover:bg-muted hover:border-border transition-all cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Avatar className="w-10 h-10 border-2 border-background shadow-sm shrink-0">
              <AvatarImage src={user?.picture} alt={user?.name || 'Profile'} referrerPolicy="no-referrer" />
              <AvatarFallback className="bg-primary/15 text-primary text-xs font-bold">{initials}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground leading-tight">{user?.name}</p>
              <p className="text-[10.5px] text-muted-foreground break-words leading-snug mt-0.5">{user?.email}</p>
            </div>
            <ChevronsUpDown size={16} className="text-muted-foreground shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-64">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="normal-case tracking-normal py-2">
                <p className="text-xs font-bold text-foreground truncate">{user?.name}</p>
                <p className="text-[11px] font-normal text-muted-foreground break-all mt-0.5">{user?.email}</p>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {onSwitchAccount && (
              <DropdownMenuItem onClick={onSwitchAccount} className="gap-2.5 py-2.5">
                <UserCheck size={16} className="text-primary" />
                <span>Switch Account</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setActiveTab('settings')} className="gap-2.5 py-2.5">
              <Settings size={16} className="text-muted-foreground" />
              <span>Account Settings</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onLogout} className="gap-2.5 py-2.5">
              <LogOut size={16} />
              <span>Sign Out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
