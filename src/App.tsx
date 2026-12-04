import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { collection, doc, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  checkIsAdmin,
  computeEffectiveAdminOnline,
  ensureUserAndThread,
  recordClientAdEvent,
  recordClientPresenceTick,
} from './services/chatService';
import {
  AdminPresence,
  applyRomanticPreset,
  BillingFeeSettings,
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_GIRL_PROFILES,
  DEFAULT_PAGE_SETTINGS,
  DEFAULT_SPONSORED_LINKS_CONFIG,
  GirlProfile,
  Language,
  PublicPageSettings,
  ROMANTIC_TUMPA_PRESETS,
  SponsoredLinksConfig,
} from './types';
import {
  isValidPhoneDigits,
  normalizePhoneDigits,
  phoneToSyntheticEmail,
  savePendingPhoneDemoMeta,
} from './utils/phoneAuth';
import { LandingView } from './components/LandingView';
import { WelcomePopup } from './components/WelcomePopup';
import { ClientChatView } from './components/ClientChatView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AdminLoginView } from './components/AdminLoginView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TimedAdsterraOverlay } from './components/TimedAdsterraOverlay';
import {
  PublicInfoPageView,
  PublicInfoSlug,
  resolvePublicPageFromPath,
} from './components/PublicInfoPageView';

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
  const [girlProfiles, setGirlProfiles] = useState<GirlProfile[]>(DEFAULT_GIRL_PROFILES);
  const [billingSettings, setBillingSettings] = useState<BillingFeeSettings>(
    DEFAULT_BILLING_SETTINGS,
  );
  const [presenceTick, setPresenceTick] = useState(0);
  const [lang, setLang] = useState<Language>('bn');
  const [publicPage, setPublicPage] = useState<'home' | PublicInfoSlug>(() => {
    if (typeof window === 'undefined') return 'home';
    return resolvePublicPageFromPath(window.location.pathname);
  });
  const [adminPortalOpen, setAdminPortalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('admin') === '1' || window.location.hash === '#admin';
  });
  const [popupOpen, setPopupOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    const isAdminReq = params.get('admin') === '1' || window.location.hash === '#admin';
    return !isAdminReq && resolvePublicPageFromPath(window.location.pathname) === 'home';
  });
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

  // Sync SPA info/legal route state on browser Back/Forward
  useEffect(() => {
    const handlePopState = () => {
      const resolved = resolvePublicPageFromPath(window.location.pathname);
      setPublicPage(resolved);
      if (resolved !== 'home') {
        setPopupOpen(false);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigatePublicPage = useCallback((target: 'home' | PublicInfoSlug) => {
    setPublicPage(target);
    setPopupOpen(false);
    try {
      const nextPath = target === 'home' ? '/' : `/${target}`;
      if (window.location.pathname !== nextPath) {
        window.history.pushState(null, '', nextPath);
      }
    } catch {
      // Ignore history errors
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Keep SEO title, canonical URL, OpenGraph tags, and JSON-LD synced with active domain, route & page settings
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const brandName = effectiveSettings.pageName?.trim() || 'টুম্পা খাতুন';
    const origin = window.location.origin;
    const pathSegment = publicPage === 'home' ? '/' : `/${publicPage}`;
    const canonicalUrl = `${origin}${pathSegment}`;

    let seoTitle =
      lang === 'bn'
        ? `${brandName} · BartaConnect — একান্ত রোমান্টিক মেসেঞ্জার চ্যাট`
        : `${brandName} · BartaConnect — Ekanto Romantic Messenger Chat`;
    let seoDesc =
      lang === 'bn'
        ? `${brandName}-এর সাথে ১০০% গোপনীয় ও একান্ত রোমান্টিক মেসেঞ্জার চ্যাট। ${effectiveSettings.tagline || 'টেক্সট, ভয়েস ও সরাসরি আড্ডা'} — tumpa.online`
        : `${brandName}-er sathe 100% goponio o ekanto romantic messenger chat. Text, voice o sorasori adda BartaConnect (tumpa.online)-e.`;

    if (publicPage === 'about-us') {
      seoTitle =
        lang === 'bn'
          ? `About Us · ${brandName} (tumpa.online) — আমাদের সম্পর্কে`
          : `About Us · ${brandName} (tumpa.online) — Amader Somporke`;
      seoDesc =
        lang === 'bn'
          ? `${brandName} · BartaConnect (tumpa.online) সম্পর্কে জানুন — নিরাপদ ও গোপনীয় ১-টু-১ বাংলা ও বাংলিশ রোমান্টিক মেসেঞ্জার চ্যাট প্ল্যাটফর্ম।`
          : `${brandName} · BartaConnect (tumpa.online) About Us — nirapod o goponio 1-to-1 Bangla o Banglish private messenger chat platform.`;
    } else if (publicPage === 'contact-us') {
      seoTitle =
        lang === 'bn'
          ? `Contact Us · ${brandName} (tumpa.online) — যোগাযোগ করুন`
          : `Contact Us · ${brandName} (tumpa.online) — Jogajog Korun`;
      seoDesc =
        lang === 'bn'
          ? `tumpa.online ও ${brandName} সাপোর্ট টিমের সাথে যোগাযোগ করুন (jesank501@gmail.com)। অ্যাকাউন্ট, প্রাইভেসি বা যেকোনো সহায়তার জন্য Contact Us পেজ।`
          : `tumpa.online o ${brandName} support team-er sathe jogajog korun (jesank501@gmail.com). Account o privacy support Contact Us page.`;
    } else if (publicPage === 'privacy-policy') {
      seoTitle =
        lang === 'bn'
          ? `Privacy Policy · ${brandName} (tumpa.online) — গোপনীয়তা নীতি`
          : `Privacy Policy · ${brandName} (tumpa.online) — Goponiyota Niti`;
      seoDesc =
        lang === 'bn'
          ? `${brandName} (tumpa.online) Privacy Policy: লগইন তথ্য, ১-টু-১ প্রাইভেট চ্যাট নিরাপত্তা, কুকি এবং ডেটা অপসারণ নীতিমালা জানুন।`
          : `${brandName} (tumpa.online) Privacy Policy: login info, 1-to-1 private chat security, cookies ebong data deletion policy.`;
    } else if (publicPage === 'disclaimer') {
      seoTitle =
        lang === 'bn'
          ? `Disclaimer · ${brandName} (tumpa.online) — ডিসক্লেইমার ও শর্তাবলি`
          : `Disclaimer · ${brandName} (tumpa.online) — Sotorkota o Shortaboli`;
      seoDesc =
        lang === 'bn'
          ? `${brandName} (tumpa.online) Disclaimer: ১৮+ প্রাপ্তবয়স্ক বিনোদন, ভার্চুয়াল কম্প্যানিয়ন পারসোনা ও ব্যক্তিগত নিরাপত্তা সংক্রান্ত শর্তাবলি।`
          : `${brandName} (tumpa.online) Disclaimer: 18+ adult entertainment, virtual companion persona ebong personal safety notice.`;
    }

    document.title = seoTitle;
    document.documentElement.lang = lang === 'bn' ? 'bn' : 'bn-Latn';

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
            alternateName: [brandName, 'Tumpa Khatun', 'BartaConnect', 'tumpa.online'],
            url: `${origin}/`,
            inLanguage: ['bn', 'bn-Latn'],
            description: seoDesc,
          },
          {
            '@type': 'Organization',
            name: `${brandName} · BartaConnect`,
            url: `${origin}/`,
            email: 'jesank501@gmail.com',
            contactPoint: {
              '@type': 'ContactPoint',
              contactType: 'customer support',
              email: 'jesank501@gmail.com',
              url: `${origin}/contact-us`,
              availableLanguage: ['Bengali', 'English'],
            },
          },
          {
            '@type': 'WebApplication',
            name: `${brandName} · BartaConnect`,
            url: `${origin}/`,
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
  }, [effectiveSettings.pageName, effectiveSettings.tagline, lang, publicPage]);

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
                ? data.aiPersonaNotes.includes('সেক্স বা কোনো অসভ্য/অশ্লীল বিষয় নিয়ে কথা বলবে না')
                  ? DEFAULT_PAGE_SETTINGS.aiPersonaNotes
                  : data.aiPersonaNotes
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

  // Subscribe to female profiles roster (/girlProfiles)
  useEffect(() => {
    const q = query(collection(db, 'girlProfiles'), orderBy('sortOrder', 'asc'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) {
          setGirlProfiles(DEFAULT_GIRL_PROFILES);
          return;
        }
        const loaded = snap.docs.map((d) => {
          const data = d.data() as Partial<GirlProfile>;
          const profileId = data.id || d.id;
          const seed = DEFAULT_GIRL_PROFILES.find((s) => s.id === profileId);
          const isUnmigratedSeedDoc = Boolean(seed && data.aiCustomPrompt === undefined);
          return {
            id: profileId,
            name: data.name || seed?.name || 'Profile',
            tagline: isUnmigratedSeedDoc ? seed!.tagline : data.tagline || seed?.tagline || '',
            description: isUnmigratedSeedDoc
              ? seed!.description
              : data.description || seed?.description || '',
            aiCustomPrompt:
              typeof data.aiCustomPrompt === 'string'
                ? data.aiCustomPrompt
                : seed?.aiCustomPrompt ?? '',
            avatarURL: data.avatarURL || seed?.avatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL,
            isOnline: isUnmigratedSeedDoc ? seed!.isOnline : Boolean(data.isOnline),
            aiAutoReplyEnabled: isUnmigratedSeedDoc ? true : data.aiAutoReplyEnabled ?? true,
            isDefault: Boolean(data.isDefault),
            greetingMessage:
              data.greetingMessage || seed?.greetingMessage || DEFAULT_PAGE_SETTINGS.greetingMessage,
            offlineAutoReply:
              data.offlineAutoReply ||
              seed?.offlineAutoReply ||
              DEFAULT_PAGE_SETTINGS.offlineAutoReply,
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : seed?.sortOrder ?? 10,
            updatedAt: data.updatedAt,
          } satisfies GirlProfile;
        });
        setGirlProfiles(loaded.length > 0 ? loaded : DEFAULT_GIRL_PROFILES);
      },
      () => {
        setGirlProfiles(DEFAULT_GIRL_PROFILES);
      },
    );
    return () => unsub();
  }, []);

  // Subscribe to billing & locked call fee settings (/settings/billing)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'billing'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<BillingFeeSettings>;
          setBillingSettings({
            callLocked: data.callLocked ?? DEFAULT_BILLING_SETTINGS.callLocked,
            premiumFeeBdt:
              typeof data.premiumFeeBdt === 'number'
                ? data.premiumFeeBdt
                : DEFAULT_BILLING_SETTINGS.premiumFeeBdt,
            comingSoonMessage:
              data.comingSoonMessage || DEFAULT_BILLING_SETTINGS.comingSoonMessage,
          });
        } else {
          setBillingSettings(DEFAULT_BILLING_SETTINGS);
        }
      },
      () => {
        setBillingSettings(DEFAULT_BILLING_SETTINGS);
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
    setLang((prev) => (prev === 'bn' ? 'banglish' : 'bn'));
  };

  const openAdminPortal = () => {
    setAuthError(null);
    setAdminPortalOpen(true);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('admin', '1');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history errors
    }
  };

  const closeAdminPortal = () => {
    setAuthError(null);
    setAdminPortalOpen(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('admin');
      if (url.hash === '#admin') url.hash = '';
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore history errors
    }
  };

  const handleSignIn = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          lang === 'bn'
            ? `এই প্রিভিউ ডোমেইনটি (${host}) Firebase Auth-এ অনুমোদিত নয়। Firebase Console > Authentication > Settings > Authorized domains-এ "${host}" যোগ করুন।`
            : `Ei preview domain-ti (${host}) Firebase Auth-e approved noy. Firebase Authorized domains-e "${host}" jog korun.`,
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          lang === 'bn'
            ? 'ব্রাউজারে পপআপ ব্লক করা আছে। পপআপ অনুমতি দিয়ে আবার চেষ্টা করুন।'
            : 'Browser-e popup block kora ache. Popup allow kore abar chesta korun.',
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setAuthError(
          lang === 'bn'
            ? 'লগইন সম্পন্ন করা যায়নি। পপআপ ব্লক করা থাকলে অনুগ্রহ করে অনুমতি দিন।'
            : 'Login somponno kora jayni. Popup block thakle onumoti din ar abar chesta korun.',
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePhoneAuth = async (
    mode: 'login' | 'register',
    phoneRaw: string,
    password: string,
  ) => {
    if (isSigningIn) return;
    const digits = normalizePhoneDigits(phoneRaw);
    if (!isValidPhoneDigits(digits)) {
      setAuthError(
        lang === 'bn'
          ? 'সঠিক মোবাইল নম্বর দিন (৬ থেকে ১৫ সংখ্যা)।'
          : 'Sothik mobile number din (6 theke 15 songkha).',
      );
      return;
    }
    if (password.length < 6) {
      setAuthError(
        lang === 'bn'
          ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'Password kompokkhe 6 okkhorer hote hobe.',
      );
      return;
    }

    setIsSigningIn(true);
    setAuthError(null);
    try {
      savePendingPhoneDemoMeta(digits, { phone: digits });
      const syntheticEmail = phoneToSyntheticEmail(digits);
      if (mode === 'register') {
        await createUserWithEmailAndPassword(auth, syntheticEmail, password);
      } else {
        await signInWithEmailAndPassword(auth, syntheticEmail, password);
      }
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/email-already-in-use') {
        setAuthError(
          lang === 'bn'
            ? 'এই নম্বর দিয়ে আগে থেকেই অ্যাকাউন্ট আছে। "লগইন" ট্যাবে গিয়ে পাসওয়ার্ড দিন।'
            : 'Ei number diye age thekei account ache. "Login" tab-e giye password din.',
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError(
          lang === 'bn'
            ? 'নম্বর অথবা পাসওয়ার্ড সঠিক নয়। নতুন হলে "নতুন অ্যাকাউন্ট" ট্যাবে খুলুন।'
            : 'Number othoba password sothik noy. Notun hole "Notun Account" tab-e khulun.',
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(
          lang === 'bn'
            ? 'মোবাইল নম্বর লগইন এখনো চালু করা হয়নি। অনুগ্রহ করে Google দিয়ে প্রবেশ করুন।'
            : 'Mobile number login ekhono chalu hoyni. Doya kore Google diye probesh korun.',
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError(
          lang === 'bn'
            ? 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
            : 'Onekbar chesta kora hoyeche. Kichukkhon por abar chesta korun.',
        );
      } else {
        setAuthError(
          lang === 'bn'
            ? 'অ্যাকাউন্টে প্রবেশ করা যায়নি। আবার চেষ্টা করুন।'
            : 'Account-e probesh kora jayni. Abar chesta korun.',
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const trackBannerImpression = useCallback(() => {
    if (user && !isAdmin) {
      void recordClientAdEvent({ userId: user.uid, type: 'banner' });
    }
  }, [user, isAdmin]);

  const trackPopupShown = useCallback(() => {
    if (user && !isAdmin) {
      void recordClientAdEvent({ userId: user.uid, type: 'popup' });
    }
  }, [user, isAdmin]);

  const trackOfferClick = useCallback(() => {
    if (user && !isAdmin) {
      void recordClientAdEvent({ userId: user.uid, type: 'click' });
    }
  }, [user, isAdmin]);

  const trackPresenceTick = useCallback(
    (deltaSeconds: number, activeProfileId: string) => {
      if (user && !isAdmin) {
        void recordClientPresenceTick({
          userId: user.uid,
          deltaSeconds,
          activeProfileId,
        });
      }
    },
    [user, isAdmin],
  );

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
                  : 'Songjoge samoyik somossa hoyeche'}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'আপনার অ্যাকাউন্ট প্রোফাইল লোড করা যায়নি। অনুগ্রহ করে পেজটি রিলোড করুন অথবা পুনরায় সাইন ইন করুন।'
                  : 'Apnar account profile load kora jayni. Page-ti reload korun othoba abar sign in korun.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl cursor-pointer"
                >
                  {lang === 'bn' ? 'রিলোড করুন' : 'Reload Korun'}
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
              {lang === 'bn' ? 'লোড হচ্ছে...' : 'Load hocche...'}
            </p>
          </div>
        </div>
      </>
    );
  }

  const showTimedAdOverlay = !user || !isAdmin || adminPreviewClient;

  if (user) {
    if (adminPortalOpen && !isAdmin) {
      return (
        <>
          <OfflineIndicator lang={lang} />
          <AdminLoginView
            lang={lang}
            isSigningIn={isSigningIn}
            authError={authError}
            signedInEmail={user.email ?? null}
            isNonAdminSignedIn={true}
            onGoogleAdminSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onBackToSite={closeAdminPortal}
            onToggleLang={handleToggleLang}
          />
        </>
      );
    }

    if (isAdmin && !adminPreviewClient) {
      return (
        <>
          <OfflineIndicator lang={lang} />
          <AdminDashboardView
            user={user}
            settings={settings}
            linksConfig={linksConfig}
            girlProfiles={girlProfiles}
            billingSettings={billingSettings}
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
          onPopupShown={trackPopupShown}
          onOfferClick={trackOfferClick}
        />
        <ClientChatView
          user={user}
          clientPhotoURL={isAdmin ? effectiveSettings.adminAvatarURL : clientPhotoURL}
          onClientPhotoUpdated={setClientPhotoURL}
          settings={effectiveSettings}
          linksConfig={linksConfig}
          girlProfiles={girlProfiles}
          billingSettings={billingSettings}
          adminOnline={adminOnline}
          adminPresence={adminPresence}
          lang={lang}
          romanticMode={romanticMode}
          onToggleLang={handleToggleLang}
          onSignOut={() => void handleSignOut()}
          onBannerImpression={trackBannerImpression}
          onPresenceTick={trackPresenceTick}
          isAdminPreview={isAdmin && adminPreviewClient}
          onExitAdminPreview={() => setAdminPreviewClient(false)}
        />
      </>
    );
  }

  if (adminPortalOpen) {
    return (
      <>
        <OfflineIndicator lang={lang} />
        <AdminLoginView
          lang={lang}
          isSigningIn={isSigningIn}
          authError={authError}
          signedInEmail={null}
          isNonAdminSignedIn={false}
          onGoogleAdminSignIn={() => void handleSignIn()}
          onSignOut={() => void handleSignOut()}
          onBackToSite={closeAdminPortal}
          onToggleLang={handleToggleLang}
        />
      </>
    );
  }

  if (publicPage !== 'home') {
    return (
      <>
        <OfflineIndicator lang={lang} />
        <PublicInfoPageView
          page={publicPage}
          settings={effectiveSettings}
          lang={lang}
          romanticMode={romanticMode}
          onNavigatePage={navigatePublicPage}
          onOpenChatPopup={() => {
            navigatePublicPage('home');
            setAuthError(null);
            setPopupOpen(true);
          }}
          onToggleLang={handleToggleLang}
          onOpenAdminLogin={openAdminPortal}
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
        onPopupShown={trackPopupShown}
        onOfferClick={trackOfferClick}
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
        onOpenAdminLogin={openAdminPortal}
        onBannerImpression={trackBannerImpression}
        onNavigatePage={(page) => navigatePublicPage(page)}
      />
      <WelcomePopup
        isOpen={popupOpen}
        onClose={() => setPopupOpen(false)}
        onSignIn={() => void handleSignIn()}
        onPhoneAuth={handlePhoneAuth}
        onOpenAdminLogin={() => {
          setPopupOpen(false);
          openAdminPortal();
        }}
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
