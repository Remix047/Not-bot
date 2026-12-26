const END=Date.parse('2027-02-28T23:59:59Z'), POOL=5000000, MIN=200, CAP=50000, MAXREF=100, MINFOL=50, XPTS=100;
const SITE='https://noteligible.vip/community.html';
// id: [título, puntos, enlace, 'auto' | 'manual']
const TASKS={join:['Telegram',100,'https://t.me/noteligiblerewards'],discord:['Discord',100]};
const IMG='https://noteligible.vip/assets/coin.png';
const bar=(v,max)=>{const n=Math.min(10,Math.floor(v/max*10));return '🟩'.repeat(n)+'⬜'.repeat(10-n)};
const btn=(text,d)=>({text,callback_data:d}), back=[btn('⬅️ Home','home')];
const BONUS={5:250,20:1000,50:3000};
const LEVELS=[[5000,'👑 Legend'],[2000,'🐋 Whale'],[800,'🌴 Climber'],[200,'🦥 Sloth'],[0,'🥚 Newborn']];
const level=p=>LEVELS.find(l=>p>=l[0])[1];
const SCHEMA=[`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT,wallet TEXT UNIQUE,ref INTEGER,points INTEGER DEFAULT 0,refs INTEGER DEFAULT 0,verified INTEGER DEFAULT 0,counted INTEGER DEFAULT 0,streak INTEGER DEFAULT 0,last_day TEXT DEFAULT '')`,
`CREATE INDEX IF NOT EXISTS i_points ON users(points DESC)`,
`CREATE TABLE IF NOT EXISTS done(uid INTEGER,task TEXT,status TEXT,proof TEXT,PRIMARY KEY(uid,task))`];

const tg=(env,method,body)=>fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json()).catch(()=>({ok:false}));
const q=(env,sql,...a)=>env.DB.prepare(sql).bind(...a);
const user=(env,id)=>q(env,'SELECT * FROM users WHERE id=?',id).first();
const add=(env,id,n)=>q(env,'UPDATE users SET points=points+? WHERE id=?',n,id).run();
const send=(env,id,text,kb)=>tg(env,'sendMessage',{chat_id:id,text,disable_web_page_preview:true,...(kb&&{reply_markup:{inline_keyboard:kb}})});

async function credit(env,id){ // el referido cuenta solo si está verificado y tiene wallet
 const u=await user(env,id); if(!u?.ref||!u.verified||!u.wallet)return;
 const r=await q(env,'UPDATE users SET counted=1 WHERE id=? AND counted=0',id).run(); if(!r.meta.changes)return;
 const up=await q(env,'UPDATE users SET refs=refs+1 WHERE id=? AND refs<? RETURNING refs,ref',u.ref,MAXREF).first(); if(!up)return;
 const pts=100+(BONUS[up.refs]||0); await add(env,u.ref,pts);
 if(up.ref)await add(env,up.ref,10); // rama del árbol: 2.º nivel
 await send(env,u.ref,`🌴 New branch on your tree! +${pts} points (${up.refs} referrals)`);}

const EXTRA=['ALTER TABLE users ADD COLUMN x TEXT','ALTER TABLE users ADD COLUMN tries INTEGER DEFAULT 0','CREATE UNIQUE INDEX IF NOT EXISTS i_x ON users(x)'];

// marca la cuenta de X como verificada; false si ese usuario de X ya lo usa otra persona
async function verifyX(env,id,handle){
 try{const r=await q(env,'UPDATE users SET x=?,verified=1,points=points+? WHERE id=? AND x IS NULL',handle,XPTS,id).run();
  if(r.meta.changes)await credit(env,id);return true}catch{return false}}

