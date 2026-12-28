import test from 'node:test'
import assert from 'node:assert/strict'
import {createLive} from '../live.js'
import {exampleSite,appliance,attach,normalizeSite,parseSite,sitePresets} from '../fabric.js'
import {nodeOf,linkOf,removeItem} from '../topology.js'

const byTitle=(w,title)=>w.state.events.filter(e=>e.title===title)
const nextHop=(w,a,b)=>w.routes().tables.get(a).get(b).first?.via
const clients=n=>n.nodes.filter(x=>x.kind==='pc')
const count=o=>Object.keys(o).length
function check(w){
  const {stats,packets,events,leases,time}=w.state
  assert.equal(stats.sent,stats.ok+stats.dropped+packets.length)
  assert.ok(events.length<=360)
  assert.equal(new Set(packets.map(p=>p.id)).size,packets.length)
  assert.equal(new Set(Object.values(leases).map(l=>l.ip)).size,count(leases))
  for(const p of packets){
    assert.ok(!p.done)
    assert.equal(p.flight.from,p.at)
    assert.equal(p.flight.end,time+1)
  }
}
function busy(t=30){
  const n=exampleSite('busy'),w=createLive(n)
  w.advance(t)
  return {n,w,s:w.state}
}

test('three concurrent relayed clients receive distinct ACKs and make bidirectional DNS and echo exchanges',()=>{
  const {s,w}=busy()
  assert.deepEqual(Object.values(s.leases).map(l=>l.ip),['172.16.10.100','172.16.10.101','172.16.10.102'])
  assert.equal(s.packets.length,3)
  assert.equal(byTitle(w,'Relay · DISCOVER').length,3)
  assert.equal(byTitle(w,'Strip option 82').length,6)
  assert.equal(s.leases[1].dns,'172.16.20.19')
  w.advance(24)
  assert.equal(count(s.dns),3)
  assert.ok(count(s.mac)>=8)
  assert.ok(byTitle(w,'Ping reply').length>=3)
  const tx=byTitle(w,'DNS answer').find(e=>e.client===1).tx
  const hops=s.events.filter(e=>e.tx===tx&&e.tag==='hop').reverse()
  assert.deepEqual(hops.map(e=>e.title),['PC1 → SW2','SW2 → R3','R3 → R4','R4 → R6','R6 → SW7','SW7 → DNS9','DNS9 → SW7','SW7 → R6','R6 → R4','R4 → R3','R3 → SW2','SW2 → PC1'])
  assert.match(hops.at(-1).detail,/MAC hit/)
  w.advance(190)
  assert.ok(s.stats.renewed>=9&&s.stats.hits>0)
  assert.equal(s.stats.dropped,0)
  check(w)
})

test('cut the active hop, keep the other requests, observe two looping replies and recover via R5',()=>{
  const {n,w,s}=busy()
  linkOf(n,3,4).up=false;w.change(n)
  assert.equal(s.stats.dropped,1)
  assert.equal(s.packets.length,2)
  assert.equal(s.events[0].client,12)
  assert.match(s.events[0].detail,/R3 → R4 · DNS query · link down/)
  assert.equal(nextHop(w,3,6),4)
  w.advance(3)
  assert.equal(nextHop(w,3,6),5)
  assert.equal(nextHop(w,6,3),4)
  w.advance(3)
  assert.deepEqual(byTitle(w,'Forwarding loop').map(e=>e.detail),Array(2).fill('DNS9 → SW7 → R6 → R4 → R6'))
  w.advance(24)
  assert.equal(nextHop(w,6,3),5)
  assert.equal(w.updates(),0)
  assert.ok(byTitle(w,'Ping reply').length)
  assert.ok(byTitle(w,'R5 → R6').some(e=>e.time>=39))
  assert.ok(byTitle(w,'R5 → R3').some(e=>e.time>=39))
  assert.equal(s.stats.dropped,3)
  check(w)
})

test('a paused outage and an overlapping edit survive reload at every stage of convergence',()=>{
  for(const seconds of [0,1,3,5,6,7,9]){
    const {n,w}=busy()
    linkOf(n,3,4).up=false;w.change(n)
    w.advance(seconds)
    if(seconds===6){
      linkOf(n,5,6).costB=40;w.change(n)
      w.advance()
    }
    nodeOf(n,1).x=10 // moving a device does not invalidate a checkpoint
    const resume=createLive(parseSite(JSON.stringify(n)),w.save())
    assert.ok(resume.restored)
    assert.equal(resume.updates(),w.updates())
    assert.deepEqual(resume.control(),w.control())
    for(let i=0;i<17;i++){
      assert.equal(nextHop(resume,6,3),nextHop(w,6,3))
      resume.advance();w.advance()
    }
    resume.advance(65);w.advance(65)
    assert.deepEqual(JSON.parse(resume.save()),JSON.parse(w.save()))
    check(resume)
  }
})

