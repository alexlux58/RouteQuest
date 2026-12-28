import {missions, defaults, references} from './missions.js'
import {simulate, shortest, pathText, prefix, ip, ordered} from './engine.js'
import {landscape, twinkle, island, pilot} from './art.js'
import {icon} from './icons.js'
import {stages} from './lessons.js'
import {createSandbox} from './sandbox.js'
import {createAcademy, labProgress} from './academy.js'
const $=id=>document.getElementById(id)
const $$=s=>[...document.querySelectorAll(s)]
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
const read=()=>{try{return JSON.parse(localStorage.getItem('routequest-1'))||{}}catch{return {}}}
let prefs={index:0,cleared:[],bonus:[],sound:true,speed:1,...read()}
let index=Number.isInteger(prefs.index)&&missions[prefs.index]?prefs.index:0
let m,c,sim,view,failed=[],direction=0,tableAt,alt=true,tab='table',expandedRow=-1
let traces=[],runNumber=0,running=false,probeId=0,audio,quizChoice=null
let frames=[],step=0,teaching=false
let mapNodes={},canvasKey='',popFocus=null,launchView=0
const count=n=>String(n).padStart(2,'0')
const xp=()=>(prefs.cleared.length+labProgress.wins.length)*100+(prefs.bonus.length+labProgress.bonus.length)*25
const save=()=>{try{localStorage.setItem('routequest-1',JSON.stringify(prefs))} catch{}}
function tone(note=550,duration=.1,volume=.043,when=0){
  if(!prefs.sound||!window.AudioContext)return
  try{
    audio ||= new AudioContext()
    if(audio.state==='suspended')audio.resume().catch(()=>{})
    const oscillator=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime+when
    oscillator.type='sine'
    oscillator.frequency.value=note
    gain.gain.setValueAtTime(.001,t)
    gain.gain.linearRampToValueAtTime(volume,t+.012)
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
    oscillator.connect(gain).connect(audio.destination)
    oscillator.start(t)
    oscillator.stop(t+duration+.04)
  }catch{}
}
function refreshPrefs(){
  $('xp').textContent=xp()+' XP'
  $('sound').innerHTML=icon(prefs.sound?'volume':'mute')
  $('sound').title=prefs.sound?'Mute game audio':'Enable game audio'
  $('sound').setAttribute('aria-pressed',String(prefs.sound))
  $('speed').innerHTML=icon('speed',15)+prefs.speed+'×'
  $('number').innerHTML=`Mission ${count(index+1)} <span class="slash">/ ${count(missions.length)}</span>${icon('down',14)}`
}
function loadMission(n,scroll=true){
  dismiss()
  cancelProbe()
  if($('campaign').hidden)location.hash='play'
  index=n
  m=missions[n]
  prefs.index=n
  save()
  direction=0;failed=[];c=defaults(m)
  tab='table';alt=true;traces=[];probeId=0;expandedRow=-1;tableAt=1
  $('feedback').hidden=true
  refreshPrefs()
  $('protocol').textContent=m.protocol
  $('title').textContent=m.title
  $('task').innerHTML=m.task.replace(/R[1-4]\b/g,word=>`<b>${word}</b>`)
  $('settings-title').textContent=m.heading
  $('blurb').textContent=m.blurb
  $('controls').innerHTML=m.controls.map(controlHTML).join('')
  $('world').classList.remove('expanded')
  $('expand').innerHTML=icon('expand')
  $('expand').title='Expand map'
  $('expand').setAttribute('aria-label','Expand map')
  drawScene()
  recompute()
  if(scroll)window.scrollTo({top:0,behavior:'instant'})
}
function selectHTML(id,choices,value,attributes=''){
  return `<span class="select-wrap"><select id="${id}" ${attributes}>${choices.map(([v,label])=>`<option value="${v}" ${value===v?'selected':''}>${label}</option>`).join('')}</select>${icon('down',15)}</span>`
}
function controlHTML(d){
  const {type,label,key,value,unit}=d
  const pair=/R\d [→↔] R\d/.test(label)
  const text=pair?label.replace(/ [→↔] /,s=>icon(s.includes('↔')?'swap':'arrow',16)):label
  const lab=`<label class="${pair?'pair':''}" for="ctl-${key}">${text}${unit?`<small>${unit}</small>`:''}</label>`
  const attr=`data-key="${key}" aria-label="${label}"`
  let input
  if(type==='range'){
    const num=`min="${d.min}" max="${d.max}" step="1" value="${value}"`
    input=`<input id="ctl-${key}" type="range" ${attr} ${num}><input id="num-${key}" data-key="${key}" type="number" aria-label="${label} value" ${num}>`
  }else if(type==='toggle'){
    input=`<button class="switch" role="switch" id="ctl-${key}" ${attr} data-action="toggle" aria-checked="${value}"></button>`
  }else input=selectHTML('ctl-'+key,d.values,d.value,attr)
  return `<div class="control">${lab}${input}</div>`
}
function syncControls(){
  m.controls.forEach(({key,type,min,max})=>{
    const el=$('ctl-'+key)
    if(type==='range'){
      const val=c[key]
      el.style.setProperty('--p',100*(val-min)/(max-min)+'%')
      el.style.setProperty('--tint','var(--mint)')
      el.value=val
      const num=$('num-'+key)
      if(num!==document.activeElement)num.value=val
    }else if(type==='toggle')el.setAttribute('aria-checked',c[key]?'true':'false')
    else el.value=c[key]
  })
}
function change(key,val){
  if(running||c[key]===val)return
  c[key]=val
  $('flight').className=''
  $('feedback').hidden=true
  hidePop()
  recompute()
}
$('controls').addEventListener('input',e=>{
  const el=e.target,d=m.controls.find(v=>v.key===el.dataset.key)
  if(!d||running)return
  if(d.type==='range'){
    if(!el.value||!el.validity.valid)return
    change(d.key,Number(el.value))
  }else if(d.type==='select')change(d.key,d.values.find(([v])=>String(v)===el.value)[0])
})
$('controls').addEventListener('focusout',e=>{
  const el=e.target
  if(el.type==='number'){
    const key=el.dataset.key
    if(el.value)change(key,Math.min(Number(el.max),Math.max(Number(el.min),Math.round(Number(el.value)))))
    el.value=c[key]
  }
})
function recompute(){
  sim=simulate(m.id,c,failed)
  frames=stages(m,sim,c)
  syncControls()
  setView(direction,true)
}
function setView(n,keep=false){
  const tabs=[...sim.views]
  if(frames.length&&tabs.length===2&&!sim.views[0].multi)tabs.push({name:'Updates'})
  direction=n
  teaching=!running&&frames.length>0&&n===tabs.length-1
  if(!keep)step=0
  view=teaching?{...sim.views[0],...frames[step],name:tabs[n].name}:tabs[n]
  $('lesson').hidden=!teaching
  $('config').hidden=teaching
  if(teaching)renderLesson()
  if(!keep||!tableAt||!view.area||view.to===tableAt)tableAt=view.at
  expandedRow=-1
  hidePop()
  $('world').classList.toggle('return',view.control||(!teaching&&direction===1))
  $('direction').innerHTML=tabs.map((v,i)=>`<button data-action="direction" data-value="${i}" ${running?'disabled':''} class="${i===direction?'selected':''}" aria-pressed="${i===direction}">${icon(i===2?'pulse':i===0?'arrow':'back',15)}${v.name}</button>`).join('')
  $('legend').innerHTML=`<i></i>${view.control?'Update path':view.multi?'Stream path':view.loop?'Loop':'Active path'}<i class="dashed"></i>${view.multi||view.control?'Idle':'Alternate'}`
  drawNetwork()
  drawSummary()
  renderTable()
}
function drawScene(){
  const idx=(index<4?0:index<8?1:index<11?2:0)
  landscape($('landscape'),$('sky'),idx,['join','rpf'].includes(m.id))
  twinkle($('sky'),0)
}
function drawNetwork(){
  const width=$('map').clientWidth,height=$('map').clientHeight
  if(!view||!width)return
  const narrow=width<560
  mapNodes=Object.fromEntries(view.nodes.map(([i,x,y])=>{
    if(narrow){
      if(y===24||y===22)y=29
      if(y===73)y=71
      if(x===15)x=16
      if(x===85)x=84
    }
    return [i,[width*x/100,height*y/100]]
  }))
  const color=view.control||(!teaching&&direction===1)?'#d5b2ff':view.loop?'#ff939b':'#52ffc0'
  $('world').classList.toggle('loop',!!view.loop&&!view.control)
  const active=new Map()
  view.paths.forEach(path=>path.slice(1).forEach((n,i)=>active.set(ordered(n,path[i]),[path[i],n])))
  const lines=[],buttons=[]
  view.links.forEach(({a,b,tag,down},i)=>{
    const on=active.has(ordered(a,b))
    const [from,to]=active.get(ordered(a,b))||[a,b]
    const [x,y]=mapNodes[from],[endX,endY]=mapNodes[to]
    const deg=Math.atan2(endY-y,endX-x)*180/Math.PI
    const attr=`x1="${x}" y1="${y}" x2="${endX}" y2="${endY}"`
    const midX=(x+endX)/2,midY=(y+endY)/2
    const stroke=down?'#ff9fa8':on?color:'#d5d5ff'
    const arrow=t=>`<path d="M-4 -6 3 0 -4 6" transform="translate(${x+(endX-x)*t} ${y+(endY-y)*t}) rotate(${deg})" stroke="${stroke}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    lines.push(`<line ${attr} stroke="#0f173c" opacity=".6" stroke-width="${on?6:5}"/>`+
      (on?`<line ${attr} stroke="${stroke}" opacity=".19" stroke-width="11"/><line ${attr} stroke="${stroke}" stroke-width="3.5"/>${!narrow&&Math.hypot(x-endX,y-endY)>160?arrow(.32)+arrow(.68):''}`:
      `<line ${attr} stroke="${stroke}" opacity=".85" stroke-width="2.5" stroke-dasharray="8 7" stroke-linecap="round"/>`))
    if(on&&teaching&&!reduced.matches)lines.push(`<circle r="5" fill="#fff"><animateMotion dur="1.9s" repeatCount="indefinite" path="M${x},${y} L${endX},${endY}"/></circle>`)
    if(tag!=='')buttons.push(`<button data-action="link" data-value="${i}" aria-label="R${a} to R${b}, ${tag}. Inspect link" class="metric ${on?'live':''} ${down?'off':''} ${String(tag).length>3?'long':''}" style="left:${midX}px;top:${midY}px">${tag}</button>`)
  })
  $('wires').innerHTML=lines.join('')
  $('costs').innerHTML=buttons.join('')
  const returning=direction===1&&!view.multi
  const key=JSON.stringify([view.nodes,view.paths,width,height,returning])
  if(key!==canvasKey){
    canvasKey=key
    $('islands').innerHTML=view.nodes.map(([id,,,tag,role])=>{
      if(returning&&tag==='Destination')tag='Reply'
      if(returning&&tag==='Source')tag='Target'
      const [x,y]=mapNodes[id]
      return `<button class="island ${role}" data-action="router" data-value="${id}" style="left:${x}px;top:${y}px" aria-label="Inspect R${id} ${tag}"><canvas aria-hidden="true" id="router${id}"></canvas><b class="label">R${id}${tag?`<span>${tag}</span>`:''}</b></button>`
    }).join('')
    view.nodes.forEach(([id,,,tag,role])=>island($('router'+id),id,role,view.paths.some(p=>p.includes(id)),role==='user'&&tag==='Joined'))
  }
}
let lastSky=0
function sky(t){
  if(!reduced.matches && t-lastSky>88) {twinkle(!$('academy').hidden?$('p-stars'):$('sandbox').hidden?$('sky'):$('lab-stars'),t);lastSky=t}
  requestAnimationFrame(sky)
}
const chain=path=>`<span class="chain">${path.map(i=>'R'+i).join(icon('arrow',14))}</span>`
function drawSummary(){
  let main=view.paths.length>1?'2 best paths':view.paths.length?chain(view.paths[0]):'No route'
  if(view.multi)main=direction?'Upstream joins':view.accepted?'R2 branches':'RPF failed'
  if(view.control&&!view.multi)main=view.name
  $('summary').innerHTML=icon('route',18)+main+`<strong>${view.paths.length||view.multi||view.control?view.amount:'Unreachable'}</strong>`
  $('summary').title='Why? '+view.reason
  $('summary').setAttribute('aria-label','Explain this route. '+view.reason)
  $('send').innerHTML=running?icon('stop')+'Stop test':icon('send')+(view.multi?'Send stream':'Send packet')
  $('send').classList.toggle('busy',running)
}
function hidePop(){
  $('popover').hidden=true
}
function showPop(title,body,extra=''){
  popFocus=document.activeElement
  $('popover').innerHTML=`<button class="close" data-action="popclose" aria-label="Close details">${icon('x')}</button><h3>${title}</h3><p>${body}</p>${extra}`
  $('popover').hidden=false
  $('popover').querySelector('button').focus({preventScroll:true})
}
function inspectLink(i){
  const {a,b,key,down,outage,tag}=view.links[i]
  if(teaching){showPop('R'+a+' – R'+b,view.reason);return}
  const f=direction===1?b:a,t=direction===1?a:b
  const heading=`R${f} ${m.id==='asym'||m.id==='isis'?'→':'↔'} R${t}`
  const detail=view.area?down?'The adjacency is down. This path is excluded from the shortest path calculation.':
    `Cost ${tag} toward R${t}. ${key?'Use the buttons below or adjust the slider.':'This direction has a fixed metric.'}`:
    `Map label <b>${tag}</b>. ${view.reason}`
  const step=key?`<div class="row"><button class="smallbutton" data-action="step" data-key="${key}" data-value="-1" data-link="${i}" ${c[key]===1?'disabled':''}>− 1</button><b>${c[key]}</b><button class="smallbutton" data-action="step" data-key="${key}" data-value="1" data-link="${i}" ${c[key]===50?'disabled':''}>+ 1</button></div>`:''
  const toggle=outage?`<div class="row"><button data-action="outage" data-key="${outage}" class="smallbutton ${down?'good':'bad'}">${down?'Restore link':'Take link down'}</button></div>`:''
  showPop(heading,detail,step+toggle)
}
function inspectNode(n){
  let detail=view.reason,extra=''
  if(teaching){showPop('Router R'+n,detail);return}
  if(view.area){
    if(n===view.to)detail='This is the destination. The address '+prefix(n)+' is local to this router.'
    else{
      const rows=shortest(view.links,n,view.to,view.proto)
      detail=`Lookup for ${prefix(view.to)}. `+rows.filter(r=>r.installed).map(r=>r.detail).join(' ')
      if(!rows.some(r=>r.installed))detail+='No usable path. Check the links.'
      extra=`<button class="smallbutton" data-action="inspect" data-value="${n}">${icon('table',15)}View R${n} table</button>`
    }
  }else if(view.multi){
    detail=n===1?'R1 sends a single stream from 10.0.1.1 to 232.1.1.1.':n===2?view.reason:'The local receiver '+((n===3?c.west:c.east)?'has joined':'has left')+' the source-specific group. '+(n===3&&!c.pim?'PIM is disabled on the router link.':'')
  }else if(['rr','next'].includes(m.id)){
    detail=['','R1 must learn and resolve the BGP route. ', 'R2 handles the internal BGP advertisement. ', 'R3 learns R4’s route from an external peer. ', 'R4 originates the destination and has a separate route back. '][n]+view.reason
  }else{
    const p=view.paths.find(p=>p.includes(n))
    if(n!==view.at)detail=view.loop&&n===2?'R2 has accepted R1’s stale route and sends the packet back to R1.':p?.at(-1)===n?'R'+n+' is the destination of this path. Its address is local.':p?`R${n} forwards to R${p[p.indexOf(n)+1]} on the selected path.`:`R${n} is outside the selected path. `+view.reason
  }
  showPop('Router R'+n,detail,extra)
}
const tableShell=(labels,body)=>`<div class="scroll"><table><thead><tr>${labels.map(k=>`<th>${k}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
function renderTable(){
  $('table-tab').classList.toggle('active',tab==='table')
  $('trace-tab').classList.toggle('active',tab==='trace')
  $('trace-count').textContent=traces.length||''
  if(tab==='trace'){
    $('table-tools').innerHTML=traces.length?`<button data-action="clear" ${running?'disabled':''}>Clear trace</button>`:''
    $('view').innerHTML=traces.length?`<ol class="trace-list">${traces.map(([name,text,style],i)=>`<li class="${style}"><small>${count(i+1)}</small><b>${name}</b><span>${text}</span></li>`).join('')}</ol>`:`<p class="empty">${icon('send')}Send a ${view.multi?'stream':'packet'} to record each hop here.</p>`
    return
  }
  if(view.multi){
    const list=view.branches.map(n=>'R'+n).join(', ')||'None'
    $('table-tools').innerHTML='<span>R2 · Multicast</span>'
    $('view').innerHTML=tableShell(['Source','Group','Expected input','Outgoing list','RPF'],
    `<tr><td class="code">10.0.1.1</td><td class="code">232.1.1.1</td><td>R${c.rpf}</td><td>${list}</td><td><span class="status ${view.accepted?'good':'bad'}">${view.accepted?'Pass':'Drop'}</span></td></tr><tr class="note"><td colspan="5">${view.reason}</td></tr>`)
    $$('#view tbody tr:first-child td').forEach(cell=>cell.dataset.label=$('view').querySelectorAll('th')[cell.cellIndex].textContent)
    return
  }
  const options=view.nodes.filter(([n])=>n!==view.to).map(([n])=>[n,'R'+n])
  const picker=view.area?selectHTML('router-select',options,tableAt,'aria-label="Inspect routing table at router"'):`<b>R${view.at}</b>`
  $('table-tools').innerHTML=`<button class="alternatives" data-action="alt" aria-pressed="${alt}">Alternatives <span class="switch" aria-checked="${alt}"></span></button><span class="vr"></span>Router ${picker}`
  const all=view.area&&tableAt!==view.at?shortest(view.links,tableAt,view.to,view.proto):view.rows
  const rows=all.filter(r=>alt||r.installed)
  const bgp=m.protocol==='eBGP'&&direction===0
  const headers=bgp?['Destination','Next hop','AS path','Weight','Local pref','Status','']:['Destination','Next hop','Protocol','Distance',m.protocol.endsWith('BGP')?'AS path':'Metric','Status','']
  $('view').innerHTML=tableShell(headers,rows.map((r,i)=>{
    const addr=r.via||ip(r.path[0],r.hop)
    const nh=r.unheard?'—':r.via?`<span class="code">${addr}</span>${r.installed?' via R3':''}`:`<b>R${r.hop}</b><span class="secondary">${addr}</span>`
    const detail=r.detail+(r.asPath||m.id==='static'?' '+view.reason:'')+(!r.installed&&!r.rejected&&!view.control?' This is a calculated alternative, outside the installed table.':'')
    return `<tr class="detail" data-action="row" data-value="${i}">
      <td class="code">${r.prefix}</td><td>${nh}</td>
      ${bgp?`<td class="code">${r.asPath.join(' ')}</td><td>${r.w}</td><td>${r.p}</td>`:`<td><span class="proto">${r.proto}</span></td><td>${r.unheard?'—':r.ad}</td><td>${r.unheard?'—':r.metric}</td>`}
      <td><span class="status ${r.status==='Stale route'||r.rejected?'bad':r.installed?'good':''}">${r.status}</span></td>
      <td class="last"><button aria-expanded="${expandedRow===i}" aria-label="Explain route via R${r.hop}">${icon(expandedRow===i?'down':'right',17)}</button></td></tr>
      ${expandedRow===i?`<tr class="note"><td colspan="7">${detail}</td></tr>`:''}`
  }).join(''))+(rows.length?'':'<p class="empty">No installed route for this lookup. Show alternatives to find out why.</p>')
  if(teaching)$('view').insertAdjacentHTML('afterbegin','<div class="table-caption">Routing result after convergence</div>')
  $$('#view tr.detail td').forEach(cell=>cell.dataset.label=headers[cell.cellIndex])
}
$('table-tools').addEventListener('change',e=>{tableAt=Number(e.target.value);expandedRow=-1;renderTable()})
function setControlsDisabled(yes){
  $$('#controls input,#controls button,#controls select').forEach(el=>el.disabled=yes)
}
function cancelProbe(){
  runNumber++
  running=false
  $('travellers').replaceChildren()
  $('flight').className=''
  setControlsDisabled(false)
  if(view){drawSummary();renderTable()}
}
function addTrace(place,msg,kind=''){
  traces.push([place,msg,kind])
  renderTable()
}
function status(msg){
  $('flight').textContent=msg
  $('flight').className='visible'
}
function move(pairs,id,reply=false){
  return new Promise(resolve=>{
    const dots=pairs.map(()=>{
      const el=document.createElement('div')
      el.className='packet'+(reply?' reply':'')
      el.innerHTML=icon('send',17)
      $('travellers').append(el)
      return el
    })
    const start=performance.now(),ms=(reduced.matches?260:780)/prefs.speed
    function frame(t){
      if(id!==runNumber){dots.forEach(el=>el.remove());resolve(false);return}
      const f=Math.min(1,(t-start)/ms)
      pairs.forEach(([a,b],i)=>{
        const [x,y]=mapNodes[a],[tx,ty]=mapNodes[b],progress=reduced.matches?Number(f>.5):f
        dots[i].style.left=(x+(tx-x)*progress)+'px'
        dots[i].style.top=(y+(ty-y)*progress)+'px'
        dots[i].style.rotate=(Math.atan2(ty-y,tx-x)*180/Math.PI+45)+'deg'
      })
      if(f<1)requestAnimationFrame(frame)
      else{dots.forEach(el=>el.remove());resolve(true)}
    }
    requestAnimationFrame(frame)
  })
}
const wait=ms=>new Promise(done=>setTimeout(done,ms/prefs.speed))
async function walk(p,id,back){
  for(let i=0;i<p.length-1;i++){
    const a=p[i],b=p[i+1]
    const ttl=(view.loop?4:64)-i
    status(`${back?'Reply':'Packet'}  ·  R${a} → R${b}  ·  TTL ${ttl}`)
    const lookup=view.area?shortest(view.links,a,view.to,view.proto).find(r=>r.installed&&r.hop===b):null
    const route=lookup?' Remaining cost '+lookup.metric+'.':i===0&&back?' '+view.reason:''
    addTrace('R'+a,`Forward to R${b} via ${ip(a,b)}. Time to live (TTL) ${ttl}.`+route,back?'reply':'')
    tone(back?650:480,.13,.026)
    if(!await move([[a,b]],id,back))return false
  }
  return id===runNumber
}
async function sendProbe(){
  if(running){
    cancelProbe()
    addTrace('Stopped','Test stopped. No score change.','drop')
    setView(launchView)
    return
  }
  const id=++runNumber
  launchView=direction
  running=true
  const rect=$('map').getBoundingClientRect()
  if(rect.top<0||rect.bottom>innerHeight)$('world').scrollIntoView({block:'start',behavior:'instant'})
  hidePop()
  $('feedback').hidden=true
  traces=[]
  setControlsDisabled(true)
  const f=sim.views[0],b=sim.views[1]
  const paths=f.paths,which=probeId++
  let delivered=false
  if(f.multi){
    setView(1)
    if(b.paths.length){
      status('PIM joins travel toward the source')
      addTrace('PIM',`Membership from ${b.paths.map(p=>'R'+p[0]).join(' and ')}. R2 sends a Join toward R${c.rpf}.`,'reply')
      if(!await move(b.paths.map(p=>[p[0],2]),id,true))return
      if(!await move([[2,c.rpf]],id,true))return
    }else addTrace('PIM','No upstream Join from R2.','drop')
    setView(0)
    status('Stream  ·  R1 → R2')
    addTrace('R1','Inject one test packet from 10.0.1.1 to group 232.1.1.1.')
    if(!await move([[1,2]],id))return
    addTrace('R2',f.reason,f.reached.length?'':'drop')
    if(f.reached.length){
      status('R2 → '+f.reached.map(n=>'R'+n).join(' + '))
      if(!await move(f.reached.map(n=>[2,n]),id))return
      f.reached.forEach(n=>addTrace('R'+n,'Stream received on the joined branch.'))
      delivered=true
    }
  }else{
    if(sim.views[2]){
      setView(2)
      status(m.id==='split'?'RIP update  ·  '+view.amount:'BGP update  ·  R4 → R3')
      addTrace('Update',view.reason)
      if(!view.paths.length)await wait(420)
      const edges=[]
      for(const path of view.paths)for(let j=1;j<path.length;j++)edges.push([path[j-1],path[j]])
      for(const pair of edges){
        if(id!==runNumber)return
        status(`Update  ·  R${pair[0]} → R${pair[1]}`)
        if(!await move([pair],id,true))return
      }
    }
    if(id!==runNumber)return
    setView(0)
    addTrace('Lookup','R1 looks up 10.0.4.4. '+f.reason)
    if(!paths.length){
      status('Dropped at R1  ·  No route')
      addTrace('R1','No usable route. Packet dropped before the first hop.','drop')
      await wait(700)
    }else if(f.loop){
      if(!await walk([1,2,1,2,1],id,false))return
      addTrace('R1','The four-hop test limit expired. R1 drops the packet to end the loop.','drop')
    }else{
      if(!await walk(paths[which%paths.length],id,false))return
      addTrace('R4','Destination reached. Look up 10.0.1.1 to send the reply.','reply')
      status('R4 received the packet · Looking up the reply')
      await wait(430)
      if(id!==runNumber)return
      setView(1)
      if(!b.paths.length)addTrace('R4','No usable return route.','drop')
      else{
        if(!await walk(b.paths[which%b.paths.length],id,true))return
        delivered=true
        addTrace('R1','Reply received. Round trip complete.','reply')
      }
    }
  }
  if(id!==runNumber)return
  const passed=sim.won&&delivered
  status(passed?'Mission complete!':delivered?'Delivered  ·  Check the objective':'Packet dropped')
  if(passed)[523,659,784,1046].forEach((n,i)=>tone(n,.28,.055,i*.105))
  else tone(270,.26)
  await wait(490)
  if(id!==runNumber)return
  cancelProbe()
  setView(0)
  const awarded=passed&&!prefs.cleared.includes(m.id)
  if(awarded){prefs.cleared.push(m.id);save();refreshPrefs()}
  const title=passed?'Mission complete!':delivered?'Delivered, but the objective is still open.':'Packet dropped.'
  const why=passed?f.reason:sim.failure
  $('feedback').className=passed?'success':''
  $('feedback').innerHTML=`${icon(passed?'tick':'info',23)}<p><b>${title}</b> ${why}</p><button data-action="tracego" class="smallbutton">View trace</button><button class="smallbutton" data-action="${passed?'next':'hint'}">${passed?'Continue':'Hint'}${icon('right',14)}</button>`
  $('feedback').hidden=false
  if(passed){
    quizChoice=null
    showWin(awarded)
  }else{
    status(delivered?'Delivered · Objective still open':'Dropped · Check the trace')
    if($('feedback').getBoundingClientRect().bottom>innerHeight)$('feedback').scrollIntoView({block:'nearest',behavior:reduced.matches?'instant':'smooth'})
    const marker=runNumber
    setTimeout(()=>{if(marker===runNumber)$('flight').className=''},2200)
  }
}
const modal=$('modal')
function dismiss(){
  if(modal.open)modal.close()
  hidePop()
}
function panel(kind,eyebrow,title,html){
  modal.className=kind
  modal.innerHTML=`<button class="close" aria-label="Close" data-action="dismiss">${icon('x',22)}</button>
    <div class="eyebrow">${eyebrow}</div><h2 id="modal-title">${title}</h2>${html}`
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function progress(){
  const done=prefs.cleared.length
  return `<div class="progress"><div class="stackline"><b>${done} of ${missions.length} missions</b><span>${icon('bolt',16)} ${xp()} XP</span></div>
    <div class="rail">${missions.map(mission=>`<i class="${prefs.cleared.includes(mission.id)?'earned':''}"></i>`).join('')}</div></div>`
}
function showMissions(){
  panel('missions','Campaign','Choose a mission',`${progress()}<div class="mission-grid">${missions.map((mission,i)=>{
    const cleared=prefs.cleared.includes(mission.id)
    return `<button class="mission ${index===i?'current':''}" data-action="load" data-value="${i}">
      <span class="digit ${cleared?'done':''}">${cleared?icon('tick',20):count(i+1)}</span><span><small>${mission.protocol}</small>${mission.title}</span>
      ${icon(index===i?'play':'right',15)}</button>`
  }).join('')}</div><button class="outline p-promote" data-action="labs">${icon('flask')} Protocol labs · ${labProgress.wins.length} of 9 repairs ${icon('arrow')}</button><p class="tiny">Play in any order. Your mission progress and bonus XP are saved in this browser.</p>`)
}
function refs(keys){
  return `<div class="refs">${keys.map(k=>`<a href="${references[k][1]}" target="_blank" rel="noopener noreferrer">${references[k][0]}${icon('ext',15)}</a>`).join('')}</div>`
}
function showGuide(n){
  const topic=missions[n]
  panel('guide','Field guide',topic.main,`
    ${selectHTML('guide-select',missions.map((mission,i)=>[i,`${count(i+1)} · ${mission.protocol} · ${mission.title}`]),n,'aria-label="Field guide topic"')}
    <div class="article">${topic.learn.map(p=>`<p>${p}</p>`).join('')}</div>
    ${n===index?`<div class="callout"><b>On your map · ${view.name}</b><p>${view.reason}</p></div>`:''}
    ${refs(topic.refs)}
    <button class="primary" data-action="${index===n?'dismiss':'load'}" data-value="${n}">${index===n?'Back to map':'Play this mission'} ${icon('arrow')}</button>`)
}
function showAbout(){
  panel('guide','Under the hood','How the simulator works',`
    <div class="article">
    <p>RouteQuest models steady-state IPv4 decisions on small networks, with one deliberate RIP timing example. A probe starts at R1’s 10.0.1.1 address and targets 10.0.4.4 at R4. Link addresses use the pair of router numbers, so R2 on R1–R2 is 10.0.12.2.</p>
    <p>The table focuses on the current lookup. “Alternatives” includes calculated paths, rejected announcements and inactive routes for comparison. Switch it off to see installed rows alone. Distance ranks route sources for an identical prefix. A metric ranks paths within a protocol. Use the row arrows to inspect details.</p>
    <p>Each mission isolates a decision. Defaults use Cisco IOS-style administrative distance, classic EIGRP, and Cisco BGP weight. Equal-cost flows alternate for illustration. The lab holds some reverse paths fixed and assumes unrelated attributes and neighboring sessions are healthy. Failure detection, timers, hardware forwarding and full router configurations are outside the model.</p>
    <p>Map labels show link costs, path attributes or status, depending on the mission. Animation speed is for playback only. Nothing here configures or probes a real network.</p></div>
    ${refs(Object.keys(references))}`)
}
function showWin(awarded){
  const [question,answers,answer,explain]=m.quiz
  const ready=quizChoice!==null,correct=quizChoice===answer
  const earned=prefs.bonus.includes(m.id)
  panel('win',awarded?'Mission cleared · +100 XP':'Mission cleared','Nice routing!',`
    <div class="badge">${icon('trophy',29)}${Array.from({length:12},(_,i)=>`<i style="--angle:${i*30}deg;--radius:${32+(i%3)*5}px;--t:${(i%3)*.08}s"></i>`).join('')}</div>
    <p>${sim.views[0].reason}</p>
    <div class="quiz"><div class="stackline"><span class="eyebrow">Quick check</span><b>${earned?'✓ Bonus earned':'+25 XP'}</b></div>
      <h3>${question}</h3>
      ${answers.map((option,i)=>`<button data-action="answer" class="answer ${ready&&i===answer?'correct':i===quizChoice?'wrong':''}" ${ready?'disabled':''} data-value="${i}"><i>${String.fromCharCode(65+i)}</i>${option}</button>`).join('')}
      ${ready?`<p><b>${correct?'Exactly.':'Take another look.'}</b> ${explain}</p>`:''}</div>
    <div class="footline"><button class="outline" data-action="tracego">View trace</button><button class="primary" data-action="next">${index===missions.length-1?'See progress':'Next mission'}${icon('arrow')}</button></div>`)
}
function showProfile(){
  panel('profile','Player progress',prefs.cleared.length===missions.length?'Route master':'Packet pilot',`
    ${progress()}
    <p>Earn 100 XP for each new mission or protocol repair and 25 XP for each quick check you answer correctly. Replay any challenge to try again.</p>
    <button class="outline p-promote" data-action="labs">${icon('flask')} Protocol labs · ${labProgress.wins.length}/9 repairs · ${labProgress.bonus.length}/9 bonuses</button>
    <div class="stats"><div><b>${prefs.cleared.length}</b>Cleared</div><div><b>${prefs.bonus.length}</b>Bonuses</div><div><b>${xp()}</b>Total XP</div></div>
    <button class="primary" data-action="missions">Choose a mission ${icon('arrow')}</button>`)
}
modal.addEventListener('change',e=>{if(e.target.id==='guide-select')showGuide(Number(e.target.value))})
modal.addEventListener('click',e=>{
  if(e.target!==modal)return
  const r=modal.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()
})
function expand(){
  const active=$('world').classList.toggle('expanded')
  $('expand').innerHTML=icon(active?'closeExpand':'expand')
  $('expand').title=active?'Shrink map':'Expand map'
  $('expand').setAttribute('aria-label',$('expand').title)
}
function traceGo(){
  dismiss()
  if($('world').classList.contains('expanded'))expand()
  tab='trace'
  renderTable()
  $('data').scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'nearest'})
}
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-action]')
  if(!e.target.closest('#popover')&&!e.target.closest('.island,.metric'))hidePop()
  if(!target||target.disabled)return
  const {action,value,key}=target.dataset,n=Number(value)
  if(!$('academy').hidden&&['missions','profile','guide'].includes(action))academy.pause()
  if(running&&['link','router','direction','step','toggle','outage','hint','explain'].includes(action))return
  switch(action){
    case 'play':dismiss();location.hash='play';window.scrollTo({top:0,behavior:'smooth'});break
    case 'sandbox':dismiss();location.hash=lab.workspace();break
    case 'labs':dismiss();if($('academy').hidden)location.hash='labs';else window.scrollTo({top:0,behavior:'instant'});break
    case 'load':loadMission(n);break
    case 'reset':loadMission(index,false);tone(330);break
    case 'missions':showMissions();break
    case 'profile':showProfile();break
    case 'next':if(index===missions.length-1)showProfile();else loadMission(index+1);break
    case 'sound':prefs.sound=!prefs.sound;refreshPrefs();save();tone();break
    case 'speed':prefs.speed=({1:2,2:0.5,0.5:1})[prefs.speed];refreshPrefs();save();break
    case 'direction':
      if(n>0&&$('world').classList.contains('expanded'))expand()
      setView(n)
      break
    case 'frame':step=n;setView(direction,true);tone(440+step*90);break
    case 'table':case 'trace':tab=action;renderTable();break
    case 'tracego':traceGo();break
    case 'clear':traces=[];renderTable();break
    case 'guide':if(!$('academy').hidden)academy.guide();else if($('sandbox').hidden)showGuide(index);else lab.help();break
    case 'about':showAbout();break
    case 'dismiss':dismiss();break
    case 'hint':
      panel('tip','Hint · Mission '+count(index+1),m.title,`<p>${m.hint}</p><div class="callout"><b>Current result</b><p>${sim.views[0].reason}</p></div>
      <div class="footline"><button class="outline" data-action="guide">${icon('book')}Field guide</button><button class="primary" data-action="dismiss">Try it ${icon('arrow')}</button></div>`)
      break
    case 'toggle':change(key,!c[key]);tone(c[key]?600:400);break
    case 'alt':alt=!alt;expandedRow=-1;renderTable();break
    case 'expand':expand();break
    case 'router':inspectNode(n);break
    case 'inspect':
      hidePop();tableAt=n;tab='table';expandedRow=-1;renderTable()
      if($('world').classList.contains('expanded'))expand()
      $('data').scrollIntoView({block:'nearest',behavior:'smooth'})
      break
    case 'link':inspectLink(n);break
    case 'step':change(key,c[key]+n);inspectLink(Number(target.dataset.link));break
    case 'outage':
      failed=failed.includes(key)?failed.filter(k=>k!==key):[...failed,key]
      $('feedback').hidden=true
      recompute();break
    case 'popclose':hidePop();popFocus?.focus({preventScroll:true});break
    case 'explain':panel('tip','Route decision · '+view.name,'Why this path?',`<p>${view.reason}</p>${view.rows.map(r=>`<div class="callout"><b>${pathText(r.path)} · ${r.status}</b><p>${r.detail}</p></div>`).join('')}<button class="primary" data-action="guide">${icon('book')}Open field guide</button>`);break
    case 'row':expandedRow=expandedRow===n?-1:n;renderTable();break
    case 'send':sendProbe();break
    case 'answer':
      if(quizChoice!==null)break
      quizChoice=n
      if(n===m.quiz[2]){
        if(!prefs.bonus.includes(m.id))prefs.bonus.push(m.id)
        save();refreshPrefs();tone(995,.23)
      }else tone(260)
      showWin(false);break
  }
})
document.addEventListener('keydown',e=>{
  if(modal.open||$('campaign').hidden)return
  if(e.key==='Escape'){
    if(!$('popover').hidden)hidePop()
    else if($('world').classList.contains('expanded'))expand()
    else if(running){cancelProbe();setView(launchView)}
  }
  if(e.target.closest('button,input,select,a'))return
  if(e.code==='Space'&&!e.repeat&&!teaching){e.preventDefault();sendProbe()}
})
$$('i[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
pilot($('pilot'))
loadMission(index,false)
requestAnimationFrame(sky)
new ResizeObserver(()=>{if(!$('campaign').hidden){drawScene();drawNetwork()}}).observe($('map'))
const gameControls={
  tone, speed:()=>prefs.speed,
  cycle:()=>{prefs.speed=({1:2,2:0.5,0.5:1})[prefs.speed];refreshPrefs();save()}
}
const lab=createSandbox($('sandbox'),gameControls)
const academy=createAcademy($('academy'),{...gameControls,panel,dismiss,refresh:refreshPrefs})
function switchPage(){
  const live=location.hash==='#sandbox-live'
  const site=live||location.hash==='#sandbox-enterprise'
  const open=site||['#sandbox','#sandbox-steps'].includes(location.hash)
  const protocols=location.hash==='#labs'||location.hash.startsWith('#labs/')
  dismiss()
  if(running){cancelProbe();setView(0)}
  if($('world').classList.contains('expanded'))expand()
  $('campaign').hidden=open||protocols
  $('sandbox').hidden=!open
  $('academy').hidden=!protocols
  for(const page of ['play','sandbox','labs']){
    const btn=document.querySelector('nav [data-action='+page+']')
    const selected=page===(open?'sandbox':protocols?'labs':'play')
    btn.classList.toggle('active',selected)
    if(selected)btn.setAttribute('aria-current','page')
    else btn.removeAttribute('aria-current')
  }
  if(open)lab.show(location.hash==='#sandbox-steps',site,live)
  else lab.hide()
  if(protocols)academy.show(location.hash.split('/')[1])
  else academy.hide()
  document.title=live?'RouteQuest · Live network':site?'RouteQuest · Enterprise sandbox':open?'RouteQuest · Routing sandbox':protocols?'RouteQuest · Protocol labs':'RouteQuest · Routing playground'
  window.scrollTo({top:0,behavior:'instant'})
}
addEventListener('hashchange',switchPage)
switchPage()
function renderLesson(){
  const current=frames[step]
  $('lesson').innerHTML=`<div class="config-head"><i>${icon('pulse')}</i><h2>${view.multi?'Building a tree':'Learning a route'}</h2>
    <button data-action="direction" data-value="0" class="info" aria-label="Back to controls">${icon('x')}</button></div>
    <div class="rail">${frames.map((_,i)=>`<i class="${i<=step?'earned':''}"></i>`).join('')}</div>
    <div class="eyebrow">${view.multi?'Multicast':m.protocol} · Step ${step+1} of ${frames.length}</div>
    <h3>${current.title}</h3>
    <p aria-live="polite">${current.reason}</p>
    <div class="footline">
      <button class="outline" data-action="${step===0?'direction':'frame'}" data-value="${Math.max(0,step-1)}">${icon('left',15)}${step===0?'Controls':'Back'}</button>
      <button class="primary" data-action="${step===frames.length-1?'direction':'frame'}" data-value="${step===frames.length-1?0:step+1}">${step===frames.length-1?'Try it':'Next step'}${icon('arrow')}</button>
    </div>`
}
