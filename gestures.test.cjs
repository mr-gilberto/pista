// Exercise the actual editor handlers without requiring a browser or network.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const source=require('node:fs').readFileSync(__dirname+'/public/app.js','utf8')
function editor(runtime={}){
 const nodes={}
 function element(){
  return {
   style:{},dataset:{},isConnected:true,scrollTop:0,children:[],
   addEventListener(){},setPointerCapture(){},classList:{add(){},remove(){},toggle(){}},
   append(...items){
    for(const child of items){
     if(typeof child==='object')child.index=this.children.length
     this.children.push(child)
    }
   },
   getBoundingClientRect(){
    const i=this.index||0,top=100+i*65
    return {top,bottom:top+(this.id?300:60),height:60,left:i*40,width:40}
   },
   get firstChild(){return this.children[0]||{}},
   get lastChild(){return this.children.at(-1)||{}},
   replaceChildren(){this.children=[]},querySelector(){return element()},
   checkValidity(){return true},setAttribute(){},focus(){},select(){},scrollIntoView(){},showModal(){},close(){}
  }
 }
 const get=id=>nodes[id]??=nodes.rails?.children.find(x=>x.id===id)??Object.assign(element(),{id})
 const document={getElementById:get,createElement:element,createTextNode:String,querySelectorAll:()=>[]}
 const context=vm.createContext({document,location:{protocol:'file:'},localStorage:{},URLSearchParams,
  innerHeight:800,requestAnimationFrame:()=>1,cancelAnimationFrame(){},...runtime})
 vm.runInContext(source,context)
 const read=expr=>vm.runInContext(expr,context)
 const row=(i,j)=>get('blockRows').children[i].children[j]
 return {read,row,get,block:i=>read('snapshot()').blocks[i]}
}
function drag(el,dx,dy=0,end='onpointerup',x=20){
 const e={clientX:x,clientY:130,isPrimary:true,button:0,pointerId:1,target:el}
 el.onpointerdown(e)
 el.onpointermove({...e,clientX:x+dx,clientY:130+dy})
 // Stale coordinates on release, followed by loss of capture.
 el[end](e)
 el.onlostpointercapture(e)
}
test('independent fields retain the last preview after release or interruption',()=>{
 const {row,block}=editor()
 drag(row(0,1),36)
 drag(row(1,2),41)
 drag(row(1,3),-31,0,'onpointercancel')
 drag(row(1,4),-31,0,'onlostpointercapture')
 assert.equal(block(0).n,4)
 assert.equal(block(1).w,1800)
 assert.equal(block(1).a,105)
 assert.equal(block(1).gap,105)
 drag(row(1,2),50,0,'onpointercancel')
 assert.equal(block(1).w,2050)
 drag(row(0,1),10,70)
 assert.equal(block(0).n,4)
})
test('reorder captures short intentional moves, jitter and interrupted drops',()=>{
 const {row,block}=editor()
 drag(row(0,0),0,5)
 assert.equal(block(0).w,2000)
 drag(row(0,0),0,27,'onpointercancel')
 assert.equal(block(1).w,2000)
 drag(row(1,0),0,66,'onlostpointercapture')
 assert.equal(block(2).w,2000)
})
test('segment order survives a change of repetitions and switching blocks',()=>{
 const {get,row,block,read}=editor()
 drag(get('sequence').children[0].firstChild,0,40)
 assert.equal(block(0).order[0],'a0')
 drag(row(0,1),18)
 assert.equal(block(0).order[0],'a0')
 read('change(()=>{active=1});change(()=>{active=0})')
 assert.equal(block(0).order[0],'a0')
})
test('graph uses fixed centers, even if the dragged bar overlaps a neighbor',()=>{
 const {get,block}=editor()
 const bars=get('bars')
 bars.replaceChildren()
 for(let i=0;i<3;i++)bars.append(get('bar'+i))
 drag(bars,43,0,'onpointercancel')
 assert.equal(block(0).order[0],'a0')
})
test('day under finger, warmup, pace, timed work, rest and wheels',()=>{
 const {get,read,block,row}=editor()
 drag(get('days'),80,0,'onpointerup',100)
 assert.equal(read('selected'),4)
 drag(get('warmUp'),20)
 assert.equal(read('snapshot().h'),12)
 get('speed').onclick()
 drag(get('paceRead'),21,0,'onlostpointercapture')
 assert.equal(block(0).pace,304)
 read('load(timed)')
 drag(row(1,2),41)
 assert.equal(block(1).w,140)
 read('load(desc)')
 drag(get('raila'),18)
 assert.equal(block(0).a,160)
 row(0,4).onclick()
 get('mins').scrollTop=144
 get('secs').scrollTop=0
 get('apply').onclick()
 assert.equal(block(0).gap,180)
})
test('all templates serialize into valid workouts',async()=>{
 const {event}=await import('./worker.mjs')
 const {read}=editor()
 const date='2026-12-15'
 for(const mixed of [true,false])for(let i=0;i<4;i++){
  const templates=read('mixed='+mixed+';tab='+i+';options()')
  for(let j=0;j<templates.length;j++){
   const series=read('load(options()['+j+']);snapshot()')
   assert.match(event({date,series,tz:'UTC'},new Date(date)).description,/Run/)
  }
 }
})
test('reversing deliberately works and small drift near a step does not undo it',()=>{
 const {row,block}=editor()
 const el=row(0,1)
 const e={clientX:100,clientY:120,isPrimary:true,button:0,pointerId:3,target:el}
 el.onpointerdown(e)
 for(const x of [108,105,104])el.onpointermove({...e,clientX:x})
 el.onpointerup({...e,clientX:103})
 assert.equal(block(0).n,3)
 const next=row(0,1)
 next.onpointerdown(e)
 for(const x of [124,115,100])next.onpointermove({...e,clientX:x})
 next.onpointerup(e)
 assert.equal(block(0).n,3)
})
test('insert mixed block with separate transition and internal rest, cancel without changes',()=>{
 const {get,read,block}=editor()
 const pick=(id,index)=>get(id).children[index].onclick()
 const before=JSON.stringify(read('snapshot()'))
 get('addBlock').onclick()
 pick('unitTabs',1);pick('gapChoices',0)
 get('cancelBlock').onclick()
 assert.equal(JSON.stringify(read('snapshot()')),before)
 get('addBlock').onclick()
 pick('unitTabs',1);pick('repeatChoices',1);pick('workChoices',3)
 pick('restChoices',2);pick('where',0);pick('gapChoices',0)
 get('insertBlock').onclick()
 assert.equal(block(0).gap,0)
 assert.equal(block(1).n,3)
 assert.equal(block(1).w,90)
 assert.equal(block(1).u,'s')
 assert.equal(block(1).a,60)
 assert.equal(block(2).w,1600)
 assert.equal(read('active'),1)
})
test('connection choices hide unavailable accounts in preview and correct provider in production',()=>{
 const {get,read}=editor()
 get('status').onclick()
 assert.equal(get('linkGarmin').hidden,true)
 assert.equal(get('linkIntervals').hidden,true)
 assert.equal(get('googleCard').hidden,true)
 read("hasWorker=online=true;available=['garmin','intervals'];openLogin()")
 assert.equal(get('linkGarmin').textContent,'Vincular Garmin')
 assert.equal(get('linkIntervals').textContent,'Vincular Intervals.icu')
})
test('browsing distance and type leaves the workout intact, undo keeps selected day',()=>{
 const {row,get,read}=editor()
 drag(row(0,2),36)
 const prior=JSON.stringify(read('snapshot()'))
 get('tabs').children[1].onclick()
 get('uniform').onclick()
 assert.equal(JSON.stringify(read('snapshot()')),prior)
 get('list').firstChild.onclick()
 assert.equal(read('snapshot().n'),6)
 get('days').children[3].onclick()
 get('undo').onclick()
 assert.equal(JSON.stringify(read('snapshot()')),prior)
 assert.equal(read('selected'),3)
 get('removeBlock').onclick()
 assert.equal(read('blocks.length'),2)
 get('undo').onclick()
 assert.equal(JSON.stringify(read('snapshot()')),prior)
})
test('editing a numeric field in the sheet is reversible and validates typed values',()=>{
 const {row,get,block}=editor()
 row(1,2).onclick()
 get('workValue').value=1750;get('workValue').oninput()
 get('cancelBlock').onclick()
 assert.equal(block(1).w,1600)
 row(1,1).onclick()
 get('repValue').value=41;get('repValue').oninput()
 assert.equal(get('insertBlock').disabled,true)
 get('repValue').value=5;get('workValue').value=1550
 get('insertBlock').onclick()
 assert.equal(block(1).n,5);assert.equal(block(1).w,1550)
 get('undo').onclick()
 assert.equal(block(1).n,2);assert.equal(block(1).w,1600)
})
test('middle insertion keeps the previous outgoing transition; starting from scratch can be cancelled',()=>{
 const {get,read,block}=editor()
 get('manual').onclick();get('cancelBlock').onclick()
 assert.equal(read('blocks.length'),3)
 get('addBlock').onclick()
 get('where').children[0].onclick()
 get('gapChoices').children[0].onclick()
 get('insertBlock').onclick()
 assert.equal(block(0).gap,0)
 assert.equal(block(1).gap,150)
 get('undo').onclick()
 assert.equal(read('blocks.length'),3)
 assert.equal(block(0).gap,150)
})
test('settings and account share a tab without changing the workout',()=>{
 const {get,read,row}=editor()
 drag(row(1,2),30)
 const draft=JSON.stringify(read('snapshot()'))
 get('status').onclick()
 assert.equal(get('planner').hidden,true)
 assert.equal(get('accountView').hidden,false)
 assert.doesNotMatch(source,/adminLink/)
 get('closeLogin').onclick()
 assert.equal(get('planner').hidden,false)
 assert.equal(JSON.stringify(read('snapshot()')),draft)
})
test('a session change clears private workouts, receipts, history and favorites',()=>{
 const {get,read,row}=editor()
 drag(row(1,2),30)
 read("connected=true;sessionId='previous';provider='garmin';fav=[snapshot()];$('receipt').textContent='Private';clearPersonal();state(false)")
 assert.equal(read('fav.length'),0)
 assert.equal(get('receipt').textContent,'')
 assert.equal(get('undo').disabled,true)
 assert.equal(read('snapshot().blocks[1].w'),1600)
 assert.equal(read('sessionId'),'')
})
test('production opens account settings only on demand, redirects in place and restores the draft after OAuth',async()=>{
 const store=new Map(),paths=[]
 const sessionStorage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)}
 const location={protocol:'https:',hostname:'example.org',origin:'https://example.org',pathname:'/',hash:'',search:'',assign:url=>paths.push(url)}
 const history={pushState(){},replaceState(){}}
 let sid=''
 const fetch=async path=>{
  assert.equal(path,'/api/status')
  return new Response(sid?'ok':'off',{headers:{'X-Pista-Providers':'intervals','X-Pista-Session':sid,'X-Pista-Provider':sid?'intervals':'','X-Pista-Config':'session,intervals'}})
 }
 const runtime={sessionStorage,location,history,fetch}
 const start=editor(runtime)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(start.get('planner').hidden,false)
 drag(start.row(0,1),36)
 start.get('status').onclick()
 assert.equal(start.get('linkIntervals').hidden,false)
 start.get('linkIntervals').onclick()
 assert.deepEqual(paths,['/api/login'])
 sid='connected-on-return';location.search='?auth=ok'
 const back=editor(runtime)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(back.get('planner').hidden,true)
 assert.equal(back.get('bridgeSteps').hidden,false)
 back.get('returnEditor').onclick()
 assert.equal(back.get('planner').hidden,false)
 assert.equal(back.read('snapshot().blocks[0].n'),4)
 assert.match(back.get('send').textContent,/Programar en Intervals/)
 assert.equal(store.has('draft'),false)
 sid='different-account'
 await back.read('checkSession(true)')
 assert.equal(back.read('snapshot().blocks[0].n'),2)
 assert.equal(back.get('undo').disabled,true)
 assert.equal(paths.length,1)
})
test('remembered Google identity can save favorites and cannot send without a destination',async()=>{
 const paths=[]
 const location={protocol:'https:',hostname:'pista.example',origin:'https://pista.example',pathname:'/',hash:'',search:''}
 const fetch=async path=>{
  paths.push(path)
  if(path==='/api/favorites')return Response.json([])
  return new Response('ok',{headers:{'X-Pista-Session':'google-session','X-Pista-Identity':'google','X-Pista-Provider':'google','X-Pista-Config':'google,db','X-Pista-Providers':'garmin'}})
 }
 const {get,read}=editor({location,fetch})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(read('googleUser'),true)
 assert.equal(read('connected'),false)
 assert.equal(get('send').textContent,'Conectar reloj')
 await get('star').onclick()
 await get('editor').onsubmit({preventDefault(){}})
 assert.equal(get('linkGarmin').hidden,false)
 assert.equal(get('manageAccount').hidden,false)
 assert.equal(get('revokeOptions').hidden,true)
 assert.deepEqual(paths,['/api/status','/api/favorites','/api/favorites'])
})
test('Google login distinguishes a Pista outage from a missing session and allows retry',async()=>{
 const {get,read}=editor({location:{protocol:'https:',hostname:'pista.example'},fetch:async()=>new Response('off',{headers:{'X-Pista-Config':'google,firebase'}})})
 await new Promise(r=>setImmediate(r))
 const firebase=read('firebaseModule={}')
 firebase.login=async()=>{throw Object.assign(Error(),{code:'pista/unavailable'})}
 await get('firebaseLogin').onclick()
 assert.match(get('googleNotice').textContent,/Pista no pudo/)
 assert.equal(get('firebaseLogin').disabled,false)
 firebase.login=async()=>{}
 await get('firebaseLogin').onclick()
 assert.match(get('googleNotice').textContent,/cookies de Pista/)
 assert.equal(get('firebaseLogin').disabled,false)
})
test('Firebase signs in first, shows destinations and preserves draft',async()=>{
 let logged=false
 const {get,read,row}=editor({location:{protocol:'https:',hostname:'pista.example',hash:'',search:''},fetch:async()=>new Response(logged?'ok':'off',{headers:{'X-Pista-Config':'google,firebase','X-Pista-Identity':logged?'google':'','X-Pista-Provider':logged?'google':'','X-Pista-Session':logged?'test':''}})})
 await new Promise(r=>setImmediate(r))
 assert.equal(get('planner').hidden,true)
 assert.equal(get('destinations').hidden,true)
 assert.equal(get('connectionsTitle').textContent,'Inicia sesión')
 get('closeLogin').onclick()
 drag(row(0,1),36)
 const draft=JSON.stringify(read('snapshot()'))
 read('firebaseModule={}').login=async remember=>{assert.equal(remember,true);logged=true}
 get('status').onclick()
 assert.equal(get('firebaseLogin').hidden,false)
 get('remember').checked=true
 await get('firebaseLogin').onclick()
 assert.ok(logged)
 assert.equal(get('planner').hidden,true)
 assert.equal(get('connectionsTitle').textContent,'Conecta tu reloj')
 assert.equal(get('googleCard').hidden,true)
 assert.equal(get('destinations').hidden,false)
 assert.equal(get('linkGarmin').hidden,true)
 assert.equal(get('noDest').hidden,false)
 get('returnEditor').onclick()
 assert.equal(get('planner').hidden,false)
 assert.equal(JSON.stringify(read('snapshot()')),draft)
 assert.equal(read('googleUser'),true)
})

