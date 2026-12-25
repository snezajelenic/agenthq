import test from 'node:test'
import assert from 'node:assert/strict'
import {authorize} from './modules/authorization.mjs'
import {reconcile,publicationJobs,Clarification} from './modules/reconciliation.mjs'

const job={id:'A05',title:'Backlog'}
const closed={number:5,html_url:'https://github.com/team/repo/issues/5',state:'closed',
 labels:['human'],body:'Owner note\n<!-- agenthq:A05 -->'}
const etag=issue=>'"'+Buffer.from(issue.body).toString('base64')+'"'
async function fixture(t,rows,errors=[],options={}){
 const calls=[],ledger={},snapshots=[]
 t.mock.method(globalThis,'fetch',async(url,{method,body,headers})=>{
  const path=new URL(url)
  const n=Number(path.pathname.split('/').at(-1))
  const page=Number(path.searchParams.get('page'))
  calls.push(method+(page||''))
  if(page){
   assert.equal(path.searchParams.get('state'),'all')
   return Response.json(rows.slice((page-1)*100,page*100))
  }
  if(method==='POST'){
   const error=errors.shift()
   if(typeof error==='number')return new Response(null,{status:error})
   if(error!=='invisible')rows.push({...closed,...JSON.parse(body),state:'open'})
   if(error)throw Error('timeout')
   return Response.json(rows.at(-1))
  }
  const issue=rows.find(r=>r.number===n)
  if(method==='PATCH'){
   assert.deepEqual(Object.keys(JSON.parse(body)),['body'])
   options.beforePatch?.(issue)
   const expected=new Headers(headers).get('if-match')
   if(expected&&expected!==etag(issue))return new Response(null,{status:412})
   Object.assign(issue,JSON.parse(body))
  }
  return Response.json(issue,{headers:options.headers??{etag:etag(issue)}})
 })
 const selected={repo:'team/repo',id:'1',project:'P1'}
 const api=await authorize(selected,()=>({...selected,branch:'main',sha:'a'.repeat(40),
  token:'fixture',expiresAt:200000,grants:{contents:true,issues:true,projects:true,draftPR:true}}),()=>0)
 return {calls,ledger,snapshots,run:(jobs=[{...job}],state=ledger,gate)=>reconcile(api,jobs,'Design',state,
  ()=>snapshots.push(structuredClone(state)),gate)}
}

test('second page closed issue retains human text, status and labels across revisions',async t=>{
 const issue={...closed}
 const rows=[...Array.from({length:100},(_,i)=>({...closed,number:i+10,pull_request:{}})),issue]
 const {run,calls,ledger}=await fixture(t,rows)
 await run()
 issue.body+='\nOwner follow-up'
 await run([{...job,title:'Reworded'}])
 await run([{...job,title:'Reworded'}])
 assert.deepEqual(calls,['GET1','GET2','GET','PATCH','GET1','GET2','GET','PATCH','GET1','GET2'])
 assert.ok(issue.body.startsWith(closed.body)&&issue.body.endsWith('Owner follow-up'))
 assert.match(issue.body,/Reworded/)
 assert.equal(issue.state,'closed')
 assert.deepEqual(issue.labels,['human'])
 assert.equal(ledger.A05.url,closed.html_url)
})

test('rate limit and lost create response both force a fresh scan',async t=>{
 const rows=[],jobs=[{...job}]
 const {run,calls,snapshots,ledger}=await fixture(t,rows,[429,'timeout'])
 await run(jobs)
 assert.deepEqual(calls,['GET1','POST','GET1','POST','GET1'])
 assert.equal(rows.length,1)
 assert.equal(snapshots.at(-2).A05.actionId,jobs[0].actionId)
 assert.equal(ledger.A05.number,5)
 assert.equal(jobs[0].issue,closed.html_url)
})

test('a rejected creation clears the checkpoint before a corrected reimport',async t=>{
 const rows=[]
 const {run,calls,snapshots,ledger}=await fixture(t,rows,[422])
 await assert.rejects(run(),{code:'CREATE_REJECTED'})
 assert.equal(snapshots[0].A05.pending,true)
 assert.deepEqual(snapshots.at(-1),{})
 assert.deepEqual(ledger,{})
 const state=structuredClone(snapshots.at(-1))
 const corrected={...job,title:'Corrected'}
 await run([corrected],state)
 await run([{...corrected}],state)
 assert.deepEqual(calls,['GET1','POST','GET1','POST','GET1'])
 assert.equal(rows.length,1)
 assert.equal(rows[0].title,corrected.title)
 assert.equal(state.A05.url,closed.html_url)
})

for(const status of [408,503]){
 test('HTTP '+status+' leaves an uncertain creation pending across restart',async t=>{
  const {run,calls,snapshots}=await fixture(t,[],[status])
  await assert.rejects(run(),Clarification)
  await assert.rejects(run(undefined,structuredClone(snapshots.at(-1))),Clarification)
  assert.equal(calls.filter(c=>c==='POST').length,1)
 })
}

test('restart cannot duplicate an unconfirmed creation',async t=>{
 const {run,calls,ledger}=await fixture(t,[],['invisible'])
 await assert.rejects(run(),Clarification)
 await assert.rejects(run(undefined,structuredClone(ledger)),Clarification)
 assert.equal(calls.filter(c=>c==='POST').length,1)
})