test('a server outage preserves usable leases until expiry, then requires fresh discovery',()=>{
  const {n,w,s}=busy()
  const d=nodeOf(n,8),ip=w.address(1)
  d.active=false;w.change(n)
  w.advance(60)
  assert.equal(w.address(1),ip)
  assert.ok(byTitle(w,'T1 · renewal').length)
  assert.ok(byTitle(w,'DHCP unavailable').length)
  w.advance(40)
  assert.equal(byTitle(w,'T2 · rebinding').length,3)
  assert.equal(w.address(1),ip)
  w.advance(20)
  assert.equal(count(s.leases),0)
  assert.equal(s.stats.expired,3)
  assert.equal(w.address(1),'')
  assert.ok(s.packets.every(p=>p.kind==='dhcp'))
  d.active=true;w.change(n);w.advance(45)
  assert.equal(count(s.leases),3)
  assert.ok(byTitle(w,'DNS answer').some(e=>e.time>150))
  check(w)
})

test('a lost DHCP ACK leaves a server binding but the client must retry before using it',()=>{
  const {n,w,s}=busy(24)
  assert.equal(s.bindings[1].state,'Bound')
  assert.equal(w.address(1),'')
  assert.equal(s.packets.find(p=>p.client===1).stage,'DHCP ACK')
  const last=linkOf(n,1,2)
  last.up=false;w.change(n)
  last.up=true;w.change(n)
  assert.equal(w.address(1),'')
  assert.equal(s.stats.dropped,1)
  w.advance(40)
  assert.equal(s.leases[1].ip,s.bindings[1].ip)
  check(w)
})

test('an old DNS answer survives a record edit, then NXDOMAIN survives a repair until negative cache expiry',()=>{
  const n=exampleSite('branch'),pc=nodeOf(n,1),d=nodeOf(n,9)
  pc.liveAddress='fixed';pc.liveProfile='dns';pc.liveEvery=300
  d.ttl=24
  const w=createLive(n),key='1/'+n.name
  w.advance(14)
  const expires=w.state.dns[key].until
  d.record='missing';w.change(n)
  w.burst()
  assert.equal(w.state.events[0].title,'Cached DNS answer')
  assert.equal(w.state.packets.length,0)
  w.advance(expires-w.state.time)
  assert.equal(w.state.dns[key],undefined)
  w.burst();w.advance(12)
  assert.equal(w.state.dns[key].value,'NXDOMAIN')
  d.record='fixed';w.change(n);w.burst()
  assert.match(w.state.events[0].detail,/cached/)
  w.advance(60);w.burst();w.advance(12)
  assert.equal(w.state.dns[key].value,'192.0.2.80')
  check(w)
})

test('a second client uses the recursive resolver cache, then answers locally with the remaining TTL',()=>{
  const n=exampleSite('recursive')
  n.nodes.push({...appliance('pc',8,32,80),liveProfile:'off'})
  n.links.push(attach(n,2,8))
  nodeOf(n,1).liveProfile='dns'
  const w=createLive(n)
  w.advance(25)
  const cache=w.state.dns
  assert.equal(cache['3/net.'].kind,'Delegation')
  assert.equal(cache['3/example.net.'].kind,'Delegation')
  nodeOf(n,8).liveProfile='dns';w.change(n);w.advance(10)
  assert.ok(byTitle(w,'Resolver cache hit').some(e=>e.client===8))
  assert.ok(byTitle(w,'Client cache hit').some(e=>e.client===8))
  assert.equal(cache['8/'+n.name].until,cache['3/'+n.name].until)
  assert.equal(byTitle(w,'Authoritative answer').length,1)
  nodeOf(n,1).liveProfile='off';w.change(n)
  w.flush('dns')
  assert.equal(count(w.state.dns),0)
  w.burst(8);w.advance(21)
  assert.equal(byTitle(w,'Authoritative answer').length,2)
  check(w)
})

