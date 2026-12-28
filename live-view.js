import {icon} from './icons.js'
import {linkOf} from './topology.js'
import {siteName,siteKey,siteVlan} from './fabric.js'
import {liveStamp} from './live.js'
const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
const colors={dns:'#81d9ff',dhcp:'#ffd271',ping:'#59f6bd',ztp:'#ceacff'}
const tone=k=>Object.hasOwn(colors,k)?colors[k]:'#ced4ec'
const badge=k=>`<b class="live-kind" style="--ink:${tone(k)}">${escape(k)}</b>`
const counts=s=>[s.stats.ok,s.stats.dropped,s.stats.hits,Object.keys(s.leases).length,s.packets.length]
const pcList=net=>net.nodes.filter(n=>n.kind==='pc')
const ttl=(s,t)=>Math.max(0,t-s.time)+'s'
const head=(rows)=>rows.map(r=>`<tr>${r.map(value=>`<td>${value}</td>`).join('')}</tr>`)
const status=(s,id)=>{
  const l=s.leases[id]
  return !l?'Seeking':s.time>=l.t2?'Rebinding':s.time>=l.t1?'Renewing':'Bound'
}
export function createLiveView({btn,solo,matrix,list,siteView}){
  function transport(on){
    return `<div class="live-time">
       <div class="live-clock"><b id="lab-clock"></b><small id="lab-clock-mode" class="${on?'on':''}">${on?'Running':'Paused'}</small></div>
       <div class="live-buttons">${btn('live-play',on?'Pause':'Resume',on?'pause':'play','smallbutton live-resume')}
       ${btn('live-skip','+1s','step','smallbutton',1,'title="Advance one simulated second"')}
       ${btn('live-skip','+30s','','smallbutton',30)}
       ${btn('live-skip','+5m','','smallbutton',300)}
       ${solo('live-reset','Reset live state','reset')}</div></div>
       <div id="lab-live-counts"></div><div id="lab-live-notice"></div>`
  }
  function generators(net){
    return `<div class="lab-spread"><h2>${icon('pulse',18)}Clients</h2>${btn('live-burst','Send now','send','smallbutton','','title="Generate traffic from idle clients"')}</div>
      <div id="lab-streams"></div>
      <div class="site-form live-settings"><label class="lab-field"><span>DNS name</span><input data-field="site-test-name" value="${net.name}" aria-label="DNS name"></label>
      <label class="lab-field"><span>Ping size · bytes</span><input type="number" min="64" max="9000" data-field="site-test-bytes" value="${net.bytes}" aria-label="Ping size"></label></div>`
  }
  function streams(net,world,selected){
    const s=world.state,pcs=pcList(net)
    return pcs.map(n=>{
      const c=s.clients[n.id]
      const f=s.packets.find(p=>p.client===n.id)
      const status=n.liveProfile==='off'?'Silent':f?.stage||c?.status||'Ready'
      const addr=world.address(n.id)||'No lease'
      return btn('node',`<b>${siteName(net,n.id)}</b><span>${escape(addr)}</span><em style="color:${tone(f?.kind)}">${escape(status)}</em>`,'','live-pc'+(selected===n.id?' chosen':''),n.id)
    }).join('')||'<p>Add a client or load Busy branch from Topologies.</p>'
  }
  function meters(s){
    return counts(s).map((v,i)=>`<div><b>${v}</b><span>${['Complete','Lost','Cache hits','Leases','In flight'][i]}</span></div>`).join('')
  }
  function notice(net,world){
    const s=world.state
    const item=s.events.find(e=>['loss','edit'].includes(e.tag)&&s.time-e.time<5)||s.events.find(e=>e.tag!=='hop'&&e.tag!=='send')||s.events[0]
    if(!item)return ''
    return `<div class="live-line ${item.tag==='loss'?'bad':''}"><span>${liveStamp(item.time)}</span>${item.client?'<b>'+siteName(net,item.client)+'</b>':''}<strong>${escape(item.title)}</strong>${item.tx?btn('live-trace','Trace','right','site-inspect',item.tx):''}</div><p>${escape(item.detail)}</p>`
  }
  function report(net,world){
    const down=net.links.some(l=>!l.up)
    const few=pcList(net).length<2
    return `<span class="good">${icon('pulse',18)}</span><p id="lab-live-report"></p>
      ${down?btn('restore','Restore all','reset'):''}
      ${few?btn('preset','Busy branch','layers','smallbutton','busy','title="Load three clients with redundant routing. Undo restores your layout."'):''}
      ${btn('live-tab','Losses','warning','smallbutton','loss')}`
  }
  function tabs(net,tab,filter){
    const topics=[['packets','Packets'],['capture','Capture'],['leases','Leases'],['dns','DNS'],['mac','MAC'],['routes','Routes'],['events','Events'],['links','Links']]
    const active=tab==='loss'?'events':tab
    const bar=topics.map(([id,title])=>btn('live-tab',title,'',id===active?'active':'',id)).join('')
    const tools=tab==='dns'||tab==='mac'||tab==='leases'?btn('live-flush',tab==='dns'?'Flush DNS':tab==='mac'?'Clear MACs':'Restart DHCP','reset','smallbutton',tab):
      tab==='events'||tab==='loss'?list('live-filter',[['all','All events'],['loss','Losses'],['control','Updates'],['cache','Cache'],...pcList(net).map(n=>[String(n.id),siteName(net,n.id)])],tab==='loss'?'loss':filter,'Filter events'):
      tab==='packets'?btn('live-burst','Send now','send','smallbutton'):tab==='links'?btn('restore','Restore all','reset','smallbutton','',net.links.every(l=>l.up)?'disabled':''):''
    return {bar,tools}
  }
  function eventRows(net,events,detail=false){
    return `<div class="live-events">${events.map(e=>{
      const text=`<small>${liveStamp(e.time)}</small><b>${e.tx?'#'+e.tx+' · ':''}${e.client?siteName(net,e.client):'Network'}</b><strong>${escape(e.title)}</strong><span>${escape(e.detail)}</span>`
      const cls=['loss','edit','ok','cache','control','hop','send'].includes(e.tag)?e.tag:''
      return e.tx&&!detail?btn('live-trace',text,'','live-event mark-'+cls,e.tx):`<div class="live-event mark-${cls}">${text}</div>`
    }).join('')||'<p class="empty">No matching events in the recent history.</p>'}</div>`
  }
  function table(net,world,tab,filter){
    const s=world.state,name=id=>siteName(net,id)
    const panel=(headers,rows,empty)=>matrix(headers,head(rows),empty)
    if(tab==='packets'){
      const rows=s.packets.map(p=>{
        const f=p.flight
        return [btn('live-trace','#'+p.id+' · '+name(p.client),'','site-inline',p.id),badge(p.kind),escape(p.stage),name(f.from)+' → '+name(f.to),escape(f.reason),
          btn('power','Cut link','power','smallbutton live-cut',siteKey(linkOf(net,f.from,f.to)))]
      })
      return panel(['Trace','Traffic','Message','In flight','Decision','Action'],rows,'No packets on the wire. Use Send now or advance the clock.')
    }
    if(tab==='leases'){
      const rows=pcList(net).map(n=>{
        const id=n.id,l=s.leases[id]
        if(!l)return [name(id),world.address(id)||'—',world.dynamic(n)?'Seeking':'Static','—','—','—','—']
        return [name(id),escape(l.ip),status(s,id),name(l.server),ttl(s,l.t1)+' / '+ttl(s,l.t2),ttl(s,l.until),escape(l.dns)||'None']
      })
      return panel(['Client','Address','State','Server','T1 / T2 left','Expires in','DNS option 6'],rows,'Add a client to see its lease.')
    }
    if(tab==='dns')return panel(['Device','Cache','Name','Value','TTL left'],Object.values(s.dns).map(d=>[name(d.owner),escape(d.kind),escape(d.q),escape(d.value),ttl(s,d.until)]),'The cache is empty. Wait for the first DNS reply.')
    if(tab==='mac')return panel(['Switch','VLAN','Learned source MAC','Toward','Ages in'],Object.values(s.mac).map(m=>[name(m.id),escape(m.v),escape(m.mac),name(m.port),ttl(s,m.until)]),'No learned sources. Forward a frame through a switch.')
    if(tab==='routes'||tab==='links'){
      const event={model:world.routes(),tree:world.tree(siteVlan(net))}
      return siteView.table(net,{log:[event]},0,tab,0).rows
    }
    return eventRows(net,s.events.filter(e=>tab==='loss'?e.tag==='loss':filter==='all'||filter===e.tag||filter===String(e.client)).slice(0,120))
  }
  function trace(net,world,tx){
    const events=world.state.events.filter(e=>e.tx===tx).reverse()
    const current=world.state.packets.find(p=>p.id===tx)
    const path=current?.trail||[]
    const status=current?'On the wire · '+path.join(' → '):events.at(-1)?.title||'Outside recent history'
    return `<p>${escape(status)}. This view shows the retained events for one transaction in time order.</p>${eventRows(net,events,true)}`
  }
  return {transport,generators,streams,meters,notice,report,tabs,table,trace}
}

