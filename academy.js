import {training,settingsFor,optionBook} from './protocols.js'
import {simulateProtocol} from './network.js'
import {landscape,island,twinkle} from './art.js'
import {icon} from './icons.js'
const storeKey='routequest-protocols-1'
function readProgress(){
  let saved={}
  try{saved=JSON.parse(localStorage.getItem(storeKey))||{}}catch{}
  const valid=key=>training.filter(l=>Array.isArray(saved[key])&&saved[key].includes(l.id)).map(l=>l.id)
  return {wins:valid('wins'),bonus:valid('bonus')}
}
export const labProgress=readProgress()
const $=id=>document.getElementById('p-'+id)
const ico=(name,n=17)=>name?icon(name,n):''
const btn=(name,caption,img='',cls='',value='',extra='')=>`<button type="button" class="${cls}" data-school="${name}" data-value="${value}" ${extra}>${ico(img)}${caption}</button>`
const arrow=(action,name,img)=>btn(action,'',img,'square','',`title="${name}" aria-label="${name}"`)
const ordinal=n=>String(n).padStart(2,'0')
const hasOptions=id=>['dhcp','ztp','finale'].includes(id)
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const joinKey=(a,b)=>[a,b].sort().join('-')
const paintColors={out:'#5affc6',in:'#dfbdff',control:'#ffda73',bad:'#ff98a5',ok:'#69ffb8'}
const experiments={
  dns:'Change the second lookup to 3 minutes. Which cached records will still be usable?',
  dhcp:'Omit option 6. Can the client still obtain an address and renew it?',
  ztp:'Use option 150 + 67 on both sides. Which lookup disappears when the server address is already known?',
  switching:'Move C to another VLAN. Does the first frame reach C, and what does the reply teach the switch?',
  vlan:'Compare the trunk in both directions with native VLANs 20 / 10 and both hosts in 10. Where does the reply go?',
  stp:'Change the SWA–SWC cost to 20. Is the failed link still carrying data when it goes down?',
  macsec:'Compare the packet fields on the protected link in integrity-only mode. Which fields become readable?',
  vxlan:'Set the underlay MTU to 1,500 bytes. What is the largest available inner IP length that still fits?',
  finale:'Remove the boot options. Which dependencies still work before provisioning stops?'
}
const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
let root,fx,modal,lab,config,model,at=0,timer=0,challenge=false,tab='state',checked=false,answer=null,saved=true
let previousRun=null
const last=()=>model.events.length-1
const current=()=>model.events[at]
const node=id=>model.nodes.find(n=>n[0]===id)
const name=id=>node(id)[1]
const index=()=>training.indexOf(lab)
const progress=()=>labProgress.wins.includes(lab.id)
const flow=f=>f.from===f.to?name(f.from):f.tracks.length>1?f.tracks.length+' paths':name(f.from)+' → '+name(f.to)
const optionKey=field=>hasOptions(lab.id)&&optionBook.find(([code])=>String(code)===field.split(' ')[0])
function award(key){
  if(labProgress[key].includes(lab.id))return false
  labProgress[key].push(lab.id)
  try{localStorage.setItem(storeKey,JSON.stringify(labProgress))}catch{saved=false}
  fx.refresh()
  return true
}
function layout(){
  return `<div id="p-topics" aria-label="Protocol labs"></div>
    <section id="p-heading"></section>
    <section class="workspace p-workspace">
      <div class="panel p-stage">
        <div class="p-scene">
          <div id="p-map" class="map" aria-label="Protocol message path">
            <canvas id="p-bg" aria-hidden="true"></canvas><canvas id="p-stars" aria-hidden="true"></canvas>
            <svg id="p-wires" width="100%" height="100%" aria-hidden="true"></svg>
            <div id="p-nodes"></div><svg id="p-packets" width="100%" height="100%" aria-hidden="true"></svg>
            <div id="p-labels"></div>
            <div id="p-from"></div>${btn('speed','','','glass')}
          </div>
        </div>
        <div class="p-player"><div id="p-controls"></div><div id="p-story" aria-live="polite"></div></div>
      </div>
      <aside class="panel p-tools"><div id="p-settings"></div><div id="p-brief"></div></aside>
    </section>
    <section id="p-feedback" role="status" hidden></section>
    <section class="panel data p-data">
      <div class="tabbar"><div id="p-tabs" class="tabs"></div><div id="p-counter"></div></div>
      <div id="p-results"></div>
    </section>
    <footer><span id="p-saved"></span>${btn('guide','Field guide & sources','book')}</footer>`
}
function heading(){
  $('topics').innerHTML=training.map(t=>btn('topic',t.name,labProgress.wins.includes(t.id)?'tick':t.icon,t===lab?'active':'',t.id,`aria-pressed="${t===lab}"`)).join('')
  $('heading').innerHTML=`<div><div class="p-kicker"><b>Lab ${ordinal(index()+1)} / 09</b><span>${lab.topic}</span></div><h1>${lab.title}</h1><p>${challenge?lab.goal:lab.intro}</p></div>
    <div class="p-actions">${btn('guide','Deep dive','book','outline')}${btn('challenge',challenge?'Free play':progress()?'Replay challenge':'Repair challenge',challenge?'flask':'flag','outline p-quest')}${arrow('reset','Reset this lab','reset')}</div>`
  $('saved').textContent='Simulated traffic · '+labProgress.wins.length+' / 9 repairs · '+(saved?'Progress saved locally':'Storage unavailable')
}
function settings(){
  $('settings').innerHTML=`<div class="stackline"><h2>${ico(challenge?'flag':'sliders',19)}${challenge?'Repair settings':'Experiment'}</h2>
    ${challenge?btn('hint','Hint','bulb','p-resource'):hasOptions(lab.id)?btn('catalog','Options','table','p-resource'):btn('inspect','Inspect','info','p-resource')}</div>
    <div class="p-options">${lab.controls.map(({key,label,options})=>`<label><span>${label}</span><span class="select-wrap"><select data-setting="${key}" aria-label="${label}">${options.map(([v,l])=>`<option value="${v}" ${v===config[key]?'selected':''}>${l}</option>`).join('')}</select>${ico('down',14)}</span></label>`).join('')}</div>
    <div class="p-run">${btn('test',challenge?'Check fix':'Run to end',challenge?'tick':'step','primary')}${btn('compare','Compare','changes','outline','','hidden')}</div>`
}
function controls(){
  const old=document.activeElement
  const previous=old.closest('#p-controls')?old.dataset.school:''
  $('controls').innerHTML=`<div class="p-steps">
      ${arrow('first','Restart playback','reset')}
      ${btn('back','','left','smallbutton','','aria-label="Previous step" '+(at===0?'disabled':''))}
      ${btn('play',timer?'Pause':'Play',timer?'pause':'play','smallbutton')}
      ${btn('next',at===last()?'Replay':'Next step',at===last()?'reset':'arrow','smallbutton')}
    </div>
    <b>${ordinal(at+1)} <span>/ ${ordinal(model.events.length)}</span></b>
    <div class="p-dots">${model.events.map((f,i)=>btn('seek','','',i===at?'active':i<at?'past':'',i,`title="${escape(f.title)}" aria-label="Step ${i+1} · ${escape(f.title)}" ${i===at?'aria-current="step"':''}`)).join('')}</div>`
  if(previous)root.querySelector(previous==='seek'?`[data-school=seek][data-value="${at}"]`:`#p-controls [data-school=${previous}]`)?.focus({preventScroll:true})
}
function draw(){
  if(root.hidden||!model)return
  const f=current()
  root.style.setProperty('--signal',paintColors[f.kind])
  controls()
  $('story').innerHTML=`<h2>${f.title}</h2><p>${f.why}</p>`
  const pairs=Object.entries(f.fields)
  const rows=pairs.length?pairs:[['Decision',f.title]]
  $('brief').innerHTML=`<button data-school="inspect" class="p-inspect">${ico('pulse')}Event ${ordinal(at+1)} · ${escape(flow(f))}${ico('right')}</button>
    ${rows.slice(0,3).map(([k,v])=>`<div title="${escape(k+' · '+v)}"><b>${escape(k)}</b><span>${escape(v)}</span></div>`).join('')}
    ${btn('inspect',pairs.length?'Inspect '+pairs.length+' field'+(pairs.length===1?'':'s'):'Inspect decision','right','p-more')}`
  $('feedback').hidden=!checked
  if(checked){
    const ok=model.ok&&(!challenge||lab.pass(config))
    const why=!model.ok?`First failure · Event ${at+1} at ${name(f.from)} · ${f.title}`:ok?challenge?'Repair complete. The outcome and the target conditions passed.':experiments[lab.id]:'Traffic completed, but the repair goal still needs work. '+lab.goal
    $('feedback').innerHTML=`<div class="${ok?'good':'bad'}">${ico(ok?'tick':'warning',19)}<span>${escape(why)}</span></div>${challenge?ok?btn('quiz','Quick check','trophy','smallbutton'):btn('hint','Hint','bulb','smallbutton'):btn('first','Review steps','reset','smallbutton')}`
  }
  drawMap()
  table()
}
function geometry(){
  const w=$('map').clientWidth,h=$('map').clientHeight
  const wide=w>=580
  const size=Math.min(h*.334,w*(model.nodes.length<4?.206:lab.id==='finale'?.142:.17),145)
  const pos={}
  for(const [key,,,x,y] of model.nodes){
    let px=x,py=y
    if(!wide){
      if(['dhcp','ztp','finale','dns'].includes(lab.id)){
        if(key==='pc')px=13
        if(key==='gw')px=lab.id==='finale'?53:lab.id==='dhcp'?50:42
        if(key==='sw'){px=31;py=77}
        if(key==='dns'&&lab.id==='dns')px=42
        if(['net','auth','root','srv','boot'].includes(key)||key==='dns'&&lab.id!=='dns')px=81
      }
      if(['vlan','macsec'].includes(lab.id))py=['x','y'].includes(key)?30:68
      if(lab.id==='vxlan'&&['a','b'].includes(key))py=47
    }
    const pad=wide?67:39
    const top=wide?85:77,bottom=wide?72:66
    pos[key]=[Math.min(w-pad,Math.max(pad,w*px/100)),top+((py-19)/62)*(h-top-bottom)]
  }
  return {pos,w,h,size}
}
function drawMap(){
  if(!model||root.hidden||!$('map').offsetWidth)return
  const f=current(),color=paintColors[f.kind]
  const {pos,size,w}=geometry()
  const live=new Map(),active=new Set([f.from,f.to])
  for(const track of f.tracks)track.slice(1).forEach((to,i)=>{
    const from=track[i]
    active.add(from);active.add(to)
    live.set(joinKey(from,to),from)
  })
  const wires=[],tags=[]
  for(const [left,right] of model.links){
    const k=joinKey(left,right)
    const a=live.get(k)||left,b=a===left?right:left
    const [x,y]=pos[a],[u,v]=pos[b]
    const info=f.wires[k]
    const hot=live.has(k),blocked=info?.style
    const ink=hot?color:blocked==='down'?'#ff879e':blocked?'#ffcf77':'#c8d5ff'
    const coords=`x1="${x}" y1="${y}" x2="${u}" y2="${v}"`
    const base=Math.atan2(v-y,u-x)*180/Math.PI
    const mark=t=>`<path transform="translate(${x+(u-x)*t} ${y+(v-y)*t}) rotate(${base})" d="M-4 -5 2 0 -4 5" fill="none" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>`
    wires.push(`<line ${coords} stroke="#0e164d80" stroke-width="${hot?10:6}"/>
      <line ${coords} stroke="${ink}" stroke-width="${hot?3.5:2.5}" ${hot?'':'stroke-dasharray="6 6"'} stroke-linecap="round"/>${hot?mark(.64):''}`)
    if(info&&info.label){
      const offset=lab.id==='finale'&&w<580?23:0
      tags.push(`<span class="${blocked||''}" style="left:${(x+u)/2-offset}px;top:${(y+v)/2+offset*.22}px">${escape(info.label)}</span>`)
    }
  }
  $('wires').innerHTML=wires.join('')
  $('labels').innerHTML=tags.join('')
  $('map').style.setProperty('--p-size',size+'px')
  $('nodes').innerHTML=model.nodes.map(([id,label])=>{
    const [x,y]=pos[id],state=f.labels[id]
    return btn('node',`<canvas aria-hidden="true"></canvas><b>${label}${state?`<small>${escape(state)}</small>`:''}</b>`,'','p-device '+(active.has(id)?'hot':''),id,
      `aria-label="Inspect ${label}${state?' · '+escape(state):''}" style="left:${x}px;top:${y}px"`)
  }).join('')
  model.nodes.forEach(([id,,device],i)=>{
    const pal=device==='root'||['boot','b','srv','auth'].includes(id)?'end':i===0?'start':['resolver','secure'].includes(device)?'user':'hub'
    island($('nodes').children[i].querySelector('canvas'),i+1,pal,active.has(id),false,device)
  })
  $('from').innerHTML=`<i></i>${escape(flow(f))}`
  root.querySelector('[data-school=speed]').innerHTML=ico('speed',15)+fx.speed()+'×'
  const motion=reduce()
  $('packets').innerHTML=f.tracks.map(path=>{
    const coords=path.map(id=>pos[id].join(' ')).join(' L')
    const [a,b]=path
    const place=motion?`transform="translate(${(pos[a][0]+pos[b][0])/2} ${(pos[a][1]+pos[b][1])/2})"`:''
    return `<g ${place}>${motion?'':`<animateMotion path="M${coords}" dur="${(.78+path.length*.46)/fx.speed()}s" repeatCount="indefinite"/>`}
      <g transform="scale(${w<520?.7:1})"><rect width="23" height="16" x="-11.5" y="-8" rx="3" fill="${color}" stroke="#172045" stroke-width="2"/><path d="M-10 -6 0 1 10 -6" stroke="#172045" stroke-width="2" stroke-linejoin="round" fill="none"/></g></g>`
  }).join('')
}
function resize(){
  if(root.hidden||!model)return
  landscape($('bg'),$('stars'),index()%3)
  twinkle($('stars'),0)
  drawMap()
}

