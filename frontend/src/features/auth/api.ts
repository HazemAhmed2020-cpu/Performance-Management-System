import type { SessionUser } from '@/lib/types';

const STORAGE_KEY = 'ctpm_session';
const TOKEN_KEY = 'ctpm_token';
const BASE = `${((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '')}/api`;

/** هل الـ API الحقيقية متاحة؟ (نفس الأصل على Vercel — أو VITE_API_URL) */
/** تعليم الـ API كمتاحة (بعد دخول ناجح مثلاً) دون إعادة الفحص */
export function markApiLive(v: boolean = true): void {
  apiAvailable = v;
}

let apiAvailable: boolean | null = null;
export async function probeApi(): Promise<boolean> {
  if (apiAvailable !== null) return apiAvailable;
  // Cold Start على Vercel/Neon بياخد وقت — 3 محاولات بمهلة 9 ثوانٍ
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(9000) });
      if (r.ok) {
        apiAvailable = true;
        return true;
      }
    } catch {
      /* محاولة تانية */
    }
  }
  apiAvailable = false;
  degradedToDemo = true;
  console.warn(
    '[CTPM] ⚠️ الـ API مش متاح — المنصة اشتغلت بوضع الديمو (localStorage). '
    + 'البيانات مش بتتحفظ في قاعدة البيانات. على Production ده معناه إن DATABASE_URL '
    + 'أو الـ API function فيه مشكلة.'
  );
  return false;
}

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

/** استدعاء موحد للـ API (للاستخدام من المخزن أيضاً) */
export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}


// ============ الجلسة ============
export function getStoredSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export async function loadSession(): Promise<SessionUser | null> {
  if (await probeApi()) {
    if (!getToken()) return null;
    try {
      const me = await api<SessionUser>('/me');
      localStorage.setItem(STORAGE_KEY, JSON.stringify(me));
      return me;
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
  }
  // على الإنتاج مابنرجّعش جلسة ديمو من localStorage لو الـ API وقع
  if (import.meta.env.PROD) return null;
  return getStoredSession();
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  if (await probeApi()) {
    const r = await api<{ token: string; user: SessionUser }>('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    markApiLive(true);
    localStorage.setItem(TOKEN_KEY, r.token);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(r.user));
    return r.user;
  }
  // 🔒 على الإنتاج: ممنوع السقوط لوضع الديمو. غير كده، لو الـ API وقع كان
  //    أي حد يقدر يدخل بحساب الأدمن المخبوز في الـ bundle (بيانات علنية).
  //    بدل كده بنفشل بوضوح ونخلي المستخدم يحاول تاني.
  if (import.meta.env.PROD) {
    throw new Error('تعذّر الاتصال بالخادم — الخدمة غير متاحة مؤقتًا. حاول بعد لحظات.');
  }
  // ---- وضع الديمو (تطوير محلي فقط) ----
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
  if (await probeApi()) localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(STORAGE_KEY);
}

// ============ إدارة المستخدمين ============
export interface DemoAccount {
  userId: string;
  email: string;
  fullName: string;
  role: 'admin' | 'supervisor';
  password?: string;
  builtin?: boolean;
  is_active?: boolean;
}

const env = import.meta.env;

/**
 * ⚠️⚠️ كل متغيرات `VITE_*` بتتخبز جوه الـ JS bundle اللي بيتشحن للمتصفح —
 * يعني أي قيمة هنا **علنية لأي حد يفتح DevTools على الموقع المنشور**.
 * كان فيه هنا كلمة سر الأدمن الحقيقية مكتوبة hardcoded وبتطلع في الـ bundle. اتشالت.
 *
 * القواعد:
 *  1. `VITE_ADMIN_PASSWORD` **لازم تختلف** عن كلمة سر حساب الأدمن الحقيقي في Neon.
 *  2. وضع الديمو بياناته في localStorage ومش متصل بأي قاعدة — فكلمة سره مش سرّ حقيقي،
 *     بس **إعادة استخدام كلمة سر حقيقية هنا = كشفها للعامة**.
 *  3. الدخول الحقيقي بيتم عبر `/login` على الـ API (bcrypt في Neon) — مش من هنا.
 */
const DEMO_ADMIN_EMAIL = String(env.VITE_ADMIN_EMAIL || 'admin@ctpm.local').trim().toLowerCase();
const DEMO_ADMIN_NAME = String(env.VITE_ADMIN_NAME || 'الأدمن (وضع الديمو)');
const DEMO_ADMIN_PASSWORD = String(env.VITE_ADMIN_PASSWORD || 'ctpm-demo');

const BUILTIN_ACCOUNTS: DemoAccount[] = [
  {
    userId: 'u-admin',
    email: DEMO_ADMIN_EMAIL,
    fullName: DEMO_ADMIN_NAME,
    role: 'admin',
    password: DEMO_ADMIN_PASSWORD,
    builtin: true,
  },
  { userId: 'u-sup', email: 'sup@ctpm.local', fullName: 'مشرف أول', role: 'supervisor', password: '123456', builtin: false },
];

/** بريد حساب الأدمن الأساسي — يُضبط من `VITE_BUILTIN_ADMIN_EMAIL` (مُعرّف، مش سرّ) */
const BUILTIN_ADMIN_EMAIL = String(env.VITE_BUILTIN_ADMIN_EMAIL || DEMO_ADMIN_EMAIL).trim().toLowerCase();

/**
 * 🚨 true لما المنصة وقعت على وضع الديمو لأن الـ API مش متاح.
 * على Production دي حالة **تدهور صامت** كانت بتمرّ من غير أي تنبيه:
 * Neon/Vercel يقع → `probeApi()` يفشل → دخول "أدمن" من localStorage وبيانات مش بتتحفظ.
 */
export let degradedToDemo = false;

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

/** جلب الحسابات — من الـ API في الوضع الحقيقي، ومن localStorage في الديمو */
export async function listAccounts(): Promise<DemoAccount[]> {
  if (await probeApi()) {
    try {
      const rows = await api<Array<{ id: string; email: string; full_name: string; role: 'admin' | 'supervisor' }>>('/users');
      return rows.map((r) => ({ userId: r.id, email: r.email, fullName: r.full_name, role: r.role, builtin: String(r.email).toLowerCase() === BUILTIN_ADMIN_EMAIL }));
    } catch {
      return [];
    }
  }
  return ensureStore();
}

export async function addAccount(input: {
  fullName: string; email: string; password: string; role: 'admin' | 'supervisor';
}): Promise<void> {
  if (await probeApi()) {
    await api('/users', { method: 'POST', body: JSON.stringify(input) });
    return;
  }
  const accounts = ensureStore();
  if (accounts.some((a) => a.email.toLowerCase() === input.email.trim().toLowerCase()))
    throw new Error('هذا البريد مستخدم بالفعل');
  accounts.push({
    userId: `u-${Date.now().toString(36)}`,
    fullName: input.fullName.trim(),
    email: input.email.trim().toLowerCase(),
    password: input.password,
    role: input.role,
    builtin: false,
  });
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

export async function removeAccount(userId: string): Promise<void> {
  if (await probeApi()) {
    await api('/user-delete', { method: 'POST', body: JSON.stringify({ id: userId }) });
    return;
  }
  const accounts = ensureStore();
  const target = accounts.find((a) => a.userId === userId);
  if (!target) throw new Error('الحساب غير موجود');
  if (target.builtin) throw new Error('لا يمكن حذف حساب الأدمن الأساسي');
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts.filter((a) => a.userId !== userId)));
}
