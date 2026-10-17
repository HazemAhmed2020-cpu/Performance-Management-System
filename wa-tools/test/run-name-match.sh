#!/usr/bin/env bash
# ------------------------------------------------------------
# اختبار منطق تطبيع الأسماء العربية المستخدم في المطابقة بين
# أسماء جروبات واتساب وأسماء مجموعات المنصة (POST /api/groups-sync-jids).
#
# الدالة موجودة في نسختي الـ API، فبنستخرجها من **الاتنين** ونتأكد إنهم
# متطابقين ثم نختبرهم — كده أي تعديل في نسخة واحدة بس هيفشل الاختبار.
#
# الاستخدام: bash wa-tools/test/run-name-match.sh
# ------------------------------------------------------------
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"          # wa-tools/
REPO="$(dirname "$ROOT")"               # جذر الريبو
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

python3 - "$REPO" "$WORK" <<'PY'
import io, re, sys, os
repo, work = sys.argv[1], sys.argv[2]

FILES = {
    'mjs': f'{repo}/frontend/api/[...path].mjs',
    'cjs': f'{repo}/api/[...path].cjs',
}

def extract(path):
    s = io.open(path, encoding='utf-8').read()
    m = re.search(
        r"const AR_DIACRITICS = .*?;\nfunction normArName\(x\) \{.*?\n\}",
        s, re.S)
    assert m, f'normArName not found in {path}'
    return m.group(0)

bodies = {k: extract(p) for k, p in FILES.items()}
if bodies['mjs'] != bodies['cjs']:
    print('❌ النسختان مختلفتان — الـ API فيه fork drift في normArName:')
    import difflib
    for l in difflib.unified_diff(bodies['mjs'].splitlines(), bodies['cjs'].splitlines(),
                                  'frontend/api (.mjs)', 'api (.cjs)', lineterm='', n=1):
        print('   ', l)
    sys.exit(1)
print('✅ normArName متطابقة في نسختي الـ API')

io.open(f'{work}/norm.js', 'w', encoding='utf-8').write(
    bodies['mjs'] + '\nmodule.exports = normArName;\n')
PY

cat > "$WORK/test.js" <<'JS'
const norm = require('./norm.js');
let pass = 0, fail = 0;
const eq = (label, a, b) => {
  const na = norm(a), nb = norm(b);
  if (na === nb) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label}\n      "${a}" → "${na}"\n      "${b}" → "${nb}"`); }
};
const ne = (label, a, b) => {
  if (norm(a) !== norm(b)) { pass++; console.log(`  ✅ ${label}`); }
  else { fail++; console.log(`  ❌ ${label} — المفروض يختلفوا بس اتطابقوا: "${norm(a)}"`); }
};

console.log('\n=== أسماء المجموعات الثمانية بتطابق نفسها ===');
const NAMES = ['Media Team — General','Design Team','Photography','Media Management',
               'Video & Motion','On-Camera Team','Creative & Ideas','Content Team'];
NAMES.forEach((n) => eq(`«${n}»`, n, n));

console.log('\n=== تطبيع عربي محافظ (نفس الاسم بكتابة مختلفة في واتساب) ===');
eq('تشكيل يُتجاهل',        'فريقُ التصويرِ',            'فريق التصوير');
eq('ألف بأشكالها',         'أحمد و إعلام',              'احمد و اعلام');
eq('إ/آ/ٱ → ا',            'إعلام ـ آخبار',             'اعلام - اخبار');
eq('أنواع الشرطة → شرطة واحدة', 'Media Team — General',  'Media Team - General');
eq('شرطة عربية/ناقصة',     'On‐Camera Team',            'On-Camera Team');
eq('مسافة يونيكود (nbsp)', 'Design\u00A0Team',          'Design Team');
eq('تاء مربوطة ↔ هاء',     'اداره المنصات',             'إدارة المنصات');
eq('ألف مقصورة ↔ ياء',     'على الكاميرا',              'علي الكاميرا');
eq('مسافات زيادة',         'Design   Team',             'Design Team');
eq('مسافات بادئة/لاحقة',   '  Content Team  ',          'Content Team');
eq('حالة الأحرف',          'VIDEO & MOTION',            'video & motion');
eq('محارف اتجاه خفية',     'Media\u200f Team\u200f — General', 'Media Team — General');

console.log('\n=== أسماء مختلفة لازم تفضل مختلفة (منع الربط الغلط) ===');
ne('Photography ≠ Design Team',   'Photography',   'Design Team');
ne('Video & Motion ≠ Media Management', 'Video & Motion', 'Media Management');
ne('On-Camera Team ≠ Content Team', 'On-Camera Team', 'Content Team');
ne('اسم قديم ≠ اسم جديد',         'Graphic Design', 'Design Team');
ne('اسم قديم ≠ Photography الجديد','Media Coverage and Photography', 'Photography');

console.log('\n=== حواف ===');
eq('فارغ = فارغ',              '',        '   ');
eq('null/undefined مايسقطش',   null,      '');
ne('رمز & محفوظ (مش بيتشال)',  'Video & Motion', 'Video Motion');
ne('مسافة ≠ شرطة',              'On-Camera Team', 'On Camera Team');

console.log(`\n=== النتيجة: ${pass} نجح / ${fail} فشل ===`);
process.exit(fail ? 1 : 0);
JS

node "$WORK/test.js"
