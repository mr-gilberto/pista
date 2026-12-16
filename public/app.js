
const $=id=>document.getElementById(id), races=['5K','10K','21K','Maratón','★ Mías'], presets=[
[[10,'m',400,60],[6,'m',800,90],[12,'s',60,60],[8,'v',1,75],[5,'m',1000,120]],
[[6,'m',1000,90],[8,'m',800,90],[5,'s',300,120],[6,'v',2,90],[4,'m',1600,120]],
[[4,'m',2000,120],[3,'m',3000,180],[5,'s',480,120],[6,'v',4,90],[3,'s',720,180]],
[[3,'m',5000,240],[4,'m',3000,180],[3,'s',1200,240],[5,'v',5,120],[2,'m',8000,300]]]
let fav=[],tab=0,selected=0,busy=false,online=false
const nativeDeliveries=new Map()
let receiptFor='',removalTarget='',verifying=false,removing=false
const clock=x=>Math.floor(x/60)+':'+String(x%60).padStart(2,'0'), read=(x,u)=>u==='s'?(/^\d{1,3}:[0-5]\d$/.test(x)?60*Number(x.split(':')[0])+Number(x.slice(-2)):NaN):Number(x)
const val=(x,u)=>u==='s'?clock(x):u==='l'?'LAP':u==='v'?x+(x===1?' vuelta':' vueltas'):x+' m'
const name=p=>p.n+' × '+val(p.w,p.u), key=p=>JSON.stringify(p)
const day=new Date(), dates=Array.from({length:7},(_,i)=>new Date(day.getFullYear(),day.getMonth(),day.getDate()+i,12)), fmt=(d,o)=>d.toLocaleDateString('es-MX',o),iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
function calendar(){
$('days').replaceChildren()
dates.forEach((d,i)=>{let b=document.createElement('button');b.innerHTML=(i?fmt(d,{weekday:'short'}):'Hoy')+'<b>'+d.getDate()+'</b>';b.className=i===selected?'on':''
 b.setAttribute('aria-label',fmt(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))
 b.setAttribute('aria-pressed',String(i===selected));b.onclick=()=>{selected=i;calendar();refresh()};$('days').append(b)})
$('date').textContent=fmt(dates[selected],{weekday:'short',day:'numeric',month:'long'})
}
let mixed=true,expanded=false,chosenTemplate=0
function chooseType(value){
 mixed=value;expanded=false;chosenTemplate=0;list();refresh()
}
$('mixed').onclick=()=>chooseType(true)
$('uniform').onclick=()=>chooseType(false)
$('more').onclick=()=>{expanded=!expanded;list();refresh()}
function options(){return tab===4?fav:mixed?extras[tab]:presets[tab].map(([n,u,w,a])=>({n,u,w,r:'s',a,t:400,h:10,c:5,kind:'recovery',z:0}))}
function list(){
 $('filterName').textContent=races[tab]+(tab===4?'':mixed?' · Mixtos':' · Iguales')

$('tabs').replaceChildren();races.forEach((x,i)=>{let b=document.createElement('button');b.textContent=x;b.className=tab===i?'on':'';b.setAttribute('aria-pressed',String(tab===i));b.onclick=()=>{tab=i;expanded=false;chosenTemplate=0;list();refresh()};$('tabs').append(b)})
$('list').replaceChildren();$('list').scrollLeft=0
if(!options().length)$('list').textContent='Pulsa ☆ en tu serie para guardarla aquí.'
const combos=mixed&&tab!==4
$('types').hidden=tab===4
for(const [id,on] of [['mixed',mixed],['uniform',!mixed]]){
 $(id).className=on?'on':''
 $(id).setAttribute('aria-pressed',String(on))
}
$('list').className=combos?'combos':''
$('more').hidden=!combos||options().length<=2
$('more').textContent=expanded?'Mostrar menos':'Ver los '+options().length+' entrenos mixtos ↓'
options().forEach((p,i)=>{let b=document.createElement('button');b.className='pick';b.hidden=combos&&!expanded&&i!==0&&i!==(chosenTemplate||1);b.dataset.k=templateKey(p);b.innerHTML='<span class=spark>'+'<i></i>'.repeat(Math.min(15,(p.n||p.blocks.length)*2-1))+'</span><span><b></b><small></small></span><span>›</span>';b.querySelector('b').textContent=name(p);b.querySelector('small').textContent=p.r==='x'||p.n===1?'Sin pausa':val(p.a,p.r)+(p.kind==='rest'?' de descanso':' de trote');if(p.pace)b.querySelector('small').textContent+=' · '+clock(p.pace)+'/km';if(p.blocks){b.querySelector('b').textContent=p.label||p.blocks.length+' bloques';b.querySelector('small').textContent=p.blocks.map(compact).join(' · ')}b.onclick=()=>{
 if(combos){chosenTemplate=i;expanded=false;list()}
 load(p)
 showSession()
};$('list').append(b)})}
function showSession(){
 if(typeof matchMedia==='function'&&matchMedia('(max-width:760px)').matches){
  $('library').open=false
  $('planTitle').scrollIntoView({block:'nearest'})
 }
}
let mode='free',connected=false
let checkpoints=[],latest=null
function remember(){
 if(busy||$('send').disabled)return
 const series=snapshot(),fingerprint=templateKey(series)
 if(latest&&fingerprint!==latest.fingerprint){
  checkpoints.push(latest)
  if(checkpoints.length>25)checkpoints.shift()
 }
 latest={fingerprint,series:key(series),active}
 $('undo').disabled=!checkpoints.length
}
$('undo').onclick=()=>{
 if(busy||!checkpoints.length)return
 const previous=checkpoints.pop()
 latest=null
 load(JSON.parse(previous.series),previous.active)
 $('blockRows').children[active].scrollIntoView({block:'nearest'})
 $('msg').textContent='Cambio deshecho. La fecha se conserva.'
}
function loadOne(p){order=Array.isArray(p.order)?p.order.slice():[];$('last').checked=p.last===true;mode=p.pace?'speed':p.z?'heart':'free';$('pace').value=p.pace||300;$('margin').value=p.margin||10
for(let k of ['n','u','w','r','a','t','h','c','kind','z'])$(k).value=((k==='w'&&p.u==='s')||(k==='a'&&p.r==='s'))?clock(p[k]):p[k];$('z').value=p.z||3;refresh()}
function get(){let p={};for(let k of ['n','u','w','r','a','t','h','c','kind','z'])p[k]=['u','r','kind'].includes(k)?$(k).value:Number($(k).value)
p.w=p.u==='l'?0:read($('w').value,p.u);p.a=['x','l'].includes(p.r)?0:read($('a').value,p.r);if(p.u!=='v')p.t=400
if(mode!=='heart')p.z=0
if(mode==='speed'){p.pace=+$('pace').value;p.margin=+$('margin').value}
if((blocks.length===1||active===blocks.length-1)&&$('last').checked&&p.r!=='x'&&p.n>1)p.last=true
const ids=canonical(p)
if(order.length&&!validOrder(order,ids))order=adaptOrder(order,ids)
if(order.length&&validOrder(order,ids)&&order.join()!=ids.join())p.order=order.slice()
else order=[]
return p}
function refresh(){
let p=get();$('msg').textContent=''
$('rep').value=p.n
for(let id of ['free','speed','heart'])$(id).className=mode===id?'on':''
$('paceBox').hidden=mode!=='speed';$('pulse').hidden=mode!=='heart'
if(p.pace){$('paceRead').textContent=clock(p.pace);$('paceHint').textContent=clock(p.pace-p.margin)+' – '+clock(p.pace+p.margin)+' min/km'}
for(let [id,on] of [['w',p.u==='s'],['a',p.r==='s'],['h',true],['c',true]]){let b=$(id);b.readOnly=on;b.className=on?'time':'';b.inputMode='numeric'}
for(let [id,k,hide] of [['work','w',p.u==='l'],['track','t',p.u!=='v'],['rest','a',['x','l'].includes(p.r)||p.n===1],['styleLabel','kind',p.r==='x'||p.n===1]]){$(id).hidden=hide;$(id).style.display=hide?'none':'';$(k).disabled=hide}
$('wl').textContent=p.u==='s'?'Esfuerzo (mm:ss)':p.u==='v'?'Vueltas por serie':'Distancia (m)'
$('rl').textContent=p.r==='s'?'Pausa (mm:ss)':'Pausa (m)'
$('extras').textContent='Calentar '+p.h+' min · Enfriar '+p.c+' min · '+(p.pace?clock(p.pace)+' /km':p.z?'Z'+p.z:'Libre')
let ok=$('editor').checkValidity()&&['w','a'].every(k=>$(k).disabled||Number.isInteger(p[k])&&p[k]>0&&p[k]<=100000)
$('title').textContent=ok?name(p):'Revisa los valores'
let count=p.r==='x'?0:p.n-1+(p.last?1:0)
renderSegments(p,ok)
$('volume').textContent=ok?(p.u==='l'?'Esfuerzo por LAP':p.u==='s'?clock(p.n*p.w)+' de esfuerzo':(p.n*p.w*(p.u==='v'?p.t:1)/1000)+' km de esfuerzo')+' · '+(count?count+' pausas de '+val(p.a,p.r):'Sin pausas'):'Usa enteros positivos o tiempo en formato mm:ss.'
$('splits').textContent=''
const meters=p.u==='m'?p.w:p.u==='v'?p.t*p.w:0
const effort=p.u==='s'?p.w:meters&&p.pace?meters*p.pace/1000:0
if(ok&&meters&&p.pace)$('splits').textContent='≈ '+clock(Math.round(effort))+' por serie · '+clock(Math.round(400*p.pace/1000))+' por 400 m'
if(ok&&p.u==='s'&&p.pace)$('splits').textContent='≈ '+Math.round(1000*p.w/p.pace)+' m por serie'
const total=effort&&(!count||p.r==='s')?clock(Math.round(effort*p.n+count*p.a+60*(p.h+p.c))):''
$('summary').textContent=ok?fmt(dates[selected],{weekday:'long',day:'numeric',month:'short'})+' · '+name(p)+(total?' · '+(meters?'≈ ':'')+total+' total':''):''
$('quickset').replaceChildren()
let values=p.u==='m'?[200,400,800,1000,1600]:p.u==='s'?[30,60,120,180,300]:p.u==='v'?[1,2,3,4,5]:[]
for(let x of values){let btn=document.createElement('button');btn.type='button';btn.className=x===p.w?'on':'';btn.textContent=p.u==='v'?x+' v':val(x,p.u);btn.onclick=()=>{$('w').value=p.u==='s'?clock(x):x;refresh()};$('quickset').append(btn)}
$('star').textContent=fav.some(f=>key(f)===key(p))?'★':'☆';$('star').disabled=!ok
const signature=templateKey(snapshot())
document.querySelectorAll('.pick').forEach(b=>{
 const current=b.dataset.k===signature
 b.classList.toggle('on',current);b.setAttribute('aria-pressed',String(current))
})
$('send').disabled=!ok||busy
const delivery=key([sessionId,iso(dates[selected]),signature])
const status=provider==='native'&&nativeDeliveries.get(delivery)
const pending=status==='pending',scheduled=status==='done'
$('send').hidden=scheduled
$('removeScheduled').hidden=!scheduled
$('removeScheduled').disabled=busy||!ok
$('removeScheduled').textContent=removing?'Quitando…':'Quitar del calendario'
if(receiptFor)$('receipt').hidden=receiptFor!==delivery
const action=pending?'Comprobar en Garmin':provider==='intervals'?'Programar en Intervals.icu':'Programar en Garmin'
$('send').textContent=busy?(verifying?'Comprobando…':'Programando…'):connected?action+' · '+fmt(dates[selected],{day:'numeric',month:'short'}):googleUser?'Conectar reloj':config.includes('google')?'Iniciar sesión':online?'Conectar reloj':'Mi cuenta'
$('undo').disabled=busy||!checkpoints.length
paint()
remember()
}
$('editor').oninput=e=>{if(e.target.id==='rep')$('n').value=$('rep').value;if(e.target.id==='u')$('w').value=({m:400,v:1,s:'2:00',l:0})[$('u').value];if(e.target.id==='r')$('a').value=$('r').value==='s'?'1:00':200;refresh()}
$('minus').onclick=()=>{$('n').stepDown();refresh()};$('plus').onclick=()=>{$('n').stepUp();refresh()}
$('manual').onclick=()=>openBuilder(-2)
$('star').onclick=()=>{if(!sessionId&&!sitePreview){openLogin();$('linkMessage').textContent='Inicia sesión para guardar tus favoritos.';return}let p=snapshot();if(sessionId&&!config.includes('db')){$('msg').textContent='Los favoritos no están disponibles por ahora.';return}if(sessionId)return syncFavorites(fav.some(x=>key(x)===key(p))?'remove':'add',p);fav=fav.some(x=>key(x)===key(p))?fav.filter(x=>key(x)!==key(p)):[p,...fav];list();refresh();try{localStorage.pista=JSON.stringify(fav)}catch{$('msg').textContent='Favoritos disponibles solo en esta pestaña.'}}
$('editor').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'&&!e.target.readOnly)e.preventDefault()}
$('editor').onsubmit=async e=>{
 e.preventDefault()
 if(busy||$('send').disabled||$('send').hidden)return
 if(!connected||serverError||checking||accountChange){openLogin();return}
 return submitWorkout()
}
function chosenDelivery(){
 return key([sessionId,iso(dates[selected]),templateKey(snapshot())])
}
$('removeScheduled').onclick=()=>{
 if(busy||checking||accountChange||serverError||provider!=='native'||nativeDeliveries.get(chosenDelivery())!=='done')return
 removalTarget=chosenDelivery()
 const series=snapshot()
 const title=(series.blocks||[series]).map(name).join(' + ')
 const date=fmt(dates[selected],{weekday:'long',day:'numeric',month:'long'})
 $('removalName').textContent=title+' · '+date
 $('removeDialog').showModal()
}
$('cancelRemoval').onclick=()=>{removalTarget='';$('removeDialog').close()}
$('removeDialog').oncancel=()=>{removalTarget=''}
$('confirmRemoval').onclick=()=>{
 const target=removalTarget
 removalTarget=''
 $('removeDialog').close()
 if(!target||nativeDeliveries.get(target)!=='done'||target!==chosenDelivery()||provider!=='native'||busy||checking||accountChange||serverError){
  $('msg').textContent='Revisa el entreno y la cuenta antes de quitarlo.'
  return
 }
 return submitWorkout('remove')
}
async function submitWorkout(operation='send'){
 const restore=operation==='check',remove=operation==='remove'
 const sid=sessionId
 const payload={provider,date:iso(dates[selected]),series:snapshot(),tz:Intl.DateTimeFormat().resolvedOptions().timeZone}
 const delivery=key([sid,payload.date,templateKey(payload.series)])
 const checkOnly=restore||!remove&&provider==='native'&&nativeDeliveries.get(delivery)==='pending'
 const route=remove?'/api/native/remove':checkOnly?'/api/native/check':'/api/send'
 if(remove)payload.confirm=true
 busy=true;verifying=checkOnly;removing=remove;refresh()
 $('msg').textContent=remove?'Quitando del calendario…':checkOnly?'Comprobando…':'Programando…'
 let note=''
 try{
  const res=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json','X-Pista-Session':sid},body:JSON.stringify(payload)})
  const text=await res.text()
  if(sid!==sessionId)return
  if(res.status===401&&googleUser&&!res.headers.get('X-Pista-Stale')){
   await checkSession()
   if(!googleUser)clearPersonal()
   openLogin();$('linkMessage').textContent=text;notifyTabs()
   return
  }
  if(res.status===401||res.headers.get('X-Pista-Stale')){
   clearPersonal();state(false);openLogin()
   $('linkMessage').textContent=text
   return
  }
  if(restore&&(!res.ok||res.status===204))return
  if(provider==='native'&&res.ok){
   if(remove||res.status===204)nativeDeliveries.delete(delivery)
   else nativeDeliveries.set(delivery,res.status===202?'pending':'done')
  }
  note=payload.date+' · '+(text||'Revisa tu calendario de Garmin Connect.')
 }catch{
  if(!restore)note=remove?'No se pudo confirmar que se quitó. Revisa el calendario de Garmin.':checkOnly?'No se pudo comprobar. No se repitió el envío.':'Conexión interrumpida. Revisa el calendario de destino antes de repetir.'
 }finally{
  busy=removing=verifying=false;refresh()
  if(sid===sessionId&&note&&(!restore||delivery===chosenDelivery())){
   receiptFor=payload.provider==='native'?delivery:''
   $('receipt').hidden=payload.provider==='native'&&delivery!==chosenDelivery()
   $('receipt').textContent=note
   const link=document.createElement('a')
   link.href=calendarUrl(payload.provider,payload.date)
   link.target='_blank';link.rel='noopener noreferrer'
   link.textContent='Ver calendario de '+providerName(payload.provider)+' ↗'
   $('receipt').append(document.createElement('br'),link)
  }
 }
}
for(let m of ['free','speed','heart'])$(m).onclick=()=>{mode=m;refresh()}
for(let [id,delta] of [['faster',-5],['slower',5]])$(id).onclick=()=>{$('pace').value=+$('pace').value+delta;refresh()}
let editing
function wheel(id,max,val){
 let el=$(id);el.replaceChildren()
 for(let i=0;i<=max;i++){let b=document.createElement('button');b.textContent=String(i).padStart(2,'0');b.onclick=()=>el.scrollTop=i*48;el.append(b)}
 el.scrollTop=val*48
}
function timer(id){
 editing=id
 const full=['h','c'].includes(id),pace=id==='pace',v=full?60*+$(id).value:pace?+$(id).value:read($(id).value,'s')||0
 $('what').textContent=({h:'Calentamiento',c:'Enfriamiento',w:'Duración del esfuerzo',a:'Recuperación',pace:'Ritmo · min/km'})[id]
 for(let k of ['secs','colon','secLabel'])$(k).hidden=full
 $('timer').showModal()
 wheel('mins',full?180:pace?20:999,Math.floor(v/60));wheel('secs',59,v%60)
 $('quick').replaceChildren()
 for(let x of full?[0,300,600,900]:pace?[240,270,300,330]:[30,60,90,120]){
 let b=document.createElement('button');b.textContent=full?x/60+' min':clock(x);b.onclick=()=>{$('mins').scrollTop=Math.floor(x/60)*48;$('secs').scrollTop=(x%60)*48};$('quick').append(b)}
}
for(let id of ['h','c','w','a','paceRead']){
 let open=()=>{if(id==='paceRead'||$(id).readOnly)timer(id==='paceRead'?'pace':id)}
 $(id).onclick=open;$(id).onkeydown=e=>{if(e.key==='Enter'&&$(id).readOnly){e.preventDefault();open()}}
}
$('cancel').onclick=()=>$('timer').close()
$('apply').onclick=()=>{
 const picked=id=>Math.min($(id).children.length-1,Math.max(0,Math.round($(id).scrollTop/48)))
 let min=picked('mins'),v=min*60+picked('secs')
 if(editing==='draftWork'||editing==='draftRest'){
  if(!v){$('what').textContent='Elige al menos un segundo';return}
  if(editing==='draftWork')draftBlock.w=v
  else{draftBlock.r='s';draftBlock.a=v}
  $('timer').close();drawBuilder();return
 }
 if(editing==='gap'){blocks[gapIndex].gap=v;$('timer').close();refresh();return}
 if(editing==='warm'||editing==='cool'){if(min>180)return;$('timer').close();edges(editing==='warm'?min:warm,editing==='cool'?min:cool);return}
 if(editing==='pace'&&(v<90||v>1200)){$('what').textContent='Elige entre 1:30 y 20:00 min/km';return}
 if(['w','a'].includes(editing)&&!v){$('what').textContent='Elige al menos un segundo';return}
 $(editing).value=editing==='pace'?v:['h','c'].includes(editing)?min:clock(v)
 $('timer').close();refresh()
}
let googleUser=false,provider='',available=[],config=[],hasWorker=false,serverError=false
let linkedAccounts=[],customKeys=[],keyRoute=''
const canConfigure=()=>googleUser&&config.includes('session')&&config.includes('db')
const providerName=route=>route==='native'||route==='garmin'?'Garmin Connect':'Intervals.icu'
function calendarUrl(route,date){
 if(route==='garmin'||route==='native')return 'https://connect.garmin.com/app/calendar'
 const monday=new Date(date+'T00:00:00Z')
 monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7)
 return 'https://intervals.icu/?w='+monday.toISOString().slice(0,10)
}
let accountPage='',checking=false,accountChange=false,dbCheck=''
const sitePreview=location.protocol==='file:'||location.hostname?.endsWith('.chatgpt.site')
const routeName=()=>['#configuracion','#conexiones'].includes(location.hash)?'account':''
function state(ok){
 connected=ok&&provider!=='google'
 if(!ok){googleUser=false;sessionId='';provider='';$('receipt').textContent=''}
 $('status').textContent=ok?'Mi cuenta':config.includes('google')?'Entrar':'Mi cuenta'
 fav=[]
 if(!ok&&sitePreview)try{const items=JSON.parse(localStorage.pista||'[]');if(Array.isArray(items))fav=items}catch{}
 list();refresh()
 if(ok&&config.includes('db'))syncFavorites('list')
}
function clearPersonal(){
 nativeDeliveries.clear()
 removalTarget=''
 receiptFor=''
 $('receipt').hidden=false
 if($('removeDialog').open)$('removeDialog').close()
 closeKeys()
 sessionId='';provider='';connected=false;fav=[]
 for(const id of ['timer','builder'])if($(id).open)$(id).close()
 try{sessionStorage.removeItem('draft')}catch{}
 draftBlock=null;latest=null;checkpoints=[];tab=0;selected=0;mixed=true;expanded=false;chosenTemplate=0
 $('receipt').textContent='';$('linkMessage').textContent=''
 $('library').open=false;$('advanced').open=false
 calendar();list();load(options()[0])
}
function connect(route){
 if(!available.includes(route)||linkedAccounts.includes(route)||busy||checking||accountChange||serverError||(config.includes('google')&&!googleUser))return
 if($('send').disabled){$('linkMessage').textContent='Corrige el bloque activo para guardar tu borrador.';return}
 try{
  sessionStorage.setItem('draft',JSON.stringify({series:snapshot(),date:iso(dates[selected]),tab,active,route,sid:sessionId,at:Date.now()}))
 }catch{$('linkMessage').textContent='Permite el almacenamiento de sesión para conservar el entreno.';return}
 location.assign(route==='garmin'?'/api/garmin/login':'/api/login')
}
let nativeChallenge='',pairing=false
function showNative(challenge=''){
 closeKeys()
 nativeChallenge=challenge
 $('nativeForm').hidden=false
 $('nativeCredentials').hidden=!!challenge
 $('nativeVerify').hidden=!challenge
 $('nativeEmail').disabled=$('nativePassword').disabled=!!challenge
 $('nativeCode').disabled=!challenge
 $('nativeSubmit').textContent=challenge?'Verificar código':'Conectar mi cuenta'
 $('linkMessage').textContent=''
 renderAccount()
 $(challenge?'nativeCode':'nativeEmail').focus()
}
function closeNative(){
 nativeChallenge=''
 $('nativeEmail').value=$('nativePassword').value=$('nativeCode').value=''
 $('nativeForm').hidden=true
 $('nativeMessage').textContent=''
}
$('nativeCancel').onclick=()=>{closeNative();renderAccount();$('linkNative').focus()}
$('nativeForm').onsubmit=async e=>{
 e.preventDefault()
 if(!canConfigure()||!available.includes('native')||accountChange||checking||busy||serverError)return
 const input=nativeChallenge?{challenge:nativeChallenge,code:$('nativeCode').value.trim()}:
  {email:$('nativeEmail').value.trim(),password:$('nativePassword').value}
 $('nativePassword').value=$('nativeCode').value=''
 const message=$('nativeMessage')
 pairing=accountChange=true
 renderAccount()
 message.textContent='Conectando con Garmin… Puede tardar un minuto.'
 try{
  const res=await fetch('/api/native',{method:'POST',headers:{'Content-Type':'application/json','X-Pista-Session':sessionId},body:JSON.stringify(input)})
  const text=await res.text()
  if(res.status===202){
   if(accountPage)showNative(text)
   return
  }
  if(res.status===401||res.headers.get('X-Pista-Stale')){
   accountChange=false;closeNative();await checkSession(true);openLogin()
   $('linkMessage').textContent='Cambió tu sesión. Revisa tu cuenta.'
   return
  }
  if(!res.ok){
   if(res.status===410)showNative()
   message.textContent=[400,410,422,429,502].includes(res.status)?text:'No se pudo conectar. Inténtalo de nuevo.'
   return
  }
  accountChange=false;closeNative()
  if(!await checkSession())return
  notifyTabs()
  if(provider==='native'){
   page('')
   $('msg').textContent='Garmin conectado. Elige la fecha y pulsa Programar en Garmin.'
  }else $('linkMessage').textContent='Revisa el destino antes de programar.'
 }catch{message.textContent='Se interrumpió la conexión. Revisa tu cuenta antes de volver a intentar.'}
 finally{pairing=accountChange=false;renderAccount()}
}
function closeKeys(){
 closeNative()
 keyRoute=''
 $('clientId').value=$('clientSecret').value=''
 $('connectionForm').hidden=true
 $('connectionError').textContent=''
}
function showKeys(route){
 if(!canConfigure()||accountChange||checking||busy||serverError)return
 closeKeys()
 keyRoute=route
 const direct=route==='garmin'
 $('personalGarmin').hidden=$('viaIntervals').hidden=!direct
 $('appSetupLabel').hidden=!direct
 $('appSetup').open=!direct||customKeys.includes(route)
 $('clientIdHelp').textContent=direct?'Identifica tu aplicación en el portal de Garmin. Aparece junto al Client Secret.':'En Intervals.icu, abre Manage App y copia el Client ID. La clave personal y el número de atleta no sirven aquí.'
 $('connectWatch').href=$('intervalsSettings').href
 $('useIntervals').hidden=linkedAccounts.includes('intervals')
 $('jumpToKeys').textContent='Ya tengo las claves de '+providerName(route)
 $('setupTitle').textContent=direct?'Solicita acceso directo':'Registra tu aplicación'
 $('appInstructions').textContent=direct?'Si tu organización administra una aplicación, solicita acceso a Training API. Si ya lo tienes, sigue al paso 2.':'Inicia sesión y pide permiso para escribir en el calendario. Si ya registraste la aplicación, sigue al paso 2.'
 $('registerApp').href=direct?'https://www.garmin.com/en-US/forms/StarterGarminConnectDeveloperAccess/':'https://intervals.icu/oauth/apply'
 $('registerApp').textContent=direct?'Solicitar acceso a Garmin':'Registrar en Intervals.icu'
 $('keyHelp').textContent=direct?'En el portal, abre tu aplicación. Pega la dirección de retorno de Pista en Redirect URI y copia las dos claves.':'En Mis aplicaciones, toca Manage App. Pega la dirección de retorno de Pista en Redirect URI. Si ves Pending, espera la aprobación.'
 $('manageApp').href=direct?'https://developerportal.garmin.com/':'https://intervals.icu/settings/apps'
 $('manageApp').textContent=direct?'Abrir portal de Garmin':'Abrir mis aplicaciones'
 $('returnUri').textContent=location.origin+(direct?'/api/garmin/callback':'/api/callback')
 $('returnUri').hidden=true
 $('copyUri').textContent='Copiar dirección de retorno'
 $('removeKeys').hidden=!customKeys.includes(route)
 $(route+'Card').append($('connectionForm'))
 $('connectionForm').hidden=false
 $('linkMessage').textContent=''
 renderAccount()
 $('connectionForm').focus({preventScroll:true})
 $(customKeys.includes(route)?'appSetup':'connectionForm').scrollIntoView({block:'start'})
}
$('jumpToKeys').onclick=()=>{
 $('clientId').focus({preventScroll:true})
 $('clientId').scrollIntoView({block:'center'})
}
$('useIntervals').onclick=()=>{
 if(busy||checking||accountChange||serverError)return
 closeKeys()
 renderAccount()
 if(available.includes('intervals'))connect('intervals')
 else showKeys('intervals')
}
$('copyUri').onclick=async()=>{
 const route=keyRoute
 $('returnUri').hidden=false
 try{
  await navigator.clipboard.writeText($('returnUri').textContent)
  if(route===keyRoute)$('copyUri').textContent='Dirección copiada'
 }catch{
  if(route===keyRoute)$('copyUri').textContent='Selecciona y copia la dirección de abajo'
 }
}
$('cancelKeys').onclick=()=>{closeKeys();renderAccount()}
async function changeConnection(action,route){
 if(!canConfigure()||accountChange||checking||busy||serverError)return
 if(action==='save'&&(!keyRoute||!$('appSetup').open))return
 const input={action,provider:route}
 if(action==='save'){
  input.clientId=$('clientId').value.trim()
  input.clientSecret=$('clientSecret').value.trim()
  $('clientSecret').value=''
 }
 accountChange=true
 const message=action==='select'?$('linkMessage'):$('connectionError')
 message.textContent=action==='save'?'Guardando…':'Actualizando…'
 renderAccount()
 try{
  const res=await fetch('/api/connection',{method:'POST',headers:{'Content-Type':'application/json','X-Pista-Session':sessionId},body:JSON.stringify(input)})
  if(res.status===401||res.headers.get('X-Pista-Stale')){
   accountChange=false;closeKeys();await checkSession(true);openLogin()
   $('linkMessage').textContent='Cambió tu sesión. Revisa tu cuenta.'
   return
  }
  if(!res.ok){message.textContent=res.status===400?'Revisa el ID y el secreto de cliente.':'No se guardó el cambio. Inténtalo de nuevo.';return}
  closeKeys()
  accountChange=false
  if(!await checkSession())return
  notifyTabs()
  if(action==='save')connect(route)
  else $('linkMessage').textContent=action==='remove'?'Claves eliminadas.':'Enviarás tus entrenos a '+providerName(route)+'.'
 }catch{message.textContent='No se confirmó el cambio. Revisa tu conexión.'}
 finally{accountChange=false;renderAccount()}
}
$('connectionForm').onsubmit=e=>{e.preventDefault();return changeConnection('save',keyRoute)}
$('removeKeys').onclick=()=>changeConnection('remove',keyRoute)
let firebaseModule,firebaseLoading=false
async function prepareFirebase(){
 if(firebaseLoading)return
 firebaseLoading=true
 $('googleNotice').textContent='Cargando Google…'
 try{
  firebaseModule=await import('/firebase.js')
  $('googleNotice').textContent=''
  $('firebaseLogin').disabled=false
 }catch{
  $('googleNotice').textContent='No se pudo cargar Google. Inténtalo de nuevo.'
  $('googleRetry').hidden=false
 }finally{firebaseLoading=false}
}
$('firebaseLogin').onclick=async()=>{
 if(!firebaseModule||accountChange||sessionId||checking||busy)return
 accountChange=true
 $('firebaseLogin').disabled=true
 $('googleNotice').textContent='Esperando a Google…'
 try{
  await firebaseModule.login($('remember').checked)
  accountChange=false
  if(!await checkSession())return
  if(!googleUser)throw Object.assign(Error(),{code:'pista/missing-session'})
  notifyTabs();openLogin()
 }catch(e){
  $('googleNotice').textContent=({
   'pista/invalid-login':'Google no pudo confirmar tu cuenta. Vuelve a elegirla.',
   'pista/unavailable':'Pista no pudo iniciar tu sesión. Inténtalo de nuevo en unos minutos.',
   'pista/missing-session':'No se guardó tu sesión. Permite las cookies de Pista e inténtalo de nuevo.',
   'auth/network-request-failed':'Revisa tu conexión y vuelve a intentarlo.',
   'auth/popup-closed-by-user':'Acceso cancelado. Puedes volver a intentarlo.',
   'auth/popup-blocked':'Permite ventanas emergentes para entrar con Google.',
   'auth/unauthorized-domain':'No se pudo iniciar sesión. Inténtalo más tarde.',
   'auth/operation-not-allowed':'El acceso con Google no está disponible por ahora.',
   'auth/configuration-not-found':'El acceso con Google no está disponible por ahora.'
  })[e.code]||'No se pudo iniciar sesión. Revisa tu conexión y vuelve a intentarlo.'
 }finally{accountChange=false;$('firebaseLogin').disabled=false}
}
let googleInit,googleAttempt=0,googleLoading=false,googleIssued=0
function googlePanel(){
 const ready=config.includes('google')
 const firebase=config.includes('firebase')
 $('googleCard').hidden=!ready||!!sessionId
 $('firebaseLogin').hidden=!firebase||!!sessionId
 $('firebaseLogin').disabled=!firebaseModule||accountChange||checking||serverError
 $('rememberLabel').hidden=(!ready&&!sitePreview)||googleUser
 if(sitePreview)$('remember').disabled=true
 $('googleButton').hidden=firebase||!ready||googleUser
 if(googleUser||!ready||connected){
  googleIssued=0;$('googleButton').replaceChildren();$('googleNotice').textContent='';$('googleRetry').hidden=true
  return
 }
 if(firebase){
  if(accountPage==='account'&&!firebaseModule&&!checking&&!serverError&&!accountChange)prepareFirebase()
  return
 }
 if(accountPage==='account'&&!checking&&!serverError&&!accountChange&&!googleLoading&&Date.now()-googleIssued>480000)prepareGoogle()
}
function loadGoogle(){
 if(!googleInit)googleInit=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='https://accounts.google.com/gsi/client';script.async=true
  script.onload=()=>resolve(window.google.accounts.id)
  script.onerror=()=>{googleInit=null;reject(Error())}
  document.head.append(script)
 })
 return googleInit
}
async function prepareGoogle(){
 const attempt=++googleAttempt
 googleLoading=true
 $('remember').disabled=true
 $('googleNotice').textContent='Preparando acceso…'
 $('googleButton').replaceChildren();$('googleRetry').hidden=true
 try{
  const api=await loadGoogle()
  const res=await fetch('/api/google/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({remember:$('remember').checked})})
  if(!res.ok)throw Error()
  const {clientId,nonce}=await res.json()
  if(attempt!==googleAttempt||sessionId)return
  api.initialize({client_id:clientId,nonce,ux_mode:'redirect',login_uri:location.origin+'/api/google/callback',auto_select:false})
  api.renderButton($('googleButton'),{type:'standard',size:'large',text:'signin_with',locale:'es',click_listener:()=>{
   try{sessionStorage.setItem('draft',JSON.stringify({series:snapshot(),date:iso(dates[selected]),tab,active,route:'google',at:Date.now()}))}catch{}
  }})
  googleIssued=Date.now();$('googleNotice').textContent=''
 }catch{
  $('googleNotice').textContent='No se pudo cargar Google. Inténtalo de nuevo.'
  $('googleRetry').hidden=false
 }finally{googleLoading=false;$('remember').disabled=false}
}
$('remember').onchange=()=>{if(!config.includes('firebase'))prepareGoogle()}
$('googleRetry').onclick=()=>{ $('googleRetry').hidden=true; return config.includes('firebase')?prepareFirebase():prepareGoogle() }
$('personalForm').onsubmit=async e=>{
 e.preventDefault()
 if(accountChange||checking||sessionId||!config.includes('personal'))return
 accountChange=true
 $('personalSubmit').disabled=true
 $('personalMsg').textContent='Comprobando…'
 try{
  const key=$('personalKey').value.trim()
  $('personalKey').value=''
  const res=await fetch('/api/personal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key})})
  accountChange=false
  if(!res.ok||!await checkSession()||!connected)throw Error()
  $('personalMsg').textContent=''
  notifyTabs();page('');$('receipt').textContent='Intervals.icu vinculado. Revisa la fecha y pulsa Programar.'
 }catch{$('personalMsg').textContent='No se pudo vincular. Comprueba la clave y la conexión.'}
 finally{accountChange=false;$('personalSubmit').disabled=false}
}
function renderAccount(){
 const personal=config.includes('personal')
 const loginFirst=config.includes('google')&&!sessionId
 const showDest=!sitePreview&&!checking&&!serverError&&!loginFirst&&(!!sessionId||online)
 const noDest=showDest&&!personal&&!connected&&!available.length&&!canConfigure()
 $('planner').hidden=!!accountPage
 $('auth').hidden=!accountPage
 $('accountView').hidden=accountPage!=='account'
 $('connectionsTitle').textContent=checking?'Un momento…':loginFirst?'Inicia sesión':connected?'Mi cuenta':showDest?'Conecta tu reloj':sitePreview?'Tu cuenta en Pista':'Mi cuenta'
 $('info').textContent=checking?'':serverError?'No pudimos cargar tu cuenta.':loginFirst?'Guarda tus entrenos y envíalos a tu reloj.':connected?'':showDest?'Elige dónde quieres recibir tus entrenos.':sitePreview?'Abre Pista para entrar y conectar tu reloj.':'Puedes seguir preparando tus entrenos.'
 $('closeLogin').textContent=loginFirst?'Continuar sin cuenta':'Volver al entreno'
 $('previewLink').hidden=!sitePreview
 $('retryAccount').hidden=!serverError
 $('destinations').hidden=!showDest
 $('noDest').hidden=!noDest
 $('accountHint').hidden=!connected
 $('accountHint').textContent=connected?'Destino de tus entrenos · '+providerName(provider):''
 $('personalForm').hidden=!personal||connected||!showDest
 if(!accountPage||connected)$('personalKey').value=''
 $('star').hidden=personal
 if(!accountPage||!googleUser||serverError)closeKeys()
 for(const id of ['saveKeys','removeKeys','cancelKeys','useIntervals'])$(id).disabled=accountChange||checking
 const nativeReady=canConfigure()&&available.includes('native')
 $('nativeCard').hidden=!showDest||!nativeReady
 const linkedNative=linkedAccounts.includes('native')
 $('nativeState').textContent=provider==='native'?'Destino actual':linkedNative?'Vinculado':''
 $('nativeCalendar').hidden=!linkedNative
 if(linkedNative)$('nativeCalendar').href=calendarUrl('native')
 $('linkNative').hidden=provider==='native'||!$('nativeForm').hidden
 $('linkNative').disabled=accountChange||checking||busy
 $('linkNative').textContent=linkedNative?'Usar Garmin':'Conectar Garmin'
 $('linkNative').onclick=()=>linkedNative?changeConnection('select','native'):showNative()
 $('nativeSubmit').disabled=$('nativeCancel').disabled=accountChange||checking
 $('nativeSubmit').textContent=pairing?'Conectando…':nativeChallenge?'Verificar código':'Conectar mi cuenta'
 $('nativePassword').readOnly=$('nativeCode').readOnly=$('nativeEmail').readOnly=pairing
 $('revokeHint').textContent=provider==='native'?'Pista borrará la sesión guardada de Garmin. Tus entrenos seguirán en el calendario.':'Se revocará el permiso y se borrarán las claves guardadas para este destino.'
 for(const [route,label,id] of [['garmin','Garmin','linkGarmin'],['intervals','Intervals.icu','linkIntervals']]){
  const active=connected&&provider===route,linked=active||linkedAccounts.includes(route),ready=available.includes(route)
  const personalRoute=personal&&route==='intervals'
  const btn=$(id),card=$(route+'Card'),keys=$(route+'Keys')
  card.hidden=!showDest||(!canConfigure()&&!linked&&!ready&&!personalRoute)||(connected&&!canConfigure()&&!linked)||(personal&&!personalRoute)
  card.classList.toggle('selected',active)
  btn.textContent=linked?'Usar '+label:ready?'Vincular '+label:'Configurar '+label
  btn.hidden=card.hidden||active||personalRoute||keyRoute===route
  btn.disabled=busy||checking||accountChange||serverError
  btn.className='on'
  $(route+'State').textContent=active?'Destino actual':linked?'Vinculado':customKeys.includes(route)?'Claves guardadas':''
  btn.onclick=()=>linked?changeConnection('select',route):ready?connect(route):showKeys(route)
  keys.hidden=card.hidden||linked||!canConfigure()||!ready||keyRoute===route
  keys.disabled=btn.disabled
  keys.textContent=customKeys.includes(route)?'Editar claves':'Usar mis propias claves'
  keys.onclick=()=>showKeys(route)
  const calendarLink=$(route+'Calendar')
  calendarLink.hidden=!linked
  if(linked)calendarLink.href=calendarUrl(route,iso(dates[selected]))
 }
 $('business').hidden=$('garminCard').hidden
 if(showDest&&(!nativeReady||linkedAccounts.includes('garmin')||keyRoute==='garmin'))$('business').open=true
 $('bridgeSteps').hidden=!(connected&&provider==='intervals'||linkedAccounts.includes('intervals'))
 $('manageAccount').hidden=!sessionId
 $('returnEditor').textContent=connected?'Volver al entreno':'Continuar al entreno'
 $('revokeOptions').hidden=!connected||personal
 $('logout').textContent='Desvincular '+providerName(provider)
 googlePanel()
 $('googleCard').hidden=$('googleCard').hidden||checking||serverError
}
function page(name){
 accountPage=name
 if(typeof history!=='undefined'&&routeName()!==name){
  const dest=location.pathname+(name?'#conexiones':'')
  if(!routeName()&&name)history.pushState({},'',dest)
  else history.replaceState({},'',dest)
 }
 $('linkMessage').textContent=''
 renderAccount()
 if(name)$('connectionsTitle').focus()
 else $('status').focus({preventScroll:true})
 if(typeof window!=='undefined')window.scrollTo(0,0)
}
function openLogin(){page('account')}
$('closeLogin').onclick=$('returnEditor').onclick=()=>{
 if(!sessionId&&config.includes('google'))try{sessionStorage.setItem('pista-guest','1')}catch{}
 page('')
}
$('status').onclick=openLogin
$('retryAccount').onclick=()=>checkSession(true)
async function disconnect(revoke){
 if(accountChange||checking||busy||!sessionId)return
 accountChange=true
 $('logout').disabled=$('signout').disabled=true
 try{
  const res=await fetch(revoke?'/api/logout':'/api/signout',{method:'POST',headers:{'Content-Type':'application/json','X-Pista-Session':sessionId},body:'{}'})
  if(res.ok||res.status===401){
   if(revoke&&googleUser){
    accountChange=false;await checkSession()
    if(!googleUser)clearPersonal()
   }else{
    clearPersonal();state(false)
    try{sessionStorage.removeItem('pista-guest')}catch{}
   }
   openLogin();notifyTabs()
   $('linkMessage').textContent=res.status===401?'Tu sesión había caducado.':revoke?'Cuenta desvinculada.':'Sesión cerrada en Pista.'
  }else $('linkMessage').textContent='No se confirmó el cambio. Recarga y revisa tu cuenta.'
 }catch{$('linkMessage').textContent='No se confirmó el cambio. Comprueba tu conexión.'}
 finally{accountChange=false;$('logout').disabled=$('signout').disabled=false;renderAccount()}
}
$('logout').onclick=()=>disconnect(true)
$('signout').onclick=()=>disconnect(false)
$('export').onclick=()=>{if($('send').disabled)return;download()}
const channel=typeof BroadcastChannel!=='undefined'&&!sitePreview?new BroadcastChannel('pista-session'):null
function notifyTabs(){channel?.postMessage('changed')}
if(channel)channel.onmessage=()=>checkSession(true)
if(typeof window!=='undefined'){
 window.addEventListener('hashchange',()=>page(routeName()))
 window.addEventListener('pageshow',e=>{if(e.persisted)checkSession(true)})
 window.addEventListener('focus',()=>{if(!sitePreview&&!accountChange)checkSession(true)})
}
async function checkSession(revisit=false){
 if(checking||accountChange)return
 const old=sessionId,wasOnline=online
 checking=true
 let result='demo',nextSid='',nextProvider=''
 // WORKER_STATUS_START
 if(!sitePreview)try{
  const res=await fetch('/api/status',{cache:'no-store'})
  result=await res.text()
  if(!res.ok||!['ok','off','demo'].includes(result))throw Error()
  nextSid=res.headers.get('X-Pista-Session')||''
  nextProvider=res.headers.get('X-Pista-Provider')||''
  if(result==='ok'&&(!nextSid||!['native','garmin','intervals','google'].includes(nextProvider)))throw Error()
  googleUser=res.headers.get('X-Pista-Identity')==='google'
  available=(res.headers.get('X-Pista-Providers')||'').split(',').filter(Boolean)
  linkedAccounts=(res.headers.get('X-Pista-Linked')||'').split(',').filter(Boolean)
  customKeys=(res.headers.get('X-Pista-Custom')||'').split(',').filter(Boolean)
  config=(res.headers.get('X-Pista-Config')||'').split(',').filter(Boolean)
  hasWorker=true;serverError=false;dbCheck=res.headers.get('X-Pista-DB')||''
 }catch{
  checking=false;serverError=true;dbCheck='';hasWorker=false;config=[]
  $('msg').textContent='No se pudo verificar la cuenta. Revisa tu conexión.'
  renderAccount();return false
 }
 // WORKER_STATUS_END
 checking=false
 online=['ok','off'].includes(result)
 if(revisit&&old!==nextSid)clearPersonal()
 if(old!==nextSid)nativeDeliveries.clear()
 sessionId=nextSid;provider=nextProvider
 if(!revisit||old!==nextSid||(!connected&&online!==wasOnline))state(result==='ok')
 if(revisit&&old!==nextSid)$('msg').textContent='La sesión cambió. Verifica la cuenta antes de programar.'
 renderAccount()
 return true
}
async function start(){
 const auth=new URLSearchParams(location.search).get('auth')
 accountPage=routeName()
 renderAccount()
 await checkSession()
 if(!auth){
  let guest=false
  try{guest=sessionStorage.getItem('pista-guest')==='1'}catch{}
  if(config.includes('google')&&!sessionId&&!guest&&!accountPage){openLogin();return}
  // Check a previous delivery of this exact workout without authorizing a new send.
  if(provider==='native'&&!accountPage&&!busy&&!$('send').disabled)await submitWorkout('check')
  return
 }
 history.replaceState({},'','/')
 try{
  const draft=JSON.parse(sessionStorage.getItem('draft'));sessionStorage.removeItem('draft')
  const i=dates.findIndex(d=>iso(d)===draft.date)
  if(auth!=='active'&&i>=0&&Date.now()-draft.at<600000&&(!connected||draft.route===provider||draft.sid===sessionId)){
   selected=i;tab=draft.tab;mixed=!!draft.series.blocks;calendar();list();latest=null;checkpoints=[]
   load(draft.series,draft.active>0&&draft.active<(draft.series.blocks?.length||1)?draft.active:0)
  }
 }catch{}
 if(auth==='google'&&googleUser){
  notifyTabs();openLogin()
 }else if(auth==='ok'&&connected){
  notifyTabs()
  if(provider==='intervals')openLogin()
  else $('receipt').textContent='Reloj conectado. Ya puedes enviar tu entreno.'
 }else{
  openLogin()
  $('linkMessage').textContent=auth==='google-error'?'No se pudo verificar Google. Reintenta en el navegador habitual.':auth==='active'?'Ya hay una cuenta vinculada en este navegador. Cierra la sesión para cambiarla.':auth==='permission'?'Autoriza el permiso para programar entrenamientos.':'No se pudo vincular la cuenta. Revisa los permisos.'
 }
}
function validBlock(b){
 const inRange=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max
 return b&&!b.blocks&&inRange(b.n,1,40)&&inRange(b.t,1,10000)&&inRange(b.z,0,5)&&
  ['m','s','v','l'].includes(b.u)&&['s','l','x','m'].includes(b.r)&&['rest','recovery'].includes(b.kind)&&
  inRange(b.w,b.u==='l'?0:1,b.u==='s'?59999:100000)&&
  inRange(b.a,b.n===1||['x','l'].includes(b.r)?0:1,b.r==='s'?59999:100000)&&
  (b.last===undefined||typeof b.last==='boolean')&&(!b.order||Array.isArray(b.order)&&validOrder(b.order,canonical(b)))&&
  (b.pace===undefined||b.z===0&&inRange(b.pace,90,1200)&&[5,10,15,30].includes(b.margin))
}
$('importer').onchange=async e=>{
 try{
  const file=e.target.files[0]
  if(file.size>65536)throw Error()
  const {date,series:p}=JSON.parse(await file.text())
  const i=dates.findIndex(d=>iso(d)===date)
  if(i<0||![p.h,p.c].every(v=>Number.isInteger(v)&&v>=0&&v<=180))throw Error()
  if(Array.isArray(p.blocks)){
   if(p.blocks.length<2||p.blocks.length>12||!p.blocks.every(b=>validBlock(b)&&!b.h&&!b.c&&Number.isInteger(b.gap)&&b.gap>=0&&b.gap<=59999))throw Error()
  }else if(!validBlock(p))throw Error()
  selected=i;calendar();load(p);showSession()
 }catch{$('msg').textContent='Revisa los bloques del archivo y la fecha de los próximos siete días.'}
 finally{e.target.value=''}
}
let order=[]
const titles={h:'Calentar',w:'Esfuerzo',a:'Pausa',c:'Enfriar'}
function canonical(p){
 const ids=[]
 if(p.h)ids.push('h')
 for(let i=0;i<Math.min(40,p.n);i++){
  ids.push('w'+i)
  if(p.r!=='x'&&(i<p.n-1||p.last))ids.push('a'+i)
 }
 if(p.c)ids.push('c')
 return ids
}
// Retain relative positions of existing segments when the number of repeats changes.
function adaptOrder(previous,ids){
 const kept=previous.filter(x=>ids.includes(x))
 for(const [index,id] of ids.entries()){
  if(kept.includes(id))continue
  const at=index?kept.indexOf(ids[index-1])+1:0
  kept.splice(at,0,id)
 }
 return kept
}
function validOrder(seq,ids){return seq.length===ids.length&&new Set(seq).size===ids.length&&seq.every(x=>ids.includes(x))}
function relocate(ids,from,to){
 const copy=ids.slice()
 copy.splice(to,0,copy.splice(from,1)[0])
 return copy
}
function adjust(k,origin,delta){
 const unit=k==='a'?$('r').value:k==='w'?$('u').value:'min'
 if(unit==='l'||unit==='x')return
 const step=unit==='s'?5:unit==='m'?50:1
 const v=Math.min(unit==='min'?180:unit==='s'?59999:100000,Math.max(unit==='min'?0:1,origin+delta*step))
 $(k).value=unit==='s'?clock(v):v
 refresh()
}
function scrub(el,k){
 slide(el,()=>get()[k],v=>{
  const u=k==='w'?$('u').value:k==='a'?$('r').value:null
  el.querySelector('b').textContent=u?val(v,u):v+' min'
 },v=>adjust(k,v,0),()=>stepFor(k==='w'?$('u').value:k==='a'?$('r').value:null),
 ['h','c'].includes(k)?0:1,()=>['h','c'].includes(k)?180:$(k).readOnly?59999:100000)
 el.onclick=()=>{if($(k).readOnly)timer(k);else{$(k).focus();$(k).select()}}
 el.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();adjust(k,get()[k],e.key==='ArrowLeft'?-1:1)}}
}
for(const k of ['h','w','a','c']){
 let el=document.createElement('button');el.id='rail'+k;el.className='rail'
 el.innerHTML='<span>↔</span><small>'+titles[k]+'</small><b></b>'
 $('rails').append(el);scrub(el,k)
}
function moveSegment(ids,i,j){
 if(j===i||j<0||j>=ids.length)return
 order=relocate(ids,i,j);refresh()
 $('sequence').children[j].querySelector('button').focus({preventScroll:true})
}
function renderSegments(p,ok){
 const ids=ok?(p.order||canonical(p)):[]
 $('lastLabel').hidden=p.r==='x'||p.n<2
 $('arrTitle').textContent='Ordenar segmentos · '+ids.length+(p.order?' · personalizado':'')
 $('resetOrder').disabled=!p.order
 const labels={h:p.h+' min',c:p.c+' min',w:val(p.w,p.u),a:val(p.a,p.r)}
 for(const k of ['w','a','h','c']){
  const el=$('rail'+k)
  el.hidden=k==='a'&&(p.n<2||p.r==='x')
  el.disabled=(k==='a'&&p.r==='l')||(k==='w'&&p.u==='l')||!ok
  el.querySelector('b').textContent=labels[k]
 }
 $('bars').innerHTML=ids.map(x=>'<i class="'+(x[0]==='a'?'low':x[0]==='w'?'high':'edge')+'"></i>').join('')
 const box=$('sequence'),prev=box.scrollTop
 box.replaceChildren()
 ids.forEach((id,i)=>{
  const k=id[0],row=document.createElement('div'),handle=document.createElement('button')
  row.className='block';handle.textContent='⠿';handle.setAttribute('aria-label','Mover '+titles[k]+' del paso '+(i+1))
  row.append(handle,document.createTextNode((i+1)+'. '+titles[k]))
  const b=document.createElement('b');b.textContent=labels[k];row.append(b);box.append(row)
  handle.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();moveSegment(ids,i,i+(e.key==='ArrowUp'?-1:1))}}
  sortable(handle,row,box,i,j=>moveSegment(ids,i,j))
 })
 box.scrollTop=prev
}
$('resetOrder').onclick=()=>{order=[];refresh()}
$('last').onchange=refresh
const graph=$('bars')
graph.style.cursor='grab'
graph.title='Arrastra una barra para mover el segmento'
// Freeze the hit areas before any transforms. A moving bar must never chase its own hit test.
function nearest(centers,x){
 return centers.reduce((best,c,i)=>Math.abs(c-x)<Math.abs(centers[best]-x)?i:best,0)
}
function destination(centers,from,to,x){
 const dir=Math.sign(x-centers[from])
 if(!dir)return from
 const neighbor=centers[from+dir]
 if(neighbor===undefined)return from
 const distance=Math.abs(x-centers[from])
 const threshold=Math.min(24,Math.abs(neighbor-centers[from])*.4)
 if(distance<threshold*(to===from?1:.55))return from
 const next=nearest(centers,x)
 if(next===from)return from+dir
 if(to!==from&&next!==to&&Math.abs(x-centers[to])-Math.abs(x-centers[next])<3)return to
 return next
}
gesture(graph,'x',e=>{
 if(!graph.children.length)return
 const p=get(),ids=p.order||canonical(p)
 const bars=Array.from(graph.children)
 const centers=bars.map(b=>{const r=b.getBoundingClientRect();return r.left+r.width/2})
 const from=nearest(centers,e.clientX)
 let to=from
 return {
  update(dx){
   to=destination(centers,from,to,centers[from]+dx)
   bars.forEach((bar,j)=>{
    bar.style.outline=j===to?'2px solid white':''
    if(j===from){
     bar.style.background='#ff854f'
     bar.style.transform='translateX('+dx+'px)'
    }
   })
   $('dragHint').textContent=titles[ids[from][0]]+' · Paso '+(from+1)+' → '+(to+1)
  },
  finish(){
   if(from!==to)order=relocate(ids,from,to)
   $('dragHint').textContent='Arrastra las barras para ordenar · Desliza ↔ para ajustar'
   refresh()
   if(from!==to)$('msg').textContent='Paso movido de '+(from+1)+' a '+(to+1)
  }
 }
})