test('A signed-in runner can enter private app credentials in Pista without putting them in a draft or URL',async()=>{
 let saved=false
 const store=new Map(),paths=[]
 const location={protocol:'https:',origin:'https://pista.example',hostname:'pista.example',hash:'#conexiones',pathname:'/',assign:path=>paths.push(path)}
 const sessionStorage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)}
 const fetch=async(path,options)=>{
  if(path==='/api/favorites')return Response.json([])
  if(path==='/api/connection'){
   assert.equal(options.headers['X-Pista-Session'],'before')
   assert.deepEqual(JSON.parse(options.body),{provider:'intervals',action:'save',clientId:'client',clientSecret:'sample-secret'})
   saved=true
   return new Response('ok')
  }
  return new Response('ok',{headers:{'X-Pista-Config':'google,db,session,firebase','X-Pista-Session':saved?'after':'before','X-Pista-Provider':'google','X-Pista-Identity':'google','X-Pista-Providers':saved?'intervals':'','X-Pista-Custom':saved?'intervals':''}})
 }
 const {get}=editor({fetch,sessionStorage,location})
 await new Promise(r=>setImmediate(r))
 assert.equal(get('noDest').hidden,true)
 assert.equal(get('linkGarmin').textContent,'Configurar Garmin')
 get('linkGarmin').onclick()
 assert.equal(get('returnUri').textContent,location.origin+'/api/garmin/callback')
 get('clientSecret').value='temporary'
 get('cancelKeys').onclick()
 assert.equal(get('clientSecret').value,'')
 get('linkIntervals').onclick()
 assert.equal(get('returnUri').textContent,location.origin+'/api/callback')
 get('clientId').value='client'
 get('clientSecret').value='sample-secret'
 await get('connectionForm').onsubmit({preventDefault(){}})
 assert.equal(saved,true)
 assert.equal(get('clientSecret').value,'')
 assert.equal(get('intervalsKeys').hidden,false)
 assert.deepEqual(paths,['/api/login'])
 assert.doesNotMatch(store.get('draft'),/sample-secret/)
})

