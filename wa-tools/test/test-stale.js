const path = require('path');
const B = require('@whiskeysockets/baileys');

process.env.WA_ADMIN_TOKEN = 'test-admin-token-123';
process.env.WA_ALLOWED_ORIGINS = 'https://ctpm.vercel.app';
process.env.WA_MODE = 'persist';
process.env.WA_INITIAL_JIDS = '{}';   // عالم الاختبار: من غير تثبيت — اكتشاف بالاسم فقط
process.env.WA_IDLE_LOGOUT_MIN = '0';
process.env.WA_PER_TARGET_COOLDOWN_MS = '0';

require(path.join(__dirname, 'server.js'));

const PREFIX = '📢 مهمة جديدة — فريق ';
const SUFFIX = 'CTPM · نظام إدارة مهام وأداء الـ Community';
const msg = (n) => `${PREFIX}${n}\n----\n📝 اختبار\n${SUFFIX}`;
const ORIGIN_OK = 'https://ctpm.vercel.app';
const post = async (b) => { const r = await fetch('http://127.0.0.1:3978/site-send',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN_OK},body:JSON.stringify(b)}); return {status:r.status, json: await r.json().catch(()=>({}))}; };

(async () => {
  await new Promise((r) => setTimeout(r, 800));
  // نحاكي ربط الرقم -> بيشغّل refreshGroups() ويعيد بناء القائمة من GROUPS الجديدة
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 700));

  const st = await (await fetch('http://127.0.0.1:3978/state?token=test-admin-token-123')).json();
  console.log('\n=== /state after linking with STALE required.json on disk ===');
  st.required.forEach((r) => console.log(`   ${r.name.padEnd(24)} -> ${r.jid || 'null'}`));

  const OLD = ['120363408540676681@g.us','120363424659242813@g.us','120363426494659715@g.us','120363424311439802@g.us','120363405744712790@g.us'];
  let pass=0, fail=0;
  const check=(l,c,e='')=>{c?(pass++,console.log('  PASS '+l)):(fail++,console.log('  FAIL '+l+' '+e));};

  check('all 8 new groups present', st.required.length === 8, `-> ${st.required.length}`);
  check('no OLD jid survived from disk', st.required.filter(r=>r.jid&&OLD.includes(r.jid)).length===0);
  const d = st.required.find(r=>r.name==='Design Team');
  check('legit NEW Design Team jid preserved', d && d.jid==='120363111222333444@g.us', `-> ${d&&d.jid}`);
  const p = st.required.find(r=>r.name==='Photography');
  check('name-collision "Photography" old jid wiped to null', p && !p.jid, `-> ${p&&p.jid}`);

  console.log('\n=== sending after that boot ===');
  const r1 = await post({message: msg('Photography'), group:{name:'Photography'}});
  check('Photography (no target) -> 400, cannot fall back to old jid', r1.status===400, `-> ${r1.status} ${r1.json.error}`);
  const r2 = await post({message: msg('Design Team'), group:{name:'Design Team', wa_target_id:'120363111222333444@g.us'}});
  check('Design Team with preserved new jid -> sends', r2.status===200 && r2.json.ok===true, `-> ${r2.status} ${r2.json.error||''}`);
  check('only the new group got a message', B.__sent.length===1 && B.__sent[0].jid==='120363111222333444@g.us', `-> ${JSON.stringify(B.__sent.map(s=>s.jid))}`);

  console.log(`\n=== RESULT: ${pass} passed / ${fail} failed ===`);
  process.exit(fail?1:0);
})();
