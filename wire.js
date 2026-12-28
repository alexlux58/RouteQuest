// Byte layout and field ranges are built together. The hex pane, display
// filters and PCAP writer all consume the same immutable transmission.
import {siteMac,siteIP,vlanIP,macFor,secured} from './fabric.js'
import {nodeOf,side} from './topology.js'

const encoder=new TextEncoder()
export const ascii=s=>encoder.encode(s)
export const hex=(x,width=2)=>x.toString(16).padStart(width,'0')
export const u16=x=>[x>>>8&255,x&255]
export const u32=x=>[...u16(x>>>16),...u16(x)]
export const ipBytes=s=>s.split('.').map(Number)
const ip=ipBytes
export const mac=s=>s.split(':').map(x=>parseInt(x,16))
export function join(...pieces){
  const result=new Uint8Array(pieces.reduce((n,b)=>n+b.length,0))
  let i=0
  for(const p of pieces){result.set(p,i);i+=p.length}
  return result
}
export function checksum(bytes){
  let sum=0
  for(let i=0;i<bytes.length;i+=2)sum+=(bytes[i]<<8)+(bytes[i+1]||0)
  while(sum>65535)sum=(sum>>>16)+(sum&65535)
  return (~sum)&65535
}
export const layer=(id,title,bytes,fields=[],attrs={})=>({id,title,bytes,fields,attrs})
export const size=layers=>layers.reduce((n,l)=>n+l.bytes.length,0)
const fieldHex=(bytes,i)=>'0x'+hex(bytes[i])+hex(bytes[i+1])
const any='0.0.0.0',all='255.255.255.255'
export function ipv4(src,dst,proto,data,ttl=64,id=0){
  const len=20+size(data)
  const b=join([0x45,0],u16(len),u16(id),[64,0,ttl,proto,0,0],ip(src),ip(dst))
  b.set(u16(checksum(b)),10)
  const label=({1:'ICMP',6:'TCP',17:'UDP',88:'EIGRP',89:'OSPF'})[proto]
  return [layer('ip','Internet Protocol Version 4 · '+src+' → '+dst,b,[
    ['Version / header length','4 / 20 bytes',0,1],['DSCP / ECN','0 / 0',1,1],['Total length',len,2,2],
    ['Identification',fieldHex(b,4),4,2],['Flags / fragment offset','Don’t fragment / 0',6,2],
    ['Time to live',ttl,8,1],['Protocol',label+' ('+proto+')',9,1],['Header checksum',fieldHex(b,10),10,2],
    ['Source address',src,12,4],['Destination address',dst,16,4]
  ],{'ip.addr':[src,dst],'ip.src':src,'ip.dst':dst,'ip.proto':proto,'ip.ttl':ttl,'ip.len':len}),...data]
}
export function transport(src,dst,a,b,data,tcp=null){
  const id=tcp?'tcp':'udp',n=tcp?20:8,len=n+size(data),off=tcp?16:6
  const bytes=join(u16(a),u16(b),tcp?join(u32(tcp.seq),u32(tcp.ack),[80,24,128,0,0,0,0,0]):[...u16(len),0,0])
  const sum=checksum(join(ip(src),ip(dst),[0,tcp?6:17],u16(len),bytes,...data.map(d=>d.bytes)))
  bytes.set(u16(sum||65535),off)
  const fields=[['Source port',a,0,2],['Destination port',b,2,2]]
  if(tcp)fields.push(['Sequence number',tcp.seq,4,4],['Acknowledgment',tcp.ack,8,4],['Header length / flags','20 bytes · PSH, ACK',12,2],['Window',32768,14,2])
  else fields.push(['Length',len,4,2])
  fields.push(['Checksum',fieldHex(bytes,off),off,2])
  return [layer(id,(tcp?'Transmission Control':'User Datagram')+' Protocol · '+a+' → '+b,bytes,fields,
    {[id+'.port']:[a,b],[id+'.srcport']:a,[id+'.dstport']:b}),...data]
}
const ethType=t=>'0x'+hex(t,4)+' · '+({2048:'IPv4',33024:'802.1Q',35045:'MACsec'})[t]
export function ethernet(src,dst,data,vlan=0,llc=false){
  const t=llc?size(data):0x0800,outer=vlan?0x8100:t
  const eth=layer('eth',llc?'IEEE 802.3':'Ethernet II',join(mac(dst),mac(src),u16(outer)),[
    ['Destination',dst,0,6],['Source',src,6,6],[llc?'Length':'EtherType',llc?outer:ethType(outer),12,2]
  ],{'eth.addr':[src,dst],'eth.src':src,'eth.dst':dst,...(!llc?{'eth.type':outer}:{})})
  const tags=vlan?[layer('vlan','802.1Q VLAN · '+vlan,join(u16(vlan),u16(t)),[
    ['Priority / drop eligible','0 / 0',0,2],['VLAN ID',vlan,0,2],['Encapsulated type',ethType(t),2,2]
  ],{'vlan.id':vlan})]:[]
  return [eth,...tags,...data]
}
export function frame(layers,protocol,info,src,dst,extra={}){
  // Preserve the observed bytes only on a protected link. No plaintext or
  // functional key material is included in the symbolic MACsec payload.
  const attrs={},parts=[],data=[]
  let pos=0
  for(const l of layers){
    for(const [key,val] of Object.entries(l.attrs)) (attrs[key]??=[]).push(...[val].flat())
    attrs[l.id]=[true]
    parts.push({id:l.id,title:l.title,fields:l.fields,offset:pos,len:l.bytes.length})
    data.push(l.bytes)
    pos+=l.bytes.length
  }
  if(pos<60){
    data.push(new Uint8Array(60-pos))
    parts.push({id:'padding',title:'Ethernet padding',offset:pos,len:60-pos,fields:[]})
  }
  const bytes=join(...data)
  attrs['frame.len']=[bytes.length]
  return {protocol,info,src,dst,attrs,parts,bytes,...extra}
}
export function onWire(l,layers,protocol,info,src,dst,pn){
  if(!secured(l))return frame(layers,protocol,info,src,dst)
  const {attrs,bytes,fields}=layers[0],n=Math.max(48,size(layers)-12)
  const eth=layer('eth','Ethernet II',join(bytes.slice(0,12),u16(0x88e5)),
    [...fields.slice(0,2),['EtherType',ethType(0x88e5),12,2]],{...attrs,'eth.type':0x88e5})
  const opaque=layer('macsec','MACsec · simulated protected frame',join([0x0c,0],u32(pn),new Uint8Array(n+16)),[
    ['Control / association','Encrypted · AN 0',0,1],['Short length',0,1,1],['Packet number',pn,2,4],
    ['Protected data','Opaque placeholder · '+n+' bytes',6,n],['Integrity check value','Placeholder · 16 bytes',6+n,16]
  ],{'macsec.pn':pn})
  return frame([eth,opaque],'MACsec','Protected payload · symbolic only',attrs['eth.src'],attrs['eth.dst'])
}

