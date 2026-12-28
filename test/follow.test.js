import test from 'node:test'
import assert from 'node:assert/strict'
import {createLive} from '../live.js'
import {exampleSite,siteKey,sitePresets} from '../fabric.js'
import {nodeOf,linkOf} from '../topology.js'
import {compareHeaders} from '../follow.js'
import {encodeHop} from '../wire.js'

function lab(name='busy',keys=['3-4']){
  const n=exampleSite(name),w=createLive(n),c=w.capture
  for(const k of keys)c.start(k)
  const frames=k=>c.sessions.get(k).frames
  const find=(tx,k='3-4')=>c.follow(frames(k).find(f=>f.tx===tx))
  return {n,w,c,frames,find}
}
const names=m=>[m.hops[0].from,...m.hops.map(h=>h.to)].map(n=>n.name).join(' ')
const diff=(c,m,i,j)=>compareHeaders(c.headers(m,m.hops[i]),c.headers(m,m.hops[j]))
const changed=groups=>groups.flatMap(g=>g.fields.filter(f=>f.changed).map(f=>g.key+'.'+f.label))
const field=(groups,key,label)=>groups.find(g=>g.key===key).fields.find(f=>f.label===label)

test('a late tap sees the real path before and after recording, even after the log rolls over',()=>{
  const {n,w,c,frames,find}=lab('busy',[])
  w.advance(27);c.start('3-4');c.stop('3-4');c.start('3-4')
  const f=frames('3-4')[0],{journey:j,message:m,hop:h}=find(4)
  assert.equal(frames('3-4').length,1)
  assert.equal(m.hops.length,3)
  assert.equal(h.state,'flight')
  assert.equal(j.outcome,undefined)
  assert.equal(m.hops[2],h)
  assert.equal(c.headers(m,h).parts,f.parts)
  assert.equal(c.headers(m,m.hops[0]).number,undefined)
  c.stop('3-4')
  w.advance(10)
  assert.equal(j.outcome.phase,'success')
  assert.equal(j.outcome.time,37)
  assert.deepEqual(j.messages.map(names),['PC1 SW2 R3 R4 R6 SW7 DNS9','DNS9 SW7 R6 R4 R3 SW2 PC1'])
  assert.deepEqual(j.messages.map(m=>m.state),['delivered','delivered'])
  assert.deepEqual(m.hops.map(h=>h.end),[26,27,28,29,30,31])
  assert.deepEqual(changed(diff(c,m,2,3)),['eth.Destination','eth.Source','ip.Time to live','ip.Header checksum'])
  assert.equal(field(diff(c,m,2,3),'ip','Time to live').after,'62')
  assert.equal(field(diff(c,m,4,5),'vlan','VLAN ID').before,'20')
  assert.ok(!changed(diff(c,m,4,5)).includes('ip.Time to live'))
  const before=m.hops.map(h=>c.headers(m,h))
  linkOf(n,6,7).nativeA=20;nodeOf(n,9).role='root'
  linkOf(n,3,4).up=false;w.change(n);w.advance(500)
  assert.ok(!w.state.events.some(e=>e.tx===4))
  assert.deepEqual(m.hops.map(h=>c.headers(m,h)),before)
  assert.equal(c.follow(f).journey,j)
  assert.equal(names(m),'PC1 SW2 R3 R4 R6 SW7 DNS9')
})

test('one outage can interrupt a query on the wire and cause a later loop on a different reply',()=>{
  const {n,w,c,frames,find}=lab()
  w.advance(30)
  const {journey:cut,hop}=find(6),{journey:loop}=find(4)
  const bytes=frames('3-4').at(-1).bytes.slice()
  linkOf(n,3,4).up=false;w.change(n)
  assert.equal(cut.outcome.phase,'link')
  assert.equal(cut.outcome.problem,'link down')
  assert.equal(cut.outcome.time,30)
  assert.equal(hop.state,'dropped')
  assert.equal(cut.messages.length,1)
  assert.equal(loop.outcome,undefined)
  w.advance(5)
  assert.equal(loop.outcome.phase,'node')
  assert.equal(loop.outcome.title,'Forwarding loop')
  assert.equal(loop.outcome.at.name,'R6')
  assert.equal(loop.outcome.time,35)
  const [q,r]=loop.messages
  assert.equal(q.state,'delivered')
  assert.equal(r.state,'dropped')
  assert.equal(names(r),'DNS9 SW7 R6 R4 R6')
  assert.equal(r.hops.at(-1).state,'received')
  assert.deepEqual(r.hops.at(-1).lookup,{destination:'R3',converging:true})
  assert.equal(r.hops.at(-1).reason,'OSPF · metric 45')
  linkOf(n,3,4).up=true;w.change(n);w.advance(55)
  assert.equal(find(6).journey.outcome.problem,'link down')
  assert.deepEqual(frames('3-4').find(f=>f.tx===6).bytes,bytes)
  assert.equal(c.follow(frames('3-4').find(f=>!f.tx)).journey.outcome.phase,'boundary')
})

