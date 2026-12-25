import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

async function sdk(){
 const {Worker}=await import('@temporalio/worker')
 const {Client,WorkflowExecutionAlreadyStartedError}=await import('@temporalio/client')
 const {Context}=await import('@temporalio/activity')
 return {Worker,client:new Client(),WorkflowExecutionAlreadyStartedError,Context}
}

export async function runProject(state,signal,attach,execute,commit){
 const {Worker,client,WorkflowExecutionAlreadyStartedError,Context}=await sdk()
 const project=createHash('sha256').update(JSON.stringify([state.repo,state.mode])).digest('hex')
 const workflowId='agenthq-'+project+'-'+state.requests.at(-1).key
 const taskQueue=workflowId
 function activity(action){
  return async({story:{index},lease,proposal})=>{
   if(!state.jobs[index]||lease.id!==workflowId+'/'+index||!Number.isSafeInteger(lease.leaseGeneration)||lease.leaseGeneration<1)
    throw Error('Invalid assignment')
   signal.throwIfAborted()
   const context=Context.current()
   const timer=setInterval(()=>context.heartbeat(),5000)
   try{
    const result=await action(index,lease,proposal)
    signal.throwIfAborted()
    return result
   }finally{clearInterval(timer)}
  }
 }
 const performStep=activity(execute),commitStep=activity(commit)
 const worker=await Worker.create({taskQueue,workflowsPath:fileURLToPath(new URL('./temporal-workflows.mjs',import.meta.url)),activities:{performStep,commitStep}})
 return worker.runUntil(async()=>{
  let handle
  try{
   handle=await client.workflow.start('projectWorkflow',{workflowId,taskQueue,workflowIdReusePolicy:'REJECT_DUPLICATE',
    args:[state.jobs.map(({index})=>({index}))]})
  }catch(error){
   if(!(error instanceof WorkflowExecutionAlreadyStartedError))throw error
   handle=client.workflow.getHandle(workflowId)
  }
  attach(handle)
  // Losing the history fence must not cancel the successor's workflow.
  const cancel=()=>signal.reason?.name==='AbortError'&&handle.cancel().catch(()=>console.error('Temporal cancellation failed'))
  signal.addEventListener('abort',cancel,{once:true})
  try{
   if(signal.aborted)await cancel()
   else await handle.signal(state.status==='Paused'?'pause':'resume').catch(async error=>{
    if((await handle.describe()).status.name==='RUNNING')throw error
   })
   return await handle.result()
  }finally{signal.removeEventListener('abort',cancel)}
 })
}