const leaseType={DISCOVER:1,OFFER:2,REQUEST:3,RENEW:3,REBIND:3,ACK:5,NAK:6}
function leaseMessage(p,m){
  const phase=p.reply?p.response:p.request
  const type=leaseType[phase],reply=p.reply,refresh=['RENEW','REBIND'].includes(p.request)
  const xid=(0x52000000+p.id)>>>0,client=siteMac(p.client)
  const ci=refresh?p.offered:any,yi=reply&&phase!=='NAK'?p.offered:any
  const gi=p.relay&&(reply||m.relayHop)?vlanIP(p.v):any
  const flags=p.request==='RENEW'?0:32768
  const prefix=join([reply?2:1,1,6,m.relayHop?1:0],u32(xid),u16(0),u16(flags),ip(ci),ip(yi),ip(any),ip(gi),mac(client),new Uint8Array(202),[99,130,83,99])
  const fields=[['Operation',reply?'BOOTREPLY (2)':'BOOTREQUEST (1)',0,1],['Hardware / address length','Ethernet / 6',1,2],['Hops',prefix[3],3,1],
    ['Transaction ID','0x'+hex(xid,8),4,4],['Flags',flags?'Broadcast':'Unicast',10,2],['Client IP · ciaddr',ci,12,4],
    ['Your IP · yiaddr',yi,16,4],['Next server · siaddr',any,20,4],['Relay IP · giaddr',gi,24,4],['Client MAC',client,28,6],
    ['Magic cookie','63 82 53 63',236,4]]
  const bytes=[...prefix],options=[]
  function opt(id,label,data,value){
    fields.push([id+' · '+label,value,bytes.length,data.length+2])
    options.push(id);bytes.push(id,data.length,...data)
  }
  opt(53,'Message type',[type],(refresh&&!reply?'REQUEST · '+phase:phase)+' ('+type+')')
  if(reply||phase==='REQUEST')opt(54,'Server ID',ip(m.server),m.server)
  if(!reply){
    opt(61,'Client identifier',[1,...mac(client)],client)
    if(phase==='REQUEST')opt(50,'Requested IP',ip(p.offered),p.offered)
    const ask=[1,3,6,51,58,59,66,67,143,150]
    opt(55,'Parameter request list',ask,ask.join(', '))
  }else if(type!==6){
    opt(1,'Subnet mask',[255,255,255,0],'255.255.255.0')
    const o=m.settings
    if(o.gateway)opt(3,'Router',ip(o.gateway),o.gateway)
    if(o.dns)opt(6,'DNS server',ip(o.dns),o.dns)
    for(const [id,label,t] of [[51,'Lease',o.life],[58,'T1 renewal',Math.floor(o.life/2)],[59,'T2 rebinding',Math.floor(o.life*7/8)]])
      opt(id,label,u32(t),t+' s')
    if(o.policy==='secure'){
      const url='https://boot.example.net/'
      opt(143,'SZTP redirect',[...u16(url.length),...ascii(url)],url)
    }else if(o.policy==='legacy'||o.policy==='address'){
      if(o.policy==='legacy')opt(66,'TFTP server',ascii('boot.example.net'),'boot.example.net')
      else if(o.boot)opt(150,'TFTP address',ip(o.boot),o.boot)
      opt(67,'Boot file',ascii('branch.cfg'),'branch.cfg')
    }else if(o.policy==='vendor'){
      const url='https://boot.example.net/'
      opt(43,'Lab vendor URL',[1,url.length,...ascii(url)],url)
    }
  }
  if(p.circuit&&m.relayHop){
    const tag='VLAN-'+p.v
    opt(82,'Relay agent information',[1,tag.length,...ascii(tag)],'Circuit ID '+tag)
  }
  bytes.push(255)
  while(bytes.length<300)bytes.push(0)
  const info='DHCP '+phase+' · '+client+(m.relayHop?' · via '+gi:'')+(yi!==any?' · '+yi:'')
  return {protocol:'DHCP',info,data:layer('dhcp','Dynamic Host Configuration Protocol · '+phase,new Uint8Array(bytes),fields,
    {'dhcp.option.dhcp':type,'dhcp.option.type':options,'dhcp.ip.relay':gi,'dhcp.ip.your':yi,'dhcp.hw.mac_addr':client,'dhcp.id':xid})}
}