// The SVG contains one glyph per actual transmission. Pausing freezes the
// same interpolation fraction, and clicking a link always hits the editor.
export function liveMap(world,net){
  const tracks=[]
  for(const {flight:f} of world.state.packets)if(f)tracks.push([f.from,f.to])
  return {kind:'live',phase:'Live',title:'',tree:world.tree(siteVlan(net)),tracks:[...tracks,...world.control()]}
}
export function liveMarkers(world,points,fraction,reduced){
  const s=world.state,marks=[],seen=new Map()
  function mark(a,b,ink,ghost=false){
    const from=points[a],to=points[b]
    if(!from||!to)return
    const dx=to[0]-from[0],dy=to[1]-from[1],d=Math.hypot(dx,dy)
    if(d<5)return
    const key=a+'-'+b,slot=seen.get(key)||0
    seen.set(key,slot+1)
    const t=reduced?.53:.24+fraction*.52
    const yoff=6+slot*11
    const x=from[0]+dx*t+dy/d*yoff,y=from[1]+dy*t-dx/d*yoff
    marks.push(`<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)})" opacity="${ghost?.5:1}" fill="${ink}" stroke="#10182a" stroke-width="1.5">
      <rect x="-8.5" y="-6" width="17" height="12" rx="3"/><path d="M-7 -5L0 1L7 -5" fill="none"/></g>`)
  }
  for(const p of s.packets){
    const f=p.flight
    if(!f)continue
    for(const id of f.copies||[])mark(f.from,id,tone(p.kind),true)
    mark(f.from,f.to,tone(p.kind))
  }
  for(const [a,b] of world.control())mark(a,b,'#ffe191')
  const recent=s.events.filter(e=>e.tag==='loss'&&s.time-e.time<3&&points[e.at])
  for(const id of new Set(recent.map(e=>e.at))){
    const [x,y]=points[id]
    marks.push(`<g transform="translate(${x+12} ${y+8})"><circle r="10" fill="#bd365f" stroke="#ffcbd5" stroke-width="2"/><path d="M-4 -4L4 4M4 -4L-4 4" stroke="white" stroke-width="3"/></g>`)
  }
  return marks.join('')
}
