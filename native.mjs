import {reserve,ensureDeliveries} from './garmin.mjs'
// Only the public verification key leaves Pista. Separate this key from cookie and D1 encryption.
const enc=new TextEncoder()
async function signingKey(env){
 const seed=await crypto.subtle.digest('SHA-256',enc.encode('pista:connector:ed25519:v1:'+env.SESSION_SECRET))
 // RFC 8410 PKCS#8 header for a raw 32-byte Ed25519 seed.
 const pkcs8=new Uint8Array([48,46,2,1,0,48,5,6,3,43,101,112,4,34,4,32,...new Uint8Array(seed)])
 return crypto.subtle.importKey('pkcs8',pkcs8,'Ed25519',true,['sign'])
}
export async function publicKey(env){
 return (await crypto.subtle.exportKey('jwk',await signingKey(env))).x
}

export const configured=env=>env.DB&&env.SESSION_SECRET?.length>=32&&/^[a-z0-9-]+\.onrender\.com$/.test(env.GARMIN_HOST)
async function call(env,action,params={}){
 const body=JSON.stringify({...params,action,nonce:crypto.randomUUID(),at:Math.floor(Date.now()/1000),aud:env.GARMIN_HOST})
 const sig=await crypto.subtle.sign('Ed25519',await signingKey(env),enc.encode(body))
 const res=await fetch('https://'+env.GARMIN_HOST+'/v1',{method:'POST',redirect:'error',signal:AbortSignal.timeout(110000),
  headers:{'Content-Type':'application/json','X-Pista-Signature':btoa(String.fromCharCode(...new Uint8Array(sig)))},body})
 const text=await res.text()
 if(text.length>32768||!res.headers.get('Content-Type')?.includes('application/json'))throw Error()
 return {status:res.status,data:JSON.parse(text)}
}
export async function healthy(env){
 try{return configured(env)&&(await call(env,'ping')).data.ok===true}catch{return false}
}
function valid(data){
 return typeof data.profile==='string'&&/^[1-9]\d{0,18}$/.test(data.profile)&&
  typeof data.token?.di_token==='string'&&!!data.token.di_token&&JSON.stringify(data.token).length<=16384
}
const expiry=()=>Date.now()+90*86400000
const wait='Demasiados intentos. Espera unos minutos antes de volver a conectar Garmin.'
export async function pair({req,env,owner,sid,vault,reply,stale,seal,unseal,digest}){
 let params,action
 try{
  const raw=await req.text()
  if(raw.length>48000)throw Error()
  const {email,password,challenge,code}=JSON.parse(raw)
  if(challenge){
   if(typeof challenge!=='string'||typeof code!=='string'||!/^\d{4,10}$/.test(code))throw Error()
   const flow=await unseal(env,challenge)
   if(flow.nativeSid!==sid||!flow.state)return reply('El código caducó. Vuelve a conectar Garmin.',410)
   action='mfa'
   params={challenge:flow.state,code}
  }else{
   if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||
      typeof password!=='string'||!password||password.length>1024)throw Error()
   action='login'
   params={email,password}
  }
 }catch{return reply('Revisa los datos de Garmin.',400)}

 const db=env.DB
 await db.prepare('CREATE TABLE IF NOT EXISTS garmin_attempts (owner TEXT PRIMARY KEY, reset INTEGER, attempts INTEGER)').run()
 const now=Date.now()
 const attempt=await db.prepare(`INSERT INTO garmin_attempts(owner,reset,attempts) VALUES(?,?,1)
  ON CONFLICT(owner) DO UPDATE SET attempts=CASE WHEN reset<=? THEN 1 ELSE attempts+1 END,
  reset=CASE WHEN reset<=? THEN excluded.reset ELSE reset END WHERE reset<=? OR attempts<8`)
  .bind(owner,now+600000,now,now,now).run()
 if(!attempt.meta.changes)return reply(wait,429)
 let result
 try{result=await call(env,action,params)}catch{return reply('No se pudo contactar con Garmin. Inténtalo más tarde.',502)}
 const {status,data}=result
 if(status===429)return reply(wait,429)
 if(status===401)return reply(action==='login'?'Garmin no aceptó el acceso. Revisa tu correo y contraseña.':'Garmin no aceptó el código. Revísalo o vuelve a conectar.',422)
 if(status!==200)return reply('No se pudo conectar con Garmin. Inténtalo más tarde.',502)
 if(action==='login'&&data.challenge){
  const sealed=await seal(env,{nativeSid:sid,state:data.challenge},300)
  return reply(sealed,202)
 }
 if(!valid(data))return reply('Garmin no confirmó la cuenta.',502)
 vault.data.native={auth:{profile:data.profile,token:data.token,expires:expiry(),owner:await digest('pista:native:'+data.profile)}}
 vault.data.selected='native'
 if(!await vault.save())return stale()
 return reply('ok')
}