const dnsName=s=>new Uint8Array([...s.replace(/\.$/,'').split('.').flatMap(label=>[label.length,...ascii(label)]),0])
function dnsMessage(p,m){
  const upstream=m.upstream,answer=m.response,qr=Number(answer)
  const id=m.dnsID,q=m.q.replace(/\.$/,''),type=m.ns?2:1
  const rr=answer&&(upstream?p.rr:{value:p.answer,ttl:m.ttl})
  const negative=rr?.value==='NXDOMAIN'
  const referral=answer&&upstream&&p.role!=='auth'
  const authoritative=answer&&(upstream&&p.role==='auth'||m.local)
  const flags=(answer?0x8000:0)|(authoritative?1024:0)|(!upstream?256:0)|(answer&&!upstream&&!m.local?128:0)|(negative?3:0)
  const answers=answer&&!negative&&!referral?1:0
  const head=join(u16(id),u16(flags),u16(1),u16(answers),u16(referral?1:0),u16(0))
  const question=join(dnsName(q),u16(type),u16(1))
  const fields=[['Transaction ID','0x'+hex(id,4),0,2],['Flags','0x'+hex(flags,4)+' · '+(answer?'Response':'Query'),2,2],
    ['QR / AA / RD / RA',[qr,+authoritative,+!upstream,+(answer&&!upstream&&!m.local)].join(' / '),2,2],['Response code',negative?'NXDOMAIN (3)':'NOERROR (0)',2,2],
    ['Questions / answers','1 / '+answers,4,4],['Authority / additional',(referral?1:0)+' / 0',8,4],
    ['Question',q,12,question.length-4],['Type / class',(m.ns?'NS (2)':'A (1)')+' · IN',12+question.length-4,4]]
  const attrs={'dns.id':id,'dns.flags.response':qr,'dns.qry.name':q,'dns.qry.type':type,'dns.flags.rcode':negative?3:0}
  let record=[],value=''
  if(answers||referral){
    const owner=referral?dnsName(p.zone):[192,12]
    value=referral?(p.role==='root'?'ns.net':'ns.example.net'):rr.value
    const rdata=referral?dnsName(value):ip(value)
    record=join(owner,u16(referral?2:1),u16(1),u32(rr.ttl),u16(rdata.length),rdata)
    const i=12+question.length+owner.length
    fields.push([referral?'Authority':'Answer',referral?p.zone+' NS':q+' A',i-owner.length,owner.length+4],
      ['Time to live',rr.ttl+' s',i+4,4],[referral?'Name server':'Address',value,i+10,rdata.length])
    attrs['dns.resp.ttl']=rr.ttl
    if(answers)attrs['dns.a']=value
  }
  const info=(answer?negative?'NXDOMAIN':referral?'Referral':'Response':'Query')+' 0x'+hex(id,4)+' · '+(m.ns?'NS ':'A ')+q+(value?' → '+value:'')
  return {protocol:'DNS',info,data:layer('dns','Domain Name System · '+(answer?'Response':'Query'),join(head,question,record),fields,attrs)}
}

