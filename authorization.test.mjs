import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {authorize,Denied} from './modules/authorization.mjs'

const selected={repo:'team/AgentHQ',id:'1',project:'P1'}
const grant={...selected,branch:'main',sha:'a'.repeat(40),token:'private-test-value',
 expiresAt:200000,grants:{contents:true,issues:true,projects:true,draftPR:true}}
const open=lookup=>authorize(selected,lookup,()=>0)

test('real denies PulseOps before any subprocess or workspace creation',async()=>{
 const source=readFileSync(new URL('./server.mjs',import.meta.url),'utf8')
 const starts=[],requests=[]
 const start=(...args)=>{starts.push(args);throw Error('unexpected start')}
 const run=vm.runInNewContext(source.slice(source.indexOf('async function remoteGit('),source.search(/^(?:async )?function start\(/m))+'\nreal',{
  repo:'team/PulseOps',process:{env:{HQ_REPO_ID:'2',HQ_PROJECT_ID:'P1'}},
  gate:async()=>{},dispatcher:start,executor:start,cmd:start,execFile:start,fs:{mkdirSync:start},
  authorize:selection=>authorize(selection,q=>{requests.push(q.repo);return grant},()=>0)
 })
 await assert.rejects(run(),Denied)
 assert.deepEqual(requests,['team/PulseOps'])
 assert.deepEqual(starts,[])
})
test('identity, project, default branch and SHA fail closed',async()=>{
 for(const patch of [{id:'2'},{project:'P2'},{branch:''},{sha:'main'}, {sha:'0'.repeat(40)}])
  await assert.rejects(open(()=>({...grant,...patch})),Denied)
})
test('all missing grants are reported',async()=>{
 await assert.rejects(open(()=>({...grant,grants:{}})),/contents, issues, projects, draftPR/)
})
test('refresh before clone, pin SHA and latch revocation without leaking secrets',async()=>{
 let calls=0,starts=0
 const access=await open(()=>{
  if(++calls===2)return {...grant,expiresAt:50000}
  if(calls===3)return {...grant,token:'fresh',sha:'b'.repeat(40)}
  if(calls===4)throw Error(grant.token)
  return grant
 })
 assert.equal(access.sha,grant.sha)
 assert.ok(!JSON.stringify(access).includes(grant.token))
 await access.clone((env,...args)=>{
  starts++
  assert.equal(env.GIT_CONFIG_VALUE_1,'Authorization: Basic '+Buffer.from('x-access-token:fresh').toString('base64'))
  assert.ok(args.includes('https://github.com/team/AgentHQ.git'))
 })
 assert.equal(starts,1)
 await assert.rejects(access.push(()=>starts++,'lane'),e=>e instanceof Denied&&!e.message.includes(grant.token))
 await assert.rejects(access.push(()=>starts++,'lane'),Denied)
 assert.equal(calls,4)
 assert.equal(starts,1)
})

test('revocation during a pause prevents the queued push from starting',async()=>{
 const source=readFileSync(new URL('./server.mjs',import.meta.url),'utf8')
 let revoked=false,starts=0
 const access=await open(()=>revoked?null:grant)
 const push=source.match(/await access\.push\(.*\)/)[0]
 const run=vm.runInNewContext(source.slice(source.indexOf('async function remoteGit('),source.indexOf('async function real('))+
  '\n(async()=>{'+push+'})',{
  access,staging:'stage',b:'lane',control:{},process:{env:{}},
  promisify:fn=>fn,execFile:()=>{starts++},
  gate:async()=>{
   revoked=true
   await assert.rejects(access.clone(()=>{starts++}),Denied)
  }
 })
 const result=await run().catch(error=>error)
 assert.equal(starts,0)
 assert.ok(result instanceof Denied)
})
