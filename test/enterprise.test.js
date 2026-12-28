import test from 'node:test'
import assert from 'node:assert/strict'
import {linkOf,nodeOf,example,removeItem} from '../topology.js'
import {exampleSite,parseSite,sitePresets,siteFromRouters,siteKey,treeFor,segment,appliance,attach,normalizeSite,deviceLimit,trafficKinds} from '../fabric.js'
import {traceSite,testAtEvent} from '../traffic.js'
import {chooseTest} from '../campus.js'

const end=t=>t.log.at(-1)
const run=(n,updates={})=>traceSite({...n,...updates})
const titles=t=>t.log.map(e=>e.title)
const cut=(n,a,b)=>{
  const other=structuredClone(n)
  linkOf(other,a,b).up=false
  return other
}
function verify(net,t){
  assert.ok(t.log.length>0)
  assert.equal(end(t).kind,t.ok?'ok':'drop')
  for(const e of t.log){
    assert.ok(e.title&&e.note)
    assert.ok(!JSON.stringify(e.fields).includes('undefined'))
    for(const [a,b] of e.tracks)assert.ok(linkOf(e.original||net,a,b)?.up,[a,b,e.title].join(' '))
    for(const k of e.delta)assert.ok(e.data.has(k),k)
  }
}
test('All enterprise presets and legacy imports round trip with strict validation',()=>{
  for(const [name] of sitePresets){
    const n=exampleSite(name),t=run(n)
    assert.ok(t.ok,name)
    verify(n,t)
    assert.deepEqual(n,parseSite(JSON.stringify(n)))
  }
  assert.deepEqual(parseSite(JSON.stringify(example('reflect'))),siteFromRouters(example('reflect')))
  for(const change of [n=>n.nodes[0].kind='modem',n=>n.nodes[0].host=255,n=>n.nodes[0].vlan=4095,n=>n.nodes[0].protos=['BGP'],n=>n.name='<bad>.net',n=>n.links[0].mode='routed',n=>n.links[1].secB='red',n=>n.links[1].vlans='1,2,2',n=>n.links[1].vlans='<bad>',n=>n.links[2].mtu=10]){
    const n=exampleSite();change(n)
    assert.throws(()=>parseSite(JSON.stringify(n)))
  }
})
test('Every branch link combination requires both LANs and at least one complete core path',()=>{
  const n=exampleSite()
  for(let mask=0;mask<1024;mask++){
    n.links.forEach((l,i)=>{l.up=!!(mask&(1<<i))})
    const is=(a,b)=>linkOf(n,a,b).up
    const ok=is(1,2)&&is(2,3)&&is(6,7)&&is(7,9)&&(is(3,4)&&is(4,6)||is(3,5)&&is(5,6))
    const t=traceSite(n)
    assert.equal(t.ok,ok,mask+' '+end(t).note)
    verify(n,t)
  }
})
test('A routed outage yields stale entries, a temporary return loop and a working alternate',()=>{
  const n=exampleSite(),broken=cut(n,3,4),snap=JSON.stringify(broken)
  const t=traceSite(broken,n)
  const probes=t.log.slice(0,t.start).map(e=>testAtEvent(broken,e))
  assert.deepEqual(probes.map(r=>r.ok),[true,false,false,false,false,true,true])
  assert.equal(end(probes[1]).title,'Stale next hop')
  assert.equal(end(probes[3]).title,'Routing loop')
  assert.deepEqual(t.log[3].probes.map(p=>p.path),[[3,5,6],[6,4,6]])
  assert.ok(probes[3].log.some(e=>e.a===7&&e.b===9))
  assert.ok(t.log[t.diff].fields.Next)
  assert.equal(JSON.stringify(broken),snap)
  assert.equal(t.log[0].model.tables.get(3).get(6).first.via,4)
  assert.equal(end(t).model.tables.get(3).get(6).first.via,5)
  assert.ok(t.ok)
})
test('Changing just the outbound metric preserves a different return route and replays its update',()=>{
  const n=exampleSite(),m=structuredClone(n)
  linkOf(m,3,4).costA=80
  const t=traceSite(m,n)
  assert.ok(titles(t).some(k=>k.startsWith('Updates reach')))
  assert.deepEqual(t.log[t.start-1].probes.map(p=>p.path),[[3,5,6],[6,4,3]])
  assert.equal(t.log[t.diff].b,5)
  assert.ok(t.ok)
  nodeOf(m,3).area=1
  const down=traceSite(m,n)
  assert.equal(down.ok,false)
  assert.match(end(down).title,/No route/)
})
test('All supported routing protocols can back a branch service',()=>{
  for(const mode of ['OSPF','IS-IS','EIGRP','RIP','BGP']){
    const n=exampleSite()
    for(const r of n.nodes)if(r.kind==='router')r.protos=[mode]
    assert.ok(run(n).ok,mode)
    const outage=cut(n,3,4),trace=traceSite(outage,n)
    assert.ok(trace.ok,mode)
    verify(outage,trace)
  }
})
test('MAC learning and aging affect the flood list. The first event does not contain future entries',()=>{
  const n=exampleSite('campus'),t=run(n)
  const reply=t.log.filter(e=>e.title==='Ethernet · reply')
  assert.equal(reply.at(-1).fields.Forwarding,'Known unicast')
  assert.equal(t.log[0].data.has('4|MAC · 10 · 02:00:00:00:00:01'),false)
  assert.equal(t.log.find(e=>e.title.includes('MKA')).data.has('4|MAC · 10 · 02:00:00:00:00:01'),false)
  assert.equal(end(t).data.get('4|MAC · 10 · 02:00:00:00:00:01'),'Port to SW2')
  const aged=run(n,{age:301})
  assert.equal(aged.log.filter(e=>e.title==='Ethernet · reply').at(-1).fields.Forwarding,'Unknown unicast flood')
})
test('STP elects per VLAN, changes roots and gates a replacement port through synchronization',()=>{
  const n=exampleSite('campus')
  const first=treeFor(n,10)
  assert.equal(first.table.get(4).root,2)
  assert.ok(first.ports.get('3-4').blocked)
  const m=cut(n,2,4),t=traceSite(m,n)
  const pending=t.log.find(e=>e.title.includes('synchronize'))
  assert.match(pending.data.get('4|Port → SW3'),/discarding/)
  assert.equal(testAtEvent(m,pending).ok,false)
  const ready=t.log.find(e=>e.title==='New port forwarding')
  assert.ok(testAtEvent(m,ready).ok)
  assert.deepEqual(segment(m,10).search(1,5),[1,2,3,4,5])
  nodeOf(n,4).priority=0
  assert.equal(treeFor(n,10).table.get(2).root,4)
  linkOf(n,2,4).vlans='20'
  assert.equal(treeFor(n,10).ports.has('2-4'),false)
  assert.equal(treeFor(n,20).ports.has('2-4'),true)
})
test('VLAN and MACsec enforce link settings before any frame can arrive',()=>{
  const n=exampleSite('inter'),l=linkOf(n,3,4)
  assert.ok(run(n).log.some(e=>e.title==='Route between VLANs'))
  l.nativeA=10
  assert.match(end(run(n)).note,/Native VLAN/)
  l.nativeB=10;l.vlans='10'
  assert.match(end(run(n)).note,/missing from the trunk/)
  l.vlans='10,20';l.secA='gold'
  assert.match(end(run(n)).note,/MACsec/)
  l.secB='gold'
  const good=run(n,{flow:'macsec'})
  assert.ok(good.ok)
  assert.ok(good.log.some(e=>e.fields.MACsec?.includes('0x88e5')))
  assert.ok(end(good).data.has('3|Validated ← R4'))
})
test('VXLAN uses the chosen underlay, independent MTUs, matching VNI and return routes',()=>{
  const n=exampleSite('overlay')
  const t=run(n)
  assert.ok(t.log.some(e=>e.fields.VNI===10100&&e.fields['Outer IP size']==='1550 B'))
  linkOf(n,2,3).mtu=1500
  assert.match(end(run(n)).title,/MTU/)
  assert.ok(run(n,{bytes:1450}).ok)
  assert.ok(run(cut(n,2,3)).ok)
  nodeOf(n,5).vni++
  assert.match(end(run(n)).note,/VXLAN ID/)
})
test('The recursive server consults actual placed servers as each referral expires',()=>{
  const n=exampleSite('recursive')
  for(const [s,extra] of [[0,[]],[30,[]],[180,[6]],[420,[5,6]],[1000,[4,5,6]]]){
    const r=run(n,{repeat:s})
    const queries=r.log.filter(e=>e.fields.RD===0&&e.a===3)
    assert.deepEqual(queries.map(e=>e.title.split(' ').at(-1)),[4,5,6,...extra].map(i=>({4:'Root4',5:'TLD5',6:'NS6'})[i]))
  }
  assert.equal(run(cut(n,7,4)).ok,false)
  nodeOf(n,6).record='missing'
  assert.equal(end(run(n)).title,'NXDOMAIN')
})
test('DHCP relay inserts and removes circuit data, then renews, rebinds or loses its lease',()=>{
  const n={...exampleSite(),flow:'dhcp',dest:8}
  const t=run(n)
  assert.ok(t.ok)
  assert.ok(t.log.find(e=>e.b===8).fields['82 · circuit'])
  const ack=t.log.find(e=>e.b===1&&e.title==='DHCP · ACK')
  assert.ok(ack.fields['143 · Redirect'])
  assert.equal(ack.fields['82 · circuit'],undefined)
  assert.equal(ack.fields['6 · DNS'],'172.16.20.19')
  assert.match(end(t).data.get('1|Interface'),/172\.16\.10\.100/)
  for(const renew of ['t1','t2','expire']){
    const r=run(n,{renew})
    assert.equal(r.ok,renew!=='expire')
    assert.ok(r.log.some(e=>e.title.includes('T1')))
  }
  nodeOf(n,3).relay='simple'
  assert.equal(end(run(n)).title,'Option 82 required')
  nodeOf(n,3).relay='off'
  assert.equal(end(run(n)).title,'DHCP relay disabled')
})
test('ZTP is gated by client profile, the offered options, service reachability and trust',()=>{
  const n={...exampleSite(),flow:'ztp',dest:8}
  assert.ok(run(n).ok)
  nodeOf(n,10).trust='content'
  assert.equal(end(run(n)).title,'Signature rejected')
  nodeOf(n,8).resolver=false
  assert.equal(end(run(n)).title,'Missing DNS server')
  nodeOf(n,8).policy='address'
  assert.equal(end(run(n)).title,'Boot policy mismatch')
  nodeOf(n,1).profile='legacy'
  assert.ok(run(n).ok)
  assert.equal(run(cut(n,7,10)).ok,false)
})
test('Empty maps, endpoint deletion and maximum device IDs remain serializable',()=>{
  const n=exampleSite('blank')
  for(let id=1;id<=deviceLimit;id++){
    const kind=id===1?'pc':id===deviceLimit?'dhcp':'switch'
    n.nodes.push(appliance(kind,id,50,50))
    if(id>1)n.links.push(attach(n,id-1,id))
    normalizeSite(n);chooseTest(n);normalizeSite(n)
  }
  n.flow='dhcp';n.dest=deviceLimit
  assert.ok(run(parseSite(JSON.stringify(n))).ok)
  for(let id=deviceLimit;id>0;id--){
    removeItem(n,id,'')
    for(const flow of Object.keys(trafficKinds)){
      n.flow=flow
      chooseTest(n);normalizeSite(n)
      const imported=parseSite(JSON.stringify(n))
      verify(imported,run(imported))
    }
  }
})

