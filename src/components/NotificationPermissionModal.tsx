import React, { useState } from 'react';
import { Bell, BellOff, CheckCircle2, RefreshCw, Volume2, X } from 'lucide-react';
import { Language } from '../types';
import { playMessageAlertTone, showLocalNotification } from '../utils/pushNotifications';

interface NotificationPermissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  permission: NotificationPermission | 'unsupported';
  lang: Language;
  enabling: boolean;
  pushSynced?: boolean;
  onRetryPermission: () => Promise<NotificationPermission | 'unsupported'>;
}

export const NotificationPermissionModal: React.FC<NotificationPermissionModalProps> = ({
  isOpen,
  onClose,
  permission,
  lang,
  enabling,
  pushSynced = false,
  onRetryPermission,
}) => {
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  if (!isOpen) return null;

  const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

  const handleRetryClick = async () => {
    setStatusFeedback(null);
    const next = await onRetryPermission();
    if (next === 'granted') {
      playMessageAlertTone();
      void showLocalNotification({
        title: 'BartaConnect',
        body:
          lang === 'bn'
            ? 'টেস্ট সফল! এখন থেকে মেসেজ এলেই মোবাইলে নোটিফিকেশন পাবেন।'
            : 'Test sofol! Ekhon theke message elei mobile-e notification paben.',
        tag: 'notif-test-check',
      });
      setStatusFeedback(
        lang === 'bn'
          ? 'নোটিফিকেশন ও ব্যাকগ্রাউন্ড পুশ সফলভাবে সিঙ্ক হয়েছে!'
          : 'Notification o background push sofolbhabe sync hoyeche!',
      );
    } else if (next === 'denied') {
      setStatusFeedback(
        lang === 'bn'
          ? 'ব্রাউজার এখনো নোটিফিকেশন ব্লক করে রেখেছে — উপরে ব্রাউজার সেটিংস (Lock আইকন) থেকে Notifications -> Allow করে পেজটি রিলোড করুন।'
          : 'Browser ekhono notification block kore rekheche — upore browser settings (Lock icon) theke Notifications -> Allow kore page reload korun.',
      );
    } else if (next === 'unsupported') {
      setStatusFeedback(
        lang === 'bn'
          ? 'এই ব্রাউজারে সিস্টেম নোটিফিকেশন সাপোর্ট করে না, তবে চ্যাট খোলা থাকলে সাউন্ড ও ইন-অ্যাপ অ্যালার্ট চালু থাকবে।'
          : 'Ei browser-e system notification support kore na, tobe chat khola thakle sound o in-app alert chalu thakbe.',
      );
    }
  };

  const handleTestSound = () => {
    playMessageAlertTone();
    if (permission === 'granted') {
      void showLocalNotification({
        title: 'BartaConnect',
        body:
          lang === 'bn'
            ? 'সাউন্ড ও মোবাইল নোটিফিকেশন টেস্ট!'
            : 'Sound o mobile notification test!',
        tag: `notif-sound-test-${Date.now()}`,
      });
    }
    setStatusFeedback(
      lang === 'bn'
        ? 'সাউন্ড অ্যালার্ট চালু আছে! নতুন মেসেজ এলেই এই টোন বাজবে।'
        : 'Sound alert chalu ache! Notun message elei ei tone bajbe.',
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                permission === 'denied'
                  ? 'bg-amber-50 text-amber-600'
                  : permission === 'granted'
                    ? 'bg-emerald-50 text-emerald-600'
                    : 'bg-blue-50 text-blue-600'
              }`}
            >
              {permission === 'denied' ? (
                <BellOff className="w-5 h-5" />
              ) : permission === 'granted' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <Bell className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {permission === 'denied'
                  ? lang === 'bn'
                    ? 'নোটিফিকেশন ব্লক করা আছে'
                    : 'Notification block kora ache'
                  : permission === 'granted'
                    ? lang === 'bn'
                      ? 'মোবাইল নোটিফিকেশন স্ট্যাটাস'
                      : 'Mobile Notification Status'
                    : lang === 'bn'
                      ? 'মোবাইল নোটিফিকেশন চালু করুন'
                      : 'Mobile Notification chalu korun'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {lang === 'bn'
                  ? 'নতুন মেসেজ আসার সাথে সাথে মোবাইলে/ডেস্কটপে অ্যালার্ট পান'
                  : 'Notun message ashar sathe sathe mobile/desktop-e alert pan'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Bondho korun'}
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5 leading-relaxed">
          {permission === 'denied' ? (
            <>
              <p className="font-semibold text-slate-900">
                {lang === 'bn'
                  ? 'কেন ব্রাউজারের পপআপ আসেনি ও কিভাবে চালু করবেন:'
                  : 'Keno browser popup aseni ebong kibhabe chalu korben:'}
              </p>
              <p>
                {lang === 'bn'
                  ? '১. আগে "Block" হয়ে থাকায় ব্রাউজার নিজে থেকে আর পপআপ দেয় না। অ্যাড্রেস বারের বামের তালা (Lock) বা ফোনের App Settings -> Notifications চালু করুন।'
                  : '1. Age "Block" hoye thakay browser nije theke ar popup dey na. Address bar-er Lock ba phone-er App Settings -> Notifications chalu korun.'}
              </p>
              <p>
                {lang === 'bn'
                  ? '২. Notifications -> Allow সিলেক্ট করুন এবং নিচের "আবার অনুমতি চেষ্টা করুন" বাটনে ক্লিক করুন।'
                  : '2. Notifications -> Allow select kore nicher button-e click korun.'}
              </p>
              {isInIframe && (
                <p className="text-blue-700 font-medium pt-0.5">
                  {lang === 'bn'
                    ? 'টিপস: প্রিভিউ ফ্রেমের ভেতর ব্রাউজার অনেক সময় নোটিফিকেশন আটকে দেয়—সরাসরি ডাউনলোড করা অ্যাপ বা ব্রাউজার ট্যাবে খুললে সহজেই Allow পপআপ আসবে।'
                    : 'Tips: Preview frame-er bhetor browser onnek somoy notification atke dey — direct browser tab ba app-e khulle sohojei Allow popup asbe.'}
                </p>
              )}
            </>
          ) : permission === 'granted' ? (
            <>
              <p className="font-semibold text-emerald-800">
                {lang === 'bn'
                  ? 'ব্রাউজার নোটিফিকেশন পারমিশন: চালু (Allowed)'
                  : 'Browser Notification Permission: Chalu (Allowed)'}
              </p>
              <p>
                {pushSynced
                  ? lang === 'bn'
                    ? 'ব্যাকগ্রাউন্ড পুশ সার্ভারের সাথে সংযুক্ত আছে। অ্যাপ বন্ধ থাকলেও মেসেজ এলে ফোনে নোটিফিকেশন আসবে।'
                    : 'Background push server-er sathe jukto ache. App bondho thakleo message ele phone-e notification asbe.'
                  : lang === 'bn'
                    ? 'ইন-অ্যাপ অ্যালার্ট চালু আছে। নিচের "পুশ সিঙ্ক করুন" বাটনে ক্লিক করে ব্যাকগ্রাউন্ড পুশ রিফ্রেশ করে নিন (ফোন লক থাকলেও মেসেজ আসার জন্য)।'
                    : 'In-app alert chalu ache. Nicher "Push Sync o Test" button-e click kore background push refresh kore nin.'}
              </p>
            </>
          ) : (
            <p>
              {lang === 'bn'
                ? 'অ্যাপ বন্ধ বা ফোন লক থাকলেও অ্যাডমিনের মেসেজ পেতে নিচের বাটনে ক্লিক করে ব্রাউজার পপআপে Allow দিন।'
                : 'App bondho ba phone lock thakleo message pete nicher button-e click kore Allow din.'}
            </p>
          )}
        </div>

        {statusFeedback && (
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
            {statusFeedback}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => void handleRetryClick()}
            disabled={enabling}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${enabling ? 'animate-spin' : ''}`} />
            <span>
              {enabling
                ? lang === 'bn'
                  ? 'চালু হচ্ছে...'
                  : 'Chalu hochhe...'
                : permission === 'granted'
                  ? lang === 'bn'
                    ? 'পুশ সিঙ্ক ও টেস্ট'
                    : 'Push Sync o Test'
                  : lang === 'bn'
                    ? 'নোটিফিকেশন চালু করুন'
                    : 'Notification Chalu Korun'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleTestSound}
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            <span>{lang === 'bn' ? 'সাউন্ড টেস্ট করুন' : 'Sound Test Korun'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
