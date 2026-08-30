import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader, Select } from '@/components/ui/primitives';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { addAccount, listAccounts, removeAccount, type DemoAccount } from '@/features/auth/api';
import WhatsAppLinkCard from '@/features/settings/WhatsAppLinkCard';
import { useToast } from '@/app/toast';
import type { NotificationConfig } from '@/lib/types';

export default function SettingsPage() {
  const { tasks, assignments, resetDemo, notificationConfig, saveNotificationConfig, isLive } = useDemo();
  const { push } = useToast();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  // ---------- إعدادات الإشعارات (Webhook + API Key + Dry-Run) ----------
  const [notifForm, setNotifForm] = useState<NotificationConfig>({ ...notificationConfig });

  function onSaveNotificationConfig() {
    saveNotificationConfig({
      webhookUrl: notifForm.webhookUrl.trim(),
      apiKey: notifForm.apiKey.trim(),
      dryRun: notifForm.dryRun,
    });
    const live = notifForm.webhookUrl.trim() && notifForm.apiKey.trim() && !notifForm.dryRun;
    push(
      live
        ? '⚡ فُعّل الإرسال الحقيقي — أي Send Task جديد هيبعت للجروبات المحددة'
        : notifForm.webhookUrl.trim() && notifForm.apiKey.trim()
          ? 'حُفظ الإعداد — الوضع Dry-Run (بدون إرسال فعلي)'
          : 'حُفظ الإعداد — الإرسال يتطلب Webhook URL و API Key',
      'success',
    );
  }

  // ---------- إدارة المشرفين ----------
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => { listAccounts().then(setAccounts).catch(() => {}); }, []);
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<DemoAccount | null>(null);
  const [form, setForm] = useState({ fullName: '', email: '', password: '', role: 'supervisor' });
  const [formError, setFormError] = useState<string | null>(null);

  async function onAddAccount() {
    try {
      if (!form.fullName.trim()) throw new Error('الاسم مطلوب');
      if (!form.email.trim()) throw new Error('البريد الإلكتروني مطلوب');
      if (form.password.length < 6) throw new Error('كلمة المرور: 6 أحرف على الأقل');
      await addAccount({
        fullName: form.fullName,
        email: form.email,
        password: form.password,
        role: form.role as 'admin' | 'supervisor',
      });
      listAccounts().then(setAccounts).catch(() => {});
      push(`✅ أُضيف ${form.role === 'admin' ? 'الأدمن' : 'المشرف'} "${form.fullName.trim()}" — يقدر يسجل دخول فوراً`, 'success');
      setAddOpen(false);
      setForm({ fullName: '', email: '', password: '', role: 'supervisor' });
      setFormError(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'خطأ غير متوقع');
    }
  }

  async function onRemoveAccount() {
    if (!removeTarget) return;
    try {
      await removeAccount(removeTarget.userId);
      listAccounts().then(setAccounts).catch(() => {});
      push(`تم حذف حساب "${removeTarget.fullName}" — لن يستطيع تسجيل الدخول بعد الآن`, 'info');
    } catch (e) {
      push(e instanceof Error ? e.message : 'خطأ', 'error');
    }
  }

  async function onLogout() {
    await signOut();
    navigate('/login');
    push('تم تسجيل الخروج بنجاح', 'info');
  }
  return (
    <>
      <PageHeader title="Settings" />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* ربط الواتساب + الـ QR + التعبئة التلقائية (أدمن فقط) */}
        <WhatsAppLinkCard />

        <Card className="space-y-4">
          <h2 className="font-bold text-slate-800">التفضيلات العامة</h2>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">بداية الأسبوع</label>
            <Select defaultValue="sat">
              <option value="sat">السبت (افتراضي)</option>
              <option value="sun">الأحد</option>
              <option value="mon">الاثنين</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              سياسة نقاط Late <Badge tone="slate">محجوز للـ v2</Badge>
            </label>
            <Select disabled defaultValue="full">
              <option value="full">نقاط كاملة (معتمد حالياً — D-01)</option>
            </Select>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-800">تكامل n8n / WhatsApp</h2>
            <Badge tone={
              notificationConfig.webhookUrl && notificationConfig.apiKey
                ? (notificationConfig.dryRun ? 'sky' : 'green')
                : 'orange'
            }>
              {notificationConfig.webhookUrl && notificationConfig.apiKey
                ? (notificationConfig.dryRun ? 'Dry-Run' : 'Live ⚡')
                : 'غير مضبوط'}
            </Badge>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Webhook URL</label>
            <Input
              dir="ltr"
              value={notifForm.webhookUrl}
              onChange={(e) => setNotifForm({ ...notifForm, webhookUrl: e.target.value })}
              placeholder="https://n8n.example.com/webhook/ctpm-task"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">API Key</label>
            <Input
              dir="ltr"
              type="password"
              value={notifForm.apiKey}
              onChange={(e) => setNotifForm({ ...notifForm, apiKey: e.target.value })}
              placeholder="المفتاح الذي يتحقق منه الـ Workflow (يُرسل في Header: X-Api-Key)"
            />
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-3">
            <span className="text-sm text-slate-700">
              Dry-Run Mode
              <span className="block text-xs text-slate-400">بناء الرسائل وتسجيلها في الـ Outbox بدون إرسال فعلي</span>
            </span>
            <input
              type="checkbox"
              checked={notifForm.dryRun}
              onChange={(e) => setNotifForm({ ...notifForm, dryRun: e.target.checked })}
              className="h-5 w-5 accent-brand-600"
            />
          </label>
          <Button variant="primary" fullWidth onClick={onSaveNotificationConfig}>
            حفظ وتفعيل
          </Button>
          <p className="text-xs leading-relaxed text-slate-400">
            بمجرد حفظ الرابط والمفتاح: أي Send Task جديد سيُرسل تلقائياً رسالة WhatsApp
            (اسم الجروب + المهمة + الوصف + النقاط + الـ Deadline + الرابط) إلى الجروبات المحددة فقط —
            ويُسجَّل كل إشعار في صفحة Notifications مع منع التكرار. وتأكد أن كل جروب له WhatsApp Target ID من صفحة Groups.
          </p>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-800">المشرفون والحسابات</h2>
            <Button variant="primary" className="!px-3 !py-1.5 text-xs" onClick={() => setAddOpen(true)}>
              + إضافة مشرف
            </Button>
          </div>
          <div className="space-y-2">
            {accounts.map((acc) => {
              const isSelf = acc.userId === user?.userId;
              const canRemove = !acc.builtin && !isSelf;
              return (
                <div key={acc.userId} className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
                      {acc.fullName.charAt(0)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {acc.fullName} {isSelf && <span className="text-xs text-brand-600">(أنت)</span>}
                      </p>
                      <p dir="ltr" className="truncate text-xs text-slate-400">{acc.email}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={acc.role === 'admin' ? 'brand' : 'slate'}>
                      {acc.role === 'admin' ? 'Admin' : 'Supervisor'}
                    </Badge>
                    {canRemove ? (
                      <Button
                        variant="ghost"
                        className="!px-2 !py-1 text-xs !text-rose-600 hover:!bg-rose-50"
                        onClick={() => setRemoveTarget(acc)}
                      >
                        حذف
                      </Button>
                    ) : (
                      <span className="text-[10px] text-slate-300">{acc.builtin ? 'أساسي' : ''}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-slate-400">
            الأدمن يضيف ويحذف المشرفين — حساب الأدمن الأساسي لا يُحذف. المشرف الجديد يستطيع الدخول فوراً ببياناته.
          </p>
        </Card>

        <Card className="space-y-2">
          <h2 className="font-bold text-slate-800">حالة النظام</h2>
          <div className="space-y-2 text-sm">
            <Row label="وضع البيانات" value={isLive ? 'بيانات حقيقية (Neon)' : 'وضع تجريبي محلي'} />
            <Row label="قاعدة البيانات" value={isLive ? 'Neon — متصلة ✅' : 'Neon — غير متصلة'} />
            <Row label="إشعارات n8n" value="Dry-Run (محاكاة داخلية)" />
            <Row label="عدد المهام في الديمو" value={String(tasks.length)} />
            <Row label="عدد سجلات التقييم" value={String(assignments.length)} />
            <Row label="إصدار الـ Schema" value="M2 — 50 اختباراً ناجحاً" />
          </div>
          <Button
            variant="secondary"
            className="mt-2"
            onClick={async () => {
              await resetDemo();
              push('أُعيدت بيانات الديمو إلى حالتها الأولى', 'info');
            }}
          >
            {isLive ? '↻ تحديث البيانات من قاعدة Neon' : '↺ إعادة تعيين بيانات الديمو'}
          </Button>
        </Card>

        {/* الحساب والجلسة — Log Out */}
        <Card className="space-y-3">
          <h2 className="font-bold text-slate-800">الحساب والجلسة</h2>
          {user && (
            <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-100 font-bold text-brand-700">
                  {user.fullName.charAt(0)}
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-800">{user.fullName}</p>
                  <p dir="ltr" className="text-xs text-slate-400">{user.email}</p>
                </div>
              </div>
              <Badge tone={user.role === 'admin' ? 'brand' : 'slate'}>
                {user.role === 'admin' ? 'Admin' : 'Supervisor'}
              </Badge>
            </div>
          )}
          <Button variant="danger" fullWidth onClick={onLogout}>
            ⏻ تسجيل الخروج (Log Out)
          </Button>
          <p className="text-xs text-slate-400">
            سيتم إنهاء جلستك والعودة لصفحة تسجيل الدخول — بياناتك التجريبية تبقى كما هي.
          </p>
        </Card>
      </div>

      {/* Modal: إضافة مشرف */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة مشرف جديد"
        footer={
          <>
            <Button variant="primary" onClick={onAddAccount}>إضافة</Button>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>إلغاء</Button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">الاسم *</label>
            <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="مثال: محمد أحمد" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">البريد الإلكتروني *</label>
            <Input dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@example.com" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">كلمة المرور *</label>
            <Input dir="ltr" type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="6 أحرف على الأقل" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">الدور</label>
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="supervisor">Supervisor — مشرف</option>
              <option value="admin">Admin — أدمن (كل الصلاحيات)</option>
            </Select>
          </div>
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
        </div>
      </Modal>

      {/* تأكيد حذف مشرف */}
      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={onRemoveAccount}
        title="حذف حساب مشرف"
        confirmLabel="نعم، حذف الحساب"
        danger
        message={`سيتم حذف حساب "${removeTarget?.fullName ?? ''}" نهائياً ولن يستطيع تسجيل الدخول. تأكد من أنه ليس لديه جلسة مفتوحة.`}
      />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
      <span className="text-slate-500">{label}</span>
      <span className="font-medium text-slate-700">{value}</span>
    </div>
  );
}
