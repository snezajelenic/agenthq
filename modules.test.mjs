import assert from 'node:assert/strict'
import {summary} from './modules/summary.mjs'
import {filter} from './modules/filter.mjs'
import {transcript} from './modules/transcript.mjs'
const a=Object.freeze({i:7,room:'Planning',msg:'Check API status\r\nnow'})
const b=Object.freeze({i:1,room:'Daily',msg:'API status'})
const log=Object.freeze([a,b,a])
assert.deepEqual(summary(log),[0,1,0,0,0,0,0,2])
assert.deepEqual(filter(log,' api '),[a,a])
assert.equal(filter(log,'API')[0],a)
assert.deepEqual(filter(log,'  '),log)
assert.deepEqual(filter(log,'.*'),[])
assert.equal(transcript(log),'Mia [Planning]: Check API status now\nAtlas [Daily]: API status\nMia [Planning]: Check API status now')
console.log('Meeting module checks passed')