function tagOption(code){
  return btn('option','Option '+code,'','p-opt',code)
}
function fieldList(f){
  const pairs=Object.entries(f.fields)
  return pairs.length?`<dl class="p-fields">${pairs.map(([key,value])=>{
    const opt=optionKey(key)
    return `<div><dt>${opt?tagOption(opt[0])+' '+opt[1]:escape(key)}</dt><dd>${escape(value)}</dd></div>`
  }).join('')}</dl>`:`<p class="p-empty">${f.kind==='bad'?'The transaction stopped here. No further message was sent.':'Local event. No new packet fields.'}</p>`
}
function traces(ids){
  return `<div class="p-log">${ids.map(i=>{
    const f=model.events[i]
    return btn('event',`<em>${ordinal(i+1)}</em><b style="color:${paintColors[f.kind]}">${escape(flow(f))}</b><span>${escape(f.title)}</span>${ico('right',15)}`,'',i===at?'active':'',i)
  }).join('')}</div>`
}
function table(){
  const f=current()
  const tabs=[['state','Device state','table'],['fields','Packet fields','pulse'],['log','Event log','route']]
  if(hasOptions(lab.id))tabs.push(['catalog','Options','book'])
  $('tabs').innerHTML=tabs.map(([id,label,img])=>btn('tab',label,img,tab===id?'active':'',id,`aria-pressed="${tab===id}"`)).join('')
  $('counter').textContent=tab==='catalog'?optionBook.length+' DHCP options':'Event '+ordinal(at+1)+' / '+ordinal(model.events.length)
  const results=$('results')
  if(tab==='fields')results.innerHTML=fieldList(f)
  if(tab==='log')results.innerHTML=traces(model.events.map((_,i)=>i))
  if(tab==='catalog'){
    const here=Object.keys(f.fields).map(key=>optionKey(key)?.[0])
    const options=optionBook.slice().sort((a,b)=>Number(here.includes(b[0]))-Number(here.includes(a[0])))
    results.innerHTML=`<p class="p-caption">Choose an option to see who sends it and when. Highlighted options are present in this event.</p><div class="p-book">${options.map(([n,title])=>btn('option',`<b>${n}</b>${title}`,'',here.includes(n)?'included':'',n)).join('')}</div>`
  }
  if(tab!=='state')return
  const prev=model.events[at-1]?.rows||[]
  results.innerHTML=f.rows.length?`<div class="p-state"><div class="p-columns"><span>Device / scope</span><span>Entry</span><span>Current value</span><span>Meaning</span></div>
    ${f.rows.map(row=>{
      const [owner,key,value,note]=row,old=prev.find(r=>r[0]===owner&&r[1]===key)
      const changed=!old||old[2]!==value||old[3]!==note
      return `<div class="${changed?'p-new':''}"><b>${escape(owner)}</b><span>${escape(key)}</span><strong>${escape(value)}${old&&old[2]!==value?`<small>Was ${escape(old[2])}</small>`:''}</strong><span>${escape(note)}</span></div>`
    }).join('')}</div>`:'<p class="p-empty">No state learned yet. Advance to the next event or inspect the packet.</p>'
}
function pause(){
  clearTimeout(timer);timer=0
  if(model&&!root.hidden)controls()
}
function panel(title,html,category=lab.topic){
  pause()
  fx.panel('guide p-modal',category,title,html)
}
function guide(){
  const [filter,note]=lab.capture
  panel(lab.title,`<div class="article">${lab.learn.map(([q,a])=>`<h3>${escape(q)}</h3><p>${escape(a)}</p>`).join('')}</div>
    <div class="callout"><b>Wireshark display filter</b><code>${escape(filter)}</code><p>${escape(note)}</p></div>
    <p class="tiny">The game uses synthetic exchanges. This filter is for a separate, authorized capture.</p>
    <div class="refs">${lab.refs.map(([t,url])=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${t}${ico('ext',15)}</a>`).join('')}</div>
    ${btn('close','Back to the lab','arrow','primary')}`)
}
function option(code){
  const [,title,who,why,value]=optionBook.find(([n])=>n===code)
  const indices=model.events.flatMap((f,i)=>Object.keys(f.fields).some(k=>optionKey(k)?.[0]===code)?[i]:[])
  panel(title,`<p>${why}</p><div class="callout"><b>${who} · Example</b><code>${escape(value)}</code></div>
    <h3>In this simulation</h3>${indices.length?traces(indices):'<p>This option is not carried as a field in this run. A request for it in option 55 alone does not count.</p>'}
    ${btn('catalog','All DHCP options','table','primary')}`,'DHCPv4 · Option '+code)
}
// Compare event contents, including local table changes. Changing how a link
// looks or the duration of playback alone is not a different observation.
function compare(){
  if(!previousRun)return
  const {events,label,from,to}=previousRun
  const relevant=f=>f&&JSON.stringify([f.title,f.fields,f.tracks,f.rows,f.kind,f.why])
  let i=0
  while(i<Math.max(events.length,model.events.length)&&relevant(events[i])===relevant(model.events[i]))i++
  const a=events[i],b=model.events[i]
  const header=`<p>${escape(label)} · ${escape(from)} → ${escape(to)}</p>`
  if(!a&&!b){
    panel('Same observed exchange',header+'<div class="callout"><p>The changed setting never affected this transaction. It may apply later, after a current failure, or only to another operating mode.</p></div>','Compare runs')
    return
  }
  const render=f=>{
    if(!f)return '<p>The transaction has already ended.</p>'
    const other=f===a?b:a
    const changes=Object.entries(f.fields).filter(([k,v])=>String(other?.fields[k])!==String(v))
    const rows=f.rows.filter(r=>!other?.rows.some(o=>JSON.stringify(o)===JSON.stringify(r)))
    return `<b>${escape(flow(f))} · ${escape(f.title)}</b><p>${escape(f.why)}</p>
      ${changes.map(([k,v])=>`<code>${escape(k)} · ${escape(v)}</code>`).join('')}
      ${rows.map(r=>`<code>${escape(r.join(' · '))}</code>`).join('')}`
  }
  panel('First difference · event '+ordinal(i+1),header+
    `<h3>Previous run</h3><div class="callout">${render(a)}</div>
    <h3>Current run</h3><div class="callout">${render(b)}</div>
    ${btn('event',b?'View this event':'View current outcome','arrow','primary',Math.min(i,last()))}`,'Compare runs')
}
function inspect(id){
  if(id){
    const info=node(id)
    const indices=model.events.flatMap((f,i)=>i<=at&&(f.from===id||f.to===id||f.tracks.some(path=>path.includes(id)))?[i]:[])
    panel(info[1],`<p>${info[5]}</p><h3>Events so far</h3>${indices.length?traces(indices):'<p>No events involving this device yet.</p>'}${btn('close','Return to map','arrow','primary')}`,'Device · '+lab.name)
  }else{
    const f=current()
    panel(f.title,`<p>${f.why}</p><h3>${escape(flow(f))}</h3>${fieldList(f)}
      ${hasOptions(lab.id)?'<p class="tiny">Select a numbered option to examine its purpose in this exchange.</p>':''}
      ${btn('close','Back to step '+(at+1),'arrow','primary')}`,'Simulated event · '+ordinal(at+1))
  }
}
function quiz(fresh=false){
  const [question,answers,correct,explain]=lab.quiz
  const ready=answer!==null
  const earned=labProgress.bonus.includes(lab.id)
  panel('Repair complete',`<p>${lab.goal} ✓</p><div class="quiz"><div class="stackline"><span class="eyebrow">Quick check</span><b>${earned?'✓ Bonus earned':'+25 XP'}</b></div>
    <h3>${question}</h3>
    ${answers.map((t,i)=>btn('answer',`<i>${String.fromCharCode(65+i)}</i>${t}`,'','answer '+(ready&&i===correct?'correct':answer===i?'wrong':''),i,ready?'disabled':'')).join('')}
    ${ready?`<p><b>${correct===answer?'Correct.':'Look again.'}</b> ${explain}</p>`:''}</div>
    <div class="footline">${btn('close','Review lab','','outline')}${btn('topic',index()===8?'First lab':'Next lab','arrow','primary',training[(index()+1)%training.length].id)}</div>`,
    fresh?'Challenge cleared · +100 XP':'Challenge cleared')
}
function test(){
  pause()
  at=last();checked=true;answer=null
  const won=model.ok&&(!challenge||lab.pass(config))
  fx.tone(won?790:270,.15)
  draw()
  if(challenge&&won){
    const earned=award('wins')
    heading()
    quiz(earned)
  }else if(innerWidth<961)$('story').scrollIntoView({block:'center'})
}
function step(n){
  if(n<0||n>last())return
  at=n;checked=false
  if(at===last()){
    pause()
    if(challenge){test();return}
  }
  draw()
}
function play(){
  if(timer)return pause()
  if(at===last())step(0)
  function advance(){
    timer=setTimeout(advance,3250/fx.speed())
    step(at+1)
  }
  timer=setTimeout(advance,2100/fx.speed())
  controls()
}
function simulate(){
  pause()
  model=simulateProtocol(lab.id,config)
  at=0;checked=false;answer=null
  draw()
}
function start(repair=false){
  challenge=repair
  previousRun=null
  tab='state'
  config=settingsFor(lab,challenge)
  heading();settings();simulate();resize()
}
function click(e){
  const target=e.target.closest('[data-school]')
  if(!target||target.disabled||root.hidden)return
  const {school:action,value}=target.dataset
  switch(action){
    case 'topic':
      fx.dismiss()
      if(value===lab.id){start();return}
      location.hash='labs/'+value
      break
    case 'play':play();break
    case 'back':pause();step(at-1);break
    case 'first':pause();step(0);break
    case 'next':pause();step(at===last()?0:at+1);break
    case 'seek':pause();step(+value);break
    case 'event':fx.dismiss();pause();step(+value);$('map').scrollIntoView({block:'center'});break
    case 'node':inspect(value);break
    case 'tab':pause();tab=value;table();break
    case 'inspect':inspect();break
    case 'guide':guide();break
    case 'option':option(+value);break
    case 'close':fx.dismiss();break
    case 'catalog':fx.dismiss();pause();tab='catalog';table();$('tabs').scrollIntoView({block:'start'});break
    case 'speed':{
      const resume=!!timer
      pause();fx.cycle();drawMap();if(resume)play()
      break
    }
    case 'reset':start(challenge);break
    case 'test':test();break
    case 'compare':compare();break
    case 'challenge':start(!challenge);break
    case 'hint':panel('Where to look',`<p>${lab.hint}</p>${btn('close','Try the repair','arrow','primary')}`);break
    case 'quiz':answer=null;quiz();break
    case 'answer':
      if(answer!==null)return
      answer=+value
      if(answer===lab.quiz[2]){award('bonus');fx.tone(925)}
      else fx.tone(240)
      quiz();break
  }
}
export function createAcademy(container,controls){
  root=container;fx=controls;modal=document.getElementById('modal')
  root.innerHTML=layout()
  root.addEventListener('click',click)
  modal.addEventListener('click',click)
  root.addEventListener('change',e=>{
    const key=e.target.dataset.setting
    if(!key)return
    const field=lab.controls.find(o=>o.key===key)
    const title=value=>field.options.find(pair=>pair[0]===value)[1]
    previousRun={events:model.events,label:field.label,from:title(config[key]),to:title(e.target.value)}
    root.querySelector('[data-school=compare]').hidden=false
    config[key]=e.target.value
    simulate()
  })
  document.addEventListener('keydown',e=>{
    if(root.hidden||modal.open||e.target.closest('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return
    if(['ArrowRight','ArrowLeft'].includes(e.key)){
      e.preventDefault();pause();step(at+(e.key==='ArrowRight'?1:-1))
    }else if(e.key==='Escape')pause()
    else if(e.code==='Space'&&!e.repeat&&!e.target.closest('button,a')){e.preventDefault();play()}
  })
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&timer)pause()})
  new ResizeObserver(resize).observe($('map'))
  return {
    show(id){
      const t=training.find(l=>l.id===id)||training[0]
      if(lab!==t){lab=t;start()}
      else{heading();draw();resize()}
    },
    pause,guide,
    hide(){if(timer)pause()}
  }
}
