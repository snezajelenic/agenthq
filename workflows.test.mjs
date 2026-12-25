import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {history,localStore,feed} from './modules/history.mjs'
import {launch,accept,dispatcher,queue,fencedStore} from './modules/workflows.mjs'

const signal=new AbortController().signal
const gate=async()=>signal.throwIfAborted()
test('duplicate request returns original run across launches and rejects changed input',()=>{
 const first=launch({},'one','brief',false,100)
 assert.deepEqual(launch(first,'one','brief',true),{start:100})
 assert.equal(launch(first,'one','other',false),null)
 assert.equal(launch(first,'two','brief',true),null)
 const second=launch(first,'two','brief',false,100)
 assert.equal(second.start,101)
 assert.deepEqual(launch(second,'one','brief',false),{start:100})
})

test('terminate QA worker, reopen history, reject both stale writer and late verdict',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'workflow-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'history.sqlite')
 let db=await localStore(file)
 const state={...launch({},'same','brief',false,100),status:'Running',
  jobs:[{state:'Local diff'},{state:'QA'},{state:'Ready'},{state:'Ready'},{state:'Ready'}]}
 const original=history(db,'project')
 const job=state.jobs[1]
 const dispatch=dispatcher({signal,gate,emit:()=>original.append('100',state)})
 await dispatch(job,'Implementing',async()=> 'saved')
 const worker=new Worker('setInterval(()=>{},1000)',{eval:true})
 const started=Promise.withResolvers()
 const interrupted=dispatch(job,'Verifying',async()=>{
  const exit=once(worker,'exit')
  started.resolve()
  await exit
  return 'late'
 })
 await started.promise
 const before=await original.latest()
 const stale=job.leaseGeneration
 db.database.close()
 const failure=assert.rejects(interrupted,/closed|open/i)
 await worker.terminate()
 await failure
 db=await localStore(file)
 t.after(()=>db.database.close())
 const store=history(db,'project'),snapshot=await store.latest()
 const recovered=snapshot.state
 assert.deepEqual(launch(recovered,'same','brief',true),{start:100})
 const writer=feed(fencedStore(store,snapshot),recovered)
 const resume=dispatcher({signal,gate,emit:()=>writer.emit('100',recovered)})
 const visited=[]
 const results=await queue(recovered.jobs,async(j,index,seat)=>{
  visited.push(index)
  assert.ok(seat<3)
  if(index!==1)return
  assert.equal(await resume(j,'Implementing',assert.fail),'saved')
  await resume(j,'Verifying',async generation=>{
   assert.ok(generation>stale)
   assert.equal(accept(j,'Verifying',stale,'FAIL'),false)
   return 'PASS'
  })
  assert.equal(accept(j,'Verifying',j.leaseGeneration,'again'),false)
 })
 assert.ok(results.every(r=>r.status==='fulfilled'))
 assert.deepEqual(visited,[1,2,3,4])
 await assert.rejects(fencedStore(store,before).append('100',state),/Stale/)
 const events=await store.replay('100',0)
 assert.deepEqual(events.map(e=>e.state.jobs[1].steps.Verifying?.result).filter(Boolean),['PASS'])
 assert.equal((await store.latest()).state.jobs[0].state,'Local diff')
})

test('pause gates dispatch, backoff persists, exhausted attempts stay blocked',async()=>{
 const owner={}, snapshots=[], waits=[]
 const ready=Promise.withResolvers()
 const run=dispatcher({signal,gate:()=>ready.promise,emit:async()=>snapshots.push(structuredClone(owner)),
  sleep:async ms=>waits.push(ms)})
 const task=run(owner,'QA',async()=>{throw Error('offline')})
 await Promise.resolve()
 assert.equal(owner.leaseGeneration,undefined)
 ready.resolve()
 await assert.rejects(task,/offline/)
 assert.equal(waits.length,2)
 assert.ok(snapshots[1].steps.QA.retryAt)
 await assert.rejects(run(owner,'QA',assert.fail),/limit/)
 assert.equal(owner.leaseGeneration,3)
})
test('cancellation during worker execution prevents verdict',async()=>{
 const controller=new AbortController(),owner={}
 const run=dispatcher({signal:controller.signal,gate:async()=>controller.signal.throwIfAborted(),emit:async()=>{}})
 await assert.rejects(run(owner,'QA',async()=>{controller.abort();return 'PASS'}),/abort/i)
 assert.equal(owner.steps.QA.result,undefined)
})

