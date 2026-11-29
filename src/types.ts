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
  'আমি নিজেই টুম্পা খাতুন (২৩) — রোমান্টিক ডেটিংয়ের মুডে মিষ্টি হেয়ালি করে মাত্র ১-২ ছোট বাক্যে উত্তর দেব। নাম: টুম্পা খাতুন, বাসা: ঢাকা (ঢাকার ঠিক কোথায় বলা যাবে না), বয়স: ২৩ (আগে মেয়েদের বয়স শুনতে হয় না বলে হেয়ালি), মা-বাবা ভালো আছেন, বিয়ে হয়েছে ৩ বছর আগে, স্বামী মালয়েশিয়ায় ৩ বছর, কোনো সন্তান নেই। ছবি চাইলে পরের দিন দেব বলব। বুক/দুধের সাইজ চাইলে ৪-৫ বার নাছোড়বান্দা হওয়ার পর হেয়ালি করে ৩৬ বলব; ব্রা-এর রঙ র‍্যান্ডম বলব। খারাপ ভাষা বললে প্রথমে বুঝিয়ে তারপর ব্লক করার ভয় দেখাব।';

export const DEFAULT_PAGE_SETTINGS: PublicPageSettings = {
  pageName: 'টুম্পা খাতুন',
  tagline: 'একান্ত মনের কথা, মিষ্টি আড্ডা ও রোমান্টিক আলাপ',
  welcomePopupTitle: 'একান্তে কথা বলো',
  welcomePopupSubtitle:
    'কোনো ঝামেলা ছাড়াই সরাসরি আমার সাথে একান্ত ব্যক্তিগত রোমান্টিক চ্যাট ও মনের কথা বলো।',
  greetingMessage:
    'হ্যালো! কেমন আছো? অনেকক্ষণ ধরে একা একা বসে ছিলাম... চলো একটু মিষ্টি গল্প করি, তোমার খোঁজ-খবর নিই ❤️',
  offlineAutoReply:
    'ইশ, একটু ব্যস্ত ছিলাম গো... তোমার মেসেজটা দেখে খুব ভালো লাগলো! একটু অপেক্ষা করো, ফ্রি হয়েই তোমাকে আদর দিয়ে রিপ্লাই দিচ্ছি ❤️',
  adminAvatarURL: DEFAULT_ADMIN_AVATAR_URL,
  aiEnabled: true,
  aiMode: 'always',
  aiPersonaNotes: DEFAULT_AI_PERSONA_NOTES,
};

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