const block=(n,w,a=120,u='m',gap=a)=>({n,u,w,r:'s',a,t:400,h:0,c:0,kind:'recovery',z:0,gap})
const combo=(label,...blocks)=>({label,blocks,h:10,c:0})
const desc=combo('Descendente · 2 por tramo',block(2,2000,150),block(2,1600),block(2,1200))
const pyramid=combo('Pirámide de pista',...[400,800,1200,800,400].map(m=>block(1,m)))
const cut=combo('Escalera descendente',...[1600,1200,800,400].map(m=>block(1,m,90)))
const timed=combo('Pirámide por tiempo',...[1,2,3,2,1].map(m=>block(1,m*60,60,'s')))
const extras=[
 [desc,combo('De 800 a 200 m',block(3,800,90),block(4,400,60),block(6,200,45)),combo('Vueltas + minutos',block(3,2,90,'v'),block(4,60,45,'s')),pyramid,timed,combo('Cortas + rápidas',block(5,400,75,'m',150),block(4,200,60))],
 [desc,combo('Kilómetros + cierre rápido',block(2,2000,150),block(3,1000,90),block(4,400,60)),combo('Tiempo + distancia',block(2,480,120,'s'),block(5,400,60)),cut,pyramid,combo('Miles + cuatrocientos',block(4,1000,90,'m',180),block(4,400,60))],
 [desc,combo('Fondo + cambios',block(1,5000,180),block(3,1600,120),block(5,60,45,'s')),combo('Escalera por tiempo',block(2,600,150,'s'),block(3,300,90,'s'),block(4,60,60,'s')),combo('Umbral descendente',block(1,3000,180),block(2,2000,120),block(2,1000,90)),combo('Tempo fraccionado',block(3,600,120,'s'),block(4,30,60,'s'))],
 [desc,combo('Largos + mil metros',block(1,6000,180),block(2,3000,150),block(3,1000,90)),combo('Ritmo + aceleraciones',block(2,900,180,'s'),block(6,200,60)),combo('Bloques largos',block(2,4000,180),block(1,2000)),combo('Progresivo por tiempo',block(1,1200,180,'s'),block(1,900,120,'s'),block(1,600,90,'s'))]
]
let blocks=[],active=0,warm=10,cool=0
const formatGap=g=>g?clock(g):'Sin pausa'
const compact=b=>b.n+'×'+(b.u==='v'?b.w+' v':val(b.w,b.u))
function templateKey(p){
 return JSON.stringify(p,(k,v)=>k==='label'?undefined:v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v)
}
function current(){
 const b=get()
 b.gap=blocks[active]?.gap??120
 return b
}
function snapshot(){
 const all=blocks.map((b,i)=>i===active?current():b)
 if(all.length===1)return get()
 return {blocks:all.map(b=>({...b,h:0,c:0})),h:warm,c:cool}
}
function load(p,index=0){
 warm=p.h;cool=p.c;active=index
 blocks=(p.blocks||[p]).map(b=>({...b,gap:b.gap??120}))
 showBlock()
}
function showBlock(){
 const b=blocks[active]
 loadOne({...b,h:blocks.length===1?warm:0,c:blocks.length===1?cool:0})
}
function keep(){
 if($('send').disabled){$('msg').textContent='Revisa los valores del bloque activo antes de moverlo.';return false}
 blocks[active]=current()
 if(blocks.length===1){warm=blocks[0].h;cool=blocks[0].c}
 return true
}
function change(fn){
 if(!keep())return
 fn()

 if(blocks.length>1)for(const b of blocks){
  b.h=b.c=0;if(b!==blocks.at(-1))delete b.last
  if(b.order){b.order=b.order.filter(id=>id!=='h'&&id!=='c');b.order=adaptOrder(b.order,canonical(b))}
 }
 showBlock()
 const box=$('blockRows'),r=box.children[active].getBoundingClientRect(),view=box.getBoundingClientRect()
 if(r.bottom>view.bottom)box.scrollTop+=r.bottom-view.bottom
 else if(r.top<view.top)box.scrollTop+=r.top-view.top
}
function paint(){
 const multi=blocks.length>1
 if(multi&&active<blocks.length-1)$('lastLabel').hidden=true
 if(!multi){warm=+$('h').value;cool=+$('c').value}
 const all=blocks.map((b,i)=>i===active?current():b)
 $('warmUp').value=warm;$('loose').checked=cool>0;$('coolDown').hidden=!cool;$('coolDown').value=cool
 $('edges').hidden=multi
 $('railh').hidden=$('railc').hidden=multi
 $('blockActions').hidden=!multi
 $('addBlock').disabled=$('copyBlock').disabled=blocks.length>=12
 $('prevBlock').disabled=active===0;$('nextBlock').disabled=active===blocks.length-1
 $('planTitle').textContent=multi?blocks.length+' bloques':'Tu sesión'
 $('activeLabel').textContent='Bloque '+(active+1)+' seleccionado'+(blocks.length===12?' · Máximo de 12 bloques':'')
 $('advancedTitle').textContent='Bloque '+(active+1)+' · Ritmo, pulso y segmentos'
 $('blockNumber').textContent=multi?'Editando bloque '+(active+1)+' de '+blocks.length:'Bloque de series'
 const rows=$('blockRows'),scroll=rows.scrollTop
 rows.replaceChildren()
 let meters=0,seconds=0,lap=0,rests=0,pauses=0
 all.forEach((b,i)=>{
  if(b.u==='m'||b.u==='v')meters+=b.n*b.w*(b.u==='v'?b.t:1)
  else if(b.u==='s')seconds+=b.n*b.w
  else lap+=b.n
  const count=b.r==='x'?0:b.n-1+(b.last?1:0)
  if(b.r==='s')rests+=count*b.a
  else if(count)pauses+=count
  if(i<all.length-1)rests+=b.gap
  const row=document.createElement('div');row.className='planrow'+(i===active?' chosen':'')
  bindRow(row,b,i)
  rows.append(row)
 })
 rows.hidden=false
 rows.scrollTop=scroll
 const volume=[meters?(meters/1000).toLocaleString('es-MX')+' km':'',seconds?clock(seconds)+' min':'',lap?lap+' LAP':''].filter(Boolean).join(' + ')
 $('whole').textContent=multi?volume+' de esfuerzo'+(rests?' · '+clock(rests)+' de pausas por tiempo':'')+(pauses?' · '+pauses+' pausas adicionales':''):''
 $('whole').hidden=!multi
 if(multi)$('summary').textContent=fmt(dates[selected],{weekday:'long',day:'numeric',month:'short'})+' · '+blocks.length+' bloques · '+volume+' de esfuerzo'+(cool?' · Aflojar '+cool+' min':'')
 if(!busy&&$('send').disabled)$('summary').textContent='Revisa los valores del bloque '+(active+1)+' en los ajustes.'
 const starred=fav.some(f=>key(f)===key(snapshot()))
 $('star').textContent=starred?'★':'☆'
 $('star').setAttribute('aria-pressed',String(starred))
 $('star').setAttribute('aria-label',starred?'Quitar sesión de favoritos':'Guardar sesión en favoritos')
 $('longOption').hidden=!(multi&&active===2&&all[0].w===2000&&all[1].w===1600&&all[2].u==='m'&&[1200,12000].includes(all[2].w))
 $('longOption').textContent=all[active].w===1200?'Cambiar a 2 × 12 000 m':'Volver a 2 × 1200 m'
}
$('longOption').onclick=()=>{$('w').value=+$('w').value===1200?12000:1200;$('n').value=2;refresh()}
let draftBlock,insertAfter,beforeGap,editIndex=-1
function choices(id,items,current,choose){
 const host=$(id);host.replaceChildren()
 for(const [key,label] of items){
  const btn=document.createElement('button')
  btn.textContent=label;btn.className=current===key?'on':''
  btn.setAttribute('aria-pressed',String(key===current))
  btn.onclick=()=>{const position=Array.from(host.children).indexOf(btn);choose(key);drawBuilder();host.children[position]?.focus({preventScroll:true})}
  host.append(btn)
 }
}
function drawBuilder(){
 const b=draftBlock
 $('buildTitle').textContent=editIndex===-2?'Nueva sesión':editIndex<0?'Añadir bloque':'Editar bloque '+(editIndex+1)
 if(+$('repValue').value!==b.n)$('repValue').value=b.n
 $('lessRep').disabled=b.n<=1;$('moreRep').disabled=b.n>=40
 $('workValue').hidden=!['m','v'].includes(b.u)
 if(+$('workValue').value!==b.w)$('workValue').value=b.w
 $('workClock').hidden=b.u!=='s'
 $('workClock').textContent=clock(b.w)+' min'
 $('workClock').setAttribute('aria-label','Duración por serie '+clock(b.w))
 $('builderError').textContent=''
 $('insertBlock').disabled=false
 const measures={m:[200,400,600,800,1000,1200,1600,2000,3000],s:[30,45,60,90,120,180,300,600],v:[1,2,3,4,5,6,8]}
 choices('unitTabs',[['m','Metros'],['s','Tiempo'],['v','Vueltas'],['l','LAP']],b.u,u=>{
  if(b.u!==u){b.u=u;b.w=({m:400,s:60,v:1,l:0})[u]}
 })
 choices('repeatChoices',[2,3,4,5,6].map(n=>[n,n+' ×']),b.n,n=>b.n=n)
 $('measureLabel').textContent=({m:'Metros por serie',v:'Vueltas de '+b.t+' m',s:'Duración de cada serie',l:'Termina cada serie con LAP'})[b.u]
 choices('workChoices',(measures[b.u]||[]).map(x=>[x,b.u==='s'?clock(x):x]),b.w,x=>b.w=x)
 $('restOptions').hidden=b.n===1
 $('restLabel').textContent=b.kind==='rest'?'Descanso entre series':'Trote entre series'
 $('restClock').textContent=b.r==='s'?clock(b.a):'Elegir tiempo'
 $('restClock').setAttribute('aria-label','Ajustar recuperación entre series')
 $('restChoices').hidden=['l','m'].includes(b.r)
 choices('restChoices',[0,30,60,90,120,150,180].map(x=>[x,x?clock(x):'Sin pausa']),b.r==='x'?0:b.a,x=>{
  b.r=x?'s':'x';b.a=x
 })
 const last=blocks.length-1
 $('positionOptions').hidden=editIndex!==-1||active===last
 $('transitionOptions').hidden=editIndex!==-1
 choices('where',active===last?[[last,'Al final']]:[[active,'Después del '+(active+1)],[last,'Al final']],insertAfter,x=>{insertAfter=x;beforeGap=blocks[x].gap})
 $('buildPreview').textContent=name(b)+(b.n>1&&b.r!=='x'?' · '+val(b.a,b.r)+(b.kind==='rest'?' de descanso':' de trote'):'')
 $('beforeBlock').textContent='Pausa antes de empezar el nuevo bloque'
 const gaps=[...new Set([0,60,90,120,150,180,blocks[insertAfter].gap])]
 choices('gapChoices',gaps.map(x=>[x,formatGap(x)]),beforeGap,x=>beforeGap=x)
 $('afterGap').textContent=insertAfter<last?'Pausa hacia el siguiente bloque · '+formatGap(blocks[insertAfter].gap):''
 $('insertBlock').textContent=editIndex===-2?'Crear sesión':editIndex>=0?'Guardar cambios':'Añadir '+name(b)
}
function openBuilder(index=-1){
 if((index===-1&&blocks.length>=12)||!keep())return
 editIndex=index
 draftBlock=index===-2?block(1,400,60):index<0?block(2,400,60):{...blocks[index]}
 insertAfter=blocks.length-1;beforeGap=blocks[insertAfter].gap
 drawBuilder();$('builder').showModal();$('builder').scrollTop=0
}
$('addBlock').onclick=()=>openBuilder()
$('cancelBlock').onclick=()=>{draftBlock=null;$('builder').close()}
$('lessRep').onclick=()=>{draftBlock.n=Math.max(1,draftBlock.n-1);drawBuilder()}
$('moreRep').onclick=()=>{draftBlock.n=Math.min(40,draftBlock.n+1);drawBuilder()}
function numericDraft(){
 const n=+$('repValue').value,w=+$('workValue').value
 if(!Number.isInteger(n)||n<1||n>40||(!$('workValue').hidden&&(!Number.isInteger(w)||w<1||w>100000))){
  $('builderError').textContent='Usa de 1 a 40 repeticiones y una cantidad entera positiva.'
  $('insertBlock').disabled=true
  return false
 }
 draftBlock.n=n
 if(!$('workValue').hidden)draftBlock.w=w
 drawBuilder()
 return true
}
$('repValue').oninput=$('workValue').oninput=numericDraft
function draftTime(work){
 const seconds=work?draftBlock.w:draftBlock.r==='s'?draftBlock.a:60
 timer(work?'w':'a')
 editing=work?'draftWork':'draftRest'
 $('mins').scrollTop=Math.floor(seconds/60)*48;$('secs').scrollTop=seconds%60*48
}
$('workClock').onclick=()=>draftTime(true)
$('restClock').onclick=()=>draftTime(false)
$('insertBlock').onclick=()=>{
 if(!draftBlock||(editIndex===-1&&blocks.length>=12)||busy||!numericDraft())return
 const b=draftBlock
 if(editIndex===-2){
  draftBlock=null;$('builder').close();load(b);showSession();return
 }
 change(()=>{
  if(editIndex>=0){
   if(b.n===1||b.r==='x')delete b.last
   if(b.order)b.order=adaptOrder(b.order,canonical(b))
   active=editIndex;blocks[active]=b
  }else{
   if(insertAfter<blocks.length-1)b.gap=blocks[insertAfter].gap
   blocks[insertAfter].gap=beforeGap;active=insertAfter+1;blocks.splice(active,0,b)
  }
 })
 draftBlock=null;$('builder').close()
 $('blockRows').children[active].scrollIntoView({block:'nearest'})
}
$('copyBlock').onclick=()=>change(()=>{blocks.splice(active+1,0,{...blocks[active]});active++})
$('removeBlock').onclick=()=>change(()=>{blocks.splice(active,1);active=Math.min(active,blocks.length-1)})
for(const [id,dir] of [['prevBlock',-1],['nextBlock',1]])$(id).onclick=()=>change(()=>{const b=blocks.splice(active,1)[0];active+=dir;blocks.splice(active,0,b)})
function edges(h,c){
 warm=h;cool=c
 if(blocks.length===1){$('h').value=h;$('c').value=c}
 refresh()
}
$('loose').onchange=()=>edges(warm,$('loose').checked?5:0)
let gapIndex=0
function timerGap(v,type='gap'){
 timer(type==='gap'?'a':'h');editing=type
 $('what').textContent=type==='gap'?'Pausa entre bloques':type==='warm'?'Calentar · minutos':'Aflojar · minutos'
 $('mins').scrollTop=Math.floor(v/60)*48;$('secs').scrollTop=v%60*48
 for(const id of ['secs','colon','secLabel'])$(id).hidden=type!=='gap'
 $('quick').replaceChildren()
 for(const x of type==='gap'?[0,90,120,150,180]:[0,5,10,15,20]){
  const b=document.createElement('button');b.textContent=type==='gap'?clock(x):x+' min'
  b.onclick=()=>{$('mins').scrollTop=(type==='gap'?Math.floor(x/60):x)*48;$('secs').scrollTop=type==='gap'?x%60*48:0};$('quick').append(b)
 }
}
$('warmUp').onclick=()=>timerGap(warm*60,'warm')
$('coolDown').onclick=()=>timerGap(cool*60,'cool')

