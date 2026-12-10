import React, { useEffect, useState } from 'react';
import { Save, RotateCcw } from 'lucide-react';
import type { DashboardSettings } from '../types';

interface MessagesEditorProps {
  settings: DashboardSettings;
  onSaveMessages: (payload: {
    welcomeMessage: string;
    forceSubscribeMessage: string;
    privateWelcomeMessage: string;
  }) => Promise<void>;
}

export const MessagesEditor: React.FC<MessagesEditorProps> = ({
  settings,
  onSaveMessages,
}) => {
  const [welcomeMessage, setWelcomeMessage] = useState(settings.welcomeMessage);
  const [forceSubscribeMessage, setForceSubscribeMessage] = useState(
    settings.forceSubscribeMessage,
  );
  const [privateWelcomeMessage, setPrivateWelcomeMessage] = useState(
    settings.privateWelcomeMessage,
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setWelcomeMessage(settings.welcomeMessage);
    setForceSubscribeMessage(settings.forceSubscribeMessage);
    setPrivateWelcomeMessage(settings.privateWelcomeMessage);
  }, [
    settings.welcomeMessage,
    settings.forceSubscribeMessage,
    settings.privateWelcomeMessage,
  ]);

  const insertVariable = (
    setter: React.Dispatch<React.SetStateAction<string>>,
  ) => {
    setter((prev) =>
      prev.endsWith(' ') || prev === '' ? `${prev}{name}` : `${prev} {name}`,
    );
  };

  const handleResetDefaults = () => {
    setWelcomeMessage(
      'أهلاً بك يا {name} في مجموعتنا! نتمنى لك وقتاً مفيداً وممتعاً معنا.',
    );
    setForceSubscribeMessage(
      'عذراً {name}، يجب عليك تفعيل حسابك عبر خاص البوت أولاً لتتمكن من إرسال الرسائل في المجموعة.',
    );
    setPrivateWelcomeMessage(
      'مرحباً بك يا {name}!\nتم تفعيل حسابك بنجاح، يمكنك الآن المشاركة والكتابة في جميع المجموعات بشكل طبيعي.\nإذا كان لديك أي استفسار يمكنك إرسال رسالتك هنا وسيتواصل معك المشرف مباشرة.',
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveMessages({
        welcomeMessage,
        forceSubscribeMessage,
        privateWelcomeMessage,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              إدارة النصوص والرسائل التلقائية
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يمكنك استخدام المتغير{' '}
              <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                {'{name}'}
              </code>{' '}
              لإدراج اسم العضو مع منشن مباشر له
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة النصوص الافتراضية</span>
          </button>
        </div>

        {/* 1. Group Welcome Message */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="welcome-msg"
              className="text-sm font-semibold text-slate-900"
            >
              1. رسالة الترحيب داخل المجموعة فقط
            </label>
            <button
              type="button"
              onClick={() => insertVariable(setWelcomeMessage)}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              + إدراج {'{name}'}
            </button>
          </div>
          <textarea
            id="welcome-msg"
            rows={3}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
          />
          <p className="text-xs text-slate-500">
            تُرسل داخل المجموعة فقط عند انضمام عضو جديد مع منشن له، وتُحذف تلقائياً بعد 30 ثانية.
          </p>
        </div>

        {/* 2. Force Subscribe Warning Message */}
        <div className="space-y-2 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="force-msg"
              className="text-sm font-semibold text-slate-900"
            >
              2. رسالة التحذير والإجبار عند محاولة الإرسال قبل التفعيل
            </label>
            <button
              type="button"
              onClick={() => insertVariable(setForceSubscribeMessage)}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              + إدراج {'{name}'}
            </button>
          </div>
          <textarea
            id="force-msg"
            rows={3}
            value={forceSubscribeMessage}
            onChange={(e) => setForceSubscribeMessage(e.target.value)}
            className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
          />
          <p className="text-xs text-slate-500">
            تظهر مع زر ينقل العضو لخاص نفس البوت بعد حذف رسالته، وتُحذف رسالة التنبيه تلقائياً بعد 15 ثانية.
          </p>
        </div>

        {/* 3. Private /start Welcome Message */}
        <div className="space-y-2 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="private-msg"
              className="text-sm font-semibold text-slate-900"
            >
              3. رسالة الترحيب التلقائية في الخاص عند ضغط /start
            </label>
            <button
              type="button"
              onClick={() => insertVariable(setPrivateWelcomeMessage)}
              className="text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              + إدراج {'{name}'}
            </button>
          </div>
          <textarea
            id="private-msg"
            rows={4}
            value={privateWelcomeMessage}
            onChange={(e) => setPrivateWelcomeMessage(e.target.value)}
            className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
          />
          <p className="text-xs text-slate-500">
            تُرسل فوراً في الخاص بمجرد دخول العضو للبوت والضغط على /start وتفعيل حسابه.
          </p>
        </div>

        <div className="pt-4 border-t border-slate-100 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="h-11 px-6 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ النصوص'}</span>
          </button>
        </div>
      </section>
    </form>
  );
};
