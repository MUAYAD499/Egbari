import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Settings,
  MessageSquareText,
  Megaphone,
  RefreshCw,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { api } from './api';
import { AuthGate } from './components/AuthGate';
import { BroadcastPanel } from './components/BroadcastPanel';
import { ConnectionSettings } from './components/ConnectionSettings';
import { MessagesEditor } from './components/MessagesEditor';
import { StatsAndSubscribers } from './components/StatsAndSubscribers';
import type { AuthStatusResponse, OverviewResponse } from './types';

type TabKey = 'overview' | 'connection' | 'messages' | 'broadcast';

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  Icon: typeof Users;
}> = [
  { key: 'overview', label: 'الإحصائيات والمشتركون', Icon: Users },
  { key: 'connection', label: 'إعدادات الربط والتشغيل', Icon: Settings },
  { key: 'messages', label: 'إدارة النصوص والرسائل', Icon: MessageSquareText },
  { key: 'broadcast', label: 'التعميم للمجموعات', Icon: Megaphone },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const showFeedback = useCallback(
    (type: 'success' | 'error', text: string) => {
      setFeedback({ type, text });
      setTimeout(() => {
        setFeedback((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    },
    [],
  );

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      showFeedback('error', 'تعذر الاتصال بالخادم.');
    } finally {
      setLoading(false);
    }
  }, [showFeedback]);

  const loadOverview = useCallback(
    async (authToken: string, silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const data = await api.getOverview(authToken);
        setOverview(data);
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status === 401) {
          setToken(null);
          setOverview(null);
          showFeedback('error', 'انتهت جلسة الدخول، يرجى تسجيل الدخول مجدداً.');
        } else if (!silent) {
          showFeedback(
            'error',
            err instanceof Error ? err.message : 'تعذر تحميل البيانات.',
          );
        }
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [showFeedback],
  );

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (!token) return;
    loadOverview(token);
    const interval = setInterval(() => {
      loadOverview(token, true);
    }, 15_000);
    return () => clearInterval(interval);
  }, [token, loadOverview]);

  const handleAuthenticated = (newToken: string) => {
    setToken(newToken);
    setAuthStatus((prev) => (prev ? { ...prev, needsSetup: false } : prev));
  };

  const handleLogout = () => {
    setToken(null);
    setOverview(null);
  };

  const handleSaveConnection = async (
    payload: Parameters<typeof api.saveConnectionSettings>[1],
  ) => {
    if (!token) return;
    try {
      await api.saveConnectionSettings(token, payload);
      await loadOverview(token, true);
      showFeedback('success', 'تم حفظ الإعدادات وتحديث حالة البوتين بنجاح.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر حفظ الإعدادات.',
      );
    }
  };

  const handleRestartBots = async () => {
    if (!token) return;
    try {
      await api.restartBots(token);
      await loadOverview(token, true);
      showFeedback('success', 'تم تشغيل / إعادة تشغيل البوتين.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر تشغيل البوتين.',
      );
    }
  };

  const handleStopBots = async () => {
    if (!token) return;
    try {
      await api.stopBots(token);
      await loadOverview(token, true);
      showFeedback('success', 'تم إيقاف البوتين.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر إيقاف البوتين.',
      );
    }
  };

  const handleSaveMessages = async (
    payload: Parameters<typeof api.saveMessages>[1],
  ) => {
    if (!token) return;
    try {
      await api.saveMessages(token, payload);
      await loadOverview(token, true);
      showFeedback('success', 'تم حفظ نصوص الرسائل التلقائية بنجاح.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر حفظ الرسائل.',
      );
    }
  };

  const handleSendBroadcast = async (
    payload: Parameters<typeof api.sendBroadcast>[1],
  ) => {
    if (!token) {
      throw new Error('غير مصرح');
    }
    try {
      const res = await api.sendBroadcast(token, payload);
      await loadOverview(token, true);
      showFeedback(
        'success',
        `تم إرسال التعميم: نجح في ${res.successCount} من أصل ${res.totalGroups} مجموعة.`,
      );
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل إرسال التعميم.';
      showFeedback('error', msg);
      throw err;
    }
  };

  const handleDeleteGroup = async (chatId: string) => {
    if (!token) return;
    try {
      await api.deleteGroup(token, chatId);
      await loadOverview(token, true);
      showFeedback('success', 'تمت إزالة المجموعة من السجل.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر حذف المجموعة.',
      );
    }
  };

  const handleVerifyPending = async (userId: string) => {
    if (!token) return;
    try {
      await api.verifyPendingMember(token, userId);
      await loadOverview(token, true);
      showFeedback('success', 'تم تفعيل العضو يدوياً في قاعدة البيانات.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر تفعيل العضو.',
      );
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!token) return;
    try {
      await api.removeMember(token, userId);
      await loadOverview(token, true);
      showFeedback('success', 'تم حذف السجل بنجاح.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر حذف السجل.',
      );
    }
  };

  const handleChangePassword = async (currentPass: string, newPass: string) => {
    if (!token) return;
    try {
      await api.changePassword(token, currentPass, newPass);
      showFeedback('success', 'تم تحديث كلمة مرور الإدارة بنجاح.');
    } catch (err) {
      showFeedback(
        'error',
        err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور.',
      );
    }
  };

  if (loading || !authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        جاري تهيئة لوحة الإدارة...
      </div>
    );
  }

  if (!token) {
    return (
      <AuthGate
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((item) => item.key === activeTab)!;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Right Sidebar (RTL Start) */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-l border-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-slate-200 flex items-center justify-between">
          <h1 className="text-base font-bold text-slate-900 whitespace-nowrap">
            إدارة بوتي تليجرام
          </h1>
          <button
            type="button"
            onClick={handleLogout}
            className="lg:hidden h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-red-700 border border-slate-200 rounded-md inline-flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>

        <nav
          aria-label="القائمة الرئيسية"
          className="p-3 flex lg:flex-col gap-1 overflow-x-auto"
        >
          {NAV_ITEMS.map(({ key, label, Icon }) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`h-10 px-3.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-50 text-sky-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block mt-auto p-4 border-t border-slate-200">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-10 px-3 text-xs font-medium text-slate-700 hover:text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-400 whitespace-nowrap hidden sm:inline">
              لوحة التحكم
            </span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <h2 className="font-semibold text-slate-900 truncate">
              {currentNav.label}
            </h2>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => loadOverview(token)}
            className="h-9 px-3.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>تحديث البيانات</span>
          </button>
        </header>

        {/* Feedback Banner */}
        {feedback && (
          <div className="px-6 pt-4">
            <div
              role="status"
              className={`px-4 py-3 rounded-lg border text-sm flex items-center gap-2.5 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="p-6 max-w-6xl w-full mx-auto">
          {!overview ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              جاري تحميل البيانات...
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <StatsAndSubscribers
                  overview={overview}
                  onVerifyPending={handleVerifyPending}
                  onRemoveMember={handleRemoveMember}
                  onGoToSettings={() => setActiveTab('connection')}
                />
              )}

              {activeTab === 'connection' && (
                <ConnectionSettings
                  settings={overview.settings}
                  bots={overview.bots}
                  envManagedPassword={authStatus.envManaged}
                  onSaveConnection={handleSaveConnection}
                  onRestartBots={handleRestartBots}
                  onStopBots={handleStopBots}
                  onChangePassword={handleChangePassword}
                />
              )}

              {activeTab === 'messages' && (
                <MessagesEditor
                  settings={overview.settings}
                  onSaveMessages={handleSaveMessages}
                />
              )}

              {activeTab === 'broadcast' && (
                <BroadcastPanel
                  groups={overview.groups}
                  broadcasts={overview.broadcasts}
                  bot1={overview.bots.bot1}
                  onSendBroadcast={handleSendBroadcast}
                  onDeleteGroup={handleDeleteGroup}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
