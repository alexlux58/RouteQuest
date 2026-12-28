import {test} from 'node:test'
import assert from 'node:assert/strict'
import {training,optionBook,settingsFor} from '../protocols.js'
import {simulateProtocol,spanningTree} from '../network.js'

const lab=id=>training.find(l=>l.id===id)
const run=(id,over={})=>simulateProtocol(id,{...settingsFor(lab(id)),...over})
const end=sim=>sim.events.at(-1)
const find=(sim,key)=>sim.events.find(e=>e.title.includes(key))
const row=(event,key)=>event.rows.find(r=>r[1]===key)
const key=(a,b)=>[a,b].sort().join('+')
const fixesByLab={
  dns:{transport:'tcp',repeat:'30'},dhcp:{path:'relay82',renew:'t2'},ztp:{policy:'secure',dns:'on',trust:'valid'},
  switching:{age:'600'},vlan:{allowed:'10,20',route:'yes'},stp:{priority:'32768',mode:'rapid'},
  macsec:{peer:'match',mode:'encrypt',event:'rekey'},vxlan:{mtu:'1550',vni:'10100',route:'both'},
  finale:{trunk:'yes',path:'relay82',policy:'secure',dns:'on',trust:'valid'}
}

test('Each exercise starts healthy and each repair has a failing start and working solution',()=>{
  assert.equal(training.length,9)
  for(const t of training){
    assert.ok(run(t.id).ok,t.name)
    const broken=settingsFor(t,true)
    assert.equal(run(t.id,broken).ok&&t.pass(broken),false,t.id)
    const fixed={...broken,...fixesByLab[t.id]}
    assert.ok(run(t.id,fixed).ok&&t.pass(fixed),t.id)
    assert.ok(t.quiz[1][t.quiz[2]])
  }
})

test('All settings combinations yield finite events with actual paths, valid endpoints and stable snapshots',()=>{
  let count=0
  for(const t of training){
    let configs=[{...t.base}]
    for(const ctl of t.controls)configs=configs.flatMap(c=>ctl.options.map(([v])=>({...c,[ctl.key]:v})))
    for(const c of configs){
      const r=simulateProtocol(t.id,c)
      count++
      const ids=r.nodes.map(n=>n[0]),pairs=r.links.map(([a,b])=>key(a,b))
      assert.ok(r.events.length&&r.events.length<=40)
      assert.equal(end(r).kind,r.ok?'ok':'bad')
      for(const f of r.events){
        assert.ok(ids.includes(f.from)&&ids.includes(f.to))
        assert.ok(f.title&&f.why&&!JSON.stringify(f).includes('undefined'))
        for(const path of f.tracks)for(let i=1;i<path.length;i++)assert.ok(pairs.includes(key(path[i],path[i-1])))
        for(const line of f.rows)assert.equal(line.length,4)
      }
    }
  }
  assert.ok(count>1500)
  console.log(count+' protocol configurations')
})

