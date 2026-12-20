const $=s=>document.querySelector(s);
const main=$('#main'),modal=$('#modal'),nav=$('#nav');
const tabs=[['home','⌂','Home'],['radar','◎','Free Roam'],['missions','◇','Missions'],['crews','⬡','Crews'],['social','◉','Social']];
const avatars=['⚡','🎧','🦊','🐈','🚀','🌙','🕹️','🏔️'];
const statuses=['Disponible para misiones','Buscando Crew','Buscando amigos','Disponible para aventuras','Disponible para desafíos','Ocupado','No molestar','Desconectado'];
const difficulties=['Fácil','Normal','Difícil','Épica','Legendaria'];
const points=[[50,25],[100,50],[250,100],[500,200],[1000,500]];
const labels={pending:'Pendiente de aceptación',accepted:'En progreso',review:'Pendiente de validación',completed:'Completada',cancelled:'Cancelada',rejected:'Rechazada'};
let demo, state,crewId,session,map,radarLayer,ownMarker,position,share,watch,radarGeneration=0,activeChat,toastTimer,installPrompt;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const empty=text=>'<div class="empty">'+esc(text)+'</div>';
const button=(text,callback,style='')=>{
 const element=document.createElement('button');
 element.textContent=text;
 element.type='button';
 element.className=style;
 element.onclick=async()=>{
  element.disabled=true;
  try{await callback();}catch(error){toast(error.message);}finally{element.disabled=false;}
 };
 return element;
};
function toast(text){
 $('#toast').textContent=text;
 clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>$('#toast').textContent='',4800);
}
async function api(path,body){
 if(demo)return demoApi(path,body);
 const response=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'No se pudo conectar a SideQuest.');
 return data;
}
const act=(action,data={})=>api('action',{action,...data});
function show(title,html){
 activeChat=null;
 modal.innerHTML='<div class="row between"><h2>'+esc(title)+'</h2><button type="button" aria-label="Cerrar">✕</button></div>'+html;
 modal.querySelector('button').onclick=()=>modal.close();
 if(!modal.open)modal.showModal();
}
modal.addEventListener('close',()=>activeChat=null);
function form(handler,root=modal){
 const element=root.querySelector('form');
 element.onsubmit=async event=>{
  event.preventDefault();
  const submit=element.querySelector('[type=submit]');
  submit.disabled=true;
  try{await handler(Object.fromEntries(new FormData(element)));}catch(error){toast(error.message);}finally{submit.disabled=false;}
 };
}
function opt(value,label,selected=false){return '<option value="'+esc(value)+'" '+(selected?'selected':'')+'>'+esc(label)+'</option>';}
const route=()=>tabs.some(([id])=>'#'+id===location.hash)?location.hash.slice(1):'home';
async function refresh(render=true){
 state=await api('state');
 if(!state.crews.some(c=>c.id===crewId))crewId=state.crews[0]?.id;
 if(render)await draw();
}
function profileForm(profile){
 show(profile?'Perfil del jugador':'Crea tu jugador','<form><label>Nombre de jugador<input name="name" required minlength="3" maxlength="22" value="'+esc(profile?.name)+'"></label>'+(!profile?'<label>Fecha de nacimiento<input type="date" name="birth" required></label>':'')+'<label>Avatar<select name="avatar">'+avatars.map(a=>opt(a,a,a===profile?.avatar)).join('')+'</select></label><label>Ciudad<input name="city" maxlength="70" value="'+esc(profile?.city)+'"></label><label>Biografía<textarea name="bio" maxlength="300">'+esc(profile?.bio)+'</textarea></label><label>Disponibilidad<select name="availability">'+statuses.map(a=>opt(a,a,a===profile?.availability)).join('')+'</select></label><label class="row"><input type="checkbox" name="discoverable" '+(profile?.discoverable?'checked':'')+'> Mostrar ciudad y biografía en búsqueda pública</label><p><small>La fecha sirve para determinar el acceso a Free Roam público. Guardamos únicamente si cumples la edad mínima.</small></p><button type="submit" class="primary">Guardar perfil</button></form>');
 form(async data=>{await api('profile',data);modal.close();await refresh();if(!profile)checkInvite();});
}
function install(){
 show('Instalar SideQuest','<p><b>Android</b> · Abre la app en Chrome y elige «Instalar aplicación» o «Añadir a pantalla de inicio» en el menú.</p><p><b>iPhone</b> · Abre la app en Safari, toca Compartir y elige «Añadir a pantalla de inicio».</p><div id="install-action"></div>');
 if(installPrompt)$('#install-action').append(button('Instalar ahora',async()=>{await installPrompt.prompt();installPrompt=null;},'primary'));
}
function settings(){
 if(demo){
  show('Cuenta de demostración','<p>Explora el panel con datos de ejemplo.</p><div class="row" id="demo-settings"></div>');
  $('#demo-settings').append(button('Moderación',adminPanel),button('Salir de la demo',()=>location.assign(location.pathname+location.search)));
  return;
 }
 show('Tu cuenta','<div class="stack" id="settings-actions"></div>');
 $('#settings-actions').append(button('Editar perfil',()=>profileForm(state.profile)),button('Instalar SideQuest',install),button('Privacidad y uso',policy),button('Eliminar cuenta de SideQuest',deleteAccount,'danger'));
 if(session.canLinkEmail)$('#settings-actions').append(button('Vincular inicio por correo',()=>emailLogin(true)));
 $('#settings-actions').append(button('Cerrar sesión',async()=>{
  if(session.emailSession)await api('auth/logout',{});
  location.assign(session.nativeSignedIn?'/signout-with-chatgpt?return_to=/':'/');
 }));
 if(session.admin)$('#settings-actions').append(button('Moderación',adminPanel));
}
function policy(){
 show('Privacidad y uso','<p>SideQuest guarda tu perfil y la actividad que creas, como membresías, misiones, evidencias de texto y conversaciones, para sincronizar tu partida. Puedes iniciar sesión con ChatGPT o verificar tu correo con un código temporal cuando esa opción esté disponible.</p><p>El radar comparte tu ubicación solo cuando lo activas. La visibilidad pública usa celdas aproximadas y está reservada para adultos. Ghost Mode retira el punto del radar. El mapa usa OpenStreetMap.</p><p>Usa SideQuest con el consentimiento de quienes participan. Respeta a otros jugadores, las reglas de los espacios públicos y la propiedad privada. Las QuestCoins son virtuales y carecen de valor monetario.</p>');
}
function level(xp){
 let n=1,cost=200;
 while(xp>=cost){xp-=cost;n++;cost=n*200;}
 return {n,cost,xp,rank:['Rookie','Explorer','Street Runner','Challenger','Elite','Legend'][Math.min(5,Math.floor((n-1)/3))]};
}
function wallet(crew){return state.wallet.find(w=>w.crew===crew)?.coins||0;}
function home(){
 const total=state.wallet.reduce((sum,w)=>sum+w.xp,0);
 const coins=state.wallet.reduce((sum,w)=>sum+w.coins,0);
 const l=level(total);
 const missions=state.missions.filter(m=>['pending','accepted','review'].includes(m.state));
 main.innerHTML='<section class="hero"><div class="eyebrow">Your Life. Your Game.</div><h1>Bienvenido, '+esc(state.profile.name)+'</h1><p>La vida real es tu mundo abierto.</p><div class="row"><button id="hero-create" class="primary">Crear misión</button><a href="#radar" class="button">Abrir radar</a></div></section><div class="grid"><section class="card"><div class="row"><span class="avatar">'+esc(state.profile.avatar)+'</span><div><div class="eyebrow">'+l.rank+'</div><h2>Nivel '+l.n+'</h2></div></div><div class="bar" role="progressbar" aria-label="Experiencia del nivel" aria-valuenow="'+l.xp+'" aria-valuemax="'+l.cost+'"><span style="width:'+Math.round(l.xp/l.cost*100)+'%"></span></div><small>'+l.xp+' / '+l.cost+' XP · '+total+' XP totales</small></section><section class="card"><div class="eyebrow">QuestCoins</div><div class="balance pink">'+coins.toLocaleString('es-CL')+'</div><p>Saldo total de tus partidas.</p></section><section class="card"><div class="eyebrow">Crew activa</div><h2>'+esc(state.crews.find(c=>c.id===crewId)?.name||'Modo individual')+'</h2><a href="#crews">Mis Crews</a></section></div><h2 class="section">Misiones activas</h2><div class="stack" id="mission-list"></div><h2 class="section">Comunidad</h2><div class="row" id="community-actions"></div><h2 class="section">Tu radar</h2><div class="card row between"><span class="chip">'+(share?'Ubicación compartida':'Ghost Mode')+'</span><a href="#radar">Preferencias de visibilidad</a></div>';
 $('#hero-create').onclick=createMission;
 $('#community-actions').append(button('Eventos',events),button('Notificaciones',notifications));
 missionList(missions.slice(0,5));
}
function missionList(items){
 const list=$('#mission-list');
 if(!items.length){list.innerHTML=empty('Aún no tienes misiones aquí.');return;}
 for(const mission of items){
  const card=document.createElement('article');
  card.className='card accent';
  const [xp,coins]=points[mission.difficulty];
  card.innerHTML='<div class="row between"><span class="chip">'+labels[mission.state]+'</span><small>'+difficulties[mission.difficulty]+'</small></div><h3 class="section">'+esc(mission.title)+'</h3><p>'+esc(mission.description)+'</p><div class="row"><span class="pink">+'+xp+' XP</span><span class="muted">◈ '+coins+' QuestCoins</span></div>';
  card.append(button('Ver misión',()=>missionDetails(mission)));
  list.append(card);
 }
}
function createMission(example={}){
 const crew=state.crews.find(c=>c.id===crewId);
 show('Crear misión','<form><label>Título<input name="title" maxlength="85" required value="'+esc(example.title)+'"></label><label>Descripción y objetivos<textarea name="description" maxlength="1200" required>'+esc(example.description)+'</textarea></label><label>Campaña<select name="crew"><option value="">Personal</option>'+state.crews.map(c=>opt(c.id,c.name,example.crew===c.id)).join('')+'</select></label><label>Participante<select name="player"></select></label><label>Dificultad<select name="difficulty">'+difficulties.map((d,i)=>opt(i,d+' · '+points[i][0]+' XP',i===(example.difficulty??1))).join('')+'</select></label><label>Fecha límite opcional<input type="date" name="due"></label><button type="submit" class="primary">Crear misión</button></form>');
 const f=modal.querySelector('form');
 const people=async()=>{
  const id=f.elements.crew.value;
  const list=id?(await api('crew?id='+encodeURIComponent(id))).players:state.contacts.filter(c=>c.accepted);
  if(f.elements.crew.value===id)f.elements.player.innerHTML=opt(state.profile.id,'Para mí')+list.filter(p=>p.id!==state.profile.id).map(p=>opt(p.id,p.name)).join('');
 };
 f.elements.crew.onchange=()=>people().catch(e=>toast(e.message));
 people().catch(e=>toast(e.message));
 form(async data=>{await act('mission',{...data,difficulty:Number(data.difficulty)});modal.close();toast('Misión creada');await refresh();});
}
function missionDetails(m){
 const mine=m.player===state.profile.id,owner=m.owner===state.profile.id;
 show(m.title,'<p>'+esc(m.description)+'</p><p><span class="chip">'+labels[m.state]+'</span> · '+esc(m.player_name)+(m.due?' · '+esc(m.due):'')+'</p>'+(m.proof?'<p><b>Evidencia</b> · '+esc(m.proof)+'</p>':'')+(mine&&m.state==='accepted'?'<label>Evidencia opcional<textarea id="proof" maxlength="1000" placeholder="Describe cómo completaste la misión"></textarea></label>':'')+'<div class="row section" id="m-actions"></div>');
 const actions=$('#m-actions');
 const add=(label,next)=>{
  actions.append(button(label,async()=>{
   const result=await act('missionState',{id:m.id,next,proof:$('#proof')?.value||''});
   modal.close();await refresh();
   if(result.xp)show('¡MISIÓN COMPLETADA!','<p class="eyebrow">Mission passed</p><p class="balance">+'+result.xp+' XP</p><p class="pink">◈ +'+result.coins+' QuestCoins</p>');
   else toast('Misión actualizada');
  },next==='completed'?'primary':''));
 };
 if(mine&&m.state==='pending'){add('Aceptar','accepted');add('Rechazar','rejected');}
 if(mine&&m.state==='accepted')add(owner?'Completar':'Enviar a validación',owner?'completed':'review');
 if(owner&&m.state==='review'){add('Validar y completar','completed');add('Solicitar cambios','accepted');}
 if(owner&&['pending','accepted','review'].includes(m.state))add('Cancelar misión','cancelled');
 if(mine||owner)actions.append(button('Chat de misión',()=>chat('mission',m.id,m.title)),button('Reportar',()=>report('mission',m.id)));
}
const examples=[['Operación Café','Compra el café favorito de tu pareja.',1],['El Infiltrado','Encuentra un regalo sorpresa.',2],['Escuadrón Nocturno','Organiza una salida con amigos.',3],['Explorador Urbano','Visita un lugar nuevo y comparte lo que encontraste.',2],['Zona Segura','Ordena y limpia una habitación.',1],['First Contact','Haz un nuevo amigo dentro de SideQuest.',1],['Crew Assemble','Completa una misión cooperativa con tu equipo.',3]];
function missions(){
 main.innerHTML='<div class="row between"><h1>Missions</h1><button class="primary" id="new-mission">Crear misión</button></div><div class="stack" id="mission-list"></div><h2 class="section">Misiones de ejemplo</h2><div class="grid" id="examples"></div>';
 $('#new-mission').onclick=createMission;
 missionList(state.missions);
 for(const [title,description,difficulty] of examples){
  const card=document.createElement('article');card.className='card';
  card.innerHTML='<h3>'+esc(title)+'</h3><p>'+esc(description)+'</p>';
  card.append(button('Usar ejemplo',()=>createMission({title,description,difficulty})));
  $('#examples').append(card);
 }
}
function newCrew(){
 show('Crear Crew','<form><label>Nombre<input name="name" maxlength="45" required></label><label>Tipo<select name="category">'+['Pareja','Amigos','Familia','Gaming','Deportes','Aventuras','Exploración urbana','Comunidad','Personalizada'].map(c=>opt(c,c)).join('')+'</select></label><label>Descripción<textarea name="description" maxlength="500"></textarea></label><label>Ciudad<input name="city" maxlength="70"></label><label>Ingreso<select name="mode">'+opt('private','Por invitación')+opt('request','Por solicitud')+opt('public','Pública')+'</select></label><button type="submit" class="primary">Crear Crew</button></form>');
 form(async data=>{crewId=(await act('createCrew',data)).id;modal.close();await refresh();toast('Crew creada');});
}
function joinCrew(code=''){
 show('Unirte con invitación','<form><label>Código<input name="code" required value="'+esc(code)+'"></label><button type="submit" class="primary">Unirme</button></form>');
 form(async data=>{await act('join',data);modal.close();history.replaceState(null,'','/#crews');await refresh();toast('Te uniste a la Crew');});
}
function crewCard(c,external){
 const card=document.createElement('article');card.className='card';
 card.innerHTML='<div class="eyebrow">'+esc(c.category)+'</div><h3>'+esc(c.name)+'</h3><p>'+esc(c.description||c.city||'')+'</p>'+(external?'<p><small>'+c.players+' integrantes · '+(c.mode==='request'?'Por solicitud':'Pública')+'</small></p>':'');
 if(external)card.append(button(c.mode==='request'?'Solicitar ingreso':'Unirme',async()=>{await act('join',{id:c.id});toast(c.mode==='request'?'Solicitud enviada':'Te uniste a la Crew');await refresh();}));
 else card.append(button(c.id===crewId?'Ver Crew activa':'Activar Crew',()=>{crewId=c.id;return crewDetails(c);}));
 card.append(button('Reportar Crew',()=>report('crew',c.id)));
 return card;
}
function crews(){
 main.innerHTML='<div class="row between"><h1>Crews</h1><div class="row" id="crew-actions"></div></div><h2>Mis Crews</h2><div class="grid" id="my-crews"></div><h2 class="section">Discover Crews</h2><label>Buscar por nombre, tipo o ciudad<input id="find-crew" type="search"></label><div class="grid" id="discover"></div>';
 $('#crew-actions').append(button('Crear Crew',newCrew,'primary'),button('Usar invitación',()=>joinCrew()));
 if(!state.crews.length)$('#my-crews').innerHTML=empty('Puedes jugar en modo individual o unirte a una Crew.');
 for(const c of state.crews)$('#my-crews').append(crewCard(c,false));
 const filter=()=>{
  const query=$('#find-crew').value.toLowerCase();
  const results=state.discover.filter(c=>!state.crews.some(own=>own.id===c.id)&&[c.name,c.city,c.category,c.description].join(' ').toLowerCase().includes(query));
  $('#discover').replaceChildren(...results.map(c=>crewCard(c,true)));
  if(!results.length)$('#discover').innerHTML=empty('No hay Crews disponibles con esos filtros.');
 };
 $('#find-crew').oninput=filter;
 filter();
}
async function crewDetails(c){
 const data=await api('crew?id='+encodeURIComponent(c.id));
 show(c.name,'<p>'+esc(c.description)+'</p><div class="row" id="crew-tools"></div><h3 class="section">Integrantes</h3><div class="stack" id="crew-members"></div><div id="requests"></div><h3 class="section">Recompensas · ◈ '+wallet(c.id)+'</h3><div id="rewards" class="stack"></div>');
 $('#crew-tools').append(button('Chat de Crew',()=>chat('crew',c.id,c.name)),button('Misión de Crew',()=>createMission({crew:c.id})),button('Crear recompensa',()=>createReward(c)));
 if(['fundador','administrador'].includes(c.role))$('#crew-tools').append(button('Generar invitación',async()=>{
  const {code}=await act('invite',{id:c.id});
  const link=location.origin+'/?invite='+code+'#crews';
  show('Invitación de Crew','<p>Comparte este enlace. Caduca en 7 días.</p><input readonly aria-label="Enlace de invitación" value="'+esc(link)+'"><p class="section">Código: <code>'+esc(code)+'</code></p><div id="copy"></div>');
  $('#copy').append(button('Copiar enlace',async()=>{await navigator.clipboard.writeText(link);toast('Enlace copiado');}));
 }));
 for(const p of data.players){
  const row=document.createElement('div');row.className='row';
  const details=document.createElement('span');details.textContent=p.avatar+' '+p.name+' · '+p.role;
  row.append(details);
  if(c.role==='fundador'&&p.role!=='fundador'){
   const select=document.createElement('select');select.setAttribute('aria-label','Rol de '+p.name);
   select.style.width='auto';
   select.innerHTML=['miembro','moderador','administrador'].map(role=>opt(role,role,role===p.role)).join('');
   row.append(select,button('Guardar rol',async()=>{await act('memberRole',{id:c.id,player:p.id,role:select.value});await crewDetails(c);}));
  }
  if(p.role!=='fundador'&&p.id!==state.profile.id&&(c.role==='fundador'||(c.role==='administrador'&&p.role!=='administrador'))){
   row.append(button('Quitar integrante',async()=>{if(confirm('¿Quitar a '+p.name+' de esta Crew?')){await act('removeMember',{id:c.id,player:p.id});await crewDetails(c);}},'danger'));
  }
  $('#crew-members').append(row);
 }
 for(const p of data.requests){
  const row=document.createElement('div');row.className='row section';row.append(p.name,button('Aprobar ingreso',async()=>{await act('admit',{id:c.id,player:p.id});await crewDetails(c);}));
  $('#requests').append(row);
 }
 for(const r of data.rewards){
  const row=document.createElement('div');row.className='card';
  row.innerHTML='<h3>'+esc(r.name)+'</h3><p>'+esc(r.description)+'</p>';
  row.append(button('Canjear por '+r.price+' QuestCoins',async()=>{
   if(!confirm('¿Canjear esta recompensa por '+r.price+' QuestCoins?'))return;
   await act('redeem',{id:r.id,key:crypto.randomUUID()});await refresh(false);await crewDetails(c);toast('Recompensa canjeada');
  }));
  $('#rewards').append(row);
 }
 if(!data.rewards.length)$('#rewards').innerHTML=empty('Esta Crew aún no tiene recompensas.');
 for(const r of data.redemptions){
  const row=document.createElement('div');row.className='row';row.append(r.name+' · '+(r.state==='pending'?'Por entregar':'Entregada'));
  if(r.owner===state.profile.id&&r.state==='pending')row.append(button('Marcar entregada',async()=>{await act('delivered',{id:r.id});await crewDetails(c);}));
  $('#rewards').append(row);
 }
}
function createReward(c){
 show('Crear recompensa','<form><label>Nombre<input name="name" maxlength="65" required></label><label>Descripción y condiciones<textarea name="description" maxlength="500"></textarea></label><label>Precio en QuestCoins<input type="number" name="price" min="1" max="100000" required></label><p>Serás responsable de entregar esta recompensa cuando alguien la canjee.</p><button type="submit" class="primary">Publicar recompensa</button></form>');
 form(async data=>{await act('reward',{...data,id:c.id,price:Number(data.price)});await crewDetails(c);});
}
function social(){
 main.innerHTML='<h1>Social</h1><form id="search-player"><label>Buscar jugadores<input name="q" type="search" maxlength="22" required></label><button type="submit" class="primary">Buscar</button></form><div class="grid" id="results"></div><h2 class="section">Amigos y solicitudes</h2><div class="grid" id="contacts"></div><h2 class="section">Chat de Crews</h2><div class="row" id="channels"></div>';
 form(async ({q})=>{
  const players=await api('search?q='+encodeURIComponent(q));
  $('#results').replaceChildren(...players.map(playerCard));
  if(!players.length)$('#results').innerHTML=empty('No encontramos jugadores con ese nombre.');
 },main);
 $('#contacts').replaceChildren(...state.contacts.map(playerCard));
 if(!state.contacts.length)$('#contacts').innerHTML=empty('Encuentra a tus amigos por su nombre de jugador.');
 for(const c of state.crews)$('#channels').append(button(c.name,()=>chat('crew',c.id,c.name)));
}
function playerCard(p){
 const contact=state.contacts.find(c=>c.id===p.id);
 const card=document.createElement('article');card.className='card';
 card.innerHTML='<h3>'+esc(p.avatar)+' '+esc(p.name)+'</h3><p>'+esc(p.city||'')+'</p><p>'+esc(p.bio)+'</p>'+(p.availability?'<span class="chip">'+esc(p.availability)+'</span>':'')+(p.presence&&Date.now()/1000-p.presence<120&&p.availability!=='Desconectado'?' <small>En línea</small>':'');
 const actions=document.createElement('div');actions.className='row';card.append(actions);
 if(contact?.accepted)actions.append(button('Mensaje',()=>chat('dm',p.id,p.name)));
 else if(contact?.sender===state.profile.id)actions.append('Solicitud enviada');
 else actions.append(button(contact?'Aceptar solicitud':'Añadir amigo',async()=>{await act('friend',{id:p.id});modal.close();await refresh();toast(contact?'Solicitud aceptada':'Solicitud enviada');}));
 if(contact)actions.append(button(contact.accepted?'Eliminar amistad':'Retirar solicitud',async()=>{await act('unfriend',{id:p.id});modal.close();await refresh();}));
 actions.append(button('Reportar',()=>report('player',p.id)));
 actions.append(button('Bloquear',async()=>{if(confirm('¿Bloquear a este jugador?')){await act('block',{id:p.id});modal.close();await refresh();toast('Jugador bloqueado');}},'danger'));
 return card;
}
async function chat(kind,id,title){
 show(title,'<div class="chat" role="log" id="chat"></div><form><label>Mensaje<textarea name="body" maxlength="2000" required></textarea></label><button type="submit" class="primary">Enviar</button></form>');
 activeChat={kind,id};
 form(async data=>{await act('message',{...data,kind,id});modal.querySelector('form').reset();await updateChat();});
 await updateChat();
}
async function updateChat(){
 const current=activeChat;
 if(!current)return;
 const lines=await api('messages?kind='+current.kind+'&id='+encodeURIComponent(current.id));
 if(activeChat!==current)return;
 const box=$('#chat');
 const last=String(lines.at(-1)?.id??0);
 if(box.dataset.last===last)return;
 box.dataset.last=last;
 box.innerHTML=lines.length?lines.map(m=>'<p><b>'+esc(m.name)+'</b> · '+esc(m.body)+'</p>').join(''):empty('Aún no hay mensajes.');
 box.scrollTop=box.scrollHeight;
}
let mapLibrary;
async function loadMap(){
 if(window.L)return window.L;
 if(!mapLibrary)mapLibrary=new Promise((resolve,reject)=>{
  const css=document.createElement('link');
  css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  css.integrity='sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';css.crossOrigin='anonymous';document.head.append(css);
  const script=document.createElement('script');
  script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';script.crossOrigin='anonymous';
  script.onload=()=>resolve(window.L);
  script.onerror=()=>{mapLibrary=null;reject(new Error('No se pudo cargar el mapa.'));};
  document.head.append(script);
 });
 return mapLibrary;
}
function locate(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject(new Error('El navegador no permite acceder a la ubicación.'));return;}
  navigator.geolocation.getCurrentPosition(resolve,()=>reject(new Error('No se pudo acceder a la ubicación. Revisa el permiso del navegador.')),{timeout:12000,maximumAge:15000,enableHighAccuracy:true});
 });
}
const radarOrigin=[-33.45,-70.66];
let nearbyRadius=10;
let positionAccuracy;
let accuracyRing;
async function radar(){
 const generation=++radarGeneration;
 main.innerHTML='<div class="roam-heading row between"><h1>Free Roam</h1><span class="chip" id="radar-state">'+(share?'Ubicación compartida':'Ghost Mode')+'</span></div><section class="roam-map"><div id="map" aria-label="Mapa de exploración"></div><div class="roam-compass" aria-hidden="true">▲ <b>N</b></div><div class="roam-location" id="roam-location"></div></section><p id="map-load-status" role="status" hidden></p><div class="row roam-tools" id="radar-tools"></div><div class="row between section"><h2>Jugadores cercanos</h2><label>Radio <select id="roam-radius">'+[5,10,25,50].map(km=>opt(km,km+' km',km===nearbyRadius)).join('')+'</select></label></div><p id="roam-origin"></p><div class="grid" id="visible-players"></div>';
 const controls=$('#radar-tools');
 controls.append(button('Mi ubicación',async()=>{
  const fix=await locate();
  position=[fix.coords.latitude,fix.coords.longitude];
  positionAccuracy=fix.coords.accuracy;
  positionAt=fix.timestamp;
  if(generation!==radarGeneration||route()!=='radar')return;
  renderOwn(true);
  await updateRadar();
 },'primary'),button('Eventos',events));
 if(!demo)controls.append(button('Compartir ubicación',shareForm),button('Activar Ghost Mode',ghost));
 $('#roam-radius').onchange=event=>{
  nearbyRadius=Number(event.target.value);
  updateRadar().catch(error=>toast(error.message));
 };
 $('#roam-location').textContent=position?'● Tú en el mapa':'Exploración · Santiago';
 try{
  const L=await loadMap();
  if(generation!==radarGeneration||route()!=='radar')return;
  map=L.map('map',{minZoom:3,maxZoom:19,zoomControl:false}).setView(position||radarOrigin,position?14:12);
  L.control.zoom({position:'bottomright'}).addTo(map);
  L.control.scale({imperial:false,position:'bottomleft'}).addTo(map);
  const tileStatus=$('#map-load-status');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
   maxZoom:19,
   attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).on('loading',()=>{tileStatus.hidden=true;}).on('tileerror',event=>{
   event.tile.style.visibility='hidden';
   tileStatus.textContent='No pudimos cargar parte del mapa. Intenta abrir Free Roam de nuevo en unos minutos.';
   tileStatus.hidden=false;
  }).addTo(map);
  radarLayer=L.layerGroup().addTo(map);
  if(position)renderOwn(false);
  map.on('moveend',()=>{if(!position)updateRadar().catch(()=>{});});
 }catch(error){if(generation===radarGeneration&&$('#map'))$('#map').textContent=error.message;}
 if(generation===radarGeneration)await updateRadar();
}
function renderOwn(center){
 if(!map||!position)return;
 const L=window.L;
 if(ownMarker)ownMarker.setLatLng(position);
 else ownMarker=L.marker(position,{
  zIndexOffset:1000,
  keyboard:true,
  alt:'Tu ubicación',
  icon:L.divIcon({className:'roam-pin',html:'<span></span>',iconSize:[24,24],iconAnchor:[12,12]})
 }).addTo(map).bindTooltip('Estás aquí',{permanent:true,direction:'top',offset:[0,-13],className:'roam-pin-label'});
 if(Number.isFinite(positionAccuracy)){
  if(!accuracyRing)accuracyRing=L.circle(position,{interactive:false,color:'#41e7ff',weight:1,fillOpacity:.11}).addTo(map);
  accuracyRing.setLatLng(position).setRadius(positionAccuracy);
 }
 const label=$('#roam-location');
 if(label)label.textContent='● Tú en el mapa'+(Number.isFinite(positionAccuracy)?' · ±'+Math.max(1,Math.round(positionAccuracy))+' m':'');
 if(center)map.setView(position,15);
}
function distanceKm(from,to){
 const radians=value=>value*Math.PI/180;
 const latDelta=radians(to[0]-from[0])/2;
 const lonDelta=radians(to[1]-from[1])/2;
 const hav=Math.sin(latDelta)**2+Math.cos(radians(from[0]))*Math.cos(radians(to[0]))*Math.sin(lonDelta)**2;
 return 12742*Math.asin(Math.sqrt(Math.min(1,hav)));
}
async function updateRadar(){
 const list=$('#visible-players');
 if(!list)return;
 const rows=await api('radar');
 if($('#visible-players')!==list)return;
 const center=map?.getCenter();
 const origin=position||(center?[center.lat,center.lng]:radarOrigin);
 $('#roam-origin').textContent=position?'Ordenados por distancia aproximada a tu posición.':'Cerca del centro del mapa. Usa «Mi ubicación» para buscar a tu alrededor.';
 const nearby=rows.filter(row=>row.player!==state.profile.id&&Number.isFinite(row.lat)&&Number.isFinite(row.lon))
  .map(row=>({...row,distance:distanceKm(origin,[row.lat,row.lon])}))
  .filter(row=>row.distance<=nearbyRadius)
  .sort((a,b)=>a.distance-b.distance);
 radarLayer?.clearLayers();
 list.replaceChildren();
 for(const row of nearby){
  const card=playerCard({id:row.player,name:row.name,avatar:row.avatar,availability:row.availability});
  const info=document.createElement('p');
  const distance=row.distance<1?'Menos de 1 km':'Aprox. '+Math.round(row.distance)+' km';
  info.textContent=distance+' · '+(row.mode==='public'?'Zona aproximada · ':'Ubicación autorizada · ')+new Date(row.updated*1000).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit'});
  card.insertBefore(info,card.lastChild);
  list.append(card);
  if(!radarLayer)continue;
  const tooltip=document.createElement('span');tooltip.textContent=row.name;
  const marker=row.mode==='public'?window.L.rectangle([[row.lat-.025,row.lon-.025],[row.lat+.025,row.lon+.025]],{color:'#f542a7',fillOpacity:.25}):window.L.circleMarker([row.lat,row.lon],{radius:7,color:'#8247e5',fillOpacity:.8});
  marker.addTo(radarLayer).bindTooltip(tooltip);
  card.append(button('Ver en el mapa',()=>map.setView([row.lat,row.lon],row.mode==='public'?12:15)));
 }
 if(!list.childElementCount)list.innerHTML=empty('No hay jugadores visibles en este radio.');
}
function shareForm(){
 const modes=[...(state.profile.adult?[['public','Free Roam · zona aproximada']]:[]),...(state.crews.length?[['crew','Crew Only · Crew elegida']]:[]),['friends','Friends Only · zona aproximada'],...(state.contacts.some(p=>p.accepted)?[['custom','Custom · ubicación exacta con un amigo']]:[])];
 show('Compartir ubicación','<form><label>Visibilidad<select name="mode">'+modes.map(m=>opt(...m)).join('')+'</select></label><label id="share-target" hidden>Compartir con<select name="id"></select></label><label>Duración<select name="duration">'+opt(900,'15 minutos')+opt(3600,'1 hora')+opt(28800,'8 horas')+'</select></label><p>La ubicación se actualiza con SideQuest abierto. Los puntos dejan de aparecer después de dos minutos sin actualizaciones. Puedes revocar el acceso con Ghost Mode.</p><button type="submit" class="primary">Activar visibilidad</button></form>');
 const f=modal.querySelector('form');
 const updateTarget=()=>{
  const mode=f.elements.mode.value;
  $('#share-target').hidden=!['crew','custom'].includes(mode);
  f.elements.id.innerHTML=(mode==='crew'?state.crews:mode==='custom'?state.contacts.filter(p=>p.accepted):[]).map(p=>opt(p.id,p.name)).join('');
 };
 f.elements.mode.onchange=updateTarget;updateTarget();
 form(async data=>{
  const fix=await locate();
  const config={mode:data.mode,id:data.id||'',duration:Number(data.duration)};
  position=[fix.coords.latitude,fix.coords.longitude];
  positionAt=fix.timestamp;
  positionAccuracy=fix.coords.accuracy;
  await act('location',{...config,lat:position[0],lon:position[1]});
  stopWatch();
  share={...config,end:Date.now()+config.duration*1000,last:Date.now()};
  watch=navigator.geolocation.watchPosition(updatePosition,()=>{}, {maximumAge:10000,timeout:15000});
  modal.close();updateRadarLabel();renderOwn(true);await updateRadar();toast('Visibilidad activada');
 });
}
function stopWatch(){
 if(watch!==undefined)navigator.geolocation.clearWatch(watch);
 watch=undefined;
}
function updateRadarLabel(){if($('#radar-state'))$('#radar-state').textContent=share?'Ubicación compartida':'Ghost Mode';}
let locationWrite=Promise.resolve();
let positionAt=0;
function publishPosition(){
 const config=share;
 if(!config)return;
 if(Date.now()>=config.end){share=null;stopWatch();updateRadarLabel();return;}
 if(!position||document.hidden||Date.now()-config.last<12000||Date.now()-positionAt>30000)return;
 config.last=Date.now();
 locationWrite=locationWrite.catch(()=>{}).then(()=>{
  if(share!==config)return;
  return act('location',{...config,lat:position[0],lon:position[1],refresh:true});
 });
 locationWrite.catch(()=>{});
}
function updatePosition(fix){
 positionAt=fix.timestamp;
 positionAccuracy=fix.coords.accuracy;
 position=[fix.coords.latitude,fix.coords.longitude];
 renderOwn(false);publishPosition();
}
async function ghost(){
 share=null;stopWatch();
 await locationWrite.catch(()=>{});
 await act('ghost');
 updateRadarLabel();await updateRadar();toast('Ghost Mode activado');
}
async function draw(){
 if(!state)return;
 if(map){map.remove();map=null;radarLayer=null;ownMarker=null;accuracyRing=null;}
 const current=route();
 nav.hidden=false;$('#quick').hidden=false;
 nav.innerHTML=tabs.map(([id,icon,label])=>'<a href="#'+id+'" '+(current===id?'aria-current="page"':'')+'><b aria-hidden="true">'+icon+'</b>'+label+'</a>').join('');
 $('#top').replaceChildren(button(state.profile.avatar+' '+state.profile.name,settings));
 $('#quick').onclick=createMission;
 if(current==='home')home();
 if(current==='missions')missions();
 if(current==='crews')crews();
 if(current==='social')social();
 if(current==='radar')await radar();
 if(demo&&current===route()){
  const notice=document.createElement('p');
  notice.className='chip';
  notice.textContent='Cuenta de prueba · Datos de ejemplo';
  main.prepend(notice);
 }
}
async function start(){
 try{
  session=await api('session');
  if(!session.signedIn){
   const returnTo=location.pathname+location.search+location.hash;
   main.innerHTML='<section class="hero"><div class="eyebrow">SideQuest</div><h1>Your Life. Your Game.</h1><p>Crea misiones, gana XP y reúne a tu Crew en tu ciudad.</p><div class="row"><span id="guest-demo"></span><span id="guest-email"></span><a class="button" target="_top" href="/signin-with-chatgpt?return_to='+encodeURIComponent(returnTo)+'">Entrar con ChatGPT</a><span id="guest-install"></span></div></section>';
   $('#guest-demo').append(button('Entrar a la demo',demoLogin,session.emailAvailable?'':'primary'));
   if(session.emailAvailable)$('#guest-email').append(button('Entrar con correo',()=>emailLogin(false),'primary'));
   $('#guest-install').append(button('Instalar SideQuest',install));
   return;
  }
  if(!session.profile){main.innerHTML='<section class="hero"><h1>Crea tu jugador</h1><p>Elige cómo aparecerás en SideQuest.</p><div id="onboarding"></div></section>';$('#onboarding').append(button('Configurar perfil',()=>profileForm(null),'primary'));profileForm(null);}
  else{await refresh();checkInvite();}
 }catch(error){
  main.innerHTML='<section class="card"><h1>Conexión interrumpida</h1><p>'+esc(error.message)+'</p><a class="button" href="/">Reintentar</a></section>';
 }
}
function checkInvite(){const code=new URLSearchParams(location.search).get('invite');if(code)joinCrew(code);}
window.addEventListener('hashchange',()=>draw().catch(e=>toast(e.message)));
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
setInterval(()=>{if(!document.hidden&&state)refresh(false).catch(()=>{});},60000);
setInterval(()=>{if(!document.hidden&&activeChat)updateChat().catch(error=>{if(activeChat){activeChat=null;const chatBox=$('#chat');if(chatBox)chatBox.textContent=error.message;}});},3000);
setInterval(()=>{if(!document.hidden&&share&&position)publishPosition();if(!document.hidden&&route()==='radar'&&state)updateRadar().catch(()=>{});},12000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
start();
function report(kind,id){
 show('Reportar contenido','<form><label>¿Qué ocurrió?<textarea name="reason" maxlength="500" required></textarea></label><button type="submit" class="primary">Enviar reporte</button></form>');
 form(async data=>{await act('report',{...data,kind,id});modal.close();toast('Reporte guardado');});
}
async function events(){
 const matches=await api('events');
 show('Eventos','<div id="event-create"></div><label class="section">Filtrar por ciudad<input type="search" id="event-city"></label><div class="stack section" id="event-list"></div>');
 $('#event-create').append(button('Crear evento',createEvent,'primary'));
 const drawList=()=>{
  const city=$('#event-city').value.trim().toLowerCase();
  const list=$('#event-list');
  list.replaceChildren();
  for(const event of matches.filter(e=>!city||e.city.toLowerCase().includes(city))){
   const card=document.createElement('article');card.className='card';
   const date=new Date(event.starts*1000).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short'});
   card.innerHTML='<span class="chip">'+(event.crew?'Crew':'Público')+'</span><h3 class="section">'+esc(event.name)+'</h3><p>'+esc(event.description)+'</p><p>'+esc(date)+' · '+esc(event.place)+' · '+esc(event.city)+'</p><p>'+event.attendees+' / '+event.capacity+' participantes · '+esc(event.organizer)+'</p>';
   const actions=document.createElement('div');actions.className='row';
   if(Date.now()<event.starts*1000)actions.append(button(event.going?'Cancelar asistencia':'Confirmar asistencia',async()=>{await act('rsvp',{id:event.id,leave:Boolean(event.going)});await events();}));
   actions.append(button('Chat del evento',()=>chat('event',event.id,event.name)),button('Reportar',()=>report('event',event.id)));
   card.append(actions);list.append(card);
  }
  if(!list.childElementCount)list.innerHTML=empty('No hay eventos disponibles con ese filtro.');
 };
 $('#event-city').oninput=drawList;
 drawList();
}
function createEvent(){
 const choices=(state.profile.adult?opt('','Evento público'):'')+state.crews.map(c=>opt(c.id,c.name)).join('');
 if(!choices){toast('Únete a una Crew para crear eventos privados.');return;}
 show('Crear evento','<form><label>Visibilidad<select name="crew">'+choices+'</select></label><label>Nombre<input name="name" required maxlength="75"></label><label>Descripción<textarea name="description" maxlength="1000"></textarea></label><label>Fecha y hora local<input type="datetime-local" name="starts" required></label><label>Ciudad<input name="city" required maxlength="70" value="'+esc(state.profile.city)+'"></label><label>Lugar de encuentro<input name="place" required maxlength="180" placeholder="Usa un lugar público para los eventos abiertos"></label><label>Capacidad<input type="number" name="capacity" min="2" max="500" value="10" required></label><button type="submit" class="primary">Publicar evento</button></form>');
 form(async data=>{await act('event',{...data,starts:Math.floor(new Date(data.starts).getTime()/1000),capacity:Number(data.capacity)});await events();toast('Evento publicado');});
}
async function notifications(){
 const rows=await api('notifications');
 const names={mission:'Misión',friend:'Solicitud de amistad',crew:'Solicitud de ingreso',reward:'Canje de recompensa'};
 show('Notificaciones',rows.length?'<div class="stack">'+rows.map(item=>'<article class="card"><div class="eyebrow">'+names[item.kind]+'</div>'+esc(item.description)+'</article>').join('')+'</div>':empty('Estás al día.'));
}
function deleteAccount(){
 show('Eliminar cuenta de SideQuest','<form><p>Se eliminarán tu perfil y los datos de tu partida asociados a tu cuenta. Si vinculaste ChatGPT, tu cuenta de ChatGPT seguirá disponible.</p><label>Escribe '+esc(state.profile.name)+' para confirmar<input name="confirm" required autocomplete="off"></label><button type="submit" class="danger">Eliminar la cuenta</button></form>');
 form(async data=>{if(!confirm('¿Eliminar tu cuenta y los datos de SideQuest?'))return;await act('deleteAccount',data);stopWatch();location.assign('/');});
}
async function adminPanel(){
 const data=await api('admin');
 show('Moderación','<p>'+data.totals.players+' jugadores · '+data.totals.crews+' Crews · '+data.totals.missions+' misiones · '+data.totals.events+' eventos</p><h3>Reportes abiertos</h3><div id="reports" class="stack"></div><h3 class="section">Jugadores</h3><div id="admin-players" class="stack"></div>');
 for(const report of data.reports){
  const card=document.createElement('article');card.className='card';
  card.innerHTML='<p>'+esc(report.name)+' · '+esc(report.kind)+' · '+esc(report.target)+'</p><p>'+esc(report.reason)+'</p>';
  card.append(button('Cerrar reporte',async()=>{await act('moderate',{id:report.id,command:'report'});await adminPanel();}));
  $('#reports').append(card);
 }
 if(!data.reports.length)$('#reports').innerHTML=empty('No hay reportes abiertos.');
 for(const p of data.players){
  const card=document.createElement('div');card.className='row between';
  card.append(p.name);
  if(p.id!==state.profile.id)card.append(button(p.suspended?'Restaurar acceso':'Suspender',async()=>{await act('moderate',{id:p.id,command:p.suspended?'restore':'suspend'});await adminPanel();}));
  $('#admin-players').append(card);
 }
}
function emailLogin(link,email=''){
 show(link?'Vincular inicio por correo':'Entrar con correo','<p>'+(link?'Usa el mismo correo con el que entraste desde ChatGPT para conservar tu perfil y su progreso.':'Ingresa tu correo para recibir un código temporal.')+'</p><form><label>Correo electrónico<input type="email" name="email" maxlength="254" value="'+esc(email)+'" autocomplete="email" required></label><button type="submit" class="primary">Enviar código</button></form>');
 form(async data=>{
  const {challenge}=await api('auth/code',{email:data.email,link});
  show('Revisa tu correo','<p>Enviamos un código de seis dígitos a <strong>'+esc(data.email)+'</strong>. Tienes 10 minutos para ingresarlo.</p><form><label>Código de acceso<input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required autofocus></label><button type="submit" class="primary">'+(link?'Vincular cuenta':'Entrar a SideQuest')+'</button></form><div class="row section" id="email-retry"></div>');
  $('#email-retry').append(button('Cambiar correo o reenviar',()=>emailLogin(link,data.email)));
  form(async ({code})=>{
   await api('auth/verify',{code,challenge});
   modal.close();
   if(link){
    toast('Inicio por correo vinculado. Conservas tu perfil y tu progreso.');
    await api('auth/logout',{});
   }else await start();
  });
 });
}
function demoLogin(){
 show('Cuenta de prueba','<form><label>Usuario<input name="username" value="admin" required></label><label>Contraseña<input name="password" type="password" required autocomplete="off"></label><button class="primary" type="submit">Entrar a la demo</button></form>');
 form(async ({username,password})=>{
  if(username.trim().toLowerCase()!=='admin'||password!=='admin')throw new Error('Usuario o contraseña de prueba incorrectos.');
  const profile={id:'demo-admin',name:'admin',avatar:'⚡',adult:1};
  const player={id:'demo-player',name:'Nómada',avatar:'🦊',role:'miembro',suspended:false};
  const crew={id:'demo-crew',name:'Exploradores de Santiago',city:'Santiago',category:'Aventuras',description:'Una Crew de ejemplo para explorar la ciudad.',role:'fundador'};
  const mission={id:'demo-mission',title:'Ruta por el Parque Bicentenario',description:'Completa una caminata con tu Crew.',difficulty:1,state:'accepted',crew:crew.id,created_by:profile.id,assigned_to:profile.id};
  demo={state:{profile,crews:[crew],missions:[mission],wallet:[{crew:crew.id,xp:250,coins:125}],transactions:[],discover:[],contacts:[]},
   players:[{...profile,role:'fundador'},player],
   reports:[{id:'demo-report',name:player.name,kind:'mission',target:mission.title,reason:'Reporte de ejemplo para probar moderación.'}]};
  modal.close();
  await refresh();
 });
}
function demoApi(path,body){
 const route=path.split('?')[0];
 if(route==='state')return demo.state;
 if(route==='crew')return {players:demo.players,requests:[],rewards:[],redemptions:[]};
 if(route==='admin')return {totals:{players:demo.players.length,crews:1,missions:1,events:0},players:demo.players,reports:demo.reports};
 if(route==='action'&&body?.action==='moderate'){
  if(body.command==='report')demo.reports=demo.reports.filter(item=>item.id!==body.id);
  const player=demo.players.find(item=>item.id===body.id&&item.id!==demo.state.profile.id);
  if(player&&['suspend','restore'].includes(body.command))player.suspended=body.command==='suspend';
  return {};
 }
 if(route==='radar')return [{player:'demo-player',name:'Nómada',avatar:'🦊',lat:-33.425,lon:-70.675,mode:'public',updated:Math.floor(Date.now()/1000)}];
 if(['search','events','messages','notifications'].includes(route))return [];
 throw new Error('Esta acción requiere una cuenta de jugador.');
}
