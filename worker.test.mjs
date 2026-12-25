import test from 'node:test'
import assert from 'node:assert/strict'
import {failureKind} from './worker.mjs'
test('only emit known diagnostic categories, never raw worker stderr',()=>{
 assert.equal(failureKind('usage limit reached, token abc'),'quota or rate limit')
 assert.equal(failureKind('401 Unauthorized'),'sign-in required')
 assert.equal(failureKind('ENOTFOUND'),'connection failure')
 assert.equal(failureKind('permission denied'),'permission denied')
 assert.equal(failureKind('unclassified private text'),'')
})
