import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'
import {initializeAuth,inMemoryPersistence,browserPopupRedirectResolver,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'
import config from './firebase-config.mjs'
const auth=initializeAuth(initializeApp(config),{persistence:inMemoryPersistence,popupRedirectResolver:browserPopupRedirectResolver})
export async function login(remember){
 const result=await signInWithPopup(auth,new GoogleAuthProvider())
 try{
  const idToken=await result.user.getIdToken()
  const response=await fetch('/api/firebase',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken,remember})})
  if(!response.ok)throw Object.assign(Error(),{code:response.status===401?'pista/invalid-login':'pista/unavailable'})
 }finally{await signOut(auth).catch(()=>{})}
}