// Perfil de X: FxTwitter (gratis, no oficial) y, si existe X_BEARER_TOKEN, la API oficial (de pago)
async function xProfile(env,h){
 const get=async(url,headers)=>{try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(6000)});
   const j=await r.json().catch(()=>({}));if(!j.user&&!j.data)console.error('X lookup',r.status,url);return j}
  catch(e){console.error('X lookup',e.message,url);return{}}};
 for(const path of ['2/profile/','']){const u=(await get('https://api.fxtwitter.com/'+path+h,{'user-agent':'NOT-Comunidad-Bot (+https://noteligible.vip)'})).user;
  if(u)return u;}
 if(env.X_BEARER_TOKEN){const u=(await get(`https://api.x.com/2/users/by/username/${h}?user.fields=description,public_metrics`,{authorization:'Bearer '+env.X_BEARER_TOKEN})).data;
  if(u)return{followers:u.public_metrics?.followers_count,description:u.description};}
 return null}

// Tareas de X: solo consultas gratis. PINNED_TWEET (variable en Cloudflare) = enlace o ID del tweet fijado
const XUSER='noteligiblevip', XT={follow:50,repost:50,comment:40,quote:80}, wait=new Map();
const pinned=env=>String(env.PINNED_TWEET||'').match(/(\d{10,20})(?!.*\d{10})/)?.[1];
const taskKey=(env,t)=>t==='follow'?'follow':`${t}:${pinned(env)}`; // si cambias el tweet fijado, las tareas se renuevan

async function fx(path){
 try{const r=await fetch('https://api.fxtwitter.com/2/'+path,{headers:{'user-agent':'NOT-Comunidad-Bot (+https://noteligible.vip)'},signal:AbortSignal.timeout(8000)});
  if(!r.ok){console.error('X lookup',r.status,path);return null}return await r.json()}
 catch(e){console.error('X lookup',e.message,path);return null}}

// true: está en la lista; false: no aparece; null: no se pudo consultar
async function inList(path,handle){let cursor='';
 for(let i=0;i<5;i++){const d=await fx(path+'?count=100'+(cursor&&'&cursor='+encodeURIComponent(cursor)));
  if(!Array.isArray(d?.results))return null;
  if(d.results.some(x=>x.screen_name?.toLowerCase()===handle))return true;
  cursor=d.cursor?.bottom;if(!cursor||!d.results.length)break;}
 return false}

async function award(env,id,type,proof){
 const r=await q(env,"INSERT OR IGNORE INTO done VALUES(?,?,'ok',?)",id,taskKey(env,type),proof).run();
 if(r.meta.changes)await add(env,id,XT[type]);return !!r.meta.changes}

async function top(env){return (await q(env,'SELECT name,points,refs FROM users WHERE points>0 ORDER BY points DESC,id LIMIT 50').all()).results}

async function sign(env,v){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return [...new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(v)))].map(b=>b.toString(16).padStart(2,'0')).join('')}

// pantalla única tipo app: edita el mismo mensaje
async function screen(env,id,caption,kb,mid){const m={chat_id:id,caption,reply_markup:{inline_keyboard:kb}};
 if(mid&&(await tg(env,'editMessageCaption',{...m,message_id:mid})).ok)return;
 if(!(await tg(env,'sendPhoto',{...m,photo:IMG})).ok)await send(env,id,caption,kb);}

// ───── Moderación del grupo (solo grupos; no toca puntos ni la web) ─────
const WARN_MAX=3, WARN_MUTE=86400, warnedLink=new Map(), welcomed=new Map();
const ALLOWED=['noteligible.vip','basescan.org','github.com/remix047','x.com/noteligiblevip','t.me/noteligiblerewards','t.me/noteligiblexyz','t.me/noteligible_bot'];
const HELP='🛡 Admin commands (reply to a user’s message, or add their numeric ID):\n/ban · /unban\n/mute 30m (m, h or d) · /unmute\n/warn (3rd warning = 24h mute) · /unwarn · /warns\n\nEveryone: /rules';
const RULES='📜 Rules\n1. Be respectful.\n2. No spam or unapproved links.\n3. Never share your seed phrase or private key.\n4. Admins will never message you first asking for money or keys.';

const allowedUrl=raw=>{try{const u=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?raw:'https://'+raw);if(!/^https?:$/.test(u.protocol)||u.username)return false;
  const x=(u.hostname.replace(/^www\./,'')+u.pathname).toLowerCase();return ALLOWED.some(a=>x===a||x.startsWith(a+'/'))}catch{return false}};