for(const temporal of [false,true])test((temporal?'Temporal offline adapter: ':'')+'coordinator restart in QA reuses launch, development outputs and queue',async t=>{
 const {copyFileSync,mkdirSync,writeFileSync}=await import('node:fs')
 const {pathToFileURL}=await import('node:url')
 const dir=mkdtempSync(join(tmpdir(),'restart-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(join(dir,'modules'))
 for(const name of ['modules/history.mjs','modules/workflows.mjs','server.mjs'])
  copyFileSync(new URL(name,import.meta.url),join(dir,name))
 if(temporal){
  for(const name of ['temporal-runtime','temporal-workflows'])
   copyFileSync(new URL('modules/'+name+'.mjs',import.meta.url),join(dir,'modules',name+'.mjs'))
  const packages=join(dir,'node_modules','@temporalio')
  mkdirSync(packages,{recursive:true})
  for(const name of ['worker','client','workflow','activity']){
   mkdirSync(join(packages,name))
   writeFileSync(join(packages,name,'package.json'),JSON.stringify({type:'module',main:'index.js'}))
   writeFileSync(join(packages,name,'index.js'),"export * from '../../fake.mjs'")
  }
  // Model persisted activity replies and a lost QA task. No SDK or sockets.
  writeFileSync(join(dir,'node_modules','fake.mjs'),`
   import {AsyncLocalStorage} from 'node:async_hooks'
   import {readFileSync,writeFileSync,existsSync} from 'node:fs'
   import {workerData,parentPort} from 'node:worker_threads'
   import assert from 'node:assert/strict'
   const ids=new AsyncLocalStorage(),file=new URL('history.json',import.meta.url)
   let registration,options
   const emma=Promise.withResolvers()
   globalThis.emma=emma
   const history=existsSync(file)?JSON.parse(readFileSync(file)):{}
   export const Worker={create:async config=>{
    registration=config
    return {runUntil:fn=>fn()}
   }}
   export const Context={current:()=>({heartbeat(){}})}
   export class WorkflowExecutionAlreadyStartedError extends Error{}
   export class Client{
    workflow={
     async start(name,args){
      assert.equal(name,'projectWorkflow')
      assert.equal(args.workflowIdReusePolicy,'REJECT_DUPLICATE')
      assert.equal(registration.taskQueue,args.taskQueue)
      if(history.options)throw new WorkflowExecutionAlreadyStartedError()
      history.options=args
      return this.getHandle(args.workflowId)
     },
     getHandle(id){
      options=history.options
      assert.equal(id,options.workflowId)
      return {signal:async()=>{},async result(){
       const workflows=await import(registration.workflowsPath)
       return ids.run(id,()=>workflows.projectWorkflow(...options.args))
      }}
     }
    }
   }
   export const defineSignal=x=>x,setHandler=()=>{},condition=async f=>assert.ok(f()),
    workflowInfo=()=>({workflowId:ids.getStore()}),sleep=async()=>{},isCancellation=()=>false
   export const startChild=async(fn,{workflowId,args})=>({result:()=>ids.run(workflowId,()=>fn(...args))})
   export const proxyActivities=()=>({
    async commitStep(input){
     const key=JSON.stringify(input)
     if(history[key])return history[key]
     history[key]=await registration.activities.commitStep(input)
     writeFileSync(file,JSON.stringify(history))
     if(history['timeout'+key])throw Error('Heartbeat timeout')
    if(workerData&&input.story.index===1&&input.lease.phase==='Verifying'){await emma.promise;parentPort.postMessage('interrupt')}
     return history[key]
    },
    async performStep(input){
    const key=JSON.stringify(input)
    if(history[key])return history[key]
    if(!workerData&&input.story.index===0&&input.lease.phase==='Verifying'&&input.lease.leaseGeneration===2)
     throw Error('Heartbeat timeout')
    if(history['timeout'+key])throw Error('Heartbeat timeout')
    if(workerData&&input.story.index===1&&input.lease.phase==='Verifying'&&input.lease.leaseGeneration===2){
     const started=Promise.withResolvers(),late=Promise.withResolvers()
     globalThis.qaRace={started,late}
     globalThis.qaRace.rejected=assert.rejects(registration.activities.performStep(input),/Stale assignment/)
     await started.promise
     history['timeout'+key]=true
     throw Error('Heartbeat timeout')
    }
    const reply=await registration.activities.performStep(input)
    history[key]=reply
    writeFileSync(file,JSON.stringify(history))
    return reply
   }})
  `)
 }
 writeFileSync(join(dir,'meetings.mjs'),'export function meetings(){}')
 writeFileSync(join(dir,'modules/authorization.mjs'),`
  export class Denied extends Error{}
  export const authorize=async()=>({sha:'fixed',clone:async()=>{}})
 `)
 writeFileSync(join(dir,'modules/executor.mjs'),`
  import {parentPort,workerData} from 'node:worker_threads'
  let verifying=0
  export const executor=()=>({recover:async()=>{},start({prompt}){
   if(prompt.includes('Return ONLY'))return {done:'["a","b","c"]'}
   if(prompt.includes('Implement and test'))parentPort.postMessage('build')
   if(prompt.includes('Inspect staged')){
    if(prompt.includes('Oliver')&&globalThis.qaRace){
     const {started,late,rejected}=globalThis.qaRace
     if(!globalThis.qaRace.running){
      globalThis.qaRace.running=true
      started.resolve()
      return {done:late.promise}
     }
     late.resolve('FAIL stale')
     return {done:rejected.then(()=>{
      parentPort.postMessage('stale rejected')

      return 'PASS'
     })}
    }
    if(workerData && ++verifying===3)parentPort.postMessage('interrupt')
    if(workerData && prompt.includes('Emma')){
     globalThis.emma?.resolve()
     return {done:new Promise(()=>{})}
    }
    return {done:'PASS'}
   }
   return {done:'APPROVE'}
  }})
 `)
 // Run the actual coordinator in disposable threads with no sockets or commands.
 writeFileSync(join(dir,'fixture.mjs'),`
  import http from 'node:http'
  import cp from 'node:child_process'
  import {syncBuiltinESMExports} from 'node:module'
  import {parentPort,workerData} from 'node:worker_threads'
  process.chdir=()=>{}
  process.cwd=()=>new URL('.',import.meta.url).pathname
  let handle
  http.createServer=f=>{handle=f;return {listen(){}}}
  cp.execFile=()=>{throw Error('Unexpected command')}
  cp.execFile[Symbol.for('nodejs.util.promisify.custom')]=()=>Object.assign(Promise.resolve({stdout:'diff'}),{child:{stdin:{end(){}}}})
  syncBuiltinESMExports()
  await import('./server.mjs')
  const host='127.0.0.1:4388'
  async function request(url){
   await handle({url,method:'POST',headers:{host,origin:'http://'+host,'idempotency-key':'same'},
    async *[Symbol.asyncIterator](){yield 'brief'}},
    {on(){},writeHead(n){if(n!==200)throw Error(String(n))},
     write(data){
      const state=JSON.parse(data.slice(6))
      if(['Blocked','Complete'].includes(state.status))parentPort.postMessage(state)
     },end(id){if(id)parentPort.postMessage({id})}})
  }
  await request('/events')
  await request('/start')
  await request('/start')
  setInterval(()=>{},1000)
 `)
 // Worker threads share cwd, so redirect the fixture's relative history path.
 const {readFileSync}=await import('node:fs')
 const server=join(dir,'server.mjs')
 writeFileSync(server,readFileSync(server,'utf8').replace("fs.mkdirSync('.runs',","fs.mkdirSync(process.cwd()+'/.runs',"))
 const historyPath=join(dir,'modules/history.mjs')
 writeFileSync(historyPath,readFileSync(historyPath,'utf8').replace("localStore('.runs/","localStore(process.cwd()+'/.runs/"))
 const ids=[]
 let builds=0,staleRejected=0
 async function boot(first){
  const worker=new Worker(pathToFileURL(join(dir,'fixture.mjs')),{workerData:first,env:{HQ_REPO:'example/test',HQ_TEMPORAL:temporal?'yes':'no'}})
  try{
   return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Coordinator timeout')),5000)
    worker.on('error',reject)
    worker.on('exit',()=>clearTimeout(timer))
    worker.on('message',msg=>{
     if(msg.id)ids.push(msg.id)
     if(msg==='build')builds++
     if(msg==='stale rejected')staleRejected++
     if(msg==='interrupt'||msg.status)resolve(msg)
    })
   })
  }finally{await worker.terminate()}
 }
 assert.equal(await boot(true),'interrupt')
 const final=await boot(false)
 if(temporal)assert.ok(readFileSync(join(dir,'node_modules','history.json'),'utf8').includes('Reviewing'))
 assert.equal(final.status,'Complete',JSON.stringify(final.log))
 assert.deepEqual(ids,Array(4).fill(String(final.start)))
 assert.equal(builds,3)
 if(temporal){
  assert.equal(staleRejected,1)
  assert.equal(final.jobs[1].steps.Verifying.attempt,2)
  assert.equal(final.log.filter(x=>x.i===6&&x.msg==='PASS').length,1)
  const db=await localStore(join(dir,'.runs/history.sqlite'))
  try{
   assert.equal(db.query("SELECT count(*) AS n FROM outbox WHERE state LIKE '%FAIL stale%'").rows[0].n,0)
  }finally{db.database.close()}
 }
 assert.equal(final.jobs[0].steps.Verifying.attempt,2)
 assert.equal(final.log.filter(x=>x.i===5&&x.msg==='PASS').length,1)
 assert.ok(final.jobs.every(j=>j.state==='Local diff'))
})

