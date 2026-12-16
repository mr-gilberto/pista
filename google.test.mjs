import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import worker from './worker.mjs'
const origin='https://test.example',client='pista.apps.googleusercontent.com'
const {publicKey,privateKey}=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,['sign','verify'])
const key={...await crypto.subtle.exportKey('jwk',publicKey),kid:'key',use:'sig',alg:'RS256'}
const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url')
async function jwt(nonce,extra){
 const iat=Math.floor(Date.now()/1000)
 const body=encode({alg:'RS256',kid:'key'})+'.'+encode({iss:'https://accounts.google.com',aud:client,sub:'runner',iat,exp:iat+3600,nonce,...extra})
 return body+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',privateKey,Buffer.from(body))).toString('base64url')
}
function server(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const env={GOOGLE_CLIENT_ID:client,DB:{prepare(sql){
  const stmt=db.prepare(sql)
  const bind=(...args)=>({run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args)})
  return {...bind(),bind}
 }}}
 t.mock.method(globalThis,'fetch',async(url)=>{
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[key]})
  if(url.endsWith('/token'))return Response.json({athlete:{id:'runner'},scope:'CALENDAR:WRITE',access_token:'test'})
  if(url.endsWith('disconnect-app'))return new Response(null,{status:204})
  throw Error()
 })
 const jar={g_csrf_token:'csrf'}
 let sid=''
 async function request(path,data){
  const form=data instanceof URLSearchParams
  const res=await worker.fetch(new Request(origin+'/api/'+path,{method:data?'POST':'GET',body:form?data:data?JSON.stringify(data):undefined,
   headers:{Origin:origin,'X-Pista-Session':sid,Cookie:Object.entries(jar).map(x=>x.join('=')).join('; '),'Content-Type':form?'application/x-www-form-urlencoded':'application/json'}}),env)
  for(const line of res.headers.getSetCookie()){
   const [k,v]=line.split(';')[0].split('=');jar[k]=v
  }
  if(path==='status')sid=res.headers.get('X-Pista-Session')||''
  return res
 }
 async function login(remember,extra={},csrf='csrf',bad=false){
  const {nonce}=await (await request('google/start',{remember})).json()
  const token=await jwt(nonce,extra)
  return request('google/callback',new URLSearchParams({g_csrf_token:csrf,credential:bad?token.slice(0,-12)+'abcdefghijkm':token}))
 }
 return {db,env,jar,request,login}
}
test('Google verifies signature, issuer, audience, expiration, nonce and CSRF',async t=>{
 const {login,request}=server(t)
 for(const extra of [{iss:'wrong'},{aud:'wrong'},{exp:0},{nonce:'wrong'},{sub:''}])assert.equal((await login(true,extra)).headers.get('location'),'/?auth=google-error')
 assert.equal((await login(true,{},'wrong')).headers.get('location'),'/?auth=google-error')
 assert.equal((await login(true,{},'csrf',true)).headers.get('location'),'/?auth=google-error')
 assert.equal(await (await request('status')).text(),'off')
})
test('Google without a client secret, sliding 90 days, per-browser logout and session-only option',async t=>{
 const {login,db,request,jar}=server(t)
 const response=await login(true)
 assert.equal(response.headers.get('location'),'/?auth=google')
 assert.match(response.headers.getSetCookie().find(c=>c.startsWith('__Host-google=')),/HttpOnly; SameSite=Lax; Max-Age=7776000/)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'google')
 assert.equal((await request('send',{})).status,409)
 db.prepare('UPDATE google_sessions SET expires=?').run(Date.now()+86400000)
 assert.match((await request('status')).headers.get('set-cookie'),/Max-Age=7776000/)
 const old=jar['__Host-google']
 await request('signout',{})
 jar['__Host-google']=old
 assert.equal(await (await request('status')).text(),'off')
 const once=await login(false)
 assert.doesNotMatch(once.headers.getSetCookie().find(c=>c.startsWith('__Host-google=')),/Max-Age/)
 db.prepare('UPDATE google_sessions SET expires=0').run()
 assert.equal(await (await request('status')).text(),'off')
})
test('Google favorites stay isolated and survive linking and unlinking a training provider',async t=>{
 const {login,request,env}=server(t)
 Object.assign(env,{INTERVALS_CLIENT_ID:'id',INTERVALS_CLIENT_SECRET:'secret',SESSION_SECRET:'s'.repeat(40)})
 await login(true);await request('status')
 const series={n:2,u:'m',w:800,t:400,r:'s',a:60,h:0,c:0,kind:'recovery',z:0}
 const favorites=async op=>(await request('favorites',{op,series})).json()
 assert.deepEqual(await favorites('add'),[series])
 const state=new URL((await request('login')).headers.get('location')).searchParams.get('state')
 await request('callback?code=test&state='+state)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'intervals')
 assert.deepEqual(await favorites('list'),[series])
 await request('logout',{})
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'google')
 assert.deepEqual(await favorites('list'),[series])
 await request('signout',{})
 await login(true,{sub:'another'});await request('status')
 assert.deepEqual(await favorites('list'),[])
})
test('Worker allows redirect:error on requests to Google and training providers',()=>{
 const config=JSON.parse(readFileSync(new URL('./wrangler.jsonc',import.meta.url),'utf8'))
 const flags=config.compatibility_flags||[]
 assert.ok(flags.includes('fetch_redirect_error')||config.compatibility_date>='2026-12-22')
 assert.ok(!flags.includes('no_fetch_redirect_error'))
})
test('Firebase service failures are distinct from a rejected token and never issue a session',async t=>{
 const {env,request,jar}=server(t)
 delete env.GOOGLE_CLIENT_ID
 const login=()=>request('firebase',{idToken:'header.payload.sig'})
 for(const [status,expected] of [[400,401],[401,401],[403,503],[429,503],[500,503],[0,503]]){
  globalThis.fetch.mock.mockImplementation(async()=>{
   if(!status)throw new TypeError('provider unavailable')
   return new Response('private details',{status})
  })
  const response=await login()
  assert.equal(response.status,expected)
  assert.equal(globalThis.fetch.mock.calls.at(-1).arguments[1].redirect,'error')
  assert.doesNotMatch(await response.text(),/private details|provider unavailable/)
  assert.equal(jar['__Host-google'],undefined)
 }
})
test('Firebase Google requires project, verified provider, fresh token and isolated accounts',async t=>{
 const {env,request,jar}=server(t)
 delete env.GOOGLE_CLIENT_ID
 const now=Math.floor(Date.now()/1000)
 const base={sub:'runner',aud:'garmin-3eda1',iss:'https://securetoken.google.com/garmin-3eda1',exp:now+3600,auth_time:now,firebase:{sign_in_provider:'google.com'}}
 let uid='runner',disabled=false
 globalThis.fetch.mock.mockImplementation(async(url,init)=>{
  assert.ok(url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='))
  if(JSON.parse(init.body).idToken==='fake.fake.fake')return new Response('',{status:400})
  return Response.json({users:[{localId:uid,disabled,emailVerified:true,providerUserInfo:[{providerId:'google.com',rawId:'google-'+uid}]}]})
 })
 const enter=(extra={},remember=true)=>request('firebase',{idToken:'header.'+encode({...base,sub:uid,...extra})+'.sig',remember})
 assert.match((await request('status')).headers.get('X-Pista-Config'),/firebase/)
 assert.equal((await request('firebase',{idToken:'fake.fake.fake'})).status,401)
 for(const bad of [{aud:'other'},{sub:'other'},{firebase:{}},{iss:'other'},{exp:0},{auth_time:now-700}])assert.equal((await enter(bad)).status,401)
 disabled=true;assert.equal((await enter()).status,401);disabled=false
 assert.equal(jar['__Host-google'],undefined)
 assert.match((await enter()).headers.getSetCookie()[0],/Secure; HttpOnly; SameSite=Lax; Max-Age=7776000/)
 assert.equal((await request('status')).headers.get('X-Pista-Identity'),'google')
 const series={n:2,u:'m',w:800,t:400,r:'s',a:60,h:0,c:0,kind:'recovery',z:0}
 const fav=async op=>(await request('favorites',{op,series})).json()
 assert.deepEqual(await fav('add'),[series])
 await request('signout',{});uid='runner2'
 assert.doesNotMatch((await enter({},false)).headers.getSetCookie()[0],/Max-Age/)
 await request('status');assert.deepEqual(await fav('list'),[])
 await request('signout',{});uid='runner'
 await enter();await request('status');assert.deepEqual(await fav('list'),[series])
})

test('Private app credentials and grants survive signout, isolate both athletes and allow only the selected destination',async t=>{
 const {env,db,request,login,jar}=server(t)
 env.SESSION_SECRET='s'.repeat(48)
 const status=()=>request('status')
 const change=(action,provider,extra)=>request('connection',{action,provider,...extra})
 const save=provider=>change('save',provider,{clientId:provider+'-private-id',clientSecret:provider+'-private-secret'})
 assert.equal((await save('intervals')).status,401)
 await login(true)
 await status()
 for(const invalid of [{provider:'other'},{clientSecret:''},{clientId:'https://foreign.example'},{clientSecret:'a\nb'}]){
  assert.equal((await change('save','intervals',{clientId:'id',clientSecret:'secret',...invalid})).status,400)
 }
 const sent=[]
 let revoked=false
 globalThis.fetch.mock.mockImplementation(async(url,opt)=>{
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[key]})
  const provider=new URL(url).hostname==='intervals.icu'?'intervals':'garmin'
  if(opt.redirect!=='error')throw Error()
  if(url.endsWith('/token')){
   if(opt.body.get('client_id')!==provider+'-private-id'||opt.body.get('client_secret')!==provider+'-private-secret'||!opt.body.get('code_verifier'))throw Error()
   return Response.json({access_token:provider+'-grant',scope:'CALENDAR:WRITE',athlete:{id:'athlete1'},expires_in:3600})
  }
  if(opt.headers.Authorization!=='Bearer '+provider+'-grant')throw Error()
  if(url.endsWith('/permissions'))return Response.json(['WORKOUT_IMPORT'])
  if(url.endsWith('/id'))return Response.json({userId:'athlete2'})
  if(opt.method==='DELETE'){revoked=provider;return new Response(null,{status:204})}
  if(url.endsWith('/workout/v2')){sent.push(provider);return Response.json({workoutId:45})}
  if(url.endsWith('/schedule/'))return new Response(null,{status:204})
  if(url.includes('/schedule?'))return Response.json([{workoutId:45,date}])
  if(url.includes('/events/bulk')){
   sent.push(provider)
   return Response.json([{...JSON.parse(opt.body)[0],id:123}])
  }
  throw Error()
 })
 for(const route of ['intervals','garmin']){
  const saved=await save(route)
  assert.equal(saved.status,200)
  assert.equal((await save(route)).status,409)
  const account=await status()
  assert.ok(account.headers.get('X-Pista-Custom').includes(route))
  assert.doesNotMatch(JSON.stringify([...account.headers]),/private-id|private-secret|grant/)
  const prefix=route==='garmin'?'garmin/':''
  const auth=new URL((await request(prefix+'login')).headers.get('location'))
  assert.equal(auth.searchParams.get('client_id'),route+'-private-id')
  assert.ok(!auth.href.includes('private-secret'))
  const result=await request(prefix+'callback?code=abc&state='+auth.searchParams.get('state'))
  assert.equal(result.headers.get('location'),'/?auth=ok')
  assert.equal((await status()).headers.get('X-Pista-Provider'),route)
  assert.equal((await change('remove',route)).status,409)
 }
 assert.equal((await status()).headers.get('X-Pista-Linked'),'intervals,garmin')
 assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM connections').all()),/private-id|private-secret|grant/)
 assert.doesNotMatch(JSON.stringify(jar),/private-id|private-secret|grant/)
 await request('signout',{})
 await login(true,{sub:'runner-b'})
 assert.equal((await status()).headers.get('X-Pista-Custom'),'')
 assert.equal((await status()).headers.get('X-Pista-Linked'),'')
 assert.equal((await change('select','garmin')).status,409)
 assert.equal((await request('send',{})).status,409)
 await request('signout',{})
 await login(true)
 assert.equal((await status()).headers.get('X-Pista-Provider'),'garmin')
 const date=new Date().toISOString().slice(0,10)
 const send=provider=>request('send',{provider,date,tz:'UTC',series:{n:2,u:'m',w:400,t:400,r:'s',a:45,h:0,c:0,z:0,kind:'recovery'}})
 assert.equal((await send('intervals')).status,409)
 assert.equal((await send('garmin')).status,200)
 assert.equal((await change('select','intervals')).status,200)
 assert.equal((await status()).headers.get('X-Pista-Provider'),'intervals')
 assert.equal((await send('intervals')).status,200)
 assert.deepEqual(sent,['garmin','intervals'])
 assert.equal((await request('logout',{})).status,200)
 assert.equal(revoked,'intervals')
 const remaining=await status()
 assert.equal(remaining.headers.get('X-Pista-Provider'),'garmin')
 assert.equal(remaining.headers.get('X-Pista-Custom'),'garmin')
 assert.equal(remaining.headers.get('X-Pista-Linked'),'garmin')
})

