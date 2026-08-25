import type { SessionUser } from '@/lib/types';

const STORAGE_KEY = 'ctpm_session';

/**
 * وضع تجريبي: عند غياب متغيرات Supabase يعمل التطبيق ببيانات محلية.
 * عند إضافة VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY يتحول تلقائياً
 * للربط الحقيقي (يُفعّل في M4) دون تغيير أي مكوّن أعلى من هذه الطبقة.
 */
export const isDemoMode = !(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

export const isSupabaseConfigured = !isDemoMode;

const demoAccounts: Array<SessionUser & { password: string }> = [
  { userId: 'u-admin', email: 'admin@ctpm.local', fullName: 'الأدمن الرئيسي', role: 'admin', password: '123456' },
  { userId: 'u-sup', email: 'sup@ctpm.local', fullName: 'مشرف أول', role: 'supervisor', password: '123456' },
];

export function getStoredSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  // TODO M4: supabase.auth.signInWithPassword + جلب الدور من app_users
  await new Promise((r) => setTimeout(r, 400)); // محاكاة زمن شبكة
  const acc = demoAccounts.find(
    (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.password === password,
  );
  if (!acc) {
    throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
  }
  const { password: _pw, ...user } = acc;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  return user;
}

export function signOut(): void {
  // TODO M4: supabase.auth.signOut()
  localStorage.removeItem(STORAGE_KEY);
}
