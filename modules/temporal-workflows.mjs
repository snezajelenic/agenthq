// Optional Temporal worker entry point. Keep Node-only coordinator imports out
// of the deterministic workflow sandbox.
import {condition,defineSignal,isCancellation,proxyActivities,setHandler,sleep,startChild,workflowInfo} from '@temporalio/workflow'

export const pause=defineSignal('pause')
export const resume=defineSignal('resume')
const {performStep}=proxyActivities({
 startToCloseTimeout:'16 minutes', retry:{maximumAttempts:1}
})

export async function storyWorkflow(story){
 let paused=false,leaseGeneration=0
 setHandler(pause,()=>{paused=true})
 setHandler(resume,()=>{paused=false})
 let result
 for(const phase of ['Implementing','Verifying','Reviewing']){
  for(let attempt=1;attempt<=3;attempt++){
   await condition(()=>!paused)
   try{
    const lease={id:workflowInfo().workflowId,phase,leaseGeneration:++leaseGeneration}
    const reply=await performStep({story,lease,previous:result})
    if(reply.leaseGeneration!==leaseGeneration)throw Error('Stale verdict')
    await condition(()=>!paused)
    result=reply
    break
   }catch(error){
    if(isCancellation(error))throw error
    if(attempt===3)return {state:'Blocked',phase}
    await sleep(1000*2**(attempt-1))
   }
  }
  if(!result.accepted)return {state:'Blocked',phase,result}
 }
 return {state:'Complete',result}
}

export async function projectWorkflow(stories){
 const children=new Set(),results=[]
 let paused=false,next=0
 function change(value){
  paused=value
  return Promise.all([...children].map(child=>child.signal(value?pause:resume)))
 }
 setHandler(pause,()=>change(true))
 setHandler(resume,()=>change(false))
 async function lane(){
  while(true){
   await condition(()=>!paused)
   if(next>=stories.length)return
   const index=next++
   const child=await startChild(storyWorkflow,{
    workflowId:workflowInfo().workflowId+'/'+index,args:[stories[index]]
   })
   children.add(child)
   try{
    if(paused)await child.signal(pause)
    results[index]=await child.result()
   }finally{children.delete(child)}
  }
 }
 await Promise.all([lane(),lane(),lane()])
 return results
}
