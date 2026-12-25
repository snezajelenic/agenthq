import test from 'node:test'
import assert from 'node:assert/strict'
import {refine,refineBrief} from './modules/refinement.mjs'

function fixture(count=1) {
  const stories = Array.from({length:count},(_,i)=>({
    key:'probe'+i,sources:[],title:'Probe '+i,value:'Report downtime',
    priority:'P0',estimate:2,uncertainty:'Low',assumptions:[],exclusions:['alerts'],
    examples:[{when:'timeout',then:'Unavailable'}]
  }))
  const designs = stories.map(({key})=>({
    key,contracts:['latencyMs nullable'],files:[key+'.mjs'],dependencies:[],
    migration:null,rollback:null,assumptions:[],
    qa:{positive:'returns latency',negative:'invalid URL',boundary:'zero latency'}
  }))
  return [{version:1,epic:{id:'monitor',title:'Monitor uptime'},stories},{version:1,designs}]
}

for (const count of [0,1,4]) test('refine brief with '+count+' stories',async()=>{
  const responses = fixture(count)
  responses[1].designs.reverse()
  const {jobs} = await refineBrief('Monitor uptime',[],async i=>JSON.stringify(responses[i]))
  assert.equal(jobs.length,count)
  assert.equal(new Set(jobs.map(j=>j.storyId)).size,count)
  for (const j of jobs) {
    assert.equal(j.epicId,'monitor')
    assert.equal(j.state,'Ready')
    assert.equal(j.story.key,j.design.key)
  }
})

test('conflicting timeout blocks only its story',()=>{
  const [plan,design] = fixture(4)
  plan.stories[2].examples.push({when:' Timeout ',then:'0 ms'})
  const {jobs} = refine(plan,design)
  assert.deepEqual(jobs.map(j=>j.state),['Ready','Ready','Blocked','Ready'])
  assert.deepEqual(jobs.map(j=>j.errors),[[],[],['CONFLICTING_ACCEPTANCE_EXAMPLES'],[]])
})

test('persisted IDs survive reordering, rewording and confirmed key changes',()=>{
  const [plan,design] = fixture(2)
  const first = refine(plan,design)
  const mappings = JSON.parse(JSON.stringify(first.mappings))
  const story = plan.stories[0]
  story.title = 'Measure response time'
  story.sources = [story.key]
  story.key = design.designs[0].key = 'latency'
  plan.stories.reverse()
  const second = refine(plan,design,mappings)
  assert.deepEqual(second.jobs.map(j=>j.storyId),first.jobs.map(j=>j.storyId).reverse())
  story.sources = ['latency']
  assert.equal(refine(plan,design,second.mappings).jobs[1].storyId,first.jobs[0].storyId)
  assert.deepEqual(mappings,first.mappings)
})

test('split and merge require clarification without changing prior IDs',()=>{
  const {mappings} = refine(...fixture(2))
  const [plan,design] = fixture(3)
  plan.stories[2].sources = ['probe0']
  const split = refine(plan,design,mappings)
  assert.deepEqual(split.jobs.map(j=>j.state),['Blocked','Ready','Blocked'])
  assert.deepEqual(split.mappings,mappings)
  plan.stories[2].sources = ['probe0','probe1']
  assert.ok(refine(plan,design,mappings).jobs.every(j=>j.errors.includes('AMBIGUOUS_STORY_IDENTITY')))
})

test('invalid contracts fail closed',async()=>{
  assert.throws(()=>refine({version:2},{}),/INVALID_REFINEMENT/)
  await assert.rejects(refineBrief('brief',[],async()=>'{'),SyntaxError)
  const [plan,design] = fixture(5)
  delete plan.stories[0].value
  design.designs[1].assumptions.push('Which timeout?')
  delete design.designs[2].qa.boundary
  design.designs[3].migration = 'Add column'
  design.designs.pop()
  assert.ok(refine(plan,design).jobs.every(j=>j.state==='Blocked'))
})