test('A changed client invalidates a pending authorization and the stored keys can be deleted',async t=>{
 const {request,env,login,jar}=server(t)
 env.SESSION_SECRET='x'.repeat(40)
 await login(true);await request('status')
 const config={action:'save',provider:'intervals',clientId:'my-app',clientSecret:'test-secret'}
 await request('connection',config);await request('status')
 const state=new URL((await request('login')).headers.get('location')).searchParams.get('state')
 const pending=jar['__Host-flow']
 await request('connection',{...config,clientId:'different-app'})
 await request('status')
 jar['__Host-flow']=pending
 assert.equal((await request('callback?code=granted&state='+state)).headers.get('location'),'/?auth=error')
 assert.equal((await request('connection',{action:'remove',provider:'intervals'})).status,200)
 assert.equal((await request('status')).headers.get('X-Pista-Providers'),'')
})

test('Garmin renews an expired access token without changing the user or saving plaintext secrets',async t=>{
 const {env,login,request,db}=server(t)
 env.SESSION_SECRET='m'.repeat(40)
 env.GARMIN_CLIENT_ID='shared-client'
 env.GARMIN_CLIENT_SECRET='shared-secret'
 const now=Date.now()
 const time=t.mock.method(Date,'now',()=>now)
 await login(true)
 const state=new URL((await request('garmin/login')).headers.get('Location')).searchParams.get('state')
 const tokens=[]
 globalThis.fetch.mock.mockImplementation(async(url,opts)=>{
  if(url.endsWith('/token')){
   const renewal=opts.body.get('grant_type')==='refresh_token'
   if(renewal)tokens.push(opts.body.get('refresh_token'))
   return Response.json({access_token:renewal?'new-grant':'first-grant',expires_in:120,refresh_token:renewal?'next-refresh':'first-refresh',refresh_token_expires_in:86400})
  }
  if(url.endsWith('/permissions'))return Response.json(['WORKOUT_IMPORT'])
  if(url.endsWith('/id'))return Response.json({userId:'athlete'})
  if(opts.method==='DELETE'){
   tokens.push(opts.headers.Authorization)
   return new Response(null,{status:204})
  }
  throw Error()
 })
 assert.equal((await request('garmin/callback?state='+state+'&code=x')).headers.get('location'),'/?auth=ok')
 const sid=(await request('status')).headers.get('X-Pista-Session')
 time.mock.mockImplementation(()=>now+180000)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'garmin')
 assert.equal((await request('send',{})).status,400)
 assert.equal((await request('status')).headers.get('X-Pista-Session'),sid)
 assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM connections').all()),/grant|next-refresh/)
 assert.equal((await request('logout',{})).status,200)
 assert.deepEqual(tokens,['first-refresh','Bearer new-grant'])
})

