import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  Bot,
  BrainCircuit,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  Globe,
  Image as ImageIcon,
  Inbox,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  Reply,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  adminAssignFirstLinkForUser,
  cleanupExpiredThreadMessages,
  createBroadcast,
  createCustomGirlProfile,
  deleteChatMessage,
  deleteChatThread,
  deleteCustomGirlProfile,
  editBroadcast,
  getProfileIdFromThread,
  getTodayDateKey,
  KEEP_RECENT_MESSAGES,
  MESSAGE_RETENTION_MS,
  removeBroadcast,
  requestAiPersonaReply,
  saveBillingSettings,
  savePublicSettings,
  saveSponsoredLinksConfig,
  sendMessageAtomic,
  updateAdminPresence,
  updateGirlProfile,
  updateThreadAdminState,
  updateUserProfilePhoto,
} from '../services/chatService';
import {
  AdminPresence,
  AiChatMode,
  applyRomanticPreset,
  BillingFeeSettings,
  BroadcastCategory,
  BroadcastMessage,
  ChatMessage,
  ChatThread,
  DEFAULT_AI_PERSONA_NOTES,
  DEFAULT_BILLING_SETTINGS,
  DEFAULT_GIRL_PROFILES,
  DEFAULT_PAGE_SETTINGS,
  FIELD_LIMITS,
  GirlProfile,
  Language,
  MessageType,
  PresenceMode,
  PublicPageSettings,
  ReplyTarget,
  ROMANTIC_TUMPA_PRESETS,
  SponsoredLinksConfig,
  UserActivityDaily,
  UserLinkState,
} from '../types';
import { formatMessageTime, formatRelativeTime } from '../utils/formatters';
import {
  formatShortLinkLabel,
  isSafeHttpsLink,
  resolveActiveLinkForUser,
} from '../utils/linkRotation';
import { formatClientContactLabel, isSyntheticPhoneEmail } from '../utils/phoneAuth';
import {
  dispatchAdminPushNotification,
  enableAndSubscribePushNotifications,
  isNotificationSupported,
  playMessageAlertTone,
  showLocalNotification,
  syncExistingPushSubscription,
  watchServiceWorkerControllerForPush,
} from '../utils/pushNotifications';
import { Avatar } from './Avatar';
import { ChatComposer } from './ChatComposer';
import { MediaGalleryPanel } from './MediaGalleryPanel';
import { MediaMessageContent } from './MediaMessageContent';
import { NotificationPermissionModal } from './NotificationPermissionModal';
import { ProfilePhotoModal } from './ProfilePhotoModal';
import { PWAInstallButton } from './PWAInstallButton';
import { SwipeableMessageRow } from './SwipeableMessageRow';

interface AdminDashboardViewProps {
  user: User;
  settings: PublicPageSettings;
  girlProfiles?: GirlProfile[];
  billingSettings?: BillingFeeSettings;
  linksConfig: SponsoredLinksConfig;
  adminPresence: AdminPresence | null;
  adminOnline: boolean;
  lang: Language;
  romanticMode?: boolean;
  autoRotateRomanticPreset?: boolean;
  activeRomanticPresetIndex?: number;
  onToggleRomanticMode?: (next: boolean) => void;
  onToggleAutoRotateRomanticPreset?: (next: boolean) => void;
  onToggleLang: () => void;
  onSignOut: () => void;
  onEnterClientPreview: () => void;
}

type AdminSection =
  | 'user_analytics'
  | 'ads'
  | 'fee_set'
  | 'profiles'
  | 'ai_training'
  | 'inbox'
  | 'broadcast'
  | 'settings';
type InboxFilter = 'all' | 'unread' | 'resolved';

const CATEGORY_OPTIONS: { value: BroadcastCategory; bn: string; banglish: string }[] = [
  { value: 'announcement', bn: 'সাধারণ ঘোষণা', banglish: 'Sadharon Ghoshona' },
  { value: 'update', bn: 'গুরুত্বপূর্ণ আপডেট', banglish: 'Guruttopurno Update' },
  { value: 'offer', bn: 'বিশেষ অফার', banglish: 'Bishesh Offer' },
  { value: 'urgent', bn: 'জরুরি নোটিশ', banglish: 'Joruri Notice' },
];