for (const file of ['/absolute/path','../outside','src/../../outside',
  'src/.','src/lib/..','src\\.','src\\lib\\..',
  'C:\\outside','\\\\host\\share\\file','src\\..\\../outside']) {
  test('reject unsafe ownership path '+file,()=>{
    const [plan,architecture] = fixture(2)
    architecture.designs[0].files.push(file)
    architecture.designs[1].files = ['src/lib/../probe.mjs','src\\.\\lib\\..\\other.mjs']
    const {jobs} = refine(plan,architecture)
    assert.deepEqual(jobs.map(job=>job.state),['Blocked','Ready'])
    assert.deepEqual(jobs.map(job=>job.errors),[['INVALID_ARCHITECTURE'],[]])
  })
}

test('plan assumptions must be absent or empty before any story reaches Ready',()=>{
  const [plan,design] = fixture()
  for (const assumptions of [['Which timeout?'],null,'',{}]) {
    assert.throws(()=>refine({...plan,assumptions},design),/UNRESOLVED_ASSUMPTIONS/)
  }
  assert.equal(refine({...plan,assumptions:[]},design).jobs[0].state,'Ready')
})

test('architecture assumptions must be absent or empty before any story reaches Ready',()=>{
  const [plan,architecture] = fixture()
  for (const assumptions of [['Which timeout?'],null,'',{}]) {
    assert.throws(()=>refine(plan,{...architecture,assumptions}),/UNRESOLVED_ASSUMPTIONS/)
  }
  assert.equal(refine(plan,{...architecture,assumptions:[]}).jobs[0].state,'Ready')
})

test('epic assumptions block dependent stories before dispatch',()=>{
 const [plan,design]=fixture(2)
 for(const value of [['Unknown policy'],null,'',{}]){
  plan.epic.assumptions=value
  assert.throws(()=>refine(plan,design),/UNRESOLVED_ASSUMPTIONS/)
 }
 plan.epic.assumptions=[]
 assert.deepEqual(refine(plan,design).jobs.map(j=>j.state),['Ready','Ready'])
})

test('dependencies require valid keys and a fully ready chain',()=>{
  const [plan,architecture] = fixture(4)
  const [a,b,c] = architecture.designs
  a.dependencies = ['probe1','probe3']
  b.dependencies = ['probe2']
  const jobs = ()=>refine(plan,architecture).jobs
  assert.ok(jobs().every(j=>j.state==='Ready'))
  for (const dep of ['probe2','missing','probe0']) {
    c.dependencies = [dep]
    const result = jobs()
    assert.deepEqual(result.map(j=>j.state),['Blocked','Blocked','Blocked','Ready'])
    assert.deepEqual(result[0].errors,['BLOCKED_DEPENDENCY'])
    if (dep!=='probe0') assert.deepEqual(result[2].errors,['INVALID_DEPENDENCY'])
  }
  c.dependencies = []
  plan.stories[2].assumptions.push('Which timeout?')
  assert.deepEqual(jobs().map(j=>j.state),['Blocked','Blocked','Blocked','Ready'])
})

test('board shows the fourth ticket, validation errors and escaped decisions',async()=>{
  const {readFile} = await import('node:fs/promises')
  const {runInNewContext} = await import('node:vm')
  const html = await readFile(new URL('./public/index.html',import.meta.url),'utf8')
  const renderJobs = runInNewContext(
    html.slice(html.indexOf('const $=id'),html.indexOf('\n',html.indexOf('const $=id'))) +
    '\n'+html.slice(html.indexOf('function renderJobs'),html.indexOf('function render()'))+'renderJobs')
  const [plan,architecture] = fixture(4)
  plan.stories[3].examples.push({when:'timeout',then:'0 ms'})
  const render = ()=>renderJobs(refine(plan,architecture).jobs)
  assert.equal(renderJobs([]),'')
  assert.equal(render().match(/class=job>/g).length,4)
  assert.match(render(),/Decision needed.*Blocked.*Probe 3.*CONFLICTING_ACCEPTANCE_EXAMPLES/)
  plan.stories[0].assumptions.push('Timeout <5s?')
  assert.match(render(),/Timeout &lt;5s\?/)
})
