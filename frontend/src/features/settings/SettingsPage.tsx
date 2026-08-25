import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Input, PageHeader, Select } from '@/components/ui/primitives';
import { useDemo } from '@/features/demo/DemoStore';
import { useAuth } from '@/features/auth/AuthContext';
import { useToast } from '@/app/toast';

export default function SettingsPage() {
  const { tasks, assignments, resetDemo } = useDemo();
  const { push } = useToast();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  function onLogout() {
    signOut();
    navigate('/login');
    push('تم تسجيل الخروج بنجاح', 'info');
  }
  return (
    <>
      <PageHeader title="Settings" subtitle="إعدادات النظام — متاحة للـ Admin فقط" />

      <div className="grid gap-6 lg:grid-cols-2">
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
          <h2 className="font-bold text-slate-800">تكامل n8n / WhatsApp</h2>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Webhook URL</label>
            <Input dir="ltr" disabled placeholder="يُضبط عبر Environment Variables في Edge Function" />
            <p className="mt-1 text-xs text-slate-400">
              الأسرار (URL + HMAC Secret) تُدار في Environment — لا تُخزن في قاعدة البيانات.
            </p>
          </div>
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
            قناة الإرسال المعتمدة: <b>WhatsApp عبر Evolution API</b> (Q-1) مع بدء تشغيل
            Dry-Run. معرفات الجروبات تُضبط في channel_config لكل مجموعة.
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-bold text-slate-800">المشرفون</h2>
          <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
            <div>
              <p className="text-sm font-medium text-slate-800">الأدمن الرئيسي</p>
              <p dir="ltr" className="text-xs text-slate-400">admin@ctpm.local</p>
            </div>
            <Badge tone="brand">Admin</Badge>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-100 p-3">
            <div>
              <p className="text-sm font-medium text-slate-800">مشرف أول</p>
              <p dir="ltr" className="text-xs text-slate-400">sup@ctpm.local</p>
            </div>
            <Badge tone="slate">Supervisor</Badge>
          </div>
          <p className="text-xs text-slate-400">إدارة المشرفين (إضافة/تعطيل) تُفعّل بالربط الحقيقي — التعطيل بدل الحذف.</p>
        </Card>

        <Card className="space-y-2">
          <h2 className="font-bold text-slate-800">حالة النظام</h2>
          <div className="space-y-2 text-sm">
            <Row label="وضع البيانات" value="Demo Mode تفاعلي (متجر حي)" />
            <Row label="قاعدة البيانات" value="Supabase — غير موصولة بعد" />
            <Row label="إشعارات n8n" value="Dry-Run (محاكاة داخلية)" />
            <Row label="عدد المهام في الديمو" value={String(tasks.length)} />
            <Row label="عدد سجلات التقييم" value={String(assignments.length)} />
            <Row label="إصدار الـ Schema" value="M2 — 50 اختباراً ناجحاً" />
          </div>
          <Button
            variant="secondary"
            className="mt-2"
            onClick={() => {
              resetDemo();
              push('أُعيدت بيانات الديمو إلى حالتها الأولى', 'info');
            }}
          >
            ↺ إعادة تعيين بيانات الديمو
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
