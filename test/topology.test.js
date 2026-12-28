import {test} from 'node:test'
import assert from 'node:assert/strict'
import {example,calculate,walkRoute,routeChanges,distributionTree,peerIP,cable,router,peers,removeItem,parseLab} from '../topology.js'
const path=(net,a=1,b=4)=>walkRoute(calculate(net),a,b)
const route=(net,a=1,b=4)=>calculate(net).tables.get(a).get(b)
const all=(p,net=example())=>{
  for(const n of net.nodes)n.protos=[p]
  return net
}
test('OSPF selects the best directed path and recalculates remote tables on failure',()=>{
  const n=example(),original=calculate(n)
  assert.deepEqual(path(n).path,[1,2,4])
  assert.equal(route(n).first.metric,20)
  n.links[0].up=false
  assert.deepEqual(path(n).path,[1,3,4])
  assert.equal(route(n).first.metric,35)
  assert.equal(route(n,1,2).first.metric,45)
  assert.deepEqual(path(n,4,1).path,[4,3,1])
  const diff=routeChanges(original,calculate(n))
  assert.equal(diff.length,4)
  assert.ok(diff.some(d=>d.id===4&&d.dst===1&&d.old.first.via===2&&d.row.first.via===3))
  n.links[2].up=false
  assert.equal(path(n).ok,false)
  assert.equal(route(n).first,undefined)
  assert.equal(route(n,1,1).first.proto,'Local')
  assert.ok(routeChanges(original,calculate(n)).some(d=>d.kind==='Withdrawn'))
})
test('ECMP is installed per router and reverse costs are independent',()=>{
  const n=example()
  n.links[0].costA=25
  assert.deepEqual(route(n).installed.map(r=>r.via),[2,3])
  assert.deepEqual(route(n,4,1).installed.map(r=>r.via),[2])
  n.links[0].costA=26
  assert.deepEqual(path(n).path,[1,3,4])
  assert.deepEqual(path(n,4,1).path,[4,2,1])
})
test('Adjacency settings prevent transit and recover with matching values',()=>{
  const n=example()
  n.nodes[0].area=1
  assert.equal(path(n).ok,false)
  all('IS-IS',n)
  assert.ok(path(n).ok)
  n.nodes[0].level=1
  assert.equal(path(n).ok,false)
  n.nodes.forEach(r=>r.level=1)
  assert.equal(path(n).ok,false)
  n.nodes[0].area=0
  assert.ok(path(n).ok)
  all('EIGRP',n)
  n.nodes[0].group=10
  assert.equal(path(n).ok,false)
})
test('Independent protocol choices, static distance and first failed hop',()=>{
  const n=example('mixed')
  assert.equal(route(n).first.proto,'OSPF')
  assert.equal(route(n).entries.length,4)
  n.nodes[0].protos=['RIP']
  assert.equal(route(n).first.proto,'Static')
  n.links[2].up=false
  assert.equal(route(n).first.proto,'RIP')
  all('RIP',n)
  n.links[2].up=true
  n.nodes[2].protos=[]
  assert.deepEqual(path(n).path,[1,3])
  assert.match(path(n).why,/R3 has no route/)
  n.nodes[2].statics.push({dst:4,via:1,ad:1})
  assert.deepEqual(path(n).path,[1,3,1])
  assert.match(path(n).why,/loop/)
})
test('RIP counts hops, EIGRP uses bottleneck and cumulative delay',()=>{
  const n=all('RIP')
  n.links[0].costA=1500
  assert.equal(route(n).installed.length,2)
  n.links.push(cable(1,4,65535))
  assert.equal(route(n).first.metric,1)
  all('EIGRP',n)
  n.links[4].bw=10
  n.links[0].delay=40
  n.links[3].bw=1000
  assert.equal(route(n).first.via,3)
  assert.equal(route(n).first.metric,256*(100+20))
  n.links[2].bw=1000
  assert.equal(route(n).first.metric,256*(10+20))
})
test('BGP selects on receiver weight, local preference, path, and AS loop checks',()=>{
  const n=all('BGP')
  n.links[2].lpA=150
  assert.equal(route(n).first.via,3)
  n.links[0].weightA=10
  assert.equal(route(n).first.via,2)
  assert.deepEqual(route(n).first.asPath,[65002,65004])
  n.nodes[3].asn=65001
  assert.equal(route(n).first,undefined)
})
test('iBGP peer roles are directional and control route reflection',()=>{
  const n=example('reflect')
  assert.deepEqual(peers(n,n.links[0]),['iBGP'])
  assert.deepEqual(peers(n,n.links[2]),['eBGP'])
  assert.deepEqual(path(n).path,[1,2,3,4])
  n.links[0].clientB=false
  assert.ok(path(n).ok)
  n.links[1].clientA=false
  assert.equal(path(n).ok,false)
  n.links[1].clientB=true
  assert.equal(path(n).ok,false)
  n.links[0].clientB=true
  assert.ok(path(n).ok)
})
test('Multicast shares a trunk then branches, reroutes, prunes and detects PIM failure',()=>{
  const n=example('stream'),tree=()=>distributionTree(n,calculate(n))
  assert.deepEqual(tree().levels.map(l=>l.length),[1,2,2])
  n.links[1].up=false
  assert.deepEqual(tree().branches,[[1,2,4,3,5],[1,2,4,6]])
  n.links[3].pim=false
  assert.deepEqual(tree().branches,[[1,2,4,6]])
  assert.equal(tree().failures[0].id,5)
  n.receivers=[]
  assert.equal(tree().branches.length,0)
})
test('Router and link removal clean up dependent static routes and endpoints',()=>{
  const n=example('mixed')
  removeItem(n,null,'1-3')
  assert.deepEqual(n.nodes[0].statics,[])
  removeItem(n,1)
  assert.equal(n.source,2)
  assert.equal(n.links.length,2)
  assert.equal(peerIP(3,1),'10.1.3.1')
})
test('Exports round trip exactly and invalid files never enter the model',()=>{
  for(const name of ['blank','diamond','ring','reflect','mixed','stream']){
    const n=example(name)
    assert.deepEqual(parseLab(JSON.stringify(n)),n)
  }
  for(const action of [n=>n.nodes[0].id=2,n=>n.links[0].costA=0,n=>n.nodes[1].protos.push('<bad>'),n=>n.links.push(n.links[0]),n=>n.dest=88,n=>n.nodes[0].statics.push({dst:4,via:4,ad:1})]){
    const n=example()
    action(n)
    assert.throws(()=>parseLab(JSON.stringify(n)))
  }
})
test('All outage combinations have consistent hop-by-hop forwarding in a single IGP',()=>{
  for(const proto of ['RIP','OSPF','IS-IS','EIGRP'])for(let mask=0;mask<16;mask++){
    const n=all(proto)
    n.links.forEach((l,i)=>l.up=!(mask&(1<<i)))
    const model=calculate(n)
    for(const [from,table] of model.tables)for(const [to,row] of table){
      const trace=walkRoute(model,from,to)
      assert.equal(trace.ok,!!row.first)
      assert.equal(new Set(trace.path).size,trace.path.length)
    }
  }
})
