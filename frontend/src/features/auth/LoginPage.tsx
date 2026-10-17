import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { Button, Input } from '@/components/ui/primitives';
import { degradedToDemo } from './api';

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
      <div className="relative z-10 w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 grid h-20 w-20 place-items-center rounded-full bg-white/25 p-[3px] shadow-md backdrop-blur-sm">
            <img src="/logo.png" alt="CTPM Logo" className="h-full w-full object-contain" />
          </div>
          <h1 className="text-xl font-bold text-white drop-shadow-[0_1px_5px_rgba(0,0,0,0.9)]">
            إدارة مهام وأداء الـ Community
          </h1>
          <p className="mt-1 text-sm text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">دخول المشرفين فقط</p>
        </div>

        {degradedToDemo && (
          <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 shadow">
            <p className="font-bold">⚠️ وضع الديمو — الـ API غير متاح</p>
            <p className="mt-0.5">
              المنصة ماوصلتش لقاعدة البيانات، فالبيانات بتتحفظ محليًا في المتصفح
              <b> ومش هتتحفظ فعليًا</b>. على الإنتاج ده معناه إن
              <code dir="ltr" className="mx-1 font-mono">DATABASE_URL</code>
              أو دالة الـ API فيها مشكلة.
            </p>
          </div>
        )}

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
        </form>
      </div>
    </div>
  );
}
