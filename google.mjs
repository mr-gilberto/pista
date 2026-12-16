// Google Identity Services in redirect mode. Only the public web client ID is required.
const jwks='https://www.googleapis.com/oauth2/v3/certs'
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const json=s=>JSON.parse(new TextDecoder().decode(decode(s)))
export const googleReady=env=>!!env.DB&&/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID||'')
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
 if(path==='/api/google/start'){
  if(!ready||req.method!=='POST'||req.headers.get('Origin')!==new URL(req.url).origin||req.headers.get('Content-Type')!=='application/json')return {response:reply('Acceso no disponible.',403)}
  const {remember=true}=await req.json()
  const nonce=(remember?'r_':'t_')+random()
  headers.append('Set-Cookie','__Host-google-flow='+nonce+'; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=600')
  headers.set('Content-Type','application/json')
  return {response:reply(JSON.stringify({clientId:env.GOOGLE_CLIENT_ID,nonce}))}
 }
 if(path==='/api/google/callback'){
  const fail=()=>({response:redirect('/?auth=google-error')})
  if(!ready||req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded'))return fail()
  const csrf=cookieValue(req,'g_csrf_token'),nonce=cookieValue(req,'__Host-google-flow')
  if(!csrf||!nonce||Number(req.headers.get('content-length'))>16384)return fail()
  const form=new URLSearchParams(await req.text())
  if(csrf!==form.get('g_csrf_token'))return fail()
  headers.append('Set-Cookie','__Host-google-flow=; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=0')
  try{
   const sub=await verifyGoogle(form.get('credential'),env.GOOGLE_CLIENT_ID,nonce)
   const owner=await digest('pista:google:'+sub)
   const remember=nonce.startsWith('r_'),token=(remember?'r_':'t_')+random(),ttl=(remember?90:1)*86400
   await table()
   await env.DB.prepare('DELETE FROM google_sessions WHERE expires<=?').bind(Date.now()).run()
   await env.DB.prepare('INSERT INTO google_sessions (ref,owner,sid,expires) VALUES(?,?,?,?)')
    .bind(await digest(token),owner,random(),Date.now()+ttl*1000).run()
   cookie('google',token,remember?ttl:null)
   cookie('pista','',0);cookie('flow','',0)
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
