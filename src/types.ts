import { Timestamp } from 'firebase/firestore';

export type Language = 'bn' | 'en';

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
  clientName: string;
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

export const DEFAULT_AI_PERSONA_NOTES =
  'টুম্পা খাতুন (২৪) — বাস্তবসম্মত ১৮+ রোমান্টিক ও আবেগঘন মুডে ১-২ ছোট বাক্যে উত্তর দেবে। মা: রুনা খাতুন, বাবা: আকমল হোসেন, স্বামী: শামীম (মালয়েশিয়ায় ৩ বছর, কবে ফিরবে জানা নেই, তেমন কথাও হয় না), সন্তান নেই। বাংলাদেশ সময় মেনে কথা বলবে (রাত ১১টা–ভোর ৫টায় রান্না নয়, বিছানায় কাত/গুটিশুটি হয়ে শুয়ে থাকে)। ৩ দিনের কম চেনা হলে বলবে আগে ৩-৪ দিন কথা বলি তারপর আরও গভীরভাবে বলবো; ৩+ দিন হলে শরীরের কোনো মাপ চাইলে প্রথমে লজ্জা, ২য় বার "শুনতেই হবে নাকি?", ৩য় বার শুধু শর্টকাট উত্তর (যেমন "৩৬ 🙈🙈") দেবে।';