const badLink=m=>{const text=m.text||m.caption||'';return (m.entities||m.caption_entities||[]).some(e=>
  e.type==='url'?!allowedUrl(text.slice(e.offset,e.offset+e.length)):e.type==='text_link'&&!allowedUrl(e.url))};
const isAdmin=async(env,chat,uid)=>{const r=await tg(env,'getChatMember',{chat_id:chat,user_id:uid});
  return r.ok?['creator','administrator'].includes(r.result.status):null}; // null: no se pudo comprobar
const tag=u=>u.username?'@'+u.username:(u.first_name||'User '+u.id);
const mute=(env,chat,uid,secs)=>tg(env,'restrictChatMember',{chat_id:chat,user_id:uid,permissions:{can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false},use_independent_chat_permissions:true,until_date:Math.floor(Date.now()/1000)+secs});

async function moderate(env,m,edited){
 const chat=m.chat.id, say=t=>send(env,chat,t);
 if(m.is_automatic_forward)return;
 const anon=m.sender_chat?.id===chat; // administrador anónimo
 if(m.new_chat_members){const who=m.new_chat_members.filter(u=>!u.is_bot);
  if(who.length&&Date.now()-(welcomed.get(chat)||0)>30000){welcomed.set(chat,Date.now());
   await say(`🦥 Welcome ${who.map(tag).slice(0,5).join(', ')}!\n⚠️ Admins never DM you first. Never share your seed phrase.\nType /rules to see the group rules.`);}
  return;}
 const cmd=!edited&&(m.text||'').match(/^\/(ban|unban|mute|unmute|warn|unwarn|warns|rules|help)(?:@(\w+))?(?:\s+([\s\S]*))?$/i);
 if(cmd&&(!cmd[2]||cmd[2].toLowerCase()===String(env.BOT_NAME||'').replace('@','').toLowerCase())){
  const name=cmd[1].toLowerCase(), args=(cmd[3]||'').trim().split(/\s+/).filter(Boolean);
  if(name==='rules')return say(RULES);
  if(!(anon||(!m.sender_chat&&await isAdmin(env,chat,m.from.id))))return; // se ignora a quien no es admin
  if(name==='help')return say(HELP);
  const r=m.reply_to_message, replied=r&&!r.forum_topic_created&&!r.sender_chat?r.from:null;
  const typed=!replied&&/^\d{5,15}$/.test(args[0]||'')?+args.shift():0;
  const target=replied||(typed?{id:typed}:null);
  if(!target)return say('Reply to the user’s message with the command, or add their numeric ID.');
  const uid=target.id, who=tag(target), done=(res,ok)=>say(res.ok?ok:'⚠️ I could not do that. Check that I am an admin with “Ban users” and that the ID is right.');
  if(['ban','mute','warn'].includes(name)){const a=await isAdmin(env,chat,uid);
   if(a)return say('I can’t act against an admin.');
   if(a===null&&name==='warn')return say('⚠️ I could not find that member.');}
  if(name==='ban')return done(await tg(env,'banChatMember',{chat_id:chat,user_id:uid}),`🔨 ${who} was banned.`);
  if(name==='unban')return done(await tg(env,'unbanChatMember',{chat_id:chat,user_id:uid,only_if_banned:true}),`✅ ${who} can join again.`);
  if(name==='mute'){const d=(args[0]||'1h').match(/^(\d+)([mhd])$/i);
   if(!d||!+d[1])return say('Use a time like 30m, 2h or 1d.');
   const secs=Math.min(365*86400,d[1]*{m:60,h:3600,d:86400}[d[2].toLowerCase()]);
   return done(await mute(env,chat,uid,secs),`🔇 ${who} is muted for ${d[1]}${d[2].toLowerCase()}.`);}
  if(name==='unmute'){const c=await tg(env,'getChat',{chat_id:chat});
   if(!c.ok||!c.result.permissions)return done({ok:false});
   return done(await tg(env,'restrictChatMember',{chat_id:chat,user_id:uid,permissions:c.result.permissions,use_independent_chat_permissions:true}),`🔊 ${who} can talk again.`);}
  await q(env,'CREATE TABLE IF NOT EXISTS warns(chat INTEGER,uid INTEGER,n INTEGER,PRIMARY KEY(chat,uid))').run();
  const clear=()=>q(env,'DELETE FROM warns WHERE chat=? AND uid=?',chat,uid).run();
  if(name==='unwarn'){await clear();return say(`✅ Warnings cleared for ${who}.`);}
  if(name==='warns'){const w=await q(env,'SELECT n FROM warns WHERE chat=? AND uid=?',chat,uid).first();return say(`${who}: ${w?.n||0}/${WARN_MAX} warnings.`);}
  const w=await q(env,'INSERT INTO warns VALUES(?,?,1) ON CONFLICT(chat,uid) DO UPDATE SET n=n+1 RETURNING n',chat,uid).first();
  if(w.n<WARN_MAX)return say(`⚠️ ${who} warned (${w.n}/${WARN_MAX}).`+(args.length?' Reason: '+args.join(' ').slice(0,200):''));
  const res=await mute(env,chat,uid,WARN_MUTE);if(res.ok)await clear();
  return done(res,`🔇 ${who} reached ${WARN_MAX} warnings and is muted for 24h.`);}
 // filtro de enlaces (se desactiva con la variable ANTILINK=off)
 if(env.ANTILINK==='off'||anon||!badLink(m))return;
 if(!m.sender_chat&&await isAdmin(env,chat,m.from.id)!==false)return; // ante la duda no borra
 const del=await tg(env,'deleteMessage',{chat_id:chat,message_id:m.message_id});
 if(del.ok&&Date.now()-(warnedLink.get(chat)||0)>30000){warnedLink.set(chat,Date.now());await say('🚫 A link was removed. Only official links are allowed.');}}

