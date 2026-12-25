import {authorize,Denied} from './modules/authorization.mjs'
import {executor} from './modules/executor.mjs'
import {openHistory,feed,recover} from './modules/history.mjs'
import {accept,dispatcher,queue,launch,fencedStore} from './modules/workflows.mjs'
import {randomUUID} from 'node:crypto'
import {meetings} from './meetings.mjs'
import http from 'node:http'
import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const port=Number(process.env.PORT||4388),host='127.0.0.1:'+port, repo=process.env.HQ_REPO, publish=!!repo&&process.env.HQ_PUBLISH==='yes', mode=process.env.HQ_TEAM==='yes'&&!repo?'Local team':repo?(publish?'GitHub':'Codex'):'Rehearsal'
fs.mkdirSync('.runs',{recursive:true})
const store=await openHistory(JSON.stringify([mode,repo]),process.env.HQ_HISTORY==='postgres')
const latest=await store.latest()
const resumable=mode!=='Local team'&&latest?.state.steps&&['Running','Paused'].includes(latest.state.status)
const previous=resumable?latest:await recover(store)
let s=previous?.state??{status:'Ready',log:[],jobs:[],seats:Array(8).fill('Standby')}
const events=feed(fencedStore(store,previous),{...s,mode,repo})
if(repo&&(!/^[\w.-]+\/[\w.-]+$/.test(repo)||s.repo&&s.repo!==repo))throw Error('Use owner/name and a separate installation per repository')
let temporalHandle,control,starting,busy=false
async function emit(){
 try { await events.emit(String(s.start??0),{...s,mode,repo}) }
 catch(error){control?.abort(error);throw error}
}
function say(i,msg,state){s.seats[i]=state;s.log.push({i,msg,t:Date.now()});return emit()}
async function gate(){while(s.status==='Paused'){control.signal.throwIfAborted();await new Promise(r=>setTimeout(r,200))}control.signal.throwIfAborted()}
const lines=[
[0,'Let’s build the uptime monitor. Users need to add a URL and see its latest status.','Refining scope'],
[1,'Three slices can run in parallel. Use a shared status contract with up, down and pending states.','Designing API'],
[2,'I’ll take the dashboard. @James can you include latency in milliseconds?','Building dashboard'],
[3,'Yes, latencyMs will be nullable when a probe times out.','Writing endpoints'],
[4,'I’ll handle scheduled probes and prevent overlapping runs.','Building worker'],
[5,'@Alex I’ll cover empty, pending and offline states.','Planning UI tests'],
[6,'I’m checking invalid URLs and timeout responses against the contract.','Testing API'],
[7,'I’ll simulate a slow response across two polling intervals.','Testing worker'],
[0,'Timeouts should display “Unavailable”. Zero would imply an instant response.','Criteria ready'],
[2,'Updated the latency label. @Emma ready for another pass.','Awaiting QA'],
[3,'Response schema and validation are ready for review.','Awaiting QA'],
[4,'Added a lock for each monitor. Please check the retry path.','Awaiting QA'],
[5,'All three display states and the timeout label look good.','Passed'],
[6,'Invalid URLs return 422. Timeout responses include null latency.','Passed'],
[7,'No duplicate probes during the slow response test.','Passed'],
[1,'Reviewed all three changes. The contracts match. Drafts are ready.','Reviewed']]
async function demo(){
 if(!s.jobs.length)s.jobs=['Monitor dashboard','Status endpoint','Probe scheduler'].map(title=>({title,state:'Ready'}))
 for(let n=s.cursor??0;n<=lines.length;n++){
 if(s.wakeAt)await new Promise(r=>setTimeout(r,Math.max(0,s.wakeAt-Date.now())))
 if(n===lines.length)return
 await gate()
 if(n>=2&&n<=4)s.jobs[n-2].state='Building'
 if(n>=9&&n<=11)s.jobs[n-9].state='QA'
 if(n>=12&&n<=14)s.jobs[n-12].state='Review'
 if(n===15)s.jobs.forEach(j=>j.state='Mock PR')
 s.cursor=n+1
 s.wakeAt=Date.now()+Number(process.env.STEP_MS||3200)
 await say(...lines[n])
 }}