function echoMessage(p){
  const type=p.stage==='Echo reply'?0:8,seq=p.id&65535
  const body=new Uint8Array(p.size-28)
  body.set(ascii('RouteQuest · simulated echo').slice(0,body.length))
  const bytes=join([type,0,0,0],u16(p.client),u16(seq),body)
  bytes.set(u16(checksum(bytes)),2)
  return {protocol:'ICMP',info:p.stage+' · id '+p.client+' · seq '+seq,data:layer('icmp','Internet Control Message Protocol · '+p.stage,bytes,[
    ['Type',p.stage+' ('+type+')',0,1],['Code',0,1,1],['Checksum',fieldHex(bytes,2),2,2],['Identifier',p.client,4,2],['Sequence',seq,6,2],['Echo data',body.length+' bytes',8,body.length]
  ],{'icmp.type':type,'icmp.seq':seq,'icmp.ident':p.client})}
}
function provision(p,m){
  const response=p.stage==='Configuration'
  if(p.legacy){
    const bytes=response?join([0,3,0,1],ascii('RouteQuest example')):join([0,1],ascii('branch.cfg\0octet\0'))
    const port=49152+p.id%8000
    return {protocol:'TFTP',info:p.stage+' · TFTP',data:layer('tftp','Trivial File Transfer Protocol',bytes,[
      ['Opcode',response?'DATA (3)':'Read request (1)',0,2],[response?'Block':'File and mode',response?'1':'branch.cfg · octet',2,response?2:bytes.length-2]
    ],{ztp:true}),ports:response?[55001,port]:[port,69]}
  }
  // The game models the request and result, with no handshake or credentials.
  const bytes=join([23,3,3,0,48],new Uint8Array(48)),clientPort=51000+p.id%10000
  return {protocol:'TLS',info:'ZTP · '+p.stage+' · illustrative TLS data',data:layer('tls','TLS · symbolic ZTP exchange',bytes,[
    ['Content type','Application data (23)',0,1],['Record version','0x0303',1,2],['Length',48,3,2],['Payload','Opaque placeholder',5,48]
  ],{ztp:true}),ports:response?[443,clientPort]:[clientPort,443],tcp:{seq:1,ack:response?54:1}}
}

