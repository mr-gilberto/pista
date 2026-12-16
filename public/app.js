
const $=id=>document.getElementById(id), races=['5K','10K','21K','Maratón','★ Mías'], presets=[
[[10,'m',400,60],[6,'m',800,90],[12,'s',60,60],[8,'v',1,75],[5,'m',1000,120]],
[[6,'m',1000,90],[8,'m',800,90],[5,'s',300,120],[6,'v',2,90],[4,'m',1600,120]],
[[4,'m',2000,120],[3,'m',3000,180],[5,'s',480,120],[6,'v',4,90],[3,'s',720,180]],
[[3,'m',5000,240],[4,'m',3000,180],[3,'s',1200,240],[5,'v',5,120],[2,'m',8000,300]]]
let fav=[],tab=0,selected=0,busy=false,online=false
try{fav=JSON.parse(localStorage.pista||'[]')}catch{}
const clock=x=>Math.floor(x/60)+':'+String(x%60).padStart(2,'0'), read=(x,u)=>u==='s'?(/^\d{1,3}:[0-5]\d$/.test(x)?60*Number(x.split(':')[0])+Number(x.slice(-2)):NaN):Number(x)
const val=(x,u)=>u==='s'?clock(x):u==='l'?'LAP':u==='v'?x+(x===1?' vuelta':' vueltas'):x+' m'
const name=p=>p.n+' × '+val(p.w,p.u), key=p=>JSON.stringify(p)
const day=new Date(), dates=Array.from({length:7},(_,i)=>new Date(day.getFullYear(),day.getMonth(),day.getDate()+i,12)), fmt=(d,o)=>d.toLocaleDateString('es-MX',o),iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
function calendar(){
$('days').replaceChildren()
dates.forEach((d,i)=>{let b=document.createElement('button');b.innerHTML=(i?fmt(d,{weekday:'short'}):'Hoy')+'<b>'+d.getDate()+'</b>';b.className=i===selected?'on':'';b.onclick=()=>{selected=i;calendar();refresh()};$('days').append(b)})
$('date').textContent=fmt(dates[selected],{month:'long',year:'numeric'})
}
function options(){return tab===4?fav:presets[tab].map(([n,u,w,a])=>({n,u,w,r:'s',a,t:400,h:10,c:5,kind:'recovery',z:0}))}
function list(){
$('tabs').replaceChildren();races.forEach((x,i)=>{let b=document.createElement('button');b.textContent=x;b.className=tab===i?'on':'';b.onclick=()=>{tab=i;list();if(options().length)load(options()[0]);else refresh()};$('tabs').append(b)})
$('list').replaceChildren();$('list').scrollLeft=0
if(!options().length)$('list').textContent='Pulsa ☆ en tu serie para guardarla aquí.'
options().forEach(p=>{let b=document.createElement('button');b.className='pick';b.dataset.k=key(p);b.innerHTML='<span class=spark>'+'<i></i>'.repeat(Math.min(15,p.n*2-1))+'</span><span><b></b><small></small></span><span>›</span>';b.querySelector('b').textContent=name(p);b.querySelector('small').textContent=p.r==='x'||p.n===1?'Sin pausa':val(p.a,p.r)+(p.kind==='rest'?' de descanso':' de trote');if(p.pace)b.querySelector('small').textContent+=' · '+clock(p.pace)+'/km';b.onclick=()=>load(p);$('list').append(b)})}
let mode='free',connected=false
function load(p){order=Array.isArray(p.order)?p.order.slice():[];$('last').checked=p.last===true;mode=p.pace?'speed':p.z?'heart':'free';$('pace').value=p.pace||300;$('margin').value=p.margin||10
for(let k of ['n','u','w','r','a','t','h','c','kind','z'])$(k).value=((k==='w'&&p.u==='s')||(k==='a'&&p.r==='s'))?clock(p[k]):p[k];$('z').value=p.z||3;refresh()}
function get(){let p={};for(let k of ['n','u','w','r','a','t','h','c','kind','z'])p[k]=['u','r','kind'].includes(k)?$(k).value:Number($(k).value)
p.w=p.u==='l'?0:read($('w').value,p.u);p.a=['x','l'].includes(p.r)||p.n===1?0:read($('a').value,p.r);if(p.u!=='v')p.t=400
if(mode!=='heart')p.z=0
if(mode==='speed'){p.pace=+$('pace').value;p.margin=+$('margin').value}
if($('last').checked&&p.r!=='x'&&p.n>1)p.last=true
const ids=canonical(p)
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
document.querySelectorAll('.pick').forEach(b=>b.classList.toggle('on',b.dataset.k===key(p)))
$('send').disabled=!ok||busy;$('send').textContent=(online?(connected?'Programar en Intervals.icu':'Vincular Intervals.icu'):'Descargar JSON')+' · '+fmt(dates[selected],{day:'numeric',month:'short'})
}
$('editor').oninput=e=>{if(e.target.id==='rep')$('n').value=$('rep').value;if(e.target.id==='u')$('w').value=({m:400,v:1,s:'2:00',l:0})[$('u').value];if(e.target.id==='r')$('a').value=$('r').value==='s'?'1:00':200;refresh()}
$('minus').onclick=()=>{$('n').stepDown();refresh()};$('plus').onclick=()=>{$('n').stepUp();refresh()}
$('manual').onclick=()=>{load({n:1,u:'m',w:400,r:'s',a:60,t:400,h:0,c:0,kind:'recovery',z:0});$('n').focus()}
$('star').onclick=()=>{let p=get();fav=fav.some(x=>key(x)===key(p))?fav.filter(x=>key(x)!==key(p)):[p,...fav];list();refresh();try{localStorage.pista=JSON.stringify(fav)}catch{$('msg').textContent='Favoritos disponibles solo en esta pestaña.'}}
$('editor').onsubmit=async e=>{e.preventDefault();if(busy)return;if(online&&!connected){openLogin();return}let payload={date:iso(dates[selected]),series:get(),tz:Intl.DateTimeFormat().resolvedOptions().timeZone}
if(!online){let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(payload)],{type:'application/json'}));a.download='pista-'+payload.date+'.json';a.click();$('msg').textContent='Sesión descargada. Sin envío a Garmin.';return}
busy=true;refresh();$('msg').textContent='Programando…'
try{let res=await fetch('/api/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(res.status===401)state(false);$('msg').textContent=payload.date+' · '+await res.text()}catch{$('msg').textContent='Conexión interrumpida. Revisa Intervals.icu antes de repetir.'}finally{busy=false;let note=$('msg').textContent;refresh();$('msg').textContent=note}}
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
 let min=Math.round($('mins').scrollTop/48),v=min*60+Math.round($('secs').scrollTop/48)
 if(editing==='pace'&&(v<90||v>1200)){$('what').textContent='Elige entre 1:30 y 20:00 min/km';return}
 if(['w','a'].includes(editing)&&!v){$('what').textContent='Elige al menos un segundo';return}
 $(editing).value=editing==='pace'?v:['h','c'].includes(editing)?min:clock(v)
 $('timer').close();refresh()
}
function state(ok){
 connected=ok;$('status').textContent=ok?'Desconectar':online?'Conectar':'Modo de prueba'
 $('export').hidden=!online;refresh()
}
function openLogin(){
 $('enter').hidden=!online
 $('info').textContent=online?'Autoriza tu calendario en Intervals.icu. Para recibir las sesiones en Garmin, vincula Garmin Connect allí y activa «Upload planned workouts».':'Puedes configurar y descargar sesiones. El envío se habilitará cuando el administrador configure Intervals.icu en Cloudflare.'
 $('auth').showModal()
}
$('closeLogin').onclick=()=>$('auth').close()
$('enter').onclick=()=>{
 try{if(!$('send').disabled)sessionStorage.setItem('draft',JSON.stringify({series:get(),date:iso(dates[selected]),tab}))}catch{}
 location.assign('/api/login')
}
$('status').onclick=async()=>{
 if(!connected)return openLogin()
 try{const res=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(res.ok)state(false);else throw Error()}catch{$('msg').textContent='No se confirmó la desconexión.'}
}
$('export').onclick=()=>{if($('send').disabled)return;online=false;$('editor').requestSubmit();online=true}
async function start(){
 let auth=new URLSearchParams(location.search).get('auth')
 if(auth){
  try{
   const draft=JSON.parse(sessionStorage.getItem('draft'));sessionStorage.removeItem('draft')
   const i=dates.findIndex(d=>iso(d)===draft.date)
   if(i>=0){selected=i;tab=draft.tab;calendar();list();load(draft.series)}
  }catch{}
  history.replaceState({},'','/')
 }
 let result='demo'
 if(location.protocol!=='file:')try{result=await (await fetch('/api/status')).text()}catch{}
 online=['ok','off'].includes(result);state(result==='ok')
 if(auth)$('msg').textContent=connected?'Cuenta vinculada. Revisa el día y pulsa Programar.':'No se pudo vincular el calendario. Comprueba los permisos.'
}
$('importer').onchange=async e=>{
try{
 const data=JSON.parse(await e.target.files[0].text()),p=data.series

 if(!p||!['m','s','v','l'].includes(p.u)||!['m','s','l','x'].includes(p.r)||!['recovery','rest'].includes(p.kind)||!['w','a','n','z','t','h','c'].every(k=>Number.isInteger(p[k])))throw Error()
 const i=dates.findIndex(d=>iso(d)===data.date)
 if(i<0)throw Error()
 if(p.pace!==undefined&&(!Number.isInteger(p.pace)||p.pace<90||p.pace>1200||![5,10,15,30].includes(p.margin)))throw Error()
 selected=i;calendar();load(Object.fromEntries(['n','u','w','r','a','t','h','c','kind','z','pace','margin','last','order'].map(k=>[k,p[k]])))
}catch{$('msg').textContent='Selecciona un archivo de Pista con fecha dentro de los próximos siete días.'}
e.target.value=''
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
 let gesture=null
 el.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return
  el.setPointerCapture(e.pointerId)
  gesture={start:e.clientX,v:get()[k],moved:false}
 }
 el.onpointermove=e=>{
  if(!gesture||!e.isPrimary)return
  let delta=Math.round((e.clientX-gesture.start)/10)
  if(delta||gesture.moved){gesture.moved=true;adjust(k,gesture.v,delta)}
 }
 el.onpointercancel=()=>{if(gesture)adjust(k,gesture.v,0);gesture=null}
 el.onpointerup=()=>{el.dataset.drag=gesture?.moved?'1':'0';gesture=null}
 el.onclick=e=>{
  if(el.dataset.drag==='1'&&e.detail){el.dataset.drag='0';return}
  if($(k).readOnly)timer(k);else{$(k).focus();$(k).select()}
 }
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
  let start=null,to=i
  handle.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0)return
   handle.setPointerCapture(e.pointerId);start=e.clientY+box.scrollTop;row.classList.add('active')
  }
  handle.onpointermove=e=>{
   if(start===null)return
   const rect=box.getBoundingClientRect()
   if(e.clientY<rect.top+26)box.scrollTop-=12
   if(e.clientY>rect.bottom-26)box.scrollTop+=12
   const dy=e.clientY+box.scrollTop-start
   row.style.transform='translateY('+dy+'px)'
   box.children[to].classList.remove('over')
   to=Math.max(0,Math.min(ids.length-1,i+Math.round(dy/row.offsetHeight)))
   box.children[to].classList.add('over')
  }
  handle.onpointerup=()=>{if(start===null)return;start=null;if(to===i)refresh();else moveSegment(ids,i,to)}
  handle.onpointercancel=()=>{start=null;refresh()}
 })
 box.scrollTop=prev
}
$('resetOrder').onclick=()=>{order=[];refresh()}
$('last').onchange=refresh
const graph=$('bars')
graph.style.cursor='grab'
graph.title='Arrastra una barra para mover el segmento'
let moving=null
function nearest(x){
 let best=-1,distance=Infinity
 Array.from(graph.children).forEach((b,i)=>{
  const rect=b.getBoundingClientRect(),d=Math.abs(x-rect.left-rect.width/2)
  if(d<distance){best=i;distance=d}
 })
 return best
}
graph.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0||!graph.children.length)return
 const p=get(),ids=p.order||canonical(p),from=nearest(e.clientX)
 graph.setPointerCapture(e.pointerId)
 moving={ids,from,to:from,x:e.clientX}
 graph.children[from].style.background='#ff854f'
}
graph.onpointermove=e=>{
 if(!moving||!e.isPrimary)return
 const m=moving
 graph.children[m.to].style.outline=''
 m.to=nearest(e.clientX)
 graph.children[m.to].style.outline='2px solid white'
 graph.children[m.from].style.transform='translateX('+(e.clientX-m.x)+'px)'
}
graph.onpointerup=()=>{
 if(!moving)return
 const {ids,from,to}=moving
 moving=null
 if(from!==to)order=relocate(ids,from,to)
 refresh()
}
graph.onpointercancel=()=>{moving=null;refresh()}


calendar();list();load(options()[0]);start()