async function cmd(cwd,bin,...args){
 await gate()
 const call=promisify(execFile)(bin,args,{cwd,signal:control.signal,timeout:900000,maxBuffer:8000000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}})
 call.child.stdin.end();return (await call).stdout.trim()
}
async function remoteGit(cwd){
 await gate()
 return async (auth,...args)=>{
  await promisify(execFile)('git',['-c','core.hooksPath=/dev/null',...args],{
   cwd,signal:control.signal,timeout:900000,env:{PATH:process.env.PATH,
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',...auth}})
 }
}
async function real(){
 await gate()
 const access=await authorize({repo,id:process.env.HQ_REPO_ID,project:process.env.HQ_PROJECT_ID})
 const dispatch=dispatcher({emit,gate,signal:control.signal})
 const workers=executor({image:process.env.HQ_WORKER_IMAGE,scope:process.cwd()})
 await workers.recover()
 const root=process.cwd()+'/.runs/'+s.start
 fs.mkdirSync(root,{recursive:true})
 const sha=s.sha??=access.sha
 const base=await dispatch(s,'checkout',async generation=>{
  const path=root+'/source-'+generation
  fs.mkdirSync(path)
  await access.clone(await remoteGit(path))
  await cmd(path+'/base','git','checkout','--detach',sha)
  return path+'/base'
 })
 function ask(owner,dir,i,task,state,write=false,lease){
 return dispatch(owner,state,async generation=>{
 if(write){
  dir=root+'/lane'+owner.index+'-'+generation
  await cmd(root,'git','clone','--no-local',base,dir)
  await cmd(dir,'git','switch','-c','agenthq/'+s.start+'-'+owner.index)
  if(lease&&owner.temporalLease!==lease)throw Error('Stale assignment')
  owner.dir=dir
 }
 await gate();await say(i,state+'…',state)
 const attempt=workers.start({dir,sha,write,signal:control.signal,prompt:
 'You are '+['Sophia PO','Atlas architect','Alex UI developer','James backend developer','Leo integration developer','Emma functional QA','Oliver API QA','Mia E2E QA'][i]+'. Do not commit, push, publish, access secrets or invoke gh. Reply for the team in under 180 words. '+task})
 const msg=await attempt.done
 await gate()
 return {msg,i}
 },{lease}).then(async result=>{
  if(lease)return {...result,leaseGeneration:lease.leaseGeneration}
  return reportStep(owner,state,result)
 })
 }
 async function reportStep(owner,state,result){
  const step=owner.steps[state]
  if(!step.reported){
   step.reported=true
   await say(result.i,result.msg,'Reported')
  }
  return result.msg
 }
 const plan=await ask(s,base,0,'Return ONLY a JSON array of exactly three strings, independent UI, backend and integration tickets in that order. Include acceptance tests in each. Brief: '+s.brief,'Planning')
 const items=JSON.parse(plan)
 if(!Array.isArray(items)||items.length!==3||items.some(x=>typeof x!=='string'||!x.trim()))throw Error('Invalid plan')
 if(!s.jobs.length)s.jobs=items.map((title,index)=>({title,index,state:'Ready',leaseGeneration:0}))
 const design=await ask(s,base,1,'Define contracts and file ownership for '+plan,'Designing')
 async function implement(j,k,seat,lease){
 await gate()
 if(publish){
  j.issue=await dispatch(j,'issue',()=>access.issue(j.title.slice(0,90),j.title+'\n'+design),{once:true})
 }
 if(!j.steps?.Implementing?.result)j.state='Building'
 return ask(j,null,seat+2,'Implement and test only this ticket: '+j.title+'\nContract: '+design,'Implementing',true,lease)
 }
 async function verify(j,seat,report,lease){
 const dir=j.dir
 await cmd(dir,'git','add','-A')
 if(!await cmd(dir,'git','diff','--cached','--stat'))throw Error('Empty diff')
 if(lease&&j.temporalLease!==lease)throw Error('Stale assignment')
 j.state='QA'
 const qa=await ask(j,dir,seat+5,'Inspect staged diff and run relevant tests. Start with PASS only if verified, otherwise FAIL. Include evidence. '+j.title+'\n'+report,'Verifying',false,lease)
 if(lease)return qa
 return finishQA(j,qa)
 }
 async function finishQA(j,qa){
 if(!/^PASS\b/.test(qa))throw Error('QA rejected')
 j.state='Review';await emit()
 return qa
 }
 async function reviewJob(j,k,qa,lease){
 const dir=j.dir
 const review=await ask(j,dir,1,'Review staged diff. Begin APPROVE only if safe and correct. Ticket: '+j.title+' QA: '+qa,'Reviewing '+(k+1),false,lease)
 if(lease)return review
 return finishReview(j,k,qa,review)
 }
 async function finishReview(j,k,qa,review){
 const dir=j.dir,b='agenthq/'+s.start+'-'+k
 if(!/^APPROVE\b/.test(review)){j.state='Blocked';return}
 if(publish){
 j.pr=await dispatch(j,'publish',async()=>{
 await cmd(dir,'git','commit','-m',j.title.slice(0,90))
 const staging=root+'/publish-'+k
 await cmd(root,'git','clone','--bare','--no-local','--single-branch','--branch',b,dir,staging)
 await access.push(await remoteGit(staging),b)
 await gate()
 return access.draft(b,j.title.slice(0,90),'Closes '+j.issue+'\n'+qa+'\n'+review)
 },{once:true})
 j.state='Draft PR'
 }else j.state='Local diff'
 await emit()
 }
 if(s.temporal){
  const {runProject}=await import('./modules/temporal-runtime.mjs')
  const results=await runProject(s,control.signal,handle=>{temporalHandle=handle},async(k,lease)=>{
   await gate()
   const j=s.jobs[k]
   if(lease.leaseGeneration<=(j.temporalLease?.leaseGeneration??0))throw Error('Stale assignment')
   j.temporalLease=lease
   await emit()
   if(j.temporalLease!==lease)throw Error('Stale assignment')
   if(lease.phase==='Implementing')return implement(j,k,k,lease)
   if(lease.phase==='Verifying')return verify(j,k,j.steps.Implementing.result.msg,lease)
   if(lease.phase==='Reviewing')return reviewJob(j,k,j.steps.Verifying.result.msg,lease)
   throw Error('Invalid phase')
  },async(k,lease,proposal)=>{
   await gate()
   const j=s.jobs[k],current=j.temporalLease
   const {phase,leaseGeneration}=lease
   const key=phase==='Reviewing'?'Reviewing '+(k+1):phase
   const step=j.steps[key]
   if(current?.id!==lease.id||current.phase!==phase||current.leaseGeneration!==leaseGeneration||
      proposal.leaseGeneration!==leaseGeneration||step?.leaseGeneration!==proposal.generation)throw Error('Stale verdict')
   if(step.status!=='Complete'){
    if(!accept(j,key,proposal.generation,proposal.result))throw Error('Stale verdict')
    await emit()
   }
   const msg=await reportStep(j,key,step.result)
   if(phase==='Verifying'){
    if(!/^PASS\b/.test(msg))return {accepted:false}
    await finishQA(j,msg)
   }
   if(phase==='Reviewing')await finishReview(j,k,j.steps.Verifying.result.msg,msg)
   return {accepted:j.state!=='Blocked'}
  })
  results.forEach(({state},k)=>{if(state==='Blocked')s.jobs[k].state='Blocked'})
  return
 }
 const results=await queue(s.jobs,async(j,k,seat)=>{
  try{return {j,k,qa:await verify(j,seat,await implement(j,k,seat))}}
  catch(error){if(!control.signal.aborted)j.state='Blocked';throw error}
 })
 for(const result of results){
  if(result.status==='rejected'){if(!control.signal.aborted)await say(1,'Lane blocked. Check clone, model, diff and QA results.','Blocked');continue}
  const {j,k,qa}=result.value
  try{await reviewJob(j,k,qa)}
  catch(error){
   if(control.signal.aborted)throw error
   j.state='Blocked'
  }
 }
}
async function start(brief,run=launch(s,randomUUID(),brief,busy)){
 const prior=s
 busy=true;control=new AbortController()
 temporalHandle=undefined
 if(run)s={...run,mode,temporal:!!repo&&process.env.HQ_TEMPORAL==='yes',repo,brief,status:'Running',log:[],jobs:[],seats:Array(8).fill('Queued')}
 starting=emit()
 try{await starting}catch(error){
  if(error.duplicate){s=prior;busy=false}
  throw error
 }
 ;(mode==='Local team'?meetings(s,control.signal,gate,emit):repo?real():demo()).then(gate).then(()=>{s.status=s.jobs.some(j=>j.state==='Blocked')?'Blocked':'Complete'}).catch(async e=>{
 if(events.failed)throw e
 if(!control.signal.aborted){s.status='Blocked';await say(0,e instanceof Denied?e.message:'Run failed at '+(e.path||'workflow')+'. Check credentials, repository and worker output.','Blocked')}
 }).then(async()=>{
 s.end=Date.now()
 await emit()
 busy=false
 }).catch(()=>console.error('Workflow halted. Recover history and restart coordinator.'))
}
if(resumable)await start(s.brief,null)
if(mode==='Local team'&&process.env.HQ_KICKOFF==='yes'&&(!s.start||s.status==='Stopped'))await start('Meeting tools')
http.createServer(async(req,res)=>{
 if(req.headers.host!==host){res.writeHead(403);return res.end()}
 if(events.failed){res.writeHead(503);return res.end('History unavailable')}
 if(req.url.split('?')[0]==='/events'){
 const params=new URL(req.url,'http://'+host).searchParams
 const id=req.headers['last-event-id']??params.get('cursor')??'0'
 const match=/^(?:(\d+):)?(\d+)$/.exec(id)
 const run=match?.[1]??params.get('run')??undefined
 if(!match||!Number.isSafeInteger(Number(match[2]))||(run!==undefined&&!/^\d+$/.test(run))){
 res.writeHead(400);return res.end()
 }
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
 res.flushHeaders?.()
 const subscription=events.subscribe(run,Number(match[2]),event=>{
 const prefix=event.run_id&&req.method==='GET'?'id: '+event.run_id+':'+event.sequence+'\n':''
 res.write(prefix+'data: '+JSON.stringify(event.state)+'\n\n')
 },()=>res.end())
 res.on('close',subscription.close)
 return subscription.ready.catch(()=>res.end())
 }
 if(req.method==='POST'&&req.headers.origin==='http://'+host){
 let body='';for await(const part of req){body+=part;if(body.length>16000){res.writeHead(413);return res.end()}}
 try {
 if(events.failed)throw Error('History unavailable')
 if(req.url==='/start'&&(!repo||body.trim())){
  const id=req.headers['idempotency-key']??randomUUID()
  if(!/^[a-zA-Z0-9._:-]{1,128}$/.test(id)){res.writeHead(400);return res.end()}
  const run=launch(s,id,body,busy)
  if(!run){res.writeHead(409);return res.end()}
  if(run.requests)await start(body,run)
  else await starting
  return res.end(String(run.start))
 }
 else if(req.url==='/pause'&&s.status==='Running')s.status='Paused'
 else if(req.url==='/resume'&&s.status==='Paused')s.status='Running'
 else if(req.url==='/stop'&&busy){s.status='Stopped';control.abort()}
 else {res.writeHead(409);return res.end()}
 if(req.url!=='/start')await emit()
 if(temporalHandle && ['/pause','/resume'].includes(req.url))await temporalHandle.signal(req.url.slice(1))
 return res.end()
 }catch(error){
  if(error.duplicate){
   if(error.start)return res.end(error.start)
   res.writeHead(409);return res.end()
  }
  res.writeHead(503);return res.end('History unavailable')
 }
 }
 if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync('public/index.html'))}
 res.writeHead(404);res.end()
}).listen(port,'127.0.0.1',()=>console.log('http://'+host))
