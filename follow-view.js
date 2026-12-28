import {icon} from './icons.js'
import {island} from './art.js'
import {equipment} from './fabric.js'
import {liveStamp} from './live.js'
import {compareHeaders} from './follow.js'

const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const ports=h=>esc(h.from.name)+' → '+esc(h.to.name)
const layers={frame:'Frame',eth:'Ethernet',ip:'IPv4',vlan:'802.1Q VLAN',udp:'UDP',tcp:'TCP',icmp:'ICMP',vxlan:'VXLAN',
  dns:'DNS',dhcp:'DHCP',tls:'TLS',tftp:'TFTP',macsec:'MACsec',llc:'Logical Link Control',isis:'IS-IS'}
function layerName(key){
  const [prefix,id]=key.split('.')
  return (id?'Outer ':'')+(layers[id||prefix]||esc(key.toUpperCase()))
}
function insight(a,b,left,right,groups){
  if(!b)return 'Only one transmission is available for this message. There is no second on-wire header to compare.'
  if(a===b)return 'Both columns show the same transmission. Choose a different hop in either column.'
  if([left,right].some(x=>x.protocol==='MACsec'))return 'MACsec hides the payload on the protected link. A hidden field may still be present. Compare two unprotected hops to see inside.'
  if(a.m!==b.m){
    if(left.protocol==='DHCP'&&right.protocol==='DHCP')return 'Different DHCP messages can share a transaction ID. Check the relay address, UDP ports and option 82 on either side of the relay.'
    if(left.protocol==='DNS'&&right.protocol==='DNS')return 'These are separate DNS messages. Match the transaction ID and question, then compare the response flag and UDP ports.'
    return 'These are separate messages in one exchange. Each message starts with its own IP header and time to live.'
  }
  const changed=(key,name)=>groups.find(g=>g.key===key)?.fields.find(f=>f.label===name&&f.changed)
  const tunnel=left.protocol==='VXLAN'
  if(tunnel!==(right.protocol==='VXLAN'))return 'VXLAN wraps the original frame with outer Ethernet, IP, UDP and tunnel headers. The inner headers stay aligned in both columns.'
  if(changed('outer.ip','Time to live'))return 'The underlay router decrements the outer time to live (TTL) and updates its checksum. The inner IP packet keeps its TTL.'
  if(changed('ip','Time to live'))return 'Each forwarding router reduces the IP time to live (TTL) by one, updates the header checksum and builds a new Ethernet frame. The IP endpoints stay the same.'
  if(changed('vlan','VLAN ID'))return 'The switch changes how the VLAN is carried on the wire. A tagged frame includes a four-byte 802.1Q header. The IP time to live stays the same.'
  if(!groups.some(g=>g.changes))return 'All visible fields match. A switch can forward the same Ethernet frame without changing the IP time to live.'
  return 'Highlighted fields differ between these two transmissions. A dash means the field is absent on that link.'
}

function diagnosis(result,message){
  const h=message.hops.at(-1),where=esc(result.at.name)
  const key=result.phase,reason=esc(result.title),time=liveStamp(result.time)
  let title=reason,detail=esc(result.detail)
  if(key==='link'){
    title='Dropped on '+ports(h)
    detail=esc(message.stage)+' · '+esc(result.problem||result.detail)+'. '+esc(h.to.name)+' never received the frame.'
  }else if(key==='node'){
    title='Dropped at '+where+' · '+reason
    if(result.title==='Forwarding loop'){
      const start=message.hops.findIndex(x=>x.from.id===result.at.id)
      const loop=message.hops.slice(start)
      const cause=loop.some(x=>x.lookup?.converging)?' while routes were converging':''
      const path=loop.map(x=>esc(x.from.name)).concat(where).join(' → ')
      detail=esc(message.stage)+' · '+path+' looped'+cause+'. '+where+' repeated the same lookup'+(h?.lookup?' for '+esc(h.lookup.destination):'')+', so the lab stopped forwarding.'
    }
    else{
      if(result.title==='Packet exceeds MTU')detail+=' The maximum transmission unit (MTU) limits packet size on that link.'
      detail+=' No frame left '+where+' for this step.'
    }
  }else if(key==='service'){
    title=reason+' · Delivered to '+where
    detail=esc(message.stage)+' arrived. '+detail
  }else if(key==='cancelled')title='Exchange interrupted · '+reason
  else if(key==='success')title='Delivered · '+reason
  return {title,detail,time}
}