function stepFor(unit){return unit==='m'?50:unit==='s'?5:1}
// Commit the last preview once, including when the OS takes over a recognized drag.
// A vertical scroll over an unclaimed horizontal control is always left to the browser.
function gesture(el,axis,begin){
 let session=null,suppress=false
 const horizontal=axis==='x'
 el.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||busy||session)return
  suppress=false
  const actions=begin(e)
  if(!actions)return
  const target=el.id==='days'?e.target:el
  target.setPointerCapture(e.pointerId)
  session={id:e.pointerId,x:e.clientX,y:e.clientY,actions}
 }
 function update(e){
  const g=session
  if(!g||g.id!==e.pointerId)return
  const dx=e.clientX-g.x,dy=e.clientY-g.y,d=horizontal?dx:dy
  if(!g.drag){
   if(horizontal&&Math.abs(dy)>7&&Math.abs(dy)>Math.abs(dx)*1.2){
    session=null;suppress=true;return
   }
   if(Math.abs(d)<6)return
   g.drag=suppress=true
   el.classList.add('sliding')
  }
  g.actions.update(d,e)
 }
 function end(e,normal){
  if(!session||session.id!==e.pointerId)return
  if(normal&&!session.drag)update(e)
  const g=session;session=null
  el.classList.remove('sliding')
  if(g?.drag)g.actions.finish()
  else if(normal)g?.actions.tap?.()
 }
 el.onpointermove=update
 el.onpointerup=e=>end(e,true)
 el.onpointercancel=el.onlostpointercapture=e=>end(e,false)
 el.addEventListener('click',e=>{
  if(suppress&&e.detail){e.preventDefault();e.stopImmediatePropagation();suppress=false}
 },true)
}
function slide(el,readValue,render,commit,step=1,min=0,max=180,pixels=12){
 const resolve=x=>typeof x==='function'?x():x
 gesture(el,'x',()=>{
  const start=readValue(),unit=resolve(step),limit=resolve(max)
  if(!Number.isFinite(start))return
  let final=start,last=0
  return {
   update(dx){
    const count=Math.abs(dx)<6?0:Math.sign(dx)*(1+Math.floor((Math.abs(dx)-6)/pixels))
    // Ignore small direction reversals near a step boundary.
    if(count!==last&&Math.abs(count)<Math.abs(last)&&Math.abs(dx)>6+(Math.abs(last)-1)*pixels-4)return
    last=count
    final=Math.min(limit,Math.max(min,start+count*unit))
    render(final)
   },
   finish(){if(final!==start)commit(final)}
  }
 })
}
function sortable(handle,row,box,i,move,tap){
 gesture(handle,'y',e=>{
  if($('send').disabled){$('msg').textContent='Corrige el bloque activo antes de moverlo.';return}
  const rects=Array.from(box.children,x=>x.getBoundingClientRect())
  const centers=rects.map(r=>r.top+r.height/2)
  const height=rects[i].height+(rects[1]?rects[1].top-rects[0].bottom:0)
  const startY=e.clientY
  const startScroll=box.scrollTop,startTop=box.getBoundingClientRect().top
  let to=i,y=e.clientY,frame=null
  function locate(){
   const dy=y-startY+box.scrollTop-startScroll+startTop-box.getBoundingClientRect().top
   to=destination(centers,i,to,centers[i]+dy)
   row.dataset.position=(to+1)+' / '+centers.length
   Array.from(box.children).forEach((item,j)=>{
    const shift=j===i?dy:j>i&&j<=to?-height:j<i&&j>=to?height:0
    item.style.transform='translateY('+shift+'px)'
   })
  }
  function tick(){
   if(!row.isConnected)return
   const r=box.getBoundingClientRect(),dock=$('dock').getBoundingClientRect()
   const bottom=Math.min(innerHeight,dock.top>r.top?dock.top:innerHeight)
   const low=Math.min(r.bottom,bottom),high=Math.max(0,r.top)
   const speed=y<high+28?-6:y>low-28?6:0
   if(speed&&Math.sign(speed)===Math.sign(y-startY)){
    const old=box.scrollTop
    box.scrollTop+=speed
    if(old===box.scrollTop&&((speed>0&&r.bottom>bottom)||(speed<0&&r.top<0)))window.scrollBy(0,speed)
    locate()
   }
   frame=requestAnimationFrame(tick)
  }
  return {
   tap,
   update(d,event){
    y=event.clientY
    if(frame===null){row.classList.add('lift');frame=requestAnimationFrame(tick)}
    locate()
   },
   finish(){
    cancelAnimationFrame(frame)
    row.classList.remove('lift')
    delete row.dataset.position
    for(const item of box.children)item.style.transform=''
    if(to!==i){
     move(to)
     $('msg').textContent=(box.id==='blockRows'?'Bloque':'Paso')+' movido de '+(i+1)+' a '+(to+1)
    }
   }
  }
 })
 handle.onclick=e=>{if(!e.detail)tap?.()}
}
function bindRow(row,b,i){
 const handle=document.createElement('button')
 handle.type='button';handle.className='grip'
 handle.innerHTML='<small>'+String(i+1).padStart(2,'0')+'</small>⠿'
 handle.setAttribute('aria-label','Seleccionar o mover bloque '+(i+1))
 handle.setAttribute('aria-pressed',String(active===i))
 row.append(handle)
 const select=()=>{if(i!==active)change(()=>{active=i})}
 const move=j=>change(()=>{blocks=relocate(blocks,i,j);active=j})
 if(blocks.length>1)sortable(handle,row,$('blockRows'),i,move,select)
 else handle.disabled=true
 handle.onkeydown=e=>{
  if(!['ArrowUp','ArrowDown'].includes(e.key))return
  e.preventDefault()
  const j=i+(e.key==='ArrowUp'?-1:1)
  if(j>=0&&j<blocks.length){move(j);$('blockRows').children[j].firstChild.focus()}
 }
 function field(k,label,unit){
  const btn=document.createElement('button')
  btn.type='button';btn.className='field '+k
  btn.innerHTML='<small></small><b></b>'
  btn.firstChild.textContent=label
  btn.setAttribute('aria-label','Bloque '+(i+1)+', '+(k==='gap'?'Pausa hacia el bloque '+(i+2):label)+', '+(k==='gap'?formatGap(b[k]):k==='n'?b.n:val(b[k],unit)))
  const render=x=>btn.lastChild.textContent=k==='n'?x+' ×':k==='gap'?formatGap(x):val(x,unit)
  render(b[k]);row.append(btn)
  const edit=x=>change(()=>{
   active=i;blocks[i][k]=x
   if(k==='n'){if(x===1)delete blocks[i].last;if(blocks[i].order)blocks[i].order=adaptOrder(blocks[i].order,canonical(blocks[i]))}
  })
  btn.onclick=()=>{
   if(k==='gap'){gapIndex=i;timerGap(b.gap);return}
   if(k==='a'&&unit==='s'){select();if(active===i)timer(k);return}
   if(k==='a'){select();$('advanced').open=true;$('r').focus();return}
   openBuilder(i)
  }
  if(unit==='l')return
  const step=stepFor(unit),min=k==='gap'?0:1,max=k==='n'?40:unit==='s'?59999:100000
  slide(btn,()=>b[k],render,edit,step,min,max,k==='n'?17:11)
  btn.onkeydown=e=>{
   if(!['ArrowRight','ArrowLeft'].includes(e.key))return
   e.preventDefault()
   edit(Math.max(min,Math.min(max,b[k]+(e.key==='ArrowRight'?step:-step))))
   $('blockRows').children[i].querySelector('.'+k).focus()
  }
 }
 field('n','Series')
 field('w',({m:'Distancia',s:'Tiempo',l:'Manual',v:'Vueltas'})[b.u],b.u)
 if(b.n>1&&b.r!=='x')field('a',b.kind==='rest'?'Descanso':'Trote',b.r)
 if(i<blocks.length-1)field('gap','Pausa →','s')
 if(b.pace||b.z){
  const hint=document.createElement('small')
  hint.className='target';hint.textContent=b.pace?clock(b.pace)+' /km':'Zona '+b.z
  row.append(hint)
 }
}
for(const [id,readV,setV] of [['warmUp',()=>warm,v=>edges(v,cool)],['coolDown',()=>cool,v=>edges(warm,v)]]){
 slide($(id),readV,v=>$(id).value=v,setV)
}
slide($('paceRead'),()=>+$('pace').value,v=>$('paceRead').textContent=clock(v),v=>{$('pace').value=v;refresh()},1,90,1200,5)
gesture($('days'),'x',()=>{
 const days=Array.from($('days').children)
 const centers=days.map(day=>{const r=day.getBoundingClientRect();return r.left+r.width/2})
 let day=selected
 return {
  update(dx,e){
   const next=nearest(centers,e.clientX)
   if(Math.abs(e.clientX-centers[day])-Math.abs(e.clientX-centers[next])>5)day=next
   days.forEach((b,i)=>b.className=i===day?'on':'')
  },
  finish(){selected=day;calendar();refresh()}
 }
})
let sessionId='',saving=''
async function syncFavorites(op,series){
 const sid=sessionId
 if(!sid||saving===sid)return
 saving=sid
 try{
  const res=await fetch('/api/favorites',{method:'POST',headers:{'Content-Type':'application/json','X-Pista-Session':sid},body:JSON.stringify({op,series})})
  if(sid!==sessionId)return
  if(res.status===401||res.headers.get('X-Pista-Stale')){
   clearPersonal();state(false);openLogin()
   $('linkMessage').textContent='La sesión cambió. Vuelve a comprobar tu cuenta.'
   return
  }
  if(!res.ok){$('msg').textContent=await res.text();return}
  const items=await res.json()
  if(sid!==sessionId)return
  fav=items;list();refresh()
  if(op!=='list')$('msg').textContent=op==='add'?'Favorito guardado en tu cuenta.':'Favorito eliminado.'
 }catch{$('msg').textContent='No se pudo confirmar el cambio de favoritos.'}
 finally{if(saving===sid)saving=''}
}
function download(){
 const payload={date:iso(dates[selected]),series:snapshot(),tz:Intl.DateTimeFormat().resolvedOptions().timeZone}
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'}))
 a.download='pista-'+payload.date+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}

if(typeof matchMedia==='function')$('library').open=matchMedia('(min-width:761px)').matches
calendar();list();load(options()[0]);start()
