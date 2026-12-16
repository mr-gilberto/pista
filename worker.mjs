import {googleAccount,googleReady,legacyReady} from './google.mjs'
import {garminWorkout,deliver} from './garmin.mjs'
import {connections,credentials,grant} from './connections.mjs'
import {publicKey,configured,healthy,pair,sendNative,removeNative} from './native.mjs'
const enc=new TextEncoder()
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const random=()=>b64(crypto.getRandomValues(new Uint8Array(32)))
const hash=x=>crypto.subtle.digest('SHA-256',enc.encode(x))
const clock=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
function requireValue(v){if(!v)throw Error('invalid')}
export function event({date,series:p,tz='America/Mexico_City'},now=new Date()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:tz}).format(now)
 requireValue(/^\d{4}-\d\d-\d\d$/.test(date)&&new Date(date).toISOString().slice(0,10)===date&&date>=today&&Date.parse(date)-Date.parse(today)<7*86400000)
 if(Array.isArray(p.blocks)){
  requireValue(p.blocks.length>=2&&p.blocks.length<=12&&[p.h,p.c].every(v=>Number.isInteger(v)&&v>=0&&v<=180))
  const lines=[]
  if(p.h)lines.push('- Warmup '+p.h+'m')
  const names=p.blocks.map((b,i)=>{
   requireValue(!b.blocks&&Number.isInteger(b.gap)&&b.gap>=0&&b.gap<=59999)
   const part=event({date,series:{...b,h:0,c:0},tz},now)
   lines.push(part.description)
   if(i<p.blocks.length-1&&b.gap)lines.push('- Recovery '+b.gap+'s')
   return part.name.replaceAll(' ','')
  })
  if(p.c)lines.push('- Cooldown '+p.c+'m')
  return {category:'WORKOUT',type:'Run',start_date_local:date+'T00:00:00',name:names.join(' + ').slice(0,100),description:lines.join('\n')}
 }
 const {n,u,w,t,h,c,r,a,kind,z,pace,margin}=p
 const between=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max
 requireValue(between(n,1,40)&&between(h,0,180)&&between(c,0,180)&&between(t,1,10000)&&between(z,0,5))
 requireValue(['m','s','v','l'].includes(u)&&['s','m','l','x'].includes(r)&&['rest','recovery'].includes(kind))
 requireValue(u==='l'||between(w,1,100000))
 requireValue(n===1||['x','l'].includes(r)||between(a,1,100000))
 requireValue(pace===undefined||(!z&&between(pace,90,1200)&&[5,10,15,30].includes(margin)))
 const target=pace?' '+clock(pace+margin)+'-'+clock(pace-margin)+'/km Pace':z?' Z'+z+' HR':''
 const step=(label,unit,x)=>'- '+(unit==='l'?'Press lap ':'')+label+' '+(unit==='l'?'1m':unit==='s'?x+'s':(unit==='v'?x*t:x)+'mtr')
 requireValue(p.last===undefined||typeof p.last==='boolean')
 const lines=[],ids=[]
 if(h)ids.push('h')
 for(let i=0;i<n;i++){
  ids.push('w'+i)
  if(r!=='x'&&(i<n-1||(p.last&&n>1)))ids.push('a'+i)
 }
 if(c)ids.push('c')
 if(h)lines.push('- Warmup '+h+'m')
 for(let i=0;i<n;i++){
   lines.push(step('Run',u,w)+target)
   if((i<n-1||(p.last&&n>1))&&r!=='x')lines.push(step(kind==='rest'?'Rest':'Recovery',r,a))
 }
 if(c)lines.push('- Cooldown '+c+'m')
 const sequence=p.order??ids
 requireValue(Array.isArray(sequence)&&sequence.length===ids.length&&new Set(sequence).size===ids.length&&sequence.every(id=>ids.includes(id)))
 const label=u==='l'?'LAP':u==='s'?clock(w):u==='v'?w*t+' m':w+' m'
 return {category:'WORKOUT',type:'Run',start_date_local:date+'T00:00:00',name:n+' × '+label,description:sequence.map(id=>lines[ids.indexOf(id)]).join('\n')}
}
async function sessionKey(env){
 return crypto.subtle.importKey('raw',await hash(env.SESSION_SECRET),'AES-GCM',false,['encrypt','decrypt'])
}
async function seal(env,obj,ttl){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const data=enc.encode(JSON.stringify({...obj,expires:Date.now()+ttl*1000}))
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},await sessionKey(env),data)
 return b64([...iv,...new Uint8Array(bytes)])
}
async function unseal(env,raw){
 try{
  const b=Uint8Array.from(atob(raw.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
  const obj=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},await sessionKey(env),b.slice(12))))
  if(obj.expires>Date.now())return obj
 }catch{}
 return {}
}
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname
 if(!path.startsWith('/api/'))return env.ASSETS.fetch(req)
 const headers=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':'text/plain; charset=utf-8'})
 const reply=(text,status=200)=>new Response(text,{status,headers})
 const redirect=to=>{headers.set('Location',to);return reply('',303)}
 const cookie=(name,value,ttl)=>headers.append('Set-Cookie','__Host-'+name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax'+(ttl===null?'':'; Max-Age='+ttl))
 const read=name=>unseal(env,(req.headers.get('Cookie')||'').split(/; */).find(x=>x.startsWith('__Host-'+name+'='))?.split('=')[1])
 const secure=env.SESSION_SECRET?.length>=32
 const personal=env.PERSONAL===true&&secure&&url.origin==='http://localhost:8743'
 const basic=key=>'Basic '+btoa('API_KEY:'+key)
 const routes={
  intervals:{id:env.INTERVALS_CLIENT_ID,secret:env.INTERVALS_CLIENT_SECRET,callback:'/api/callback',authorize:'https://intervals.icu/oauth/authorize',token:'https://intervals.icu/api/oauth/token',revoke:'https://intervals.icu/api/v1/disconnect-app'},
  garmin:{id:env.GARMIN_CLIENT_ID,secret:env.GARMIN_CLIENT_SECRET,callback:'/api/garmin/callback',authorize:'https://connect.garmin.com/oauth2Confirm',token:'https://diauth.garmin.com/di-oauth2-service/oauth/token',revoke:'https://apis.garmin.com/wellness-api/rest/user/registration'}
 }
 const providers=Object.keys(routes)
 const direct=path.startsWith('/api/garmin/')
 const provider=direct?'garmin':'intervals',cfg=routes[provider]
 try{
 if(path==='/api/connector/key'&&req.method==='GET'&&secure)return reply(await publicKey(env))
 if(path==='/api/connector/health'&&req.method==='GET')return await healthy(env)?reply('ok'):reply('error',503)
 const google=await googleAccount(req,env,{path,headers,cookie,reply,redirect,random,digest:async x=>b64(await hash(x))})
 if(google.response)return google.response
 const vault=google.sid&&secure?await connections(env,google.owner):null
 const saved=vault?.data||{}
 const custom=providers.filter(k=>saved[k]?.app)
 for(const k of custom)Object.assign(routes[k],saved[k].app)
 const available=providers.filter(k=>secure&&routes[k].id&&routes[k].secret&&(k!=='garmin'||env.DB))
 if(vault&&configured(env))available.unshift('native')
 const accounts=available.filter(k=>saved[k]?.auth?.expires>Date.now()||saved[k]?.auth?.until>Date.now())
 const selected=accounts.includes(saved.selected)?saved.selected:accounts[0]
 const browserSid=vault?.version?b64(await hash(google.sid+':'+vault.version)):google.sid
 const sports=vault?{...saved[selected]?.auth,provider:selected,sid:browserSid,googleSid:google.sid}:secure?await read('pista'):{}
 const linked=sports.token&&sports.googleSid===google.sid&&(sports.personal?personal:available.includes(sports.provider||'intervals'))
 const session=linked?sports:google.sid?{owner:google.owner,sid:browserSid,provider:'google'}:{}
 const current=session.provider||'intervals'
 if(path==='/api/status'){
  if(url.searchParams.get('check')==='1'&&env.DB){
   try{
    const result=await env.DB.prepare('SELECT 1 AS ok').first()
    headers.set('X-Pista-DB',result?.ok===1?'ok':'error')
   }catch{headers.set('X-Pista-DB','error')}
  }
  headers.set('X-Pista-Providers',available.join(','))
  if(vault){
   headers.set('X-Pista-Linked',accounts.join(','))
   headers.set('X-Pista-Custom',custom.join(','))
  }
  headers.set('X-Pista-Config',[personal?'personal':'',secure?'session':'',env.DB?'db':'',googleReady(env)?'google':'',env.DB&&!legacyReady(env)?'firebase':'',...Object.keys(routes).filter(k=>routes[k].id&&routes[k].secret)].filter(Boolean).join(','))
  if(google.sid)headers.set('X-Pista-Identity','google')
  if(session.sid&&(linked||google.sid)){
   headers.set('X-Pista-Session',session.sid)
   headers.set('X-Pista-Provider',current)
   return reply('ok')
  }
  return reply(personal||available.length||googleReady(env)?'off':'demo')
 }
 if(path==='/api/login'||path==='/api/garmin/login'||path===cfg.callback){
  if(!available.includes(provider)||req.method!=='GET')return redirect('/?auth=error')
  if(vault?accounts.includes(provider):linked)return redirect('/?auth=active')
  const redirect_uri=url.origin+cfg.callback
  if(path.endsWith('/login')){
   const state=random(),verifier=random()
   cookie('flow',await seal(env,{state,verifier,provider,googleSid:browserSid},600),600)
   const params=new URLSearchParams({client_id:cfg.id,redirect_uri,state,code_challenge:b64(await hash(verifier)),code_challenge_method:'S256',
    ...(direct?{response_type:'code'}:{scope:'CALENDAR:WRITE'})})
   return redirect(cfg.authorize+'?'+params)
  }
  const flow=await read('flow'),code=url.searchParams.get('code')
  cookie('flow','',0)
  if(flow.googleSid!==browserSid||!code||flow.provider!==provider||!flow.state||flow.state!==url.searchParams.get('state'))return redirect('/?auth=error')
  const res=await fetch(cfg.token,{method:'POST',redirect:'error',body:new URLSearchParams({client_id:cfg.id,client_secret:cfg.secret,code,code_verifier:flow.verifier,...(direct?{grant_type:'authorization_code',redirect_uri}:{})})})
  if(!res.ok)return redirect('/?auth=error')
  const info=await res.json()
  const auth=grant(provider,info)
  if(!auth)return redirect('/?auth=error')
  let uid=info.athlete?.id
  if(direct){
   const get=async key=>{
    const r=await fetch('https://apis.garmin.com/wellness-api/rest/user/'+key,{redirect:'error',headers:{Authorization:'Bearer '+info.access_token}})
    if(!r.ok)throw Error()
    return r.json()
   }
   const grants=await get('permissions')
   if(!Array.isArray(grants)||!grants.flat().includes('WORKOUT_IMPORT'))return redirect('/?auth=permission')
   uid=(await get('id')).userId
  }else if(!String(info.scope).split(/[, ]+/).includes('CALENDAR:WRITE'))return redirect('/?auth=permission')
  if(!uid)return redirect('/?auth=error')
  const owner=b64(await hash('pista:'+provider+':'+uid))
  if(vault){
   saved[provider]={...saved[provider],auth:{...auth,owner}}
   saved.selected=provider
   if(!await vault.save())return redirect('/?auth=error')
   cookie('pista','',0)
   return redirect('/?auth=ok')
  }
  const ttl=Math.min(2592000,Math.floor((auth.expires-Date.now())/1000))
  if(ttl<1)return redirect('/?auth=error')
  const sealed=await seal(env,{provider,token:info.access_token,owner,sid:random(),googleSid:google.sid},ttl)
  if(sealed.length>3900)return redirect('/?auth=error')
  cookie('pista',sealed,ttl)
  return redirect('/?auth=ok')
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==url.origin||req.headers.get('Content-Type')!=='application/json')return reply('Solicitud inválida',403)

 if(personal&&path==='/api/personal'){
  if(session.sid)return reply('Cierra la sesión anterior.',409)
  const {key}=await req.json()
  if(typeof key!=='string'||!/^[!-~]{1,512}$/.test(key))return reply('Revisa la clave.',400)
  const res=await fetch('https://intervals.icu/api/v1/athlete/0',{redirect:'error',headers:{Authorization:basic(key)}})
  if(!res.ok)return reply('Intervals.icu no pudo validar la clave.',401)
  const {id}=await res.json()
  if(!id)return reply('No se pudo identificar al atleta.',502)
  const owner=b64(await hash('pista:intervals:'+id))
  cookie('pista',await seal(env,{personal:true,provider:'intervals',owner,token:key,sid:random()},86400),null)
  return reply('ok')
 }
 if(!session.sid||!session.owner)return reply('Vuelve a vincular tu cuenta en Conexiones.',401)
 if(req.headers.get('X-Pista-Session')!==session.sid){
  headers.set('X-Pista-Stale','1')
  return reply('Cambió la cuenta. Recarga antes de continuar.',409)
 }
 if(path==='/api/signout'||path==='/api/logout'&&session.personal){
  if(google.end)await google.end()
  cookie('pista','',0);cookie('flow','',0)
  return reply('ok')
 }
 const stale=()=>{
  headers.set('X-Pista-Stale','1')
  return reply('Cambió la conexión. Vuelve a revisar tu cuenta.',409)
 }
 if(path==='/api/native'){
  if(!vault||!available.includes('native'))return reply('Inicia sesión en Pista para conectar Garmin.',403)
  if(accounts.includes('native'))return reply('Garmin ya está vinculado.',409)
  return await pair({req,env,owner:google.owner,sid:browserSid,vault,reply,stale,seal,unseal,digest:async x=>b64(await hash(x))})
 }
 if(path==='/api/connection'){
  if(!vault)return reply('Inicia sesión en Pista para guardar tus conexiones.',403)
  let input
  try{
   const text=await req.text()
   requireValue(text.length<=4096)
   input=JSON.parse(text)
   requireValue(providers.includes(input.provider)||input.provider==='native'&&input.action==='select')
  }catch{return reply('Revisa la conexión elegida.',400)}
  const k=input.provider
  if(input.action==='select'){
   if(!accounts.includes(k))return reply('Vincula primero esta cuenta.',409)
   saved.selected=k
  }else{
   if(accounts.includes(k))return reply('Desvincula primero esta cuenta.',409)
   if(input.action==='save'){
    const app=credentials(input)
    if(!app)return reply('Revisa el ID y el secreto de la aplicación.',400)
    saved[k]={app}
   }else if(input.action==='remove'&&saved[k]?.app)delete saved[k]
   else return reply('Solicitud inválida.',400)
  }
  if(!await vault.save())return stale()
  cookie('flow','',0)
  return reply('ok')
 }
 async function reconnect(message){
  if(vault){
   delete saved[current].auth
   if(!await vault.save())return stale()
  }
  cookie('pista','',0)
  return reply(message,401)
 }
 if(vault&&linked&&current==='garmin'&&session.expires<=Date.now()&&['/api/send','/api/logout'].includes(path)){
  const route=routes.garmin
  const res=await fetch(route.token,{method:'POST',redirect:'error',body:new URLSearchParams({
   grant_type:'refresh_token',client_id:route.id,client_secret:route.secret,refresh_token:session.refresh
  })})
  if([400,401,403].includes(res.status))return await reconnect('Vuelve a vincular Garmin para continuar.')
  const renewed=res.ok&&grant(current,await res.json(),session.owner)
  if(!renewed)return reply('Garmin no respondió. Inténtalo de nuevo más tarde.',502)
  saved.garmin.auth=renewed
  if(!await vault.save({renew:true}))return stale()
  session.token=renewed.token
 }
 if(path==='/api/logout'){
  if(!linked)return reply('No hay destino vinculado.',409)
  if(current!=='native'){
   const res=await fetch(routes[current].revoke,{method:'DELETE',redirect:'error',headers:{Authorization:'Bearer '+session.token}})
   if(!res.ok&&![401,404].includes(res.status))return reply('No se pudo revocar la conexión.',502)
  }
  if(vault){
   delete saved[current]
   delete saved.selected
   if(!await vault.save())return stale()
  }
  cookie('pista','',0);cookie('flow','',0);return reply('ok')
 }
 if(!linked&&path!=='/api/favorites')return reply('Vincula Garmin o Intervals.icu para programar.',409)
 if(path==='/api/favorites'){
  const favoritesOwner=google.owner||session.owner
  if(!env.DB)return reply('Falta activar D1.',503)
  let data
  try{data=await req.json();requireValue(['list','add','remove'].includes(data.op))}catch{return reply('Solicitud inválida',400)}
  const db=env.DB
  await db.prepare('CREATE TABLE IF NOT EXISTS favorites (owner TEXT NOT NULL, ref TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(owner,ref))').run()
  if(data.op!=='list'){
   const payload=JSON.stringify(data.series)
   try{
    requireValue(payload.length<=16384)
    event({date:new Date().toISOString().slice(0,10),tz:'UTC',series:data.series})
   }catch{return reply('Sesión inválida',400)}
   const ref=b64(await hash(payload))
   if(data.op==='remove')await db.prepare('DELETE FROM favorites WHERE owner=? AND ref=?').bind(favoritesOwner,ref).run()
   else {
    const added=await db.prepare('INSERT OR IGNORE INTO favorites(owner,ref,payload) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM favorites WHERE owner=?)<100').bind(favoritesOwner,ref,payload,favoritesOwner).run()
    if(!added.meta.changes&&!(await db.prepare('SELECT ref FROM favorites WHERE owner=? AND ref=?').bind(favoritesOwner,ref).first()))return reply('Límite de 100 favoritos.',409)
   }
  }
  const rows=await db.prepare('SELECT payload FROM favorites WHERE owner=? ORDER BY rowid DESC LIMIT 100').bind(favoritesOwner).all()
  headers.set('Content-Type','application/json')
  return reply(JSON.stringify(rows.results.map(row=>JSON.parse(row.payload))))
 }
 const checkOnly=path==='/api/native/check',remove=path==='/api/native/remove'
 if((checkOnly||remove)&&current!=='native')return reply('Cambió el destino. Recarga Pista.',409)
 if(path!=='/api/send'&&!checkOnly&&!remove)return reply('Ruta desconocida',404)
 let workout,data
 try{const text=await req.text();requireValue(text.length<16384);data=JSON.parse(text);workout=event(data)}catch{return reply('Revisa la fecha y los valores del entrenamiento.',400)}
 if(data.provider&&data.provider!==current)return reply('Cambió el destino. Recarga Pista.',409)
 if(remove&&(data.provider!=='native'||data.confirm!==true))return reply('Confirma qué entreno quieres quitar.',400)
 if(current==='garmin'||current==='native'){
  const payload=garminWorkout(data.series,workout.name)
  const delivery={workout:payload,date:data.date,ref:b64(await hash(JSON.stringify([data.date,payload]))),reply}
  const result=remove?await removeNative({...delivery,env,session,vault}):
   current==='native'?await sendNative({...delivery,env,session,vault,checkOnly}):
   await deliver({...delivery,db:env.DB,owner:session.owner,token:session.token})
  if(result.status===401)return await reconnect('Vuelve a conectar Garmin y revisa el calendario.')
  return result
 }
 workout.external_id='pista-'+b64(await hash(JSON.stringify(workout))).slice(0,24)
 const result=await fetch('https://intervals.icu/api/v1/athlete/0/events/bulk?upsert=true',{method:'POST',redirect:'error',headers:{Authorization:session.personal?basic(session.token):'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify([workout])})
 if([401,403].includes(result.status))return await reconnect('Reconecta Intervals.icu y permite modificar el calendario.')
 if(!result.ok)return reply('Intervals.icu rechazó el envío. Revisa tu calendario.',502)
 const events=await result.json()
 if(!Array.isArray(events)||!events[0]?.id||events[0].external_id&&events[0].external_id!==workout.external_id||
    events[0].start_date_local&&events[0].start_date_local.slice(0,10)!==data.date)return reply('Sin confirmación. Revisa el calendario de Intervals.icu.',502)
 return reply('Programado en Intervals.icu. Comprueba la sincronización en Garmin Connect.')
 }catch{return path===cfg.callback?redirect('/?auth=error'):reply(path==='/api/send'?'Sin confirmación del servicio. Revisa tu calendario.':'No se pudo comprobar la cuenta. Inténtalo de nuevo.',502)}
}}