test('Setup links follow the selected provider and copying uses only its own callback',async()=>{
 const copied=[]
 const location={protocol:'https:',origin:'https://pista.example',hostname:'pista.example',hash:'#conexiones',pathname:'/'}
 const navigator={clipboard:{writeText:async value=>copied.push(value)}}
 const fetch=async path=>path==='/api/favorites'?Response.json([]):new Response('ok',{headers:{'X-Pista-Config':'google,db,session','X-Pista-Session':'test','X-Pista-Provider':'google','X-Pista-Identity':'google'}})
 const {get,read}=editor({fetch,location,navigator})
 await new Promise(r=>setImmediate(r))
 const original=JSON.stringify(read('snapshot()'))
 get('linkGarmin').onclick()
 assert.equal(get('appSetup').open,false)
 assert.equal(get('personalGarmin').hidden,false)
 assert.match(get('clientIdHelp').textContent,/aplicación/)
 get('appSetup').open=true
 assert.equal(get('registerApp').href,'https://www.garmin.com/en-US/forms/StarterGarminConnectDeveloperAccess/')
 assert.equal(get('manageApp').href,'https://developerportal.garmin.com/')
 assert.equal(get('viaIntervals').hidden,false)
 assert.equal(get('returnUri').hidden,true)
 await get('copyUri').onclick()
 assert.deepEqual(copied,[location.origin+'/api/garmin/callback'])
 assert.equal(get('returnUri').hidden,false)
 get('useIntervals').onclick()
 assert.equal(get('appSetup').open,true)
 assert.equal(get('personalGarmin').hidden,true)
 assert.equal(get('registerApp').href,'https://intervals.icu/oauth/apply')
 assert.equal(get('manageApp').href,'https://intervals.icu/settings/apps')
 assert.equal(get('viaIntervals').hidden,true)
 assert.equal(get('returnUri').hidden,true)
 navigator.clipboard=undefined
 await get('copyUri').onclick()
 assert.equal(get('returnUri').hidden,false)
 assert.equal(get('returnUri').textContent,location.origin+'/api/callback')
 assert.match(get('copyUri').textContent,/Selecciona/)
 assert.equal(JSON.stringify(read('snapshot()')),original)
})
test('Calendar links use the chosen provider and the Monday of the scheduled local week',()=>{
 const {read}=editor()
 assert.equal(read("calendarUrl('garmin','2027-01-03')"),'https://connect.garmin.com/app/calendar')
 assert.equal(read("calendarUrl('intervals','2027-01-03')"),'https://intervals.icu/?w=2026-12-28')
 assert.equal(read("calendarUrl('intervals','2027-01-04')"),'https://intervals.icu/?w=2027-01-04')
})