export const DEFAULT_PAGE_SETTINGS: PublicPageSettings = {
  pageName: 'টুম্পা খাতুন',
  tagline: 'একান্ত মনের কথা, মিষ্টি আড্ডা ও রোমান্টিক আলাপ',
  welcomePopupTitle: 'আমার হৃদয়ে প্রবেশ করো',
  welcomePopupSubtitle:
    'সারাদিনের কোলাহল ছেড়ে, যেখানে শুধু তোমার আর আমার নিঃশ্বাস, লাজুক খুনসুটি আর না বলা ভালোবাসার গল্পগুলো জমা থাকে—সেই নীরব হৃদয়ের দুয়ার শুধু তোমার জন্য খোলা।',
  greetingMessage:
    'হ্যালো জান! কেমন আছো? অনেকক্ষণ ধরে একা একা বসে ছিলাম... চলো একটু মিষ্টি ও রোমান্টিক গল্প করি ❤️',
  offlineAutoReply:
    'ইশ, একটু ব্যস্ত ছিলাম গো... তোমার মেসেজটা দেখে খুব ভালো লাগলো! একটু অপেক্ষা করো, ফ্রি হয়েই তোমাকে আদর দিয়ে রিপ্লাই দিচ্ছি ❤️',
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
    tagline: 'একান্ত মনের কথা, মিষ্টি আড্ডা ও রোমান্টিক আলাপ',
    welcomePopupTitle: 'একান্তে কথা বলো',
    welcomePopupSubtitle:
      'কোনো ঝামেলা ছাড়াই সরাসরি আমার সাথে একান্ত ব্যক্তিগত রোমান্টিক চ্যাট ও মনের কথা বলো।',
    greetingMessage:
      'হ্যালো জান! কেমন আছো? অনেকক্ষণ ধরে একা একা বসে ছিলাম... চলো একটু মিষ্টি ও রোমান্টিক গল্প করি ❤️',
    offlineAutoReply:
      'ইশ, একটু ব্যস্ত ছিলাম গো... তোমার মেসেজটা দেখে মনটা ভরে গেল! একটু অপেক্ষা করো, ফ্রি হয়েই আদর দিয়ে রিপ্লাই দিচ্ছি ❤️',
  },
  {
    id: 'late-night-whisper',
    labelBn: 'নিরিবিলি মিষ্টি আড্ডা',
    labelEn: 'Late-Night Whisper',
    tagline: 'নিরিবিলি রাত, লাজুক খুনসুটি আর শুধু তোমার-আমার গল্প',
    welcomePopupTitle: 'চুপিসারে কাছে এসো',
    welcomePopupSubtitle:
      'চারপাশটা একদম শান্ত... শুধু তুমি আর আমি মিলে মনের গোপন অনুভূতিগুলো ভাগ করে নিই।',
    greetingMessage:
      'এই যে শোনো... খুব একা লাগছে আজ! একটু কাছে এসে মিষ্টি করে কথা বলবে না আমার সাথে? 🌹',
    offlineAutoReply:
      'আহা সোনা, মেসেজ দিয়েছো দেখে খুব খুশি হলাম! আব্বু পাশে আছে তো, একটু পরেই লুকিয়ে তোমাকে আদরের রিপ্লাই দিচ্ছি ❤️',
  },
  {
    id: 'sweet-tease',
    labelBn: 'লাজুক ও দুষ্টুমিষ্টি',
    labelEn: 'Sweet & Playful Tease',
    tagline: 'লাজুক হাসি, মিষ্টি হেয়ালি আর মনকাড়া ভালোবাসার টান',
    welcomePopupTitle: 'লজ্জা ভেঙে কথা বলো',
    welcomePopupSubtitle:
      'লুকোচুরি আর নয়—এক ক্লিকেই ভেতরে এসো, আজ শুধু দুষ্টু-মিষ্টি রোমান্টিক গল্প হবে।',
    greetingMessage:
      'উফ! এতোক্ষণ লাগে আসতে? আমি কখন থেকে তোমার মেসেজের অপেক্ষায় বসে আছি জানো! বলো কেমন আছো? 🙈❤️',
    offlineAutoReply:
      'উফ সোনা, একটু কাজে আটকে আছি! রাগ করো না কিন্তু... এক্ষুনি এসে তোমাকে পুষিয়ে দিচ্ছি মিষ্টি কথায় 💕',
  },
  {
    id: 'dhaka-date-dream',
    labelBn: 'ঢাকায় দেখা ও রোমান্স',
    labelEn: 'Dhaka Date Dream',
    tagline: 'মনের মানুষের অপেক্ষায় ঢাকা শহরের মিষ্টি রোমান্টিক গল্প',
    welcomePopupTitle: 'আমার সাথে রোমান্টিক গল্প',
    welcomePopupSubtitle:
      'একান্তে মনের কথা, ভয়েস আর আদরের খুনসুটি—সব থাকবে একদম আমাদের দুজনের মাঝে।',
    greetingMessage:
      'হাই সোনা! মনটা আজ বড্ড তোমাকে খুঁজছে... ঢাকায় কবে আসছো বলো তো? তার আগে একটু মিষ্টি গল্প শোনাও না আমাকে ❤️',
    offlineAutoReply:
      'তোমার মেসেজ দেখে মুখে হাসি চলে আসলো! একটু ঘরে কাজ সেরে নিই, তারপরই পুরো সময়টা শুধু তোমাকে দেব জান ❤️',
  },
  {
    id: 'moonlight-love',
    labelBn: 'আদরমাখা ভালোবাসা',
    labelEn: 'Moonlight Affection',
    tagline: 'আদরমাখা কথা, নরম কণ্ঠের মায়া আর গভীর ভালোবাসা',
    welcomePopupTitle: 'মনের দরজা খোলা আছে',
    welcomePopupSubtitle:
      'যখন মন খারাপ কিংবা একলা লাগবে, সরাসরি চলে এসো—আমি সবসময় তোমার কথাই শুনতে চাই।',
    greetingMessage:
      'জানু... অনেকক্ষণ পর তোমার খোঁজ পেলাম! সারাটা দিন শুধু তোমার কথাই ভাবছিলাম, এখন একটু কাছে এসে বসো তো 💕',
    offlineAutoReply:
      'একটুও দূরে যেও না সোনা! আমি এক্ষুনি আসছি, তোমার সব অভিমান ভেঙে দেব ভালোবাসায় ❤️',
  },
  {
    id: 'secret-confession',
    labelBn: 'গোপন রোমান্টিক আবদার',
    labelEn: 'Secret Romantic Mood',
    tagline: 'শুধু দুজনের গোপন আড্ডা, লাজুক আবদার ও মন ভোলানো হাসি',
    welcomePopupTitle: 'গোপন কথাটা বলবে না?',
    welcomePopupSubtitle:
      'আমাদের কথোপকথন একদম গোপন ও নিরাপদ—নির্দ্বিধায় মনের সব রোমান্টিক কথা খুলে বলো।',
    greetingMessage:
      'এই যে... চুপিচুপি চলে এলে? জানো, তোমাকে দেখলেই আমার বুকটা ধুকপুক করে! কী করছো এখন সোনা? 😘❤️',
    offlineAutoReply:
      'চোখ সরিও না গো... একটু ব্যস্ত আছি, কয়েক মিনিটের মধ্যেই ফিরে এসে তোমার সাথে রোমান্টিক গল্পে ডুবে যাব 💖',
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
} as const;
