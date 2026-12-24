import { GoogleSignIn } from '@capawesome/capacitor-google-sign-in';
import { Capacitor } from '@capacitor/core';
import {
  Shield, Lock, FolderOpen, Download, Menu, X, ChevronDown,
  Sun, Moon, Zap, FileText, Music, Film, Image as ImageIcon,
  Box, Smartphone, Search, Play, Fingerprint, Globe, Layers, CheckCircle2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { useState, useMemo } from 'react';

const WEB_CLIENT_ID = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || '';
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const APK_DOWNLOAD_URL = import.meta.env.VITE_APK_DOWNLOAD_URL || '';
const GITHUB_PROFILE_URL = 'https://github.com/Rupam852';

interface LoginProps {
  onLoginSuccess: (tokens?: any) => void;
  isDarkMode?: boolean;
  onToggleTheme?: () => void;
}

const PREVIEW_FILES = [
  { id: '1', name: 'Q4_Product_Roadmap.pdf', category: 'document', size: '4.8 MB', modified: '2 hours ago', icon: FileText, color: 'text-amber-600 dark:text-amber-400 bg-amber-500/10' },
  { id: '2', name: 'DriveVault_v1.6_Release.apk', category: 'apk', size: '18.4 MB', modified: 'Yesterday', icon: Box, color: 'text-teal-600 dark:text-teal-400 bg-teal-500/10' },
  { id: '3', name: 'Product_Launch_4K_Master.mkv', category: 'video', size: '2.4 GB', modified: '3 days ago', icon: Film, color: 'text-purple-600 dark:text-purple-400 bg-purple-500/10' },
  { id: '4', name: 'Podcast_Episode_14_Master.flac', category: 'audio', size: '48.2 MB', modified: 'Oct 11', icon: Music, color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' },
  { id: '5', name: 'Design_System_Tokens.png', category: 'image', size: '3.1 MB', modified: 'Oct 09', icon: ImageIcon, color: 'text-blue-600 dark:text-blue-400 bg-blue-500/10' },
  { id: '6', name: 'Client_Deliverables_2026', category: 'folder', size: '12 items', modified: 'Oct 08', icon: FolderOpen, color: 'text-yellow-600 dark:text-yellow-400 bg-yellow-500/10' },
];

const FEATURES = [
  {
    icon: Play,
    title: 'Instant 4K Streaming',
    description: 'Watch large videos and listen to lossless audio directly from Google Drive using byte-range streaming without waiting for full downloads.',
    accent: 'text-purple-600 dark:text-purple-400 bg-purple-500/10',
  },
  {
    icon: Fingerprint,
    title: 'Biometric & Enclave Lock',
    description: 'On Android, your vault is protected by hardware-backed keystore encryption and native fingerprint or face unlock.',
    accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
  },
  {
    icon: Zap,
    title: 'Smart Local Caching',
    description: 'Folder trees, metadata, and themes are cached locally so browsing and searching feel immediate with fewer network requests.',
    accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
  },
  {
    icon: Shield,
    title: 'Zero Third-Party Storage',
    description: 'Your files stay in your own Google Drive. DriveVault never copies, indexes, or stores your personal files on external servers.',
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
  },
  {
    icon: Layers,
    title: 'Distraction-Free Viewer',
    description: 'Clean previews for PDFs, images, videos, and audio with fullscreen mode, quick share controls, and clutter-free navigation.',
    accent: 'text-teal-600 dark:text-teal-400 bg-teal-500/10',
  },
  {
    icon: Globe,
    title: 'Web & Native Android',
    description: 'Use the responsive web app on any browser or install the native Android app for background transfers and biometric lock.',
    accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10',
  },
];

const FAQS = [
  {
    q: 'Does DriveVault store any of my files on its own servers?',
    a: 'No. DriveVault connects directly to your Google Drive using official Google OAuth 2.0. All your files remain inside your Google account.'
  },
  {
    q: 'Can I stream large videos without downloading them first?',
    a: 'Yes. DriveVault uses HTTP byte-range requests so you can seek and play large MP4, MKV, and audio files immediately.'
  },
  {
    q: 'How is my account protected on the Android app?',
    a: 'On Android, credentials are secured using the device hardware keystore and can be locked behind native biometric authentication.'
  },
  {
    q: 'Can I switch accounts or revoke access anytime?',
    a: 'Yes. You can switch accounts or sign out directly from the app, or revoke DriveVault permissions anytime from your Google Account security settings.'
  },
];

export default function Login({ onLoginSuccess, isDarkMode = false, onToggleTheme }: LoginProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeFaq, setActiveFaq] = useState<number | null>(0);
  const [explorerCategory, setExplorerCategory] = useState<string>('all');
  const [explorerSearch, setExplorerSearch] = useState<string>('');

  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleGoogleLogin = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        await GoogleSignIn.initialize({
          clientId: WEB_CLIENT_ID,
          scopes: [
            'https://www.googleapis.com/auth/drive',
            'https://www.googleapis.com/auth/userinfo.email',
            'https://www.googleapis.com/auth/userinfo.profile',
          ],
        });

        const result = await GoogleSignIn.signIn();
        if (!result.serverAuthCode) throw new Error('No serverAuthCode returned from Google');

        const response = await fetch(`${API_BASE_URL}/api/auth/native`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: result.serverAuthCode }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          if (errData.error === 'missing_refresh_token') {
            throw new Error(errData.message || 'Please try signing in once more to grant Drive access.');
          }
          throw new Error('Token exchange failed on server');
        }

        const authData = await response.json();
        localStorage.setItem('drive_vault_tokens', JSON.stringify(authData.tokens));
        onLoginSuccess(authData.tokens);
        toast.success('Signed in successfully!');
      } catch (error: any) {
        console.error('[Native Login] Error:', error);
        toast.error('Login failed: ' + (error.message || 'Unknown error'));
      }
      return;
    }

    try {
      const popup = window.open('', 'google_oauth', 'width=600,height=700');
      if (!popup) {
        toast.error('Popup was blocked. Please allow popups for this site.');
        return;
      }

      const redirectUri = `${window.location.origin}/auth/callback`;
      const response = await fetch(`${API_BASE_URL}/api/auth/url?redirectUri=${encodeURIComponent(redirectUri)}`);
      if (!response.ok) {
        popup.close();
        throw new Error('Could not get auth URL from server');
      }
      const { url } = await response.json();
      popup.location.href = url;
    } catch (error) {
      console.error('Login error:', error);
      toast.error('Failed to initiate login');
    }
  };

  const filteredPreviewFiles = useMemo(() => {
    return PREVIEW_FILES.filter((file) => {
      const matchesCat = explorerCategory === 'all' || file.category === explorerCategory;
      const matchesSearch = file.name.toLowerCase().includes(explorerSearch.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [explorerCategory, explorerSearch]);

  // ── NATIVE MOBILE LAYOUT (Android / iOS) ───────────────────────────────────
  if (Capacitor.isNativePlatform()) {
    return (
      <div className="min-h-dvh bg-background text-foreground font-sans flex flex-col justify-between p-6 select-none">
        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>DriveVault Mobile</span>
          </div>
          {onToggleTheme && (
            <button
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
            >
              {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          )}
        </div>

        <div className="flex-1 flex flex-col justify-center items-center max-w-sm mx-auto w-full space-y-8">
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.25 }}
            className="w-20 h-20 rounded-3xl bg-card border border-border flex items-center justify-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground">
              <svg viewBox="0 0 108 108" className="w-7 h-7" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M54 20L84 37V71L54 88L24 71V37L54 20Z" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
                <path d="M39 64C36 64 34 61.5 34 58.5C34 55.5 36.5 53 39.5 53C40 53 41 53 42 54C43 49 48 46 53 46C57 46 61 49 62 53C62.5 53 63 53 63.5 53C66.5 53 69 55.5 69 58.5C69 61.5 66.5 64 63.5 64H39Z" fill="currentColor" />
                <circle cx="54" cy="31" r="3" fill="currentColor" fillOpacity="0.5" />
              </svg>
            </div>
          </motion.div>

          <div className="text-center space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">DriveVault</h1>
            <p className="text-muted-foreground text-sm max-w-xs mx-auto leading-relaxed">
              Fast, biometric-locked access to your Google Drive files and media.
            </p>
          </div>

          <div className="w-full space-y-3">
            <button
              onClick={handleGoogleLogin}
              className="w-full h-13 bg-primary hover:opacity-95 active:scale-[0.99] transition-all text-primary-foreground rounded-2xl font-semibold text-sm flex items-center justify-center gap-3 cursor-pointer"
            >
              <img src="https://www.google.com/favicon.ico" className="w-4.5 h-4.5" alt="Google" />
              <span>Sign in with Google</span>
            </button>

            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Lock size={13} className="text-emerald-500" />
              <span>Protected by device keystore & biometrics</span>
            </div>
          </div>
        </div>

        <div className="text-center py-2 flex justify-center gap-5 text-xs text-muted-foreground">
          <a href="/privacy-policy" target="_blank" className="hover:text-foreground transition-colors">Privacy Policy</a>
          <span>·</span>
          <a href="/terms-of-service" target="_blank" className="hover:text-foreground transition-colors">Terms of Service</a>
        </div>
      </div>
    );
  }

  // ── WEB DESKTOP / MOBILE BROWSER LAYOUT ─────────────────────────────────────
  return (
    <div className="min-h-dvh bg-background text-foreground font-sans overflow-x-hidden selection:bg-primary/20 transition-colors duration-300">

      {/* ── FLOATING GLASS PILL NAVBAR ── */}
      <header className="fixed top-0 left-0 right-0 z-50 px-3 sm:px-6 pt-3 sm:pt-4 pointer-events-none">
        <div className="pointer-events-auto max-w-6xl mx-auto h-14 sm:h-[60px] px-3 sm:px-5 rounded-2xl sm:rounded-full bg-card/85 border border-border/90 backdrop-blur-2xl flex items-center justify-between gap-2 shadow-[0_8px_30px_rgba(15,23,42,0.06)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.35)] transition-all">
          {/* Brand */}
          <button
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-full bg-primary flex items-center justify-center text-primary-foreground">
              <svg viewBox="0 0 108 108" className="w-4.5 h-4.5 sm:w-5 sm:h-5" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M54 20L84 37V71L54 88L24 71V37L54 20Z" stroke="currentColor" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
                <path d="M39 64C36 64 34 61.5 34 58.5C34 55.5 36.5 53 39.5 53C40 53 41 53 42 54C43 49 48 46 53 46C57 46 61 49 62 53C62.5 53 63 53 63.5 53C66.5 53 69 55.5 69 58.5C69 61.5 66.5 64 63.5 64H39Z" fill="currentColor" />
                <circle cx="54" cy="31" r="3" fill="currentColor" fillOpacity="0.6" />
              </svg>
            </div>
            <span className="font-bold text-sm sm:text-base tracking-tight text-foreground">DriveVault</span>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 text-[13px] font-medium">
            {[
              { id: 'preview', label: 'Preview' },
              { id: 'features', label: 'Features' },
              { id: 'security', label: 'How it works' },
              { id: 'faq', label: 'FAQ' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => scrollToSection(item.id)}
                className="whitespace-nowrap px-3.5 py-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <a
              href={GITHUB_PROFILE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="GitHub Profile"
              aria-label="GitHub Profile"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-muted/70 border border-border/80 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
            </a>

            {onToggleTheme && (
              <button
                onClick={onToggleTheme}
                aria-label="Toggle Dark / Light Theme"
                className="hidden lg:flex w-9 h-9 rounded-full bg-muted/70 border border-border/80 items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                {isDarkMode ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} />}
              </button>
            )}

            {APK_DOWNLOAD_URL && (
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Download Android APK"
                aria-label="Download Android APK"
                className="flex items-center justify-center gap-1.5 w-8 h-8 sm:w-9 sm:h-9 md:w-auto md:h-9 md:px-3.5 rounded-full bg-muted/70 border border-border/80 text-xs font-medium text-foreground hover:bg-muted transition-colors whitespace-nowrap"
              >
                <Smartphone size={15} className="text-teal-500 shrink-0" />
                <span className="hidden md:inline">Android APK</span>
              </a>
            )}

            <Button
              onClick={handleGoogleLogin}
              className="h-8 sm:h-9 px-3 sm:px-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-semibold text-xs flex items-center gap-1.5 sm:gap-2 active:scale-95 transition-all whitespace-nowrap cursor-pointer"
            >
              <img src="https://www.google.com/favicon.ico" className="w-3.5 h-3.5 shrink-0" alt="Google" />
              <span>Sign in</span>
            </Button>

            <button
              aria-label="Toggle navigation menu"
              className="lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Floating Mobile Menu Card */}
        {mobileMenuOpen && (
          <div className="pointer-events-auto lg:hidden max-w-6xl mx-auto mt-2.5 rounded-2xl bg-card/95 border border-border backdrop-blur-2xl p-2.5 space-y-1 flex flex-col text-sm shadow-xl">
            {[
              { id: 'preview', label: 'Preview' },
              { id: 'features', label: 'Features' },
              { id: 'security', label: 'How it works' },
              { id: 'faq', label: 'FAQ' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => { scrollToSection(item.id); setMobileMenuOpen(false); }}
                className="text-left px-3.5 py-2.5 rounded-xl font-medium text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            {onToggleTheme && (
              <button
                onClick={onToggleTheme}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-xl font-medium text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
              >
                <span>{isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                {isDarkMode ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} />}
              </button>
            )}
            {APK_DOWNLOAD_URL && (
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2.5 rounded-xl text-teal-600 dark:text-teal-400 font-semibold flex items-center gap-2 hover:bg-muted/60 transition-colors"
              >
                <Download size={15} /> Download Android App
              </a>
            )}
          </div>
        )}
      </header>

      {/* ── HERO SECTION ── */}
      <section className="pt-28 sm:pt-32 md:pt-36 pb-12 sm:pb-16 px-4 sm:px-6 max-w-5xl mx-auto text-center">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-6"
        >
          <h1 className="text-3xl sm:text-5xl md:text-6xl font-bold tracking-tight text-foreground leading-[1.1] max-w-4xl mx-auto">
            A calmer, faster workspace for your Google Drive.
          </h1>

          <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Browse folders instantly, stream 4K videos without full downloads, and keep your mobile vault locked behind biometrics — with zero third-party file storage.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button
              onClick={handleGoogleLogin}
              className="w-full sm:w-auto h-12 px-6 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-semibold text-sm flex items-center justify-center gap-2.5 active:scale-[0.98] transition-all cursor-pointer"
            >
              <img src="https://www.google.com/favicon.ico" className="w-4 h-4" alt="Google" />
              <span>Continue with Google</span>
            </Button>

            {APK_DOWNLOAD_URL ? (
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto h-12 px-6 rounded-full bg-card border border-border hover:bg-muted/70 text-foreground font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Download size={16} className="text-teal-500" />
                <span>Download Android APK</span>
              </a>
            ) : (
              <button
                onClick={() => scrollToSection('preview')}
                className="w-full sm:w-auto h-12 px-6 rounded-full bg-card border border-border hover:bg-muted/70 text-foreground font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>See live preview</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-emerald-500" /> Official Google OAuth 2.0
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-emerald-500" /> Direct media streaming
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-emerald-500" /> Open source
            </span>
          </div>
        </motion.div>
      </section>

      {/* ── INTERACTIVE PRODUCT PREVIEW ── */}
      <section id="preview" className="pb-16 sm:pb-24 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="rounded-3xl bg-card border border-border shadow-[0_20px_60px_rgba(15,23,42,0.06)] dark:shadow-[0_20px_60px_rgba(0,0,0,0.35)] overflow-hidden">
          {/* Window Bar */}
          <div className="h-11 px-4 sm:px-5 border-b border-border flex items-center justify-between bg-muted/40">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-border" />
              <span className="w-2.5 h-2.5 rounded-full bg-border" />
              <span className="w-2.5 h-2.5 rounded-full bg-border" />
            </div>
            <span className="text-xs font-medium text-muted-foreground">DriveVault Workspace</span>
            <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">Synced</span>
          </div>

          <div className="p-4 sm:p-6 md:p-8 space-y-5">
            {/* Search & Category Filters */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Filter sample files..."
                  value={explorerSearch}
                  onChange={(e) => setExplorerSearch(e.target.value)}
                  className="w-full h-10 pl-9 pr-3.5 rounded-xl bg-background border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['all', 'video', 'document', 'audio', 'image', 'folder'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setExplorerCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-colors cursor-pointer ${
                      explorerCategory === cat
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/70 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean File List */}
            <div className="rounded-2xl border border-border bg-background/60 overflow-hidden divide-y divide-border/70">
              <div className="grid grid-cols-12 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted/30">
                <div className="col-span-8 sm:col-span-7">Name</div>
                <div className="col-span-4 sm:col-span-2 text-right">Size</div>
                <div className="hidden sm:block sm:col-span-3 text-right">Modified</div>
              </div>

              {filteredPreviewFiles.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No matching files in preview.
                </div>
              ) : (
                filteredPreviewFiles.map((file) => {
                  const IconComp = file.icon;
                  return (
                    <div
                      key={file.id}
                      className="grid grid-cols-12 px-4 py-3 items-center text-sm hover:bg-muted/40 transition-colors"
                    >
                      <div className="col-span-8 sm:col-span-7 flex items-center gap-3 min-w-0 pr-2">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${file.color}`}>
                          <IconComp size={16} />
                        </div>
                        <span className="font-medium text-foreground truncate">{file.name}</span>
                      </div>
                      <div className="col-span-4 sm:col-span-2 text-right text-xs text-muted-foreground tabular-nums">
                        {file.size}
                      </div>
                      <div className="hidden sm:block sm:col-span-3 text-right text-xs text-muted-foreground">
                        {file.modified}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── FEATURES GRID ── */}
      <section id="features" className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="max-w-2xl space-y-3 mb-10 sm:mb-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Features</p>
          <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
            Everything you need to navigate Drive without friction.
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Designed for speed, eye comfort, and everyday reliability across desktop and mobile.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {FEATURES.map((feature) => {
            const IconComp = feature.icon;
            return (
              <div
                key={feature.title}
                className="p-6 rounded-2xl bg-card border border-border flex flex-col gap-4 transition-colors hover:border-primary/30"
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${feature.accent}`}>
                  <IconComp size={20} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold text-foreground">{feature.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{feature.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── HOW IT WORKS ── */}
      <section id="security" className="py-16 sm:py-24 px-4 sm:px-6 max-w-6xl mx-auto">
        <div className="rounded-3xl bg-card border border-border p-6 sm:p-10 md:p-12 space-y-8">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">How it works</p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              Private by design, from sign-in to playback.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                step: '01',
                title: 'Sign in with Google',
                desc: 'Authenticate via official Google OAuth 2.0. You grant access only to your Drive workspace and can revoke it anytime.',
              },
              {
                step: '02',
                title: 'Direct encrypted pipeline',
                desc: 'Files stream directly between Google infrastructure and your device over HTTPS/TLS with byte-range seeking.',
              },
              {
                step: '03',
                title: 'Cached locally for speed',
                desc: 'Folder lists and preferences stay cached on your device for instant loading and an eye-comfortable light or dark UI.',
              },
            ].map((item) => (
              <div key={item.step} className="p-5 rounded-2xl bg-background/70 border border-border/80 space-y-2.5">
                <span className="inline-block text-xs font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full">
                  Step {item.step}
                </span>
                <h3 className="text-base font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section id="faq" className="py-16 sm:py-24 px-4 sm:px-6 max-w-3xl mx-auto">
        <div className="text-center space-y-2.5 mb-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">FAQ</p>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Common questions
          </h2>
        </div>

        <div className="space-y-3">
          {FAQS.map((faq, index) => {
            const isOpen = activeFaq === index;
            return (
              <div
                key={faq.q}
                className="rounded-2xl bg-card border border-border overflow-hidden transition-colors"
              >
                <button
                  onClick={() => setActiveFaq(isOpen ? null : index)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left font-medium text-sm sm:text-base text-foreground cursor-pointer"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    size={17}
                    className={`shrink-0 text-muted-foreground transition-transform duration-200 ${isOpen ? 'rotate-180 text-primary' : ''}`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-sm text-muted-foreground leading-relaxed">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ── BOTTOM CTA ── */}
      <section className="py-14 sm:py-20 px-4 sm:px-6 max-w-4xl mx-auto text-center">
        <div className="rounded-3xl bg-card border border-border p-8 sm:p-12 space-y-5">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Ready to open your DriveVault?
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto">
            Sign in with your Google account in seconds — no extra accounts or passwords required.
          </p>
          <div className="pt-1 flex justify-center">
            <Button
              onClick={handleGoogleLogin}
              className="h-12 px-7 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-semibold text-sm flex items-center gap-2.5 active:scale-[0.98] transition-all cursor-pointer"
            >
              <img src="https://www.google.com/favicon.ico" className="w-4 h-4" alt="Google" />
              <span>Sign in with Google</span>
            </Button>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="border-t border-border bg-card/40 mt-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-14">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 sm:gap-10">
            {/* Brand & Description */}
            <div className="sm:col-span-2 lg:col-span-1 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center text-primary-foreground">
                  <svg viewBox="0 0 108 108" className="w-4.5 h-4.5" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M54 20L84 37V71L54 88L24 71V37L54 20Z" stroke="currentColor" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
                    <path d="M39 64C36 64 34 61.5 34 58.5C34 55.5 36.5 53 39.5 53C40 53 41 53 42 54C43 49 48 46 53 46C57 46 61 49 62 53C62.5 53 63 53 63.5 53C66.5 53 69 55.5 69 58.5C69 61.5 66.5 64 63.5 64H39Z" fill="currentColor" />
                  </svg>
                </div>
                <span className="font-bold text-base text-foreground tracking-tight">DriveVault</span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-xs">
                A fast, eye-comfortable Google Drive client for Web and Android with direct 4K streaming and biometric security.
              </p>
            </div>

            {/* Product */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Product</h4>
              <ul className="space-y-2 text-xs sm:text-sm text-muted-foreground">
                <li><button onClick={() => scrollToSection('preview')} className="hover:text-foreground transition-colors cursor-pointer">Workspace Preview</button></li>
                <li><button onClick={() => scrollToSection('features')} className="hover:text-foreground transition-colors cursor-pointer">Features</button></li>
                <li><button onClick={() => scrollToSection('security')} className="hover:text-foreground transition-colors cursor-pointer">How it works</button></li>
                <li><button onClick={() => scrollToSection('faq')} className="hover:text-foreground transition-colors cursor-pointer">FAQ</button></li>
              </ul>
            </div>

            {/* Platforms */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Platforms</h4>
              <ul className="space-y-2 text-xs sm:text-sm text-muted-foreground">
                <li><button onClick={handleGoogleLogin} className="hover:text-foreground transition-colors cursor-pointer">Web Workspace</button></li>
                {APK_DOWNLOAD_URL && (
                  <li>
                    <a href={APK_DOWNLOAD_URL} target="_blank" rel="noopener noreferrer" className="hover:text-foreground transition-colors">
                      Android App (APK)
                    </a>
                  </li>
                )}
                <li><span className="text-muted-foreground/70">Direct Google OAuth 2.0</span></li>
              </ul>
            </div>

            {/* Legal */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">Legal & Developer</h4>
              <ul className="space-y-2 text-xs sm:text-sm text-muted-foreground">
                <li><a href="/privacy-policy" target="_blank" className="hover:text-foreground transition-colors">Privacy Policy</a></li>
                <li><a href="/terms-of-service" target="_blank" className="hover:text-foreground transition-colors">Terms of Service</a></li>
                <li>
                  <a
                    href={GITHUB_PROFILE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                  >
                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current" aria-hidden="true">
                      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                    </svg>
                    <span>GitHub Profile</span>
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-border/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
            <p>© {new Date().getFullYear()} DriveVault. All rights reserved.</p>
            <p>Your files remain inside your Google Drive.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