test('Garmin personal uses MFA without developer keys, clears inputs and preserves the workout',async()=>{
 const location={protocol:'https:',origin:'https://pista.example',hostname:'pista.example',hash:'#conexiones',pathname:'/'}
 let linked=false
 const fetch=async(path,opts)=>{
  if(path==='/api/favorites')return Response.json([])
  if(path==='/api/native'){
   const input=JSON.parse(opts.body)
   if(!input.code){
    assert.deepEqual(input,{email:'test@example.org',password:'test-password'})
    return new Response('sealed',{status:202})
   }
   assert.deepEqual(input,{challenge:'sealed',code:'000123'})
   linked=true
   return new Response('ok')
  }
  return new Response('ok',{headers:{'X-Pista-Config':'google,db,session','X-Pista-Session':linked?'new':'initial',
   'X-Pista-Identity':'google','X-Pista-Providers':'native','X-Pista-Linked':linked?'native':'','X-Pista-Provider':linked?'native':'google'}})
 }
 const {get,read}=editor({fetch,location})
 await new Promise(r=>setImmediate(r))
 const draft=JSON.stringify(read('snapshot()'))
 assert.equal(get('nativeCard').hidden,false)
 get('linkNative').onclick()
 assert.equal(get('connectionForm').hidden,true)
 get('nativeEmail').value='test@example.org'
 get('nativePassword').value='test-password'
 const submit=()=>get('nativeForm').onsubmit({preventDefault(){}})
 await submit()
 assert.equal(get('nativePassword').value,'')
 assert.equal(get('nativeCredentials').hidden,true)
 assert.equal(get('nativeCode').disabled,false)
 get('nativeCode').value='000123'
 await submit()
 assert.equal(get('nativeCode').value,'')
 assert.equal(read('nativeChallenge'),'')
 assert.equal(get('nativeCalendar').href,'https://connect.garmin.com/app/calendar')
 assert.match(get('send').textContent,/Programar en Garmin/)
 assert.equal(JSON.stringify(read('snapshot()')),draft)
})

