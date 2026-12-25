import test from 'node:test'
import assert from 'node:assert/strict'
import {activity,reconcile} from './activity.mjs'
import {autopilot} from './autopilot.mjs'
import {setImmediate as next} from 'node:timers/promises'
const setup=()=>({auto:{enabled:true,merge:true,records:{5:{n:5,id:'five',state:'Revision queued',k:1},4:{n:4,done:true}}},jobs:[{n:5,state:'Development'},{n:7,id:'seven',state:'QA'}],active:{7:{ids:[7],room:'QA'}},backlog:[{n:7,status:'In Progress',open:true}],log:[]})
test('active QA, queued repair and merged ticket are distinct across batches',()=>{
 const s=setup()
 assert.deepEqual(activity(s).map(j=>[j.n,j.stage,j.column]),[[5,'Revision queued','Todo'],[7,'QA','Testing']])
 s.active={1:{ids:[7],room:'Review'}}
 assert.equal(activity(s)[1].column,'In Progress')
})
test('rapid QA handoff serializes GitHub updates and leaves final stage correct',async()=>{
 const s=setup(),calls=[],resolve=[]
 const sync=reconcile(()=>s,()=>sync(),(id,col)=>new Promise(r=>{calls.push([id,col]);resolve.push(r)}))
 s.activity=activity(s);sync()
 s.active={2:{ids:[7],room:'Development'}};s.activity=activity(s);sync()
 assert.equal(calls.length,1)
 resolve.shift()();await next()
 assert.deepEqual(calls,[['seven','Testing'],['seven','In Progress']])
 resolve.shift()();await next()
 assert.equal(s.backlog[0].status,'In Progress')
})
test('halt persists, restart waits for cleanup and restores merge preference',()=>{
 for(const merge of [true,false]){
  const s=setup();s.auto.merge=merge
  let busy=true
  const p=autopilot({state:()=>s,busy:()=>busy,emit(){},launch(){assert.fail()}})
  assert.ok(p.command('halt',''));assert.equal(s.auto.enabled,false);assert.equal(s.auto.merge,false)
  assert.equal(p.command('restart',''),false)
  busy=false
  assert.ok(p.command('restart',''));assert.equal(s.auto.merge,merge);assert.equal(s.auto.enabled,true)
  p.command('halt','')
 }
})