test('restart after publish persists but before Review transitions skips empty diff',async t=>{
 const db=await localStore(':memory:')
 t.after(()=>db.database.close())
 const store=history(db,'project')
 const state={status:'Running',jobs:[{state:'Review'},{state:'Ready'}]}
 const dispatch=dispatcher({signal,gate,emit:()=>store.append('100',state)})
 await dispatch(state.jobs[0],'publish',async()=> 'draft-42',{once:true})
 const {jobs}=(await store.latest()).state
 assert.equal(jobs[0].state,'Review')
 assert.equal(jobs[0].pr,undefined)
 const visited=[]
 await queue(jobs,async(job,index)=>{
  visited.push(index)
  if(index===0)throw Error('Empty diff')
 })
 assert.deepEqual(visited,[1])
 assert.equal(jobs[0].state,'Draft PR')
 assert.equal(jobs[0].pr,'draft-42')
 assert.equal(jobs[0].leaseGeneration,1)
})

test('independent coordinators cannot claim a request under different run IDs',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'claims-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'history.sqlite')
 async function coordinator(){
  const db=await localStore(file)
  t.after(()=>db.database.close())
  return fencedStore(history(db,'project'))
 }
 const a=await coordinator(),b=await coordinator()
 const first=launch({},'key','brief',false,100)
 const second=launch({},'key','brief',false,101)
 await Promise.all([
  a.append('100',first),
  assert.rejects(b.append('101',second),{duplicate:true,start:'100'})
 ])
 const reopened=await coordinator()
 await assert.rejects(reopened.append('102',launch({},'key','changed',false,102)),{duplicate:true,start:null})
 assert.deepEqual((await reopened.subsequent('0')).map(e=>e.run_id),['100'])
 await reopened.append('103',launch({},'other','brief',false,103))
 assert.equal((await reopened.latest()).run_id,'103')
})