async function handle(env,up,origin){
 const gm=up.message||up.edited_message;
 if(gm&&['group','supergroup'].includes(gm.chat.type))return moderate(env,gm,!up.message);
 const cb=up.callback_query, m=cb?.message||up.message; if(!m||m.chat.type!=='private')return;
 const from=cb?cb.from:m.from, id=from.id, data=(cb?cb.data:m.text||'').trim();
 if(cb)await tg(env,'answerCallbackQuery',{callback_query_id:cb.id});
 let u=await user(env,id);
 if(!u){const ref=+(data.match(/^\/start (\d+)$/)?.[1]||0);
  await q(env,'INSERT OR IGNORE INTO users(id,name,ref) VALUES(?,?,?)',id,String(from.first_name||'Sloth').slice(0,24),ref!==id&&await user(env,ref)?ref:null).run();}
 const show=async(t,kb=[back])=>screen(env,id,t,kb,cb&&m.message_id);
 const home=async note=>{u=await user(env,id);const d=Math.max(0,Math.ceil((END-Date.now())/864e5));
  return show(`${note?note+'\n\n':''}🦥 ${u.name} · ${level(u.points)}\n⭐ ${u.points} points · 🤝 ${u.refs} referrals\n${bar(u.points,MIN)} minimum ${MIN}\n\n${u.verified?'✅':'1️⃣'} Verify your X\n${u.wallet?'✅':'2️⃣'} Add your wallet\n3️⃣ Do tasks and invite\n\n⏳ ${d} days left · Pool: 5,000,000 NOT`,
  [[btn(u.verified?'✅ X':'𝕏 Verify X','x'),btn(u.wallet?'✅ Wallet':'👛 Wallet','wallet')],[btn('🎯 Tasks','tasks'),btn('🔥 Daily','daily')],[btn('🤝 Invite','ref'),btn('🏆 Leaderboard','top')],[{text:'🌐 Web',url:SITE}]])};
 if(data==='top'){const t=await top(env),p=await q(env,'SELECT COUNT(*)+1 n FROM users WHERE points>?',u?.points??0).first();
  return show('🏆 Leaderboard\n\n'+t.slice(0,10).map((x,i)=>`${['🥇','🥈','🥉'][i]||i+1+'.'} ${x.name} — ${x.points}`).join('\n')+`\n\nYour rank: #${p.n}`);}
 u=await user(env,id);
 if(data==='ref'){const link=`https://t.me/${env.BOT_NAME}?start=${id}`,next=Object.keys(BONUS).find(n=>n>u.refs);
  return show(`🌳 Your sloth tree\n${'🍃'.repeat(Math.min(u.refs,20))||'🌱'}\n\n+100 per friend with X and wallet\n+10 when your friends invite\n${next?`🎁 +${BONUS[next]} when you reach ${next}\n${bar(u.refs,next)}`:'👑 All bonuses unlocked'}\n\n${link}`,[[{text:'📤 Share',url:'https://t.me/share/url?url='+encodeURIComponent(link)}],back]);}
 if(Date.now()>END)return show('⏰ Campaign closed. Distribution before March 31, 2027.');
 if(data==='x')return show(u.x?`✅ X verified: @${u.x}`:`𝕏 Verify your account (${MINFOL}+ followers)\n\n1) Add NOT-${id} to your bio\n2) Send your username here with @`,[[{text:'✏️ Edit my bio',url:'https://x.com/settings/profile'}],back]);
 if(data==='wallet')return show(`👛 ${u.wallet?'Current wallet: '+u.wallet+'\n\nTo change it, paste':'Paste'} your Base address here (0x...).\nNever send your seed phrase.`);
 if(/^0x[0-9a-fA-F]{40}$/.test(data)){
  try{await q(env,'UPDATE users SET wallet=? WHERE id=?',data.toLowerCase(),id).run()}catch{return home('⚠️ That wallet is already registered')}
  await credit(env,id);return home('👛 Wallet saved');}
 // acepta @usuario o el enlace del perfil (x.com/usuario)
 const link=data.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter|fxtwitter)\.com\/[A-Za-z0-9_]+\/status\/(\d{2,20})(?:[\/?]\S*)?$/i)?.[1];
 const tweetUrl=`https://x.com/${XUSER}/status/${pinned(env)}`;
 if(data==='xc')return show(`💬 Comment +${XT.comment} · Quote +${XT.quote}\n\n1) Reply to or quote the pinned post\n2) Copy the link of YOUR reply or quote\n3) Paste it here`,[[{text:'➡️ Open post',url:tweetUrl}],[btn('⬅️ Tasks','tasks')]]);
 if(data==='xf'||data==='xr'||link){
  const again=[[btn('🎯 Tasks','tasks')],back];
  if(!u.x)return show('Verify your X first.',[[btn('𝕏 Verify X','x')],back]);
  const type=data==='xf'?'follow':data==='xr'?'repost':null;
  if(type!=='follow'&&!pinned(env))return show('This task is not available yet.',again);
  if(Date.now()-(wait.get(id)||0)<15000)return show('⏳ Wait 15 seconds and try again.',again);
  wait.set(id,Date.now());
  const fail='⚠️ I could not check X right now. Try again in a few minutes.';
  if(type){const ok=await inList(type==='follow'?`profile/${u.x}/following`:`status/${pinned(env)}/reposts`,type==='follow'?XUSER:u.x);
   if(ok===null)return show(fail,again);
   if(!ok)return show(type==='follow'?`❌ I can’t see that you follow @${XUSER} yet.`:'❌ I can’t see your repost yet. Wait a minute and try again.',again);
   return show(await award(env,id,type,u.x)?`✅ Done +${XT[type]}`:'Already completed.',again);}
  const t=(await fx('status/'+link))?.status;
  if(!t)return show(fail,again);
  if(t.author?.screen_name?.toLowerCase()!==u.x)return show(`❌ That post is not from @${u.x}.`,again);
  const got=[];
  if(t.replying_to?.status===pinned(env)&&await award(env,id,'comment',link))got.push(`Comment +${XT.comment}`);
  if(t.quote?.id===pinned(env)&&await award(env,id,'quote',link))got.push(`Quote +${XT.quote}`);
  return show(got.length?'✅ '+got.join(' · '):'❌ It must be a new reply or quote of the pinned post.',again);}
 const raw=data.match(/^(?:\/x\s+)?(?:@|(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?)([A-Za-z0-9_]{1,15})\/?(?:\?\S*)?$/i)?.[1],h=raw?.toLowerCase(); // h: para la base de datos; raw: tal como se escribió
 if(!cb&&!h&&!u.x&&/^[A-Za-z0-9_]{3,15}$/.test(data))return show(`Send your X username with @, like @${data}`);
 if(h){const code='NOT-'+id;
  if(u.x)return home('Your X is already verified');
  if(await q(env,'SELECT 1 FROM users WHERE x=?',h).first())return show('That X account is already registered.');
  if(!await q(env,'UPDATE users SET tries=COALESCE(tries,0)+1 WHERE id=? AND COALESCE(tries,0)<20 RETURNING tries',id).first())return show('You reached the limit of 20 attempts.');
  let d=await xProfile(env,raw);if(!d&&raw!==h)d=await xProfile(env,h);
  if(!d){await q(env,'UPDATE users SET tries=tries-1 WHERE id=?',id).run();return show('⚠️ I could not check that account. Check the username or try again later.',[back]);}
  const err=!(d.followers>=MINFOL)?`@${h} has ${d.followers??0} followers. You need ${MINFOL}+.`:!new RegExp(code+'(?![0-9])','i').test(d.description||'')?`I can’t see ${code} in the bio of @${h}. Save it, wait a few minutes and try again.`:'';
  if(err)return show('❌ '+err,[[btn('🔁 See instructions','x')],back]);
  return home(await verifyX(env,id,h)?`✅ X verified +${XPTS}`:'That account is already registered');}
 if(data==='daily'){const day=new Date().toISOString().slice(0,10),prev=new Date(Date.now()-864e5).toISOString().slice(0,10);
  const r=await q(env,'UPDATE users SET streak=CASE WHEN last_day=? THEN streak+1 ELSE 1 END,last_day=? WHERE id=? AND last_day<>? AND verified=1 RETURNING streak',prev,day,id,day).first();
  if(!r)return home(u.verified?'Already claimed today':'Verify your X first');
  const pts=Math.min(r.streak,7)*5;await add(env,id,pts);return home(`🔥 Day ${r.streak}: +${pts}`);}
 if(data==='join'){const c=await tg(env,'getChatMember',{chat_id:env.GROUP,user_id:id}),st=c.result;
  if(!(c.ok&&(['creator','administrator','member'].includes(st.status)||st.is_member)))return show('I can’t see you in the group yet. Join and verify again.',[[{text:'➡️ Join',url:TASKS.join[2]},btn('✅ Verify','join')],back]);
  const r=await q(env,"INSERT OR IGNORE INTO done VALUES(?,'join','ok','')",id).run();if(r.meta.changes)await add(env,id,TASKS.join[1]);
  return home('✅ Telegram completed');}
 if(data==='tasks'){const d=(await q(env,'SELECT task FROM done WHERE uid=?',id).all()).results.map(x=>x.task);
  const kb=[d.includes('join')?[btn('✅ Telegram','tasks')]:[{text:'➡️ Join Telegram',url:TASKS.join[2]},btn('✅ Verify','join')]];
  if(env.DISCORD_CLIENT_ID)kb.push(d.includes('discord')?[btn('✅ Discord','tasks')]:[{text:'➡️ Join Discord',url:'https://discord.com/invite/hY85WBTMr9'},{text:'✅ Verify',url:`${origin}/discord?u=${id}&s=${await sign(env,String(id))}`}]);
  const row=(t,label,open,check)=>d.includes(taskKey(env,t))?[btn('✅ '+label,'tasks')]:[{text:`➡️ ${label} +${XT[t]}`,url:open},btn('✅ Verify',check)];
  kb.push(row('follow','Follow on X','https://x.com/'+XUSER,'xf'));
  if(pinned(env)){const post=`https://x.com/${XUSER}/status/${pinned(env)}`;
   kb.push(row('repost','Repost',post,'xr'),row('comment','Comment',post,'xc'),row('quote','Quote',post,'xc'));}
  return show('🎯 Tasks\n\n1) Tap ➡️ and join\n2) Tap ✅ to verify\n\nTelegram +100 · Discord +100',[...kb,back]);}
 return home();}

