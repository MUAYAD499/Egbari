import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  PowerOff,
  Search,
  UserCheck,
  Trash2,
} from 'lucide-react';
import type {
  BotRunStatus,
  OverviewResponse,
  SingleBotRuntime,
} from '../types';

interface StatsAndSubscribersProps {
  overview: OverviewResponse;
  onVerifyPending: (userId: string) => Promise<void>;
  onRemoveMember: (userId: string) => Promise<void>;
  onGoToSettings: () => void;
}

type MemberFilter = 'all' | 'verified' | 'pending';

interface CombinedMemberRow {
  userId: string;
  fullName: string;
  username: string;
  status: 'verified' | 'pending';
  dateIso: string;
  contextText: string;
}

function formatArabicDate(iso: string): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getStatusDisplay(status: BotRunStatus): {
  label: string;
  textClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (status) {
    case 'running':
      return {
        label: 'متصل ويعمل',
        textClass: 'text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'starting':
      return {
        label: 'جاري التشغيل',
        textClass: 'text-amber-700',
        Icon: Clock,
      };
    case 'error':
      return {
        label: 'خطأ في الاتصال',
        textClass: 'text-red-700',
        Icon: AlertTriangle,
      };
    default:
      return {
        label: 'متوقف',
        textClass: 'text-slate-500',
        Icon: PowerOff,
      };
  }
}

const BotStatusSummary: React.FC<{
  title: string;
  role: string;
  bot: SingleBotRuntime;
  onConfigure: () => void;
}> = ({ title, role, bot, onConfigure }) => {
  const { label, textClass, Icon } = getStatusDisplay(bot.status);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{role}</p>
        </div>
        <div
          className={`flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${textClass}`}
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span>{label}</span>
        </div>
      </div>

      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
        <div className="text-slate-600 truncate">
          {bot.username ? (
            <span className="font-mono text-slate-900" dir="ltr">
              @{bot.username}
            </span>
          ) : (
            <span className="text-slate-400">لم يتم ربط التوكن بعد</span>
          )}
        </div>
        {bot.status !== 'running' && (
          <button
            type="button"
            onClick={onConfigure}
            className="text-sky-700 hover:text-sky-800 font-medium whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline"
          >
            ضبط الربط
          </button>
        )}
      </div>

      {bot.lastError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 break-words">
          {bot.lastError}
        </p>
      )}
    </div>
  );
};

