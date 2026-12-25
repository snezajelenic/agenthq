import {localStore,history} from './modules/history.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {webhookStore,webhooks,readRemote} from './modules/webhooks.mjs'

const selection={repo:'org/repo',id:'8',project:'P',installationId:'9'}
const secret='synthetic'
const event={repository:{full_name:'org/repo',id:8},installation:{id:9},sha:'A',state:'success'}
function request(id,data=event){
 const body=Buffer.from(JSON.stringify(data))
 return Object.assign(Readable.from([body]),{method:'POST',headers:{
  'x-github-delivery':id,
  'x-hub-signature-256':'sha256='+createHmac('sha256',secret).update(body).digest('hex')
 }})
}
async function setup(t,repo=selection.repo){
 const dir=mkdtempSync(tmpdir()+'/hq11-')
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const db=await localStore(dir+'/test.sqlite')
 await history(db,'p').append('1',{jobs:[{pr:`https://github.com/${repo}/pull/1`}]})
 await history(db,'other').append('1',{jobs:[{pr:'https://github.com/org/repo/pull/2'}]})
 db.database.close()
 const remote={repo:selection.repo,head:'A',state:'OPEN',reads:0,installationId:'9'}
 async function open(){
  const store=await webhookStore('scope',false,dir+'/test.sqlite')
  return {store,...webhooks({selection,secret,project:'p',store,
   lookup:async()=>({...selection,repo:remote.repo,installationId:remote.installationId,token:'fake',expiresAt:Date.now()+60000}),
   read:async(s,jobs,token)=>readRemote(s,jobs,token,async()=>{
    remote.reads++
    const {head,state,delay}=remote
    if(delay)await delay()
    const item={state,headRefOid:head,reviewDecision:'APPROVED',author:{login:'developer'},
     latestOpinionatedReviews:{pageInfo:{hasNextPage:false},nodes:[{author:{login:'qa'},state:'APPROVED',commit:{oid:'A'}}]},
     commits:{nodes:[{commit:{oid:head,statusCheckRollup:{state:head==='A'?'SUCCESS':'PENDING'}}}]}}
    return {ok:true,json:async()=>({data:{repository:{databaseId:8,issueOrPullRequest:item}}})}
   })
  })}
 }
 return {remote,open,...await open()}
}

test('invalid signature, missing delivery and foreign scopes never read GitHub',async t=>{
 const {handle,remote,store}=await setup(t)
 const bad=request('x')
 bad.headers['x-hub-signature-256']='sha256='+'0'.repeat(64)
 assert.equal(await handle(bad),401)
 assert.equal(await handle(request('')),400)
 assert.equal(await handle(request('x',{...event,installation:{id:10}})),403)
 assert.equal(await handle(request('x',{...event,repository:{...event.repository,id:2}})),403)
 assert.equal(remote.reads,0)
 assert.equal(await store.seen('x'),false)
 store.close()
})

test('mixed-case signed deliveries still require the selected repository and installation',async t=>{
 const {handle,remote,store}=await setup(t)
 t.after(()=>store.close())
 const repository={full_name:'Org/Repo',id:8}
 const data={...event,repository}
 assert.equal(await handle(request('case',{...data,installation:{id:10}})),403)
 assert.equal(await handle(request('case',{...data,repository:{...repository,id:2}})),403)
 assert.equal(await handle(request('case',{...data,repository:{...repository,full_name:'Org/Other'}})),403)
 assert.equal(remote.reads,0)
 assert.equal(await handle(request('case',data)),204)
 assert.equal(remote.reads,1)
})

test('polling reads a tracked PR with canonical GitHub casing',async t=>{
 const {reconcile,remote,store}=await setup(t,'Org/Repo')
 t.after(()=>store.close())
 assert.equal(await reconcile(),204)
 assert.equal(remote.reads,1)
 remote.repo='Org/Repo'
 remote.head='B'
 assert.equal(await reconcile(),204)
 assert.equal((await store.current()).state[1].head,'B')
})

test('missed head change, same delivery after restart and delayed A success preserve B',async t=>{
 const {handle,remote,open,store}=await setup(t)
 assert.equal(await handle(request('first')),204)
 assert.deepEqual(Object.keys((await store.current()).state),['1'])
 assert.equal((await store.current()).state[1].approved,true)
 store.close()
 remote.head='B'
 const next=await open()
 assert.equal(await next.reconcile(),204)
 assert.equal(await next.handle(request('first')),204)
 assert.equal(remote.reads,2)
 assert.equal(await next.handle(request('late')),204)
 assert.deepEqual((await next.store.current()).state[1],{head:'B',checks:'PENDING',approved:false,state:'OPEN'})
 remote.state='CLOSED'
 await next.handle(request('older'))
 assert.equal((await next.store.current()).state[1].state,'CLOSED')
 remote.state='MERGED'
 await next.reconcile()
 assert.equal((await next.store.current()).state[1].state,'MERGED')
 next.store.close()
})

test('revocation during read clears approval and permits authorized retry',async t=>{
 const {remote,handle,store,reconcile}=await setup(t)
 await reconcile()
 remote.delay=()=>{remote.installationId='10'}
 assert.equal(await handle(request('x')),503)
 assert.equal((await store.current()).state,null)
 assert.equal(await store.seen('x'),false)
 remote.delay=null
 remote.installationId='9'
 assert.equal(await handle(request('x')),204)
 store.close()
})

test('two connections fence slow A and roll back its delivery claim before retry',async t=>{
 const {remote,handle,open,store}=await setup(t)
 const other=await open()
 const started=Promise.withResolvers(),resume=Promise.withResolvers()
 remote.delay=()=>{started.resolve();return resume.promise}
 const slow=handle(request('slow'))
 await started.promise
 remote.delay=null
 remote.head='B'
 await other.handle(request('fast'))
 resume.resolve()
 assert.equal(await slow,204)
 assert.equal(remote.reads,3)
 assert.equal((await store.current()).state[1].approved,false)
 assert.equal(await store.seen('slow'),true)
 store.close()
 other.store.close()
})

test('issue and PR state enums use distinct GraphQL response names and preserve edits',async()=>{
 const jobs=[{issue:'https://github.com/org/repo/issues/2',pr:'https://github.com/org/repo/pull/1'}]
 const updatedAt='2026-12-24T12:00:00Z'
 const result=await readRemote(selection,jobs,'fake',async(_,options)=>{
  const {query,variables}=JSON.parse(options.body)
  assert.match(query,/on Issue\s*\{\s*issueState:\s*state\b/)
  assert.match(query,/on PullRequest\s*\{\s*state\b/)
  const issueOrPullRequest=variables.number===2?{issueState:'CLOSED',updatedAt}:{
   state:'MERGED',updatedAt,headRefOid:'B',commits:{nodes:[{commit:{oid:'B'}}]}
  }
  return {ok:true,json:async()=>({data:{repository:{databaseId:8,issueOrPullRequest}}})}
 })
 assert.deepEqual(result[2],{state:'CLOSED',updatedAt})
 assert.deepEqual(result[1],{state:'MERGED',updatedAt,head:'B',checks:'UNKNOWN',approved:false})
})
