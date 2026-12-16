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
