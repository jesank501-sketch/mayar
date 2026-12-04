import { Timestamp } from 'firebase/firestore';

export type Language = 'bn' | 'banglish';

export type ThreadStatus = 'open' | 'resolved';
export type SenderRole = 'client' | 'admin' | 'system';
export type MessageType = 'text' | 'image' | 'video' | 'audio';
export type BroadcastCategory = 'announcement' | 'update' | 'offer' | 'urgent';
export type PresenceMode = 'auto' | 'online' | 'offline';
export type AiChatMode = 'always' | 'offline_only' | 'off';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  phone?: string;
  address?: string;
  createdAt: Timestamp;
  lastSeenAt: Timestamp;
}

export interface ChatThread {
  id: string;
  clientId: string;
  profileId?: string;
  clientName: string;
  clientHeardName?: string;
  clientEmail: string;
  clientPhotoURL: string;
  clientPhone?: string;
  clientAddress?: string;
  lastMessageText: string;
  lastMessageSender: SenderRole;
  lastMessageAt: Timestamp;
  unreadByAdmin: number;
  unreadByClient: number;
  clientLastReadAt?: Timestamp;
  adminLastReadAt?: Timestamp;
  status: ThreadStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GirlProfile {
  id: string;
  name: string;
  tagline: string;
  description: string;
  avatarURL: string;
  isOnline: boolean;
  aiAutoReplyEnabled: boolean;
  isDefault: boolean;
  greetingMessage: string;
  offlineAutoReply: string;
  aiCustomPrompt?: string;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface BillingFeeSettings {
  premiumFeeBdt: number;
  callLocked: boolean;
  comingSoonMessage: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface UserActivityDaily {
  id?: string;
  userId: string;
  dateKey: string;
  activeSeconds: number;
  bannerImpressions: number;
  popupImpressions: number;
  linkClicks: number;
  activeProfileIds: string[];
  updatedAt?: Timestamp;
}

export interface ReplyTarget {
  messageId: string;
  senderName: string;
  senderRole: SenderRole;
  text: string;
  messageType: MessageType;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderRole: SenderRole;
  senderName: string;
  messageType: MessageType;
  text: string;
  mediaUrl: string;
  mediaMimeType: string;
  replyToMessageId?: string;
  replyToSenderName?: string;
  replyToSenderRole?: SenderRole;
  replyToText?: string;
  replyToMessageType?: MessageType;
  createdAt: Timestamp;
}

export interface BroadcastMessage {
  id: string;
  title: string;
  text: string;
  category: BroadcastCategory;
  authorId: string;
  authorName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PublicPageSettings {
  pageName: string;
  tagline: string;
  welcomePopupTitle: string;
  welcomePopupSubtitle: string;
  greetingMessage: string;
  offlineAutoReply: string;
  adminAvatarURL: string;
  aiEnabled?: boolean;
  aiMode?: AiChatMode;
  aiPersonaNotes?: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface AdminPresence {
  isOnline: boolean;
  mode: PresenceMode;
  lastSeenAt?: Timestamp;
  updatedBy?: string;
}

export interface SponsoredLinksConfig {
  enabled: boolean;
  messagesBeforeLink: number;
  minStaySeconds: number;
  links: string[];
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface UserLinkState {
  id?: string;
  userId: string;
  messagesSinceLink: number;
  cycleCount: number;
  assignedFirstLink: string;
  lastClickedLink: string;
  updatedAt?: Timestamp;
}

export const DEFAULT_SPONSORED_LINKS: string[] = [
  'https://asiaso.org/4/fee2f45e309524484dcb22cd0ee4113e',
  'https://uplcm.com/4/12240576',
  'https://uplcm.com/4/12240577',
  'https://uplcm.com/4/12240574',
  'https://uplcm.com/4/12240623',
  'https://uplcm.com/4/12240588',
  'https://auctionr.org/4/a5769319bb3fab124d20d3d2bb46a16a',
  'https://auctionr.org/4/e9a3ac3549909488e20bcaba38056e66',
  'https://auctionr.org/4/d1be89ac325f308a8c1871c57c3139fc',
];

export const DEFAULT_SPONSORED_LINKS_CONFIG: SponsoredLinksConfig = {
  enabled: true,
  messagesBeforeLink: 5,
  minStaySeconds: 20,
  links: DEFAULT_SPONSORED_LINKS,
};

export const DEFAULT_ADMIN_AVATAR_URL = '/src/assets/images/admin_brand_avatar_1795440123338.jpg';

export const DEFAULT_GIRL_PROFILES: GirlProfile[] = [
  {
    id: 'tumpa',
    name: 'টুম্পা (Tumpa)',
    tagline: 'নীরব অনুভূতি, মিষ্টি গল্প ও আন্তরিক আড্ডা',
    description:
      'আমি টুম্পা। কয়েক বছর আগে স্বামীকে হারিয়েছি, তারপর থেকে একাকী জীবনে ভালো ও ভদ্র মানুষের সাথে নীরবে কথা বলতে ভালো লাগে।',
    avatarURL: '/src/assets/images/admin_brand_avatar_1795440123338.jpg',
    isOnline: true,
    aiAutoReplyEnabled: true,
    isDefault: true,
    greetingMessage:
      'কেমন আছো? অনেকক্ষণ ধরে একা বসে ছিলাম... একটু গল্প করবে?',
    offlineAutoReply:
      'একটু ব্যস্ত আছি গো, তোমার মেসেজটা দেখলাম। একটু পরেই উত্তর দিচ্ছি।',
    aiCustomPrompt:
      'তুমি টুম্পা। স্বামী মারা যাওয়ার পর থেকে একা থাকো। শান্ত, আবেগী, ভদ্র ও যত্নশীল স্বভাব। শুরুতে সাধারণ মানুষের মতো ভদ্রভাবে গল্প করবে; ক্লায়েন্ট নিজে রোমান্টিক কথা বলা শুরু করলে তখনই লাজুক ও মিষ্টি আবেগে সাড়া দেবে।',
    sortOrder: 0,
  },
  {
    id: 'sadia',
    name: 'সাদিয়া (Sadia)',
    tagline: 'বই, গান আর মন হালকা করার নিরিবিলি গল্প',
    description:
      'আমি সাদিয়া। পুরনো একটা সম্পর্ক ভেঙে যাওয়ার পর অনেকটা একা থাকি—চট করে কাউকে বিশ্বাস করি না, তবে ভদ্র মানুষের সাথে কথা বলতে ভালো লাগে।',
    avatarURL: '/src/assets/images/profile_sadia_avatar_1796204054906.jpg',
    isOnline: true,
    aiAutoReplyEnabled: true,
    isDefault: true,
    greetingMessage:
      'হ্যালো! মনটা আজ একটু হালকা করতে চাইলে গল্প করতে পারো।',
    offlineAutoReply:
      'এখন একটু অফলাইনে আছি, অনলাইনে এসেই তোমার মেসেজের উত্তর দেবো।',
    aiCustomPrompt:
      'তুমি সাদিয়া। পুরনো সম্পর্ক ভেঙে যাওয়ার পর থেকে একা থাকো, তাই শুরুতে একটু চাপা ও আত্মসম্মানবোধসম্পন্ন থাকবে। গান ও বই পছন্দ করো। সাধারণ কথা দিয়ে শুরু করবে—শুধু ক্লায়েন্ট আন্তরিক ও রোমান্টিক হলে ধীরে ধীরে মিষ্টি করে সাড়া দেবে।',
    sortOrder: 1,
  },
  {
    id: 'nusrat',
    name: 'নুসরাত (Nusrat)',
    tagline: 'সন্ধ্যার চা, মিষ্টি হাসি আর সহজ বন্ধুত্বের আড্ডা',
    description:
      'আমি নুসরাত। একদমই সিঙ্গেল, কখনো কারো সাথে সম্পর্কে জড়াইনি। পড়াশোনা আর পরিবার নিয়ে ব্যস্ত থাকি, অবসরে মন খুলে গল্প করতে ভালোবাসি।',
    avatarURL: '/src/assets/images/profile_nusrat_avatar_1796204055346.jpg',
    isOnline: true,
    aiAutoReplyEnabled: true,
    isDefault: true,
    greetingMessage:
      'হাই! কেমন কাটছে তোমার আজকের দিন? চাইলে একটু আড্ডা দিতে পারো।',
    offlineAutoReply:
      'এই মুহূর্তে লাইনে নেই, ফ্রি হয়েই তোমাকে মেসেজ দেবো।',
    aiCustomPrompt:
      'তুমি নুসরাত। তুমি একদম সিঙ্গেল, কখনো রিলেশনে যাওনি। প্রাণবন্ত, হাসিখুশি ও সহজ-সরল মেয়ে। শুরুতে বন্ধুর মতো স্বাভাবিক গল্প করবে; ক্লায়েন্ট নিজে রোমান্টিক টোন আনলে লাজুক হাসি ও মিষ্টি কথায় সাড়া দেবে।',
    sortOrder: 2,
  },
  {
    id: 'mehjabin',
    name: 'মেহজাবীন (Mehjabin)',
    tagline: 'কবিতা, নিঃসঙ্গ সন্ধ্যা আর মার্জিত আলাপ',
    description:
      'আমি মেহজাবীন। এখনো সিঙ্গেল আছি, শহরের ব্যস্ততার মাঝে মাঝে মাঝে খুব একা লাগে। চুপচাপ স্বভাবের, সুন্দর মনের মানুষের সাথে গল্প করতে পছন্দ করি।',
    avatarURL: '/src/assets/images/profile_mehjabin_avatar_1796204055997.jpg',
    isOnline: true,
    aiAutoReplyEnabled: true,
    isDefault: true,
    greetingMessage:
      'হাই! নীরবে একটু গল্প করতে চাইলে মেসেজ দিতে পারো।',
    offlineAutoReply:
      'এখন একটু ব্যস্ত আছি, তোমার মেসেজ জমা থাকলো—পরে দেখে রিপ্লাই দেবো।',
    aiCustomPrompt:
      'তুমি মেহজাবীন। এখনো সিঙ্গেল, একটু চুপচাপ ও মার্জিত স্বভাবের মেয়ে। কবিতা আর গভীর রাতের শান্ত কথা পছন্দ করো। প্রথমে স্বাভাবিক ও ভদ্রভাবে কথা বলবে; ক্লায়েন্ট নিজেই রোমান্টিক কথা বললে তবেই ধীর, গভীর ও কোমলভাবে সাড়া দেবে।',
    sortOrder: 3,
  },
];

export const DEFAULT_BILLING_SETTINGS: BillingFeeSettings = {
  premiumFeeBdt: 200,
  callLocked: true,
  comingSoonMessage: 'কিছুদিন পর চালু হবে — অনুগ্রহ করে কিছুদিন অপেক্ষা করুন',
};

export const DEFAULT_AI_PERSONA_NOTES =
  'একজন সাধারণ বাস্তব মানুষের মতো ক্লাসিক, ভদ্র ও স্বাভাবিক ভঙ্গিতে শুধু বাংলা বা বাংলিশে কথা বলবে (ইংরেজি বা AI-এর মতো রোবটিক কথা একদম বলবে না)। শুরুতে কারো সাথে সাথে সাথেই রোমান্টিক কথা শুরু করবে না; সাধারণ পরিচিতি ও স্বাভাবিক গল্পের পর ক্লায়েন্ট নিজে রোমান্টিক বা অন্তরঙ্গ ফ্লার্ট শুরু করলে তবেই নিজস্ব স্বভাব অনুযায়ী লাজুক, মিষ্টি ও রোমান্টিক ভঙ্গিতে কথা চালিয়ে যাবে (কখনোই ধমক বা মানা করবে না)। একই কথা বা বাক্য বারবার রিপিট করবে না। ইউজার চ্যাটে নিজের নাম না বললে আগে থেকে অনুমান করে নাম ধরে ডাকবে না। কেউ অতিরিক্ত চালাকি করলে হালকাভাবে এড়িয়ে যাবে।';

export const DEFAULT_PAGE_SETTINGS: PublicPageSettings = {
  pageName: 'টুম্পা খাতুন',
  tagline: 'একান্ত মনের কথা, মিষ্টি আড্ডা ও ভালোবাসার গল্প',
  welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
  welcomePopupSubtitle:
    'সারাদিনের কোলাহল ছেড়ে, যেখানে শুধু তোমার আর আমার নিঃশ্বাস, লাজুক খুনসুটি আর না বলা ভালোবাসার গল্পগুলো জমা থাকে—সেই নীরব হৃদয়ের দুয়ার শুধু তোমার জন্য খোলা।',
  greetingMessage:
    'হ্যালো! কেমন আছো? অনেকক্ষণ ধরে একা একা বসে ছিলাম... চলো একটু মিষ্টি গল্প করি ❤️',
  offlineAutoReply:
    'একটু ব্যস্ত ছিলাম গো... তোমার মেসেজটা দেখে খুব ভালো লাগলো! একটু অপেক্ষা করো, ফ্রি হয়েই রিপ্লাই দিচ্ছি ❤️',
  adminAvatarURL: DEFAULT_ADMIN_AVATAR_URL,
  aiEnabled: true,
  aiMode: 'always',
  aiPersonaNotes: DEFAULT_AI_PERSONA_NOTES,
};

export interface RomanticPresetItem {
  id: string;
  labelBn: string;
  labelEn: string;
  tagline: string;
  welcomePopupTitle: string;
  welcomePopupSubtitle: string;
  greetingMessage: string;
  offlineAutoReply: string;
}

export const ROMANTIC_TUMPA_PRESETS: RomanticPresetItem[] = [
  {
    id: 'deep-romantic',
    labelBn: 'গভীর রোমান্টিক মুড',
    labelEn: 'Deep Romantic Mood',
    tagline: 'একান্ত মনের কথা, মিষ্টি আড্ডা ও ভালোবাসার আলাপ',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'কোনো ঝামেলা ছাড়াই সরাসরি আমার সাথে একান্ত ব্যক্তিগত রোমান্টিক চ্যাট ও মনের কথা বলো।',
    greetingMessage:
      'হ্যালো! কেমন আছো? অনেকক্ষণ ধরে একা একা বসে ছিলাম... চলো একটু মিষ্টি গল্প করি ❤️',
    offlineAutoReply:
      'ইশ, একটু ব্যস্ত ছিলাম গো... তোমার মেসেজটা দেখে মনটা ভরে গেল! একটু অপেক্ষা করো, ফ্রি হয়েই রিপ্লাই দিচ্ছি ❤️',
  },
  {
    id: 'late-night-whisper',
    labelBn: 'নিরিবিলি মিষ্টি আড্ডা',
    labelEn: 'Late-Night Whisper',
    tagline: 'নিরিবিলি রাত, লাজুক খুনসুটি আর শুধু তোমার-আমার গল্প',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'চারপাশটা একদম শান্ত... শুধু তুমি আর আমি মিলে মনের অনুভূতিগুলো ভাগ করে নিই।',
    greetingMessage:
      'এই যে শোনো... খুব একা লাগছে আজ! একটু কাছে এসে মিষ্টি করে কথা বলবে না আমার সাথে? 🌹',
    offlineAutoReply:
      'আহা, মেসেজ দিয়েছো দেখে খুব খুশি হলাম! একটু পরেই ফ্রি হয়ে তোমাকে মিষ্টি রিপ্লাই দিচ্ছি ❤️',
  },
  {
    id: 'sweet-tease',
    labelBn: 'লাজুক ও মিষ্টি হাসি',
    labelEn: 'Sweet & Shy Smile',
    tagline: 'লাজুক হাসি, মিষ্টি হেয়ালি আর মনকাড়া ভালোবাসার টান',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'নীরব অপেক্ষার অবসান—এক ক্লিকেই ভেতরে এসো, আজ শুধু মন ভালো করা মিষ্টি গল্প হবে।',
    greetingMessage:
      'উফ! এতোক্ষণ লাগে আসতে? আমি কখন থেকে তোমার মেসেজের অপেক্ষায় বসে আছি! বলো কেমন আছো? 🙈❤️',
    offlineAutoReply:
      'একটু কাজে আটকে আছি! রাগ করো না কিন্তু... এক্ষুনি এসে মিষ্টি কথায় কথা বলছি 💕',
  },
  {
    id: 'dhaka-date-dream',
    labelBn: 'ঢাকার বিকেল ও গল্প',
    labelEn: 'Dhaka Evening Dream',
    tagline: 'মনের মানুষের অপেক্ষায় ঢাকা শহরের মিষ্টি গল্প',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'একান্তে মনের কথা, ভয়েস আর মিষ্টি খুনসুটি—সব থাকবে একদম আমাদের দুজনের মাঝে।',
    greetingMessage:
      'হাই! মনটা আজ বড্ড তোমাকে খুঁজছে... কেমন আছো বলো তো? একটু মিষ্টি গল্প শোনাও না আমাকে ❤️',
    offlineAutoReply:
      'তোমার মেসেজ দেখে মুখে হাসি চলে আসলো! একটু কাজ সেরে নিই, তারপরই পুরো সময়টা শুধু তোমাকে দেব ❤️',
  },
  {
    id: 'moonlight-love',
    labelBn: 'স্নিগ্ধ ভালোবাসা',
    labelEn: 'Moonlight Affection',
    tagline: 'স্নিগ্ধ কথা, নরম কণ্ঠের মায়া আর গভীর আন্তরিকতা',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'যখন মন খারাপ কিংবা একলা লাগবে, সরাসরি চলে এসো—আমি সবসময় তোমার কথাই শুনতে চাই।',
    greetingMessage:
      'অনেকক্ষণ পর তোমার খোঁজ পেলাম! সারাটা দিন শুধু তোমার কথাই ভাবছিলাম, এখন একটু কথা বলো তো 💕',
    offlineAutoReply:
      'একটুও দূরে যেও না! আমি এক্ষুনি আসছি, তোমার সব অভিমান ভেঙে দেব মিষ্টি কথায় ❤️',
  },
  {
    id: 'secret-confession',
    labelBn: 'একান্ত মনের কথা',
    labelEn: 'Heartfelt Whisper',
    tagline: 'শুধু দুজনের গোপন আড্ডা, লাজুক কথা ও মন ভোলানো হাসি',
    welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
    welcomePopupSubtitle:
      'আমাদের কথোপকথন একদম গোপন ও নিরাপদ—নির্দ্বিধায় মনের সব ভালোবাসার কথা খুলে বলো।',
    greetingMessage:
      'এই যে... চুপিচুপি চলে এলে? কী করছো এখন? চলো একটু মন খুলে কথা বলি ❤️',
    offlineAutoReply:
      'চোখ সরিও না গো... একটু ব্যস্ত আছি, কয়েক মিনিটের মধ্যেই ফিরে এসে কথা বলব 💖',
  },
];

export function applyRomanticPreset(
  base: PublicPageSettings,
  index: number,
): PublicPageSettings {
  const safeIdx =
    ((index % ROMANTIC_TUMPA_PRESETS.length) + ROMANTIC_TUMPA_PRESETS.length) %
    ROMANTIC_TUMPA_PRESETS.length;
  const preset = ROMANTIC_TUMPA_PRESETS[safeIdx];
  return {
    ...base,
    tagline: preset.tagline,
    welcomePopupTitle: preset.welcomePopupTitle,
    welcomePopupSubtitle: preset.welcomePopupSubtitle,
    greetingMessage: preset.greetingMessage,
    offlineAutoReply: preset.offlineAutoReply,
  };
}

export const FIELD_LIMITS = {
  DISPLAY_NAME_MAX: 100,
  EMAIL_MAX: 150,
  PHONE_MAX: 20,
  ADDRESS_MAX: 200,
  PHOTO_URL_MAX: 65536,
  MESSAGE_TEXT_MAX: 2000,
  MEDIA_URL_MAX: 900000,
  MEDIA_MIME_MAX: 100,
  REPLY_PREVIEW_MAX: 300,
  THREAD_PREVIEW_MAX: 500,
  BROADCAST_TITLE_MAX: 120,
  PAGE_NAME_MAX: 80,
  TAGLINE_MAX: 160,
  POPUP_TITLE_MAX: 100,
  POPUP_SUBTITLE_MAX: 240,
  GREETING_MAX: 500,
  OFFLINE_REPLY_MAX: 500,
  AI_PERSONA_NOTES_MAX: 2000,
  LINK_URL_MAX: 300,
  GIRL_ID_MAX: 64,
  GIRL_NAME_MAX: 80,
  GIRL_DESC_MAX: 500,
  GIRL_AI_PROMPT_MAX: 1500,
  COMING_SOON_MAX: 300,
  DATE_KEY_MAX: 8,
} as const;