export const StatsAndSubscribers: React.FC<StatsAndSubscribersProps> = ({
  overview,
  onVerifyPending,
  onRemoveMember,
  onGoToSettings,
}) => {
  const [filter, setFilter] = useState<MemberFilter>('all');
  const [search, setSearch] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const combinedRows = useMemo<CombinedMemberRow[]>(() => {
    const verified: CombinedMemberRow[] = overview.subscribers.map((s) => ({
      userId: s.user_id,
      fullName:
        [s.first_name, s.last_name].filter(Boolean).join(' ').trim() ||
        'مشترك بدون اسم',
      username: s.username,
      status: 'verified',
      dateIso: s.subscribed_at,
      contextText: 'مشترك مؤكد عبر البوت الثاني',
    }));

    const pending: CombinedMemberRow[] = overview.pendingMembers.map((p) => ({
      userId: p.user_id,
      fullName:
        [p.first_name, p.last_name].filter(Boolean).join(' ').trim() ||
        'عضو غير مفعل',
      username: p.username,
      status: 'pending',
      dateIso: p.last_seen_at,
      contextText: p.group_title
        ? `معلق · ${p.group_title}`
        : 'بانتظار التفعيل عبر البوت الثاني',
    }));

    const all = [...verified, ...pending].sort(
      (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime(),
    );

    return all.filter((row) => {
      if (filter !== 'all' && row.status !== filter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.username.toLowerCase().includes(q) ||
        row.userId.toLowerCase().includes(q)
      );
    });
  }, [overview.subscribers, overview.pendingMembers, filter, search]);

  const handleVerify = async (userId: string) => {
    setBusyUserId(userId);
    try {
      await onVerifyPending(userId);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemove = async (userId: string) => {
    setBusyUserId(userId);
    try {
      await onRemoveMember(userId);
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4 Tabular KPI Cells */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">إجمالي المجموعات النشطة</p>
          <p className="text-3xl font-bold text-slate-900 mt-2 tabular-nums">
            {overview.stats.totalGroups}
          </p>
          <p className="text-xs text-slate-500 mt-1">مسجلة لدى البوت الأول</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">المشتركون المؤكدون</p>
          <p className="text-3xl font-bold text-emerald-700 mt-2 tabular-nums">
            {overview.stats.totalSubscribers}
          </p>
          <p className="text-xs text-slate-500 mt-1">مفعلون عبر البوت الثاني</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">الأعضاء المعلقون</p>
          <p className="text-3xl font-bold text-amber-700 mt-2 tabular-nums">
            {overview.stats.totalPending}
          </p>
          <p className="text-xs text-slate-500 mt-1">بانتظار الضغط على /start</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">مدة تشغيل الخادم</p>
          <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums font-mono">
            {overview.uptimeFormatted}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {overview.stats.totalBroadcasts} تعميم منشور
          </p>
        </div>
      </div>

      {/* Live Bot Connection Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <BotStatusSummary
          title="البوت الأول (مراقبة المجموعات والتعميم)"
          role="يرسل الترحيب داخل المجموعة ويراقب الرسائل وينشر التعميم"
          bot={overview.bots.bot1}
          onConfigure={onGoToSettings}
        />
        <BotStatusSummary
          title="البوت الثاني (التحقق والتواصل المباشر)"
          role="يوثق المشتركين عبر /start ويحول الرسائل لحساب الأدمن"
          bot={overview.bots.bot2}
          onConfigure={onGoToSettings}
        />
      </div>

      {/* Subscribers & Pending Table */}
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              سجل المشتركين والأعضاء المعلقين
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              متابعة فورية لحالة تفعيل الأعضاء في قاعدة البيانات المشتركة
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالاسم، اليوزر، أو الآي دي..."
                className="h-10 w-full sm:w-64 pr-9 pl-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>

            {/* Interactive Segmented Filter */}
            <div
              role="group"
              aria-label="تصفية الأعضاء"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
            >
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                الكل ({overview.subscribers.length + overview.pendingMembers.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('verified')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'verified'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                المؤكدون ({overview.subscribers.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('pending')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === 'pending'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                المعلقون ({overview.pendingMembers.length})
              </button>
            </div>
          </div>
        </div>

        {combinedRows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {search
                ? 'لا توجد نتائج مطابقة للبحث الحالي.'
                : 'لا يوجد مشتركون أو أعضاء معلقون مسجلون بعد.'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              بمجرد تشغيل البوتين ودخول الأعضاء للمجموعة أو الضغط على /start ستظهر بياناتهم هنا تلقائياً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">الاسم</th>
                  <th className="py-3 px-4 whitespace-nowrap">اسم المستخدم</th>
                  <th className="py-3 px-4 whitespace-nowrap">المعرف (ID)</th>
                  <th className="py-3 px-4 whitespace-nowrap">الحالة</th>
                  <th className="py-3 px-4 whitespace-nowrap">تاريخ التسجيل / النشاط</th>
                  <th className="py-3 px-4 whitespace-nowrap text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {combinedRows.map((row) => (
                  <tr
                    key={`${row.status}-${row.userId}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4 font-medium text-slate-900">
                      <div>{row.fullName}</div>
                      <div className="text-xs font-normal text-slate-500">
                        {row.contextText}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-mono text-xs" dir="ltr">
                      {row.username ? `@${row.username}` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
                      {row.userId}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.status === 'verified' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>مشترك مؤكد</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>معلق</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatArabicDate(row.dateIso)}
                    </td>
                    <td className="py-3 px-4 text-left whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {row.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyUserId === row.userId}
                            onClick={() => handleVerify(row.userId)}
                            title="تفعيل يدوي"
                            className="h-8 px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 border border-emerald-200 rounded-md inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>تفعيل</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyUserId === row.userId}
                          onClick={() => handleRemove(row.userId)}
                          title="حذف من السجل"
                          className="h-8 px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-md inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
