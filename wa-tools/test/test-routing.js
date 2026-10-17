const path = require('path');
const fs = require('fs');
const B = require('@whiskeysockets/baileys');

process.env.WA_ADMIN_TOKEN = 'test-admin-token-123';
process.env.WA_ALLOWED_ORIGINS = 'https://ctpm.vercel.app';
process.env.WA_MODE = 'persist';
process.env.WA_IDLE_LOGOUT_MIN = '0';
process.env.WA_PER_TARGET_COOLDOWN_MS = '0';

const NEW_JID = '120363999888777666@g.us';
let src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
src = src.replace(
  "{ name: 'Media Team — General', link: '', jid: null },",
  `{ name: 'Media Team — General', link: '', jid: '${NEW_JID}' },`
);
fs.writeFileSync(path.join(__dirname, 'server.patched.js'), src);
require(path.join(__dirname, 'server.patched.js'));

const PREFIX = '📢 مهمة جديدة — فريق ';
const SUFFIX = 'CTPM · نظام إدارة مهام وأداء الـ Community';
const msg = (n) => `${PREFIX}${n}\n----------------\n📝 مهمة اختبار\n${SUFFIX}`;

const ORIGIN_OK = 'https://ctpm.vercel.app';
const post = async (body) => {
  const r = await fetch('http://127.0.0.1:3978/site-send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN_OK },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};

const OLD = {
  'Graphic Design': '120363408540676681@g.us',
  'Video Editing': '120363426494659715@g.us',
  'Media Coverage and Photography': '120363424659242813@g.us',
  'Media Core Team': '120363424311439802@g.us',
  'Social Media Management and Content creation': '120363405744712790@g.us',
};

let pass = 0, fail = 0;
const check = (l, c, e = '') => { c ? (pass++, console.log(`  PASS ${l}`)) : (fail++, console.log(`  FAIL ${l} ${e}`)); };

(async () => {
  await new Promise((r) => setTimeout(r, 800));
  (B.__handlers['connection.update'] || []).forEach((fn) => fn({ connection: 'open' }));
  await new Promise((r) => setTimeout(r, 400));

  const st = await (await fetch('http://127.0.0.1:3978/state?token=test-admin-token-123')).json();
  console.log('\n=== /state ===');
  console.log('isReady:', st.isReady, '| senderLinked:', st.senderLinked);
  st.required.forEach((r) => console.log(`   ${r.name} -> ${r.jid || 'null'}`));

  console.log('\n=== Leak-prevention tests ===');
  for (const [name, jid] of Object.entries(OLD)) {
    const r = await post({ message: msg(name), group: { name, wa_target_id: jid } });
    check(`old JID rejected: ${name}`, r.status === 403, `-> ${r.status} ${r.json.error}`);
  }
  const r2 = await post({ message: msg('Photography'), group: { name: 'Photography' } });
  check('name-only (no JID) -> explicit 400, no name guessing', r2.status === 400 && /wa_target_id/.test(r2.json.error || ''), `-> ${r2.status} ${r2.json.error}`);
  const r3 = await post({ message: msg('Photography'), group: { name: 'Photography', wa_target_id: OLD['Media Coverage and Photography'] } });
  check('new "Photography" pointed at OLD photo group -> 403', r3.status === 403, `-> ${r3.status} ${r3.json.error}`);
  const r4 = await post({ message: msg('X'), group: { name: 'X', wa_target_id: '966500000000@s.whatsapp.net' } });
  check('individual number (not a group) -> 400', r4.status === 400, `-> ${r4.status} ${r4.json.error}`);
  const r5 = await post({ message: msg('Media Team — General'), group: { name: 'Media Team — General', wa_target_id: NEW_JID } });
  check('new group with configured JID -> sends OK', r5.status === 200 && r5.json.ok === true, `-> ${r5.status} ${JSON.stringify(r5.json)}`);

  console.log('\n=== messages that actually left the gateway ===');
  console.log(B.__sent.length ? B.__sent.map((s) => `   -> ${s.jid}`).join('\n') : '   (none)');
  check('zero messages reached any old group', B.__sent.filter((s) => Object.values(OLD).includes(s.jid)).length === 0);
  check('the only message went to the NEW group', B.__sent.length === 1 && B.__sent[0].jid === NEW_JID);

  console.log(`\n=== RESULT: ${pass} passed / ${fail} failed ===`);
  process.exit(fail ? 1 : 0);
})();