test('a node rejection creates no phantom egress, and a service rejection preserves successful receipt',()=>{
  const {n,w,find}=lab('overlay',['1-2','2-3'])
  w.advance()
  linkOf(n,2,3).mtu=1500;w.change(n);w.advance()
  const {journey:j,message:m}=find(1,'1-2')
  assert.equal(j.outcome.at.name,'VTEP2')
  assert.equal(j.outcome.phase,'node')
  assert.match(j.outcome.detail,/1550 B exceeds 1500 B/)
  assert.equal(m.hops.length,1)
  assert.equal(m.hops[0].state,'received')
  const busy=lab()
  busy.w.advance(30)
  nodeOf(busy.n,9).active=false;busy.w.change(busy.n);busy.w.advance()
  const {journey:failed,message:delivered}=busy.find(4)
  assert.equal(failed.outcome.phase,'service')
  assert.equal(failed.outcome.at.name,'DNS9')
  assert.equal(failed.outcome.title,'DNS unavailable')
  assert.equal(delivered.state,'delivered')
  assert.equal(failed.messages.length,1)
})

test('an original and its extra flood exit have independent outcomes',()=>{
  for(const cut of [true,false]){
    const {n,w,c,find}=lab('busy',['7-8','7-9'])
    w.advance(30)
    const {journey:branch,hop:h}=find(4,'7-8'),{journey:main}=find(4,'7-9')
    assert.ok(branch.branch)
    assert.equal(names(branch.messages[0]),'PC1 SW2 R3 R4 R6 SW7 DHCP8')
    assert.equal(h.state,'flight')
    c.stop('7-8')
    if(cut){linkOf(n,7,8).up=false;w.change(n)}
    w.advance(9)
    assert.equal(h.state,cut?'dropped':'received')
    assert.equal(branch.outcome.phase,cut?'link':'boundary')
    assert.equal(main.outcome.phase,'success')
    assert.equal(branch.messages.length,1)
    assert.equal(main.messages.length,2)
  }
})

test('security, VLAN and MTU failures retain the specific policy in effect at the loss',()=>{
  for(const [preset,key,time,edit,why] of [
    ['busy','1-2',1,{access:20},/Access port is in VLAN 20/],
    ['busy','2-3',2,{secA:'gold'},/profiles disagree/],
    ['overlay','2-3',2,{mtu:1500},/1500 B for a 1550 B packet/]
  ]){
    const {n,w,find}=lab(preset,[key])
    w.advance(time)
    const {journey:j}=find(1,key)
    const l=n.links.find(l=>siteKey(l)===key)
    const old={...l}
    Object.assign(l,edit);w.change(n)
    Object.assign(l,old);w.change(n)
    assert.equal(j.outcome.phase,'link')
    assert.match(j.outcome.problem,why)
  }
})

test('VXLAN compares the outer stack separately from the original headers',()=>{
  const {w,c,find}=lab('overlay',['2-3'])
  w.advance(10)
  const {message:m}=find(1,'2-3')
  assert.equal(names(m),'PC1 VTEP2 R3 VTEP5 PC6')
  const tunnel=diff(c,m,1,2)
  assert.deepEqual(changed(tunnel),['outer.eth.Destination','outer.eth.Source','outer.ip.Time to live','outer.ip.Header checksum'])
  assert.equal(field(tunnel,'outer.ip','Time to live').after,'63')
  assert.equal(field(tunnel,'ip','Time to live').after,'64')
  for(const [i,j] of [[0,1],[2,3]]){
    const changes=changed(diff(c,m,i,j))
    assert.ok(changes.includes('vxlan.VXLAN network identifier'))
    assert.ok(changes.every(k=>/^(outer\.|frame\.|vxlan\.)/.test(k)))
  }
  assert.deepEqual(changed(diff(c,m,0,3)),[])
})

