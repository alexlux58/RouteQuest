import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {exampleSite,siteKey,sitePresets} from '../fabric.js'
import {nodeOf,linkOf} from '../topology.js'
import {createLive} from '../live.js'
import {captureLimit,pcap,captureEpoch} from '../capture.js'
import {checksum,join,u16} from '../wire.js'
import {displayFilter} from '../display-filter.js'

function lab(name='busy',keys=['1-2','3-4']){
  const n=exampleSite(name),w=createLive(n),c=w.capture
  for(const k of keys)c.start(k)
  const frames=(k,filter='')=>c.sessions.get(k).frames.filter(displayFilter(filter))
  return {n,w,c,frames}
}
function verify(f){
  const b=f.bytes
  assert.ok(b.length>=60)
  let offset=0
  for(const p of f.parts){
    assert.equal(p.offset,offset)
    for(const [label,,start,len] of p.fields)assert.ok(start>=0&&len>=0&&start+len<=p.len,p.title+' · '+label)
    if(p.id==='ip'){
      assert.equal(checksum(b.slice(offset,offset+20)),0)
      const data=b.slice(offset+20,offset+256*b[offset+2]+b[offset+3]),proto=b[offset+9]
      if([6,17].includes(proto))assert.equal(checksum(join(b.slice(offset+12,offset+20),[0,proto],u16(data.length),data)),0)
      else if([1,88,89].includes(proto))assert.equal(checksum(data),0)
    }
    offset+=p.len
  }
  assert.equal(offset,b.length)
}
test('a tap is bidirectional and per physical link, including flood copies',()=>{
  const {w,frames}=lab('busy',['1-2','3-4','7-8','7-9'])
  w.advance(60)
  assert.equal(frames('1-2','dhcp.option.type == 82').length,0)
  assert.equal(frames('3-4','dhcp.option.type == 82').length,12)
  assert.ok(frames('7-8','dns').some(f=>f.copy))
  assert.ok(frames('7-9','dns').every(f=>!f.copy))
  for(const [k,ttls] of [['1-2',[64,61]],['3-4',[63,62]],['7-9',[61,64]]]){
    const pair=frames(k,'dns.id == 0x0010')
    assert.deepEqual(pair.map(f=>f.attrs['ip.ttl'][0]),ttls)
    assert.equal(pair[0].src,pair[1].dst)
    assert.equal(pair[0].dst,pair[1].src)
    assert.equal(pair[0].from,pair[1].to)
    assert.deepEqual(pair[1].attrs['dns.a'],['172.16.20.20'])
    assert.deepEqual(pair[0].attrs['udp.srcport'],pair[1].attrs['udp.dstport'])
  }
  assert.equal(frames('3-4','icmp && ip.addr == 172.16.10.100').length,3)
  assert.equal(frames('7-8','icmp').some(f=>!f.copy),false)
})
test('PCAP v2.4 records have the exact captured bytes, timestamp order, length and Ethernet type',()=>{
  const {w,frames}=lab()
  w.advance(60)
  for(const [k,file] of [['3-4','R3-R4'],['1-2','PC1-SW2']]){
    const data=frames(k),pc=Buffer.from(pcap(data))
    assert.deepEqual(pc,readFileSync(new URL('../examples/Busy-branch-'+file+'.pcap',import.meta.url)))
    assert.equal(pc.readUInt32LE(0),0xa1b2c3d4)
    assert.equal(pc.readUInt16LE(4),2)
    assert.equal(pc.readUInt16LE(6),4)
    assert.equal(pc.readUInt32LE(16),65535)
    assert.equal(pc.readUInt32LE(20),1)
    let i=24,last=-1
    for(const f of data){
      const len=pc.readUInt32LE(i+8)
      assert.equal(len,f.bytes.length)
      assert.equal(pc.readUInt32LE(i+12),len)
      assert.equal(pc.readUInt32LE(i),captureEpoch+f.time)
      const t=f.time*1e6+pc.readUInt32LE(i+4)
      assert.ok(t>last);last=t
      assert.deepEqual(pc.slice(i+16,i+16+len),Buffer.from(f.bytes))
      i+=16+len
    }
    assert.equal(i,pc.length)
  }
})
test('arm on an existing frame once, stop, resume, clear, and keep proof of transmission if it later drops',()=>{
  const {w,n,c,frames}=lab('busy',[])
  w.advance(30);c.start('3-4');c.stop('3-4');c.start('3-4')
  const sent=frames('3-4')
  assert.equal(sent.length,1)
  assert.equal(sent[0].src,'172.16.10.102')
  const bytes=sent[0].bytes.slice()
  linkOf(n,3,4).up=false;w.change(n)
  assert.equal(w.state.events[0].tx,sent[0].tx)
  w.advance(30)
  assert.equal(frames('3-4').length,1)
  assert.deepEqual(frames('3-4')[0].bytes,bytes)
  c.stop('3-4')
  linkOf(n,3,4).up=true;w.change(n);w.advance(30)
  assert.equal(frames('3-4').length,1)
  c.start('3-4');w.advance(10)
  assert.ok(frames('3-4').length>1)
  c.clear('3-4')
  assert.equal(frames('3-4').length,0)
  w.advance(10)
  assert.ok(frames('3-4').length)
  n.links=n.links.filter(l=>siteKey(l)!=='3-4');w.change(n)
  assert.ok(!c.taps.has('3-4'))
  assert.ok(frames('3-4').length)
})
test('filter grammar combines protocol, port, address, logical grouping and per-layer fields',()=>{
  const {w,frames}=lab()
  w.advance(60)
  const count=s=>frames('3-4',s).length
  assert.equal(count('dns || udp.port == 67'),18)
  assert.equal(count('dns && dns.flags.response == 1 && dns.qry.name == "boot.example.net"'),3)
  assert.equal(count('ip.addr == 172.16.10.100 && (icmp || udp.port == 53)'),5)
  assert.equal(count('ip.addr != 172.16.10.100 && dns'),4)
  assert.equal(count('!(dns || dhcp || ospf)'),count('icmp'))
  assert.equal(count('bootp && dhcp.option.dhcp == 5'),3)
  assert.equal(count('frame.len >= 1500'),count('icmp'))
  assert.equal(count('IP.PROTO == 89 and ospf.msg == 1'),12)
  assert.equal(count('eth.type == 0x0800'),count(''))
  assert.equal(count('dns && ip.addr == 192.0.2.12'),0)
  for(const bad of ['dns &&','!!','(','foo','dns | dhcp','ip.addr = 1','udp.port == abc','(icmp','dns ? 1','dns || constructor','dns && "bad"','a'.repeat(241)])assert.throws(()=>displayFilter(bad))
})
test('MACsec hides payloads, trunk tagging follows the native VLAN and VXLAN preserves the inner stack',()=>{
  const {w,frames}=lab('busy',['2-3','6-7'])
  w.advance(50)
  const protectedFrames=frames('2-3')
  assert.ok(protectedFrames.length)
  assert.ok(protectedFrames.every(f=>f.protocol==='MACsec'&&!('ip' in f.attrs)&&!Buffer.from(f.bytes).includes('example')))
  assert.ok(frames('6-7','vlan.id == 20 && dns').length)
  const vx=lab('overlay',['2-3'])
  vx.w.advance(5)
  const tunneled=vx.frames('2-3','vxlan.vni == 10100 && icmp.type == 8 && udp.dstport == 4789')
  assert.ok(tunneled.length)
  assert.deepEqual(tunneled[0].parts.map(p=>p.id),['eth','ip','udp','vxlan','eth','ip','icmp'])
  assert.deepEqual(tunneled[0].attrs['ip.len'],[1550,1500])
  const v=lab('inter',['3-4'])
  const l=linkOf(v.n,3,4)
  l.nativeA=l.nativeB=10;v.w.change(v.n);v.w.advance(24)
  assert.ok(v.frames('3-4','icmp && !vlan').length)
  assert.equal(v.frames('3-4','vlan.id == 10').length,0)
  assert.ok(v.frames('3-4','vlan.id == 20').length)
})
test('cold DNS referrals use distinct query IDs and a local cache hit sends nothing',()=>{
  const {w,n,frames}=lab('recursive',['2-3'])
  nodeOf(n,1).liveProfile='dns';w.change(n);w.advance(25)
  const data=frames('2-3','dns')
  assert.equal(data.length,8)
  const questions=frames('2-3','dns.flags.response == 0')
  assert.deepEqual(questions.map(q=>q.attrs['dns.qry.name'][0]),['boot.example.net','net','example.net','boot.example.net'])
  assert.equal(new Set(questions.map(q=>q.attrs['dns.id'][0])).size,4)
  w.burst()
  assert.equal(frames('2-3','dns').length,8)
  assert.ok(w.state.stats.hits>0)
})
test('all enterprise presets and routing modes have consistent dissections, lengths and checksums',()=>{
  const seen=new Set()
  for(const key of [...sitePresets.map(([id])=>id),'EIGRP','BGP','IS-IS','RIP','ztp','legacy']){
    const preset=sitePresets.some(([id])=>id===key)?key:'branch'
    const n=exampleSite(preset)
    if(['EIGRP','BGP','IS-IS','RIP'].includes(key))for(const r of n.nodes.filter(x=>x.kind==='router'))r.protos=[key]
    if(['ztp','legacy'].includes(key)){
      nodeOf(n,1).liveProfile='ztp'
      if(key==='legacy'){nodeOf(n,1).profile='legacy';nodeOf(n,8).policy='legacy'}
    }
    const w=createLive(n),plain=createLive(n)
    for(const l of n.links)w.capture.start(siteKey(l))
    w.advance(62);plain.advance(62)
    if(preset==='branch'){
      linkOf(n,3,4).up=false
      for(const game of [w,plain]){game.change(n);game.advance(15)}
    }
    assert.deepEqual(w.save(),plain.save())
    for(const t of w.capture.sessions.values())for(const f of t.frames){
      verify(f);seen.add(f.protocol)
    }
  }
  assert.deepEqual([...seen].sort(),['BGP','DHCP','DNS','EIGRP','ICMP','IS-IS','MACsec','OSPF','RIP','STP','TFTP','TLS','VXLAN'])
})
test('the bounded tap ring evicts the oldest frame without damaging independent buffers',()=>{
  const {w,c,n}=lab('busy',[])
  for(const l of n.links)c.start(siteKey(l))
  w.advance(450)
  const all=[...c.sessions.values()]
  const kept=all.flatMap(t=>t.frames)
  assert.equal(kept.length,captureLimit)
  assert.ok(all.some(t=>t.evicted>0))
  for(const t of all)assert.equal(t.evicted+t.frames.length,t.total)
  for(const f of kept)verify(f)
})
