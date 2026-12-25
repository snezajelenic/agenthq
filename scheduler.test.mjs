// Integration check with deterministic GitHub, git and worker fixtures.
// The local test has no network access requirements and never publishes.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {autopilot} from './autopilot.mjs'
test('green PR gets 3 approvals, exact-head merge, closure and next eligible batch',async()=>{
 const root=fs.mkdtempSync(path.join(process.cwd(),'.fixture-'))
 const original=process.env.PATH
 const main='a'.repeat(40),head='b'.repeat(40),branch='agenthq/4-999'
 const dir=process.cwd()+'/.runs/999/lane0'
 const created=!fs.existsSync(dir)
 if(created)fs.mkdirSync(dir,{recursive:true})
 const job={n:4,dir,branch,body:'approved brief',title:'Recovery',sha:head,base:main,pr:'https://github.com/snezajelenic/agenthq/pull/33',k:0,id:'item'}
 const state={auto:{records:{4:job},batch:0,enabled:true,merge:true},log:[],jobs:[job],seats:[],status:'Complete'}
 const launches=[]
 const bin=path.join(root,'fixture')
 fs.writeFileSync(bin,`#!/usr/bin/env node
const fs=require('node:fs'),path=require('node:path')
const name=path.basename(process.argv[1]),args=process.argv.slice(2)
const [a,b]=args
const file=path.join(__dirname,'calls')
fs.appendFileSync(file,[name,...args.slice(0,12)].join(' ')+'\\n')
const json=x=>console.log(JSON.stringify(x))
if(name==='git')console.log(a==='branch'?'agenthq/4-999':'${head}')
else if(name==='codex')console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',phase:'final_answer',text:'PASS confirmed acceptance'}}))
else if(a==='api'&&b==='graphql')json({data:{user:{projectV2:{id:'PVT_kwHOAoOKVc4BxANG',items:{nodes:[{content:{repository:{nameWithOwner:'snezajelenic/agenthq'},number:7,state:'OPEN',title:'[P0 · A07] refine',blockedBy:{nodes:[]}},fieldValueByName:{name:'Todo'}}]}}}}})
else if(a==='api'&&b.endsWith('/commits/main'))json({sha:'${main}'})
else if(a==='api'&&b.includes('/issues/'))json({state:'open',body:'approved brief',issue_dependencies_summary:{blocked_by:0}})
else if(a==='api'&&b.includes('/pulls/'))json({merged:true,head:{sha:'${head}'},merge_commit_sha:'merged'})
else if(a==='api'&&b.includes('/commits/'))json({commit:{tree:{sha:'same'}}})
else if(a==='pr'&&b==='view')json({author:{login:'snezajelenic'},headRefOid:'${head}',headRefName:'${branch}',baseRefOid:'${main}',baseRefName:'main',state:'OPEN',mergeStateStatus:'CLEAN',mergeable:'MERGEABLE',isDraft:!fs.existsSync(file+'ready'),statusCheckRollup:[14,15].map(n=>({workflowName:'AgentHQ integration',name:'verify',conclusion:'SUCCESS',detailsUrl:'https://github.com/snezajelenic/agenthq/actions/runs/'+n+'/job/1'}))})
else if(a==='pr'&&b==='ready')fs.writeFileSync(file+'ready','yes')
else if(!['pr merge','issue close','project item-edit'].includes(a+' '+b))process.exit(2)
`,{mode:0o755})
 for(const name of ['gh','git','codex'])fs.symlinkSync(bin,path.join(root,name))
 process.env.PATH=root+':'+original
 const pilot=autopilot({state:()=>state,emit(){},busy:()=>false,launch:items=>launches.push(items)})
 async function step(){
  pilot.wake()
  await sleep(20)
  for(let i=0;i<500&&pilot.locked();i++)await sleep(25)
  assert(!pilot.locked())
 }
 try{
  state.hold=true
  await step()
  assert(!fs.existsSync(root+'/calls'))
  state.hold=false
  await step()
  const calls=fs.readFileSync(root+'/calls','utf8')
  assert.equal(calls.match(/^codex /gm)?.length,3)
  assert(calls.includes('--match-head-commit '+head))
  assert(calls.includes('gh issue close 4'))
  assert(job.done)
  await step()
  assert.deepEqual(launches,[[7]])
 }finally{
  state.auto.enabled=false
  process.env.PATH=original
  fs.rmSync(root,{recursive:true,force:true})
  if(created)fs.rmdirSync(dir)
 }
})
