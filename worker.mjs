import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
export function failureKind(text){
 if(/usage limit|quota exceeded|rate limit|too many requests|429 Too Many|insufficient credits/i.test(text))return 'quota or rate limit'
 if(/401 Unauthorized|not logged in|sign in again|refresh token|invalid_api_key/i.test(text))return 'sign-in required'
 if(/ENOTFOUND|ECONNRESET|stream disconnected|connection failed|error sending request/i.test(text))return 'connection failure'
 if(/operation not permitted|permission denied/i.test(text))return 'permission denied'
 return ''
}
export async function worker(dir,signal,write,prompt,post){
 const child=spawn('codex',['exec','--json','--ephemeral','--no-subagents','-s',write?'workspace-write':'read-only',prompt],{cwd:dir,signal,timeout:900000,stdio:['ignore','pipe','pipe']})
 let diagnostics='',last='',final=''
 const done=new Promise(resolve=>{
  child.on('error',e=>resolve(e.code||'launch'))
  child.on('close',(code,sig)=>resolve(code??sig??'terminated'))
 })
 child.stderr.on('data',data=>{diagnostics=(diagnostics+data).slice(-8000)})
 for await(const line of createInterface({input:child.stdout})){
  let v
  try{v=JSON.parse(line)}catch{continue}
  if(v.type==='error'||v.type==='turn.failed')diagnostics=(diagnostics+line).slice(-8000)
  if(v.type!=='item.completed'||v.item?.type!=='agent_message'||!v.item.text)continue
  last=v.item.text.trim()
  if(v.item.phase==='final_answer')final=last
  else if(v.item.phase==='commentary')post(last)
 }
 const exit=await done
 signal.throwIfAborted()
 if(exit!==0||!last){
  const kind=failureKind(diagnostics)
  throw Object.assign(Error('Codex '+(kind||'worker failed')+' ('+exit+')'),{kind})
 }
 return final||last
}
