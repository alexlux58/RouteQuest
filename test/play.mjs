import {closeTestBrowser} from './close-browser.js'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {missions} from '../missions.js'
import {fixes} from './solutions.js'

const url=process.argv.includes('--offline')?new URL('../RouteQuest.html',import.meta.url).href:'http://127.0.0.1:4173/'
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:1380,height:840},reducedMotion:'reduce'})
const errors=[]
const by=s=>page.locator(s)
const action=name=>by('[data-action="'+name+'"]').first().click()
const expect=async (s,value)=>assert.ok((await by(s).innerText()).includes(value),s+' expected '+value+' got '+await by(s).innerText())
page.on('pageerror',e=>errors.push(e.message))
page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
page.setDefaultTimeout(4500)
async function configure(m,values){
  for(const [key,value] of Object.entries(values)){
    const ctl=by('#ctl-'+key)
    const field=m.controls.find(d=>d.key===key)
    if(field.type==='select')await ctl.selectOption(String(value))
    if(field.type==='toggle'){
      if((await ctl.getAttribute('aria-checked'))!==String(value))await ctl.click()
      assert.equal(await ctl.getAttribute('aria-checked'),String(value))
    }
    if(field.type==='range'){
      await by('#num-'+key).fill(String(value))
      await by('#num-'+key).blur()
      assert.equal(await ctl.inputValue(),String(value))
    }
  }
}
async function chooseMission(n){
  await by('nav [data-action=missions]').click()
  await by('.mission[data-value="'+n+'"]').click()
  await expect('#title',missions[n].title)
}
async function checkPage(){
  assert.deepEqual(errors,[])
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)
  assert.ok(!overflow,'The main page should fit the viewport')
}
async function screenshot(name){
  return page.screenshot({path:'test-results/route-'+name+'.png',fullPage:true})
}
try {
  if(url.startsWith('file:'))await page.context().setOffline(true)
  await page.goto(url)
  await expect('#summary','Cost 20')
  await expect('#view','10.0.4.4/32')
  await action('speed')
  await action('sound')
  await action('hint')
  await expect('#modal','Add the two costs')
  await page.keyboard.press('Escape')
  await by('#map .metric').first().click()
  await by('[data-action=step][data-value="1"]').click()
  await expect('#summary','Cost 21')
  await action('outage')
  await expect('#summary','Cost 45')
  await by('.metric.off').first().click()
  await action('outage')
  await expect('#summary','Cost 21')
  await action('reset')
  await by('#map .island[data-value="2"]').click()
  await action('inspect')
  assert.equal(await by('#router-select').inputValue(),'2')
  await expect('#view','10.0.24.4')
  await action('alt')
  assert.equal(await by('tr.detail').count(),1)
  await by('td.last button').first().click()
  await expect('tr.note','10')
  await by('.direction [data-value="1"]').click()
  await expect('#view','10.0.1.1')
  await action('reset')
  await by('#send').click()
  await by('#feedback').waitFor()
  await expect('#feedback','Delivered')
  await action('trace')
  await expect('#view','Reply received')
  await expect('#xp','0 XP')
  await action('table')
  await by('#send').click()
  await by('#send').click()
  await action('trace')
  await expect('#view','Test stopped')
  await action('reset')
  console.log('PASS inspection, outage, reverse lookup, route details, hints, missed objective, trace, cancellation')
  for(const [n,m] of missions.entries()){
    await chooseMission(n)
    await by('nav [data-action=guide]').click()
    await expect('#modal',m.main)
    await page.keyboard.press('Escape')
    if(m.id!=='static'){
      await by('.direction button').last().click()
      await expect('#lesson','STEP 1 OF 3')
      await by('#lesson .primary').click()
      await expect('#lesson','STEP 2 OF 3')
      if(n===0||n===11)await screenshot(m.id+'-update')
      await by('#lesson .primary').click()
      await expect('#lesson','STEP 3 OF 3')
      await by('#lesson .primary').click()
    }
    if([5,8,9,11,13,14].includes(n))await screenshot(m.id)
    if([5,11,12,14].includes(n)){
      await by('#send').click()
      await by('#feedback').waitFor()
      await expect('#feedback','dropped')
      await action('trace')
      await expect('#view',n===5?'loop':n===14?'RPF':'dropped')
      await action('table')
    }
    await configure(m,fixes[m.id])
    await checkPage()
    await by('#send').click()
    await by('dialog.win').waitFor()
    await expect('#modal','Nice routing!')
    if(!n)await screenshot('win')
    await by('.quiz [data-value="'+m.quiz[2]+'"]').click()
    await expect('#modal','Exactly')
    await expect('#xp',String(125*(n+1))+' XP')
    await by('#modal [data-action=tracego]').click()
    await expect('#view',n>=13?'Stream received':'Reply received')
    await checkPage()
    console.log('PASS '+m.protocol+' · '+m.title)
  }
  await page.reload()
  await expect('#xp','1875 XP')
  await expect('#title',missions[14].title)
  await checkPage()
  await page.setViewportSize({width:390,height:844})
  for(const n of [0,3,5,8,9,11,12,13,14]){
    await chooseMission(n)
    await checkPage()
    if([9,11,13].includes(n))await screenshot(missions[n].id+'-phone')
    await configure(missions[n],fixes[missions[n].id])
    await checkPage()
  }
  await chooseMission(0)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await by('#ctl-a').focus()
  await page.keyboard.press('ArrowRight')
  await expect('#summary','Cost 21')
  await configure(missions[0],fixes.ospf)
  await by('#send').click()
  await by('.packet').first().waitFor()
  await by('dialog.win').waitFor()
  await expect('#xp','1875 XP')
  console.log('PASS progress persistence, replay scoring, mobile controls and layout')
  assert.deepEqual(errors,[])
} catch(e) {
  await screenshot('failure')
  console.error(errors)
  throw e
} finally {
  await closeTestBrowser(browser)
}
