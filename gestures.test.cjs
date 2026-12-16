// Exercise the actual editor handlers without requiring a browser or network.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const source=require('node:fs').readFileSync(__dirname+'/public/app.js','utf8')
function editor(){
 const nodes={}
 function element(){
  return {
   style:{},dataset:{},isConnected:true,scrollTop:0,children:[],
   addEventListener(){},setPointerCapture(){},classList:{add(){},remove(){},toggle(){}},
   append(...items){
    for(const child of items){
     if(typeof child==='object')child.index=this.children.length
     this.children.push(child)
    }
   },
   getBoundingClientRect(){
    const i=this.index||0,top=100+i*65
    return {top,bottom:top+(this.id?300:60),height:60,left:i*40,width:40}
   },
   get firstChild(){return this.children[0]||{}},
   get lastChild(){return this.children.at(-1)||{}},
   replaceChildren(){this.children=[]},querySelector(){return element()},
   checkValidity(){return true},setAttribute(){},focus(){},select(){},scrollIntoView(){},showModal(){},close(){}
  }
 }
 const get=id=>nodes[id]??=nodes.rails?.children.find(x=>x.id===id)??Object.assign(element(),{id})
 const document={getElementById:get,createElement:element,createTextNode:String,querySelectorAll:()=>[]}
 const context=vm.createContext({document,location:{protocol:'file:'},localStorage:{},URLSearchParams,
  innerHeight:800,requestAnimationFrame:()=>1,cancelAnimationFrame(){}})
 vm.runInContext(source,context)
 const read=expr=>vm.runInContext(expr,context)
 const row=(i,j)=>get('blockRows').children[i].children[j]
 return {read,row,get,block:i=>read('snapshot()').blocks[i]}
}
function drag(el,dx,dy=0,end='onpointerup',x=20){
 const e={clientX:x,clientY:130,isPrimary:true,button:0,pointerId:1,target:el}
 el.onpointerdown(e)
 el.onpointermove({...e,clientX:x+dx,clientY:130+dy})
 // Stale coordinates on release, followed by loss of capture.
 el[end](e)
 el.onlostpointercapture(e)
}
test('independent fields retain the last preview after release or interruption',()=>{
 const {row,block}=editor()
 drag(row(0,1),36)
 drag(row(1,2),41)
 drag(row(1,3),-31,0,'onpointercancel')
 drag(row(1,4),-31,0,'onlostpointercapture')
 assert.equal(block(0).n,4)
 assert.equal(block(1).w,1800)
 assert.equal(block(1).a,105)
 assert.equal(block(1).gap,105)
 drag(row(1,2),50,0,'onpointercancel')
 assert.equal(block(1).w,2050)
 drag(row(0,1),10,70)
 assert.equal(block(0).n,4)
})
test('reorder captures short intentional moves, jitter and interrupted drops',()=>{
 const {row,block}=editor()
 drag(row(0,0),0,5)
 assert.equal(block(0).w,2000)
 drag(row(0,0),0,27,'onpointercancel')
 assert.equal(block(1).w,2000)
 drag(row(1,0),0,66,'onlostpointercapture')
 assert.equal(block(2).w,2000)
})
test('segment order survives a change of repetitions and switching blocks',()=>{
 const {get,row,block,read}=editor()
 drag(get('sequence').children[0].firstChild,0,40)
 assert.equal(block(0).order[0],'a0')
 drag(row(0,1),18)
 assert.equal(block(0).order[0],'a0')
 read('change(()=>{active=1});change(()=>{active=0})')
 assert.equal(block(0).order[0],'a0')
})
test('graph uses fixed centers, even if the dragged bar overlaps a neighbor',()=>{
 const {get,block}=editor()
 const bars=get('bars')
 bars.replaceChildren()
 for(let i=0;i<3;i++)bars.append(get('bar'+i))
 drag(bars,43,0,'onpointercancel')
 assert.equal(block(0).order[0],'a0')
})
test('day under finger, warmup, pace, timed work, rest and wheels',()=>{
 const {get,read,block,row}=editor()
 drag(get('days'),80,0,'onpointerup',100)
 assert.equal(read('selected'),4)
 drag(get('warmUp'),20)
 assert.equal(read('snapshot().h'),12)
 get('speed').onclick()
 drag(get('paceRead'),21,0,'onlostpointercapture')
 assert.equal(block(0).pace,304)
 read('load(timed)')
 drag(row(1,2),41)
 assert.equal(block(1).w,140)
 read('load(desc)')
 drag(get('raila'),18)
 assert.equal(block(0).a,160)
 row(0,4).onclick()
 get('mins').scrollTop=144
 get('secs').scrollTop=0
 get('apply').onclick()
 assert.equal(block(0).gap,180)
})
test('all templates serialize into valid workouts',async()=>{
 const {event}=await import('./worker.mjs')
 const {read}=editor()
 const date='2026-12-15'
 for(const mixed of [true,false])for(let i=0;i<4;i++){
  const templates=read('mixed='+mixed+';tab='+i+';options()')
  for(let j=0;j<templates.length;j++){
   const series=read('load(options()['+j+']);snapshot()')
   assert.match(event({date,series,tz:'UTC'},new Date(date)).description,/Run/)
  }
 }
})
test('reversing deliberately works and small drift near a step does not undo it',()=>{
 const {row,block}=editor()
 const el=row(0,1)
 const e={clientX:100,clientY:120,isPrimary:true,button:0,pointerId:3,target:el}
 el.onpointerdown(e)
 for(const x of [108,105,104])el.onpointermove({...e,clientX:x})
 el.onpointerup({...e,clientX:103})
 assert.equal(block(0).n,3)
 const next=row(0,1)
 next.onpointerdown(e)
 for(const x of [124,115,100])next.onpointermove({...e,clientX:x})
 next.onpointerup(e)
 assert.equal(block(0).n,3)
})
test('insert mixed block with separate transition and internal rest, cancel without changes',()=>{
 const {get,read,block}=editor()
 const pick=(id,index)=>get(id).children[index].onclick()
 const before=JSON.stringify(read('snapshot()'))
 get('addBlock').onclick()
 pick('unitTabs',1);pick('gapChoices',0)
 get('cancelBlock').onclick()
 assert.equal(JSON.stringify(read('snapshot()')),before)
 get('addBlock').onclick()
 pick('unitTabs',1);pick('repeatChoices',3);pick('workChoices',3)
 pick('restChoices',2);pick('where',0);pick('gapChoices',0)
 get('insertBlock').onclick()
 assert.equal(block(0).gap,0)
 assert.equal(block(1).n,3)
 assert.equal(block(1).w,90)
 assert.equal(block(1).u,'s')
 assert.equal(block(1).a,60)
 assert.equal(block(2).w,1600)
 assert.equal(read('active'),1)
})
test('connection choices show setup in preview and correct provider in production',()=>{
 const {get,read}=editor()
 get('status').onclick()
 assert.match(get('linkGarmin').textContent,/configuración/)
 assert.match(get('linkIntervals').textContent,/configuración/)
 read("hasWorker=online=true;available=['garmin','intervals'];openLogin()")
 assert.equal(get('linkGarmin').textContent,'Vincular Garmin')
 assert.equal(get('linkIntervals').textContent,'Vincular Intervals.icu')
})
