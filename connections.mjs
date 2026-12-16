// One encrypted record per Pista account. The account is authenticated as part of the ciphertext.
const enc=new TextEncoder()
const bytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
export async function connections(env,owner){
 const db=env.DB
 await db.prepare('CREATE TABLE IF NOT EXISTS connections (owner TEXT PRIMARY KEY, payload TEXT NOT NULL)').run()
 let row=await db.prepare('SELECT payload FROM connections WHERE owner=?').bind(owner).first()
 const material=await crypto.subtle.digest('SHA-256',enc.encode('pista:connections:v1:'+env.SESSION_SECRET))
 const key=await crypto.subtle.importKey('raw',material,'AES-GCM',false,['encrypt','decrypt'])
 const params=iv=>({name:'AES-GCM',iv,additionalData:enc.encode(owner)})
 const encrypted=row&&bytes(row.payload)
 const data=row?JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params(encrypted.slice(0,12)),key,encrypted.slice(12)))):{}
 // Compare the previous value so a late callback cannot overwrite a newer link or a removal.
 async function save({renew=false}={}){
  if(!renew)data.revision=crypto.randomUUID()
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const cipher=await crypto.subtle.encrypt(params(iv),key,enc.encode(JSON.stringify(data)))
  const payload=btoa(String.fromCharCode(...iv,...new Uint8Array(cipher)))
  const result=row
   ?await db.prepare('UPDATE connections SET payload=? WHERE owner=? AND payload=?').bind(payload,owner,row.payload).run()
   :await db.prepare('INSERT OR IGNORE INTO connections(owner,payload) VALUES(?,?)').bind(owner,payload).run()
  if(!result.meta.changes)return false
  row={payload}
  return true
 }
 return {data,save,version:data.revision||''}
}

export function grant(provider,info,owner){
 const {access_token:token,refresh_token:refresh}=info
 if(typeof token!=='string'||!token||token.length>8192)return null
 const now=Date.now()
 const expires=provider==='intervals'&&info.expires_in===undefined?Number.MAX_SAFE_INTEGER:now+(Number(info.expires_in)-60)*1000
 if(!Number.isSafeInteger(expires)||expires<=now)return null
 const auth={token,owner,expires}
 if(provider==='garmin'&&typeof refresh==='string'&&refresh&&refresh.length<=8192){
  const until=now+Number(info.refresh_token_expires_in)*1000
  if(Number.isSafeInteger(until)&&until>expires)Object.assign(auth,{refresh,until})
 }
 return auth
}

export function credentials(input){
 const {clientId,clientSecret}=input
 if(typeof clientId!=='string'||typeof clientSecret!=='string'||
    !/^[a-zA-Z0-9_.-]{1,256}$/.test(clientId)||!/^[!-~]{1,512}$/.test(clientSecret))return null
 return {id:clientId,secret:clientSecret}
}