test('pending Garmin sessions recheck on load and on tap without re-sending',async()=>{
 const location={protocol:'https:',origin:'https://pista.example',hostname:'pista.example',hash:'',pathname:'/'}
 const requests=[]
 const fetch=async(path,opts)=>{
  if(path==='/api/favorites')return Response.json([])
  if(path==='/api/status')return new Response('ok',{headers:{'X-Pista-Config':'google,db,session','X-Pista-Identity':'google',
   'X-Pista-Session':'current','X-Pista-Provider':'native','X-Pista-Providers':'native','X-Pista-Linked':'native'}})
  requests.push({path,payload:JSON.parse(opts.body)})
  return requests.length===1?new Response('Pendiente',{status:202}):new Response('Confirmado en el calendario')
 }
 const {get}=editor({fetch,location})
 await new Promise(r=>setImmediate(r))
 assert.match(get('send').textContent,/Comprobar en Garmin/)
 get('days').children[1].onclick()
 assert.match(get('send').textContent,/Programar en Garmin/)
 get('days').children[0].onclick()
 await get('editor').onsubmit({preventDefault(){}})
 assert.deepEqual(requests.map(r=>r.path),['/api/native/check','/api/native/check'])
 assert.deepEqual(requests[0].payload,requests[1].payload)
 assert.match(get('receipt').textContent,/Confirmado en el calendario/)
})