function nativeServer(t,handle){
 const state=server(t)
 const {env,request}=state
 Object.assign(env,{SESSION_SECRET:'k'.repeat(48),GARMIN_HOST:'pista-garmin.onrender.com'})
 const baseFetch=globalThis.fetch
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(!url.includes('.onrender.com'))return baseFetch(url,options)
  assert.equal(url,'https://pista-garmin.onrender.com/v1')
  assert.equal(options.redirect,'error')
  const key=await (await request('connector/key')).text()
  const pub=await crypto.subtle.importKey('raw',Buffer.from(key,'base64url'),'Ed25519',false,['verify'])
  assert.ok(await crypto.subtle.verify('Ed25519',pub,Buffer.from(options.headers['X-Pista-Signature'],'base64'),Buffer.from(options.body)))
  const msg=JSON.parse(options.body)
  assert.equal(msg.aud,env.GARMIN_HOST)
  return msg.action==='ping'?Response.json({ok:true}):handle(msg)
 })
 return state
}
const nativeInput={email:'test@example.com',password:'not-stored'}
const nativeResult={profile:'123',token:{di_token:'private-token',di_refresh_token:'never-public'}}
const nativeRun={provider:'native',date:new Date().toISOString().slice(0,10),tz:'UTC',
 series:{n:2,u:'m',w:800,t:400,r:'s',a:60,h:0,c:0,kind:'recovery',z:4}}

