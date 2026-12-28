import {icon} from './icons.js'
import {siteKey,sitePort,secured,linkReady} from './fabric.js'
import {liveStamp} from './live.js'
import {hex} from './wire.js'
import {pcap,captureLimit} from './capture.js'
import {displayFilter,captureProtocols} from './display-filter.js'

const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const palette={DHCP:'#ffd47a',DNS:'#89dbff',ICMP:'#61efbf',TLS:'#c6acff',TFTP:'#c6acff',VXLAN:'#ffb27c',MACsec:'#eda9d9'}
const stamp=f=>liveStamp(f.time)+'.'+String(f.usec).padStart(6,'0')
const outcomes=[['','All outcomes'],['drop','With drops'],['pending','In flight'],['success','Delivered'],['service','Service failure'],['cancelled','Interrupted'],['boundary','Control / copy']]
const rowHead=['No.','Time','Direction','Source','Destination','Protocol','Length','Info']
const meaning={
  eth:'Switches learn from the source MAC address. Routers replace the Ethernet addresses when forwarding to the next network.',
  vlan:'A visible 802.1Q tag identifies the VLAN on this wire. Access and native VLAN frames can travel untagged.',
  ip:'IP addresses identify the endpoints. Compare them with the Ethernet addresses on the two sides of a router.',
  udp:'UDP ports identify the sending and receiving applications. Match a DNS response to the client’s source port and transaction ID.',
  tcp:'Sequence and acknowledgment numbers track bytes within a TCP stream. These examples omit connection setup.',
  icmp:'An echo request uses type 8 and the reply uses type 0. Match the identifier and sequence number in both directions.',
  dns:'Match the transaction ID and question in both directions. A client cache hit produces no new query on this link.',
  dhcp:'Follow the transaction ID and client MAC through Discover, Offer, Request and ACK. The client installs the lease when it receives the ACK.',
  vxlan:'The VXLAN network identifier selects the overlay network. Look below this header for the original Ethernet frame.',
  macsec:'This protected hop hides the original EtherType and payload. The lab uses opaque placeholder bytes. Compare with an unprotected access port.',
  stp:'The designated switch announces its root and path cost in a bridge protocol data unit. A blocked data path can still carry these announcements.',
  ospf:'Hello packets identify neighbors. A Link State Update advertises a change, which a router uses to recalculate paths.',
  rip:'RIP advertises distance in hops. A metric of 16 marks the destination unreachable.',
  eigrp:'EIGRP uses the path’s bottleneck bandwidth and cumulative delay in the lab. Updates carry changed reachability.',
  bgp:'KEEPALIVE maintains the session. UPDATE messages advertise reachable networks or withdraw previous routes.',
  isis:'IS-IS uses Ethernet directly. A link state packet advertises reachability to other routers at its level.',
  tftp:'A legacy client requests a boot file over the Trivial File Transfer Protocol. The sample shows a read request and data block.',
  tls:'This simulated secure boot exchange shows placeholder application data. It contains no credentials or actual configuration.',
  llc:'Logical Link Control identifies the protocol carried in this IEEE 802.3 frame.',
  padding:'Padding makes a short Ethernet frame large enough to transmit. It is outside the upper-layer message.'
}
function explain(f,part,field){
  const name=field?.[0]||''
  if(name==='Time to live')return part.id==='ip'?'A router reduces this IP time to live by one when it forwards a packet. An Ethernet switch leaves it unchanged.':'This DNS time to live is measured in seconds. The resolver can reuse the answer until it expires.'
  if(name==='QR / AA / RD / RA')return 'The four bits identify a response, an authoritative answer, recursion desired and recursion available, in that order.'
  if(name==='Relay IP · giaddr')return 'A relay sets this address so the DHCP server can select the client subnet and return the reply to the relay.'
  if(name.startsWith('82 ·'))return 'Option 82 identifies the access circuit. The relay inserts it toward the server and removes it before forwarding the reply to the client.'
  if(name.startsWith('3 ·'))return 'Option 3 gives the client a default gateway for traffic outside its subnet.'
  if(name.startsWith('6 ·'))return 'Option 6 tells the client which DNS server to query after the lease is installed.'
  if(name.startsWith('58 ·')||name.startsWith('59 ·'))return 'At T1 a client tries to renew with the original server. At T2 it broadcasts to any available server.'
  if(f.protocol==='VXLAN'&&part.id==='ip')return part.offset<f.parts.find(p=>p.id==='vxlan').offset?
    'Outer IP addresses identify the tunnel endpoints. Only the outer time to live changes as this packet crosses the underlay.':
    'This is the original IP packet inside the tunnel. The transit routers forward using the outer IP header.'
  return meaning[part.id]||''
}
function row(f){
  return `<button type="button" class="cap-record cap-grid" data-lab="cap-row" data-value="${f.uid}" style="--ink:${palette[f.protocol]||'#b4bffc'}">
    <small>${f.number}</small><span title="${stamp(f)}">${liveStamp(f.time)}</span><span>${esc(f.direction)}</span>
    <span>${esc(f.src)}</span><span>${esc(f.dst)}</span><strong>${f.protocol}</strong><small>${f.bytes.length}</small>
    <span title="${esc(f.info)}">${f.copy?'Flood copy · ':''}${esc(f.info)}</span></button>`
}
function hexDump(bytes,offset,length){
  const end=offset+length,lines=[]
  for(let i=0;i<bytes.length;i+=16){
    let data='',text=''
    for(let j=i;j<Math.min(bytes.length,i+16);j++){
      const x=bytes[j],active=j>=offset&&j<end
      const character=x>=32&&x<=126?esc(String.fromCharCode(x)):'.'
      data+=(active?'<mark>'+hex(x)+'</mark>':hex(x))+' '
      text+=active?'<mark>'+character+'</mark>':character
      if(j===i+7)data+=' '
    }
    lines.push(`<div><span>${hex(i,4)}</span><code>${data}</code><samp>${text}</samp></div>`)
  }
  return lines.join('')
}
export function createCaptureView(world,{btn,list,solo}){
  const {sessions,taps}=world.capture
  let current='',net,container,playing=false,protocol='',outcome='',filter='',scope='all',selected=0,follow=true
  let previous='',displayed=[],inspected=0,displayError=''
  const get=id=>container.querySelector('#cap-'+id)
  const activeLink=()=>net.links.find(l=>siteKey(l)===current)
  const tap=()=>sessions.get(current)
  const chosen=()=>displayed.find(f=>f.uid===selected)
  const changed=(el,value)=>{if(el.cached!==value){el.innerHTML=value;el.cached=value}}
  function select(key){
    if(key===current)return
    current=key;selected=0;inspected=0;follow=true;previous=''
  }
  function inspector(link){
    const k=siteKey(link),on=taps.has(k)
    return `<div class="cap-entry">${btn('cap-open',on?'View capture':'Start capture',on?'dot':'pulse','smallbutton '+(on?'is-on':''),k)}
      <span>${on?'Recording both ways':sessions.has(k)?'Resume this buffer':'Both directions'}</span></div>`
  }
  function panel(){
    return `<section id="cap-panel" aria-label="Link capture">
      <div class="cap-tools">
        <div class="cap-cluster"><h2>${icon('pulse',17)}Capture</h2><span id="cap-picker"></span>
          <span id="cap-toggle"></span>${solo('cap-clear','Clear buffer','trash')}</div>
        <div class="cap-cluster cap-time"><b id="cap-clock"></b><span id="cap-clock-btn"></span>${btn('live-skip','+1s','','smallbutton',1)}
          ${btn('live-skip','+30s','','smallbutton',30)}</div>
        <div class="cap-cluster">${list('cap-scope',[['all','All frames'],['shown','Displayed only']],scope,'PCAP contents')}
          ${btn('cap-export','Export PCAP','export','smallbutton')}</div>
      </div>
      <div class="cap-filters">
        ${list('cap-protocol',[['','All protocols'],...captureProtocols.map(p=>[p.toLowerCase(),p])],protocol,'Filter by protocol')}
        ${list('cap-outcome',outcomes,outcome,'Exchange outcome')}
        <label>${icon('sliders',15)}<input aria-label="Display filter" id="cap-filter" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="240" placeholder="Display filter   ·   dns || udp.port == 67" value="${esc(filter)}"></label>
        ${solo('cap-reset','Reset filters','x')}${solo('cap-help','Display filter examples','help')}
        <span id="cap-follow"></span>
      </div>
      <div id="cap-status"></div>
      <div id="cap-scroll" tabindex="0" aria-label="Captured frames"><div class="cap-list">
        <div class="cap-grid cap-columns">${rowHead.map(h=>'<span>'+h+'</span>').join('')}</div>
        <div id="cap-frames"></div>
      </div></div>
      <div id="cap-empty"></div>
      <div id="cap-details" hidden>
        <div class="cap-info" id="cap-info"></div>
        <div class="cap-panes">
          <div><div class="cap-heading">Packet details <small>Choose a field to locate its bytes</small></div><div id="cap-tree"></div></div>
          <div><div class="cap-heading">Packet bytes <small id="cap-range"></small></div><div id="cap-hex" tabindex="0" aria-label="Hex and ASCII bytes"></div></div>
        </div>
      </div>
      <div id="cap-coach" hidden></div>
      <p class="cap-note">Synthetic transmit capture · Both directions · A sent frame can still drop. The newest ${captureLimit.toLocaleString('en-US')} frames are shared across links. Export before reloading, resetting or leaving Live.</p>
    </section>`
  }
  function render(target,graph,link,running){
    net=graph;container=target;playing=running
    if(!current||!activeLink()&&!tap())select(link?siteKey(link):net.links[0]?siteKey(net.links[0]):'')
    if(!get('panel')){
      container.innerHTML=panel()
      inspected=0;previous=''
    }
    const options=net.links.map(l=>[siteKey(l),sitePort(net,l.a,l.b)+(taps.has(siteKey(l))?' • REC':!l.up?' · down':'')])
    for(const [k,t] of sessions)if(!options.some(o=>o[0]===k))options.push([k,t.label+' · removed'])
    changed(get('picker'),list('cap-point',options.length?options:[['','No links']],current,'Capture link',options.length?'':'disabled'))
    const on=taps.has(current)
    const edge=activeLink()
    const linkTools=document.getElementById('lab-tabletools')
    const control=edge?btn('power',edge.up?'Take link down':'Restore link','power','smallbutton cap-power',current):''
    if(linkTools.innerHTML!==control)linkTools.innerHTML=control
    changed(get('toggle'),btn('cap-toggle',on?'Stop capture':'Start capture',on?'stop':'dot','smallbutton '+(on?'is-on':''),current,!activeLink()?'disabled':''))
    get('clock').textContent=liveStamp(world.state.time)
    changed(get('clock-btn'),btn('live-play',running?'Pause':'Resume',running?'pause':'play','smallbutton'))
    refresh()
  }
  function refresh(force=false){
    const t=tap(),frames=t?.frames||[],on=taps.has(current),l=activeLink()
    const state=[current,frames.at(-1)?.uid,frames.length,on,follow,selected,filter,protocol,outcome,outcome&&world.state.seq,outcome&&world.state.time,l?.up,l?.secA,l?.secB,scope,world.state.time===0].join('|')
    if(state===previous&&!force)return
    displayError=''
    const prior=displayed
    try{
      const test=displayFilter(filter),matches=displayFilter(protocol)
      displayed=frames.filter(f=>{
        if(!test(f)||!matches(f))return false
        if(!outcome)return true
        const phase=world.capture.follow(f).journey.outcome?.phase||'pending'
        return outcome==='drop'?phase==='node'||phase==='link':phase===outcome
      })
      // An exchange can finish after capture stops, changing membership
      // anywhere in the list rather than just appending a new frame.
      if(outcome&&prior.some((f,i)=>f!==displayed[i]))force=true
    }catch(e){displayError=e.message;displayed=[]}
    const input=get('filter')
    input.setAttribute('aria-invalid',String(!!displayError))
    get('status').className=displayError?'error':on?'recording':''
    const hint=!l?'':!linkReady(l)?' · '+(l.up?'Port closed':'Link down'):secured(l)?' · MACsec hides inner headers':''
    get('status').textContent=displayError||((on?'Recording':t?'Stopped':'Ready')+' · '+displayed.length+' displayed / '+frames.length+' captured'+hint+(t?.evicted?' · '+t.evicted+' aged out':'')+(taps.size>1?' · '+taps.size+' active links':''))
    container.querySelector('[data-lab=cap-clear]').disabled=!frames.length
    container.querySelector('[data-lab=cap-export]').disabled=!(scope==='all'?frames:displayed).length
    changed(get('follow'),btn('cap-follow','Auto-scroll','down','smallbutton','',`aria-pressed="${follow}"`))
    if(follow||!chosen())selected=(follow?displayed.at(-1):displayed[0])?.uid||0
    const rows=get('frames'),scroll=get('scroll')
    if(rows.lastElementChild?.dataset.value!==String(displayed.at(-1)?.uid)||rows.childElementCount!==displayed.length||force){
      const top=scroll.scrollTop
      const first=displayed[0]?.uid
      if(force||!first||!previous)rows.replaceChildren()
      while(rows.firstElementChild&&+rows.firstElementChild.dataset.value<first)rows.firstElementChild.remove()
      const additions=displayed.slice(rows.childElementCount)
      if(additions.length)rows.insertAdjacentHTML('beforeend',additions.map(row).join(''))
      scroll.scrollTop=follow?scroll.scrollHeight:top
    }
    const old=rows.querySelector('[aria-pressed=true]'),active=rows.querySelector('[data-value="'+selected+'"]')
    if(old!==active){
      old?.removeAttribute('aria-pressed');active?.setAttribute('aria-pressed','true')
      if(follow)scroll.scrollTop=scroll.scrollHeight
    }
    get('empty').hidden=!!selected
    get('empty').textContent=displayError?'Edit the expression or reset filters.':frames.length?'No matching frames. Reset filters to see every packet.':
      !l?'Connect two devices and select their link.':!on?'Choose Start capture to record this link.':
      !linkReady(l)?'Restore the link or match both MACsec profiles to observe transmissions.':'Listening on both ends. Resume or advance the clock to generate traffic.'
    get('details').hidden=!selected
    get('coach').hidden=!selected
    if(inspected!==selected&&selected)inspect(chosen())
    inspected=selected
    if(!previous&&!follow&&active)scroll.scrollTop=active.offsetTop-rows.offsetTop-scroll.clientHeight/2
    previous=state
  }
  function pin(uid){
    const f=displayed.find(f=>f.uid===Number(uid))
    if(f){selected=f.uid;follow=false}
    return f
  }
  function inspect(f){
    const trace=f.tx&&world.state.events.some(e=>e.tx===f.tx)?btn('live-trace','Trace #'+f.tx,'right','site-inspect',f.tx):''
    get('info').innerHTML=`<b>Frame ${f.number}</b><span>${stamp(f)} · ${esc(f.direction)} · ${f.bytes.length} bytes</span><strong>${esc(f.info)}</strong>${trace}${btn('fp-open','Follow packet','route','smallbutton fp-open',f.uid)}`
    const parts=f.parts,last=parts.findLastIndex(p=>p.id!=='padding')
    get('tree').innerHTML=parts.map((p,i)=>{
      const open=i===last
      const fields=p.fields.map(([label,val],j)=>btn('cap-field','<span>'+esc(label)+'</span><b>'+esc(val)+'</b>','','cap-field',i+'-'+j)).join('')
      return `<section>${btn('cap-layer',esc(p.title),'right','cap-layer',i,'aria-expanded="'+open+'"')}
        <div ${open?'':'hidden'}>${fields}</div></section>`
    }).join('')
    get('tree').scrollTop=0
    highlight(last)
  }
  function highlight(i,j){
    const f=chosen(),part=f?.parts[i]
    if(!part)return
    const field=part.fields[j],start=part.offset+(field?.[2]||0),len=field?.[3]??part.len
    get('coach').innerHTML=icon('bulb',16)+'<span>'+esc(explain(f,part,field))+'</span>'
    const tree=get('tree')
    tree.querySelector('.cap-picked')?.classList.remove('cap-picked')
    const target=tree.querySelector(field?'[data-value="'+i+'-'+j+'"]':'[data-value="'+i+'"]')
    target.classList.add('cap-picked')
    get('range').textContent='Offset '+start+(len>1?'–'+(start+len-1):'')+' · '+len+(len===1?' byte':' bytes')
    const pane=get('hex')
    pane.innerHTML=hexDump(f.bytes,start,len)
    const mark=pane.querySelector('mark')
    pane.scrollTop=mark?Math.max(0,mark.offsetTop-44):0
  }
  function change(field,value){
    if(field==='cap-point'){select(value);render(container,net,activeLink(),playing);return}
    if(field==='cap-protocol')protocol=value
    if(field==='cap-outcome')outcome=value
    if(field==='cap-filter')filter=value
    if(field==='cap-scope')scope=value
    refresh(true)
  }
  function act(action,value){
    if(action==='cap-open'||action==='cap-toggle'){
      select(value)
      if(action==='cap-toggle'&&taps.has(current))world.capture.stop(current)
      else world.capture.start(current)
      return
    }
    if(action==='cap-clear'){world.capture.clear(current);follow=true;selected=0}
    if(action==='cap-follow')follow=!follow
    if(action==='cap-row'){selected=Number(value);follow=false}
    if(action==='cap-reset'){
      protocol='';filter='';outcome=''
      container.querySelector('[data-field=cap-outcome]').value=''
      container.querySelector('[data-field=cap-protocol]').value=''
      get('filter').value=''
    }
    if(action==='cap-layer'){
      const el=get('tree').querySelector('[data-value="'+value+'"]')
      const opening=el.nextElementSibling.hidden
      el.nextElementSibling.hidden=!opening;el.setAttribute('aria-expanded',String(opening))
      highlight(+value);return
    }
    if(action==='cap-field'){highlight(...value.split('-').map(Number));return}
    if(action==='cap-export'){
      const frames=scope==='all'?tap()?.frames:displayed
      if(!frames?.length)return
      const a=document.createElement('a')
      a.download='RouteQuest-'+tap().label.replace(' ↔ ','-')+(scope==='shown'?'-displayed':'')+'.pcap'
      const url=URL.createObjectURL(new Blob([pcap(frames)],{type:'application/vnd.tcpdump.pcap'}))
      a.href=url;a.click()
      setTimeout(()=>URL.revokeObjectURL(url),5000)
      return
    }
    refresh(action==='cap-reset'||action==='cap-clear')
  }
  return {select,inspector,render,change,act,pin}
}
export const filterGuide=`<div class="article">
  <p>Click a link on the Live map, choose <b>Start capture</b> and run the clock. You can record several links at once. Pick a link in Capture to review its buffer. A tap sees transmissions at either end, including frames on the wire when recording begins. Delivery can still fail.</p>
  <p><b>Follow packet</b> pauses the clock at the selected capture. Choose a hop or replay the exchange, then compare headers A and B. For an unfinished exchange, advance the live clock or cut its current link. <b>Back to capture</b> keeps your filters.</p>
  <h3>Display filters</h3><p>Use <b>With drops</b> to find a failed exchange. This includes earlier requests when only a reply dropped. <b>Service failure</b> means the message arrived and a service or client reported a problem. These lab outcomes can change as packets move, even after recording stops.</p>
  <p>The protocol, outcome and expression must all match. Try this subset of Wireshark syntax. Click a packet to pin it and open any header to highlight its bytes.</p>
  <p><code>dns &amp;&amp; dns.flags.response == 1</code> shows replies. Compare <code>dns.id</code> with the question. A client cache hit generates no frame.</p>
  <p><code>dhcp.option.type == 82</code> finds relay information. Compare the server side of R3 with the PC1 access link.</p>
  <p><code>ip.addr == 172.16.10.100 &amp;&amp; (icmp || udp.port == 53)</code> follows a client’s pings and lookups. <code>icmp.type == 8</code> selects echo requests.</p>
  <p><code>vxlan.vni == 10100</code> finds a tunnel. <code>vlan.id == 10</code> requires a visible tag. MACsec uses opaque placeholder bytes. Choose an unprotected link to see inner layers.</p>
  <p><b>Export PCAP</b> writes all retained frames on this link or just the displayed set. Timestamps use a fixed lab date. Captures stay in memory during this Live session. Routing and spanning tree messages are simplified examples based on the topology.</p>
</div>`