test('MACs expire on silent switches and a port outage flushes only the affected directions',()=>{
  const {n,w,s}=busy(44)
  const entries=Object.values(s.mac),client=entries.find(e=>e.port===1)
  assert.ok(client)
  assert.equal(client.v,10)
  linkOf(n,1,2).up=false;w.change(n)
  assert.ok(!Object.values(s.mac).some(e=>e.port===1))
  assert.ok(Object.values(s.mac).some(e=>e.port===11))
  for(const pc of clients(n))pc.liveProfile='off'
  w.change(n);w.advance(40)
  assert.equal(s.packets.length,0)
  assert.ok(count(s.mac)>0)
  w.advance(300)
  assert.equal(count(s.mac),0)
  assert.ok(byTitle(w,'MAC aged out').length)
  check(w)
})

test('STP keeps the backup discarding for the selected convergence interval',()=>{
  for(const [tree,wait] of [['rapid',3],['classic',30]]){
    const n=exampleSite('campus')
    for(const pc of clients(n))pc.liveAddress='fixed'
    for(const sw of n.nodes.filter(n=>n.kind==='switch'))sw.tree=tree
    const w=createLive(n)
    w.advance(2)
    linkOf(n,2,4).up=false;w.change(n)
    assert.equal(w.state.stats.dropped,1)
    assert.ok(w.tree(10).ports.get('3-4').waiting)
    w.advance(wait-1)
    assert.ok(w.tree(10).ports.get('3-4').blocked)
    w.advance()
    assert.equal(w.tree(10).ports.get('3-4').blocked,false)
    w.advance(20)
    assert.ok(byTitle(w,'Ping reply').length)
    check(w)
  }
})

test('VLAN, MACsec and underlay MTU changes apply to frames currently crossing an edge',()=>{
  for(const [which,a,b,key,value,detail] of [
    ['busy',1,2,'access',20,/VLAN or STP blocked/],
    ['busy',2,3,'secA','gold',/MACsec policy changed/],
    ['overlay',2,3,'mtu',1500,/MTU reduced/]
  ]){
    const n=exampleSite(which),w=createLive(n)
    w.advance(a===1?1:2)
    const p=w.state.packets.find(p=>p.client===1)
    assert.deepEqual([p.flight.from,p.flight.to],[a,b])
    if(which==='overlay')assert.equal(p.flight.bytes,1550)
    const l=linkOf(n,a,b),was=l[key]
    l[key]=value;w.change(n)
    assert.match(byTitle(w,'Dropped in flight').find(e=>e.tx===p.id).detail,detail)
    l[key]=was;w.change(n);w.advance(45)
    assert.ok(w.state.clients[1].ok)
    check(w)
  }
})

test('ZTP uses the current service policy when the request reaches the boot server',()=>{
  const n=exampleSite('branch')
  nodeOf(n,1).liveProfile='ztp'
  const w=createLive(n)
  w.advance(38)
  assert.equal(w.state.packets[0].stage,'Fetch configuration')
  nodeOf(n,10).trust='content';w.change(n)
  w.advance(12)
  assert.equal(w.state.clients[1].booted,false)
  assert.equal(byTitle(w,'ZTP verification failed').length,1)
  nodeOf(n,10).trust='valid';w.change(n);w.advance(35)
  assert.ok(w.state.clients[1].booted)
  check(w)
})

test('live settings round trip, missing generator fields get defaults and invalid state starts cleanly',()=>{
  const {n,w}=busy()
  const raw=JSON.stringify(n)
  const legacy=JSON.parse(raw)
  for(const pc of clients(legacy))for(const field of Object.keys(pc))if(field.startsWith('live'))delete pc[field]
  const imported=parseSite(JSON.stringify(legacy))
  assert.deepEqual(imported,parseSite(raw))
  const data=JSON.parse(w.save())
  data.state.packets[0].flight.to=21
  assert.equal(createLive(n,JSON.stringify(data)).restored,false)
  assert.equal(createLive(n,'broken').restored,false)
  assert.equal(createLive(exampleSite('branch'),w.save()).restored,false)
  nodeOf(n,1).liveEvery=0
  assert.throws(()=>parseSite(JSON.stringify(n)))
  nodeOf(n,1).liveEvery=12;nodeOf(n,1).liveTarget=10
  assert.equal(nodeOf(parseSite(JSON.stringify(n)),1).liveTarget,10)
})

test('remove devices during discovery, routing, DNS and replies on all enterprise presets',()=>{
  for(const [key] of sitePresets){
    const example=exampleSite(key)
    for(const t of [2,12,30,37])for(const device of example.nodes){
      const n=structuredClone(example),w=createLive(n)
      w.advance(t)
      removeItem(n,device.id);normalizeSite(n)
      w.change(n);check(w)
      const copy=createLive(n,w.save())
      assert.equal(copy.restored,true)
      copy.advance(42);check(copy)
    }
  }
})
