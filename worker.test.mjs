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