async function discord(env,url){
 const redirect=url.origin+'/discord/callback', page=t=>new Response(t,{headers:{'content-type':'text/plain;charset=utf-8'}});
 if(url.pathname==='/discord'){const u=url.searchParams.get('u')||'',s=url.searchParams.get('s');
  if(s!==await sign(env,u))return page('Invalid link');
  return Response.redirect('https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,response_type:'code',scope:'identify guilds',redirect_uri:redirect,state:u+'.'+s}),302);}
 const [u,s]=(url.searchParams.get('state')||'').split('.'),code=url.searchParams.get('code');
 if(!code||s!==await sign(env,u||''))return page('Invalid link');
 const t=await (await fetch('https://discord.com/api/oauth2/token',{method:'POST',body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:redirect})})).json();
 const get=p=>fetch('https://discord.com/api/users/@me'+p,{headers:{authorization:'Bearer '+t.access_token}}).then(r=>r.json());
 const me=await get(''),guilds=await get('/guilds');
 if(!me.id||!Array.isArray(guilds)||!guilds.some(g=>g.id===env.GUILD_ID))return page('Join the Discord first, then verify again.');
 if(await q(env,"SELECT 1 FROM done WHERE task='discord' AND proof=?",me.id).first())return page('That Discord account was already used.');
 const r=await q(env,"INSERT OR IGNORE INTO done VALUES(?,'discord','ok',?)",+u,me.id).run();
 if(r.meta.changes){await add(env,+u,TASKS.discord[1]);await send(env,+u,`✅ Discord verified +${TASKS.discord[1]}`);}
 return page('✅ Verified. Go back to Telegram.');}