test('DNS recurses on behalf of a stub, follows shortened queries, expires records independently',()=>{
  const upstream=r=>r.events.filter(e=>e.from==='dns'&&['auth','net','root'].includes(e.to))
  const base=run('dns')
  assert.deepEqual(upstream(base).map(f=>f.to),['root','net','auth'])
  assert.deepEqual(upstream(base).map(f=>f.fields.Question),['net. IN NS','example.net. IN NS','boot.example.net. IN A'])
  assert.equal(base.events[0].fields.ID,base.events[8].fields.ID)
  assert.equal(base.events[0].rows.length,3)
  assert.ok(find(base,'Reuse cached data'))
  assert.equal(base.events.at(-2).fields.TTL,'90 s')
  for(const [delay,sequence] of [['180',['auth']],['420',['net','auth']],['1000',['root','net','auth']]]){
    assert.deepEqual(upstream(run('dns',{repeat:delay})).slice(3).map(e=>e.to),sequence)
  }
  assert.equal(upstream(run('dns',{minimize:'no'}))[0].fields.Question,'boot.example.net. IN A')
  assert.equal(upstream(run('dns',{query:'alias',repeat:'75'})).length,4)
  assert.match(end(run('dns',{query:'AAAA'})).fields.Result,/^2001:db8/)
})
test('A negative answer differs from timeout. Truncation triggers a separate TCP lookup',()=>{
  const nx=run('dns',{query:'missing'})
  assert.equal(nx.events.at(-2).fields.RCODE,'NXDOMAIN')
  assert.equal(nx.events.at(-2).fields.TTL,'30 s')
  const empty=run('dns',{query:'TXT'})
  assert.equal(empty.events.at(-2).fields.RCODE,'NOERROR')
  assert.equal(end(empty).fields.Result,'NODATA')
  for(const transport of ['root','blocked']){
    const outage=run('dns',{transport})
    assert.equal(outage.ok,false)
    assert.equal(outage.events.at(-2).fields.RCODE,'SERVFAIL')
  }
  const tcp=run('dns',{transport:'tcp'})
  assert.ok(find(tcp,'truncated')&&find(tcp,'Retry over TCP')&&tcp.ok)
})
test('DHCP selection, relay scope, symmetric option 82 handling and lease timers',()=>{
  const r=run('dhcp')
  const [discover,relayed,offered,offer,request,forwarded,ack,clientAck]=r.events
  assert.equal(discover.fields.giaddr,'0.0.0.0')
  assert.equal(relayed.fields.giaddr,'10.10.10.1')
  for(const step of [relayed,offered,forwarded,ack])assert.ok(step.fields['82 · relay info'])
  for(const step of [discover,offer,request,clientAck])assert.equal(step.fields['82 · relay info'],undefined)
  assert.equal(request.fields[50],offer.fields.yiaddr)
  assert.equal(request.fields[54],clientAck.fields[54])
  assert.equal(clientAck.fields[58],'1800 s')
  assert.equal(clientAck.fields[59],'3150 s')
  assert.ok(find(r,'T1 ·').fields.UDP.includes('192.0.2.10:67'))
  assert.ok(find(r,'T2 ·').fields.UDP.includes('255.255.255.255:67'))
  assert.ok(!find(run('dhcp',{renew:'t1'}),'T2 ·'))
  assert.equal(row(end(run('dhcp',{renew:'expire'})),'Address')[2],'Removed')
  assert.equal(row(end(run('dhcp',{renew:'nak'})),'State')[2],'INIT')
  assert.equal(end(run('dhcp',{path:'off'})).from,'gw')
  assert.ok(!run('dhcp',{pool:'strict',path:'relay'}).ok)
  assert.ok(!run('dhcp',{pool:'empty'}).ok)
  assert.ok(!run('dhcp',{path:'local'}).events.some(f=>f.from==='gw'))
  assert.equal(new Set(optionBook.map(([n])=>n)).size,23)
})
test('Provisioning needs compatible boot hints, appropriate DNS, and valid trust state',()=>{
  for(const client of ['secure','vendor','legacy','address']){
    const fixture={client,policy:client}
    const healthy=run('ztp',fixture)
    assert.ok(healthy.ok)
    assert.equal(!!find(healthy,'Resolve the bootstrap'),client!=='address')
    assert.equal(run('ztp',{...fixture,dns:'off'}).ok,client==='address')
    assert.ok(!run('ztp',{...fixture,trust:'content'}).ok)
  }
  assert.equal(run('ztp',{trust:'server'}).ok,false)
  assert.equal(run('ztp',{policy:'legacy'}).ok,false)
  const r=run('ztp',{policy:'vendor'})
  assert.equal(find(r,'DHCPACK to the client').fields[43],undefined)
})
test('Finale isolates the next failure after each single fix',()=>{
  const c=settingsFor(lab('finale'),true)
  const failures=['trunk','Circuit','boot instructions','bootstrap address','safely']
  for(const [k,v] of Object.entries(fixesByLab.finale)){
    const r=run('finale',c)
    assert.equal(r.ok,false)
    assert.ok(end(r).title.includes(failures.shift()),end(r).title)
    c[k]=v
  }
  const r=run('finale',c)
  assert.ok(r.ok)
  assert.deepEqual(find(r,'Receive the onboarding data').tracks,[['boot','gw','sw','pc']])
})
test('A switch learns by source. Aged unicast and broadcast only flood member ports',()=>{
  const cold=run('switching')
  assert.deepEqual(find(cold,'Flood eligible').tracks,[['sw','b'],['sw','c']])
  assert.equal(find(cold,'B replies').rows.filter(([d])=>d==='VLAN 10').length,2)
  assert.deepEqual(find(run('switching',{observer:'20'}),'Flood eligible').tracks,[['sw','b']])
  assert.equal(end(run('switching',{flow:'warm',idle:'360'})).fields['First frame'],'Flood')
  assert.equal(end(run('switching',{flow:'warm',idle:'360',age:'600'})).fields['First frame'],'Known unicast')
  assert.equal(find(run('switching',{port:'move'}),'MAC move').fields.Ingress,'P4')
  assert.ok(!run('switching',{port:'down'}).ok)
})
test('VLAN access, routed TTL and MAC rewrite, native mismatch on the return',()=>{
  assert.equal(find(run('vlan'),'Carry the VLAN').fields.VID,'10')
  assert.equal(end(run('vlan',{native:'20/10'})).from,'x')
  assert.equal(end(run('vlan',{native:'10/20'})).from,'y')
  assert.equal(run('vlan',{remote:'20'}).ok,false)
  const r=run('vlan',{remote:'20',route:'yes'})
  assert.equal(find(r,'Route between').fields.TTL,'64 → 63')
  assert.equal(find(r,'Carry the VLAN').fields.VID,'20')
  assert.ok(r.ok)
})
test('Spanning tree elections, tie breaks, expensive links and every single cut',()=>{
  const cfg=settingsFor(lab('stp'))
  assert.equal(spanningTree({...cfg,priority:'24576'}).root,'a')
  assert.equal(spanningTree({...cfg,priority:'32768'}).root,'b')
  assert.equal(spanningTree({...cfg,cost:'8'}).parent.c,'a')
  assert.equal(spanningTree({...cfg,cost:'20'}).parent.c,'b')
  for(const priority of ['8192','24576','32768'])for(const cost of ['4','8','20']){
    const c={...cfg,priority,cost}
    assert.equal(spanningTree(c).blocked.length,1)
    for(const key of ['ab','bc','ac']){
      const result=spanningTree(c,key)
      assert.equal(result.blocked.length,0)
      assert.equal(result.tree.length,2)
      assert.ok(!result.tree.includes(key))
    }
  }
})
test('MACsec keeps user data closed on missing peers, distinguishes validation and ordering',()=>{
  for(const peer of ['absent','mismatch']){
    const s=run('macsec',{peer})
    assert.ok(!s.ok&&!s.events.some(e=>e.from==='a'))
  }
  const valid=run('macsec')
  assert.match(find(valid,'protected frame').fields['Security tag'],/AN 1 · PN 1/)
  assert.match(find(valid,'return direction').fields['Security tag'],/SCI B/)
  assert.equal(run('macsec',{event:'late'}).ok,false)
  assert.equal(run('macsec',{event:'late',window:'8'}).ok,true)
  assert.equal(run('macsec',{event:'invalid',window:'8'}).ok,false)
})
test('VXLAN distinguishes encapsulation size, underlay and remote mapping failures',()=>{
  assert.ok(run('vxlan',{payload:'1450',mtu:'1500'}).ok)
  assert.equal(end(run('vxlan',{mtu:'1500'})).fields.Excess,'50 B')
  assert.equal(end(run('vxlan',{vni:'10200'})).from,'y')
  const lost=run('vxlan',{route:'back'})
  assert.ok(find(lost,'Decapsulate')&&!lost.ok)
  assert.equal(end(lost).fields.Direction,'Return')
  assert.ok(!run('vxlan',{learning:'none'}).ok)
  assert.ok(find(run('vxlan',{learning:'imet'}),'replication list'))
  assert.equal(find(run('vxlan'),'Route by').fields['Outer TTL'],63)
})
