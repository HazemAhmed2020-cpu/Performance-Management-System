import type { SessionUser } from '@/lib/types';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';

const STORAGE_KEY = 'ctpm_session';

/**
 * طبقة المصادقة:
 * - إذا كانت متغيرات Supabase مضبوطة → دخول حقيقي (Supabase Auth + app_users)
 * - وإلا → وضع الديمو المحلي
 */
export const isDemoMode = !isSupabaseConfigured;

// ============ الوضع الحقيقي (Supabase) ============
export async function loadSession(): Promise<SessionUser | null> {
  if (!supabase) return getStoredSession();
  try {
    const { data } = await supabase.auth.getSession();
    const u = data.session?.user;
    if (!u) return null;
    const { data: row } = await supabase
      .from('app_users')
      .select('full_name, role, is_active')
      .eq('id', u.id)
      .maybeSingle();
    if (!row || !row.is_active) {
      await supabase.auth.signOut();
      return null;
    }
    return {
      userId: u.id,
      email: u.email ?? '',
      fullName: row.full_name ?? 'مستخدم',
      role: row.role as SessionUser['role'],
    };
  } catch {
    return null;
  }
}

// ============ حسابات الديمو (بدون Supabase) ============
export interface DemoAccount extends SessionUser {
  password: string;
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

const ACCOUNTS_KEY = 'ctpm_demo_accounts';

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

// ============ الواجهة الموحدة ============
export function getStoredSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error || !data.user) {
      const msg = error?.message ?? 'فشل تسجيل الدخول';
      throw new Error(
        msg.includes('Invalid login') || msg.includes('invalid')
          ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة'
          : msg,
      );
    }
    const { data: row } = await supabase
      .from('app_users')
      .select('full_name, role, is_active')
      .eq('id', data.user.id)
      .maybeSingle();
    if (!row) {
      await supabase.auth.signOut();
      throw new Error('الحساب غير مفعّل في النظام — تواصل مع الأدمن');
    }
    if (!row.is_active) {
      await supabase.auth.signOut();
      throw new Error('هذا الحساب معطّل');
    }
    return {
      userId: data.user.id,
      email: data.user.email ?? email,
      fullName: row.full_name,
      role: row.role as SessionUser['role'],
    };
  }

  // وضع الديمو
  await new Promise((r) => setTimeout(r, 400));
  const acc = ensureStore().find(
    (a) => a.email.toLowerCase() === email.trim().toLowerCase() && a.password === password,
  );
  if (!acc) throw new Error('البريد الإلكتروني أو كلمة المرور غير صحيحة');
  const { password: _pw, builtin: _b, ...user } = acc;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  return user;
}

export async function signOut(): Promise<void> {
  if (supabase) await supabase.auth.signOut();
  localStorage.removeItem(STORAGE_KEY);
}