test('UI retries a lost launch acknowledgment after completion and reload',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const html=readFileSync('public/index.html','utf8')
 const source=html.slice(html.indexOf('let launching='),html.indexOf("$('stop').onclick"))
 const storage=new Map(),ids=[]
 let state={},count=0
 const reload=()=>runInNewContext(source+'\ncommand',{
  s:{repo:'project'},crypto,alert(){},
  sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  async fetch(url,{headers,body}){
   const id=headers['Idempotency-Key']
   ids.push(id)
   const run=launch(state,id,body,false,100)
   if(run.requests){count++;state={...run,status:'Complete'}}
   if(ids.length===1)throw Error('response lost')
   return {ok:true,text:async()=>String(run.start)}
  }
 })
 const start=reload()
 await Promise.all([start('start','brief'),start('start','brief')])
 assert.equal(ids.length,1)
 assert.match(ids[0],/^[a-f0-9-]{36}$/)
 const retry=reload()
 await retry('start','brief')
 assert.equal(ids[1],ids[0])
 assert.equal(count,1)
 await retry('start','brief')
 assert.notEqual(ids[2],ids[0])
 assert.equal(count,2)
})

test('only one active run per project survives competing launches and restart',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'exclusive-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'history.sqlite')
 async function open(){
  const db=await localStore(file)
  t.after(()=>db.database.close())
  return history(db,'project')
 }
 const a=await open(),b=await open()
 const run={...launch({},'one','first',false,100),status:'Running',jobs:['QA']}
 const other={...launch({},'two','second',false,101),status:'Running'}
 await Promise.all([a.append('100',run,0),assert.rejects(b.append('101',other,0),{duplicate:true,start:null})])
 const restored=await open()
 assert.deepEqual((await restored.latest()).state.jobs,['QA'])
 await restored.append('100',{...run,status:'Paused'},1)
 await assert.rejects(b.append('101',other,0),{duplicate:true})
 await restored.append('100',{...run,status:'Complete'},2)
 await b.append('101',other,0)
 assert.equal((await restored.latest()).run_id,'101')
})
