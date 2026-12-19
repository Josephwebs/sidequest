const loginCookie='__Host-sidequest';
const loginLifetime=30*86400;
const emailEnabled=env=>Boolean(env.SIDEQUEST_EMAIL_KEY?.length>=32&&env.SIDEQUEST_RESEND_API_KEY&&env.SIDEQUEST_EMAIL_FROM);
const bytesHex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
const encoder=new TextEncoder();
async function digest(value){
 return bytesHex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
}
async function authHash(env,value){
 const key=await crypto.subtle.importKey('raw',encoder.encode(env.SIDEQUEST_EMAIL_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return bytesHex(await crypto.subtle.sign('HMAC',key,encoder.encode(value)));
}
function emailAddress(value){
 const address=typeof value==='string'?value.trim().toLowerCase():'';
 requireThat(address.length<=254&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,63}$/.test(address),'Ingresa un correo válido.',400);
 return address;
}
function sixDigits(){
 const number=new Uint32Array(1);
 do{crypto.getRandomValues(number);}while(number[0]>=4294000000);
 return String(number[0]%1000000).padStart(6,'0');
}
function cookieValue(request){
 return request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-sidequest=([0-9a-f]{64})(?=;|$)/)?.[1];
}
function sessionResponse(token,maxAge){
 return Response.json({ok:true},{headers:{'Cache-Control':'no-store','Set-Cookie':loginCookie+'='+token+'; Max-Age='+maxAge+'; Path=/; Secure; HttpOnly; SameSite=Lax'}});
}
async function emailIdentity(request,one){
 const token=cookieValue(request);
 return token?one('SELECT player_id FROM login_sessions WHERE token_hash=? AND expires>unixepoch()',await digest(token)):null;
}
async function authInput(request,url){
 requireThat(request.method==='POST','Método no permitido.',405);
 requireThat(request.headers.get('Origin')===url.origin,'Origen no autorizado.');
 requireThat(request.headers.get('Content-Type')?.split(';')[0]==='application/json','Formato inválido.',400);
 requireThat(request.body,'Formato inválido.',400);
 const reader=request.body.getReader();
 const decoder=new TextDecoder();
 let text='',size=0;
 while(true){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>2048){await reader.cancel();requireThat(false,'Solicitud demasiado grande.',413);}
  text+=decoder.decode(value,{stream:true});
 }
 try{return JSON.parse(text+decoder.decode());}catch{requireThat(false,'Formato inválido.',400);}
}
async function emailAuth(request,url,env,q,one,run){
 const data=await authInput(request,url);
 if(url.pathname==='/api/auth/logout'){
  const token=cookieValue(request);
  if(token)await run('DELETE FROM login_sessions WHERE token_hash=?',await digest(token));
  return sessionResponse('',0);
 }
 requireThat(emailEnabled(env),'El acceso por correo aún no está disponible.',503);
 if(url.pathname==='/api/auth/code'){
  const address=emailAddress(data?.email);
  const nativeId=request.headers.get('oai-authenticated-user-id');
  const nativeEmail=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const link=data.link===true;
  requireThat(!link||(nativeId&&nativeEmail===address),'Para conservar tu perfil, usa el mismo correo de tu cuenta de ChatGPT.',400);
  const emailKey=await authHash(env,'email:'+address);
  const hour=Math.floor(Date.now()/3600000);
  const expires=(hour+1)*3600;
  const network=await authHash(env,'network:'+(request.headers.get('CF-Connecting-IP')||'unknown'));
  const count='INSERT INTO login_limits(bucket,hits,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<?';
  const gatedCount=count.replace('VALUES(?,1,?)','SELECT ?,1,? WHERE changes()=1');
  const limits=await env.DB.batch([
   q('DELETE FROM login_codes WHERE expires<=unixepoch()'),
   q('DELETE FROM login_sessions WHERE expires<=unixepoch()'),
   q('DELETE FROM login_limits WHERE expires<=unixepoch()'),
   q(count,'email:'+hour+':'+emailKey,expires,5),
   q(gatedCount,'network:'+hour+':'+network,expires,25),
   q(gatedCount,'global:'+hour,expires,250)
  ]);
  requireThat(limits.slice(3).every(item=>item.meta.changes===1),'Demasiadas solicitudes. Intenta más tarde.',429);
  const id=uid();
  const code=sixDigits();
  const codeHash=await authHash(env,'code:'+id+':'+code);
  const saved=await run(`INSERT INTO login_codes(id,email_key,code_hash,link_player,created,expires)
   VALUES(?,?,?,?,unixepoch(),unixepoch()+600) ON CONFLICT(email_key) DO UPDATE SET
   id=excluded.id,code_hash=excluded.code_hash,link_player=excluded.link_player,created=excluded.created,
   expires=excluded.expires,attempts=0,used=0 WHERE login_codes.created<=unixepoch()-60`,id,emailKey,codeHash,link?nativeId:null);
  requireThat(saved.meta.changes===1,'Espera un minuto antes de pedir otro código.',429);
  try{
   const sent=await fetch('https://api.resend.com/emails',{
    method:'POST',
    headers:{'Authorization':'Bearer '+env.SIDEQUEST_RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'sidequest-login-'+id},
    body:JSON.stringify({from:env.SIDEQUEST_EMAIL_FROM,to:[address],subject:'Tu código de acceso a SideQuest',text:'Tu código de SideQuest es '+code+'. Vence en 10 minutos y se puede usar una sola vez.'}),
    signal:AbortSignal.timeout(8000)
   });
   if(!sent.ok)throw new Error('Delivery failed');
  }catch{
   await run('DELETE FROM login_codes WHERE id=?',id);
   requireThat(false,'No pudimos enviar el correo. Intenta de nuevo más tarde.',503);
  }
  return json({challenge:id});
 }
 requireThat(url.pathname==='/api/auth/verify','Ruta inexistente.',404);
 requireThat(typeof data?.challenge==='string'&&/^[a-f0-9-]{36}$/.test(data.challenge)&&typeof data.code==='string'&&/^\d{6}$/.test(data.code),'Ingresa el código de seis dígitos.',400);
 const row=await one('SELECT email_key,link_player FROM login_codes WHERE id=?',data.challenge);
 const nativeId=request.headers.get('oai-authenticated-user-id');
 requireThat(row&&(!row.link_player||row.link_player===nativeId),'El código es inválido o expiró.',400);
 const hash=await authHash(env,'code:'+data.challenge+':'+data.code);
 const consumed=await one(`UPDATE login_codes SET attempts=attempts+1,used=CASE WHEN code_hash=? THEN 1 ELSE 0 END
  WHERE id=? AND used=0 AND attempts<5 AND expires>unixepoch() RETURNING used`,hash,data.challenge);
 requireThat(consumed?.used===1,'El código es inválido o expiró.',400);
 const candidate=row.link_player||'email:'+uid();
 await run('INSERT INTO email_accounts(email_key,player_id) VALUES(?,?) ON CONFLICT DO NOTHING',row.email_key,candidate);
 const account=await one('SELECT player_id FROM email_accounts WHERE email_key=?',row.email_key);
 requireThat(account&&(!row.link_player||account.player_id===row.link_player),'Este correo ya está vinculado a otra cuenta de SideQuest.',409);
 const token=bytesHex(crypto.getRandomValues(new Uint8Array(32)));
 await run('INSERT INTO login_sessions(token_hash,player_id,expires) VALUES(?,?,unixepoch()+?)',await digest(token),account.player_id,loginLifetime);
 return sessionResponse(token,loginLifetime);
}
