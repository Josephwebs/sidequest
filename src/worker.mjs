const statuses=['Disponible para misiones','Buscando Crew','Buscando amigos','Disponible para aventuras','Disponible para desafíos','Ocupado','No molestar','Desconectado'];
const points=[[50,25],[100,50],[250,100],[500,200],[1000,500]];
const types={'index.html':'text/html','app.js':'text/javascript','style.css':'text/css','sw.js':'text/javascript','manifest.webmanifest':'application/manifest+json','icon.svg':'image/svg+xml','icon-192.png':'image/png','icon-512.png':'image/png'};
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
function requireThat(condition,message='Operación no autorizada',status=403){
 if(!condition) throw Object.assign(new Error(message),{status});
}
function clean(value,max,required=true){
 const result=typeof value==='string'?value.trim():'';
 requireThat((result||!required)&&result.length<=max,'Revisa los campos del formulario.',400);
 return result;
}
const uid=()=>crypto.randomUUID();
export default {async fetch(request,env){
 const url=new URL(request.url);
 const path=url.pathname;
 if(!path.startsWith('/api/')){
  const file=path==='/'?'index.html':path.slice(1);
  if(!Object.hasOwn(assets,file)) return new Response('No encontrado',{status:404});
  return new Response(file.endsWith('.png')?Uint8Array.from(atob(assets[file]),c=>c.charCodeAt(0)):assets[file],{headers:{'Content-Type':types[file],'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Referrer-Policy':file==='index.html'?'strict-origin-when-cross-origin':'no-referrer'}});
 }
 try{
  const db=env.DB;
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const one=(sql,...args)=>q(sql,...args).first();
  const all=async(sql,...args)=>(await q(sql,...args).all()).results;
  const run=(sql,...args)=>q(sql,...args).run();
  if(path.startsWith('/api/auth/'))return await emailAuth(request,url,env,q,one,run);
  const emailSession=await emailIdentity(request,one);
  const nativeId=request.headers.get('oai-authenticated-user-id');
  const user=emailSession?.player_id||nativeId;
  const emailAvailable=emailEnabled(env);
  if(path==='/api/session'&&!user)return json({signedIn:false,emailAvailable});
  requireThat(user,'Inicia sesión para continuar.',401);
  const member=(crew,player=user)=>one('SELECT role FROM members WHERE crew=? AND player=?',crew,player);
  const blocked=(other)=>one('SELECT 1 FROM blocks WHERE (sender=? AND receiver=?) OR (receiver=? AND sender=?)',user,other,user,other);
  const friend=(other)=>one('SELECT 1 FROM friends WHERE accepted=1 AND ((sender=? AND receiver=?) OR (receiver=? AND sender=?))',user,other,user,other);
  const moderator=async(crew)=>requireThat(['fundador','administrador'].includes((await member(crew))?.role));
  const admin=Boolean(!emailSession&&env.SIDEQUEST_ADMIN_EMAIL&&request.headers.get('oai-authenticated-user-email')?.toLowerCase()===env.SIDEQUEST_ADMIN_EMAIL.toLowerCase());
  requireThat(admin||!(await one('SELECT 1 FROM restrictions WHERE player=?',user)),'Esta cuenta tiene el acceso suspendido.');
  const profile=await one('SELECT * FROM players WHERE id=?',user);
  if(path==='/api/session') return json({signedIn:true,profile,admin,emailAvailable,emailSession:!!emailSession,nativeSignedIn:!!nativeId,canLinkEmail:emailAvailable&&!emailSession&&!!nativeId});
  if(request.method==='POST'){
   requireThat(request.headers.get('Origin')===url.origin,'Origen no autorizado.');
   requireThat(request.headers.get('Content-Type')?.startsWith('application/json'),'Formato inválido.',400);
   requireThat(Number(request.headers.get('Content-Length')||0)<=18000,'Solicitud demasiado grande.',413);
  }
  if(path==='/api/profile'&&request.method==='POST'){
   const b=await request.json();
   const name=clean(b.name,22);
   requireThat(/^[\p{L}\p{N}_-]{3,22}$/u.test(name),'Usa entre 3 y 22 letras, números, guiones o guiones bajos.',400);
   const now=new Date();
   const date=Date.parse(b.birth);
   const adultDate=new Date(now);
   adultDate.setUTCFullYear(now.getUTCFullYear()-18);
   requireThat(profile||(Number.isFinite(date)&&date<now.getTime()&&date>=Date.UTC(1900,0,1)),'Ingresa una fecha de nacimiento válida.',400);
   const availability=statuses.includes(b.availability)?b.availability:statuses[0];
   const discoverable=Number(b.discoverable==='on');
   if(profile) await run('UPDATE players SET name=?,city=?,avatar=?,bio=?,availability=?,discoverable=? WHERE id=?',name,clean(b.city,70,false),clean(b.avatar,16),clean(b.bio,300,false),availability,discoverable,user);
   else await run('INSERT INTO players(id,name,adult,city,avatar,bio,availability,discoverable) VALUES(?,?,?,?,?,?,?,?)',user,name,Number(date<=adultDate.getTime()),clean(b.city,70,false),clean(b.avatar,16),clean(b.bio,300,false),availability,discoverable);
   return json({ok:true});
  }
  requireThat(profile,'Completa tu perfil.',409);
  if(path==='/api/state'&&request.method==='GET'){
   if(profile.presence<Math.floor(Date.now()/1000)-60)await run('UPDATE players SET presence=unixepoch() WHERE id=?',user);
   const [crews,discover,missions,wallet,transactions,contacts]=await Promise.all([
    all('SELECT c.*,m.role FROM crews c JOIN members m ON c.id=m.crew WHERE m.player=? ORDER BY c.name',user),
    all("SELECT c.id,c.name,c.category,c.description,c.city,c.mode,(SELECT count(*) FROM members WHERE crew=c.id) AS players FROM crews c WHERE mode IN ('public','request') AND NOT EXISTS (SELECT 1 FROM blocks WHERE (sender=? AND receiver=c.owner) OR (receiver=? AND sender=c.owner)) ORDER BY c.name LIMIT 100",user,user),
    all('SELECT m.*,p.name AS player_name FROM missions m JOIN players p ON p.id=m.player WHERE (m.player=? OR m.owner=?) ORDER BY m.updated DESC LIMIT 100',user,user),
    all('SELECT crew,SUM(xp) AS xp,SUM(coins) AS coins FROM ledger WHERE player=? GROUP BY crew',user),
    all('SELECT crew,xp,coins,created FROM ledger WHERE player=? ORDER BY created DESC LIMIT 20',user),
    all('SELECT p.id,p.name,p.avatar,p.city,p.bio,p.availability,p.presence,f.sender,f.accepted FROM friends f JOIN players p ON p.id=CASE WHEN f.sender=? THEN f.receiver ELSE f.sender END WHERE (f.sender=? OR f.receiver=?) AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.sender=? AND b.receiver=p.id) OR (b.receiver=? AND b.sender=p.id))',user,user,user,user,user)
   ]);
   return json({profile,crews,discover,missions,wallet,transactions,contacts});
  }
  if(path==='/api/search'&&request.method==='GET'){
   const s=clean(url.searchParams.get('q'),22);
   return json(await all('SELECT id,name,avatar,CASE WHEN discoverable=1 THEN city ELSE NULL END AS city,CASE WHEN discoverable=1 THEN bio ELSE NULL END AS bio,availability FROM players p WHERE p.id<>? AND instr(lower(name),lower(?))>0 AND (?=1 AND p.adult=1 AND (p.discoverable=1 OR p.name=? COLLATE NOCASE) OR EXISTS(SELECT 1 FROM members x JOIN members y ON x.crew=y.crew WHERE x.player=? AND y.player=p.id)) AND NOT EXISTS(SELECT 1 FROM blocks WHERE (sender=? AND receiver=p.id) OR (receiver=? AND sender=p.id)) ORDER BY name LIMIT 20',user,s,profile.adult,s,user,user,user));
  }
  if(path==='/api/crew'&&request.method==='GET'){
   const id=url.searchParams.get('id');
   const role=await member(id);
   requireThat(role);
   const [players,rewards,redemptions,requests]=await Promise.all([
    all('SELECT p.id,p.name,p.avatar,m.role FROM members m JOIN players p ON p.id=m.player WHERE crew=?',id),
    all('SELECT * FROM rewards WHERE crew=?',id),
    all('SELECT r.*,w.name,w.owner FROM redemptions r JOIN rewards w ON w.id=r.reward WHERE w.crew=? AND (w.owner=? OR r.player=?)',id,user,user),
    ['fundador','administrador'].includes(role.role)?all('SELECT p.id,p.name FROM requests r JOIN players p ON p.id=r.player WHERE r.crew=?',id):[]
   ]);
   return json({players,rewards,redemptions,requests});
  }
  async function eventAccess(id){
   const event=await one('SELECT * FROM events WHERE id=?',id);
   return event&&(event.crew?await member(event.crew):profile.adult)&&!(await blocked(event.owner))?event:null;
  }
  if(path==='/api/events'&&request.method==='GET'){
   return json(await all(`SELECT e.*,p.name AS organizer,(SELECT count(*) FROM attendance WHERE event=e.id) AS attendees,
    EXISTS(SELECT 1 FROM attendance WHERE event=e.id AND player=?) AS going FROM events e JOIN players p ON p.id=e.owner
    WHERE e.starts>=unixepoch()-86400 AND ((?=1 AND e.crew IS NULL) OR EXISTS(SELECT 1 FROM members WHERE crew=e.crew AND player=?))
    AND NOT EXISTS(SELECT 1 FROM blocks WHERE (sender=? AND receiver=e.owner) OR (receiver=? AND sender=e.owner))
    ORDER BY e.starts LIMIT 100`,user,profile.adult,user,user,user));
  }
  if(path==='/api/notifications'&&request.method==='GET'){
   return json(await all(`SELECT kind,description,created,id FROM (
    SELECT 'mission' AS kind,title AS description,updated AS created,id FROM missions WHERE (player=? OR owner=?) AND state IN ('pending','review','completed')
    UNION ALL SELECT 'crew',c.name,0,c.id FROM requests r JOIN crews c ON c.id=r.crew WHERE c.owner=?
    UNION ALL SELECT 'friend',p.name,0,p.id FROM friends f JOIN players p ON p.id=f.sender WHERE f.receiver=? AND f.accepted=0
    UNION ALL SELECT 'reward',w.name,l.created,r.id FROM redemptions r JOIN rewards w ON w.id=r.reward JOIN ledger l ON l.id='redemption:'||r.id WHERE w.owner=?
   ) ORDER BY created DESC LIMIT 40`,user,user,user,user,user));
  }
  if(path==='/api/admin'&&request.method==='GET'){
   requireThat(admin);
   return json({
    totals:await one('SELECT (SELECT count(*) FROM players) AS players,(SELECT count(*) FROM crews) AS crews,(SELECT count(*) FROM missions) AS missions,(SELECT count(*) FROM events) AS events'),
    reports:await all("SELECT r.*,p.name FROM reports r LEFT JOIN players p ON p.id=r.reporter WHERE r.status='open' ORDER BY r.created DESC LIMIT 100"),
    players:await all('SELECT p.id,p.name,p.city,EXISTS(SELECT 1 FROM restrictions WHERE player=p.id) AS suspended FROM players p ORDER BY p.created DESC LIMIT 100')
   });
  }
  async function channel(kind,id){
   if(kind==='event'){requireThat(await eventAccess(id));return id;}
   if(kind==='crew'){requireThat(await member(id));return id;}
   if(kind==='mission'){
    const m=await one('SELECT owner,player FROM missions WHERE id=?',id);
    requireThat(m&&(m.owner===user||m.player===user)&&!(await blocked(m.owner===user?m.player:m.owner)));
    return id;
   }
   requireThat(kind==='dm'&&await friend(id)&&!(await blocked(id)));
   return JSON.stringify([user,id].sort());
  }
  if(path==='/api/messages'&&request.method==='GET'){
   const kind=url.searchParams.get('kind');
   const target=await channel(kind,url.searchParams.get('id'));
   return json((await all('SELECT m.*,p.name FROM messages m JOIN players p ON p.id=m.sender WHERE kind=? AND target=? AND NOT EXISTS(SELECT 1 FROM blocks WHERE (sender=? AND receiver=m.sender) OR (receiver=? AND sender=m.sender)) ORDER BY m.id DESC LIMIT 100',kind,target,user,user)).reverse());
  }
  if(path==='/api/radar'&&request.method==='GET'){
   return json(await all(`SELECT l.player,l.lat,l.lon,l.mode,l.updated,p.name,p.avatar,p.availability FROM locations l JOIN players p ON p.id=l.player
    WHERE l.expires>unixepoch() AND l.updated>=unixepoch()-120 AND NOT EXISTS(SELECT 1 FROM blocks WHERE (sender=? AND receiver=l.player) OR (receiver=? AND sender=l.player))
    AND ((l.mode='public' AND ?=1 AND p.adult=1) OR (l.mode='custom' AND l.target=?) OR (l.mode='friends' AND EXISTS(SELECT 1 FROM friends WHERE accepted=1 AND ((sender=? AND receiver=l.player) OR (receiver=? AND sender=l.player)))) OR (l.mode='crew' AND EXISTS(SELECT 1 FROM members WHERE crew=l.target AND player=?))) LIMIT 100`,user,user,profile.adult,user,user,user,user));
  }
  requireThat(request.method==='POST'&&path==='/api/action','Ruta inexistente.',404);
  const b=await request.json();
  const id=typeof b.id==='string'?b.id:'';
  switch(b.action){
   case 'createCrew':{
    const crew=uid();
    requireThat(['private','public','request'].includes(b.mode));
    await db.batch([
     q('INSERT INTO crews VALUES(?,?,?,?,?,?,?)',crew,clean(b.name,45),user,clean(b.category,30),clean(b.description,500,false),clean(b.city,70,false),b.mode),
     q("INSERT INTO members VALUES(?,?,'fundador')",crew,user)
    ]);
    return json({id:crew});
   }
   case 'invite':{
    await moderator(id);
    const code=uid().replaceAll('-','');
    await run('INSERT INTO invites VALUES(?,?,unixepoch()+604800)',code,id);
    return json({code});
   }
   case 'join':{
    const invite=b.code?await one('SELECT crew FROM invites WHERE code=? AND expires>unixepoch()',clean(b.code,40)):null;
    const crew=await one('SELECT * FROM crews WHERE id=?',invite?.crew??id);
    requireThat(crew&&!(await blocked(crew.owner))&&(crew.mode!=='private'||invite),'Invitación no válida o Crew no disponible.',404);
    if(crew.mode==='request'&&!invite) await run('INSERT OR IGNORE INTO requests VALUES(?,?)',crew.id,user);
    else await run("INSERT OR IGNORE INTO members VALUES(?,?,'miembro')",crew.id,user);
    break;
   }
   case 'admit':{
    await moderator(id);
    requireThat(!(await blocked(b.player)));
    await db.batch([q("INSERT OR IGNORE INTO members SELECT crew,player,'miembro' FROM requests WHERE crew=? AND player=?",id,b.player),q('DELETE FROM requests WHERE crew=? AND player=?',id,b.player)]);
    break;
   }
   case 'friend':{
    const other=await one('SELECT adult FROM players WHERE id=?',id);
    requireThat(id!==user&&other&&!(await blocked(id)));
    const peer=await one('SELECT 1 FROM members a JOIN members b USING(crew) WHERE a.player=? AND b.player=?',user,id);
    requireThat((profile.adult&&other.adult)||(!profile.adult&&!other.adult&&peer),'Este jugador no puede recibir esa solicitud.');
    await db.batch([q('UPDATE friends SET accepted=1 WHERE sender=? AND receiver=?',id,user),q('INSERT OR IGNORE INTO friends(sender,receiver) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM friends WHERE sender=? AND receiver=?)',user,id,id,user)]);
    break;
   }
   case 'unfriend':
    await run('DELETE FROM friends WHERE (sender=? AND receiver=?) OR (receiver=? AND sender=?)',user,id,user,id);
    break;
   case 'block':
    requireThat(id!==user&&await one('SELECT id FROM players WHERE id=?',id));
    await db.batch([q('INSERT OR IGNORE INTO blocks VALUES(?,?)',user,id),q('DELETE FROM friends WHERE (sender=? AND receiver=?) OR (receiver=? AND sender=?)',user,id,user,id)]);
    break;
   case 'memberRole':{
    const crew=await one('SELECT owner FROM crews WHERE id=?',id);
    requireThat(crew?.owner===user&&b.player!==user);
    requireThat(['administrador','moderador','miembro'].includes(b.role),'Rol inválido.',400);
    await run('UPDATE members SET role=? WHERE crew=? AND player=?',b.role,id,b.player);
    break;
   }
   case 'removeMember':{
    await moderator(id);
    const membership=await member(id,b.player);
    requireThat(membership&&membership.role!=='fundador'&&(membership.role!=='administrador'||(await member(id)).role==='fundador'));
    await db.batch([q('DELETE FROM members WHERE crew=? AND player=?',id,b.player),q("DELETE FROM locations WHERE player=? AND mode='crew' AND target=?",b.player,id)]);
    break;
   }
   case 'mission':{
    const player=b.player||user;
    const crew=b.crew||null;
    requireThat(Number.isInteger(b.difficulty)&&points[b.difficulty],'Dificultad inválida.',400);
    if(crew) requireThat(await member(crew)&&await member(crew,player));
    if(player!==user) requireThat(!(await blocked(player))&&(crew||await friend(player)));
    await run('INSERT INTO missions(id,owner,player,crew,title,description,difficulty,state,due) VALUES(?,?,?,?,?,?,?,?,?)',uid(),user,player,crew,clean(b.title,85),clean(b.description,1200),b.difficulty,user===player?'accepted':'pending',clean(b.due,10,false));
    break;
   }
   case 'missionState':{
    const m=await one('SELECT * FROM missions WHERE id=?',id);
    requireThat(m&&(m.player===user||m.owner===user)&&!(await blocked(m.player===user?m.owner:m.player)));
    const next=b.next;
    const isPlayer=m.player===user,isOwner=m.owner===user;
    const allowed=(m.state==='pending'&&isPlayer&&['accepted','rejected'].includes(next))||(m.state==='accepted'&&isPlayer&&next===(m.owner===m.player?'completed':'review'))||(m.state==='review'&&isOwner&&['completed','accepted'].includes(next))||(isOwner&&['pending','accepted','review'].includes(m.state)&&next==='cancelled');
    requireThat(allowed,'El estado de la misión ya cambió.',409);
    const proof=next==='review'||(next==='completed'&&m.state==='accepted')?clean(b.proof,1000,false):m.proof;
    const change=q('UPDATE missions SET state=?,proof=?,updated=unixepoch() WHERE id=? AND state=?',next,proof,id,m.state);
    if(next==='completed'){
     const [xp,coins]=points[m.difficulty];
     await db.batch([change,q("INSERT OR IGNORE INTO ledger(id,player,crew,xp,coins) SELECT 'mission:'||id,player,crew,?,? FROM missions WHERE id=? AND state='completed'",xp,coins,id)]);
     return json({ok:true,xp,coins});
    }
    await change.run();
    break;
   }
   case 'reward':
    requireThat(await member(id));
    requireThat(Number.isInteger(b.price)&&b.price>0&&b.price<=100000,'Precio inválido.',400);
    await run('INSERT INTO rewards VALUES(?,?,?,?,?,?)',uid(),id,user,clean(b.name,65),clean(b.description,500,false),b.price);
    break;
   case 'redeem':{
    const reward=await one('SELECT * FROM rewards WHERE id=?',id);
    requireThat(reward&&await member(reward.crew)&&!(await blocked(reward.owner)));
    const key=clean(b.key,36);
    requireThat(/^[a-f0-9-]{36}$/.test(key),'Solicitud inválida.',400);
    const exec=await db.batch([
     q("INSERT OR IGNORE INTO ledger(id,player,crew,xp,coins) SELECT ?,?,?,0,? WHERE (SELECT coalesce(sum(coins),0) FROM ledger WHERE player=? AND crew=?)>=?",'redemption:'+key,user,reward.crew,-reward.price,user,reward.crew,reward.price),
     q("INSERT OR IGNORE INTO redemptions SELECT ?,?,?,'pending' WHERE changes()=1 AND EXISTS(SELECT 1 FROM ledger WHERE id=? AND player=?)",key,id,user,'redemption:'+key,user)
    ]);
    const existing=await one('SELECT id FROM redemptions WHERE id=? AND reward=? AND player=?',key,id,user);
    requireThat(exec[1].meta.changes===1||existing,'Saldo insuficiente.',409);
    break;
   }
   case 'delivered':
    await run("UPDATE redemptions SET state='delivered' WHERE id=? AND EXISTS(SELECT 1 FROM rewards WHERE id=reward AND owner=?)",id,user);
    break;
   case 'message':{
    const target=await channel(b.kind,id);
    const recent=await one('SELECT count(*) AS total FROM messages WHERE sender=? AND created>=unixepoch()-60',user);
    requireThat(recent.total<35,'Espera antes de enviar más mensajes.',429);
    await run('INSERT INTO messages(sender,target,kind,body) VALUES(?,?,?,?)',user,target,b.kind,clean(b.body,2000));
    break;
   }
   case 'event':{
    const crew=b.crew||null;
    if(crew)requireThat(await member(crew));
    else requireThat(profile.adult===1,'Los eventos públicos son para adultos.');
    requireThat(Number.isInteger(b.starts)&&b.starts>Math.floor(Date.now()/1000),'La fecha debe ser futura.',400);
    requireThat(Number.isInteger(b.capacity)&&b.capacity>=2&&b.capacity<=500,'La capacidad debe estar entre 2 y 500.',400);
    const event=uid();
    await db.batch([
     q('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?)',event,user,crew,clean(b.name,75),clean(b.description,1000),b.starts,clean(b.city,70),clean(b.place,180),b.capacity),
     q('INSERT INTO attendance VALUES(?,?)',event,user)
    ]);
    break;
   }
   case 'rsvp':{
    const event=await eventAccess(id);
    requireThat(event&&event.starts>Math.floor(Date.now()/1000),'El evento ya comenzó o dejó de estar disponible.',409);
    if(b.leave)await run('DELETE FROM attendance WHERE event=? AND player=?',id,user);
    else{
     await run('INSERT OR IGNORE INTO attendance SELECT ?,? WHERE (SELECT count(*) FROM attendance WHERE event=?)<?',id,user,id,event.capacity);
     requireThat(await one('SELECT 1 FROM attendance WHERE event=? AND player=?',id,user),'Se agotaron los cupos.',409);
    }
    break;
   }
   case 'report':{
    requireThat(['player','mission','event','crew'].includes(b.kind));
    const reason=clean(b.reason,500);
    const existing=await one("SELECT id FROM reports WHERE reporter=? AND kind=? AND target=? AND status='open'",user,b.kind,id);
    requireThat(!existing,'Ya reportaste este contenido.',409);
    const recent=await one('SELECT count(*) AS total FROM reports WHERE reporter=? AND created>unixepoch()-3600',user);
    requireThat(recent.total<12,'Alcanzaste el límite temporal de reportes.',429);
    const target=b.kind==='player'?await one('SELECT id FROM players WHERE id=?',id):b.kind==='event'?await eventAccess(id):b.kind==='mission'?await one('SELECT id FROM missions WHERE id=? AND (owner=? OR player=?)',id,user,user):await one("SELECT id FROM crews WHERE id=? AND (mode<>'private' OR EXISTS(SELECT 1 FROM members WHERE crew=id AND player=?))",id,user);
    requireThat(target);
    await run('INSERT INTO reports(id,reporter,kind,target,reason) VALUES(?,?,?,?,?)',uid(),user,b.kind,id,reason);
    break;
   }
   case 'moderate':
    requireThat(admin);
    if(b.command==='report')await run("UPDATE reports SET status='closed' WHERE id=?",id);
    else if(b.command==='suspend'){
     requireThat(id!==user&&await one('SELECT 1 FROM players WHERE id=?',id));
     await db.batch([q('INSERT OR IGNORE INTO restrictions(player) VALUES(?)',id),q('DELETE FROM locations WHERE player=?',id)]);
    }else if(b.command==='restore')await run('DELETE FROM restrictions WHERE player=?',id);
    else requireThat(false,'Acción inválida.',400);
    break;
   case 'deleteAccount':{
    requireThat(b.confirm===profile.name,'El nombre de confirmación no coincide.',400);
    const operations=[
     q("UPDATE crews SET owner=(SELECT player FROM members WHERE crew=crews.id AND player<>? ORDER BY CASE role WHEN 'administrador' THEN 0 ELSE 1 END,player LIMIT 1) WHERE owner=? AND EXISTS(SELECT 1 FROM members WHERE crew=crews.id AND player<>?)",user,user,user),
     q("UPDATE members SET role='fundador' WHERE EXISTS(SELECT 1 FROM crews WHERE id=members.crew AND owner=members.player AND owner<>?)",user),
     q("DELETE FROM messages WHERE sender=? OR (kind='crew' AND target IN (SELECT id FROM crews WHERE owner=?)) OR (kind='mission' AND target IN (SELECT id FROM missions WHERE owner=? OR player=?)) OR (kind='event' AND target IN (SELECT id FROM events WHERE owner=?)) OR (kind='dm' AND EXISTS(SELECT 1 FROM json_each(CASE WHEN kind='dm' THEN messages.target ELSE '[]' END) WHERE value=?))",user,user,user,user,user,user),
     q('DELETE FROM attendance WHERE player=? OR event IN (SELECT id FROM events WHERE owner=?)',user,user),
     q('DELETE FROM events WHERE owner=?',user),
     q('DELETE FROM redemptions WHERE player=? OR reward IN (SELECT id FROM rewards WHERE owner=?)',user,user),
     q('DELETE FROM rewards WHERE owner=?',user),
     q('DELETE FROM missions WHERE owner=? OR player=?',user,user),
     q('DELETE FROM invites WHERE crew IN (SELECT id FROM crews WHERE owner=?)',user),
     q('DELETE FROM requests WHERE player=? OR crew IN (SELECT id FROM crews WHERE owner=?)',user,user),
     q("DELETE FROM locations WHERE player=? OR (mode='custom' AND target=?)",user,user),
     q('DELETE FROM ledger WHERE player=?',user),
     q('DELETE FROM members WHERE player=?',user),
     q('DELETE FROM crews WHERE owner=?',user),
     q('DELETE FROM friends WHERE sender=? OR receiver=?',user,user),
     q('DELETE FROM blocks WHERE sender=? OR receiver=?',user,user),
     q("DELETE FROM reports WHERE reporter=? OR (kind='player' AND target=?)",user,user),
     q('DELETE FROM login_codes WHERE link_player=? OR email_key IN (SELECT email_key FROM email_accounts WHERE player_id=?)',user,user),
     q('DELETE FROM login_sessions WHERE player_id=?',user),
     q('DELETE FROM email_accounts WHERE player_id=?',user),
     q('DELETE FROM players WHERE id=?',user)
    ];
    await db.batch(operations);
    break;
   }
   case 'ghost':
    await run('DELETE FROM locations WHERE player=?',user);
    break;
   case 'location':{
    const {mode,lat,lon}=b;
    requireThat(['public','crew','friends','custom'].includes(mode)&&Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lon)&&Math.abs(lon)<=180,'Ubicación inválida.',400);
    requireThat([900,3600,28800].includes(b.duration),'Duración inválida.',400);
    if(mode==='public') requireThat(profile.adult===1,'Free Roam público es para adultos.');
    if(mode==='crew') requireThat(await member(id));
    if(mode==='custom') requireThat(await friend(id)&&!(await blocked(id)));
    const approx=mode==='public'||((mode==='crew'||mode==='friends')&&!b.exact);
    const snap=(v)=>Math.floor(v/0.05)*0.05+0.025;
    if(b.refresh){
     await run('UPDATE locations SET lat=?,lon=?,updated=unixepoch() WHERE player=? AND mode=? AND target IS ? AND expires>unixepoch()',approx?snap(lat):lat,approx?snap(lon):lon,user,mode,id||null);
    }else{
     await run('INSERT INTO locations(player,mode,target,lat,lon,expires) VALUES(?,?,?,?,?,unixepoch()+?) ON CONFLICT(player) DO UPDATE SET mode=excluded.mode,target=excluded.target,lat=excluded.lat,lon=excluded.lon,expires=excluded.expires,updated=unixepoch()',user,mode,id||null,approx?snap(lat):lat,approx?snap(lon):lon,b.duration);
    }
    break;
   }
   default: requireThat(false,'Acción inexistente.',404);
  }
  return json({ok:true});
 }catch(error){
  if(error.status) return json({error:error.message},error.status);
  if(String(error.message).includes('UNIQUE constraint')) return json({error:'Ese nombre ya está en uso.'},409);
  console.error(error.message);
  return json({error:'No se pudo completar la operación.'},500);
 }
}};
