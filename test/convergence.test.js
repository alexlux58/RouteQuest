import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calculate,cable,distributionTree,example,linkOf,routeChanges,router,walkRoute} from '../topology.js'
import {failureFrames} from '../convergence.js'
function fail(net,a=1,b=2){
  const link=linkOf(net,a,b)
  link.up=false
  const snapshot=JSON.stringify(net),frames=failureFrames(net,link)
  assert.equal(JSON.stringify(net),snapshot)
  assert.equal(frames.at(-1).kind,'settled')
  assert.deepEqual(routeChanges(frames.at(-2).model,calculate(net)),[])
  return frames
}
const walk=(frame,src=1,dst=4)=>walkRoute(frame.model,src,dst)

test('A dead wire, local detection, stale reply loop and independent remote installation',()=>{
  const n=example()
  const steps=fail(n)
  assert.deepEqual(steps.map(s=>s.kind),['before','down','detect','install','learn','install','settled'])
  const [before,down,detect,local,learn,remote,settled]=steps
  assert.deepEqual(walk(before).path,[1,2,4])
  assert.equal(down.model.tables,before.model.tables)
  assert.equal(walk(down).reason,'down')
  assert.deepEqual(walk(down).path,[1])
  assert.deepEqual(walk(down,4,1).path,[4,2])
  assert.equal(walk(detect).hops.length,0)
  assert.equal(detect.changes.length,0)
  assert.deepEqual(walk(local).path,[1,3,4])
  assert.equal(walk(local,4,1).reason,'loop')
  assert.deepEqual(walk(local,4,1).path,[4,2,4])
  assert.equal(local.model.tables.get(4),before.model.tables.get(4))
  assert.equal(learn.model.tables,local.model.tables)
  assert.deepEqual(learn.mail,[{from:1,to:3,mode:'OSPF'},{from:2,to:4,mode:'OSPF'}])
  assert.deepEqual(remote.changes.map(c=>[c.id,c.dst,c.old.first.via,c.row.first.via]),[[4,1,2,3]])
  assert.deepEqual(walk(settled,4,1).path,[4,3,1])
  assert.equal(walk(settled).hops[0].route.metric,35)
  assert.deepEqual(walk(before).path,[1,2,4])
})
test('Failure on the far hop can cause a forward microloop or a permanent partition',()=>{
  const n=example()
  const steps=fail(n,2,4)
  assert.deepEqual(walk(steps[1]).path,[1,2])
  assert.deepEqual(walk(steps[3]).path,[1,2,1])
  const isolated=fail(n,3,4)
  assert.equal(walk(isolated.at(-1)).reason,'missing')
  assert.ok(isolated.flatMap(f=>f.changes).some(c=>c.id===1&&c.dst===4&&c.kind==='Withdrawn'))
})
test('Static routes react only to their own interface. Link-state floods stop at a mismatched area',()=>{
  const n=example()
  n.nodes.forEach(r=>r.protos=[])
  n.nodes[0].statics=[{dst:4,via:2,ad:1}]
  const s=fail(n)
  assert.equal(s[3].changes[0].kind,'Withdrawn')
  assert.ok(!s.some(f=>f.kind==='learn'))
  const graph=example()
  graph.nodes[2].area=3
  assert.deepEqual(fail(graph).flatMap(f=>f.kind==='learn'?f.actors:[]),[4])
})
test('iBGP withdrawals pass through a reflector one session at a time',()=>{
  const s=fail(example('reflect'),3,4)
  const receive=s.filter(f=>f.kind==='learn')
  assert.deepEqual(receive.map(f=>f.mail),[
    [{from:3,to:2,mode:'iBGP',withdraw:[4],update:[]}],
    [{from:2,to:1,mode:'iBGP',withdraw:[4],update:[]}]
  ])
  assert.deepEqual(walk(receive[0]).path,[1,2,3])
  assert.deepEqual(walk(receive[1]).path,[1,2])
  assert.deepEqual(walk(s.at(-1)).path,[1])
})
test('Multicast joins cannot cross a failed edge, even while tables are stale',()=>{
  const n=example('stream'),s=fail(n,2,3)
  const joins=f=>distributionTree(n,f.model)
  assert.equal(joins(s[0]).branches.length,2)
  assert.equal(joins(s[1]).branches.length,1)
  assert.match(joins(s[1]).failures[0].why,/link is down/)
  assert.deepEqual(joins(s.at(-1)).branches,[[1,2,4,3,5],[1,2,4,6]])
})
test('Neighbor rounds across a 16-router chain never notify an unseen next hop early',()=>{
  for(const p of ['RIP','EIGRP','BGP','OSPF','IS-IS']){
    const n=example('blank')
    for(let i=1;i<=16;i++){
      n.nodes.push(router(i,50,50,p))
      if(i>1)n.links.push(cable(i-1,i))
    }
    const s=fail(n,15,16)
    const learned=s.filter(f=>f.kind==='learn')
    assert.deepEqual(learned.map(f=>f.actors),Array.from({length:14},(_,i)=>[14-i]))
    assert.ok(learned.at(-1).model.tables.get(1).get(16).first)
    assert.equal(s.at(-1).model.tables.get(1).get(16).first,undefined)
  }
})
test('Every single failure on the example ring and mixed lab reaches the instant-mode result',()=>{
  for(const p of ['OSPF','IS-IS','RIP','EIGRP','BGP','mixed']){
    const kind=p==='mixed'?'mixed':'ring'
    for(const {a,b} of example(kind).links){
      const n=example(kind)
      if(p!=='mixed')n.nodes.forEach(r=>r.protos=[p])
      const steps=fail(n,a,b)
      for(const f of steps.slice(1)){
        for(const m of f.mail)if(m.from)assert.ok(linkOf(n,m.from,m.to).up)
        for(const h of walk(f).hops)assert.ok(linkOf(n,h.from,h.to).up)
      }
    }
  }
})
