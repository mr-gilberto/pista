import test from 'node:test'
import assert from 'node:assert/strict'
import worker,{event} from './worker.mjs'
const series={n:10,u:'m',w:400,t:400,r:'s',a:90,h:10,c:5,kind:'recovery',z:0,pace:300,margin:10}
const body={series,date:'2026-12-15',tz:'America/Mexico_City'}
const now=new Date('2026-12-16T02:00:00Z')
test('Pista: fecha local y siete días',()=>{
 for(let i=15;i<22;i++)assert.ok(event({...body,date:'2026-12-'+i},now))
 for(let i of [14,22])assert.throws(()=>event({...body,date:'2026-12-'+i},now))
})
test('Diez esfuerzos, nueve descansos, ritmo y enfriamiento',()=>{
 const lines=event(body,now).description.split('\n')
 assert.equal(lines.filter(l=>l==='- Run 400mtr 5:10-4:50/km Pace').length,10)
 assert.equal(lines.filter(l=>l==='- Recovery 90s').length,9)
 assert.equal(lines.at(-1),'- Cooldown 5m')
 assert.match(lines.at(-2),/Run/)
})
test('Vueltas, LAP, zonas y límites',()=>{
 const make=extra=>event({...body,series:{...series,...extra}},now).description
 assert.match(make({u:'v',w:2,t:400}),/800mtr/)
 assert.match(make({u:'l',pace:undefined,z:3}),/Press lap Run 1m Z3 HR/)
 assert.doesNotMatch(make({n:1}),/Recovery/)
 assert.doesNotMatch(make({r:'x'}),/Recovery/)
 for(let bad of [{n:41},{z:1},{pace:0},{w:-1},{r:'foo'}])assert.throws(()=>make(bad))
})
test('Autorización simulada, cuenta propia, reintento y desconexión',async t=>{
 const base='https://pista.example',env={INTERVALS_CLIENT_ID:'id',INTERVALS_CLIENT_SECRET:'secret',SESSION_SECRET:'x'.repeat(32)}
 let sessionId=''
 const session={}
 const call=async(path,post,origin=base)=>{
 const headers={'X-Pista-Session':sessionId,Cookie:Object.entries(session).map(([k,v])=>k+'='+v).join('; '),Origin:origin,'Content-Type':'application/json'}
 const response=await worker.fetch(new Request(base+'/api/'+path,{headers,method:post?'POST':'GET',body:post?JSON.stringify(post):undefined}),env)
 for(const c of response.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');session[k]=v}
 return response}
 const events=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
 if(opts.method==='DELETE')return new Response(null,{status:204})
 if(url.endsWith('/token'))return Response.json({athlete:{id:'123'},scope:'CALENDAR:WRITE',access_token:'private-token'})
 assert.match(url,/athlete\/0\/events\/bulk/);assert.equal(opts.headers.Authorization,'Bearer private-token')
 events.push(JSON.parse(opts.body)[0]);return Response.json([{id:123}])
 })
 assert.equal((await call('send',body)).status,401)
 assert.equal((await call('send',body,'https://foreign.example')).status,403)
 await call('login')
 assert.equal((await call('callback?code=1&state=bad')).headers.get('Location'),'/?auth=error')
 const state=new URL((await call('login')).headers.get('Location')).searchParams.get('state')
 await call('callback?code=abc&state='+state)
 const status=await call('status');sessionId=status.headers.get('X-Pista-Session');assert.equal(await status.text(),'ok')
 assert.ok(!session['__Host-pista'].includes('private-token'))
 const current={...body,date:new Date().toISOString().slice(0,10),tz:'UTC'}
 for(let i=0;i<2;i++)assert.equal((await call('send',current)).status,200)
 assert.equal(events[0].external_id,events[1].external_id)
 await call('logout',{})
 assert.equal((await call('send',current)).status,401)
})
test('Referencia Garmin FIT Java SDK CreateRun800RepeatWorkout: 5 x 800 m Z4 y 5 recuperaciones de 200 m',()=>{
 const p={...series,n:5,w:800,a:200,r:'m',z:4,pace:undefined,last:true}
 const lines=event({...body,series:p},now).description.split('\n')
 assert.deepEqual(lines.slice(1,-1),Array(5).fill(['- Run 800mtr Z4 HR','- Recovery 200mtr']).flat())
})
test('El orden manual llega al calendario y rechaza pasos duplicados',()=>{
 const p={...series,n:2,order:['h','w0','w1','a0','c']}
 const make=()=>event({...body,series:p},now).description.split('\n')
 assert.equal(make()[3],'- Recovery 90s')
 p.order[2]='w0'
 assert.throws(make)
})
test('Tres bloques independientes, con y sin afloje',()=>{
 const blocks=[2000,1600,1200].map((w,i)=>({...series,n:2,w,a:i?120:150,gap:i?120:150,h:0,c:0,z:0,pace:undefined}))
 const run=c=>event({...body,series:{blocks,h:0,c}},now).description.split('\n')
 assert.deepEqual(run(0),['- Run 2000mtr','- Recovery 150s','- Run 2000mtr','- Recovery 150s','- Run 1600mtr','- Recovery 120s','- Run 1600mtr','- Recovery 120s','- Run 1200mtr','- Recovery 120s','- Run 1200mtr'])
 assert.equal(run(8).at(-1),'- Cooldown 8m')
 blocks[1].gap=0
 assert.equal(run(0).length,10)
 blocks[2].w=12000
 assert.equal(run(0).at(-1),'- Run 12000mtr')
})
test('Aislamiento de favoritos y bloqueo de envíos desde pestañas con otra sesión',async t=>{
 const {DatabaseSync}=await import('node:sqlite')
 const db=new DatabaseSync(':memory:')
 const DB={prepare(sql){
  const stmt=db.prepare(sql)
  let args=[]
  return {bind(...a){args=a;return this},run(){return {meta:stmt.run(...args)}},all(){return {results:stmt.all(...args)}},first(){return stmt.get(...args)}}
 }}
 const env={DB,SESSION_SECRET:'x'.repeat(32),INTERVALS_CLIENT_ID:'test',INTERVALS_CLIENT_SECRET:'test'}
 const base='https://test.example'
 const req=(path,cookie='',sid='',data)=>worker.fetch(new Request(base+'/api/'+path,{headers:{Cookie:cookie,Origin:base,'X-Pista-Session':sid,'Content-Type':'application/json'},method:data?'POST':'GET',body:data?JSON.stringify(data):undefined}),env)
 t.mock.method(globalThis,'fetch',async(url,opts)=>Response.json({athlete:{id:opts.body.get('code')},access_token:'mock',scope:'CALENDAR:WRITE'}))
 async function account(id){
  const l=await req('login'),state=new URL(l.headers.get('location')).searchParams.get('state')
  const auth=await req('callback?code='+id+'&state='+state,l.headers.getSetCookie()[0].split(';')[0])
  const cookie=auth.headers.getSetCookie().at(-1).split(';')[0]
  return [cookie,(await req('status',cookie)).headers.get('X-Pista-Session')]
 }
 const a=await account('A'),b=await account('B')
 const fav=async(user,op)=> (await req('favorites',...user,{op,series})).json()
 assert.deepEqual(await fav(a,'add'),[series])
 assert.deepEqual(await fav(b,'list'),[])
 assert.deepEqual(await fav(b,'remove'),[])
 assert.deepEqual(await fav(await account('A'),'list'),[series])
 assert.equal((await req('send',b[0],a[1],body)).status,409)
 assert.deepEqual(await fav(a,'remove'),[])
 db.close()
})

