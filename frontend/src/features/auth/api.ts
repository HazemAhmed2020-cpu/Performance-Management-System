import type { SessionUser } from '@/lib/types';

const STORAGE_KEY = 'ctpm_session';
const ACCOUNTS_KEY = 'ctpm_demo_accounts';

/**
 * نظام حسابات الـ Demo: الأدمن الأساسي (بيانات المالك) + مشرفون قابلون للإضافة/الحذف
 * من صفحة Settings — تُخزن في localStorage حتى تعمل بعد إعادة التحميل.
 * TODO M4: عند ربط Supabase تُستبدل هذه الطبقة بـ Supabase Auth + جدول app_users.
 */
export interface DemoAccount extends SessionUser {
  password: string;
  /** الحساب الأساسي للأدمن — لا يمكن حذفه */
  builtin: boolean;
}

const env = import.meta.env;
const BUILTIN_ACCOUNTS: DemoAccount[] = [
  {
    userId: 'u-admin',
    email: env.VITE_ADMIN_EMAIL || 'hazemsaifallden2040@gmail.com',
    fullName: env.VITE_ADMIN_NAME || 'Hazem (Admin)',
    role: 'admin',
    password: env.VITE_ADMIN_PASSWORD || 'AAIOH2040%%fF%',
    builtin: true,
  },
  {
    userId: 'u-sup',
    email: 'sup@ctpm.local',
    fullName: 'مشرف أول',
    role: 'supervisor',
    password: '123456',
    builtin: false,
  },
];

function ensureStore(): DemoAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (raw) return JSON.parse(raw) as DemoAccount[];
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(BUILTIN_ACCOUNTS));
    return [...BUILTIN_ACCOUNTS];
  } catch {
    return [...BUILTIN_ACCOUNTS];
  }
}

function saveStore(accounts: DemoAccount[]): void {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

export function listAccounts(): DemoAccount[] {
  return ensureStore();
}

export function addAccount(input: {
  fullName: string;
  email: string;
  password: string;
  role: 'admin' | 'supervisor';
}): void {
  const accounts = ensureStore();
  if (accounts.some((a) => a.email.toLowerCase() === input.email.trim().toLowerCase())) {
    throw new Error('هذا البريد مستخدم بالفعل');
  }
  accounts.push({
    userId: `u-${Date.now().toString(36)}`,
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    password: input.password,
    role: input.role,
    builtin: false,
  });
  saveStore(accounts);
}

export function removeAccount(userId: string): void {
  const accounts = ensureStore();
  const target = accounts.find((a) => a.userId === userId);
  if (!target) throw new Error('الحساب غير موجود');
  if (target.builtin) throw new Error('لا يمكن حذف حساب الأدمن الأساسي');
  saveStore(accounts.filter((a) => a.userId !== userId));
}

/** Demo Mode: عند غياب متغيرات Supabase يعمل التطبيق ببيانات محلية */
export const isDemoMode = !(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

export function getStoredSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  await new Promise((r) => setTimeout(r, 400)); // محاكاة زمن شبكة
  const acc = ensureStore().find(
    (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.password === password,
  );
  if (!acc) {
    throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
  }
  const user: SessionUser = {
    userId: acc.userId,
    email: acc.email,
    fullName: acc.fullName,
    role: acc.role,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  return user;
}

export function signOut(): void {
  localStorage.removeItem(STORAGE_KEY);
}
