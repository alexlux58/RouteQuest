// Compact examples for the live adjacency messages. Control packets use
// the lab's interface addresses and tables. They are never sent to a socket.
import {peerIP,nodeOf,side} from './topology.js'
import {siteIP,siteMac} from './fabric.js'
import {join,layer,ethernet,ipv4,transport,ipBytes,mac,u16,u32,onWire,checksum,hex} from './wire.js'
const ip=ipBytes
const zero=[0,0,0,0],mask=[255,255,255,255]
const checksumText=(bytes,i)=>'0x'+hex(bytes[i])+hex(bytes[i+1])
function fletcher(bytes,start,i){
  let a=0,b=0
  for(const v of bytes.subarray(start)){a=(a+v)%255;b=(b+a)%255}
  let x=((bytes.length-i-1)*a-b)%255
  if(x<=0)x+=255
  let y=510-a-x
  if(y>255)y-=255
  bytes[i]=x;bytes[i+1]=y
}
const llc=sap=>layer('llc','Logical Link Control',new Uint8Array([sap,sap,3]),[
  ['Destination SAP','0x'+hex(sap),0,1],['Source SAP','0x'+hex(sap),1,1],['Control','Unnumbered information',2,1]
])

export function spanningFrame(net,l,tree,port,pn){
  const n=nodeOf(net,port.designated),state=tree.table.get(n.id)
  const root=nodeOf(net,state.root),rapid=n.tree==='rapid',dst='01:80:c2:00:00:00'
  const bridge=x=>[...u16(x.priority+tree.v),...mac(siteMac(x.id))]
  const label=x=>(x.priority+tree.v)+' · '+siteMac(x.id)
  const bytes=join([0,0,rapid?2:0,rapid?2:0,rapid?0x3c:0],bridge(root),u32(state.cost),bridge(n),
    [128,port.peer],u16(Math.min(19,state.parent?1:0)*256),u16(20*256),u16(512),u16(15*256),rapid?[0]:[])
  const bpdu=layer('stp',rapid?'Rapid Spanning Tree Protocol':'Spanning Tree Protocol',bytes,[
    ['Protocol identifier',0,0,2],['Version',rapid?'Rapid (2)':'Classic (0)',2,1],['BPDU type',rapid?'Rapid (2)':'Configuration (0)',3,1],
    ['Flags',rapid?'Designated · forwarding':'0',4,1],['Root bridge',label(root),5,8],['Root path cost',state.cost,13,4],
    ['Sender bridge',label(n),17,8],['Port ID','0x80'+hex(port.peer),25,2],['Max age', '20 s',29,2],['Hello time','2 s',31,2],['Forward delay','15 s',33,2]
  ],{'stp.root.cost':state.cost})
  const src=siteMac(n.id)
  return onWire(l,ethernet(src,dst,[llc(0x42),bpdu],0,true),'STP',(rapid?'Rapid ':'')+'BPDU · root '+siteMac(root.id)+' · cost '+state.cost,src,dst,pn)
}
function ospf(n,peer,hello,routing,time){
  const rid=siteIP(n),other=siteIP(peer),type=hello?1:4
  const extra=[]
  let body
  if(hello){
    body=join([255,255,255,252],u16(10),[2,1],u32(40),zero,zero,ip(other))
    extra.push(['Hello interval','10 s',28,2],['Dead interval','40 s',32,4],['Neighbor ID',other,44,4])
  }else{
    const adj=routing.adj.get(n.id).filter(e=>e.modes.includes('OSPF'))
    const links=adj.map(e=>join([10,0,e.peer,e.peer],ip(peerIP(e.peer,n.id)),[1,0],u16(e.link['cost'+side(e.link,n.id)])))
    links.push(join(ip(rid),mask,[3,0],u16(0)))
    const lsa=join([0,1,2,1],ip(rid),ip(rid),u32(0x80000001+time),[0,0],u16(24+12*links.length),[0,0],u16(links.length),...links)
    fletcher(lsa,2,16)
    body=join(u32(1),lsa)
    extra.push(['Advertised LSAs',1,24,4],['Link-state advertisement','Router LSA (1)',31,1],['Advertising router',rid,36,4],
      ['LSA checksum',checksumText(lsa,16),44,2],['Links',links.length,50,2])
    adj.forEach((e,i)=>extra.push(['Link to R'+e.peer,'Cost '+e.link['cost'+side(e.link,n.id)],52+12*i,12]))
  }
  const data=join([2,type],u16(24+body.length),ip(rid),u32(n.area),new Uint8Array(12),body)
  data.set(u16(checksum(data)),12)
  const info=hello?'Hello':'Link State Update'
  return layer('ospf','Open Shortest Path First · '+info,data,[
    ['Version',2,0,1],['Type',info+' ('+type+')',1,1],['Packet length',data.length,2,2],['Router ID',rid,4,4],['Area',n.area,8,4],
    ['Checksum',checksumText(data,12),12,2],['Authentication','None',14,2],...extra
  ],{'ospf.msg':type})
}