import {garminWorkout} from './garmin.mjs'
test('Garmin maps mixed work, custom order, zones, pace and open laps',()=>{
 const a={...series,h:0,c:0,n:2,u:'v',w:2,gap:150,order:['w0','w1','a0']}
 const b={...a,u:'l',pace:undefined,z:3,kind:'rest',r:'l',order:undefined}
 const payload=garminWorkout({blocks:[a,b],h:10,c:5},'Series')
 const steps=payload.segments[0].steps
 assert.deepEqual(steps.map(s=>s.durationValue),[600,800,800,90,150,null,null,null,300])
 assert.equal(steps[1].targetValueLow,1000/310)
 assert.equal(steps[1].targetValueHigh,1000/290)
 assert.equal(steps[5].targetValue,3)
 assert.equal(steps[6].intensity,'REST')
 assert.equal(steps[6].durationType,'OPEN')
})
test('Garmin OAuth, permission, scheduling, confirmation and deduplication without Intervals',async t=>{
 const {DatabaseSync}=await import('node:sqlite')
 const db=new DatabaseSync(':memory:')
 const DB={prepare(sql){const stmt=db.prepare(sql);return {run:()=>stmt.run(),bind(...args){return {run:()=>({meta:stmt.run(...args)}),first:()=>stmt.get(...args)}}}}}
 const base='https://example.org'
 const env={DB,SESSION_SECRET:'s'.repeat(40),GARMIN_CLIENT_ID:'test',GARMIN_CLIENT_SECRET:'secret'}
 const cookies={}
 let sid='',grant=false,created=0,scheduled=0,confirmed=true
 const date=new Date().toISOString().slice(0,10)
 const data={date,series,tz:'UTC',provider:'garmin'}
 const call=async(path,value)=>{
  const res=await worker.fetch(new Request(base+'/api/'+path,{headers:{Origin:base,'Content-Type':'application/json','X-Pista-Session':sid,Cookie:Object.entries(cookies).map(a=>a.join('=')).join('; ')},method:value?'POST':'GET',body:value?JSON.stringify(value):undefined}),env)
  for(const line of res.headers.getSetCookie()){
   const [name,v]=line.split(';')[0].split('=');cookies[name]=v
  }
  return res
 }
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(new URL(url).hostname.endsWith('.garmin.com'),true)
  if(url.endsWith('/token')){
   assert.equal(opts.body.get('redirect_uri'),base+'/api/garmin/callback')
   assert.ok(opts.body.get('code_verifier'))
   return Response.json({access_token:'private',expires_in:3600})
  }
  assert.equal(opts.headers.Authorization,'Bearer private')
  if(url.endsWith('/permissions'))return Response.json(grant?['WORKOUT_IMPORT']:[])
  if(url.endsWith('/id'))return Response.json({userId:'user-a'})
  if(url.endsWith('/workout/v2')){created++;return Response.json({workoutId:created})}
  if(url.endsWith('/schedule/')){
   scheduled++
   assert.deepEqual(JSON.parse(opts.body),{date,workoutId:created})
   return new Response(null,{status:204})
  }
  if(url.includes('/schedule?'))return Response.json(confirmed?[{date,workoutId:created}]:[])
  assert.equal(opts.method,'DELETE')
  return new Response(null,{status:204})
 })
 const login=async()=>{
  const loc=new URL((await call('garmin/login')).headers.get('Location'))
  assert.equal(loc.origin,'https://connect.garmin.com')
  assert.equal(loc.searchParams.get('code_challenge_method'),'S256')
  return (await call('garmin/callback?code=abc&state='+loc.searchParams.get('state'))).headers.get('Location')
 }
 assert.equal(await login(),'/?auth=permission')
 grant=true
 assert.equal(await login(),'/?auth=ok')
 const status=await call('status')
 sid=status.headers.get('X-Pista-Session')
 assert.equal(status.headers.get('X-Pista-Provider'),'garmin')
 assert.equal((await call('send',{...data,provider:'intervals'})).status,409)
 assert.equal((await call('send',data)).status,200)
 assert.equal((await call('send',data)).status,200)
 assert.equal(created,1);assert.equal(scheduled,1)
 confirmed=false
 const other={...data,series:{...series,n:4}}
 assert.equal((await call('send',other)).status,502)
 assert.equal((await call('send',other)).status,409)
 assert.equal(created,2)
 assert.equal((await call('logout',{})).status,200)
 assert.equal((await call('send',data)).status,401)
 db.close()
})

