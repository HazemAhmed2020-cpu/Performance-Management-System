import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { isDemoMode } from './api';
import { Button, Input } from '@/components/ui/primitives';

export default function LoginPage() {
  const { signIn, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) {
    return <div className="grid min-h-screen place-items-center"><Button onClick={() => navigate('/')}>الدخول للنظام</Button></div>;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="relative grid min-h-screen place-items-center p-4"
      style={{
        backgroundImage: "url('/splash.png')",
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* طبقة تعتيم فوق الخلفية لضمان وضوح النصوص */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-900/85 via-brand-900/75 to-brand-800/65 backdrop-blur-[2px]" />
      <div className="relative z-10 w-full max-w-sm">
        <div className="mb-6 text-center text-white">
          <img
            src="/logo.png"
            alt="CTPM Logo"
            className="mx-auto mb-3 h-20 w-20 rounded-2xl object-cover shadow-lg ring-1 ring-white/20"
          />
          <h1 className="text-xl font-bold">إدارة مهام وأداء الـ Community</h1>
          <p className="mt-1 text-sm text-brand-100">دخول المشرفين فقط</p>
        </div>

        <form
          onSubmit={onSubmit}
          className="space-y-4 rounded-2xl bg-white p-6 shadow-xl"
        >
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              البريد الإلكتروني
            </label>
            <Input
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@ctpm.local"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              كلمة المرور
            </label>
            <Input
              type="password"
              dir="ltr"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>
          )}

          <Button type="submit" variant="primary" fullWidth disabled={busy}>
            {busy ? 'جارٍ الدخول…' : 'تسجيل الدخول'}
          </Button>

          {isDemoMode && (
            <div className="rounded-lg border border-dashed border-brand-200 bg-brand-50 p-3 text-xs leading-relaxed text-brand-800">
              <b>وضع تجريبي</b> — غير موصول بـ Supabase بعد. جرّب:
              <br />
              <span dir="ltr" className="font-mono">admin@ctpm.local / 123456</span>
              <br />
              <span dir="ltr" className="font-mono">sup@ctpm.local / 123456</span>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