function isis(n,hello,time){
  const level=n.level,type=hello?14+level:16+2*level
  const system=mac(siteMac(n.id)),sys=siteMac(n.id)
  const head=[0x83,27,1,0,type,1,0,0]
  const tlvs=join([129,1,204,132,4],ip(siteIP(n)))
  const info=hello?'LAN Hello':'Link State PDU'
  let bytes,fields=[['PDU type',info+' · level '+level,4,1]]
  if(hello){
    const tail=join([1,4,3,73],u16(n.area),tlvs)
    bytes=join(head,[level],system,u16(30),u16(27+tail.length),[64],system,[1],tail)
    fields.push(['Source ID',sys,9,6],['Holding time','30 s',15,2],['PDU length',bytes.length,17,2])
  }else{
    const tail=join(tlvs,[128,12,0,128,128,128],ip(siteIP(n)),mask)
    bytes=join(head,u16(27+tail.length),u16(1200),system,[0,0],u32(time+1),[0,0,level],tail)
    fletcher(bytes,12,24)
    fields.push(['PDU length',bytes.length,8,2],['Remaining lifetime','1200 s',10,2],['LSP ID',sys+'.00-00',12,8],
      ['Sequence',time+1,20,4],['Checksum',checksumText(bytes,24),24,2],['IPv4 reachability',siteIP(n)+'/32',bytes.length-8,8])
  }
  return layer('isis','IS-IS · '+info,bytes,fields)
}
function rip(m,routing){
  const {from,to,periodic}=m
  const rows=[],fields=[['Command','Response (2)',0,1],['Version',2,1,1]]
  for(const [id,row] of routing.tables.get(from)){
    if(!periodic&&!m.update.includes(id)&&!m.withdraw.includes(id))continue
    const cost=id===from?1:row.entries.find(e=>e.proto==='RIP'&&e.via!==to)?.metric
    if(!cost&&!m.withdraw?.includes(id))continue
    const metric=m.withdraw?.includes(id)?16:Math.min(16,cost+Number(id!==from))
    fields.push([row.prefix,'Metric '+metric,4+rows.length*20,20])
    rows.push(join([0,2,0,0],[10,0,id,id],mask,zero,u32(metric)))
  }
  return layer('rip','Routing Information Protocol · Response',join([2,2,0,0],...rows),fields)
}
function eigrp(n,m,routing,time){
  const hello=m.periodic,op=hello?5:1
  const fields=[['Version',2,0,1],['Opcode',hello?'Hello (5)':'Update (1)',1,1],['Sequence',hello?0:time,8,4],['Autonomous system',n.group,18,2]]
  const tlvs=[]
  if(hello){
    tlvs.push(new Uint8Array([0,1,0,12,1,0,1,0,0,0,0,15]))
    fields.push(['Hold time','15 s',30,2])
  }else for(const id of [...m.update,...m.withdraw]){
    const route=routing.tables.get(n.id).get(id).entries.find(e=>e.proto==='EIGRP')
    const delay=m.withdraw.includes(id)?0xffffffff:(route?.delay||0)*256
    const bw=Math.floor(10000/(route?.bw||100))*256
    fields.push(['IPv4 internal route','10.0.'+id+'.'+id+'/32 · '+(delay===0xffffffff?'withdrawn':'update'),20+tlvs.length*29,29])
    tlvs.push(join([1,2,0,29],zero,u32(delay),u32(bw),[0,5,220,route?.path?.length-1||0,255,1,0,0,32,10,0,id,id]))
  }
  const bytes=join([2,op,0,0],zero,u32(hello?0:time),zero,[0,0],u16(n.group),...tlvs)
  bytes.set(u16(checksum(bytes)),2)
  return layer('eigrp','Enhanced Interior Gateway Routing Protocol',bytes,[...fields,['Checksum',checksumText(bytes,2),2,2]])
}
function bgp(n,m,routing,src){
  const keep=m.periodic,type=keep?4:2
  const desc=keep?'KEEPALIVE':'UPDATE',fields=[['Marker','16 × ff',0,16],['Type',desc+' ('+type+')',18,1]]
  let data=[]
  if(!keep){
    const encode=list=>list.flatMap(i=>[32,10,0,i,i])
    const gone=encode(m.withdraw),reach=encode(m.update)
    const route=routing.tables.get(n.id).get(m.update[0])?.entries.find(e=>e.proto.endsWith('BGP'))
    const path=[...(m.mode==='eBGP'?[n.asn]:[]),...(route?.asPath||[])]
    const asns=path.length?[2,path.length,...path.flatMap(u16)]:[]
    const attrs=reach.length?join([64,1,1,0,64,2,asns.length],asns,[64,3,4],ip(src),m.mode==='iBGP'?[64,5,4,...u32(route?.lp??100)]:[]):[]
    data=join(u16(gone.length),gone,u16(attrs.length),attrs,reach)
    if(gone.length)fields.push(['Withdrawn',m.withdraw.map(i=>'10.0.'+i+'.'+i+'/32').join(', '),21,gone.length])
    if(attrs.length)fields.push(['Path attributes','AS path '+(path.join(' ')||'local')+' · next hop '+src,23+gone.length,attrs.length],
      ['Reachable',m.update.map(i=>'10.0.'+i+'.'+i+'/32').join(', '),23+gone.length+attrs.length,reach.length])
  }
  const bytes=join(new Uint8Array(16).fill(255),u16(19+data.length),[type],data)
  return layer('bgp',m.mode+' · '+desc,bytes,[...fields,['Length',bytes.length,16,2]],{'bgp.type':type})
}
export function routingFrame(net,l,m,routing,tap,time){
  const {from,to,mode,periodic}=m
  const n=nodeOf(net,from),peer=nodeOf(net,to),pn=tap.total+1
  let src=peerIP(to,from),dst=peerIP(from,to),left=siteMac(from),right=siteMac(to)
  if(mode==='IS-IS'){
    right=n.level===1?'01:80:c2:00:00:14':'01:80:c2:00:00:15'
    const data=ethernet(left,right,[llc(254),isis(n,periodic,time)],0,true)
    return onWire(l,data,'IS-IS','Level '+n.level+(periodic?' Hello':' LSP'),left,right,pn)
  }
  const multicast={OSPF:5,EIGRP:10,RIP:9}[mode]
  if(multicast){
    dst='224.0.0.'+multicast
    right='01:00:5e:00:00:'+hex(multicast)
  }
  let data,proto,info
  if(mode==='OSPF'){
    data=[ospf(n,peer,periodic,routing,time)];proto=89;info=periodic?'Hello':'Link State Update'
  }else if(mode==='RIP'){
    data=transport(src,dst,520,520,[rip(m,routing)]);proto=17;info=periodic?'Response':'Triggered response'
  }else if(mode==='EIGRP'){
    data=[eigrp(n,m,routing,time)];proto=88;info=periodic?'Hello':'Update'
  }else{
    const part=bgp(n,m,routing,src)
    const seq=tap.streams[from]||1,ack=tap.streams[to]||1
    tap.streams[from]=seq+part.bytes.length
    const ports=from<to?[49000,179]:[179,49000]
    data=transport(src,dst,...ports,[part],{seq,ack});proto=6;info=mode+(periodic?' KEEPALIVE':' UPDATE')
  }
  const body=ipv4(src,dst,proto,data,mode==='iBGP'?64:1,time)
  return onWire(l,ethernet(left,right,body),mode.endsWith('BGP')?'BGP':mode,info,src,dst,pn)
}
