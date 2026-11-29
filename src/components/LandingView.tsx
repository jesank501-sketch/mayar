import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Heart,
  Lock,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AdminPresence, Language, PublicPageSettings } from '../types';
import { formatRelativeTime } from '../utils/formatters';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_IMAGE_URL = '/src/assets/images/welcome_chat_hero_1795440123383.jpg';

interface LandingViewProps {
  settings: PublicPageSettings;
  adminOnline: boolean;
  adminPresence: AdminPresence | null;
  lang: Language;
  onToggleLang: () => void;
  onOpenChatPopup: () => void;
}

export const LandingView: React.FC<LandingViewProps> = ({
  settings,
  adminOnline,
  adminPresence,
  lang,
  onToggleLang,
  onOpenChatPopup,
}) => {
  const [heroImgError, setHeroImgError] = useState(false);

  const isPersonaActive =
    settings.aiEnabled !== false &&
    (settings.aiMode === 'always' || (settings.aiMode === 'offline_only' && !adminOnline));
  const showOnline = adminOnline || isPersonaActive;

  const activeText = showOnline
    ? lang === 'bn'
      ? 'এখন অনলাইনে আছেন · একান্তে কথা বলার জন্য ফ্রি'
      : 'Active now · Ready for private chat'
    : adminPresence?.lastSeenAt
      ? lang === 'bn'
        ? `অফলাইন · শেষ দেখা ${formatRelativeTime(adminPresence.lastSeenAt, lang)} আগে`
        : `Offline · Last seen ${formatRelativeTime(adminPresence.lastSeenAt, lang)} ago`
      : lang === 'bn'
        ? 'এখন একটু ব্যস্ত · মেসেজ দিয়ে রাখো'
        : 'Away · Leave a sweet message';

  return (
    <div className="min-h-screen bg-gradient-to-b from-rose-50/50 via-slate-50 to-white text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-rose-100">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#top"
            className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
          >
            <Heart className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0" />
            <span>{settings.pageName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#features"
              className="hover:text-rose-600 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'সুবিধাসমূহ' : 'Features'}
            </a>
            <a
              href="#privacy"
              className="hover:text-rose-600 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'গোপনীয়তা' : 'Privacy'}
            </a>
            <a
              href="#how-it-works"
              className="hover:text-rose-600 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'একান্ত আড্ডা' : 'Private Date'}
            </a>
            <button
              type="button"
              onClick={onToggleLang}
              className="hover:text-rose-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PWAInstallButton lang={lang} variant="header" />
            <button
              type="button"
              onClick={onOpenChatPopup}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lang === 'bn' ? 'চ্যাট শুরু করো' : 'Chat Free'}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main id="top" className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 tracking-wide mb-2.5 sm:mb-3">
                <Sparkles className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span>
                  {lang === 'bn'
                    ? 'একান্ত ব্যক্তিগত রোমান্টিক চ্যাট · টেক্সট, ভয়েস ও ভিডিও'
                    : 'Private Romantic Chat · Text, Voice & Video'}
                </span>
              </p>
              <h1
                className="text-2xl sm:text-4xl lg:text-5xl font-bold text-slate-900 tracking-tight leading-tight"
                style={{ textWrap: 'balance' }}
              >
                {lang === 'bn'
                  ? 'লুকোচুরি ছাড়াই একান্তে মন খুলে রোমান্টিক গল্প করো'
                  : 'Talk Privately & Share Romantic Moments Without Limits'}
              </h1>
              <p className="mt-4 sm:mt-5 text-[15px] sm:text-base text-slate-600 leading-relaxed max-w-xl">
                {lang === 'bn'
                  ? 'লগইন করেই সরাসরি আমার সাথে একান্ত চ্যাটে যুক্ত হয়ে যাও। মিষ্টি খুনসুটি, মনের কথা, ভয়েস ও ভিডিও সবকিছু শেয়ার করতে পারবে সম্পূর্ণ গোপনে।'
                  : 'Sign in once to start a real-time, intimate one-on-one chat with text, voice notes, and private video sharing.'}
              </p>

              <div className="mt-6 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4">
                <button
                  type="button"
                  onClick={onOpenChatPopup}
                  className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 rounded-xl shadow-sm transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Heart className="w-4 h-4 fill-white/25" />
                  <span>{lang === 'bn' ? 'এখনই একান্ত চ্যাট শুরু করো' : 'Start Private Chat Now'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <PWAInstallButton lang={lang} variant="primary" />
                <div className="flex items-center gap-2.5 text-xs text-slate-600">
                  <Avatar src={settings.adminAvatarURL} name={settings.pageName} size="sm" />
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                        showOnline ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                    <span>{activeText}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-2xl overflow-hidden border border-rose-100 bg-white shadow-sm flex items-center justify-center min-h-[300px]">
                {!heroImgError ? (
                  <img
                    src={HERO_IMAGE_URL}
                    alt={lang === 'bn' ? 'একান্ত রোমান্টিক মেসেঞ্জার চ্যাট' : 'Private Romantic Messenger'}
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-10 text-center text-slate-500">
                    <Heart className="w-10 h-10 mx-auto mb-3 text-rose-500" />
                    <p className="text-sm font-medium text-slate-700">{settings.pageName}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities Row */}
        <section id="features" className="border-t border-rose-100 bg-white">
          <div className="max-w-6xl mx-auto px-6 py-14 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div id="privacy" className="space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {lang === 'bn' ? '১০০% একান্ত ও গোপনীয়' : 'Strict 1-on-1 Privacy'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'এখানে শুধু তোমার আর আমার একান্ত গল্প। অন্য কোনো ভিজিটর কখনোই তোমার প্রোফাইল বা মেসেজ দেখতে পারবে না।'
                  : 'Strictly private conversation between just the two of us. Nobody else can ever see your profile or messages.'}
              </p>
            </div>

            <div id="how-it-works" className="space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Heart className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {lang === 'bn' ? 'ছবি, ভয়েস ও ভিডিও আদান-প্রদান' : 'Photos, Voice & Video'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'চ্যাটের মধ্যেই সরাসরি মনের কথা, ভয়েস নোট, ছবি এবং প্রিয় ভিডিও মুহূর্ত শেয়ার করতে পারবে নিশ্চিন্তে।'
                  : 'Share heartfelt text, voice notes, photos, and videos seamlessly inside your private chat thread.'}
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {lang === 'bn' ? 'সাথে সাথে রিপ্লাই ও অ্যালার্ট' : 'Instant Replies & Alerts'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn'
                  ? 'মেসেজ পাঠালেই দ্রুত উত্তর আর নোটিফিকেশন অ্যালার্ট, যেন কোনো মিষ্টি মুহূর্ত মিস না হয়।'
                  : 'Get instant responses and mobile notifications so you never miss a sweet moment.'}
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-rose-100 bg-rose-50/30">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-rose-400" />
            <span>
              {settings.pageName} · {lang === 'bn' ? 'নিরাপদ একান্ত কথোপকথন' : 'Secure Private Chat'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLang}
            className="hover:text-slate-800 transition-colors cursor-pointer"
          >
            {lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'}
          </button>
        </div>
      </footer>

      {/* Floating Messenger Launcher Button */}
      <button
        type="button"
        onClick={onOpenChatPopup}
        className="fixed bottom-safe right-4 sm:right-5 z-40 min-h-[48px] inline-flex items-center gap-2.5 px-4 py-3 text-sm font-semibold text-white bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-700 hover:to-pink-700 rounded-full shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
      >
        <MessageSquare className="w-4 h-4" />
        <span>{lang === 'bn' ? 'চ্যাট করো ফ্রি' : 'Chat Free'}</span>
      </button>
    </div>
  );
};