export function createFollowView(world,{btn,list,refresh}){
  const capture=world.capture
  const center=track=>{
    const hop=track.querySelector('[aria-pressed=true]')
    if(hop)track.scrollLeft=hop.offsetLeft+(hop.offsetWidth-track.clientWidth)/2
  }
  const resize=new ResizeObserver(entries=>{for(const {target} of entries)center(target)})
  let frame,ref,steps,index=0,colA=0,colB=0,only=true,timer=0,tracking=false,cache=''
  const active=()=>!!ref
  const journey=()=>ref.journey
  const latest=()=>journey().messages.at(-1)
  const current=()=>steps[index]
  const pending=()=>active()&&!journey().outcome
  const edge=()=>pending()?latest().hops.at(-1):null
  function collect(){
    // A failure before transmission is an observable decision with no frame.
    steps=journey().messages.flatMap((m,i)=>(m.hops.length?m.hops:[null]).map((h,j)=>({m,i,h,j})))
  }
  function go(n){
    index=Math.min(steps.length-1,Math.max(0,n))
    const {m,j}=current()
    const next=j+1<m.hops.length
    colA=index-(next||!j?0:1)
    colB=next?index+1:index
  }
  function stop(){
    clearInterval(timer);timer=0
  }
  function open(f){
    stop()
    frame=f;ref=capture.follow(f)
    if(!ref)return
    collect();go(steps.findIndex(s=>s.h===ref.hop))
    only=true;tracking=pending()&&index===steps.length-1;cache=''
  }
  function close(){
    stop();resize.disconnect();frame=ref=steps=null;cache=''
  }
  function end(){
    collect();go(steps.length-1)
    tracking=pending()
  }
  function act(key,value){
    const playing=!!timer
    stop();tracking=false
    if(key==='fp-step')go(index+Number(value))
    if(key==='fp-hop')go(+value)
    if(key==='fp-message')go(steps.findIndex(s=>s.i===+value))
    if(key==='fp-anchor')go(steps.findIndex(s=>s.h===ref.hop))
    if(key==='fp-end')end()
    if(key==='fp-a')colA=+value
    if(key==='fp-b')colB=+value
    if(key==='fp-diff')only=!only
    if(key==='fp-replay'&&!playing){
      go(0)
      timer=setInterval(()=>{
        go(index+1)
        if(index===steps.length-1)stop()
        refresh()
      },1250)
    }
  }

  function status(){
    const j=journey(),m=latest(),r=j.outcome
    const good=r?.phase==='success',bad=r&&!good&&r.phase!=='boundary'
    const {title,detail,time}=r?diagnosis(r,m):{title:'In flight · '+ports(edge()),detail:esc(m.stage)+' is crossing this link. Advance the simulation to see what happens.',time:liveStamp(world.state.time)}
    const jump=steps.length>1&&index!==steps.length-1?btn('fp-end',bad?(r.phase==='node'||r.phase==='link'?'Show drop':'Show failure'):r?'Last hop':'Live hop','right'):''
    return `<section class="fp-status ${bad?'bad':good?'good':''}" role="status">
      ${icon(bad?'warning':good?'tick':r?'info':'pulse',20)}
      <div><strong>${title}</strong> <time>${time}</time><p>${detail}</p></div>${jump}</section>`
  }
  function controls(running){
    const m=current().m,all=journey().messages
    const stages=all.map((msg,i)=>[i,(i+1)+'. '+esc(msg.stage)+' · '+esc(msg.source.name)+' → '+esc(msg.target.name)])
    const picker=stages.length<=2?stages.map(([i,text])=>btn('fp-message',text,'','fp-stage',i,'aria-pressed="'+(m===all[i])+'"')).join(''):
      list('fp-message',stages,current().i,'Message in exchange')
    const prev=index===0?'disabled':'',next=index===steps.length-1?'disabled':''
    const replay=steps.length>1?btn('fp-replay',timer?'Pause replay':'Replay',timer?'pause':'play'):''
    const hops=steps.length>1?`${btn('fp-step','Previous hop','left','smallbutton',-1,prev)}${btn('fp-step','Next hop','right','smallbutton',1,next)}`:''
    const live=pending()?`<div class="fp-live"><b>${running?'Clock running':'Clock paused'}</b>
      ${btn('fp-advance','+1s','step')}${btn('fp-run','Run to outcome','speed')}${btn('fp-cut','Cut '+ports(edge()),'power','smallbutton fp-cut',edge().time)}</div>`:''
    return `${live}<div class="fp-choose"><div class="fp-stages">${picker}</div><div class="fp-steps">${replay}${hops}</div></div>`
  }
  function path(){
    const {m,h,j}=current(),last=m.hops.at(-1),out=journey().outcome
    const fail=m===latest()&&['node','service'].includes(out?.phase)
    function node(n,cls=''){
      return `<div class="fp-node ${cls}"><canvas aria-hidden="true"></canvas><b>${esc(n.name)}</b></div>`
    }
    const segments=m.hops.map((hop,k)=>{
      const n=index-j+k,active=hop===h,captured=hop===ref.hop,bad=hop.state==='dropped'
      const caption=bad?'Drop':hop.state==='cancelled'?'Stop':hop.state==='flight'?'Live':captured?'Capture':'Hop '+(k+1)
      const cls='fp-hop'+(bad?' lost':'')+(captured?' tapped':'')
      const tag=`<span>${caption}</span><i>${bad?icon('x',16):icon('send',14)}</i><time>${liveStamp(hop.time)}</time>`
      const label='Hop '+(k+1)+' · '+ports(hop)+' · '+caption
      const arrow=btn('fp-hop',tag,'',cls,n,'aria-label="'+label+'" aria-pressed="'+active+'"')
      return arrow+node(hop.to,hop===last&&fail?'failed':hop.state==='received'?'':'waiting')
    })
    const start=m.hops[0]?.from||m.source
    const prefix=m.prefix?.length?`<small>Before checkpoint · ${m.prefix.map(esc).join(' → ')} → </small>`:''
    const header=`<div class="fp-track" tabindex="0" aria-label="Packet path"><div>${prefix}${node(start,!last&&fail?'failed':'')}${segments.join('')}</div></div>`
    if(!h)return header+'<div class="fp-decision">No transmission for this message. Forwarding stopped at '+esc(start.name)+'.</div>'
    const reason={send:'Local send','MAC hit':'Learned MAC address',broadcast:'Broadcast flood','unknown unicast':'Unknown unicast flood'}[h.reason]||esc(h.reason)
    const state={received:'Received',flight:'In flight',dropped:'Dropped',sent:'Sent',cancelled:'Interrupted'}[h.state]
    const wire=h.wire?(h.wire.tunnel?'VXLAN · VNI '+Number(h.wire.tunnel.vni):h.vlan?'VLAN '+Number(h.vlan)+(h.wire.tag?' tagged':' untagged'):'Routed'):''
    const decision=[reason,h.lookup?'toward '+esc(h.lookup.destination)+(h.lookup.converging?' during convergence':''):'',wire,h.wire?.secA&&h.wire.secA!=='off'?'MACsec':'',h.mtu?'MTU '+Number(h.mtu)+' B':''].filter(Boolean).join(' · ')
    return `${header}<div class="fp-decision"><b>Hop ${j+1} of ${m.hops.length} · ${ports(h)}</b>
      <span>${decision}</span><strong class="${esc(h.state)}">${state} ${liveStamp(h.end??h.time)}</strong></div>`
  }

  function comparison(){
    const a=steps[colA],b=steps[colB]
    if(!a.h)return ''
    const sample=s=>capture.headers(s.m,s.h,frame)
    const left=sample(a),right=a===b?null:sample(b)
    const groups=compareHeaders(left,right)
    const changed=groups.reduce((n,g)=>n+g.changes,0)
    const filter=only&&changed>0
    const choices=steps.flatMap(({m,h,i,j},n)=>h?[[n,(i+1)+'.'+(j+1)+'  '+ports(h)+' · '+esc(m.stage)]]:[])
    const one=choices.length===1
    function column(key,n,header){
      const item=steps[n],h=item.h
      const origin=header.number?'Captured #'+header.number:'Simulated hop'
      return `<div class="fp-side"><label><b>${key}</b>${list('fp-'+key.toLowerCase(),choices,n,'Header '+key,one?'disabled':'')}</label>
        <span>${origin} · ${liveStamp(h.time)} · ${esc(header.protocol)} · ${header.length} B</span></div>`
    }
    const summary=right?changed+' changed field'+(changed===1?'':'s'):one?'One transmission':'Choose another hop'
    const title=`<div class="fp-title"><h3>${one?'Packet headers':'Compare headers'}</h3><span>${summary}</span>
      ${changed?btn('fp-diff','Changes only',filter?'check':'sliders','smallbutton','','aria-pressed="'+!!filter+'"'):''}</div>`
    const second=one?'':column('B',colB,right||left)
    const columns=`<div class="fp-columns fp-grid"><b>Field</b>${column('A',colA,left)}${second}</div>`
    const coach=`<div class="fp-tip">${icon('bulb',17)}<p>${insight(a,one?null:b,left,right,groups)}</p></div>`
    const rows=groups.map(g=>{
      if(filter&&!g.changes)return ''
      const fields=g.fields.map(f=>{
        if(filter&&!f.changed)return ''
        const cell=val=>'<code>'+(val===undefined?(f.hidden?'Hidden':'—'):esc(val))+'</code>'
        return `<div class="fp-grid fp-field${f.changed?' different':''}"><span>${esc(f.label)}</span>${cell(f.before)}${one?'':cell(right?f.after:f.before)}</div>`
      }).join('')
      return `<details open><summary>${layerName(g.key)}${g.changes?' · '+g.changes+' changed':''}</summary>${fields}</details>`
    }).join('')
    return `<div class="fp-compare${one?' single':''}">${title}${coach}${columns}${rows}</div>`
  }
  function render(target,running){
    collect()
    if(tracking)end()
    const key=[frame.uid,index,colA,colB,steps.length,only,!!timer,journey().outcome?.time,running].join('|')
    if(cache===key&&target.querySelector('#fp-panel'))return
    cache=key
    const focused=target.contains(document.activeElement)?document.activeElement:null
    const heading=`<div class="fp-head"><h2>${icon('route',20)}Follow packet</h2>
      <span>${esc(frame.protocol)}${frame.tx?' · Exchange #'+frame.tx:''}${frame.copy?' · Flood copy':''}</span>
      ${btn('fp-anchor','Frame '+frame.number+' · '+ports(ref.hop),'pulse','smallbutton fp-anchor')}
      ${btn('fp-back','Back to capture','back')}</div>`
    target.innerHTML=`<section id="fp-panel" aria-label="Follow packet">${heading}${status()}${controls(running)}${path()}${comparison()}
      <p class="fp-foot">Each hop is one physical transmission. Captured headers come from link taps. Other headers use the simulator’s saved forwarding decisions. Replay leaves the clock unchanged.</p></section>`
    const m=current().m,nodes=[m.hops[0]?.from||m.source,...m.hops.map(h=>h.to)]
    target.querySelectorAll('canvas').forEach((canvas,k)=>{
      const {kind,id}=nodes[k],role=kind==='pc'?'start':kind==='switch'||kind==='vtep'?'hub':'user'
      island(canvas,+id,role,k===current().j||k===current().j+1,false,equipment[kind]?.[2])
    })
    const track=target.querySelector('.fp-track')
    resize.disconnect();resize.observe(track);center(track)
    if(focused){
      const {lab,value,field}=focused.dataset
      const el=field?target.querySelector('[data-field="'+field+'"]'):lab?target.querySelector('[data-lab="'+lab+'"][data-value="'+value+'"]'):null
      el?.focus({preventScroll:true})
    }
  }
  return {active,pending,edge,open,close,stop,act,end,render}
}