test('MACsec never reveals inner fields or fabricates an unsampled packet number',()=>{
  const {w,c,find}=lab()
  w.advance(38)
  const {message:m}=find(4)
  const sec=c.headers(m,m.hops[1])
  assert.deepEqual(sec.parts.map(p=>p.id),['eth','macsec'])
  const groups=diff(c,m,0,1)
  assert.equal(field(groups,'macsec','Packet number').after,'Not sampled')
  assert.ok(field(groups,'ip','Time to live').hidden)
  assert.ok(!field(groups,'ip','Time to live').changed)
  assert.ok(!changed(groups).includes('dns.Transaction ID'))
})

test('a restored flight keeps its history and a pre-feature checkpoint resumes from its current hop',()=>{
  const {w,n}=lab('busy',[])
  w.advance(30)
  for(const partial of ['older','stale','']){
    const saved=JSON.parse(w.save())
    if(partial==='older')for(const p of saved.state.packets)delete p.journey
    if(partial==='stale')for(const p of saved.state.packets)p.journey.messages.at(-1).hops.pop()
    const run=createLive(n,JSON.stringify(saved)),c=run.capture
    assert.ok(run.restored)
    c.start('3-4')
    const {journey:j,message:m}=c.follow(c.sessions.get('3-4').frames[0])
    run.advance(10)
    assert.equal(names(m),partial?'R3 R4 R6 SW7 DNS9':'PC12 SW2 R3 R4 R6 SW7 DNS9')
    assert.deepEqual(m.prefix,partial?['PC12','SW2']:undefined)
    assert.equal(j.outcome.phase,'success')
  }
})

test('every recorded data frame matches the frozen encoder inputs on every enterprise preset',()=>{
  const seen=new Set()
  for(const preset of [...sitePresets.map(([key])=>key),'ztp','legacy']){
    const n=exampleSite(['ztp','legacy'].includes(preset)?'branch':preset)
    if(['ztp','legacy'].includes(preset))nodeOf(n,1).liveProfile='ztp'
    if(preset==='legacy'){nodeOf(n,1).profile='legacy';nodeOf(n,8).policy='legacy'}
    const w=createLive(n),c=w.capture
    for(const link of n.links)c.start(siteKey(link))
    w.advance(60)
    for(const tap of c.sessions.values())for(const frame of tap.frames){
      const {journey:j,message:m,hop:h}=c.follow(frame)
      assert.equal(h.from.id,frame.from)
      assert.equal(h.to.id,frame.to)
      assert.equal(h.time,frame.time)
      if(!frame.tx){
        assert.equal(j.outcome.phase,'boundary')
        assert.equal(m.hops.length,1)
        assert.equal(h.state,'sent')
        continue
      }
      assert.equal(j.tx,frame.tx)
      assert.equal(!!j.branch,frame.copy)
      const rebuilt=encodeHop(m.packet,h.wire,frame.number)
      assert.deepEqual(rebuilt.bytes,frame.bytes)
      assert.deepEqual(rebuilt.parts,frame.parts)
      seen.add(rebuilt.protocol)
    }
  }
  assert.deepEqual([...seen].sort(),['DHCP','DNS','ICMP','MACsec','TFTP','TLS','VXLAN'])
})

test('a missing route stops at the tunnel ingress with the earlier access header still readable',()=>{
  const n=exampleSite('overlay')
  linkOf(n,2,3).up=false;linkOf(n,2,4).up=false
  const w=createLive(n),c=w.capture
  c.start('1-2');w.advance(3)
  const {journey:j,message:m,hop:h}=c.follow(c.sessions.get('1-2').frames[0])
  assert.equal(j.outcome.title,'No route')
  assert.equal(j.outcome.at.name,'VTEP2')
  assert.match(j.outcome.detail,/cannot reach VTEP5/)
  assert.equal(m.hops.length,1)
  assert.equal(c.headers(m,h).protocol,'ICMP')
  assert.equal(h.state,'received')
})
