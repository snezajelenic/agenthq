// Exercise an installation token against the live GitHub API with read-only
// permissions. The positive write-grant contract is covered in the unit suite.
import http from 'node:http'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {authorize,Denied} from './modules/authorization.mjs'
const repo=process.env.GITHUB_REPOSITORY
const token=process.env.GITHUB_TOKEN
assert(token && repo==='snezajelenic/agenthq')
const api=async path=>{
 const response=await fetch('https://api.github.com/'+path,{headers:{authorization:'Bearer '+token},redirect:'error'})
 assert.equal(response.status,200,path)
 return response.json()
}
const info=await api('repos/'+repo)
assert.equal(String(info.id),process.env.GITHUB_REPOSITORY_ID)
const {repositories}=await api('installation/repositories')
assert.deepEqual(repositories.map(r=>r.id),[info.id])
const branch=info.default_branch
const {sha}=await api('repos/'+repo+'/commits/'+branch)
await api('repos/'+repo+'/issues/1')
await api('repos/'+repo+'/pulls?per_page=1')
const selection={repo,id:String(info.id),project:'PVT_kwHOAoOKVc4BxANG'}
const socket=join(tmpdir(),randomUUID()+'.sock')
const broker=http.createServer(async(req,res)=>{
 let raw=''
 for await(const chunk of req)raw+=chunk
 const requested=JSON.parse(raw)
 if(requested.id!==selection.id||requested.repo!==repo||requested.project!==selection.project){
  res.writeHead(403);return res.end()
 }
 res.end(JSON.stringify({...selection,branch,sha,grants:{contents:false,issues:false,projects:false,draftPR:false}}))
})
process.env.HQ_INSTALLATION_SOCKET=socket
broker.listen(socket)
await once(broker,'listening')
try{
 await assert.rejects(authorize({...selection,repo:'snezajelenic/pulseops'}),Denied)
 await assert.rejects(authorize(selection),/Missing grants.*contents.*issues.*projects.*draftPR/)
 console.log('Verified live installation scope, repository identity, SHA, issues, PR reads and fail-closed socket checks')
}finally{broker.close()}
