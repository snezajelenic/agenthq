import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'

// One ordered feed per coordinator. Fence the entire snapshot, including logs
// and queue transitions, against another coordinator taking over the same run.
export function fencedStore(store,previous){
 let run=previous?.run_id, sequence=Number(previous?.sequence??0)
 return {...store,async append(id,state){
  const event=await store.append(id,state,id===run?sequence:0)
  run=id
  sequence=Number(event.sequence)
  return event
 }}
}

export function launch(previous,requestId,brief,busy,now=Date.now()){
 const digest=value=>createHash('sha256').update(value).digest('hex')
 const key=digest(requestId),input=digest(brief)
 const requests=previous.requests??[]
 const known=requests.find(r=>r.key===key)
 if(known)return known.input===input?{start:known.start}:null
 if(busy)return null
 const start=Math.max(now,(previous.start??0)+1)
 return {start,requests:[...requests,{key,input,start}],steps:{},leaseGeneration:0}
}

export function accept(owner,key,leaseGeneration,result){
 const step=owner.steps?.[key]
 if(owner.leaseGeneration!==leaseGeneration||step?.status!=='Running'||step.leaseGeneration!==leaseGeneration)return false
 Object.assign(step,{status:'Complete',result})
 return true
}

export function dispatcher({emit,gate,signal,sleep=delay}){
 return async function dispatch(owner,key,work,{once=false,lease}={}){
  function check(){
   if(lease && owner.temporalLease!==lease)throw Error('Stale assignment')
  }
  check()
  owner.steps??={}
  let step=owner.steps[key]
  if(step?.status==='Complete')return lease?{generation:step.leaseGeneration,result:step.result}:step.result
  const limit=once?1:3
  while((step?.attempt??0)<limit){
   if(step?.retryAt)await sleep(Math.max(0,step.retryAt-Date.now()),undefined,{signal})
   await gate()
   check()
   if(owner.steps[key]!==step)throw Error('Superseded attempt')
   const leaseGeneration=(owner.leaseGeneration??0)+1
   if(!Number.isSafeInteger(leaseGeneration))throw Error('Invalid generation')
   owner.leaseGeneration=leaseGeneration
   step=owner.steps[key]={attempt:(step?.attempt??0)+1,leaseGeneration,status:'Running'}
   await emit()
   await gate()
   check()
   let result
   try {result=await work(leaseGeneration)}
   catch(error){
    check()
    signal.throwIfAborted()
    if(owner.steps[key]!==step)throw Error('Superseded attempt')
    step.status='Failed'
    if(step.attempt<limit)step.retryAt=Date.now()+1000*2**(step.attempt-1)
    await emit()
    if(step.attempt===limit)throw error
    continue
   }
   await gate()
   check()
   if(lease)return {generation:leaseGeneration,result}
   if(!accept(owner,key,leaseGeneration,result))throw Error('Stale verdict')
   await emit()
   return result
  }
  throw Error('Attempt limit reached or uncertain external action')
 }
}

export async function queue(jobs,visit){
 let next=0
 const results=[]
 await Promise.all(Array.from({length:Math.min(3,jobs.length)},async(_,seat)=>{
  while(next<jobs.length){
   const index=next++, job=jobs[index]
   // Publication can be durable before the coordinator records Draft PR.
   const publication=job.steps?.publish
   if(publication?.status==='Complete'){
    job.pr=publication.result
    job.state='Draft PR'
    continue
   }
   if(['Blocked','Local diff','Draft PR'].includes(job.state))continue
   try{results[index]={status:'fulfilled',value:await visit(job,index,seat)}}
   catch(reason){results[index]={status:'rejected',reason}}
  }
 }))
 return results.filter(Boolean)
}
