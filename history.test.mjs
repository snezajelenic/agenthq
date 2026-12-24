import test from 'node:test'
import assert from 'node:assert/strict'
import {localStore,history,feed,recover} from './modules/history.mjs'

test('failed outbox insert rolls back snapshot and sequence',async()=>{
 const db=await localStore(':memory:'), store=history(db,'p')
 await store.append('1',{n:1})
 db.database.exec("CREATE TRIGGER fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'failure'); END")
 await assert.rejects(store.append('1',{n:2}),/failure/)
 assert.deepEqual((await store.latest()).state,{n:1})
 db.database.exec('DROP TRIGGER fail')
 assert.equal((await store.append('1',{n:3})).sequence,2)
 assert.equal(await history(db,'q').latest(),undefined)
})

test('two observers, exclusive resume at seven and live handoff',async()=>{
 const store=history(await localStore(':memory:'),'p'), events=feed(store,{})
 const a=[],b=[], collect=list=>e=>{if(e.sequence)list.push(e.sequence)}
 await events.subscribe(undefined,0,collect(a)).ready
 const second=events.subscribe(undefined,0,collect(b))
 await second.ready
 for(let n=1;n<=12;n++){
  await events.emit('1',{n})
  if(n===7) second.close()
 }
 assert.equal(b.length,7)
 await events.subscribe('1',7,collect(b)).ready
 const expected=Array.from({length:12},(_,i)=>i+1)
 assert.deepEqual(a,expected)
 assert.deepEqual(b,expected)
 assert.equal((await store.latest()).sequence,12)
 await events.emit('2',{})
 assert.equal(b.at(-1),1)
})

test('relay retries after lost acknowledgement without duplicates',async()=>{
 const store=history(await localStore(':memory:'),'p')
 await store.append('1',{})
 await store.append('1',{})
 const ids=[]
 await store.relay({
  xAdd(key,id){ids.push(id);if(ids.length===1)throw Error('lost')},
  xRange(){return [{message:{data:'{}'}}]}
 })
 await store.relay({})
 assert.deepEqual(ids,['1-0','2-0'])
})

test('overlapping replay and queued write preserve intermediate runs',async()=>{
 const store=history(await localStore(':memory:'),'p')
 for(const run of ['1','2','3']) await store.append(run,{})
 const events=feed({...store,async subsequent(run){
  const rows=await store.subsequent(run)
  return [rows[0],...rows]
 }},{})
 const seen=[]
 const client=events.subscribe('1',1,e=>seen.push([e.run_id,e.sequence]))
 await Promise.all([client.ready,events.emit('3',{})])
 assert.deepEqual(seen,[['2',1],['3',1],['3',2]])
})

for(const status of ['Running','Paused']) {
 test('restart persists interruption once for '+status,async()=>{
  const db=await localStore(':memory:')
  await history(db,'p').append('42',{status,start:42})
  const store=history(db,'p')
  const recovered=await recover(store)
  assert.deepEqual(recovered.state,{status:'Interrupted',start:42})
  const seen=[]
  await feed(store,recovered.state).subscribe('42',1,e=>seen.push([e.sequence,e.state])).ready
  assert.deepEqual(seen,[[2,recovered.state]])
  assert.equal((await recover(history(db,'p'))).sequence,2)
 })
}

test('outbox failure rejects queued and later completion until restart',async()=>{
 const db=await localStore(':memory:'), store=history(db,'p'), events=feed(store,{})
 await events.emit('1',{status:'Running'})
 db.database.exec("CREATE TRIGGER fail BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'offline'); END")
 let progressed=false
 const step=events.emit('1',{status:'Running',n:2}).then(()=>{progressed=true})
 const complete=events.emit('1',{status:'Complete'})
 await Promise.all([assert.rejects(step,/offline/),assert.rejects(complete,/offline/)])
 assert.equal(progressed,false)
 db.database.exec('DROP TRIGGER fail')
 await assert.rejects(events.subscribe('1',1,()=>{}).ready)
 await assert.rejects(events.emit('1',{status:'Complete'}),/offline/)
 assert.equal((await store.latest()).sequence,1)
 const recovered=await recover(store)
 assert.equal(recovered.state.status,'Interrupted')
 assert.equal((await feed(store,{}).emit('2',{status:'Running'})),undefined)
 assert.equal((await store.latest()).run_id,'2')
})
