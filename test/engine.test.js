import {test} from 'node:test'
import assert from 'node:assert/strict'
import {missions,defaults,references} from '../missions.js'
import {simulate,shortest,ordered} from '../engine.js'
import {fixes} from './solutions.js'

const conf=(id,patch={})=>({...defaults(missions.find(m=>m.id===id)),...patch})
const play=(id,patch={},failed=[])=>simulate(id,conf(id,patch),failed)
const forward=(...args)=>play(...args).views[0]
const a=[1,2,4],b=[1,3,4]
for(const m of missions)test(m.id+' starts unsolved and can be won with allowed controls',()=>{
  const {id,controls}=m
  assert.equal(play(id).won,false)
  assert.equal(controls.length,new Set(controls.map(d=>d.key)).size)
  for(const [key,val] of Object.entries(fixes[id])){
    const d=controls.find(v=>v.key===key)
    if(d.type==='range')assert.ok(val>=d.min&&val<=d.max)
    else if(d.type==='select')assert.ok(d.values.some(([n])=>n===val))
    else assert.equal(typeof val,'boolean')
  }
  assert.ok(m.refs.every(k=>references[k]))
  assert.ok(m.quiz[1][m.quiz[2]])
  const answer=play(id,fixes[id])
  assert.equal(answer.won,true)
  for(const v of answer.views){
    if(!v.control)assert.ok(v.paths.length>0)
    for(const path of v.paths){
      assert.equal(new Set(path).size,path.length)
      for(let i=1;i<path.length;i++)assert.ok(v.links.some(l=>ordered(l.a,l.b)===ordered(path[i-1],path[i])&&!l.down))
    }
  }
})

test('OSPF finds equal-cost paths, changes next hop and withdraws failed links',()=>{
  assert.deepEqual(forward('ospf').paths,[a])
  assert.deepEqual(forward('ospf',{a:35}).paths,[a,b])
  assert.deepEqual(forward('ospf',{a:36}).paths,[b])
  assert.deepEqual(forward('ospf',{},['a']).paths,[b])
  assert.equal(forward('ospf',{},['b','c']).paths.length,0)
  const links=forward('ospf',{},['b']).links
  assert.deepEqual(shortest(links,2,4)[0].path,[2,1,3,4])
  assert.equal(shortest(links,2,4)[0].metric,55)
})
test('OSPF paths remain consistent with the next lookup across all outage subsets',()=>{
  for(let mask=0;mask<16;mask++){
    const failed=[...'abcd'].filter((k,i)=>mask&(1<<i))
    for(const id of ['ospf','asym'])for(const v of play(id,{},failed).views){
      for(const path of v.paths)for(let i=1;i<path.length-1;i++){
        const local=shortest(v.links,path[i],v.to)
        assert.ok(local.some(r=>r.installed&&r.hop===path[i+1]))
      }
    }
  }
})
test('Direction cost does not change the far side',()=>{
  const [f,r]=play('asym',fixes.asym).views
  assert.deepEqual(f.paths,[b])
  assert.deepEqual(r.paths,[[4,2,1]])
  assert.equal(f.rows[0].metric,30)
  assert.equal(r.rows[0].metric,15)
})
test('Only identical prefixes compete by administrative distance',()=>{
  const host=forward('static',{ad:249})
  assert.equal(host.rows.filter(r=>r.installed).length,2)
  assert.deepEqual(host.paths,[b])
  assert.deepEqual(forward('static',{prefix:16,ad:1}).paths,[a])
  assert.deepEqual(forward('static',{prefix:24,ad:1}).paths,[b])
  assert.deepEqual(forward('static',{prefix:24,ad:125}).paths,[a])
  assert.deepEqual(forward('static',{prefix:24,ad:125,up:false}).paths,[b])
  assert.deepEqual(forward('static',{up:false,backup:false}).paths,[])
})
test('RIP caps at 16 and split horizon differs from explicit poison',()=>{
  assert.deepEqual(forward('rip',{upper:13,lower:14}).paths,[a])
  assert.equal(forward('rip',{upper:15,lower:15}).paths.length,0)
  assert.ok(forward('split').loop)
  assert.deepEqual(forward('split',{mode:'simple'}).paths,[b])
  assert.deepEqual(play('split',{mode:'simple'}).views[2].paths,[])
  assert.equal(play('split',{mode:'poison'}).views[2].rows[0].metric,16)
})
test('Classic EIGRP metric, strict RD comparison, and best path exclusion',()=>{
  assert.deepEqual(forward('eigrp').rows.map(r=>r.metric),[7680,28160])
  assert.equal(play('dual',{far:30}).won,false)
  assert.equal(play('dual',{far:29}).won,true)
  assert.equal(play('dual',{far:5}).won,false)
  assert.equal(forward('dual').rows[0].metric,33280)
})
test('IS-IS rejects Level 1 only peers on this backbone',()=>{
  assert.deepEqual(forward('isis',{l:1,c:1}).paths,[a])
  assert.deepEqual(forward('isis',{l:2,c:1}).paths,[b])
  assert.deepEqual(forward('isis',{l:1,u:1}).paths,[])
})
test('BGP validity before weight, preference and AS path',()=>{
  assert.deepEqual(forward('weight',{wl:1}).paths,[b])
  assert.deepEqual(forward('weight',{pl:201}).paths,[b])
  assert.deepEqual(forward('weight',{pl:200}).paths,[a])
  assert.deepEqual(forward('path',{u:4,l:0}).paths,[a])
  assert.deepEqual(forward('path',{loop:false,u:4,l:0}).paths,[b])
})
test('Reflection client matrix and independent next-hop resolution',()=>{
  for(const rr of [true,false]) for(const src of [true,false])for(const dst of [true,false]){
    const f=forward('rr',{rr,src,dst})
    assert.equal(f.paths.length,rr&&(src||dst)?1:0)
  }
  const rr=play('rr',fixes.rr)
  assert.deepEqual(rr.views[2].paths,[[4,3,2,1]])
  assert.deepEqual(rr.views[0].paths,[b])
  assert.equal(play('rr',{direct:true}).won,false)
  assert.equal(forward('next').rows[0].status,'Unresolved')
  assert.deepEqual(forward('next',{transit:true}).paths,[b])
  assert.deepEqual(forward('next',{self:true,igp:false}).paths,[])
})
test('Multicast needs downstream joins and the correct incoming interface',()=>{
  assert.deepEqual(forward('join').reached,[4])
  assert.deepEqual(forward('join',{west:true}).reached,[3,4])
  assert.deepEqual(forward('join',{west:true,pim:false}).reached,[4])
  assert.deepEqual(forward('rpf').reached,[])
  assert.deepEqual(forward('rpf',fixes.rpf).reached,[3])
})