test('diagnostics only report readiness, verify D1 and require no provider login',async()=>{
 const env={SESSION_SECRET:'x'.repeat(32),GARMIN_CLIENT_ID:'mock-client',GARMIN_CLIENT_SECRET:'secret-value'}
 const check=()=>worker.fetch(new Request('https://worker.example/api/status?check=1'),env)
 const first=await check()
 assert.equal(await first.text(),'demo')
 assert.equal(first.headers.get('X-Pista-Providers'),'')
 env.DB={prepare:sql=>({first:()=>({ok:sql==='SELECT 1 AS ok'?1:0})})}
 const ready=await check()
 assert.equal(ready.headers.get('X-Pista-DB'),'ok')
 assert.equal(ready.headers.get('X-Pista-Providers'),'garmin')
 assert.doesNotMatch(JSON.stringify([...ready.headers]),/mock-client|secret-value/)
 env.DB={prepare(){throw Error('private-error')}}
 const broken=await check()
 assert.equal(broken.headers.get('X-Pista-DB'),'error')
 assert.doesNotMatch(await broken.text(),/private-error/)
})
test('signing out only clears the current browser, an outdated tab cannot sign another athlete out',async t=>{
 const base='https://pista.example',env={INTERVALS_CLIENT_ID:'id',INTERVALS_CLIENT_SECRET:'secret',SESSION_SECRET:'x'.repeat(32)}
 const request=(path,cookie='',sid='')=>worker.fetch(new Request(base+'/api/'+path,{method:path==='signout'?'POST':'GET',headers:{Cookie:cookie,'Content-Type':'application/json',Origin:base,'X-Pista-Session':sid}}),env)
 const network=t.mock.method(globalThis,'fetch',async()=>Response.json({athlete:{id:'a'},scope:'CALENDAR:WRITE',access_token:'abc'}))
 const login=await request('login')
 const state=new URL(login.headers.get('location')).searchParams.get('state')
 const auth=await request('callback?code=xyz&state='+state,login.headers.getSetCookie()[0].split(';')[0])
 const cookie=auth.headers.getSetCookie().at(-1).split(';')[0]
 const status=await request('status',cookie)
 assert.equal(status.headers.get('X-Pista-Provider'),'intervals')
 assert.equal((await request('login',cookie)).headers.get('Location'),'/?auth=active')
 const stale=await request('signout',cookie,'expired-tab')
 assert.equal(stale.status,409);assert.equal(stale.headers.get('X-Pista-Stale'),'1')
 assert.equal(stale.headers.getSetCookie().length,0)
 const signout=await request('signout',cookie,status.headers.get('X-Pista-Session'))
 assert.equal(signout.status,200)
 assert.equal(signout.headers.getSetCookie().length,2)
 for(const value of signout.headers.getSetCookie())assert.match(value,/Max-Age=0/)
 assert.equal(network.mock.callCount(),1)
})
test('personal API key only works on loopback, validates and sends to own calendar',async t=>{
 const env={PERSONAL:true,SESSION_SECRET:'r'.repeat(42)},origin='http://localhost:8743'
 let cookie='',sid='',calls=0
 const request=(path,data,host=origin)=>worker.fetch(new Request(host+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:host,Cookie:cookie,'Content-Type':'application/json','X-Pista-Session':sid},body:JSON.stringify(data)}),env)
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  calls++
  assert.equal(opt.headers.Authorization,'Basic '+btoa('API_KEY:test-personal'))
  assert.equal(opt.redirect,'error')
  return url.endsWith('/athlete/0')?Response.json({id:'i123'}):Response.json([{id:42}])
 })
 const key={key:'test-personal'}
 assert.equal((await request('personal',key,'https://pista.example')).status,401)
 assert.equal(calls,0)
 const res=await request('personal',key)
 cookie=res.headers.get('Set-Cookie').split(';')[0]
 assert.doesNotMatch(cookie,/test-personal/)
 sid=(await request('status')).headers.get('X-Pista-Session')
 assert.ok(sid)
 assert.equal((await request('send',{series,date:new Date().toISOString().slice(0,10),tz:'UTC'})).status,200)
 assert.equal((await request('logout',{})).status,200)
 assert.equal(calls,2)
})
