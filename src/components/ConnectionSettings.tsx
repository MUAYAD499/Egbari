import React, { useEffect, useState } from 'react';
import {
  Play,
  RotateCw,
  Square,
  Save,
  Copy,
  Check,
  KeyRound,
} from 'lucide-react';
import type { DashboardSettings, SingleBotRuntime } from '../types';

interface ConnectionSettingsProps {
  settings: DashboardSettings;
  bot: SingleBotRuntime;
  envManagedPassword: boolean;
  onSaveConnection: (payload: {
    botToken?: string;
    clearBotToken?: boolean;
    apiId?: string;
    apiHash?: string;
    clearApiHash?: boolean;
    adminId?: string;
    autoStart?: boolean;
  }) => Promise<void>;
  onRestartBot: () => Promise<void>;
  onStopBot: () => Promise<void>;
  onChangePassword: (currentPass: string, newPass: string) => Promise<void>;
}

export const ConnectionSettings: React.FC<ConnectionSettingsProps> = ({
  settings,
  bot,
  envManagedPassword,
  onSaveConnection,
  onRestartBot,
  onStopBot,
  onChangePassword,
}) => {
  const [botToken, setBotToken] = useState('');
  const [adminId, setAdminId] = useState(settings.adminId || '');
  const [apiId, setApiId] = useState(settings.apiId || '');
  const [apiHash, setApiHash] = useState('');
  const [saving, setSaving] = useState(false);
  const [botActionLoading, setBotActionLoading] = useState(false);

  useEffect(() => {
    setAdminId(settings.adminId || '');
    setApiId(settings.apiId || '');
  }, [settings.adminId, settings.apiId]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : '';
  const pingUrl = `${origin}/ping`;
  const healthUrl = `${origin}/health`;

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEndpoint(key);
      setTimeout(() => setCopiedEndpoint(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConnection({
        botToken: botToken.trim() || undefined,
        adminId: adminId.trim(),
        apiId: apiId.trim(),
        apiHash: apiHash.trim() || undefined,
        autoStart: true,
      });
      setBotToken('');
      setApiHash('');
    } finally {
      setSaving(false);
    }
  };

  const handleClearToken = async () => {
    setSaving(true);
    try {
      await onSaveConnection({
        clearBotToken: true,
        autoStart: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRestart = async () => {
    setBotActionLoading(true);
    try {
      await onRestartBot();
    } finally {
      setBotActionLoading(false);
    }
  };

  const handleStop = async () => {
    setBotActionLoading(true);
    try {
      await onStopBot();
    } finally {
      setBotActionLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || newPassword.length < 6) return;
    setPasswordLoading(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Main Connection Form */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              إعدادات الربط وتشغيل البوت
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              أدخل توكن البوت (BOT_TOKEN) ومعرف حسابك على تليجرام ليبدأ البوت عمله في المجموعات والخاص تلقائياً
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={botActionLoading}
              onClick={handleRestart}
              className="h-10 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              {bot.status === 'running' ? (
                <>
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>إعادة تشغيل البوت</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>تشغيل البوت</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={botActionLoading}
              onClick={handleStop}
              className="h-10 px-4 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 border border-slate-300 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              <span>إيقاف البوت</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Single BOT_TOKEN */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="bot-token"
                  className="text-sm font-medium text-slate-800"
                >
                  توكن البوت (BOT_TOKEN)
                </label>
                {settings.hasBotToken && (
                  <button
                    type="button"
                    onClick={handleClearToken}
                    className="text-xs text-red-600 hover:text-red-700"
                  >
                    مسح المحفوظ
                  </button>
                )}
              </div>
              <input
                id="bot-token"
                type="password"
                dir="ltr"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={
                  settings.hasBotToken
                    ? `محفوظ: ${settings.botTokenMasked} (اتركه فارغاً للإبقاء عليه)`
                    : '123456789:AAH...'
                }
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
              <p className="text-xs text-slate-500 mt-1">
                {bot.username
                  ? `المعرف النشط: @${bot.username}`
                  : 'يُضاف البوت كمشرف في المجموعات مع صلاحية حذف الرسائل، كما يستقبل الأعضاء في الخاص'}
              </p>
            </div>

            {/* ADMIN_ID */}
            <div>
              <label
                htmlFor="admin-id"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                معرف حساب المشرف على تليجرام (ADMIN_ID)
              </label>
              <input
                id="admin-id"
                type="text"
                dir="ltr"
                value={adminId}
                onChange={(e) => setAdminId(e.target.value)}
                placeholder="مثال: 512345678"
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
              <p className="text-xs text-slate-500 mt-1">
                يستقبل رسائل الأعضاء من خاص البوت ويستطيع الرد عليها مباشرة بالرد (Reply)
              </p>
            </div>

            {/* API_ID & API_HASH (Optional) */}
            <div>
              <label
                htmlFor="api-id"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                API_ID (اختياري)
              </label>
              <input
                id="api-id"
                type="text"
                dir="ltr"
                value={apiId}
                onChange={(e) => setApiId(e.target.value)}
                placeholder="اختياري"
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>

            <div>
              <label
                htmlFor="api-hash"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                API_HASH (اختياري)
              </label>
              <input
                id="api-hash"
                type="password"
                dir="ltr"
                value={apiHash}
                onChange={(e) => setApiHash(e.target.value)}
                placeholder={
                  settings.hasApiHash ? settings.apiHashMasked : 'اختياري'
                }
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={saving}
              className="h-11 px-6 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ والتشغيل...' : 'حفظ وتشغيل البوت تلقائياً'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* UptimeRobot & Render Monitoring Endpoints */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900">
          روابط المراقبة والتنشيط (UptimeRobot و Render)
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          أضف أحد المسارين التاليين في خدمة UptimeRobot بنوع HTTP(s) لإبقاء الخدمة نشطة دون توقف
        </p>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">مسار التنشيط السريع</div>
              <div className="text-xs font-mono text-slate-900 truncate mt-0.5" dir="ltr">
                {pingUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(pingUrl, 'ping')}
              className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 inline-flex items-center gap-1 shrink-0"
            >
              {copiedEndpoint === 'ping' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">مسار فحص الصحة (Health Check)</div>
              <div className="text-xs font-mono text-slate-900 truncate mt-0.5" dir="ltr">
                {healthUrl}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(healthUrl, 'health')}
              className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 inline-flex items-center gap-1 shrink-0"
            >
              {copiedEndpoint === 'health' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Change Admin Password */}
      {!envManagedPassword && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4">
            <KeyRound className="w-4 h-4 text-slate-600" />
            <h3 className="text-base font-semibold text-slate-900">
              تغيير كلمة مرور لوحة الإدارة
            </h3>
          </div>

          <form
            onSubmit={handlePasswordSubmit}
            className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end"
          >
            <div>
              <label
                htmlFor="current-pass"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                كلمة المرور الحالية
              </label>
              <input
                id="current-pass"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
            <div>
              <label
                htmlFor="new-pass"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                كلمة المرور الجديدة (6 أحرف فأكثر)
              </label>
              <input
                id="new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={
                  passwordLoading || !currentPassword || newPassword.length < 6
                }
                className="h-10 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                {passwordLoading ? 'جاري التحديث...' : 'تحديث كلمة المرور'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
};