test('removal confirmation belongs to the displayed workout and date and cancel sends nothing',async()=>{
 const location={protocol:'https:',origin:'https://pista.example',hostname:'pista.example',hash:'',pathname:'/'}
 const requests=[]
 const fetch=async(path,opts)=>{
  if(path==='/api/favorites')return Response.json([])
  if(path==='/api/status')return new Response('ok',{headers:{'X-Pista-Config':'google,db,session','X-Pista-Identity':'google',
   'X-Pista-Session':'current','X-Pista-Provider':'native','X-Pista-Providers':'native','X-Pista-Linked':'native'}})
  requests.push({path,payload:JSON.parse(opts.body)})
  return new Response(path.endsWith('check')?'Ya se confirmó el envío':'Entreno quitado')
 }
 const {get}=editor({fetch,location})
 await new Promise(r=>setImmediate(r))
 assert.equal(get('removeScheduled').hidden,false)
 assert.equal(get('send').hidden,true)
 get('removeScheduled').onclick()
 assert.match(get('removalName').textContent,/2000.*1600.*1200/)
 get('cancelRemoval').onclick()
 assert.equal(requests.length,1)
 get('removeScheduled').onclick()
 get('days').children[1].onclick()
 assert.equal(get('removeScheduled').hidden,true)
 await get('confirmRemoval').onclick()
 assert.equal(requests.length,1)
 get('days').children[0].onclick()
 get('removeScheduled').onclick()
 await get('confirmRemoval').onclick()
 assert.equal(get('removeScheduled').hidden,true)
 assert.equal(get('send').hidden,false)
 assert.deepEqual(requests.map(r=>r.path),['/api/native/check','/api/native/remove'])
 assert.deepEqual(requests[1].payload,{...requests[0].payload,confirm:true})
})
