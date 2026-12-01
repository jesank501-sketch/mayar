import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  checkIsAdmin,
  computeEffectiveAdminOnline,
  ensureUserAndThread,
} from './services/chatService';
import {
  AdminPresence,
  applyRomanticPreset,
  DEFAULT_PAGE_SETTINGS,
  DEFAULT_SPONSORED_LINKS_CONFIG,
  Language,
  PublicPageSettings,
  ROMANTIC_TUMPA_PRESETS,
  SponsoredLinksConfig,
} from './types';
import { LandingView } from './components/LandingView';
import { WelcomePopup } from './components/WelcomePopup';
import { ClientChatView } from './components/ClientChatView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TimedAdsterraOverlay } from './components/TimedAdsterraOverlay';

const ROMANTIC_MODE_STORAGE_KEY = 'bartaconnect_romantic_mode';
const AUTO_ROMANTIC_PRESET_STORAGE_KEY = 'bartaconnect_auto_romantic_preset';

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const val = window.localStorage.getItem(key);
    if (val === 'false') return false;
    if (val === 'true') return true;
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [clientPhotoURL, setClientPhotoURL] = useState('');
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [adminPreviewClient, setAdminPreviewClient] = useState(false);

  const [settings, setSettings] = useState<PublicPageSettings>(DEFAULT_PAGE_SETTINGS);
  const [romanticMode, setRomanticMode] = useState<boolean>(() =>
    readStoredBoolean(ROMANTIC_MODE_STORAGE_KEY, true),
  );
  const [autoRotateRomanticPreset, setAutoRotateRomanticPreset] = useState<boolean>(() =>
    readStoredBoolean(AUTO_ROMANTIC_PRESET_STORAGE_KEY, true),
  );
  const [romanticSlot, setRomanticSlot] = useState<number>(
    () => Math.floor(Date.now() / 90_000) % ROMANTIC_TUMPA_PRESETS.length,
  );
  const [linksConfig, setLinksConfig] = useState<SponsoredLinksConfig>(
    DEFAULT_SPONSORED_LINKS_CONFIG,
  );
  const [adminPresence, setAdminPresence] = useState<AdminPresence | null>(null);
  const [presenceTick, setPresenceTick] = useState(0);
  const [lang, setLang] = useState<Language>('bn');
  const [popupOpen, setPopupOpen] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const handleToggleRomanticMode = (next: boolean) => {
    setRomanticMode(next);
    try {
      window.localStorage.setItem(ROMANTIC_MODE_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleAutoRotateRomanticPreset = (next: boolean) => {
    setAutoRotateRomanticPreset(next);
    try {
      window.localStorage.setItem(AUTO_ROMANTIC_PRESET_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  // Automatically rotate strictly through romantic presets when Romantic Mode + Auto Rotate are active
  useEffect(() => {
    if (!romanticMode || !autoRotateRomanticPreset) return;
    const id = window.setInterval(() => {
      setRomanticSlot((prev) => (prev + 1) % ROMANTIC_TUMPA_PRESETS.length);
    }, 90_000);
    return () => window.clearInterval(id);
  }, [romanticMode, autoRotateRomanticPreset]);

  const effectiveSettings = useMemo(() => {
    if (!romanticMode || !autoRotateRomanticPreset) return settings;
    return applyRomanticPreset(settings, romanticSlot);
  }, [settings, romanticMode, autoRotateRomanticPreset, romanticSlot]);

  // Keep SEO title, canonical URL, OpenGraph tags, and JSON-LD synced with active domain & page settings
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const brandName = effectiveSettings.pageName?.trim() || 'টুম্পা খাতুন';
    const origin = window.location.origin;
    const canonicalUrl = `${origin}/`;
    const seoTitle =
      lang === 'bn'
        ? `${brandName} · BartaConnect — একান্ত রোমান্টিক মেসেঞ্জার চ্যাট`
        : `${brandName} · BartaConnect — Private Romantic Messenger Chat`;
    const seoDesc =
      lang === 'bn'
        ? `${brandName}-এর সাথে ১০০% গোপনীয় ও একান্ত রোমান্টিক মেসেঞ্জার চ্যাট। ${effectiveSettings.tagline || 'টেক্সট, ভয়েস ও সরাসরি আড্ডা'}`
        : `100% private 1-on-1 romantic messenger chat with ${brandName}. Text, voice notes, photos, and real-time replies on BartaConnect.`;

    document.title = seoTitle;
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'en';

    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.setAttribute('content', content);
    };

    let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.rel = 'canonical';
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);

    setMeta('meta[name="description"]', seoDesc);
    setMeta('meta[property="og:title"]', seoTitle);
    setMeta('meta[property="og:description"]', seoDesc);
    setMeta('meta[property="og:url"]', canonicalUrl);
    setMeta('meta[name="twitter:title"]', seoTitle);
    setMeta('meta[name="twitter:description"]', seoDesc);

    const jsonLdEl = document.getElementById('seo-jsonld');
    if (jsonLdEl) {
      const graphData = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            name: `${brandName} · BartaConnect`,
            alternateName: [brandName, 'Tumpa Khatun', 'BartaConnect'],
            url: canonicalUrl,
            inLanguage: ['bn', 'en'],
            description: seoDesc,
          },
          {
            '@type': 'WebApplication',
            name: `${brandName} · BartaConnect`,
            url: canonicalUrl,
            applicationCategory: 'SocialNetworkingApplication',
            operatingSystem: 'All',
            inLanguage: lang,
            description: seoDesc,
            offers: {
              '@type': 'Offer',
              price: '0',
              priceCurrency: 'BDT',
            },
          },
          {
            '@type': 'FAQPage',
            mainEntity: [
              {
                '@type': 'Question',
                name: `${brandName}-এর সাথে চ্যাট কি সম্পূর্ণ গোপনীয়?`,
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'হ্যাঁ, এটি সম্পূর্ণ ১-টু-১ ব্যক্তিগত মেসেঞ্জার চ্যাট। আপনার পরিচয়, প্রোফাইল ও কথোপকথন অন্য কোনো ভিজিটর দেখতে পারে না।',
                },
              },
              {
                '@type': 'Question',
                name: 'এখানে কি ফ্রি চ্যাট ও ভয়েস মেসেজ পাঠানো যায়?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'হ্যাঁ, কোনো চার্জ ছাড়াই আপনি টেক্সট মেসেজ, ভয়েস মেসেজ, ছবি এবং প্রাইভেট ভিডিও সরাসরি চ্যাটে পাঠাতে পারবেন।',
                },
              },
              {
                '@type': 'Question',
                name: 'মেসেজ দিলে কত দ্রুত উত্তর পাওয়া যায়?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'মেসেজ পাঠানোর কয়েক সেকেন্ডের মধ্যেই রিয়েল-টাইম উত্তর ও মোবাইলে অ্যালার্ট পাওয়া যায়।',
                },
              },
            ],
          },
        ],
      };
      jsonLdEl.textContent = JSON.stringify(graphData);
    }
  }, [effectiveSettings.pageName, effectiveSettings.tagline, lang]);

  // Subscribe to public page settings
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'public'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PublicPageSettings>;
          setSettings({
            pageName: data.pageName || DEFAULT_PAGE_SETTINGS.pageName,
            tagline: data.tagline || DEFAULT_PAGE_SETTINGS.tagline,
            welcomePopupTitle:
              data.welcomePopupTitle || DEFAULT_PAGE_SETTINGS.welcomePopupTitle,
            welcomePopupSubtitle:
              data.welcomePopupSubtitle || DEFAULT_PAGE_SETTINGS.welcomePopupSubtitle,
            greetingMessage:
              data.greetingMessage || DEFAULT_PAGE_SETTINGS.greetingMessage,
            offlineAutoReply:
              data.offlineAutoReply || DEFAULT_PAGE_SETTINGS.offlineAutoReply,
            adminAvatarURL:
              data.adminAvatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL,
            aiEnabled: true,
            aiMode: data.aiMode === 'offline_only' ? 'offline_only' : 'always',
            aiPersonaNotes:
              typeof data.aiPersonaNotes === 'string'
                ? data.aiPersonaNotes
                : DEFAULT_PAGE_SETTINGS.aiPersonaNotes,
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'settings/public');
      },
    );
    return () => unsub();
  }, []);

  // Subscribe to live Admin Active Status (/presence/admin)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'presence', 'admin'),
      (snap) => {
        if (snap.exists()) {
          setAdminPresence(snap.data() as AdminPresence);
        } else {
          setAdminPresence(null);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'presence/admin');
      },
    );
    return () => unsub();
  }, []);

  // Periodic re-evaluation of 2-minute presence freshness window
  useEffect(() => {
    const id = window.setInterval(() => {
      setPresenceTick((t) => t + 1);
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const adminOnline = useMemo(() => {
    void presenceTick;
    return computeEffectiveAdminOnline(adminPresence);
  }, [adminPresence, presenceTick]);

  // Subscribe to rotating sponsored links configuration once authenticated
  useEffect(() => {
    if (!user) {
      setLinksConfig(DEFAULT_SPONSORED_LINKS_CONFIG);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'settings', 'links'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<SponsoredLinksConfig>;
          setLinksConfig({
            enabled: data.enabled ?? DEFAULT_SPONSORED_LINKS_CONFIG.enabled,
            messagesBeforeLink:
              data.messagesBeforeLink ?? DEFAULT_SPONSORED_LINKS_CONFIG.messagesBeforeLink,
            minStaySeconds:
              typeof data.minStaySeconds === 'number'
                ? data.minStaySeconds
                : DEFAULT_SPONSORED_LINKS_CONFIG.minStaySeconds,
            links:
              Array.isArray(data.links) && data.links.length > 0
                ? data.links
                : DEFAULT_SPONSORED_LINKS_CONFIG.links,
          });
        } else {
          setLinksConfig(DEFAULT_SPONSORED_LINKS_CONFIG);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'settings/links');
      },
    );
    return () => unsub();
  }, [user]);

  // Auth state & user/thread bootstrapping
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIsAdmin(false);
        setClientPhotoURL('');
        setProfileReady(false);
        setAdminPreviewClient(false);
        setAuthReady(true);
        return;
      }

      try {
        setBootstrapError(null);
        const adminFlag = await checkIsAdmin(nextUser);
        setIsAdmin(adminFlag);

        const savedPhoto = await ensureUserAndThread(nextUser, adminFlag);
        setClientPhotoURL(savedPhoto);
        setProfileReady(true);
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'অ্যাকাউন্ট লোড করতে সাময়িক সমস্যা হয়েছে।';
        setBootstrapError(msg);
        setProfileReady(false);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const handleToggleLang = () => {
    setLang((prev) => (prev === 'bn' ? 'en' : 'bn'));
  };

  const handleSignIn = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user') {
        setAuthError(
          lang === 'bn'
            ? 'লগইন সম্পন্ন করা যায়নি। পপআপ ব্লক করা থাকলে অনুগ্রহ করে অনুমতি দিন।'
            : 'Sign-in could not be completed. Please allow popups and try again.',
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setPopupOpen(true);
  };

  if (!authReady || (user && !profileReady)) {
    if (user && bootstrapError) {
      return (
        <>
          <OfflineIndicator lang={lang} />
          <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
            <div className="max-w-sm w-full bg-white border border-rose-200 rounded-2xl p-6 shadow-sm text-center space-y-4">
              <p className="text-sm font-semibold text-slate-900">
                {lang === 'bn'
                  ? 'সংযোগে সাময়িক সমস্যা হয়েছে'
                  : 'Temporary connection issue'}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'আপনার অ্যাকাউন্ট প্রোফাইল লোড করা যায়নি। অনুগ্রহ করে পেজটি রিলোড করুন অথবা পুনরায় সাইন ইন করুন।'
                  : 'Could not load your profile right now. Please reload or sign in again.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer"
                >
                  {lang === 'bn' ? 'রিলোড করুন' : 'Reload'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  {lang === 'bn' ? 'সাইন আউট' : 'Sign Out'}
                </button>
              </div>
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <OfflineIndicator lang={lang} />
        <div
          className={`min-h-screen flex items-center justify-center p-6 ${
            romanticMode ? 'bg-[#FFF9FA]' : 'bg-slate-50'
          }`}
        >
          <div className="text-center space-y-2">
            <div
              className={`w-8 h-8 rounded-full border-2 border-t-transparent animate-spin mx-auto ${
                romanticMode ? 'border-[#E11D48]' : 'border-blue-600'
              }`}
            />
            <p className="text-sm font-medium text-slate-600">
              {lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}
            </p>
          </div>
        </div>
      </>
    );
  }

  const showTimedAdOverlay = !user || !isAdmin || adminPreviewClient;

  if (user) {
    if (isAdmin && !adminPreviewClient) {
      return (
        <>
          <OfflineIndicator lang={lang} />
          <AdminDashboardView
            user={user}
            settings={settings}
            linksConfig={linksConfig}
            adminPresence={adminPresence}
            adminOnline={adminOnline}
            lang={lang}
            romanticMode={romanticMode}
            autoRotateRomanticPreset={autoRotateRomanticPreset}
            activeRomanticPresetIndex={romanticSlot}
            onToggleRomanticMode={handleToggleRomanticMode}
            onToggleAutoRotateRomanticPreset={handleToggleAutoRotateRomanticPreset}
            onToggleLang={handleToggleLang}
            onSignOut={() => void handleSignOut()}
            onEnterClientPreview={() => setAdminPreviewClient(true)}
          />
        </>
      );
    }

    return (
      <>
        <OfflineIndicator lang={lang} />
        <TimedAdsterraOverlay
          enabled={showTimedAdOverlay}
          lang={lang}
          romanticMode={romanticMode}
        />
        <ClientChatView
          user={user}
          clientPhotoURL={isAdmin ? effectiveSettings.adminAvatarURL : clientPhotoURL}
          onClientPhotoUpdated={setClientPhotoURL}
          settings={effectiveSettings}
          linksConfig={linksConfig}
          adminOnline={adminOnline}
          adminPresence={adminPresence}
          lang={lang}
          romanticMode={romanticMode}
          onToggleLang={handleToggleLang}
          onSignOut={() => void handleSignOut()}
          isAdminPreview={isAdmin && adminPreviewClient}
          onExitAdminPreview={() => setAdminPreviewClient(false)}
        />
      </>
    );
  }

  return (
    <>
      <OfflineIndicator lang={lang} />
      <TimedAdsterraOverlay
        enabled={showTimedAdOverlay}
        lang={lang}
        romanticMode={romanticMode}
      />
      <LandingView
        settings={effectiveSettings}
        adminOnline={adminOnline}
        adminPresence={adminPresence}
        lang={lang}
        romanticMode={romanticMode}
        isSigningIn={isSigningIn}
        authError={authError}
        onToggleLang={handleToggleLang}
        onOpenChatPopup={() => {
          setAuthError(null);
          setPopupOpen(true);
        }}
        onSignIn={() => void handleSignIn()}
      />
      <WelcomePopup
        isOpen={popupOpen}
        onClose={() => setPopupOpen(false)}
        onSignIn={() => void handleSignIn()}
        onClearError={() => setAuthError(null)}
        isSigningIn={isSigningIn}
        authError={authError}
        settings={effectiveSettings}
        adminOnline={adminOnline}
        adminPresence={adminPresence}
        lang={lang}
        romanticMode={romanticMode}
      />
    </>
  );
}
