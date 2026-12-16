// Direct Garmin Connect Training API. Validate the editor model with event() before conversion.
export function garminWorkout(p,workoutName){
 const steps=[]
 function step(intensity,u,v,b={}){
  const distance=u==='m'||u==='v'
  const pace=b.pace
  const item={type:'WorkoutStep',stepOrder:steps.length+1,intensity,
   durationType:distance?'DISTANCE':u==='l'?'OPEN':'TIME',
   durationValue:u==='l'?null:u==='v'?v*b.t:v,durationValueType:distance?'METER':null,
   targetType:pace?'PACE':b.z?'HEART_RATE':'OPEN',targetValue:b.z||null,
   targetValueLow:pace?1000/(pace+b.margin):null,targetValueHigh:pace?1000/(pace-b.margin):null,
   targetValueType:null}
  steps.push(item)
 }
 function single(b){
  const ids=b.h?['h']:[]
  for(let i=0;i<b.n;i++){
   ids.push('w'+i)
   if(b.r!=='x'&&(i<b.n-1||(b.last&&b.n>1)))ids.push('a'+i)
  }
  if(b.c)ids.push('c')
  for(const id of b.order||ids){
   if(id==='h')step('WARMUP','s',b.h*60)
   else if(id==='c')step('COOLDOWN','s',b.c*60)
   else if(id.startsWith('w'))step('ACTIVE',b.u,b.w,b)
   else step(b.kind==='rest'?'REST':'RECOVERY',b.r,b.a)
  }
 }
 if(p.blocks){
  if(p.h)step('WARMUP','s',p.h*60)
  p.blocks.forEach((b,i)=>{
   single({...b,h:0,c:0})
   if(i<p.blocks.length-1&&b.gap)step('RECOVERY','s',b.gap)
  })
  if(p.c)step('COOLDOWN','s',p.c*60)
 }else single(p)
 return {workoutName,description:'Pista',sport:'RUNNING',workoutProvider:'Pista',workoutSourceId:'Pista',
  isSessionTransitionEnabled:false,segments:[{segmentOrder:1,sport:'RUNNING',steps}]}
}
const base='https://apis.garmin.com'
const id=value=>/^[1-9]\d{0,18}$/.test(String(value))&&(typeof value==='string'||Number.isSafeInteger(value))
export async function ensureDeliveries(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS deliveries (owner TEXT, ref TEXT, status TEXT, workout TEXT, PRIMARY KEY(owner,ref))').run()
}
export async function reserve({db,owner,ref,reply,canVerify=false,checkOnly=false}){
 await ensureDeliveries(db)
 const query=(sql,...values)=>db.prepare(sql).bind(...values,owner,ref)
 const save=(status,workoutId='')=>query('UPDATE deliveries SET status=?,workout=? WHERE owner=? AND ref=?',status,String(workoutId)).run()
 const created=!checkOnly&&await query("INSERT OR IGNORE INTO deliveries(status,owner,ref) VALUES('pending',?,?)").run()
 let workoutId
 if(!created||!created.meta.changes){
  const prior=await query('SELECT status,workout FROM deliveries WHERE owner=? AND ref=?').first()
  if(prior?.status==='done')return reply(checkOnly?'Ya se confirmó este entreno en Garmin Connect.':'Ya se confirmó este envío a Garmin Connect. No se duplicó.')
  if(canVerify&&prior?.status==='pending'&&id(prior.workout)){
   const confirm=()=>db.prepare("UPDATE deliveries SET status='done' WHERE owner=? AND ref=? AND status='pending' AND workout=?")
    .bind(owner,ref,prior.workout).run()
   return {verify:true,workoutId:prior.workout,confirm}
  }
  if(checkOnly)return reply(null,204)
  if(prior?.status!=='retry'||!(await query("UPDATE deliveries SET status='pending' WHERE status='retry' AND owner=? AND ref=?").run()).meta.changes)
   return reply('Hay un envío en curso o sin confirmar. Revisa Garmin Connect antes de repetir.',409)
  workoutId=prior.workout
 }
 return {workoutId,save}
}
export async function deliver({db,owner,ref,token,workout,date,reply}){
 if(!db)return reply('Activa D1 para evitar envíos duplicados a Garmin.',503)
 const call=(path,body)=>fetch(base+path,{method:body?'POST':'GET',redirect:'error',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 const reservation=await reserve({db,owner,ref,reply})
 if(reservation instanceof Response)return reservation
 let {workoutId,save}=reservation
 try{
  if(!workoutId){
   const res=await call('/workoutportal/workout/v2',workout)
   if(!res.ok){
    if(res.status>=400&&res.status<500)await save('retry')
    return reply('Garmin no confirmó la creación. Revisa tu cuenta y el permiso de entrenamientos.',res.status===401?401:502)
   }
   workoutId=(await res.json()).workoutId
   if(!id(workoutId))return reply('Garmin no devolvió un identificador válido. Revisa tus entrenamientos.',502)
   await save('pending',workoutId)
  }
  if(!id(workoutId))return reply('Revisa el entrenamiento en Garmin Connect.',502)
  const schedule=await call('/training-api/schedule/',{workoutId:Number.isSafeInteger(Number(workoutId))?Number(workoutId):workoutId,date})
  if(!schedule.ok){
   if(schedule.status>=400&&schedule.status<500)await save('retry',workoutId)
   return reply('Entreno creado. Garmin no confirmó la fecha. Revisa el calendario.',schedule.status===401?401:502)
  }
  const check=await call('/training-api/schedule?startDate='+date+'&endDate='+date)
  const rows=check.ok?await check.json():[]
  if(!Array.isArray(rows)||!rows.some(row=>String(row.workoutId)===String(workoutId)&&row.date===date))
   return reply('Envío recibido, fecha sin confirmar. Revisa el calendario de Garmin Connect.',502)
  await save('done',workoutId)
  return reply('Programado en Garmin Connect. Sincroniza tu reloj.')
 }catch{return reply('Sin confirmación. Revisa Garmin Connect antes de repetir el envío.',502)}
}
