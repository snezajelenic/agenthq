import {execFile} from 'node:child_process'
import {randomUUID,createHash} from 'node:crypto'
import {promisify} from 'node:util'

async function command(bin,args,{cwd,input='',signal,timeout=30000}={}){
  const child=promisify(execFile)(bin,args,{cwd,signal,timeout,killSignal:'SIGKILL',
    maxBuffer:32*1024*1024,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/nonexistent',
      GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1'}})
  child.child.stdin.on('error',()=>{})
  child.child.stdin.end(input)
  return (await child).stdout
}

// The image supplies an offline agent. Only a developer's patch leaves the sandbox.
const bootstrap=String.raw`
const {execFileSync}=require('node:child_process')
const {base,staged,prompt,write}=JSON.parse(require('node:fs').readFileSync(0,'utf8'))
function run(bin,args,input){
  return execFileSync(bin,args,{input,encoding:'utf8',maxBuffer:32000000})
}
const git=(...args)=>run('git',args)
require('node:fs').mkdirSync('/tmp/work')
process.chdir('/tmp/work')
git('init','-q')
for(const [index,patch] of [base,staged].entries()) {
  if(patch) run('git',['apply','--index','-'],patch)
  if(index===0) git('-c','user.name=worker','-c','user.email=worker@localhost','commit','--allow-empty','-qm','base')
}
const message=run('/usr/local/bin/agenthq-agent',[],prompt)
let patch=''
if(write){
  git('add','-A')
  patch=git('diff','--cached','--binary','--no-ext-diff','--no-textconv','HEAD')
}
process.stdout.write(JSON.stringify({message,patch}))
`

export function executor({image,scope,run=command}){
  if(!/^(?:[a-z0-9][a-z0-9./_-]*@)?sha256:[a-f0-9]{64}$/.test(image??'')) throw Error('Pinned HQ_WORKER_IMAGE required')
  const label='agenthq.executor='+createHash('sha256').update(scope).digest('hex')
  const docker=(args,opts)=>run('docker',args,opts)
  async function recover(){
    const ids=await docker(['ps','-aq','--no-trunc','--filter','label='+label])
    for(const id of ids.split(/\s+/).filter(Boolean)){
      if(!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid container ID')
      await docker(['rm','-fv',id])
    }
  }
  function start({dir,sha,prompt,write=false,signal:parent}){
    const id='agenthq-'+randomUUID()
    const controller=new AbortController()
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(900000),...(parent?[parent]:[])])
    const git=(args,input)=>run('git',args,{cwd:dir,input,signal})
    async function execute(){
      signal.throwIfAborted()
      if(!/^[a-f0-9]{40}$/.test(sha)|| (await git(['rev-parse','HEAD'])).trim()!==sha) throw Error('Worker revision mismatch')
      const diff=['diff','--binary','--no-ext-diff','--no-textconv','--no-renames']
      const base=await git([...diff,'4b825dc642cb6eb9a060e54bf8d69288fbee4904',sha])
      const staged=await git([...diff,'--cached',sha])
      if(write&&staged) throw Error('Expected clean index')
      signal.throwIfAborted()
      let result,failure
      try{
        // Finish creation before cancellation can race removal.
        await docker(['create','-i','--pull=never','--name',id,'--label',label,
          '--network=none','--read-only','--user=10001:10001','--cap-drop=ALL',
          '--security-opt=no-new-privileges','--cpus=1','--memory=1g','--memory-swap=1g',
          '--pids-limit=128','--log-driver=none','--ipc=none',
          '--tmpfs=/tmp:rw,nosuid,nodev,size=512m,mode=1777','-w','/tmp',
          '-e','HOME=/tmp','--entrypoint=/usr/bin/timeout',image,'-s','KILL','900','node','-e',bootstrap])
        signal.throwIfAborted()
        result=JSON.parse(await docker(['start','-ai',id],{signal,timeout:900000,
          input:JSON.stringify({base,staged,prompt,write})}))
      }catch(error){
        failure=error
        throw error
      }finally{
        try{
          await docker(['rm','-fv',id])
        }catch(cleanup){
          if(failure) throw new AggregateError([failure,cleanup],failure.message+' (worker cleanup failed)')
          throw cleanup
        }
      }
      signal.throwIfAborted()
      if(typeof result.message!=='string'||typeof result.patch!=='string') throw Error('Invalid worker output')
      if(write&&result.patch) await git(['apply','--index','-'],result.patch)
      return result.message.trim()
    }
    return {id,cancel:()=>controller.abort(),done:execute()}
  }
  return {recover,start}
}
