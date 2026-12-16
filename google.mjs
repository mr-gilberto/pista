import firebase from './public/firebase-config.mjs'
// Google Identity Services in redirect mode. Only the public web client ID is required.
const jwks='https://www.googleapis.com/oauth2/v3/certs'
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const json=s=>JSON.parse(new TextDecoder().decode(decode(s)))
export const legacyReady=env=>!!env.DB&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID||'')
export const googleReady=env=>!!env.DB
export function cookieValue(req,name){
 const parts=(req.headers.get('Cookie')||'').split(/;\s*/).filter(p=>p.startsWith(name+'='))
 return parts.length===1?parts[0].slice(name.length+1):''
}
let keys=[],until=0
export async function verifyGoogle(jwt,audience,nonce){
 if(!nonce||typeof jwt!=='string'||jwt.length>8192)throw Error()
 const parts=jwt.split('.')
 if(parts.length!==3)throw Error()
 const [header,payload,sig]=parts
 const {alg,kid}=json(header)
 if(alg!=='RS256'||typeof kid!=='string'||!kid)throw Error()
 if(Date.now()>=until){
  const res=await fetch(jwks,{redirect:'error'})
  if(!res.ok)throw Error()
  const data=await res.json()
  if(!Array.isArray(data.keys))throw Error()
  keys=data.keys
  const age=Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/i)?.[1]||0)
  until=Date.now()+Math.max(0,Math.min(86400,age)-Number(res.headers.get('age')||0))*1000
 }
 const jwk=keys.find(k=>k.kid===kid&&k.kty==='RSA'&&k.use==='sig'&&k.alg==='RS256')
 if(!jwk)throw Error()
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify'])
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),new TextEncoder().encode(header+'.'+payload)))throw Error()
 const {sub,iss,aud,azp,exp,iat,nonce:received}=json(payload)
 const now=Date.now()/1000
 if(!['accounts.google.com','https://accounts.google.com'].includes(iss)||aud!==audience||
    (azp!==undefined&&azp!==audience)||received!==nonce||typeof sub!=='string'||!sub||sub.length>255||
    !Number.isInteger(exp)||exp<=now||!Number.isInteger(iat)||iat>now+60||iat<now-660)throw Error()
 return sub
}
export async function googleAccount(req,env,ctx){
 const {digest,random,headers,cookie,reply,redirect,path}=ctx
 const ready=googleReady(env)
 const raw=cookieValue(req,'__Host-google')
 const table=async()=>env.DB.prepare('CREATE TABLE IF NOT EXISTS google_sessions (ref TEXT PRIMARY KEY, owner TEXT NOT NULL, sid TEXT NOT NULL, expires INTEGER NOT NULL)').run()
 async function issue(sub,remember){
   const owner=await digest('pista:google:'+sub)
   const token=(remember?'r_':'t_')+random(),ttl=(remember?90:1)*86400
   await table()
   await env.DB.prepare('DELETE FROM google_sessions WHERE expires<=?').bind(Date.now()).run()
   await env.DB.prepare('INSERT INTO google_sessions (ref,owner,sid,expires) VALUES(?,?,?,?)')
    .bind(await digest(token),owner,random(),Date.now()+ttl*1000).run()
   cookie('google',token,remember?ttl:null)
   cookie('pista','',0);cookie('flow','',0)
 }
 if(path==='/api/firebase'){
  const deny=(status=401)=>({response:reply(status===503?'No se pudo iniciar la sesión en Pista. Inténtalo de nuevo.':'No se pudo validar el acceso con Google.',status)})
  if(!ready||legacyReady(env))return deny(503)
  if(req.method!=='POST'||req.headers.get('Origin')!==new URL(req.url).origin||req.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return deny(403)
  let data
  try{
   const text=await req.text()
   if(text.length>16384)return deny(400)
   data=JSON.parse(text)
  }catch{return deny(400)}
  const {idToken,remember}=data??{}
  if(typeof idToken!=='string'||idToken.split('.').length!==3)return deny()
  try{
   // Firebase authenticates the token. Only use provider IDs returned by Google.
   const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+firebase.apiKey,{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken})
   })
   if(!res.ok)return deny([400,401].includes(res.status)?401:503)
   const user=(await res.json()).users?.[0]
   const claims=json(idToken.split('.')[1]),now=Date.now()/1000
   const sub=user?.providerUserInfo?.find(p=>p.providerId==='google.com')?.rawId
   if(!sub||user.disabled||!user.emailVerified||claims.sub!==user.localId||
      claims.aud!==firebase.projectId||claims.iss!=='https://securetoken.google.com/'+firebase.projectId||
      claims.firebase?.sign_in_provider!=='google.com'||!(claims.exp>now)||!(claims.auth_time>=now-600&&claims.auth_time<=now+60)||
      Number(user.validSince)>claims.auth_time)return deny()
   await issue(sub,remember===true)
   return {response:reply('ok')}
  }catch{return deny(503)}
 }
 if(path==='/api/google/start'){
  if(!legacyReady(env)||req.method!=='POST'||req.headers.get('Origin')!==new URL(req.url).origin||req.headers.get('Content-Type')!=='application/json')return {response:reply('Acceso no disponible.',403)}
  const {remember=true}=await req.json()
  const nonce=(remember?'r_':'t_')+random()
  headers.append('Set-Cookie','__Host-google-flow='+nonce+'; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=600')
  headers.set('Content-Type','application/json')
  return {response:reply(JSON.stringify({clientId:env.GOOGLE_CLIENT_ID,nonce}))}
 }
 if(path==='/api/google/callback'){
  const fail=()=>({response:redirect('/?auth=google-error')})
  if(!legacyReady(env)||req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))return fail()
  const csrf=cookieValue(req,'g_csrf_token'),nonce=cookieValue(req,'__Host-google-flow')
  if(!csrf||!nonce||Number(req.headers.get('content-length'))>16384)return fail()
  const form=new URLSearchParams(await req.text())
  if(csrf!==form.get('g_csrf_token'))return fail()
  headers.append('Set-Cookie','__Host-google-flow=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0')
  try{
   const sub=await verifyGoogle(form.get('credential'),env.GOOGLE_CLIENT_ID,nonce)
   await issue(sub,nonce.startsWith('r_'))
   return {response:redirect('/?auth=google')}
  }catch{return fail()}
 }
 if(!ready||!raw)return {}
 const ref=await digest(raw)
 const row=await env.DB.prepare('SELECT owner,sid,expires FROM google_sessions WHERE ref=? AND expires>?').bind(ref,Date.now()).first()
 if(!row)return {}
 if(path==='/api/status'&&row.expires-Date.now()<60*86400000&&raw.startsWith('r_')){
  const ttl=90*86400
  await env.DB.prepare('UPDATE google_sessions SET expires=? WHERE ref=?').bind(Date.now()+ttl*1000,ref).run()
  cookie('google',raw,ttl)
 }
 return {...row,end:async()=>{
  await env.DB.prepare('DELETE FROM google_sessions WHERE ref=?').bind(ref).run()
  cookie('google','',0)
 }}
}
