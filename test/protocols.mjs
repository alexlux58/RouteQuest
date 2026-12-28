import {closeTestBrowser} from './close-browser.js'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {training} from '../protocols.js'
const offline=process.argv.includes('--offline')
const url=offline?new URL('../RouteQuest.html',import.meta.url).href:'http://127.0.0.1:4173/'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1280,height:850}})
if(offline)await page.context().setOffline(true)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
page.setDefaultTimeout(5000)
const by=s=>page.locator(s)
const visible=s=>by(s).isVisible()
const button=(id,v='')=>by('[data-school="'+id+'"]'+(v!==''?'[data-value="'+v+'"]':'')).first()
const click=(k,v)=>button(k,v).click()
const set=(k,v)=>by('[data-setting="'+k+'"]').selectOption(String(v))
const expect=async(s,text)=>assert.ok((await by(s).innerText()).includes(text),s+' should contain '+text+' got '+await by(s).innerText())
const shot=async id=>{if(!offline)await page.screenshot({path:'test-results/lab-p-'+id+'.png',fullPage:true})}
const sizes=async(key,widths)=>{
  for(const width of widths){
    await page.setViewportSize({width,height:850})
    await page.waitForTimeout(80)
    await shot(key+'-'+width)
    const overlaps=await page.evaluate(()=>{
      const labels=[...document.querySelectorAll('.p-device b,#p-labels span,#p-from,#p-map .glass')]
      return labels.flatMap((e,i)=>labels.slice(i+1).filter(f=>{
        const a=e.getBoundingClientRect(),b=f.getBoundingClientRect()
        return a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom
      }).map(f=>[e.innerText,f.innerText]))
    })
    assert.deepEqual(overlaps,[],'Device label overlap in '+key+' at '+width+' px '+JSON.stringify(overlaps))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width)
  }
  await page.setViewportSize({width:1280,height:850})
}
const open=async id=>{
  await click('topic',id)
  await by('#p-heading h1').filter({hasText:training.find(l=>l.id===id).title}).waitFor()
}
try{
  await page.goto(url+'#labs')
  await by('#p-map').waitFor()
  await sizes('dns',[1280,1024,800,741,550,390,335])
  await click('next')
  await click('next')
  await expect('#p-story','root')
  await click('back')
  await click('play')
  await by('[data-school=seek][data-value="2"][aria-current]').waitFor()
  await click('play')
  await click('test')
  await expect('#p-story','Lookup complete')
  await click('tab','log')
  await expect('#p-results','Reuse cached data')
  await click('event',3)
  await click('node','root')
  await expect('#modal','root')
  await page.keyboard.press('Escape')
  await click('guide')
  await expect('#modal','recursion')
  await page.keyboard.press('Escape')
  await set('transport','tcp')
  await click('compare')
  await expect('#modal','First difference')
  await expect('#modal','truncated')
  await by('#modal [data-school=event]').click()
  await expect('#p-story','truncated')
  await set('repeat',0)
  await set('transport','root')
  await set('repeat',75)
  await click('compare')
  await expect('#modal','Same observed exchange')
  await page.keyboard.press('Escape')
  await open('dhcp')
  await click('seek',1)
  await click('inspect')
  await expect('#modal','Option 82')
  await by('#modal [data-school=option][data-value="82"]').click()
  await expect('#modal','circuit ID')
  await by('#modal [data-school=catalog]').click()
  await expect('#p-results','Secure ZTP redirect')
  await click('tab','state')
  await click('seek',7)
  await sizes('dhcp',[1280,390])
  for(const id of ['ztp','switching','vlan','stp','macsec','vxlan','finale']){
    await open(id)
    await click('test')
    await sizes(id,[1280,390,335])
  }
  assert.deepEqual(errors,[])
  console.log('PASS lab controls, replay, catalog, guide, event log, navigation and viewport checks')
  const fixes={
    dns:{transport:'tcp',repeat:'30'},dhcp:{path:'relay82',renew:'t2'},ztp:{policy:'secure',dns:'on',trust:'valid'},
    switching:{age:'600'},vlan:{allowed:'10,20',route:'yes'},stp:{priority:'32768',mode:'rapid'},
    macsec:{peer:'match',mode:'encrypt',event:'rekey'},vxlan:{mtu:'1550',vni:'10100',route:'both'},
    finale:{trunk:'yes',path:'relay82',policy:'secure',dns:'on',trust:'valid'}
  }
  let xp=0
  for(const t of training){
    await open(t.id)
    await click('challenge')
    await click('test')
    await by('#p-feedback .bad').waitFor()
    await click('hint')
    await expect('#modal',t.hint)
    await page.keyboard.press('Escape')
    for(const [key,v] of Object.entries(fixes[t.id])){
      await set(key,v)
      if(t.id==='finale'&&key!=='trust'){
        await click('test')
        await by('#p-feedback .bad').waitFor()
      }
    }
    await click('test')
    await expect('#modal','Repair complete')
    await expect('#xp',String(xp+100)+' XP')
    assert.equal(await visible('#modal .correct'),false)
    if(t.id==='dns'){
      await click('answer',0)
      await expect('#xp','100 XP')
      await click('close')
      await click('quiz')
    }
    await click('answer',t.quiz[2])
    xp+=125
    await expect('#xp',xp+' XP')
    await expect('#modal',t.quiz[3])
    await click('close')
    await click('test')
    await click('answer',t.quiz[2])
    await expect('#xp',xp+' XP')
    await click('close')
    await click('challenge')
    console.log('PASS '+t.id+' broken, repair, quiz and replay')
  }
  await page.reload()
  await expect('#xp','1125 XP')
  await expect('#p-saved','9 / 9 repairs')
  await by('nav [data-action=sandbox]').click()
  await by('#sandbox').waitFor()
  await by('nav [data-action=labs]').click()
  await by('#academy').waitFor()
  await by('nav [data-action=guide]').click()
  await expect('#modal','Root, delegation')
  await page.keyboard.press('Escape')
  await by('nav [data-action=missions]').click()
  await by('#modal [data-action=load]').first().click()
  await by('#campaign').waitFor()
  await expect('#title','The scenic route')
  await expect('#xp','1125 XP')
  await by('nav [data-action=labs]').click()
  await by('#academy').waitFor()
  await open('finale')
  await page.setViewportSize({width:390,height:844})
  await click('challenge')
  await click('test')
  await expect('#p-story','stops at the trunk')
  await set('trunk','yes')
  await click('test')
  await expect('#p-story','Circuit identity required')
  assert.deepEqual(errors,[])
  console.log('PASS saved progress, routing navigation and mobile fault isolation')
}catch(err){
  await shot('failure')
  console.error(errors)
  throw err
}finally{await closeTestBrowser(browser)}
setTimeout(()=>process.exit(),1200).unref()
