import React, { useState } from 'react';
import { Send, Trash2, CheckCircle2, XCircle, Image as ImageIcon } from 'lucide-react';
import type {
  BroadcastRecord,
  BroadcastResultDetail,
  GroupRecord,
  SingleBotRuntime,
} from '../types';

interface BroadcastPanelProps {
  groups: GroupRecord[];
  broadcasts: BroadcastRecord[];
  bot1: SingleBotRuntime;
  onSendBroadcast: (payload: {
    message: string;
    imageUrl?: string;
  }) => Promise<{
    totalGroups: number;
    successCount: number;
    failedCount: number;
    details: BroadcastResultDetail[];
  }>;
  onDeleteGroup: (chatId: string) => Promise<void>;
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const BroadcastPanel: React.FC<BroadcastPanelProps> = ({
  groups,
  broadcasts,
  bot1,
  onSendBroadcast,
  onDeleteGroup,
}) => {
  const [message, setMessage] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<{
    totalGroups: number;
    successCount: number;
    failedCount: number;
    details: BroadcastResultDetail[];
  } | null>(null);
  const [deletingGroupId, setDeletingGroupId] = useState<string | null>(null);

  const activeGroups = groups.filter((g) => g.is_active === 1);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    try {
      const res = await onSendBroadcast({
        message: message.trim(),
        imageUrl: imageUrl.trim() || undefined,
      });
      setLastResult(res);
      setMessage('');
      setImageUrl('');
    } finally {
      setSending(false);
    }
  };

  const handleRemoveGroup = async (chatId: string) => {
    setDeletingGroupId(chatId);
    try {
      await onDeleteGroup(chatId);
    } finally {
      setDeletingGroupId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Broadcast Form */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="pb-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              إرسال تعميم إلى جميع المجموعات
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              يقوم البوت الأول بنشر رسالتك في كافة المجموعات النشطة المسجلة (
              <span className="tabular-nums font-medium text-slate-700">
                {activeGroups.length}
              </span>{' '}
              مجموعة)
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="broadcast-image"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                رابط الصورة (اختياري)
              </label>
              <div className="relative">
                <ImageIcon className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="broadcast-image"
                  type="url"
                  dir="ltr"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://example.com/banner.jpg"
                  className="w-full h-10 pr-9 pl-3 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="broadcast-message"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                نص التعميم أو المنشور (يدعم تنسيق HTML مثل &lt;b&gt; و &lt;a&gt;)
              </label>
              <textarea
                id="broadcast-message"
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="اكتب هنا نص الرسالة التي تريد تعميمها في جميع المجموعات..."
                className="w-full p-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600"
              />
            </div>

            {bot1.status !== 'running' && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
                تنبيه: البوت الأول غير متصل حالياً. تأكد من إدخال التوكن وتشغيل البوت قبل إرسال التعميم.
              </p>
            )}

            <div className="flex items-center justify-between gap-4 pt-2">
              <span className="text-xs text-slate-500 tabular-nums">
                سيتم الإرسال إلى {activeGroups.length} مجموعة نشطة
              </span>
              <button
                type="submit"
                disabled={
                  sending ||
                  !message.trim() ||
                  bot1.status !== 'running' ||
                  activeGroups.length === 0
                }
                className="h-11 px-5 bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'جاري النشر...' : 'نشر التعميم الآن'}</span>
              </button>
            </div>
          </form>

          {lastResult && (
            <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-900">نتيجة آخر تعميم</span>
                <span className="text-xs text-slate-600 tabular-nums">
                  نجح {lastResult.successCount} · فشل {lastResult.failedCount} من أصل{' '}
                  {lastResult.totalGroups}
                </span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {lastResult.details.map((item) => (
                  <div
                    key={item.chatId}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-slate-50/50"
                  >
                    <span className="font-medium text-slate-800 truncate">
                      {item.title}
                    </span>
                    {item.ok ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم النشر</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-700 shrink-0">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{item.error || 'فشل الإرسال'}</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Registered Groups List */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl">
          <div className="p-5 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                المجموعات المسجلة
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                تُسجل تلقائياً بمجرد إضافة البوت الأول إليها
              </p>
            </div>
            <span className="text-sm font-bold text-slate-900 tabular-nums">
              {activeGroups.length}
            </span>
          </div>

          {groups.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                لا توجد مجموعات مسجلة بعد
              </p>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                أضف البوت الأول كمشرف في أي مجموعة أو مجموعة خارقة (Supergroup) ليظهر اسمها هنا تلقائياً.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {groups.map((group) => (
                <div
                  key={group.chat_id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {group.title}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5 tabular-nums">
                      <span className="font-mono" dir="ltr">
                        {group.chat_id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {group.is_active === 1 ? 'نشطة' : 'غير متاحة'}
                      </span>
                      {group.member_count > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{group.member_count} عضو</span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={deletingGroupId === group.chat_id}
                    onClick={() => handleRemoveGroup(group.chat_id)}
                    aria-label={`حذف ${group.title}`}
                    className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Broadcast History */}
      {broadcasts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl">
          <div className="p-5 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              سجل التعميمات السابقة
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {broadcasts.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm text-slate-900 line-clamp-2">
                    {item.message}
                  </p>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-2 tabular-nums">
                    <span>{formatDate(item.created_at)}</span>
                    {item.image_url && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>مرفق صورة</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                  تم الإرسال إلى {item.success_count} / {item.total_groups}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