const AI_QUICK_TRAINING_RULES = [
  'আগেই রোমান্টিক হবে না — ক্লায়েন্ট শুরু করলে তবেই রোমান্টিক হবে',
  'একই কথা বা একই লাইন কখনো বারবার বলবে না',
  'সাধারণ মানুষের মতো ১-২ লাইনে স্বাভাবিক ও ক্লাসিক ভঙ্গিতে কথা বলবে',
  'ক্লায়েন্ট রোমান্টিক বা অন্তরঙ্গ ফ্লার্ট করলে ধমক না দিয়ে লাজুক ও মিষ্টি ডেটিং ভঙ্গিতে উত্তর দেবে',
  'শুধু বাংলা অথবা Banglish-এ উত্তর দেবে (ইংরেজি ব্যবহার করবে না)',
];

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  user,
  settings,
  girlProfiles = DEFAULT_GIRL_PROFILES,
  billingSettings = DEFAULT_BILLING_SETTINGS,
  linksConfig,
  adminPresence,
  adminOnline,
  lang,
  romanticMode = true,
  autoRotateRomanticPreset = true,
  activeRomanticPresetIndex = 0,
  onToggleRomanticMode,
  onToggleAutoRotateRomanticPreset,
  onToggleLang,
  onSignOut,
  onEnterClientPreview,
}) => {
  const [section, setSection] = useState<AdminSection>('user_analytics');
  const [manualPresetIdx, setManualPresetIdx] = useState(0);
  const [presenceMode, setPresenceMode] = useState<PresenceMode>(
    adminPresence?.mode || 'auto',
  );

  // Inbox state (paginated for 10k-100k+ users)
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadLimit, setThreadLimit] = useState(50);
  const [hasMoreThreads, setHasMoreThreads] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');
  const [profileFilterId, setProfileFilterId] = useState<string>('all');
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [chatViewMode, setChatViewMode] = useState<'chat' | 'media'>('chat');

  // Analytics & Fee Set & Girl Profiles state
  const [activityRecords, setActivityRecords] = useState<UserActivityDaily[]>([]);
  const [feeDraft, setFeeDraft] = useState<number>(billingSettings.premiumFeeBdt ?? 200);
  const [callLockedDraft, setCallLockedDraft] = useState<boolean>(
    billingSettings.callLocked ?? true,
  );
  const [comingSoonDraft, setComingSoonDraft] = useState<string>(
    billingSettings.comingSoonMessage || DEFAULT_BILLING_SETTINGS.comingSoonMessage,
  );
  const [savingBilling, setSavingBilling] = useState(false);
  const [billingFeedback, setBillingFeedback] = useState<string | null>(null);

  const [showAddGirlForm, setShowAddGirlForm] = useState(false);
  const [newGirlName, setNewGirlName] = useState('');
  const [newGirlTagline, setNewGirlTagline] = useState('');
  const [newGirlDescription, setNewGirlDescription] = useState('');
  const [newGirlAvatar, setNewGirlAvatar] = useState(DEFAULT_GIRL_PROFILES[0].avatarURL);
  const [newGirlGreeting, setNewGirlGreeting] = useState(
    'হাই! কেমন আছো? আমার সাথে একটু গল্প করবে?',
  );
  const [newGirlOfflineReply, setNewGirlOfflineReply] = useState(
    'এখন একটু অফলাইনে আছি, ফিরে এসেই উত্তর দেবো।',
  );
  const [newGirlOnline, setNewGirlOnline] = useState(true);
  const [newGirlAiEnabled, setNewGirlAiEnabled] = useState(true);
  const [newGirlAiPrompt, setNewGirlAiPrompt] = useState('');
  const [creatingGirl, setCreatingGirl] = useState(false);
  const [girlFormFeedback, setGirlFormFeedback] = useState<string | null>(null);
  const [editingGirlId, setEditingGirlId] = useState<string | null>(null);
  const [editGirlDraft, setEditGirlDraft] = useState<Partial<GirlProfile>>({});
  const [savingGirlId, setSavingGirlId] = useState<string | null>(null);
  const [confirmDeleteGirlId, setConfirmDeleteGirlId] = useState<string | null>(null);

  // Dedicated AI Training workspace state
  const [trainProfileId, setTrainProfileId] = useState<string>('tumpa');
  const [trainTagline, setTrainTagline] = useState('');
  const [trainDescription, setTrainDescription] = useState('');
  const [trainCustomPrompt, setTrainCustomPrompt] = useState('');
  const [trainGreeting, setTrainGreeting] = useState('');
  const [trainOfflineReply, setTrainOfflineReply] = useState('');
  const [savingTrainProfile, setSavingTrainProfile] = useState(false);
  const [trainFeedback, setTrainFeedback] = useState<string | null>(null);
  const [testPromptInput, setTestPromptInput] = useState('হাই, কেমন আছো? তোমার নাম কি?');

  // Active thread messages state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [msgLimit, setMsgLimit] = useState(60);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [videoCallNotice, setVideoCallNotice] = useState(false);

  // Broadcast state
  const [broadcasts, setBroadcasts] = useState<BroadcastMessage[]>([]);
  const [bTitle, setBTitle] = useState('');
  const [bText, setBText] = useState('');
  const [bCategory, setBCategory] = useState<BroadcastCategory>('announcement');
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastFeedback, setBroadcastFeedback] = useState<string | null>(null);
  const [editingBroadcastId, setEditingBroadcastId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteMsgId, setConfirmDeleteMsgId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<string | null>(null);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);

  // Settings & Avatar modal state
  const [settingsForm, setSettingsForm] = useState<PublicPageSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [aiServerStatus, setAiServerStatus] = useState<
    'checking' | 'ready' | 'missing_key' | 'no_backend'
  >('checking');
  const [testingAiLive, setTestingAiLive] = useState(false);
  const [aiLiveTestResult, setAiLiveTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Sponsored Link Pool & Per-User Review State
  const [linkStatesMap, setLinkStatesMap] = useState<Record<string, UserLinkState>>({});
  const [linksEnabledDraft, setLinksEnabledDraft] = useState(linksConfig.enabled);
  const [linksIntervalDraft, setLinksIntervalDraft] = useState(linksConfig.messagesBeforeLink);
  const [linksMinStayDraft, setLinksMinStayDraft] = useState(linksConfig.minStaySeconds ?? 20);
  const [linksTextDraft, setLinksTextDraft] = useState(linksConfig.links.join('\n'));
  const [savingLinksConfig, setSavingLinksConfig] = useState(false);
  const [linksFeedback, setLinksFeedback] = useState<string | null>(null);
  const [linksError, setLinksError] = useState<string | null>(null);
  const [linkReviewSearch, setLinkReviewSearch] = useState('');
  const [assigningUserId, setAssigningUserId] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => (isNotificationSupported() ? Notification.permission : 'unsupported'));
  const [enablingNotif, setEnablingNotif] = useState(false);
  const [notifDismissed, setNotifDismissed] = useState(false);
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [pushSynced, setPushSynced] = useState(false);
  const [selectedThreadPushReady, setSelectedThreadPushReady] = useState<boolean | null>(null);
  const [pushDeliveryNotice, setPushDeliveryNotice] = useState<string | null>(null);
  const [incomingThreadAlert, setIncomingThreadAlert] = useState<ChatThread | null>(null);
  const [replyingTo, setReplyingTo] = useState<ReplyTarget | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastMarkedAdminReadKeyRef = useRef<string>('');
  const markingAdminReadRef = useRef(false);
  const lastSelectedCleanupRef = useRef<Record<string, number>>({});
  const sweptThreadsAtRef = useRef<Record<string, number>>({});
  const initializedThreadsRef = useRef(false);
  const threadLastMsgMillisRef = useRef<Record<string, number>>({});
  const selectedThreadIdRef = useRef(selectedThreadId);
  const sectionRef = useRef(section);
  const langRef = useRef(lang);
  const settingsRef = useRef(settings);

  useEffect(() => {
    selectedThreadIdRef.current = selectedThreadId;
  }, [selectedThreadId]);
  useEffect(() => {
    sectionRef.current = section;
  }, [section]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (section !== 'settings' && section !== 'ai_training') return;
    let active = true;
    setAiServerStatus('checking');
    const configuredBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
    const apiBase = configuredBase ? configuredBase.replace(/\/+$/, '') : '';
    void (async () => {
      try {
        let resp: Response;
        try {
          resp = await fetch(`${apiBase}/api/health`, { cache: 'no-store' });
        } catch {
          if (apiBase) {
            resp = await fetch('/api/health', { cache: 'no-store' });
          } else {
            if (active) setAiServerStatus('no_backend');
            return;
          }
        }
        const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
        if (!resp.ok || !contentType.includes('application/json')) {
          if (active) setAiServerStatus('no_backend');
          return;
        }
        const data = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          aiConfigured?: boolean;
        } | null;
        if (!active) return;
        if (!data?.ok) {
          setAiServerStatus('no_backend');
        } else if (data.aiConfigured === false) {
          setAiServerStatus('missing_key');
        } else {
          setAiServerStatus('ready');
        }
      } catch {
        if (active) setAiServerStatus('no_backend');
      }
    })();
    return () => {
      active = false;
    };
  }, [section]);

  const handleTestLiveAiReply = async (useTrainedProfile = false) => {
    if (testingAiLive) return;
    setTestingAiLive(true);
    setAiLiveTestResult(null);
    const startedAt = Date.now();
    const sourceList = girlProfiles.length > 0 ? girlProfiles : DEFAULT_GIRL_PROFILES;
    const targetGirl = useTrainedProfile
      ? sourceList.find((g) => g.id === trainProfileId) ?? sourceList[0]
      : undefined;
    try {
      const res = await requestAiPersonaReply({
        user,
        threadId: user.uid,
        clientName: user.displayName || 'Test',
        profileName: targetGirl?.name,
        profileTagline: useTrainedProfile ? trainTagline : targetGirl?.tagline,
        profileDescription: useTrainedProfile ? trainDescription : targetGirl?.description,
        profileCustomPrompt: useTrainedProfile
          ? trainCustomPrompt
          : targetGirl?.aiCustomPrompt,
        customPersonaNotes: settingsForm.aiPersonaNotes,
        replyStage: 'active',
        diagnostic: true,
        messages: [
          {
            role: 'client',
            text:
              (useTrainedProfile ? testPromptInput.trim() : '') ||
              'হাই, কেমন আছো? তোমার নাম কি?',
            messageType: 'text',
          },
        ],
      });
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      if (res.replyText) {
        setAiServerStatus('ready');
        setAiLiveTestResult({
          ok: true,
          message:
            lang === 'bn'
              ? `সফল (${targetGirl?.name || 'টুম্পা'} · ${elapsedSec}s): "${res.replyText}"`
              : `Sofol (${targetGirl?.name || 'Tumpa'} · ${elapsedSec}s): "${res.replyText}"`,
        });
      } else {
        setAiLiveTestResult({
          ok: false,
          message:
            res.error ||
            (lang === 'bn'
              ? 'AI উত্তর পাওয়া যায়নি। GEMINI_API_KEY ও সার্ভার কনফিগারেশন দেখুন।'
              : 'AI uttor pawa jayni. GEMINI_API_KEY o server setup dekhun.'),
        });
      }
    } catch (err) {
      setAiLiveTestResult({
        ok: false,
        message:
          err instanceof Error && err.message
            ? err.message
            : lang === 'bn'
              ? 'সার্ভারের সাথে সংযোগ করা যায়নি।'
              : 'Server-er sathe songjog kora jayni.',
      });
    } finally {
      setTestingAiLive(false);
    }
  };

  useEffect(() => {
    if (isNotificationSupported()) {
      setNotifPermission(Notification.permission);
    }
    void syncExistingPushSubscription(user).then((ok) => setPushSynced(ok));
    return watchServiceWorkerControllerForPush(user);
  }, [user]);

  const handleEnableAdminNotifications = async (): Promise<
    NotificationPermission | 'unsupported'
  > => {
    if (enablingNotif) return notifPermission;
    setEnablingNotif(true);
    try {
      const res = await enableAndSubscribePushNotifications(user);
      setNotifPermission(res);
      if (res === 'granted') {
        const synced = await syncExistingPushSubscription(user);
        setPushSynced(synced);
        void showLocalNotification({
          title: settings.pageName,
          body:
            lang === 'bn'
              ? 'অ্যাডমিন অ্যালার্ট চালু! নতুন ইউজার মেসেজ দিলেই সাথে সাথে নোটিফিকেশন পাবেন।'
              : 'Admin alert chalu! Notun user message dilei sathe sathe notification paben.',
          tag: 'admin-notif-enabled',
        });
      } else {
        setNotifModalOpen(true);
      }
      return res;
    } finally {
      setEnablingNotif(false);
    }
  };

  useEffect(() => {
    setSettingsForm(settings);
  }, [settings]);

  useEffect(() => {
    setFeeDraft(billingSettings.premiumFeeBdt ?? 200);
    setCallLockedDraft(billingSettings.callLocked ?? true);
    setComingSoonDraft(
      billingSettings.comingSoonMessage || DEFAULT_BILLING_SETTINGS.comingSoonMessage,
    );
  }, [billingSettings]);

  useEffect(() => {
    setLinksEnabledDraft(linksConfig.enabled);
    setLinksIntervalDraft(linksConfig.messagesBeforeLink);
    setLinksMinStayDraft(linksConfig.minStaySeconds ?? 20);
    setLinksTextDraft(linksConfig.links.join('\n'));
  }, [linksConfig]);

  useEffect(() => {
    if (adminPresence?.mode) {
      setPresenceMode(adminPresence.mode);
    }
  }, [adminPresence?.mode]);

  // 0. Real-time daily user analytics & ad impressions listener
  useEffect(() => {
    const q = query(
      collection(db, 'userActivityDaily'),
      orderBy('dateKey', 'desc'),
      limit(350),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setActivityRecords(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserActivityDaily, 'id'>),
          })),
        );
      },
      () => {
        // Ignore non-fatal analytics listener failure
      },
    );
    return () => unsub();
  }, []);

  // Live Admin Presence Heartbeat
  useEffect(() => {
    const syncPresence = (online: boolean) => {
      void updateAdminPresence(user, online, presenceMode);
    };

    syncPresence(presenceMode !== 'offline');

    const heartbeatId = window.setInterval(() => {
      if (presenceMode === 'auto') {
        syncPresence(document.visibilityState === 'visible');
      } else {
        syncPresence(presenceMode === 'online');
      }
    }, 45_000);

    const handleVisibility = () => {
      if (presenceMode === 'auto') {
        syncPresence(document.visibilityState === 'visible');
      }
    };

    const handleUnload = () => {
      if (presenceMode === 'auto') {
        syncPresence(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      window.clearInterval(heartbeatId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [user, presenceMode]);

  const handleChangePresenceMode = async (nextMode: PresenceMode) => {
    setPresenceMode(nextMode);
    await updateAdminPresence(user, nextMode !== 'offline', nextMode);
  };

  // 1. Real-time paginated threads listener
  useEffect(() => {
    const q = query(
      collection(db, 'threads'),
      orderBy('lastMessageAt', 'desc'),
      limit(threadLimit),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatThread, 'id'>),
          }))
          .filter((t) => t.clientId !== user.uid);
        setThreads(list);
        setHasMoreThreads(snap.docs.length >= threadLimit);
        setLoadingThreads(false);

        if (!initializedThreadsRef.current) {
          const initialMap: Record<string, number> = {};
          list.forEach((t) => {
            initialMap[t.id] = t.lastMessageAt ? t.lastMessageAt.toMillis() : 0;
          });
          threadLastMsgMillisRef.current = initialMap;
          initializedThreadsRef.current = true;
        } else {
          list.forEach((t) => {
            const msgMs = t.lastMessageAt ? t.lastMessageAt.toMillis() : 0;
            const prevMs = threadLastMsgMillisRef.current[t.id] ?? 0;
            if (msgMs > prevMs) {
              threadLastMsgMillisRef.current[t.id] = msgMs;
              const isRecent = Date.now() - msgMs < 120_000;
              if (t.lastMessageSender === 'client' && isRecent) {
                playMessageAlertTone();
                const isViewingThisThread =
                  sectionRef.current === 'inbox' && selectedThreadIdRef.current === t.id;
                if (!isViewingThisThread) {
                  setIncomingThreadAlert(t);
                }
                const shouldShowOsNotif =
                  document.visibilityState !== 'visible' ||
                  !document.hasFocus() ||
                  !isViewingThisThread;
                if (shouldShowOsNotif) {
                  void showLocalNotification({
                    title: `${t.clientName} · ${settingsRef.current.pageName}`,
                    body:
                      t.lastMessageText ||
                      (langRef.current === 'bn'
                        ? 'নতুন মেসেজ পাঠিয়েছেন'
                        : 'Notun message pathiyechen'),
                    tag: `admin-thread-${t.id}`,
                  });
                }
              }
            }
          });
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'threads');
      },
    );
    return () => unsub();
  }, [threadLimit, user.uid]);

  // 2. Real-time broadcasts listener
  useEffect(() => {
    const q = query(
      collection(db, 'broadcasts'),
      where('createdAt', '>=', Timestamp.fromMillis(0)),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBroadcasts(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BroadcastMessage, 'id'>),
          })),
        );
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'broadcasts');
      },
    );
    return () => unsub();
  }, []);

  // 2b. Real-time per-user rotating link states for Admin Review
  useEffect(() => {
    const q = query(
      collection(db, 'linkStates'),
      orderBy('updatedAt', 'desc'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const nextMap: Record<string, UserLinkState> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<UserLinkState, 'id'>;
          nextMap[d.id] = { id: d.id, ...data };
        });
        setLinkStatesMap(nextMap);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'linkStates');
      },
    );
    return () => unsub();
  }, []);

  // 3. Real-time messages listener for selected thread
  useEffect(() => {
    if (!selectedThreadId) {
      setMessages([]);
      return;
    }

    setLoadingMessages(true);
    const path = `threads/${selectedThreadId}/messages`;
    const q = query(
      collection(db, 'threads', selectedThreadId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(msgLimit),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const raw = d.data() as Partial<ChatMessage>;
            return {
              id: d.id,
              threadId: raw.threadId || selectedThreadId,
              senderId: raw.senderId || '',
              senderRole: raw.senderRole || 'client',
              senderName: raw.senderName || 'User',
              messageType: raw.messageType || 'text',
              text: raw.text || '',
              mediaUrl: raw.mediaUrl || '',
              mediaMimeType: raw.mediaMimeType || '',
              ...(raw.replyToMessageId
                ? {
                    replyToMessageId: raw.replyToMessageId,
                    replyToSenderName: raw.replyToSenderName || 'User',
                    replyToSenderRole: raw.replyToSenderRole || 'client',
                    replyToText: raw.replyToText || '',
                    replyToMessageType: raw.replyToMessageType || 'text',
                  }
                : {}),
              createdAt: raw.createdAt as Timestamp,
            };
          })
          .reverse();
        setMessages(list);
        setHasMoreMessages(snap.docs.length >= msgLimit);
        setLoadingMessages(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return () => unsub();
  }, [selectedThreadId, msgLimit]);

  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId],
  );

  const selectedMediaCount = useMemo(
    () =>
      messages.filter((m) => m.messageType === 'image' || m.messageType === 'video').length,
    [messages],
  );

  const { lastAdminMsgId, lastSeenAdminMsgId } = useMemo(() => {
    let lastId: string | null = null;
    let lastSeenId: string | null = null;
    const clientReadMs = selectedThread?.clientLastReadAt
      ? selectedThread.clientLastReadAt.toMillis()
      : null;
    for (const m of messages) {
      if (m.senderRole !== 'admin') continue;
      lastId = m.id;
      const isSeen = Boolean(
        m.createdAt &&
          selectedThread &&
          (clientReadMs !== null
            ? m.createdAt.toMillis() <= clientReadMs
            : selectedThread.unreadByClient === 0),
      );
      if (isSeen) {
        lastSeenId = m.id;
      }
    }
    return { lastAdminMsgId: lastId, lastSeenAdminMsgId: lastSeenId };
  }, [messages, selectedThread]);

  // Clear unreadByAdmin and update adminLastReadAt only when admin actively views the chat
  useEffect(() => {
    const syncAdminReadReceipt = () => {
      if (section !== 'inbox' || chatViewMode !== 'chat' || !selectedThread) return;
      if (document.visibilityState !== 'visible') return;
      const lastMsgMs = selectedThread.lastMessageAt
        ? selectedThread.lastMessageAt.toMillis()
        : 0;
      const adminReadMs = selectedThread.adminLastReadAt
        ? selectedThread.adminLastReadAt.toMillis()
        : 0;
      const needsReadUpdate =
        selectedThread.unreadByAdmin > 0 ||
        (selectedThread.lastMessageSender === 'client' &&
          lastMsgMs > 0 &&
          adminReadMs < lastMsgMs);

      if (!needsReadUpdate || markingAdminReadRef.current) return;
      const readKey = `${selectedThread.id}:${lastMsgMs}:${selectedThread.unreadByAdmin}`;
      if (lastMarkedAdminReadKeyRef.current === readKey) return;

      markingAdminReadRef.current = true;
      lastMarkedAdminReadKeyRef.current = readKey;
      void updateThreadAdminState(selectedThread.id, selectedThread.status, true).finally(() => {
        markingAdminReadRef.current = false;
      });
    };

    syncAdminReadReceipt();
    document.addEventListener('visibilitychange', syncAdminReadReceipt);
    window.addEventListener('focus', syncAdminReadReceipt);
    return () => {
      document.removeEventListener('visibilitychange', syncAdminReadReceipt);
      window.removeEventListener('focus', syncAdminReadReceipt);
    };
  }, [selectedThread, section, chatViewMode]);

  // Monitor whether the selected client has registered mobile/browser Web Push
  useEffect(() => {
    if (!selectedThread) {
      setSelectedThreadPushReady(null);
      setPushDeliveryNotice(null);
      return;
    }
    setPushDeliveryNotice(null);
    const unsub = onSnapshot(
      doc(db, 'pushSubscriptions', selectedThread.clientId),
      (snap) => {
        setSelectedThreadPushReady(snap.exists());
      },
      () => {
        setSelectedThreadPushReady(null);
      },
    );
    return () => unsub();
  }, [selectedThread]);

  // Auto-scroll when selected thread messages update
  useEffect(() => {
    if (chatViewMode === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedThreadId, chatViewMode]);

  // Auto-erase messages older than 60 minutes in selected thread (keeping latest 4)
  useEffect(() => {
    if (!selectedThreadId) return;
    if (!hasMoreMessages && messages.length <= KEEP_RECENT_MESSAGES) return;

    const runCleanup = () => {
      const now = Date.now();
      const prev = lastSelectedCleanupRef.current[selectedThreadId] ?? 0;
      if (now - prev < 10_000) return;
      lastSelectedCleanupRef.current[selectedThreadId] = now;
      void cleanupExpiredThreadMessages(selectedThreadId);
    };

    const olderMessages =
      messages.length > KEEP_RECENT_MESSAGES
        ? messages.slice(0, messages.length - KEEP_RECENT_MESSAGES)
        : [];
    const cutoffMs = Date.now() - MESSAGE_RETENTION_MS;
    const hasImmediateExpired =
      hasMoreMessages ||
      olderMessages.some((m) => m.createdAt && m.createdAt.toMillis() <= cutoffMs);

    if (hasImmediateExpired) {
      runCleanup();
    }

    let nextExpiryMs: number | null = null;
    for (const m of olderMessages) {
      if (!m.createdAt) continue;
      const exp = m.createdAt.toMillis() + MESSAGE_RETENTION_MS;
      if (exp > Date.now() && (nextExpiryMs === null || exp < nextExpiryMs)) {
        nextExpiryMs = exp;
      }
    }

    const delayMs =
      nextExpiryMs !== null
        ? Math.max(1500, Math.min(nextExpiryMs - Date.now() + 1500, 3_600_000))
        : 60_000;
    const timer = window.setTimeout(runCleanup, delayMs);
    return () => window.clearTimeout(timer);
  }, [selectedThreadId, messages, hasMoreMessages]);

  // Background sweep across inbox threads every 5 minutes so inactive threads also stay pruned to 4 messages after 60m
  useEffect(() => {
    if (threads.length === 0) return;
    let cancelled = false;

    const sweepThreads = async () => {
      const now = Date.now();
      for (const t of threads) {
        if (cancelled) return;
        const lastSwept = sweptThreadsAtRef.current[t.id] ?? 0;
        if (now - lastSwept < 5 * 60_000) continue;
        sweptThreadsAtRef.current[t.id] = now;
        await cleanupExpiredThreadMessages(t.id);
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
    };

    const initialTimer = window.setTimeout(() => {
      void sweepThreads();
    }, 3000);
    const intervalId = window.setInterval(() => {
      void sweepThreads();
    }, 5 * 60_000);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [threads]);

  const profilesList = useMemo<GirlProfile[]>(() => {
    const base = girlProfiles.length > 0 ? girlProfiles : DEFAULT_GIRL_PROFILES;
    return [...base].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [girlProfiles]);

  const profilesById = useMemo(() => {
    const map: Record<string, GirlProfile> = {};
    for (const p of profilesList) {
      map[p.id] = p;
    }
    return map;
  }, [profilesList]);

  const selectedTrainProfile = useMemo(
    () => profilesById[trainProfileId] ?? profilesList[0] ?? DEFAULT_GIRL_PROFILES[0],
    [profilesById, profilesList, trainProfileId],
  );

  useEffect(() => {
    if (!selectedTrainProfile) return;
    setTrainTagline(selectedTrainProfile.tagline ?? '');
    setTrainDescription(selectedTrainProfile.description ?? '');
    setTrainCustomPrompt(selectedTrainProfile.aiCustomPrompt ?? '');
    setTrainGreeting(selectedTrainProfile.greetingMessage ?? '');
    setTrainOfflineReply(selectedTrainProfile.offlineAutoReply ?? '');
    setTrainFeedback(null);
  }, [selectedTrainProfile]);

  const filteredThreads = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      const tProfileId = getProfileIdFromThread(t);
      if (profileFilterId !== 'all' && tProfileId !== profileFilterId) return false;
      if (inboxFilter === 'unread' && t.unreadByAdmin <= 0) return false;
      if (inboxFilter === 'resolved' && t.status !== 'resolved') return false;
      if (!term) return true;
      return (
        t.clientName.toLowerCase().includes(term) ||
        (!isSyntheticPhoneEmail(t.clientEmail) &&
          t.clientEmail.toLowerCase().includes(term)) ||
        (t.clientPhone ?? '').toLowerCase().includes(term) ||
        (t.clientAddress ?? '').toLowerCase().includes(term) ||
        t.lastMessageText.toLowerCase().includes(term)
      );
    });
  }, [threads, profileFilterId, inboxFilter, searchQuery]);

  const totalUnreadCount = useMemo(
    () => threads.reduce((sum, t) => sum + (t.unreadByAdmin > 0 ? 1 : 0), 0),
    [threads],
  );

  // Analytics & KPIs derived across today + 7-day history + ad states
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const analyticsSummary = useMemo(() => {
    const todayRecords = activityRecords.filter((r) => r.dateKey === todayKey);
    const todaySeconds = todayRecords.reduce((sum, r) => sum + (r.activeSeconds || 0), 0);
    const totalBanners = activityRecords.reduce(
      (sum, r) => sum + (r.bannerImpressions || 0),
      0,
    );
    const totalPopups = activityRecords.reduce(
      (sum, r) => sum + (r.popupImpressions || 0),
      0,
    );
    const totalClicks = activityRecords.reduce((sum, r) => sum + (r.linkClicks || 0), 0);
    const totalCycles = Object.values(linkStatesMap).reduce(
      (sum, st) => sum + (st.cycleCount || 0),
      0,
    );

    const byDate: Record<
      string,
      {
        dateKey: string;
        users: number;
        seconds: number;
        banners: number;
        popups: number;
        clicks: number;
      }
    > = {};
    for (const r of activityRecords) {
      if (!byDate[r.dateKey]) {
        byDate[r.dateKey] = {
          dateKey: r.dateKey,
          users: 0,
          seconds: 0,
          banners: 0,
          popups: 0,
          clicks: 0,
        };
      }
      byDate[r.dateKey].users += 1;
      byDate[r.dateKey].seconds += r.activeSeconds || 0;
      byDate[r.dateKey].banners += r.bannerImpressions || 0;
      byDate[r.dateKey].popups += r.popupImpressions || 0;
      byDate[r.dateKey].clicks += r.linkClicks || 0;
    }

    const dailyHistory = Object.values(byDate)
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
      .slice(0, 7);

    const perUserTotals: Record<
      string,
      { banners: number; popups: number; clicks: number; seconds: number }
    > = {};
    for (const r of activityRecords) {
      if (!perUserTotals[r.userId]) {
        perUserTotals[r.userId] = { banners: 0, popups: 0, clicks: 0, seconds: 0 };
      }
      perUserTotals[r.userId].banners += r.bannerImpressions || 0;
      perUserTotals[r.userId].popups += r.popupImpressions || 0;
      perUserTotals[r.userId].clicks += r.linkClicks || 0;
      perUserTotals[r.userId].seconds += r.activeSeconds || 0;
    }

    const threadCountsByProfile: Record<string, number> = {};
    const seenClientPerProfile: Record<string, Set<string>> = {};
    for (const t of threads) {
      const pid = getProfileIdFromThread(t);
      if (!seenClientPerProfile[pid]) seenClientPerProfile[pid] = new Set();
      if (!seenClientPerProfile[pid].has(t.clientId)) {
        seenClientPerProfile[pid].add(t.clientId);
        threadCountsByProfile[pid] = (threadCountsByProfile[pid] || 0) + 1;
      }
    }

    return {
      todayRecords,
      todayActiveUsers: todayRecords.length,
      todaySeconds,
      onlineProfilesCount: profilesList.filter((p) => p.isOnline).length,
      totalBanners,
      totalPopups,
      totalClicks,
      totalCycles,
      dailyHistory,
      perUserTotals,
      threadCountsByProfile,
    };
  }, [activityRecords, todayKey, linkStatesMap, threads, profilesList]);

  const clientsById = useMemo(() => {
    const map: Record<string, ChatThread> = {};
    for (const t of threads) {
      if (!map[t.clientId] || getProfileIdFromThread(t) === 'tumpa') {
        map[t.clientId] = t;
      }
    }
    return map;
  }, [threads]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleJumpToMessage = (messageId: string) => {
    const targetEl = document.getElementById(`msg-${messageId}`);
    if (!targetEl) return;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  };

  const handleSelectAdminReply = (m: ChatMessage) => {
    const senderLabel =
      m.senderRole === 'admin' || m.senderRole === 'system'
        ? m.senderName || settings.pageName
        : m.senderName || selectedThread?.clientName || 'Client';
    setReplyingTo({
      messageId: m.id,
      senderName: senderLabel,
      senderRole: m.senderRole,
      text: (m.text || '').slice(0, FIELD_LIMITS.REPLY_PREVIEW_MAX),
      messageType: m.messageType || 'text',
    });
  };

  const handleSelectThread = (thread: ChatThread) => {
    setSelectedThreadId(thread.id);
    setMsgLimit(60);
    setChatViewMode('chat');
    setVideoCallNotice(false);
    setConfirmDeleteMsgId(null);
    setConfirmDeleteThreadId(null);
    setReplyingTo(null);
  };

  const handleDeleteMessage = async (message: ChatMessage) => {
    if (!selectedThread || deletingMsgId) return;
    setDeletingMsgId(message.id);
    try {
      const remaining = messages.filter((item) => item.id !== message.id);
      const isLatestMessage = messages[messages.length - 1]?.id === message.id;
      const remainingLatest = remaining.length > 0 ? remaining[remaining.length - 1] : null;
      await deleteChatMessage({
        threadId: selectedThread.id,
        messageId: message.id,
        isLatestMessage,
        remainingLatest,
      });
      setConfirmDeleteMsgId(null);
      if (replyingTo?.messageId === message.id) {
        setReplyingTo(null);
      }
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    if (deletingThreadId) return;
    setDeletingThreadId(threadId);
    try {
      await deleteChatThread(threadId);
      setConfirmDeleteThreadId(null);
      if (selectedThreadId === threadId) {
        setSelectedThreadId(null);
        setMessages([]);
        setReplyingTo(null);
      }
    } finally {
      setDeletingThreadId(null);
    }
  };

  const handleSendAdminPayload = async (payload: {
    messageType: MessageType;
    text: string;
    mediaUrl?: string;
    mediaMimeType?: string;
    replyTo?: ReplyTarget | null;
  }) => {
    if (!selectedThread) return;
    const threadProfileId = getProfileIdFromThread(selectedThread);
    const threadProfile = profilesById[threadProfileId];
    const senderDisplayName = threadProfile?.name || settings.pageName;

    await sendMessageAtomic({
      threadId: selectedThread.id,
      profileId: threadProfileId,
      sender: user,
      senderRole: 'admin',
      text: payload.text,
      messageType: payload.messageType,
      mediaUrl: payload.mediaUrl,
      mediaMimeType: payload.mediaMimeType,
      replyTo: payload.replyTo ?? replyingTo,
      threadExists: true,
      senderNameOverride: senderDisplayName,
    });
    setReplyingTo(null);
    setChatViewMode('chat');

    const pushPreview =
      payload.messageType === 'audio'
        ? lang === 'bn'
          ? 'নতুন ভয়েস মেসেজ পাঠিয়েছেন'
          : 'Notun voice message pathiyechen'
        : payload.messageType === 'image'
          ? lang === 'bn'
            ? 'নতুন ছবি পাঠিয়েছেন'
            : 'Notun chobi pathiyechen'
          : payload.messageType === 'video'
            ? lang === 'bn'
              ? 'নতুন ভিডিও পাঠিয়েছেন'
              : 'Notun video pathiyechen'
            : payload.text || (lang === 'bn' ? 'নতুন মেসেজ এসেছে' : 'Notun message esheche');

    const pushRes = await dispatchAdminPushNotification({
      adminUser: user,
      targetUserId: selectedThread.clientId,
      title: senderDisplayName,
      body: pushPreview,
      tag: `thread-${selectedThread.id}`,
    });
    if (pushRes.sent > 0) {
      setPushDeliveryNotice(null);
    } else if (!pushRes.staticHost) {
      setPushDeliveryNotice(
        lang === 'bn'
          ? 'মেসেজ পাঠানো হয়েছে, তবে এই ইউজার এখনো তাঁর ফোনে "নোটিফিকেশন চালু করুন" বাটনে Allow করেননি—তাই ফোনে পুশ নোটিফিকেশন যায়নি (অ্যাপ খোলা থাকলে সরাসরি দেখবেন)।'
          : 'Message pathano hoyeche, tobe ei user ekhono phone-e Notification Allow korenni (app khola thakle sorasori dekhben).',
      );
    }
  };

  const handleToggleThreadStatus = async () => {
    if (!selectedThread) return;
    const nextStatus = selectedThread.status === 'resolved' ? 'open' : 'resolved';
    await updateThreadAdminState(selectedThread.id, nextStatus);
  };

  const handlePublishBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bText.trim() || sendingBroadcast) return;

    setSendingBroadcast(true);
    setBroadcastFeedback(null);
    try {
      if (editingBroadcastId) {
        await editBroadcast({
          broadcastId: editingBroadcastId,
          title: bTitle,
          text: bText,
          category: bCategory,
        });
        setEditingBroadcastId(null);
        setBroadcastFeedback(
          lang === 'bn'
            ? 'ব্রডকাস্ট বার্তাটি সফলভাবে আপডেট করা হয়েছে।'
            : 'Broadcast barta sofolbhabe update hoyeche.',
        );
      } else {
        await createBroadcast({
          author: user,
          title: bTitle,
          text: bText,
          category: bCategory,
        });
        void dispatchAdminPushNotification({
          adminUser: user,
          broadcast: true,
          title: bTitle.trim() || settings.pageName,
          body: bText.trim(),
          tag: `broadcast-${Date.now()}`,
        });
        setBroadcastFeedback(
          lang === 'bn'
            ? 'সকল ইউজারের কাছে বার্তাটি রিয়েল-টাইমে পাঠানো হয়েছে।'
            : 'Sob user-er kache barta real-time-e pathano hoyeche.',
        );
      }
      setBTitle('');
      setBText('');
      setBCategory('announcement');
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleStartEditBroadcast = (b: BroadcastMessage) => {
    setEditingBroadcastId(b.id);
    setBTitle(b.title);
    setBText(b.text);
    setBCategory(b.category);
    setBroadcastFeedback(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    setSettingsSavedMsg(null);
    try {
      const protectedSettings: PublicPageSettings = {
        ...settingsForm,
        aiEnabled: true,
        aiMode: settingsForm.aiMode === 'offline_only' ? 'offline_only' : 'always',
      };
      await savePublicSettings(user, protectedSettings);
      setSettingsForm(protectedSettings);
      setSettingsSavedMsg(
        lang === 'bn' ? 'সেটিংস ও AI ট্রেনিং সংরক্ষিত হয়েছে।' : 'Settings o AI training save hoyeche.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveAdminPhoto = async (newPhotoURL: string) => {
    await updateUserProfilePhoto({
      user,
      photoURL: newPhotoURL,
      isAdminUser: true,
      currentSettings: settingsForm,
    });
    setSettingsForm((prev) => ({ ...prev, adminAvatarURL: newPhotoURL }));
  };

  const handleSignOutWithPresence = async () => {
    if (presenceMode === 'auto') {
      await updateAdminPresence(user, false, 'auto');
    }
    onSignOut();
  };

  const handleSaveLinksPool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLinksConfig) return;
    setLinksError(null);
    setLinksFeedback(null);

    const parsedLinks = linksTextDraft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const validLinks = parsedLinks.filter(isSafeHttpsLink);
    if (validLinks.length === 0) {
      setLinksError(
        lang === 'bn'
          ? 'অন্তত একটি সঠিক https:// লিংক দিন।'
          : 'Ontoto ekti sothik https:// link din.',
      );
      return;
    }

    setSavingLinksConfig(true);
    try {
      await saveSponsoredLinksConfig(user, {
        enabled: linksEnabledDraft,
        messagesBeforeLink: linksIntervalDraft,
        minStaySeconds: linksMinStayDraft,
        links: validLinks,
      });
      setLinksFeedback(
        lang === 'bn'
          ? `${validLinks.length}টি লিংক ও ${linksIntervalDraft}-মেসেজ নিয়ম সংরক্ষণ করা হয়েছে।`
          : `${validLinks.length}ti link o ${linksIntervalDraft}-message niyom save hoyeche.`,
      );
    } catch (err) {
      setLinksError(
        err instanceof Error
          ? err.message
          : lang === 'bn'
            ? 'লিংক সেটিংস সেভ করা যায়নি।'
            : 'Link settings save kora jayni.',
      );
    } finally {
      setSavingLinksConfig(false);
    }
  };

  const handleAssignUserFirstLink = async (
    targetUserId: string,
    assignedFirstLink: string,
    resetCounter = false,
  ) => {
    setAssigningUserId(targetUserId);
    try {
      await adminAssignFirstLinkForUser({
        userId: targetUserId,
        assignedFirstLink,
        resetCounter,
        currentState: linkStatesMap[targetUserId] ?? null,
      });
    } finally {
      setAssigningUserId(null);
    }
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBilling) return;
    setSavingBilling(true);
    setBillingFeedback(null);
    try {
      await saveBillingSettings(user, {
        premiumFeeBdt: feeDraft,
        callLocked: callLockedDraft,
        comingSoonMessage: comingSoonDraft,
      });
      setBillingFeedback(
        lang === 'bn'
          ? 'কল লক ও প্রিমিয়াম ফি সেটিংস সংরক্ষিত হয়েছে।'
          : 'Call lock o premium fee settings save hoyeche.',
      );
    } finally {
      setSavingBilling(false);
    }
  };

  const handleCreateCustomGirl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGirlName.trim() || creatingGirl) return;
    setCreatingGirl(true);
    setGirlFormFeedback(null);
    try {
      await createCustomGirlProfile(user, {
        name: newGirlName,
        tagline: newGirlTagline,
        description: newGirlDescription,
        aiCustomPrompt: newGirlAiPrompt,
        avatarURL: newGirlAvatar,
        isOnline: newGirlOnline,
        aiAutoReplyEnabled: newGirlAiEnabled,
        greetingMessage: newGirlGreeting,
        offlineAutoReply: newGirlOfflineReply,
        sortOrder: profilesList.length,
      });
      setNewGirlName('');
      setNewGirlTagline('');
      setNewGirlDescription('');
      setNewGirlAiPrompt('');
      setShowAddGirlForm(false);
      setGirlFormFeedback(
        lang === 'bn'
          ? 'নতুন প্রোফাইল সফলভাবে যুক্ত হয়েছে এবং ইউজারদের চ্যাট লিস্টে দেখা যাচ্ছে।'
          : 'Notun profile sofolbhabe jukto hoyeche ebong user-der chat list-e dekha jachhe.',
      );
    } finally {
      setCreatingGirl(false);
    }
  };

  const handleSaveEditedGirl = async (profileId: string) => {
    if (savingGirlId) return;
    setSavingGirlId(profileId);
    try {
      await updateGirlProfile(user, profileId, editGirlDraft);
      setEditingGirlId(null);
      setEditGirlDraft({});
    } finally {
      setSavingGirlId(null);
    }
  };

  const handleSaveTrainedGirl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrainProfile || savingTrainProfile) return;
    setSavingTrainProfile(true);
    setTrainFeedback(null);
    try {
      await updateGirlProfile(user, selectedTrainProfile.id, {
        tagline: trainTagline,
        description: trainDescription,
        aiCustomPrompt: trainCustomPrompt,
        greetingMessage: trainGreeting,
        offlineAutoReply: trainOfflineReply,
      });
      setTrainFeedback(
        lang === 'bn'
          ? `${selectedTrainProfile.name}-এর পরিচয় ও AI ট্রেনিং সফলভাবে সংরক্ষিত হয়েছে!`
          : `${selectedTrainProfile.name}-er porichoy o AI training save hoyeche!`,
      );
    } finally {
      setSavingTrainProfile(false);
    }
  };

  const filteredReviewThreads = useMemo(() => {
    const term = linkReviewSearch.trim().toLowerCase();
    const seenUsers = new Set<string>();
    const uniqueClientThreads: ChatThread[] = [];
    for (const t of threads) {
      if (seenUsers.has(t.clientId)) continue;
      seenUsers.add(t.clientId);
      uniqueClientThreads.push(t);
    }
    if (!term) return uniqueClientThreads;
    return uniqueClientThreads.filter(
      (t) =>
        t.clientName.toLowerCase().includes(term) ||
        (!isSyntheticPhoneEmail(t.clientEmail) &&
          t.clientEmail.toLowerCase().includes(term)) ||
        (t.clientPhone ?? '').toLowerCase().includes(term) ||
        (t.clientAddress ?? '').toLowerCase().includes(term) ||
        t.clientId.toLowerCase().includes(term),
    );
  }, [threads, linkReviewSearch]);

  const formatDurationLabel = (totalSec: number): string => {
    const mins = Math.floor(totalSec / 60);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (lang === 'bn') {
      return hrs > 0 ? `${hrs} ঘণ্টা ${remMins} মি.` : `${mins} মিনিট`;
    }
    return hrs > 0 ? `${hrs} ghonta ${remMins} min` : `${mins} min`;
  };

  const formatDateKey = (dateKey: string): string => {
    if (dateKey.length !== 8) return dateKey;
    return `${dateKey.slice(0, 4)}-${dateKey.slice(4, 6)}-${dateKey.slice(6, 8)}`;
  };

  const navItems: Array<{
    id: AdminSection;
    bn: string;
    banglish: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'user_analytics',
      bn: 'ইউজার অ্যানালিটিক্স',
      banglish: 'User Analytics',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'ads',
      bn: 'বিজ্ঞাপন ও লিংক',
      banglish: 'Ads o Links',
      icon: <TrendingUp className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'fee_set',
      bn: 'ফি সেটআপ (৳)',
      banglish: 'Fee Setup (৳)',
      icon: <CreditCard className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'profiles',
      bn: 'প্রোফাইল ও AI',
      banglish: 'Profiles o AI',
      icon: <Users className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'ai_training',
      bn: 'AI ট্রেনিং',
      banglish: 'AI Training',
      icon: <BrainCircuit className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'inbox',
      bn: 'ক্লায়েন্ট ইনবক্স',
      banglish: 'Client Inbox',
      icon: <Inbox className="w-4 h-4 shrink-0" />,
      badge: totalUnreadCount,
    },
    {
      id: 'broadcast',
      bn: 'সবার জন্য মেসেজ',
      banglish: 'Sobar Jonno Message',
      icon: <Megaphone className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'settings',
      bn: 'সেটিংস',
      banglish: 'Settings',
      icon: <Settings className="w-4 h-4 shrink-0" />,
    },
  ];

  return (
    <div
      className={`h-[100dvh] w-full flex flex-col overflow-hidden ${
        romanticMode ? 'bg-[#FFF5F7] text-[#2D161E]' : 'bg-[#F0F2F5] text-[#050505]'
      }`}
    >
      {/* Top Bar */}
      <header
        className={`h-14 bg-white border-b px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0 pt-safe ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        <div className="flex-1 md:flex-initial flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setPhotoModalOpen(true)}
            title={lang === 'bn' ? 'অ্যাডমিন প্রোফাইল ছবি পরিবর্তন করুন' : 'Admin profile chobi bodlan'}
            className="relative group cursor-pointer shrink-0"
          >
            <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="sm" online={adminOnline} />
          </button>
          <span
            className={`text-sm sm:text-base font-bold tracking-tight truncate font-display ${
              romanticMode ? 'text-[#2D161E]' : 'text-[#050505]'
            }`}
          >
            {settings.pageName}
          </span>
        </div>

        {/* Quick Section Summary Pill on Desktop */}
        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-900">
            {navItems.find((n) => n.id === section)?.[lang] ?? ''}
          </span>
          <span className="text-slate-300">·</span>
          <span className="text-emerald-700 font-medium">
            {lang === 'bn'
              ? `অনলাইন প্রোফাইল: ${analyticsSummary.onlineProfilesCount}/${profilesList.length}`
              : `Online Profile: ${analyticsSummary.onlineProfilesCount}/${profilesList.length}`}
          </span>
        </div>

        {/* Actions + Live Active Status Control */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <select
            aria-label={lang === 'bn' ? 'অ্যাক্টিভ স্ট্যাটাস' : 'Active Status'}
            value={presenceMode}
            onChange={(e) => void handleChangePresenceMode(e.target.value as PresenceMode)}
            className={`px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border cursor-pointer focus:outline-none max-w-[116px] sm:max-w-none ${
              adminOnline
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            <option value="auto">
              {lang === 'bn' ? 'অনলাইন (অটো)' : 'Online (Auto)'}
            </option>
            <option value="online">
              {lang === 'bn' ? 'সবসময় অনলাইন' : 'Sobsomoy Online'}
            </option>
            <option value="offline">
              {lang === 'bn' ? 'অফলাইন দেখান' : 'Offline Dekhan'}
            </option>
          </select>

          {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
            <button
              type="button"
              onClick={() => {
                if (notifPermission === 'denied') {
                  setNotifDismissed(false);
                  setNotifModalOpen(true);
                } else {
                  void handleEnableAdminNotifications();
                }
              }}
              disabled={enablingNotif}
              title={
                lang === 'bn' ? 'নোটিফিকেশন চালু করুন' : 'Notification chalu korun'
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {notifPermission === 'denied' ? (
                <BellOff className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <Bell className="w-3.5 h-3.5" />
              )}
              <span className="hidden lg:inline">
                {notifPermission === 'denied'
                  ? lang === 'bn'
                    ? 'ব্লক'
                    : 'Blocked'
                  : lang === 'bn'
                    ? 'অ্যালার্ট চালু'
                    : 'Alert On'}
              </span>
            </button>
          )}
          <PWAInstallButton lang={lang} variant="compact" />
          <button
            type="button"
            onClick={onEnterClientPreview}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 sm:bg-transparent hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ক্লায়েন্ট ভিউ' : 'Client View'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'Banglish' : 'বাংলা'}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSignOutWithPresence()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{lang === 'bn' ? 'লগআউট' : 'Logout'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Scrollable Section Pills */}
      <div
        className={`lg:hidden bg-white border-b px-2.5 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0 ${
          romanticMode ? 'border-rose-100' : 'border-[#E4E6EB]'
        }`}
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              section === item.id
                ? romanticMode
                  ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777] text-white'
                  : 'bg-[#0084FF] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {item.icon}
            <span>{lang === 'bn' ? item.bn : item.banglish}</span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-white/25 text-current tabular-nums">
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Incoming User Message Alert Banner (Admin) */}
      {incomingThreadAlert && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-3 sm:px-6 py-2 flex items-center justify-between gap-2 text-xs text-emerald-950 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSection('inbox');
              handleSelectThread(incomingThreadAlert);
              setIncomingThreadAlert(null);
            }}
            className="flex items-center gap-2 font-semibold truncate text-left cursor-pointer"
          >
            <Bell className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="truncate">
              {incomingThreadAlert.clientName}:{' '}
              {incomingThreadAlert.lastMessageText ||
                (lang === 'bn' ? 'নতুন মেসেজ পাঠিয়েছেন' : 'Notun message pathiyechen')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setIncomingThreadAlert(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Admin 1-Tap Notification Opt-In Banner */}
      {!notifDismissed &&
        (notifPermission === 'default' || notifPermission === 'denied') && (
          <div className="bg-blue-50 border-b border-blue-200 px-3 sm:px-6 py-2 flex items-center justify-between gap-2 text-xs text-blue-950 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {notifPermission === 'denied' ? (
                <BellOff className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <Bell className="w-4 h-4 text-blue-600 shrink-0" />
              )}
              <span className="truncate font-medium">
                {notifPermission === 'denied'
                  ? lang === 'bn'
                    ? 'নোটিফিকেশন বন্ধ — ইউজারের মেসেজ অ্যালার্ট পেতে ব্রাউজার সেটিংস থেকে অনুমতি দিন।'
                    : 'Notification bondho — user message alert pete browser settings theke allow din.'
                  : lang === 'bn'
                    ? 'ইউজার মেসেজ দিলেই সাথে সাথে অ্যালার্ট পেতে নোটিফিকেশন চালু করুন'
                    : 'User message dilei sathe sathe alert pete notification chalu korun'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {notifPermission === 'default' ? (
                <button
                  type="button"
                  onClick={() => void handleEnableAdminNotifications()}
                  disabled={enablingNotif}
                  className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {lang === 'bn' ? 'চালু করুন' : 'Chalu Korun'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setNotifModalOpen(true)}
                  className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white font-semibold rounded-lg cursor-pointer"
                >
                  {lang === 'bn' ? 'চালু করার নিয়ম' : 'Chalu Korar Niyom'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotifDismissed(true)}
                className="p-1 text-slate-500 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

      {/* Main SaaS Workspace: Desktop Left Sidebar + Content Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <aside
          className={`hidden lg:flex flex-col w-64 shrink-0 bg-white border-r p-3 justify-between ${
            romanticMode ? 'border-rose-100' : 'border-slate-200'
          }`}
        >
          <div className="space-y-1">
            <div className="px-3 py-2 mb-1.5 rounded-xl bg-slate-900 text-white space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                {lang === 'bn' ? 'শুধুমাত্র অ্যাডমিন প্যানেল' : 'Admin-Only Dashboard'}
              </p>
              <p className="text-[11px] text-slate-300 truncate" title={user.email ?? ''}>
                {user.email || 'Admin'}
              </p>
            </div>
            <p className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'bn' ? 'ড্যাশবোর্ড সেকশনসমূহ' : 'Dashboard Sections'}
            </p>
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? romanticMode
                        ? 'bg-[#FDF2F5] text-[#BE123C]'
                        : 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{lang === 'bn' ? item.bn : item.banglish}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold text-white rounded-full tabular-nums ${
                        romanticMode ? 'bg-[#E11D48]' : 'bg-blue-600'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-[11px]">
            <div className="flex items-center justify-between text-slate-600">
              <span>{lang === 'bn' ? 'আজকের ইউজার' : 'Ajker User'}</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {analyticsSummary.todayActiveUsers}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>{lang === 'bn' ? 'প্রিমিয়াম ফি' : 'Premium Fee'}</span>
              <span className="font-bold text-slate-900 tabular-nums">
                ৳{billingSettings.premiumFeeBdt}
              </span>
            </div>
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* SECTION 0: USER ANALYTICS */}
          {section === 'user_analytics' && (
            <div className="flex-1 overflow-y-auto p-4 lg:p-6">
              <div className="max-w-7xl mx-auto space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-slate-900">
                      {lang === 'bn' ? 'ইউজার অ্যানালিটিক্স ও ডেইলি রিপোর্ট' : 'User Analytics o Daily Report'}
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {lang === 'bn'
                        ? 'প্রতিদিন কতজন ইউজার অ্যাক্টিভ থাকেন, কতগুলো নারী আইডি লাইনে আছে এবং সারাদিনে কত সময় চ্যাটে থাকেন তা দেখুন।'
                        : 'Protidin kotojon user active thaken, kotogulo profile online ache o koto somoy chat hoy ta dekhun.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('profiles')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'নারী প্রোফাইল ম্যানেজ করুন' : 'Profile Manage Korun'}</span>
                  </button>
                </div>

                {/* Top 4 KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{lang === 'bn' ? 'আজকের অ্যাক্টিভ ইউজার' : 'Ajker Active User'}</span>
                      <UserCheck className="w-4 h-4 text-emerald-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums">
                      {analyticsSummary.todayActiveUsers}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn'
                        ? `মোট কানেক্টেড ইউজার: ${Object.keys(clientsById).length}`
                        : `Mot User: ${Object.keys(clientsById).length}`}
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{lang === 'bn' ? 'অনলাইন নারী আইডি' : 'Online Profile ID'}</span>
                      <Users className="w-4 h-4 text-rose-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums">
                      {analyticsSummary.onlineProfilesCount} / {profilesList.length}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn'
                        ? 'সব প্রোফাইলেই নিজস্ব পরিচয়ে অটো রিপ্লাই যায়'
                        : 'Sob profile-ei nijossho porichoye auto reply jay'}
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{lang === 'bn' ? 'আজকের মোট অ্যাক্টিভ সময়' : 'Ajker Mot Active Somoy'}</span>
                      <Clock className="w-4 h-4 text-blue-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums">
                      {formatDurationLabel(analyticsSummary.todaySeconds)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'bn' ? 'লাইভ সেশন হার্টবিট থেকে হিসাবকৃত' : 'Live session theke hisabkrito'}
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{lang === 'bn' ? 'কল আনলক ফি (৳)' : 'Call Unlock Fee (৳)'}</span>
                      <CreditCard className="w-4 h-4 text-violet-600" />
                    </div>
                    <p className="text-2xl font-bold text-slate-900 tabular-nums">
                      ৳{billingSettings.premiumFeeBdt}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {billingSettings.callLocked
                        ? lang === 'bn'
                          ? 'কল অপশন লক আছে'
                          : 'Call lock chalu'
                        : lang === 'bn'
                          ? 'কল লক বন্ধ'
                          : 'Call lock bondho'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* 7-Day Daily Summary Table */}
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
                    <h2 className="text-sm font-bold text-slate-900">
                      {lang === 'bn' ? 'গত ৭ দিনের দৈনিক পরিসংখ্যান' : 'Goto 7 Diner Report'}
                    </h2>
                    {analyticsSummary.dailyHistory.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                        {lang === 'bn'
                          ? 'এখনো কোনো দৈনিক অ্যাক্টিভিটি রেকর্ড জমা হয়নি।'
                          : 'Ekhono kono daily activity record joma hoyni.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                              <th className="py-2 pr-3 font-semibold">{lang === 'bn' ? 'তারিখ' : 'Tarikh'}</th>
                              <th className="py-2 px-2 font-semibold">{lang === 'bn' ? 'ইউজার' : 'User'}</th>
                              <th className="py-2 px-2 font-semibold">{lang === 'bn' ? 'সময়' : 'Somoy'}</th>
                              <th className="py-2 px-2 font-semibold">{lang === 'bn' ? 'ব্যানার' : 'Banner'}</th>
                              <th className="py-2 px-2 font-semibold">{lang === 'bn' ? 'পপআপ' : 'Popup'}</th>
                              <th className="py-2 pl-2 font-semibold">{lang === 'bn' ? 'ক্লিক' : 'Click'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 tabular-nums">
                            {analyticsSummary.dailyHistory.map((row) => (
                              <tr key={row.dateKey}>
                                <td className="py-2.5 pr-3 font-medium text-slate-900">
                                  {formatDateKey(row.dateKey)}
                                  {row.dateKey === todayKey && (
                                    <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-emerald-50 text-emerald-700 font-semibold">
                                      {lang === 'bn' ? 'আজ' : 'Aj'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-2 text-slate-700">{row.users}</td>
                                <td className="py-2.5 px-2 text-slate-700">{formatDurationLabel(row.seconds)}</td>
                                <td className="py-2.5 px-2 text-slate-700">{row.banners}</td>
                                <td className="py-2.5 px-2 text-slate-700">{row.popups}</td>
                                <td className="py-2.5 pl-2 font-semibold text-blue-700">{row.clicks}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Today's Active Users List */}
                  <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
                    <h2 className="text-sm font-bold text-slate-900">
                      {lang === 'bn' ? 'আজকের অ্যাক্টিভ ইউজার তালিকা' : 'Ajker Active User Talika'}
                    </h2>
                    {analyticsSummary.todayRecords.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                        {lang === 'bn'
                          ? 'আজ এখন পর্যন্ত কোনো ইউজার সেশন রেকর্ড হয়নি।'
                          : 'Aj ekhono kono user session record hoyni.'}
                      </div>
                    ) : (
                      <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
                        {analyticsSummary.todayRecords.map((rec) => {
                          const t = clientsById[rec.userId];
                          return (
                            <div
                              key={rec.id || rec.userId}
                              className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  src={t?.clientPhotoURL || ''}
                                  name={t?.clientName || rec.userId}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {t?.clientName || `User ${rec.userId.slice(0, 6)}`}
                                  </p>
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {rec.activeProfileIds?.length
                                      ? rec.activeProfileIds
                                          .map((pid) => profilesById[pid]?.name || pid)
                                          .join(', ')
                                      : lang === 'bn'
                                        ? 'চ্যাট সেশন'
                                        : 'Chat session'}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right shrink-0 text-[11px] tabular-nums">
                                <p className="font-bold text-slate-900">
                                  {formatDurationLabel(rec.activeSeconds || 0)}
                                </p>
                                <p className="text-slate-500">
                                  {lang === 'bn'
                                    ? `ক্লিক: ${rec.linkClicks || 0}`
                                    : `Click: ${rec.linkClicks || 0}`}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 1: FEE SETUP (200 BDT CALL LOCK) */}
          {section === 'fee_set' && (
            <div className="flex-1 overflow-y-auto p-4 lg:p-6">
              <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    {lang === 'bn'
                      ? 'প্রিমিয়াম কল লক ও ফি সেটআপ'
                      : 'Premium Call Lock o Fee Setup'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {lang === 'bn'
                      ? 'মেসেঞ্জারে ইউজাররা লক করা কল/ভিডিও কল বাটনে ক্লিক করলে এখানে নির্ধারিত টাকা (যেমন ২০০ টাকা) দেখাবে এবং আনলক করতে চাইলে নিচের অপেক্ষার বার্তাটি দেখাবে।'
                      : 'Call button lock thakle user-ke ekhane set kora taka (jemon 200 taka) dekhabe ebong nicher opekkhar barta dekhabe.'}
                  </p>
                </div>

                <form onSubmit={handleSaveBilling} className="space-y-4">
                  <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        {lang === 'bn'
                          ? 'কল ও ভিডিও কল লক রাখুন'
                          : 'Call o Video Call Lock Rakhun'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {lang === 'bn'
                          ? 'চালু থাকলে ইউজাররা লক আইকন ও প্রিমিয়াম ফি দেখতে পাবে।'
                          : 'Chalu thakle user lock icon o premium fee dekhte pabe.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCallLockedDraft((prev) => !prev)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer shrink-0 ${
                        callLockedDraft
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-200 text-slate-700 border-slate-300'
                      }`}
                    >
                      {callLockedDraft
                        ? lang === 'bn'
                          ? 'লক চালু (ON)'
                          : 'Lock Chalu (ON)'
                        : lang === 'bn'
                          ? 'খোলা (OFF)'
                          : 'Khola (OFF)'}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="premium-fee-bdt"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {lang === 'bn' ? 'প্রিমিয়াম ফি (টাকা / BDT)' : 'Premium Fee (Taka / BDT)'}
                    </label>
                    <input
                      id="premium-fee-bdt"
                      type="number"
                      min={0}
                      max={100000}
                      required
                      value={feeDraft}
                      onChange={(e) =>
                        setFeeDraft(Math.max(0, Math.min(100000, Number(e.target.value) || 0)))
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="coming-soon-msg"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {lang === 'bn'
                        ? 'প্রিমিয়াম চাইলে ইউজারকে যা বলা হবে'
                        : 'Premium Chaile User-ke Ja Bola Hobe'}
                    </label>
                    <textarea
                      id="coming-soon-msg"
                      rows={3}
                      required
                      maxLength={FIELD_LIMITS.COMING_SOON_MAX}
                      value={comingSoonDraft}
                      onChange={(e) => setComingSoonDraft(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  {billingFeedback && (
                    <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{billingFeedback}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingBilling}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>
                      {savingBilling
                        ? lang === 'bn'
                          ? 'সংরক্ষণ হচ্ছে...'
                          : 'Save hochhe...'
                        : lang === 'bn'
                          ? 'ফি সেটিংস সংরক্ষণ করুন'
                          : 'Fee Settings Save Korun'}
                    </span>
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* SECTION 2: GIRL PROFILES & AI CONTROL */}
          {section === 'profiles' && (
            <div className="flex-1 overflow-y-auto p-4 lg:p-6">
              <div className="max-w-7xl mx-auto space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-slate-900">
                      {lang === 'bn'
                        ? 'মেয়েদের প্রোফাইল, অনলাইন স্ট্যাটাস ও AI কন্ট্রোল'
                        : 'Meyeder Profile, Online Status o AI Control'}
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {lang === 'bn'
                        ? 'নতুন মেয়ে অ্যাড করুন, কাকে অনলাইন রাখবেন ও কার আইডি থেকে অটো-রিপ্লাই যাবে তা নিয়ন্ত্রণ করুন।'
                        : 'Notun meye add korun, onliner status o proti profile-er AI auto-reply niyontron korun.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSection('ai_training')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl cursor-pointer"
                    >
                      <BrainCircuit className="w-4 h-4" />
                      <span>{lang === 'bn' ? 'AI ট্রেনিং সেকশন' : 'AI Training Section'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddGirlForm((p) => !p)}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-xl cursor-pointer shadow-xs ${
                        romanticMode
                          ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777]'
                          : 'bg-blue-600 hover:bg-blue-700'
                      }`}
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {showAddGirlForm
                          ? lang === 'bn'
                            ? 'ফর্ম লুকান'
                            : 'Form Lukan'
                          : lang === 'bn'
                            ? 'নতুন মেয়ে অ্যাড করুন'
                            : 'Notun Meye Add Korun'}
                      </span>
                    </button>
                  </div>
                </div>

                {girlFormFeedback && (
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{girlFormFeedback}</span>
                  </div>
                )}

                {/* Add Custom Girl Form (Admin Only) */}
                {showAddGirlForm && (
                  <form
                    onSubmit={handleCreateCustomGirl}
                    className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4"
                  >
                    <h2 className="text-sm font-bold text-slate-900">
                      {lang === 'bn' ? 'নতুন কাস্টম প্রোফাইল তৈরি করুন' : 'Notun Custom Profile Toiri Korun'}
                    </h2>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'নাম (যেমন: রাইসা)' : 'Nam (Jemon: Raisa)'}
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.GIRL_NAME_MAX}
                          value={newGirlName}
                          onChange={(e) => setNewGirlName(e.target.value)}
                          placeholder={lang === 'bn' ? 'মেয়ের নাম লিখুন...' : 'Meyer nam likhun...'}
                          className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'পরিচয় / ট্যাগলাইন (নামের নিচে দেখাবে)' : 'Porichoy / Tagline'}
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.TAGLINE_MAX}
                          value={newGirlTagline}
                          onChange={(e) => setNewGirlTagline(e.target.value)}
                          placeholder={
                            lang === 'bn' ? 'যেমন: মিষ্টি আড্ডা ও গল্পের সঙ্গী' : 'Jemon: Mishti adda o golper songi'
                          }
                          className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn' ? 'জীবনগল্প ও প্রোফাইল বিবরণ (AI ও ইউজারের জন্য)' : 'Jibongolpo o Profile Biboron'}
                      </label>
                      <textarea
                        rows={2}
                        maxLength={FIELD_LIMITS.GIRL_DESC_MAX}
                        value={newGirlDescription}
                        onChange={(e) => setNewGirlDescription(e.target.value)}
                        placeholder={
                          lang === 'bn'
                            ? 'উদাহরণ: একদম সিঙ্গেল, ভার্সিটিতে পড়ে, বই ও চা পছন্দ করে...'
                            : 'Udahoron: Ekdom single, boi o cha pochondo kore...'
                        }
                        className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {lang === 'bn'
                          ? 'এই মেয়ের আলাদা AI ট্রেনিং নির্দেশনা (ব্যক্তিত্ব ও কথা বলার ধরন)'
                          : 'Ei Meyer Alada AI Training Nirdeshona'}
                      </label>
                      <textarea
                        rows={3}
                        maxLength={FIELD_LIMITS.GIRL_AI_PROMPT_MAX}
                        value={newGirlAiPrompt}
                        onChange={(e) => setNewGirlAiPrompt(e.target.value)}
                        placeholder={
                          lang === 'bn'
                            ? 'যেমন: নিজের পরিচয়ে বলবে আমি রাইসা, একদম সিঙ্গেল। শুরুতে সাধারণ মানুষের মতো ভদ্রভাবে কথা বলবে, ক্লায়েন্ট রোমান্টিক না হলে রোমান্টিক হবে না।'
                            : 'Jemon: Nijer porichoye bolbe ami Raisa. Shurute sadharon manuser moto kotha bolbe.'
                        }
                        className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none leading-relaxed"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {lang === 'bn' ? 'প্রোফাইল ছবি বাছুন অথবা লিংক দিন' : 'Profile Chobi Bachun ba Link Din'}
                      </label>
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        {DEFAULT_GIRL_PROFILES.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setNewGirlAvatar(preset.avatarURL)}
                            className={`p-1 rounded-full border-2 cursor-pointer ${
                              newGirlAvatar === preset.avatarURL
                                ? 'border-rose-500'
                                : 'border-transparent'
                            }`}
                          >
                            <Avatar src={preset.avatarURL} name={preset.name} size="sm" />
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        value={newGirlAvatar}
                        onChange={(e) => setNewGirlAvatar(e.target.value)}
                        placeholder="/src/assets/images/... ba https://..."
                        className="w-full px-3.5 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'প্রথম ওয়েলকাম মেসেজ' : 'Prothom Welcome Message'}
                        </label>
                        <textarea
                          rows={2}
                          maxLength={FIELD_LIMITS.GREETING_MAX}
                          value={newGirlGreeting}
                          onChange={(e) => setNewGirlGreeting(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          {lang === 'bn' ? 'অফলাইন বার্তা' : 'Offline Barta'}
                        </label>
                        <textarea
                          rows={2}
                          maxLength={FIELD_LIMITS.OFFLINE_REPLY_MAX}
                          value={newGirlOfflineReply}
                          onChange={(e) => setNewGirlOfflineReply(e.target.value)}
                          className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newGirlOnline}
                          onChange={(e) => setNewGirlOnline(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>{lang === 'bn' ? 'প্রথমে অনলাইন রাখুন' : 'Prothome Online Rakhun'}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newGirlAiEnabled}
                          onChange={(e) => setNewGirlAiEnabled(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>{lang === 'bn' ? 'AI অটো-রিপ্লাই চালু রাখুন' : 'AI Auto-Reply Chalu Rakhun'}</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={creatingGirl}
                        className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl cursor-pointer"
                      >
                        {creatingGirl
                          ? lang === 'bn'
                            ? 'তৈরি হচ্ছে...'
                            : 'Toiri hochhe...'
                          : lang === 'bn'
                            ? 'প্রোফাইল সংরক্ষণ করুন'
                            : 'Profile Save Korun'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Profiles Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {profilesList.map((profile) => {
                    const isEditing = editingGirlId === profile.id;
                    const connectedCount = analyticsSummary.threadCountsByProfile[profile.id] || 0;
                    const isSaving = savingGirlId === profile.id;

                    return (
                      <div
                        key={profile.id}
                        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={profile.avatarURL}
                              name={profile.name}
                              size="lg"
                              online={profile.isOnline}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-slate-900 truncate">
                                  {profile.name}
                                </h3>
                                <span
                                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                                    profile.isDefault
                                      ? 'bg-slate-100 text-slate-600'
                                      : 'bg-violet-50 text-violet-700'
                                  }`}
                                >
                                  {profile.isDefault
                                    ? lang === 'bn'
                                      ? 'ডিফল্ট'
                                      : 'Default'
                                    : lang === 'bn'
                                      ? 'কাস্টম'
                                      : 'Custom'}
                                </span>
                              </div>
                              <p className="text-xs text-rose-700/85 truncate mt-0.5">
                                {profile.tagline}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                                {profile.description}
                              </p>
                            </div>
                          </div>

                          <span className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-lg tabular-nums shrink-0">
                            {connectedCount} {lang === 'bn' ? 'জন চ্যাট' : 'jon chat'}
                          </span>
                        </div>

                        {/* Quick Online + AI Controls */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void updateGirlProfile(user, profile.id, {
                                isOnline: !profile.isOnline,
                              })
                            }
                            className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                              profile.isOnline
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                profile.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            <span>
                              {profile.isOnline
                                ? lang === 'bn'
                                  ? 'অনলাইন (চালু)'
                                  : 'Online (Chalu)'
                                : lang === 'bn'
                                  ? 'অফলাইন'
                                  : 'Offline'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void updateGirlProfile(user, profile.id, {
                                aiAutoReplyEnabled: !profile.aiAutoReplyEnabled,
                              })
                            }
                            className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
                              profile.aiAutoReplyEnabled
                                ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                                : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                            }`}
                          >
                            <Bot className="w-3.5 h-3.5" />
                            <span>
                              {profile.aiAutoReplyEnabled
                                ? lang === 'bn'
                                  ? 'AI অটো: চালু'
                                  : 'AI Auto: ON'
                                : lang === 'bn'
                                  ? 'AI অটো: বন্ধ'
                                  : 'AI Auto: OFF'}
                            </span>
                          </button>
                        </div>

                        {isEditing && (
                          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            <input
                              type="text"
                              value={editGirlDraft.name ?? profile.name}
                              onChange={(e) =>
                                setEditGirlDraft((p) => ({ ...p, name: e.target.value }))
                              }
                              placeholder={lang === 'bn' ? 'নাম' : 'Nam'}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <input
                              type="text"
                              value={editGirlDraft.tagline ?? profile.tagline}
                              onChange={(e) =>
                                setEditGirlDraft((p) => ({ ...p, tagline: e.target.value }))
                              }
                              placeholder={lang === 'bn' ? 'ট্যাগলাইন' : 'Tagline'}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <textarea
                              rows={2}
                              value={editGirlDraft.description ?? profile.description}
                              onChange={(e) =>
                                setEditGirlDraft((p) => ({ ...p, description: e.target.value }))
                              }
                              placeholder={lang === 'bn' ? 'জীবনগল্প ও বিবরণ' : 'Jibongolpo o Biboron'}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <textarea
                              rows={3}
                              maxLength={FIELD_LIMITS.GIRL_AI_PROMPT_MAX}
                              value={editGirlDraft.aiCustomPrompt ?? profile.aiCustomPrompt ?? ''}
                              onChange={(e) =>
                                setEditGirlDraft((p) => ({
                                  ...p,
                                  aiCustomPrompt: e.target.value,
                                }))
                              }
                              placeholder={
                                lang === 'bn'
                                  ? 'AI ট্রেনিং নির্দেশনা (স্বভাব, গল্প ও কথা বলার নিয়ম)'
                                  : 'AI training nirdeshona (swobhab, golpo o kothar niyom)'
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <textarea
                              rows={2}
                              value={editGirlDraft.greetingMessage ?? profile.greetingMessage}
                              onChange={(e) =>
                                setEditGirlDraft((p) => ({
                                  ...p,
                                  greetingMessage: e.target.value,
                                }))
                              }
                              placeholder={lang === 'bn' ? 'প্রথম ওয়েলকাম মেসেজ' : 'Welcome message'}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleSaveEditedGirl(profile.id)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                              >
                                {isSaving ? '...' : lang === 'bn' ? 'সেভ করুন' : 'Save Korun'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingGirlId(null);
                                  setEditGirlDraft({});
                                }}
                                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
                              >
                                {lang === 'bn' ? 'বাতিল' : 'Batil'}
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGirlId(isEditing ? null : profile.id);
                                setEditGirlDraft({
                                  name: profile.name,
                                  tagline: profile.tagline,
                                  description: profile.description,
                                  aiCustomPrompt: profile.aiCustomPrompt ?? '',
                                  greetingMessage: profile.greetingMessage,
                                  offlineAutoReply: profile.offlineAutoReply,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{lang === 'bn' ? 'সম্পাদনা' : 'Edit'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setTrainProfileId(profile.id);
                                setSection('ai_training');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg cursor-pointer"
                            >
                              <BrainCircuit className="w-3.5 h-3.5" />
                              <span>{lang === 'bn' ? 'AI ট্রেনিং' : 'AI Train'}</span>
                            </button>

                            {!profile.isDefault &&
                              (confirmDeleteGirlId === profile.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await deleteCustomGirlProfile(profile.id);
                                      setConfirmDeleteGirlId(null);
                                    }}
                                    className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                                  >
                                    {lang === 'bn' ? 'নিশ্চিত মুছুন' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteGirlId(null)}
                                    className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
                                  >
                                    {lang === 'bn' ? 'না' : 'Na'}
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteGirlId(profile.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{lang === 'bn' ? 'মুছুন' : 'Muchun'}</span>
                                </button>
                              ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setProfileFilterId(profile.id);
                              setSection('inbox');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                          >
                            <Inbox className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'ইনবক্স দেখুন' : 'Inbox Dekhun'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2B: DEDICATED AI TRAINING STUDIO */}
          {section === 'ai_training' && (
            <div className="flex-1 overflow-y-auto p-4 lg:p-6">
              <div className="max-w-7xl mx-auto space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                      <BrainCircuit className="w-5 h-5 text-rose-600 shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? 'AI ট্রেনিং ও পারসোনা কন্ট্রোল সেন্টার'
                          : 'AI Training o Persona Control'}
                      </span>
                    </h1>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      {lang === 'bn'
                        ? 'এখানে আপনি আপনার সব কথা AI-কে শেখাতে পারবেন — মাস্টার নির্দেশনা সব প্রোফাইলে কাজ করবে এবং নিচে প্রতিটি মেয়ের আলাদা পরিচয়, জীবনগল্প ও কথা বলার ধরন ট্রেনিং দিতে পারবেন।'
                        : 'Ekhane master AI niyom o proti meyer alada porichoy, jibongolpo o kothar style train korte parben.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('profiles')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সব প্রোফাইল দেখুন' : 'Sob Profile Dekhun'}</span>
                  </button>
                </div>

                {/* Live AI Server Status & Interactive Simulator */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-blue-600" />
                        <span>
                          {lang === 'bn'
                            ? 'লাইভ AI ট্রেনিং টেস্ট (রিপ্লাই পরীক্ষা করুন)'
                            : 'Live AI Training Test Simulator'}
                        </span>
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {aiServerStatus === 'ready'
                          ? lang === 'bn'
                            ? 'AI সার্ভার সক্রিয় আছে — যেকোনো মেয়ের নাম সিলেক্ট করে পরীক্ষা করুন সে কেমন উত্তর দেয়।'
                            : 'AI server active — profile select kore check korun kemon uttor dey.'
                          : aiServerStatus === 'missing_key'
                            ? lang === 'bn'
                              ? 'সার্ভারে GEMINI_API_KEY সেট করা নেই — Cloudflare/Hosting Environment Variables-এ কী যোগ করুন।'
                              : 'Server-e GEMINI_API_KEY set kora nei.'
                            : aiServerStatus === 'checking'
                              ? lang === 'bn'
                                ? 'সার্ভার যাচাই হচ্ছে...'
                                : 'Server check hochhe...'
                              : lang === 'bn'
                                ? 'লাইভ সার্ভার পাওয়া যায়নি — আপডেট করা কোড tumpa.online-এ deploy করুন।'
                                : 'Live server pawa jayni — notun code tumpa.online-e deploy korun.'}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-full ${
                        aiServerStatus === 'ready'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {aiServerStatus === 'ready'
                        ? lang === 'bn'
                          ? 'AI চালু আছে'
                          : 'AI Chalu'
                        : lang === 'bn'
                          ? 'চেক দরকার'
                          : 'Check Dorkar'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={trainProfileId}
                      onChange={(e) => setTrainProfileId(e.target.value)}
                      className="sm:w-48 px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {profilesList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={testPromptInput}
                      onChange={(e) => setTestPromptInput(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'ক্লায়েন্ট হিসেবে কোনো মেসেজ লিখে পরীক্ষা করুন...'
                          : 'Client hishebe kichu likhe test korun...'
                      }
                      className="flex-1 px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleTestLiveAiReply(true)}
                      disabled={testingAiLive}
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl cursor-pointer shrink-0"
                    >
                      {testingAiLive
                        ? lang === 'bn'
                          ? 'উত্তর তৈরি হচ্ছে...'
                          : 'Test hochhe...'
                        : lang === 'bn'
                          ? 'উত্তর পরীক্ষা করুন'
                          : 'Reply Test Korun'}
                    </button>
                  </div>

                  {aiLiveTestResult && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 text-xs border ${
                        aiLiveTestResult.ok
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      {aiLiveTestResult.message}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left: Master Global AI Rules */}
                  <form
                    onSubmit={handleSaveSettings}
                    className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4 h-fit"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          {lang === 'bn'
                            ? 'মাস্টার AI ট্রেনিং (সবার জন্য মূল নিয়ম)'
                            : 'Master AI Training (Sobar Jonno)'}
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {lang === 'bn'
                            ? 'এখানে যা লিখবেন সব মেয়ের আইডিতেই অটো-রিপ্লাই দেওয়ার সময় তা কঠোরভাবে মেনে চলবে।'
                            : 'Ekhane ja likhben sob meyer ID-tei AI ta mene cholbe.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            aiPersonaNotes: DEFAULT_AI_PERSONA_NOTES,
                          }))
                        }
                        className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer shrink-0"
                      >
                        {lang === 'bn' ? 'ডিফল্ট' : 'Default'}
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-600">
                        {lang === 'bn'
                          ? 'দ্রুত নিয়ম যোগ করতে ট্যাপ করুন:'
                          : 'Chotpot niyom jog korte tap korun:'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {AI_QUICK_TRAINING_RULES.map((rule) => (
                          <button
                            key={rule}
                            type="button"
                            onClick={() =>
                              setSettingsForm((prev) => {
                                const current = (prev.aiPersonaNotes || '').trim();
                                if (current.includes(rule)) return prev;
                                const next = current ? `${current}\n- ${rule}` : `- ${rule}`;
                                return {
                                  ...prev,
                                  aiPersonaNotes: next.slice(
                                    0,
                                    FIELD_LIMITS.AI_PERSONA_NOTES_MAX,
                                  ),
                                };
                              })
                            }
                            className="px-2.5 py-1 text-[11px] font-medium bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200/80 rounded-lg text-left cursor-pointer"
                          >
                            + {rule}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          {lang === 'bn'
                            ? 'আপনার শেখানো নির্দেশনা'
                            : 'Apnar Shekhano Nirdeshona'}
                        </label>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {(settingsForm.aiPersonaNotes ?? DEFAULT_AI_PERSONA_NOTES).length}/
                          {FIELD_LIMITS.AI_PERSONA_NOTES_MAX}
                        </span>
                      </div>
                      <textarea
                        rows={8}
                        maxLength={FIELD_LIMITS.AI_PERSONA_NOTES_MAX}
                        value={settingsForm.aiPersonaNotes ?? DEFAULT_AI_PERSONA_NOTES}
                        onChange={(e) =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            aiPersonaNotes: e.target.value,
                          }))
                        }
                        className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none leading-relaxed"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {lang === 'bn' ? 'অটো-রিপ্লাই মোড' : 'Auto-Reply Mode'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              value: 'always',
                              bn: 'সবসময় চালু',
                              banglish: 'Sobsomoy Chalu',
                            },
                            {
                              value: 'offline_only',
                              bn: 'শুধু অফলাইনে',
                              banglish: 'Shudhu Offline-e',
                            },
                          ] as Array<{ value: AiChatMode; bn: string; banglish: string }>
                        ).map((opt) => {
                          const activeMode: AiChatMode =
                            settingsForm.aiMode === 'offline_only' ? 'offline_only' : 'always';
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setSettingsForm((prev) => ({
                                  ...prev,
                                  aiEnabled: true,
                                  aiMode: opt.value,
                                }))
                              }
                              className={`px-3 py-2 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                                activeMode === opt.value
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {lang === 'bn' ? opt.bn : opt.banglish}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {settingsSavedMsg && (
                      <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                        <Check className="w-4 h-4 shrink-0" />
                        <span>{settingsSavedMsg}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="w-full py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl cursor-pointer"
                    >
                      {savingSettings
                        ? lang === 'bn'
                          ? 'সংরক্ষণ হচ্ছে...'
                          : 'Save hochhe...'
                        : lang === 'bn'
                          ? 'মাস্টার AI ট্রেনিং সেভ করুন'
                          : 'Master AI Training Save Korun'}
                    </button>
                  </form>

                  {/* Right: Per-Girl Identity, Backstory & AI Behavior */}
                  <form
                    onSubmit={handleSaveTrainedGirl}
                    className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs space-y-4"
                  >
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {lang === 'bn'
                          ? 'প্রতিটি মেয়ের আলাদা পরিচয় ও ট্রেনিং'
                          : 'Proti Meyer Alada Porichoy o Training'}
                      </h2>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {lang === 'bn'
                          ? 'যেকোনো মেয়ের উপর ক্লিক করে তাঁর নিজের নাম, গল্প (কে সিঙ্গেল বা কার কি কষ্ট) ও কথা বলার ধরন ঠিক করে দিন।'
                          : 'Proti meyer nam, jibongolpo o kotha bolar dhoron ekhane alada bhabe set korun.'}
                      </p>
                    </div>

                    {/* Profile Picker Pills */}
                    <div className="flex flex-wrap gap-2 pb-2 border-b border-slate-100">
                      {profilesList.map((p) => {
                        const selected = selectedTrainProfile?.id === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setTrainProfileId(p.id)}
                            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777] text-white border-transparent'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <Avatar src={p.avatarURL} name={p.name} size="xs" online={p.isOnline} />
                            <span>{p.name}</span>
                          </button>
                        );
                      })}
                    </div>

                    {selectedTrainProfile && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {lang === 'bn'
                                ? `${selectedTrainProfile.name}-এর ট্যাগলাইন`
                                : `${selectedTrainProfile.name}-er Tagline`}
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={FIELD_LIMITS.TAGLINE_MAX}
                              value={trainTagline}
                              onChange={(e) => setTrainTagline(e.target.value)}
                              className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              {lang === 'bn'
                                ? 'প্রথম ওয়েলকাম মেসেজ'
                                : 'Prothom Welcome Message'}
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={FIELD_LIMITS.GREETING_MAX}
                              value={trainGreeting}
                              onChange={(e) => setTrainGreeting(e.target.value)}
                              className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn'
                              ? 'জীবনগল্প ও চারিত্রিক পরিচয় (কেন কথা বলে / সম্পর্ক স্ট্যাটাস)'
                              : 'Jibongolpo o Charitrik Porichoy'}
                          </label>
                          <textarea
                            rows={2}
                            maxLength={FIELD_LIMITS.GIRL_DESC_MAX}
                            value={trainDescription}
                            onChange={(e) => setTrainDescription(e.target.value)}
                            className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none leading-relaxed"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-xs font-semibold text-slate-700">
                              {lang === 'bn'
                                ? `${selectedTrainProfile.name}-এর বিশেষ AI ট্রেনিং নির্দেশনা`
                                : `${selectedTrainProfile.name}-er Bishesh AI Training Nirdeshona`}
                            </label>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {trainCustomPrompt.length}/{FIELD_LIMITS.GIRL_AI_PROMPT_MAX}
                            </span>
                          </div>
                          <textarea
                            rows={6}
                            maxLength={FIELD_LIMITS.GIRL_AI_PROMPT_MAX}
                            value={trainCustomPrompt}
                            onChange={(e) => setTrainCustomPrompt(e.target.value)}
                            placeholder={
                              lang === 'bn'
                                ? 'এই মেয়েটি কিভাবে কথা বলবে, নিজের নাম/পরিচয় কি বলবে, সিঙ্গেল নাকি পুরনো কষ্ট আছে—সব বিস্তারিত লিখুন...'
                                : 'Ei meye kibhabe kotha bolbe, nijer nam o porichoy ki bolbe ta likhun...'
                            }
                            className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none leading-relaxed"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            {lang === 'bn' ? 'অফলাইন বার্তা (যদি AI বন্ধ থাকে)' : 'Offline Barta'}
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.OFFLINE_REPLY_MAX}
                            value={trainOfflineReply}
                            onChange={(e) => setTrainOfflineReply(e.target.value)}
                            className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                          />
                        </div>

                        {trainFeedback && (
                          <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                            <Check className="w-4 h-4 shrink-0" />
                            <span>{trainFeedback}</span>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={savingTrainProfile}
                          className={`px-5 py-2.5 text-xs font-semibold text-white rounded-xl cursor-pointer disabled:opacity-50 ${
                            romanticMode
                              ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777] hover:opacity-95'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {savingTrainProfile
                            ? lang === 'bn'
                              ? 'সেভ হচ্ছে...'
                              : 'Save hochhe...'
                            : lang === 'bn'
                              ? `${selectedTrainProfile.name}-এর AI ট্রেনিং সেভ করুন`
                              : `${selectedTrainProfile.name}-er AI Training Save Korun`}
                        </button>
                      </>
                    )}
                  </form>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 3: MESSENGER ADMIN INBOX */}
          {section === 'inbox' && (
            <div className="flex-1 flex min-h-0 max-w-7xl w-full mx-auto bg-white lg:my-4 lg:rounded-2xl lg:border lg:border-slate-200 lg:shadow-sm overflow-hidden">
              {/* Left Thread Directory */}
              <aside
                className={`${
                  selectedThreadId ? 'hidden md:flex' : 'flex'
                } flex-col min-h-0 w-full md:w-84 lg:w-96 border-r border-slate-200 bg-white shrink-0`}
              >
                <div className="p-4 border-b border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h1 className="text-base font-bold text-slate-900">
                      {lang === 'bn' ? 'সকল ইউজার চ্যাট' : 'Sokol User Chat'}
                    </h1>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {filteredThreads.length} {lang === 'bn' ? 'টি' : 'ti'}
                    </span>
                  </div>

                  {/* Girl Profile Filter Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => setProfileFilterId('all')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                        profileFilterId === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {lang === 'bn' ? 'সব আইডি' : 'Sob ID'}
                    </button>
                    {profilesList.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setProfileFilterId(p.id)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                          profileFilterId === p.id
                            ? romanticMode
                              ? 'bg-[#E11D48] text-white'
                              : 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'নাম, মোবাইল, ঠিকানা বা মেসেজ খুঁজুন...'
                          : 'Nam, phone, thikana ba message khujun...'
                      }
                      className="w-full min-h-[42px] pl-9 pr-3 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['all', 'unread', 'resolved'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setInboxFilter(tab)}
                        className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          inboxFilter === tab
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab === 'all'
                          ? lang === 'bn'
                            ? 'সব'
                            : 'Sob'
                          : tab === 'unread'
                            ? lang === 'bn'
                              ? `অপঠিত (${totalUnreadCount})`
                              : `Opothito (${totalUnreadCount})`
                            : lang === 'bn'
                              ? 'সমাধান'
                              : 'Somadhan'}
                      </button>
                    ))}
                  </div>
                </div>

            {/* Thread List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loadingThreads ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {lang === 'bn' ? 'কনভার্সেশন লোড হচ্ছে...' : 'Conversation load hochhe...'}
                </div>
              ) : filteredThreads.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700">
                    {lang === 'bn' ? 'কোনো চ্যাট পাওয়া যায়নি' : 'Kono chat pawa jayni'}
                  </p>
                  <p className="text-xs text-slate-500">
                    {lang === 'bn'
                      ? 'কোনো ক্লায়েন্ট লগইন করে মেসেজ পাঠালে এখানে সাথে সাথে দেখা যাবে।'
                      : 'Kono client login kore message pathale ekhane sathe sathe dekha jabe.'}
                  </p>
                </div>
              ) : (
                <>
                  {filteredThreads.map((t) => {
                    const isSelected = t.id === selectedThreadId;
                    const isUnread = t.unreadByAdmin > 0;
                    const isConfirmingThreadDelete = confirmDeleteThreadId === t.id;
                    const threadPid = getProfileIdFromThread(t);
                    const threadProfileName = profilesById[threadPid]?.name || threadPid;
                    const threadCycles = linkStatesMap[t.clientId]?.cycleCount ?? 0;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center gap-2 px-3.5 py-2.5 mx-2 my-1 rounded-2xl transition-colors ${
                          isSelected
                            ? romanticMode
                              ? 'bg-[#FDF2F5]'
                              : 'bg-[#EBF5FF]'
                            : 'hover:bg-[#F2F3F5]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectThread(t)}
                          className="flex-1 flex items-center gap-3 min-w-0 text-left cursor-pointer"
                        >
                          <Avatar src={t.clientPhotoURL} name={t.clientName} size="md" online={isUnread} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <p
                                className={`text-sm truncate ${
                                  isUnread
                                    ? 'font-bold text-slate-900'
                                    : 'font-semibold text-slate-800'
                                }`}
                              >
                                {t.clientName}
                              </p>
                              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                {formatRelativeTime(t.lastMessageAt, lang)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-rose-50 text-rose-700 truncate max-w-[140px]">
                                {threadProfileName}
                              </span>
                              {threadCycles > 0 && (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-50 text-blue-700 tabular-nums">
                                  {lang === 'bn' ? `অ্যাড: ${threadCycles}` : `Ad: ${threadCycles}`}
                                </span>
                              )}
                            </div>
                            {(t.clientPhone || t.clientAddress) && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {[t.clientPhone, t.clientAddress].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <p
                                className={`text-xs truncate ${
                                  isUnread ? 'font-medium text-slate-900' : 'text-slate-500'
                                }`}
                              >
                                {t.lastMessageText
                                  ? `${t.lastMessageSender === 'admin' ? (lang === 'bn' ? 'আপনি: ' : 'Apni: ') : ''}${t.lastMessageText}`
                                  : lang === 'bn'
                                    ? 'নতুন ইউজার যুক্ত হয়েছে'
                                    : 'Notun user jukto hoyeche'}
                              </p>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {t.lastMessageSender === 'admin' &&
                                  (t.unreadByClient === 0 ? (
                                    <span
                                      title={
                                        lang === 'bn' ? 'ক্লায়েন্ট দেখেছেন' : 'Client dekhechen'
                                      }
                                      className="inline-flex items-center text-blue-600"
                                    >
                                      <CheckCheck className="w-3.5 h-3.5" />
                                    </span>
                                  ) : (
                                    <span
                                      title={
                                        lang === 'bn'
                                          ? 'পাঠানো হয়েছে (এখনো দেখেননি)'
                                          : 'Pathano hoyeche (ekhono dekhenni)'
                                      }
                                      className="inline-flex items-center text-slate-400"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </span>
                                  ))}
                                {isUnread && (
                                  <span className="text-[11px] font-bold text-blue-600 tabular-nums">
                                    {t.unreadByAdmin}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>

                        {isConfirmingThreadDelete ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={deletingThreadId === t.id}
                              onClick={() => void handleDeleteThread(t.id)}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              {deletingThreadId === t.id
                                ? '...'
                                : lang === 'bn'
                                  ? 'মুছুন'
                                  : 'Muchun'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteThreadId(null)}
                              className="px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 rounded-md cursor-pointer"
                            >
                              {lang === 'bn' ? 'না' : 'Na'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteThreadId(t.id)}
                            aria-label={
                              lang === 'bn'
                                ? `${t.clientName}-এর চ্যাট মুছুন`
                                : `${t.clientName}-er chat muchun`
                            }
                            title={lang === 'bn' ? 'পুরো চ্যাট মুছুন' : 'Puro chat muchun'}
                            className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {hasMoreThreads && (
                    <div className="p-3">
                      <button
                        type="button"
                        onClick={() => setThreadLimit((prev) => prev + 50)}
                        className="w-full py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                      >
                        {lang === 'bn' ? 'আরও ৫০টি চ্যাট লোড করুন' : 'Aro 50ti chat load korun'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>

          {/* Right 1-to-1 Chat Panel */}
          <section
            className={`${
              selectedThreadId ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-w-0 min-h-0 bg-white`}
          >
            {!selectedThread ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-3">
                  <Inbox className="w-6 h-6" />
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  {lang === 'bn'
                    ? 'কথা বলতে বাম দিক থেকে একজন ইউজার নির্বাচন করুন'
                    : 'Kotha bolte bam dik theke ekjon user select korun'}
                </h2>
                <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
                  {lang === 'bn'
                    ? 'আপনি প্রতিটি ইউজারের সাথে টেক্সট, ছবি, নারী কণ্ঠে ভয়েস এবং ভিডিও শেয়ার করতে পারবেন অথবা সবার জন্য মেসেজ ট্যাব থেকে একসাথে সবাইকে বার্তা পাঠাতে পারবেন।'
                    : 'Apni proti user-er sathe text, chobi, nari konthe voice ebong video pathate parben ba Broadcast tab theke sobaike ekshathe barta pathate parben.'}
                </p>
              </div>
            ) : (
              <>
                {/* Selected Client Header */}
                <div
                  className={`px-2.5 sm:px-6 py-2.5 sm:py-3.5 border-b flex items-center justify-between gap-2 sm:gap-4 shrink-0 ${
                    romanticMode ? 'border-rose-100' : 'border-slate-200'
                  }`}
                >
                  <div className="flex-1 flex items-center gap-2 sm:gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setSelectedThreadId(null)}
                      aria-label="Back to thread list"
                      className="md:hidden min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <Avatar
                      src={selectedThread.clientPhotoURL}
                      name={selectedThread.clientName}
                      size="md"
                    />
                    <div className="flex-1 min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 truncate">
                        {selectedThread.clientName}
                      </h2>
                      <p className="text-[11px] sm:text-xs text-slate-500 truncate flex items-center gap-1.5">
                        <span className="truncate">
                          {formatClientContactLabel({
                            email: selectedThread.clientEmail,
                            phone: selectedThread.clientPhone,
                            address: selectedThread.clientAddress,
                          })}{' '}
                          ·{' '}
                          {selectedThread.status === 'resolved'
                            ? lang === 'bn'
                              ? 'সমাধানকৃত'
                              : 'Somadhankrito'
                            : lang === 'bn'
                              ? 'চলমান'
                              : 'Choloman'}
                        </span>
                        {selectedThreadPushReady !== null && (
                          <span
                            className={`hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                              selectedThreadPushReady
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {selectedThreadPushReady ? (
                              <>
                                <Bell className="w-2.5 h-2.5" />
                                {lang === 'bn' ? 'ফোনে পুশ চালু' : 'Push Chalu'}
                              </>
                            ) : (
                              <>
                                <BellOff className="w-2.5 h-2.5" />
                                {lang === 'bn' ? 'ফোনে পুশ বন্ধ' : 'Push Bondho'}
                              </>
                            )}
                          </span>
                        )}
                        {selectedThread.lastMessageSender === 'admin' && (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                              selectedThread.unreadByClient === 0
                                ? romanticMode
                                  ? 'bg-rose-50 text-[#BE123C]'
                                  : 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {selectedThread.unreadByClient === 0 ? (
                              <>
                                <CheckCheck className="w-2.5 h-2.5" />
                                {lang === 'bn' ? 'দেখেছেন' : 'Dekhechen'}
                              </>
                            ) : (
                              <>
                                <Check className="w-2.5 h-2.5" />
                                {lang === 'bn' ? 'পাঠানো হয়েছে' : 'Pathano'}
                              </>
                            )}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                    {/* Unified Pics & Videos Section Toggle */}
                    <button
                      type="button"
                      onClick={() =>
                        setChatViewMode((prev) => (prev === 'chat' ? 'media' : 'chat'))
                      }
                      className={`inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] p-1.5 sm:px-3 sm:py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        chatViewMode === 'media'
                          ? romanticMode
                            ? 'bg-[#E11D48] text-white'
                            : 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {lang === 'bn'
                          ? `ছবি ও ভিডিও (${selectedMediaCount})`
                          : `Chobi o Video (${selectedMediaCount})`}
                      </span>
                    </button>

                    {/* Locked Video Call Indicator */}
                    <button
                      type="button"
                      onClick={() => setVideoCallNotice((prev) => !prev)}
                      title={
                        lang === 'bn'
                          ? 'ভিডিও কল (লক / বন্ধ রাখা)'
                          : 'Video Call (Lock / Bondho)'
                      }
                      className="inline-flex items-center justify-center gap-1 min-w-[36px] min-h-[36px] p-1.5 sm:px-3 sm:py-1.5 text-xs font-medium text-slate-500 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5 text-slate-400" />
                      <Lock className="w-3 h-3 text-slate-500" />
                      <span className="hidden lg:inline">
                        {lang === 'bn' ? 'ভিডিও কল (লক)' : 'Video Call (Lock)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleThreadStatus()}
                      className={`inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] p-1.5 sm:px-3 sm:py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedThread.status === 'resolved'
                          ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      {selectedThread.status === 'resolved' ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">
                            {lang === 'bn' ? 'পুনরায় খুলুন' : 'Abar Khulun'}
                          </span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">
                            {lang === 'bn' ? 'সমাধান' : 'Somadhan'}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeleteThreadId((prev) =>
                          prev === selectedThread.id ? null : selectedThread.id,
                        )
                      }
                      title={lang === 'bn' ? 'পুরো চ্যাট মুছুন' : 'Puro Chat Muchun'}
                      aria-label={lang === 'bn' ? 'পুরো চ্যাট মুছুন' : 'Puro Chat Muchun'}
                      className="inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] p-1.5 sm:px-3 sm:py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {lang === 'bn' ? 'চ্যাট মুছুন' : 'Muchun'}
                      </span>
                    </button>
                  </div>
                </div>

                {confirmDeleteThreadId === selectedThread.id && (
                  <div className="px-4 sm:px-6 py-2.5 bg-red-50 border-b border-red-200 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900 shrink-0">
                    <span className="font-medium">
                      {lang === 'bn'
                        ? `${selectedThread.clientName}-এর সব মেসেজ ও চ্যাট স্থায়ীভাবে মুছে ফেলবেন?`
                        : `${selectedThread.clientName}-er sob message o chat sthayibhabe muche felben?`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={deletingThreadId === selectedThread.id}
                        onClick={() => void handleDeleteThread(selectedThread.id)}
                        className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {deletingThreadId === selectedThread.id
                          ? lang === 'bn'
                            ? 'মুছা হচ্ছে...'
                            : 'Mucha hochhe...'
                          : lang === 'bn'
                            ? 'হ্যাঁ, সব মুছুন'
                            : 'Hya, Sob Muchun'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteThreadId(null)}
                        className="px-3 py-1.5 bg-white border border-red-200 text-slate-700 hover:bg-slate-50 font-medium rounded-lg cursor-pointer"
                      >
                        {lang === 'bn' ? 'বাতিল' : 'Batil'}
                      </button>
                    </div>
                  </div>
                )}

                {pushDeliveryNotice && (
                  <div className="px-4 sm:px-6 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
                    <span className="flex items-center gap-2 min-w-0">
                      <BellOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{pushDeliveryNotice}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPushDeliveryNotice(null)}
                      className="text-amber-700 hover:text-amber-950 font-medium shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Inline Per-User Link Review & First-Link Control Strip */}
                {linksConfig.enabled && (() => {
                  const st = linkStatesMap[selectedThread.clientId] ?? null;
                  const countInCycle = st?.messagesSinceLink ?? 0;
                  const cycles = st?.cycleCount ?? 0;
                  const nextUrl = resolveActiveLinkForUser({
                    userId: selectedThread.clientId,
                    links: linksConfig.links,
                    assignedFirstLink: st?.assignedFirstLink,
                    cycleCount: cycles,
                  });
                  return (
                    <div className="px-3 sm:px-6 py-1.5 sm:py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 text-[11px] sm:text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-slate-600 min-w-0">
                        <Link2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="font-medium text-slate-800 tabular-nums">
                          {lang === 'bn'
                            ? `লিংক কাউন্টার: ${countInCycle}/${linksConfig.messagesBeforeLink}`
                            : `Link Counter: ${countInCycle}/${linksConfig.messagesBeforeLink}`}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="truncate max-w-[240px] text-slate-600">
                          {lang === 'bn' ? 'পরবর্তী লিংক: ' : 'Poroborti: '}
                          <span className="font-mono text-slate-800">
                            {nextUrl ? formatShortLinkLabel(nextUrl) : '—'}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          aria-label={
                            lang === 'bn'
                              ? 'এই আইডিতে কোন লিংক প্রথমে যাবে'
                              : 'Ei ID-te kon link prothome jabe'
                          }
                          disabled={assigningUserId === selectedThread.clientId}
                          value={st?.assignedFirstLink ?? ''}
                          onChange={(e) =>
                            void handleAssignUserFirstLink(
                              selectedThread.clientId,
                              e.target.value,
                            )
                          }
                          className="px-2 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:border-blue-500 focus:outline-none max-w-[220px] cursor-pointer"
                        >
                          <option value="">
                            {lang === 'bn'
                              ? 'অটো রোটেট (সব লিংক)'
                              : 'Auto Rotate (Sob Link)'}
                          </option>
                          {linksConfig.links.map((lnk, idx) => (
                            <option key={lnk} value={lnk}>
                              #{idx + 1} · {formatShortLinkLabel(lnk)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setSection('ads')}
                          className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap cursor-pointer"
                        >
                          {lang === 'bn' ? 'সব রিভিউ' : 'Sob Dekhun'}
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {videoCallNotice && (
                  <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs text-slate-700">
                    <span className="flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? 'ভিডিও কল অপশনটি বর্তমানে লক/বন্ধ অবস্থায় রয়েছে। নিচ থেকে ছবি, ভিডিও ক্লিপ বা নারী কণ্ঠে ভয়েস মেসেজ পাঠাতে পারবেন।'
                          : 'Video call option bortomane lock/bondho ache. Niche theke chobi, video ba nari konthe voice pathate parben.'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setVideoCallNotice(false)}
                      className="text-slate-500 hover:text-slate-800 font-medium cursor-pointer shrink-0"
                    >
                      {lang === 'bn' ? 'বন্ধ করুন' : 'Bondho Korun'}
                    </button>
                  </div>
                )}

                {chatViewMode === 'media' ? (
                  <MediaGalleryPanel
                    messages={messages}
                    lang={lang}
                    onClose={() => setChatViewMode('chat')}
                    onDeleteMessage={handleDeleteMessage}
                  />
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-3 bg-white">
                    <div className="flex justify-center">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F0F2F5] text-[11px] text-[#65676B]">
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>
                          {lang === 'bn'
                            ? '৬০ মিনিট পর পুরনো মেসেজ স্বয়ংক্রিয়ভাবে মুছে যায় (সর্বশেষ ৪টি থাকে)'
                            : '60 min por purono message auto muche jay (shesh 4ti thake)'}
                        </span>
                      </div>
                    </div>

                    {hasMoreMessages && (
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setMsgLimit((prev) => prev + 60)}
                          className="px-4 py-1.5 text-xs font-medium text-[#050505] bg-[#F0F2F5] hover:bg-[#E4E6EB] rounded-full cursor-pointer"
                        >
                          {lang === 'bn' ? 'আগের মেসেজ লোড করুন' : 'Ager message load korun'}
                        </button>
                      </div>
                    )}

                    {loadingMessages ? (
                      <div className="py-12 text-center text-xs text-[#65676B]">
                        {lang === 'bn' ? 'মেসেজ লোড হচ্ছে...' : 'Message load hochhe...'}
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[#65676B]">
                        {lang === 'bn'
                          ? 'এই ইউজারের সাথে এখনো কোনো মেসেজ আদান-প্রদান হয়নি। নিচে লিখে বা ছবি/ভিডিও/অডিও দিয়ে কথোপকথন শুরু করুন।'
                          : 'Ei user-er sathe ekhono kono message hoyni. Niche likhe ba chobi/video pathiye kotha shuru korun.'}
                      </div>
                    ) : (
                      messages.map((m) => {
                        const isAdminOrSystem =
                          m.senderRole === 'admin' || m.senderRole === 'system';
                        const isConfirmingDelete = confirmDeleteMsgId === m.id;
                        const isDeletingThis = deletingMsgId === m.id;

                        const replyButton = (
                          <button
                            type="button"
                            onClick={() => handleSelectAdminReply(m)}
                            aria-label={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                            title={lang === 'bn' ? 'রিপ্লাই করুন' : 'Reply korun'}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] text-[#65676B] hover:text-[#0084FF] hover:bg-[#EBF5FF] rounded transition-colors cursor-pointer"
                          >
                            <Reply className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'রিপ্লাই' : 'Reply'}</span>
                          </button>
                        );

                        const deleteControls = isConfirmingDelete ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isDeletingThis}
                              onClick={() => void handleDeleteMessage(m)}
                              className="px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer disabled:opacity-50"
                            >
                              {isDeletingThis
                                ? '...'
                                : lang === 'bn'
                                  ? 'মুছুন'
                                  : 'Muchun'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMsgId(null)}
                              className="px-1.5 py-0.5 text-[11px] font-medium text-[#65676B] hover:text-[#050505] cursor-pointer"
                            >
                              {lang === 'bn' ? 'বাতিল' : 'Batil'}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMsgId(m.id)}
                            aria-label={lang === 'bn' ? 'মেসেজ মুছুন' : 'Message muchun'}
                            title={lang === 'bn' ? 'মেসেজ মুছুন' : 'Message muchun'}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] text-[#65676B] hover:text-red-600 hover:bg-red-50 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{lang === 'bn' ? 'মুছুন' : 'Muchun'}</span>
                          </button>
                        );

                        if (isAdminOrSystem) {
                          const isLastSeenByClient =
                            m.senderRole === 'admin' && lastSeenAdminMsgId === m.id;
                          const isLastSentPending =
                            m.senderRole === 'admin' &&
                            lastAdminMsgId === m.id &&
                            lastAdminMsgId !== lastSeenAdminMsgId;

                          return (
                            <SwipeableMessageRow
                              key={m.id}
                              messageId={m.id}
                              isOwn={true}
                              isHighlighted={highlightedMsgId === m.id}
                              onSwipeReply={() => handleSelectAdminReply(m)}
                            >
                              <div className="flex justify-end">
                                <div className="max-w-[82%] sm:max-w-lg space-y-1 flex flex-col items-end">
                                  <div
                                    className={`px-3.5 py-2.5 rounded-[20px] rounded-br-[6px] ${
                                      m.senderRole === 'system'
                                        ? romanticMode
                                          ? 'bg-[#FDF2F5] text-[#2D161E]'
                                          : 'bg-[#E4E6EB] text-[#050505]'
                                        : romanticMode
                                          ? 'bg-gradient-to-br from-[#E11D48] via-[#DB2777] to-[#7C3AED] text-white'
                                          : 'bg-gradient-to-br from-[#0084FF] via-[#4F46E5] to-[#7C3AED] text-white'
                                    }`}
                                  >
                                    <MediaMessageContent
                                      message={m}
                                      isOwn={m.senderRole === 'admin'}
                                      lang={lang}
                                      onJumpToMessage={handleJumpToMessage}
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center justify-end gap-2 px-1">
                                    {replyButton}
                                    {deleteControls}
                                    <span className="text-[11px] text-[#8A8D91] tabular-nums">
                                      {m.senderRole === 'system'
                                        ? `${lang === 'bn' ? 'অটো মেসেজ' : 'Auto Message'} · `
                                        : ''}
                                      {formatMessageTime(m.createdAt, lang)}
                                    </span>
                                  </div>
                                  {isLastSeenByClient && (
                                    <div
                                      className={`flex items-center gap-1.5 px-1 text-[11px] font-medium ${
                                        romanticMode ? 'text-[#E11D48]' : 'text-[#0084FF]'
                                      }`}
                                    >
                                      <Avatar
                                        src={selectedThread.clientPhotoURL}
                                        name={selectedThread.clientName}
                                        size="xs"
                                      />
                                      <span>{lang === 'bn' ? 'দেখেছেন' : 'Dekhechen'}</span>
                                    </div>
                                  )}
                                  {isLastSentPending && (
                                    <div className="flex items-center gap-1 px-1 text-[11px] text-[#8A8D91]">
                                      <Check className="w-3 h-3 shrink-0" />
                                      <span>{lang === 'bn' ? 'পাঠানো হয়েছে' : 'Pathano'}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </SwipeableMessageRow>
                          );
                        }
                        return (
                          <SwipeableMessageRow
                            key={m.id}
                            messageId={m.id}
                            isOwn={false}
                            isHighlighted={highlightedMsgId === m.id}
                            onSwipeReply={() => handleSelectAdminReply(m)}
                          >
                            <div className="flex items-end gap-2 max-w-[85%] sm:max-w-lg">
                              <Avatar
                                src={selectedThread.clientPhotoURL}
                                name={selectedThread.clientName}
                                size="sm"
                              />
                              <div className="space-y-1">
                                <div
                                  className={`px-3.5 py-2.5 rounded-[20px] rounded-bl-[6px] ${
                                    romanticMode
                                      ? 'bg-[#FDF2F5] text-[#2D161E]'
                                      : 'bg-[#F0F2F5] text-[#050505]'
                                  }`}
                                >
                                  <MediaMessageContent
                                    message={m}
                                    isOwn={false}
                                    lang={lang}
                                    onJumpToMessage={handleJumpToMessage}
                                  />
                                </div>
                                <div className="flex flex-wrap items-center gap-2 px-1">
                                  <span className="text-[11px] text-[#8A8D91] tabular-nums">
                                    {formatMessageTime(m.createdAt, lang)}
                                  </span>
                                  {replyButton}
                                  {deleteControls}
                                </div>
                              </div>
                            </div>
                          </SwipeableMessageRow>
                        );
                      })
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                )}

                {/* Reply Composer (with Female Voice Mode ON by default!) */}
                <ChatComposer
                  user={user}
                  threadId={selectedThread.id}
                  lang={lang}
                  romanticMode={romanticMode}
                  enableFemaleVoiceOption={true}
                  replyingTo={replyingTo}
                  onCancelReply={() => setReplyingTo(null)}
                  placeholder={
                    lang === 'bn'
                      ? `${selectedThread.clientName}-কে মেসেজ লিখুন...`
                      : `${selectedThread.clientName}-ke message likhun...`
                  }
                  onSendPayload={handleSendAdminPayload}
                />
              </>
            )}
          </section>
        </div>
      )}

      {/* SECTION 2: BROADCAST STUDIO */}
      {section === 'broadcast' && (
        <div className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Compose Broadcast */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
              <div>
                <h1 className="text-lg font-bold text-slate-900">
                  {editingBroadcastId
                    ? lang === 'bn'
                      ? 'ব্রডকাস্ট বার্তা সম্পাদনা'
                      : 'Broadcast Barta Edit Korun'
                    : lang === 'bn'
                      ? 'সব ইউজারকে একসাথে মেসেজ পাঠান'
                      : 'Sob User-ke Ekshathe Message Pathan'}
                </h1>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {lang === 'bn'
                    ? 'এখানে পাঠানো বার্তা আপনার সাইটের সকল ১০,০০০ বা ১,০০,০০০+ ইউজারের মেসেঞ্জার চ্যাটে একসাথে রিয়েল-টাইমে পৌঁছে যাবে।'
                    : 'Ekhane pathano barta apnar site-er sob user-er chat-e ekshathe pouchhe jabe.'}
                </p>
              </div>

              <form onSubmit={handlePublishBroadcast} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {lang === 'bn' ? 'বার্তার ধরন' : 'Bartar Dhoron'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {CATEGORY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setBCategory(opt.value)}
                        className={`px-3 py-2 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                          bCategory === opt.value
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {lang === 'bn' ? opt.bn : opt.banglish}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="broadcast-title"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    {lang === 'bn' ? 'শিরোনাম (Title)' : 'Shironam (Title)'}
                  </label>
                  <input
                    id="broadcast-title"
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.BROADCAST_TITLE_MAX}
                    value={bTitle}
                    onChange={(e) => setBTitle(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'যেমন: আজকের বিশেষ আপডেট বা জরুরি নোটিশ'
                        : 'Jemon: Ajker bishesh update ba notice'
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="broadcast-body"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {lang === 'bn' ? 'মূল মেসেজ' : 'Mul Message'}
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {bText.length}/{FIELD_LIMITS.MESSAGE_TEXT_MAX}
                    </span>
                  </div>
                  <textarea
                    id="broadcast-body"
                    rows={5}
                    required
                    maxLength={FIELD_LIMITS.MESSAGE_TEXT_MAX}
                    value={bText}
                    onChange={(e) => setBText(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'সকল ইউজারকে যা জানাতে চান তা এখানে বিস্তারিত লিখুন...'
                        : 'Sokol user-ke ja janate chan ta ekhane likhun...'
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none resize-y"
                  />
                </div>

                {broadcastFeedback && (
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{broadcastFeedback}</span>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={!bTitle.trim() || !bText.trim() || sendingBroadcast}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                  >
                    <Megaphone className="w-4 h-4" />
                    <span>
                      {sendingBroadcast
                        ? lang === 'bn'
                          ? 'পাঠানো হচ্ছে...'
                          : 'Pathano hochhe...'
                        : editingBroadcastId
                          ? lang === 'bn'
                            ? 'আপডেট সংরক্ষণ করুন'
                            : 'Update Save Korun'
                          : lang === 'bn'
                            ? 'সকল ইউজারকে পাঠান'
                            : 'Sob User-ke Pathan'}
                    </span>
                  </button>

                  {editingBroadcastId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBroadcastId(null);
                        setBTitle('');
                        setBText('');
                      }}
                      className="px-4 py-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      {lang === 'bn' ? 'বাতিল' : 'Batil'}
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Broadcast History */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-slate-900">
                  {lang === 'bn' ? 'পাঠানো ব্রডকাস্ট তালিকা' : 'Pathano Broadcast Talika'}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">{broadcasts.length}</span>
              </div>

              {broadcasts.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  {lang === 'bn'
                    ? 'এখনো কোনো ব্রডকাস্ট পাঠানো হয়নি।'
                    : 'Ekhono kono broadcast pathano hoyni.'}
                </div>
              ) : (
                <div className="space-y-3 overflow-y-auto max-h-[540px] pr-1">
                  {broadcasts.map((b) => (
                    <div
                      key={b.id}
                      className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-medium text-blue-700">
                          {CATEGORY_OPTIONS.find((c) => c.value === b.category)?.[lang] ??
                            b.category}
                        </span>
                        <span className="tabular-nums">
                          {formatRelativeTime(b.createdAt, lang)}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{b.title}</h3>
                      <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">
                        {b.text}
                      </p>

                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => handleStartEditBroadcast(b)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-600 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'সম্পাদনা' : 'Edit'}</span>
                        </button>

                        {confirmDeleteId === b.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await removeBroadcast(b.id);
                                setConfirmDeleteId(null);
                              }}
                              className="text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                            >
                              {lang === 'bn' ? 'মুছে ফেলুন নিশ্চিত?' : 'Muche felben nishchit?'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs text-slate-500 cursor-pointer"
                            >
                              {lang === 'bn' ? 'না' : 'Na'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(b.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'মুছুন' : 'Muchun'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: ADS ANALYTICS, ROTATING LINKS & PER-USER LINK REVIEW */}
      {section === 'ads' && (
        <div className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {/* Ads KPI Overview Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                <p className="text-xs text-slate-500">
                  {lang === 'bn' ? 'ব্যানার ইম্প্রেশন' : 'Banner Impression'}
                </p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {analyticsSummary.totalBanners}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                <p className="text-xs text-slate-500">
                  {lang === 'bn' ? 'টাইমড পপআপ ভিউ' : 'Timed Popup View'}
                </p>
                <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
                  {analyticsSummary.totalPopups}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                <p className="text-xs text-slate-500">
                  {lang === 'bn' ? 'অফার ও লিংক ক্লিক' : 'Offer o Link Click'}
                </p>
                <p className="text-2xl font-bold text-blue-700 tabular-nums mt-1">
                  {analyticsSummary.totalClicks}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
                <p className="text-xs text-slate-500">
                  {lang === 'bn' ? 'মোট ৫-মেসেজ সাইকেল' : 'Mot 5-Message Cycle'}
                </p>
                <p className="text-2xl font-bold text-rose-700 tabular-nums mt-1">
                  {analyticsSummary.totalCycles}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Link Pool & 5-Message Rule Configuration */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5 h-fit">
              <div>
                <h1 className="text-lg font-bold text-slate-900">
                  {lang === 'bn'
                    ? 'লিংক রোটেশন ও ৫-মেসেজ সেটিংস'
                    : 'Link Rotation o 5-Message Settings'}
                </h1>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {lang === 'bn'
                    ? 'প্রতি ইউজার ৫টি মেসেজ পাঠানোর পর Send বাটনের জায়গায় স্পষ্টভাবে এই লিংকগুলোর একটি ওপেন করার অপশন দেখাবে এবং প্রতিটি ইউজারের আইডিতে লিংকগুলো রোটেট করে চলবে।'
                    : 'Proti user 5ti message pathanor por Send button-er jaygay link open option dekhabey ebong proti ID-te link rotate korbe.'}
                </p>
              </div>

              <form onSubmit={handleSaveLinksPool} className="space-y-4">
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      {lang === 'bn'
                        ? '৫-মেসেজ পরপর লিংক অপশন চালু রাখুন'
                        : '5-Message Porpor Link Option Chalu Rakhun'}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {lang === 'bn'
                        ? 'চালু থাকলে ইউজাররা নির্দিষ্ট মেসেজ পরপর লিংক ওপেন বাটন দেখতে পাবে।'
                        : 'Chalu thakle user-ra nirdishto message porpor link open button dekhte pabe.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinksEnabledDraft((prev) => !prev)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer shrink-0 ${
                      linksEnabledDraft
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-200 text-slate-700 border-slate-300'
                    }`}
                  >
                    {linksEnabledDraft
                      ? lang === 'bn'
                        ? 'চালু (ON)'
                        : 'Chalu (ON)'
                      : lang === 'bn'
                        ? 'বন্ধ (OFF)'
                        : 'Bondho (OFF)'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="links-interval"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {lang === 'bn'
                        ? 'কতটি মেসেজ পর লিংক আসবে'
                        : 'Koto message por link ashbe'}
                    </label>
                    <input
                      id="links-interval"
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={linksIntervalDraft}
                      onChange={(e) =>
                        setLinksIntervalDraft(
                          Math.min(50, Math.max(1, Number(e.target.value) || 5)),
                        )
                      }
                      className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="links-min-stay"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      {lang === 'bn'
                        ? 'লিংকে সর্বনিম্ন থাকার সময় (সেকেন্ড)'
                        : 'Link-e thakar somoy (sec)'}
                    </label>
                    <input
                      id="links-min-stay"
                      type="number"
                      min={0}
                      max={120}
                      required
                      value={linksMinStayDraft}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setLinksMinStayDraft(
                          Number.isFinite(val) ? Math.min(120, Math.max(0, val)) : 20,
                        );
                      }}
                      className="w-full px-3.5 py-2 text-sm font-mono-tabular bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="links-pool-textarea"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      {lang === 'bn'
                        ? 'লিংক তালিকা (প্রতি লাইনে একটি https:// লিংক)'
                        : 'Link Talika (proti line-e ekti https:// link)'}
                    </label>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {
                        linksTextDraft
                          .split('\n')
                          .map((l) => l.trim())
                          .filter(isSafeHttpsLink).length
                      }
                      /20
                    </span>
                  </div>
                  <textarea
                    id="links-pool-textarea"
                    rows={9}
                    value={linksTextDraft}
                    onChange={(e) => setLinksTextDraft(e.target.value)}
                    placeholder="https://uplcm.com/4/..."
                    className="w-full px-3.5 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none leading-relaxed"
                  />
                </div>

                {linksError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                    {linksError}
                  </div>
                )}

                {linksFeedback && (
                  <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{linksFeedback}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingLinksConfig}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  <Link2 className="w-4 h-4" />
                  <span>
                    {savingLinksConfig
                      ? lang === 'bn'
                        ? 'সংরক্ষণ হচ্ছে...'
                        : 'Save hochhe...'
                      : lang === 'bn'
                        ? 'লিংক সেটিংস সংরক্ষণ করুন'
                        : 'Link Settings Save Korun'}
                  </span>
                </button>
              </form>
            </div>

            {/* Right: Per-User ID Review & Priority Link Assignment */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {lang === 'bn'
                      ? 'প্রতিটি ইউজার আইডি রিভিউ ও প্রথম লিংক নির্ধারণ'
                      : 'Proti User ID Review o Prothom Link Set'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'bn'
                      ? 'কোন ইউজার আইডিতে কোন লিংকটি প্রথমে যাবে তা এখান থেকে রিভিউ ও পরিবর্তন করুন। বাকিগুলো অটোমেটিক রোটেশনে চলবে।'
                      : 'Kon user ID-te kon link prothome jabe ta ekhan theke set korun.'}
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={linkReviewSearch}
                    onChange={(e) => setLinkReviewSearch(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'নাম, ইমেইল বা User ID খুঁজুন...'
                        : 'Nam, email ba User ID khujun...'
                    }
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {filteredReviewThreads.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  {lang === 'bn'
                    ? 'এখনো কোনো ইউজার আইডি পাওয়া যায়নি। কোনো ইউজার লগইন করলে এখানে দেখা যাবে।'
                    : 'Ekhono kono user ID pawa jayni. Login korle ekhane dekha jabe.'}
                </div>
              ) : (
                <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
                  {filteredReviewThreads.map((t) => {
                    const st = linkStatesMap[t.clientId] ?? null;
                    const countInCycle = st?.messagesSinceLink ?? 0;
                    const cycles = st?.cycleCount ?? 0;
                    const assignedFirst = st?.assignedFirstLink ?? '';
                    const activeNextUrl = resolveActiveLinkForUser({
                      userId: t.clientId,
                      links: linksConfig.links,
                      assignedFirstLink: assignedFirst,
                      cycleCount: cycles,
                    });
                    const isUpdating = assigningUserId === t.clientId;

                    return (
                      <div
                        key={t.clientId}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={t.clientPhotoURL}
                              name={t.clientName}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {t.clientName}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {formatClientContactLabel({
                                  email: t.clientEmail,
                                  phone: t.clientPhone,
                                  address: t.clientAddress,
                                })}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                ID: {t.clientId}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums shrink-0">
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold text-slate-800">
                              {countInCycle}/{linksConfig.messagesBeforeLink}{' '}
                              {lang === 'bn' ? 'মেসেজ' : 'msg'}
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 font-medium text-blue-700">
                              {lang === 'bn' ? `সাইকেল: ${cycles}` : `Cycle: ${cycles}`}
                            </span>
                            {(() => {
                              const uAds = analyticsSummary.perUserTotals[t.clientId];
                              if (!uAds) return null;
                              return (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-medium text-emerald-700">
                                  {lang === 'bn'
                                    ? `পপআপ: ${uAds.popups} · ক্লিক: ${uAds.clicks}`
                                    : `Popup: ${uAds.popups} · Click: ${uAds.clicks}`}
                                </span>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center pt-1 border-t border-slate-200/70">
                          <div className="sm:col-span-5 text-xs min-w-0">
                            <span className="block text-[11px] text-slate-500">
                              {lang === 'bn'
                                ? 'এই আইডিতে পরবর্তী/বর্তমান লিংক:'
                                : 'Ei ID-te poroborti link:'}
                            </span>
                            {activeNextUrl ? (
                              <a
                                href={activeNextUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-xs text-blue-700 hover:underline truncate max-w-full mt-0.5"
                              >
                                <span className="truncate">
                                  {formatShortLinkLabel(activeNextUrl)}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>

                          <div className="sm:col-span-5">
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              {lang === 'bn'
                                ? 'প্রথম লিংক সেট করুন:'
                                : 'Prothom Link Set Korun:'}
                            </label>
                            <select
                              disabled={isUpdating}
                              value={assignedFirst}
                              onChange={(e) =>
                                void handleAssignUserFirstLink(
                                  t.clientId,
                                  e.target.value,
                                  false,
                                )
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:border-blue-500 focus:outline-none cursor-pointer"
                            >
                              <option value="">
                                {lang === 'bn'
                                  ? 'অটো রোটেট (ID অনুযায়ী)'
                                  : 'Auto Rotate (ID Onujayi)'}
                              </option>
                              {linksConfig.links.map((lnk, idx) => (
                                <option key={lnk} value={lnk}>
                                  #{idx + 1} · {lnk}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-2 flex sm:justify-end pt-3 sm:pt-4">
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleAssignUserFirstLink(
                                  t.clientId,
                                  assignedFirst,
                                  true,
                                )
                              }
                              title={
                                lang === 'bn'
                                  ? 'কাউন্টার ও সাইকেল ০ থেকে রিসেট করুন'
                                  : 'Counter o cycle 0 theke reset korun'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: PAGE, AVATAR & AUTO-MESSAGE SETTINGS */}
      {section === 'settings' && (
        <div className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
              <div className="flex items-center gap-4">
                <Avatar src={settingsForm.adminAvatarURL} name={settingsForm.pageName} size="xl" />
                <div>
                  <h1 className="text-lg font-bold text-slate-900">
                    {lang === 'bn' ? 'পেজ, ছবি ও অটো-মেসেজ সেটিংস' : 'Page, Chobi o Auto-Message'}
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'bn'
                      ? 'প্রোফাইল ছবি, নতুন ইউজারের ওয়েলকাম মেসেজ এবং অফলাইন মেসেজ কাস্টমাইজ করুন।'
                      : 'Profile chobi, notun user welcome message ebong offline message customize korun.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = (manualPresetIdx + 1) % ROMANTIC_TUMPA_PRESETS.length;
                    setManualPresetIdx(nextIdx);
                    setSettingsForm((prev) =>
                      applyRomanticPreset(
                        {
                          ...DEFAULT_PAGE_SETTINGS,
                          adminAvatarURL:
                            prev.adminAvatarURL || DEFAULT_PAGE_SETTINGS.adminAvatarURL,
                          aiPersonaNotes:
                            prev.aiPersonaNotes || DEFAULT_AI_PERSONA_NOTES,
                        },
                        nextIdx,
                      ),
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl cursor-pointer shrink-0"
                >
                  <span>
                    {lang === 'bn'
                      ? `রোমান্টিক প্রিসেট বদলান (${manualPresetIdx + 1}/${ROMANTIC_TUMPA_PRESETS.length})`
                      : `Romantic Preset Bodlan (${manualPresetIdx + 1}/${ROMANTIC_TUMPA_PRESETS.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl cursor-pointer shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'প্রোফাইল ছবি বদলান' : 'Profile Chobi Bodlan'}</span>
                </button>
              </div>
            </div>

            {/* Romantic Mode + Auto Romantic Preset Rotation Controls */}
            <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xs font-bold text-[#2D161E]">
                    {lang === 'bn'
                      ? 'রোমান্টিক মোড ও অটো রোমান্টিক প্রিসেট'
                      : 'Romantic Mode o Auto Romantic Preset'}
                  </h2>
                  <p className="text-[11px] text-[#6D3B4B] mt-0.5">
                    {lang === 'bn'
                      ? `শুধু রোমান্টিক প্রিসেটগুলো স্বয়ংক্রিয়ভাবে পরিবর্তিত হবে — বর্তমান: ${
                          ROMANTIC_TUMPA_PRESETS[
                            activeRomanticPresetIndex % ROMANTIC_TUMPA_PRESETS.length
                          ]?.labelBn
                        } (${(activeRomanticPresetIndex % ROMANTIC_TUMPA_PRESETS.length) + 1}/${ROMANTIC_TUMPA_PRESETS.length})`
                      : `Shudhu romantic preset auto bodlabe — Bortoman: ${
                          ROMANTIC_TUMPA_PRESETS[
                            activeRomanticPresetIndex % ROMANTIC_TUMPA_PRESETS.length
                          ]?.labelBn
                        } (${(activeRomanticPresetIndex % ROMANTIC_TUMPA_PRESETS.length) + 1}/${ROMANTIC_TUMPA_PRESETS.length})`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleRomanticMode?.(!romanticMode)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors cursor-pointer ${
                      romanticMode
                        ? 'bg-gradient-to-r from-[#E11D48] to-[#DB2777] text-white border-transparent'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {romanticMode
                      ? lang === 'bn'
                        ? 'রোমান্টিক মোড: চালু (ON)'
                        : 'Romantic Mode: Chalu (ON)'
                      : lang === 'bn'
                        ? 'রোমান্টিক মোড: বন্ধ (OFF)'
                        : 'Romantic Mode: Bondho (OFF)'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onToggleAutoRotateRomanticPreset?.(!autoRotateRomanticPreset)
                    }
                    className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors cursor-pointer ${
                      autoRotateRomanticPreset
                        ? 'bg-emerald-600 text-white border-transparent'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {autoRotateRomanticPreset
                      ? lang === 'bn'
                        ? 'অটো প্রিসেট: চালু'
                        : 'Auto Preset: Chalu'
                      : lang === 'bn'
                        ? 'অটো প্রিসেট: বন্ধ'
                        : 'Auto Preset: Bondho'}
                  </button>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'পেজের নাম (Page Name)' : 'Page-er Nam'}
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.PAGE_NAME_MAX}
                  value={settingsForm.pageName}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, pageName: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'ট্যাগলাইন (Tagline)' : 'Tagline'}
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.TAGLINE_MAX}
                  value={settingsForm.tagline}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, tagline: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'ভিজিটর পপআপ শিরোনাম' : 'Visitor Popup Shironam'}
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.POPUP_TITLE_MAX}
                  value={settingsForm.welcomePopupTitle}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, welcomePopupTitle: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'ভিজিটর পপআপ বিবরণ' : 'Visitor Popup Biboron'}
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={FIELD_LIMITS.POPUP_SUBTITLE_MAX}
                  value={settingsForm.welcomePopupSubtitle}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      welcomePopupSubtitle: e.target.value,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn'
                    ? 'নতুন ইউজার আসার সাথে সাথে স্বয়ংক্রিয় ওয়েলকাম মেসেজ'
                    : 'Notun User-der Jonno Auto Welcome Message'}
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={FIELD_LIMITS.GREETING_MAX}
                  value={settingsForm.greetingMessage}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, greetingMessage: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {lang === 'bn'
                    ? 'যেকোনো নতুন ইউজার সাইটে লগইন করার সাথে সাথেই এই বার্তাটি তাদের চ্যাটে চলে যাবে।'
                    : 'Jekono notun user login korlei sathe sathe ei message chole jabe.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn'
                    ? 'আপনি অফলাইনে থাকলে কাস্টমার ধরে রাখার অটো-রিপ্লাই মেসেজ'
                    : 'Offline-e Thakle Auto-Reply Message'}
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={FIELD_LIMITS.OFFLINE_REPLY_MAX}
                  value={settingsForm.offlineAutoReply}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, offlineAutoReply: e.target.value }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-blue-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {lang === 'bn'
                    ? 'আপনি লাইনে না থাকলে (অফলাইন অবস্থায়) কেউ মেসেজ পাঠালে সাথে সাথে এই বার্তাটি গিয়ে কাস্টমারকে ধরে রাখবে।'
                    : 'Apni line-e na thakle kew message dile sathe sathe ei barta jabe.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl border border-[#0084FF]/20 bg-[#EBF5FF]/55 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-bold text-[#050505]">
                      {lang === 'bn'
                        ? 'AI অটো-চ্যাট রেসপন্ডার (সব মেয়ের জন্য)'
                        : 'AI Auto-Chat Responder (Sob Meyer Jonno)'}
                    </h2>
                    <p className="text-[11px] text-[#65676B] mt-0.5">
                      {lang === 'bn'
                        ? 'অটো-রিপ্লাই সর্বদা সুরক্ষিত ও চালু রাখা আছে — প্রতিটি প্রোফাইলে প্রাকৃতিক মানবিক গতিতে উত্তর দেবে।'
                        : 'Auto-reply sobsomoy chalu ache — proti profile-e manobik bhabe uttor debe.'}
                    </p>
                  </div>
                  <span className="px-3 py-1.5 text-xs font-semibold rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 shrink-0">
                    {lang === 'bn' ? 'সুরক্ষিত: সর্বদা চালু (ON)' : 'Surokkhito: Sobsomoy ON'}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#050505] mb-1.5">
                    {lang === 'bn' ? 'কখন উত্তর দেবে' : 'Kokhon Uttor Debe'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(
                      [
                        {
                          value: 'always',
                          bn: 'সবসময় চালু (সব ক্লায়েন্টে — সুপারিশকৃত)',
                          banglish: 'Sobsomoy Chalu (Superishkrito)',
                        },
                        {
                          value: 'offline_only',
                          bn: 'শুধু আপনি অফলাইনে থাকলে',
                          banglish: 'Shudhu Apni Offline Thakle',
                        },
                      ] as Array<{ value: AiChatMode; bn: string; banglish: string }>
                    ).map((opt) => {
                      const activeMode: AiChatMode =
                        settingsForm.aiMode === 'offline_only' ? 'offline_only' : 'always';
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setSettingsForm((prev) => ({
                              ...prev,
                              aiEnabled: true,
                              aiMode: opt.value,
                            }))
                          }
                          className={`px-3 py-2 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                            activeMode === opt.value
                              ? 'bg-[#0084FF] text-white border-[#0084FF]'
                              : 'bg-white text-[#050505] border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {lang === 'bn' ? opt.bn : opt.banglish}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      {lang === 'bn'
                        ? 'মাস্টার AI নির্দেশনা (সব প্রোফাইলের জন্য)'
                        : 'Master AI Nirdeshona (Sob Profile-er Jonno)'}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          aiPersonaNotes: DEFAULT_AI_PERSONA_NOTES,
                        }))
                      }
                      className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                    >
                      {lang === 'bn' ? 'ডিফল্ট ফিরিয়ে আনুন' : 'Default Firiye Anun'}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={FIELD_LIMITS.AI_PERSONA_NOTES_MAX}
                    value={settingsForm.aiPersonaNotes ?? DEFAULT_AI_PERSONA_NOTES}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        aiPersonaNotes: e.target.value,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:border-blue-500 focus:outline-none leading-relaxed"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {lang === 'bn'
                      ? 'ক্লায়েন্টের কাছে কখনোই AI বা অটো-রিপ্লাই হিসেবে দেখাবে না — একদম আসল মানুষের মতোই চ্যাট দেখাবে।'
                      : 'Client kokhono AI ba auto-reply bujhte parbe na — ashol manush-er moto chat korbe.'}
                  </p>
                </div>

                {aiServerStatus !== 'checking' && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-[11px] border space-y-2 ${
                      aiServerStatus === 'ready'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex-1 min-w-[200px]">
                        {aiServerStatus === 'ready'
                          ? lang === 'bn'
                            ? 'এই ডোমেইনে AI অটো-রিপ্লাই সার্ভার সক্রিয় আছে।'
                            : 'Ei domain-e AI auto-reply server active ache.'
                          : aiServerStatus === 'missing_key'
                            ? lang === 'bn'
                              ? 'এই ডোমেইনের সার্ভারে GEMINI_API_KEY সেট করা নেই। হোস্টিংয়ের Environment Variables-এ GEMINI_API_KEY যোগ করে পুনরায় deploy করুন।'
                              : 'Hosting Environment Variables-e GEMINI_API_KEY set kora nei. Key add kore deploy korun.'
                            : lang === 'bn'
                              ? 'এই ডোমেইনে AI সার্ভার (/api/ai/chat-reply) পাওয়া যায়নি। নতুন কোড GitHub-এ পুশ করে Cloudflare-এ deploy করুন এবং Variables-এ GEMINI_API_KEY দিন।'
                              : 'Ei domain-e AI server (/api/ai/chat-reply) pawa jayni. Notun code deploy korun ebong GEMINI_API_KEY din.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleTestLiveAiReply(false)}
                        disabled={testingAiLive}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800 hover:bg-slate-50 font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {testingAiLive
                          ? lang === 'bn'
                            ? 'টেস্ট হচ্ছে...'
                            : 'Test hochhe...'
                          : lang === 'bn'
                            ? 'লাইভ AI টেস্ট করুন'
                            : 'Live AI Test Korun'}
                      </button>
                    </div>
                    {aiLiveTestResult && (
                      <div
                        className={`rounded-lg px-2.5 py-1.5 border ${
                          aiLiveTestResult.ok
                            ? 'bg-white border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {aiLiveTestResult.message}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {settingsSavedMsg && (
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{settingsSavedMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
              >
                {savingSettings
                  ? lang === 'bn'
                    ? 'সংরক্ষণ হচ্ছে...'
                    : 'Save hochhe...'
                  : lang === 'bn'
                    ? 'পরিবর্তন সংরক্ষণ করুন'
                    : 'Poriborton Save Korun'}
              </button>
            </form>
          </div>
        </div>
      )}
        </div>
      </div>

      <ProfilePhotoModal
        isOpen={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        currentPhotoURL={settingsForm.adminAvatarURL}
        displayName={settingsForm.pageName}
        lang={lang}
        onSavePhoto={handleSaveAdminPhoto}
      />

      <NotificationPermissionModal
        isOpen={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        permission={notifPermission}
        lang={lang}
        enabling={enablingNotif}
        pushSynced={pushSynced}
        onRetryPermission={handleEnableAdminNotifications}
      />
    </div>
  );
};