test('explicit reference binds once and survives marker removal',async t=>{
 const issue={...closed,body:'manual'}
 const {run,ledger}=await fixture(t,[issue])
 const jobs=publicationJobs([job,{id:'B'},{id:'C'}],'[A05] #5 Work\n[B] Two\n[C] Three')
 await run([jobs[0]])
 issue.body='revised manual text'
 await run(undefined,structuredClone(ledger))
 assert.match(issue.body,/^revised manual text\n\n<!-- agenthq:A05 -->/)
})

test('conflicting IDs, splits, merges and missing references stop before writes',async t=>{
 const rows=[closed,{...closed,number:6,body:'manual'}]
 const {run,calls}=await fixture(t,rows)
 for(const jobs of [[job,job],[{...job,issueNumber:6}],[{...job,issueNumber:9}],
  [job,{...job,id:'B',issueNumber:5}],[{...job,issueNumber:6,id:'B'},{...job,id:'C',issueNumber:6}]])
  await assert.rejects(run(jobs),Clarification)
 rows.push({...closed,number:7})
 await assert.rejects(run(),Clarification)
 assert.ok(calls.every(c=>c==='GET1'))
})

test('an owner edit between GET and PATCH survives a stale import and subsequent rerun',async t=>{
 const issue={...closed}
 const options={beforePatch(row){row.body+='\nConcurrent note'}}
 const {run,calls,ledger}=await fixture(t,[issue],[],options)
 await assert.rejects(run(),Clarification)
 assert.deepEqual(calls,['GET1','GET','PATCH'])
 assert.equal(issue.body,closed.body+'\nConcurrent note')
 assert.deepEqual(ledger,{})
 delete options.beforePatch
 await run()
 assert.ok(issue.body.startsWith(closed.body+'\nConcurrent note\n\n'))
 assert.match(issue.body,/Design/)
})

test('missing or weak issue validators prevent unconditional writes',async t=>{
 const options={headers:{}}
 const {run,calls}=await fixture(t,[{...closed}],[],options)
 for(const headers of [{},{etag:'W/"weak"'},{etag:'*'}]){
  options.headers=headers
  await assert.rejects(run(),Clarification)
 }
 assert.ok(!calls.includes('PATCH'))
})

for(const ref of ['#5 #6','# 5','#5 #5','#5x','#5.2','#0','#9007199254740992','Work #5']){
 test('clarify '+ref+' before any issue request',async t=>{
  const {run,calls,snapshots}=await fixture(t,[{...closed,body:'Owner note'}])
  const items=[{id:'B',title:'Two'},job,{id:'C',title:'Three'}]
  const brief='[B] Two\n[A05] '+ref+' Backlog\n[C] Three'
  await assert.rejects(async()=>run(publicationJobs(items,brief)),Clarification)
  assert.deepEqual(calls,[])
  assert.deepEqual(snapshots,[])
 })
}

test('indented duplicate story references require clarification',()=>{
 for(const indent of ['  ','\t']){
  const brief='[A05] #5 Work\n[B] Two\n'+indent+'[A05] #6 Other\n[C] Three'
  assert.throws(()=>publicationJobs([job,{id:'B'},{id:'C'}],brief),Clarification)
 }
})

test('cancellation after pending checkpoint permits creation on restart',async t=>{
 const {run,calls,snapshots,ledger}=await fixture(t,[])
 const cancel=()=>{if(snapshots.at(-1)?.A05?.pending)throw Error('cancelled')}
 await assert.rejects(run(undefined,ledger,cancel),/cancelled/)
 assert.deepEqual(calls,['GET1'])
 assert.equal(snapshots[0].A05.pending,true)
 assert.deepEqual(snapshots.at(-1),{})
 await run(undefined,structuredClone(snapshots.at(-1)))
 assert.deepEqual(calls,['GET1','GET1','POST'])
 assert.equal(snapshots.at(-1).A05.number,5)
})

test('ambiguous managed delimiters block the whole batch and preserve owner notes',async t=>{
 const issue={...closed}
 const {run,calls,snapshots}=await fixture(t,[issue])
 const start='<!-- agenthq-managed:start -->',end='<!-- agenthq-managed:end -->'
 for(const section of [
  [start,'old','<!--agenthq-managed:end -->','Owner follow-up','<!-- agenthq-managed:start-->','old',end],
  ['<!--  agenthq-managed:start -->','old','<!-- agenthq-managed:end  -->'],
  [start,'<!-- agenthq-managed:stop -->','Owner follow-up',end],
  [end,start],[start],[start,end,start,end]
 ]){
  const original=[closed.body,...section].join('\n')
  issue.body=original
  await assert.rejects(run([{id:'B',title:'New'},job]),Clarification)
  assert.equal(issue.body,original)
  assert.deepEqual(calls.splice(0),['GET1'])
  assert.deepEqual(snapshots,[])
 }
})

test('spaced story marker on a closed issue cannot create a duplicate',async t=>{
 const rows=[{...closed,body:'Owner note\n<!-- agenthq: A05 -->'}]
 const {calls,run,ledger}=await fixture(t,rows)
 await run()
 assert(!calls.includes('POST'))
 assert.equal(rows.length,1)
 assert.equal(rows[0].state,'closed')
 assert.equal(ledger.A05.url,closed.html_url)
})
