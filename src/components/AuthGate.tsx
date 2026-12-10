import React, { useState } from 'react';
import { Lock, ShieldCheck, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { api } from '../api';
import type { AuthStatusResponse } from '../types';

interface AuthGateProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (token: string) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  authStatus,
  onAuthenticated,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isSetup = authStatus.needsSetup;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSetup) {
      if (password.trim().length < 6) {
        setError('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
        return;
      }
      if (password !== confirmPassword) {
        setError('كلمتا المرور غير متطابقتين.');
        return;
      }
      setLoading(true);
      try {
        const res = await api.setupPassword(password);
        onAuthenticated(res.token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تعيين كلمة المرور.');
      } finally {
        setLoading(false);
      }
    } else {
      if (!password) {
        setError('يرجى إدخال كلمة المرور.');
        return;
      }
      setLoading(true);
      try {
        const res = await api.login(password);
        onAuthenticated(res.token);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'كلمة المرور غير صحيحة.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-700 shrink-0">
            {isSetup ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {isSetup ? 'إعداد كلمة مرور الإدارة' : 'لوحة إدارة بوتي تليجرام'}
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              {isSetup
                ? 'التشغيل الأول: اختر كلمة مرور لحماية لوحة التحكم'
                : 'أدخل كلمة المرور للوصول إلى الإعدادات والمشتركين'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-password"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              {isSetup ? 'كلمة المرور الجديدة' : 'كلمة المرور'}
            </label>
            <div className="relative">
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? '6 أحرف على الأقل' : '••••••••'}
                autoFocus
                className="w-full h-11 pr-3.5 pl-11 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {isSetup && (
            <div>
              <label
                htmlFor="confirm-password"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                تأكيد كلمة المرور
              </label>
              <input
                id="confirm-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد إدخال كلمة المرور"
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-sky-600 transition-colors"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 px-4 bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 whitespace-nowrap"
          >
            <span>
              {loading
                ? 'جاري التحقق...'
                : isSetup
                  ? 'حفظ كلمة المرور والدخول'
                  : 'تسجيل الدخول'}
            </span>
            {!loading && <ArrowLeft className="w-4 h-4" />}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
          {authStatus.envManaged
            ? 'يتم التحقق من كلمة المرور عبر متغير البيئة ADMIN_PASSWORD على الخادم.'
            : isSetup
              ? 'سيتم تشفير كلمة المرور وحفظها محلياً في قاعدة البيانات المشتركة للخادم.'
              : 'محمي بتشفير الجلسات على الخادم.'}
        </div>
      </div>
    </div>
  );
};