test('signed native login and MFA are tied to one Google session, encrypted and revocable',async t=>{
 let count=0
 const {db,request,login}=nativeServer(t,msg=>{
  count++
  if(msg.action==='login'){
   assert.equal(msg.password,nativeInput.password)
   return Response.json({challenge:{cookies:'sensitive-ssodata'}})
  }
  assert.equal(msg.action,'mfa')
  assert.equal(msg.challenge.cookies,'sensitive-ssodata')
  assert.equal(msg.code,'123456')
  return Response.json(nativeResult)
 })
 assert.equal((await request('native',nativeInput)).status,401)
 assert.equal((await request('connector/health')).status,200)
 await login(true)
 assert.equal((await request('status')).headers.get('X-Pista-Providers'),'native')
 assert.equal((await request('connection',{provider:'native',action:'save',clientId:'a',clientSecret:'b'})).status,400)
 const start=await request('native',nativeInput)
 assert.equal(start.status,202)
 const challenge=await start.text()
 assert.doesNotMatch(challenge,/sensitive|not-stored|cookies/)
 const finish={challenge,code:'123456'}
 assert.equal((await request('native',{...finish,challenge:'bad'})).status,410)
 assert.equal(await (await request('native',finish)).text(),'ok')
 assert.equal((await request('native',finish)).status,409)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'native')
 const stored=db.prepare('SELECT payload FROM connections').get().payload
 assert.doesNotMatch(stored,/private-token|never-public|not-stored|test@example/)
 await request('signout',{})
 await login(true,{sub:'another'})
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'google')
 assert.equal((await request('native',finish)).status,410)
 await request('signout',{})
 await login(true)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'native')
 assert.equal((await request('logout',{})).status,200)
 assert.equal((await request('status')).headers.get('X-Pista-Provider'),'google')
 assert.equal(count,2)
})
test('native delivery verifies scheduling, saves rotated tokens and prevents duplicate uploads',async t=>{
 let writes=0,reads=0
 const {db,request,login}=nativeServer(t,msg=>{
  if(msg.action==='login')return Response.json(nativeResult)
  if(msg.action==='verify'){
   assert.equal(msg.workoutId,'1245')
   assert.equal(msg.workout,undefined)
   assert.equal(msg.date,nativeRun.date)
   assert.equal(msg.profile,'123')
   reads++
   if(reads===1)return Response.json({},{status:503})
   return Response.json({...nativeResult,confirmed:true,workoutId:reads===2?'9999':'1245'})
  }
  assert.equal(msg.action,'send')
  assert.equal(msg.date,nativeRun.date)
  assert.equal(msg.profile,'123')
  assert.equal(msg.token.di_token,writes?'renewed':'private-token')
  assert.equal(msg.workout.segments[0].steps[0].targetValue,4)
  writes++
  return Response.json({...nativeResult,token:{di_token:'renewed'},confirmed:writes===1,workoutId:'1245'})
 })
 await login(true);await request('status')
 assert.equal((await request('native',nativeInput)).status,200)
 await request('status')
 const send=(w=800)=>request('send',{...nativeRun,series:{...nativeRun.series,w}})
 const check=()=>request('native/check',{...nativeRun,series:{...nativeRun.series,w:600},workoutId:'forged'})
 assert.equal((await check()).status,204)
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deliveries').get().n,0)
 assert.match(await (await send()).text(),/Programado en Garmin Connect/)
 assert.match(await (await send()).text(),/No se duplicó/)
 assert.equal((await send(600)).status,202)
 assert.equal((await check()).status,202)
 assert.equal((await send(600)).status,202)
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE status='pending'").get().n,1)
 assert.match(await (await check()).text(),/Confirmado en el calendario/)
 assert.match(await (await send(600)).text(),/No se duplicó/)
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE status='done'").get().n,2)
 assert.equal(writes,2)
 assert.equal(reads,3)
})
test('read-only checks never reserve or retry writes even after a failed delivery',async t=>{
 let sends=0
 const {db,request,login}=nativeServer(t,msg=>{
  if(msg.action==='login')return Response.json(nativeResult)
  sends++
  return Response.json({},{status:503})
 })
 await login(true);await request('status')
 assert.equal((await request('native/check',nativeRun)).status,409)
 await request('native',nativeInput);await request('status')
 assert.equal((await request('send',nativeRun)).status,503)
 assert.equal((await request('native/check',nativeRun)).status,204)
 assert.equal(db.prepare('SELECT status FROM deliveries').get().status,'retry')
 assert.equal(sends,1)
})
test('native login limits attempts per runner and keeps provider errors private',async t=>{
 let calls=0
 const {request,login}=nativeServer(t,()=>{
  calls++
  return Response.json({error:'raw details'},{status:401})
 })
 await login(true);await request('status')
 for(let i=0;i<8;i++){
  const res=await request('native',nativeInput)
  assert.equal(res.status,422)
  assert.doesNotMatch(await res.text(),/raw details/)
 }
 assert.equal((await request('native',nativeInput)).status,429)
 assert.equal(calls,8)
})

