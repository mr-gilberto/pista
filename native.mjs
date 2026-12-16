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