export default{async fetch(req,env){
 const url=new URL(req.url),key=url.searchParams.get('key'),auth=env.ADMIN_KEY&&key===env.ADMIN_KEY;
 if(req.method==='POST'&&url.pathname==='/webhook'){
  if(req.headers.get('x-telegram-bot-api-secret-token')!==env.WEBHOOK_SECRET)return new Response('no',{status:401});
  try{await handle(env,await req.json(),url.origin)}catch(e){console.error(e.stack)}
  return new Response('ok');}
 if(url.pathname.startsWith('/discord'))return discord(env,url);
 if(url.pathname==='/setup'&&auth){for(const s of SCHEMA)await env.DB.prepare(s).run();
  for(const s of EXTRA)try{await env.DB.prepare(s).run()}catch{}
  return Response.json(await tg(env,'setWebhook',{url:url.origin+'/webhook',secret_token:env.WEBHOOK_SECRET,allowed_updates:['message','edited_message','callback_query']}));}
 if(url.pathname==='/api/top'){const s=await q(env,'SELECT COUNT(*) users,COALESCE(SUM(points),0) points FROM users WHERE points>0').first();
  return Response.json({...s,end:END,bot:env.BOT_NAME,top:await top(env)},{headers:{'access-control-allow-origin':'*','cache-control':'public, max-age=60'}});}
 if(url.pathname==='/export.csv'&&auth){const rows=(await q(env,'SELECT wallet,points FROM users WHERE verified=1 AND wallet IS NOT NULL AND points>=? ORDER BY points DESC',MIN).all()).results;
  const total=rows.reduce((s,r)=>s+r.points,0);
  return new Response('wallet,points,not\n'+rows.map(r=>`${r.wallet},${r.points},${Math.min(CAP,Math.floor(POOL*r.points/total))}`).join('\n'),{headers:{'content-type':'text/csv'}});}
 return new Response('NOT bot is running 🦥');}};