test('only a confirmed native occurrence can be removed and the next send reuses the template',async t=>{
 const actions=[]
 let allow=false
 const {db,request,login}=nativeServer(t,msg=>{
  if(msg.action==='login')return Response.json(nativeResult)
  actions.push(msg.action)
  if(msg.action!=='send'){
   assert.equal(msg.workoutId,'789')
   assert.equal(msg.profile,'123')
   assert.equal(msg.date,nativeRun.date)
   assert.equal(msg.workout,undefined)
  }
  if(msg.action==='unschedule')return Response.json({...nativeResult,workoutId:'789',removal:allow?'removed':'blocked'})
  return Response.json({...nativeResult,confirmed:true,workoutId:'789'})
 })
 await login(true);await request('status')
 await request('native',nativeInput);await request('status')
 const remove=(extras={})=>request('native/remove',{...nativeRun,confirm:true,workoutId:'forged',...extras})
 assert.equal((await request('send',nativeRun)).status,200)
 assert.equal((await remove({confirm:false})).status,400)
 assert.equal((await remove({series:{...nativeRun.series,w:400}})).status,409)
 assert.equal((await remove({provider:'intervals'})).status,409)
 assert.deepEqual(actions,['send'])
 assert.equal((await remove()).status,409)
 assert.equal(db.prepare('SELECT status FROM deliveries').get().status,'done')
 allow=true
 const response=await Promise.all([remove(),remove()])
 assert.deepEqual(response.map(x=>x.status).sort(),[200,409])
 assert.equal((await remove()).status,409)
 assert.equal((await request('native/check',nativeRun)).status,204)
 assert.equal(db.prepare('SELECT workout FROM deliveries').get().workout,'789')
 assert.equal((await request('send',nativeRun)).status,200)
 assert.deepEqual(actions,['send','unschedule','unschedule','schedule'])
})