export async function sendNative({env,session,vault,ref,workout,date,reply,checkOnly=false}){
 // Wake a sleeping instance before reserving a delivery that might otherwise stay pending.
 if(!checkOnly&&!await healthy(env))return reply('No se inició el envío. Vuelve a intentarlo en un momento.',503)
 const reservation=await reserve({db:env.DB,owner:session.owner,ref,reply,canVerify:true,checkOnly})
 if(reservation instanceof Response)return reservation
 const {save,verify,workoutId}=reservation
 const account={profile:session.profile,token:session.token,date}
 const pending=()=>reply('Garmin aún no confirma la fecha. Puedes comprobarla sin repetir el envío.',202)
 if(checkOnly||verify){
  // Use the id from the original upload. A failed read must never unlock another write.
  if(!workoutId)return reply(null,204)
  let result
  try{result=await call(env,'verify',{...account,workoutId})}catch{return pending()}
  const {status,data}=result
  if(status===401)return reply('Vuelve a conectar Garmin.',401)
  if(status!==200||!valid(data)||data.profile!==session.profile||data.workoutId!==workoutId)return pending()
  if(data.confirmed===true&&!(await reservation.confirm()).meta.changes)return pending()
  Object.assign(vault.data.native.auth,{token:data.token,expires:expiry()})
  await vault.save({renew:true})
  return data.confirmed===true?reply('Confirmado en el calendario de Garmin Connect. Sincroniza tu reloj.'):pending()
 }
 const {status,data}=workoutId?await call(env,'schedule',{...account,workoutId}):await call(env,'send',{...account,workout})
 if([401,429,503].includes(status)){
  // These responses are issued only before the connector attempts an upload.
  await save('retry',workoutId)
  return reply(status===429?wait:'No se inició el envío. Vuelve a conectar Garmin.',status)
 }
 if(status!==200||!valid(data)||data.profile!==session.profile||workoutId&&data.workoutId!==workoutId)throw Error()
 const id=typeof data.workoutId==='string'&&/^[1-9]\d{0,18}$/.test(data.workoutId)?data.workoutId:''
 const confirmed=!!id&&data.confirmed===true
 await save(confirmed?'done':'pending',id)
 Object.assign(vault.data.native.auth,{token:data.token,expires:expiry()})
 await vault.save({renew:true})
 if(confirmed)return reply('Programado en Garmin Connect. Sincroniza tu reloj.')
 return id?pending():reply('Sin confirmación. Revisa el calendario de Garmin Connect antes de repetir.',502)
}

export async function removeNative({env,session,vault,ref,date,reply}){
 const db=env.DB
 await ensureDeliveries(db)
 const row=await db.prepare('SELECT status,workout FROM deliveries WHERE owner=? AND ref=?').bind(session.owner,ref).first()
 const conflict=()=>reply('Revisa el calendario. Este envío cambió o no está confirmado.',409)
 if(!row||!/^\d{1,19}$/.test(row.workout))return conflict()
 // Only one tab can remove this occurrence. A crashed request must not lock it indefinitely.
 const expired=/^removing:\d+$/.test(row.status)&&Number(row.status.slice(9))<Date.now()
 if(row.status!=='done'&&!expired)return conflict()
 const lock='removing:'+(Date.now()+150000)
 const transition=(from,to)=>db.prepare('UPDATE deliveries SET status=? WHERE owner=? AND ref=? AND workout=? AND status=?')
  .bind(to,session.owner,ref,row.workout,from).run()
 if(!(await transition(row.status,lock)).meta.changes)return conflict()
 const unknown=()=>reply('No se pudo confirmar que se quitó. Revisa el calendario de Garmin.',502)
 let removed=false
 try{
  const {status,data}=await call(env,'unschedule',{profile:session.profile,token:session.token,workoutId:row.workout,date})
  if(status===401)return reply('Vuelve a conectar Garmin.',401)
  if(status!==200||!valid(data)||data.profile!==session.profile||data.workoutId!==row.workout)return unknown()
  removed=data.removal==='removed'
  Object.assign(vault.data.native.auth,{token:data.token,expires:expiry()})
  await vault.save({renew:true})
  if(data.removal==='blocked')return reply('No se encontró una única sesión para esa fecha. No se quitó nada.',409)
  return removed?reply('Entreno quitado del calendario de Garmin. Se conservó la plantilla.'):unknown()
 }catch{return unknown()}
 finally{
  // Reuse the stored template if the runner explicitly chooses to schedule it again.
  await transition(lock,removed?'retry':'done')
 }
}