// Freeze source, destination and service choices at message creation. A
// configuration edit downstream cannot rewrite an existing IP packet.
export function messageInfo(net,p,address){
  const m={src:address(p.a)||any,dst:p.destination==='broadcast'?all:p.destination}
  if(p.kind==='dhcp'){
    const server=nodeOf(net,p.server),gi=vlanIP(p.v)
    m.server=address(p.server)
    m.relayHop=!!p.relay&&(p.reply?p.b===p.relay:p.a===p.relay)
    if(p.reply)m.src=m.server
    else if(m.relayHop)m.src=gi
    else if(!['RENEW','REBIND'].includes(p.request))m.src=any
    if(p.reply&&m.relayHop)m.dst=gi
    if(p.reply){
      const resolver=nodeOf(net,server.dnsHost)||net.nodes.find(n=>n.role==='resolver')||net.nodes.find(n=>n.role==='local')
      const boot=nodeOf(net,server.bootHost)||net.nodes.find(n=>n.kind==='boot')
      m.settings=p.offer||{gateway:server.gateway?gi:'',life:server.lease,dns:server.resolver&&resolver?address(resolver.id):'',policy:server.policy,boot:boot?address(boot.id):''}
    }
  }else if(p.q){
    m.upstream=!!(p.a===p.upstream||p.b===p.upstream)
    m.local=nodeOf(net,p.resolver)?.role==='local'
    m.response=m.upstream?p.a===p.upstream:p.stage==='DNS reply'
    m.ns=m.upstream&&!!p.askNS
    m.q=m.ns?p.zone:p.q
    m.ttl=Math.max(0,(p.until||0)-p.sent)
    m.dnsID=(4*p.id+(m.upstream?{root:1,tld:2,auth:3}[p.role]:0))&65535
  }
  return m
}

// Keep the inputs to the encoder, not one copy of a potentially jumbo
// payload per hop. Neither a replay nor a late tap reads today's topology.
export function wireMessage(p){
  const {id,kind,client,stage,size,messageNo,message,request,reply,response,offered,relay,v,circuit,legacy,zone,role,rr,answer}=p
  return {id,kind,client,stage,size,messageNo,message,request,reply,response,offered,relay,v,circuit,legacy,zone,role,rr,answer}
}
export function wireHop(net,l,p,to){
  const f=p.flight,leg=p.legs[p.leg]
  const tag=l.mode==='trunk'&&l['native'+side(l,f.from)]!==f.v?f.v:0
  const left=leg.v?macFor(nodeOf(net,leg.from),leg.v):siteMac(f.from)
  const right=leg.broadcast?'ff:ff:ff:ff:ff:ff':leg.v?macFor(nodeOf(net,leg.to),leg.v):siteMac(to)
  const tunnel=p.tunnel?{...p.tunnel,a:siteIP(nodeOf(net,p.tunnel.start)),b:siteIP(nodeOf(net,p.tunnel.end))}:null
  return {from:f.from,to,tag,left,right,tunnel,ttl:p.ttl??64,secA:l.secA,secB:l.secB}
}
export function encodeHop(p,wire,pn){
  const {tag,left,right}=wire,m=p.message
  const {src,dst}=m
  let msg
  if(p.kind==='ping')msg=echoMessage(p)
  else if(p.kind==='dhcp'){
    msg=leaseMessage(p,m)
    msg.ports=m.relayHop?[67,67]:p.reply?[67,68]:[68,67]
  }else if(p.stage==='Fetch configuration'||p.stage==='Configuration')msg=provision(p,m)
  else{
    msg=dnsMessage(p,m)
    const port=49152+(m.dnsID%16000)
    msg.ports=m.response?[53,port]:[port,53]
  }
  const id=(p.id*32+(p.messageNo||0))&65535
  const body=msg.ports?transport(src,dst,...msg.ports,[msg.data],msg.tcp):[msg.data]
  const packet=ipv4(src,dst,msg.tcp?6:msg.ports?17:1,body,wire.ttl,id)
  const inner=ethernet(left,right,packet,tag)
  if(!wire.tunnel)return onWire(wire,inner,msg.protocol,msg.info,src,dst,pn)
  const {vni,ttl,a,b}=wire.tunnel
  const vx=layer('vxlan','Virtual eXtensible LAN · VNI '+vni,join([8,0,0,0],u32(vni).slice(1),[0]),[
    ['Flags','0x08 · VNI present',0,1],['VXLAN network identifier',vni,4,3]
  ],{'vxlan.vni':vni})
  const tunnel=ipv4(a,b,17,transport(a,b,54000+p.client,4789,[vx,...inner]),ttl??64,id)
  const outer=ethernet(siteMac(wire.from),siteMac(wire.to),tunnel)
  return onWire(wire,outer,'VXLAN','VNI '+vni+' · '+msg.protocol+' · '+msg.info,a,b,pn)
}
