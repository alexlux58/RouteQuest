// Pixel scenery is drawn at a low, integral resolution and enlarged without filtering.
function random(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296)
}
function brush(ctx) {
  const box = (x,y,w,h,color) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h))
  }
  const pixel = (x,y,c) => box(x,y,1,1,c)
  function oval(cx,cy,rx,ry,color) {
    for(let y=-ry; y<=ry; y++) {
      const width = Math.round(Math.sqrt(1-(y/(ry+.4))**2) * rx)
      box(cx-width,cy+y,width*2+1,1,color)
    }
  }
  function shade(x,y,h,colors) {
    const g = ctx.createLinearGradient(x,y,x,y+h)
    colors.forEach(([s,color])=>g.addColorStop(s,color))
    return g
  }
  function line(x,y,ex,ey,c,size=1) {
    const length = Math.max(1,Math.abs(ex-x),Math.abs(ey-y))
    for (let i=0;i<=length;i++) box(x+(ex-x)*i/length,y+(ey-y)*i/length,size,size,c)
  }
  return {box,pixel,oval,shade,line}
}

function pine(ctx, x, y, h, palette, seed) {
  const {box} = brush(ctx)
  const rand=random(seed*6)
  const [deep,light,top] = palette
  box(x-Math.floor(h/30),y-h,1+Math.floor(h/30)*2,h,deep)
  for(let n=0;n<4;n++) {
    const start = Math.round(y-h + n*h*.175)
    const length = Math.max(4,Math.round((.32+.027*n)*h))
    for(let i=0;i<length;i++) {
      const d = Math.floor((i/(length-1))**1.2 * length*(.37+.074*n))
      const w = d+Math.floor(rand()*length*.17)
      box(x-w,start+i,w+d+1,1,deep)
      if(light) {
        box(x-w,start+i,w+Math.floor(d*.2)+1,1,light)
        if(top && i<length*.8) box(x-w,start+i,Math.max(1,w/2),1,top)
      }
    }
  }
}

export function landscape(canvas, overlay, theme, multicast=false) {
  const ctx=canvas.getContext('2d')
  const w=canvas.width= Math.max(160,Math.round(canvas.offsetWidth/2))
  const h=canvas.height=Math.max(180,Math.round(canvas.offsetHeight/2))
  overlay.width=w
  overlay.height=h
  const {box,oval,pixel,shade,line}=brush(ctx)
  const rand=random(71+theme*193)
  const bg = [
    ['#111833','#262761','#514699','#ac76be','#f19aaf'],
    ['#111b36','#153964','#3c7096','#709ec0','#e9afa7'],
    ['#191331','#3b245e','#764396','#c0779b','#fbad85'],
  ][theme%3]
  box(0,0,w,h,shade(0,0,h,[[0,bg[0]],[.27,bg[1]],[.53,bg[2]],[.70,bg[3]],[.80,bg[4]],[1,bg[1]]]))
  // Stars and faraway strips of lit cloud.
  for(let i=0;i<w*.57;i++){
    const x=rand()*w,y=rand()**1.3*h*.67
    pixel(x,y,'rgba(218,232,255,'+(.14+rand()*.71)+')')
    if(i%19===5){box(x-1,y,3,1,'#e1d7ff80');box(x,y-1,1,3,'#e1d7ff80');pixel(x,y,'white')}
  }
  const mx=Math.round(w*(multicast?.585:.779)),my=Math.round(h*(multicast?.205:.156)),r=Math.round(Math.min(w*.048,h*.067))
  const glow=ctx.createRadialGradient(mx,my,0,mx,my,r*3)
  glow.addColorStop(0,'#e5ceff62')
  glow.addColorStop(1,'#a186ff00')
  box(mx-r*3,my-r*3,r*6,r*6,glow)
  for(let y=-r;y<=r;y++) for(let x=-r;x<=r;x++){
    if(x*x+y*y<=r*r && (x-r*.48)**2+(y+r*.35)**2>r*r*.86) pixel(mx+x,my+y,y<3?'#fff4d6':'#ffd8bd')
  }
  for(let i=0;i<21;i++) {
    const x=rand()*w,y=(.30+rand()*.41)*h, size=8+rand()*25
    const c= i%2===1?'#f3a9ee19':'#aca0ff18'
    const count=3+Math.floor(rand()*3)
    for(let j=0;j<count;j++) box(x+j*4,y-j*2,size*(count-j)*.5,2,c)
    box(x-9,y+4,size*.9,1,c)
    box(x+size*2,y+2,size,1,c)
  }
  for(let i=0;i<110;i++) box(rand()*w, h*(.59+rand()*.22),rand()*18+1,1,'#ffd6df20')
  // Spires and ridgelines recede into the haze in layers.
  function ridge(base,amplitude,period,colors,rough,treeHeight){
    let noise=0
    const seed=rand()*40
    const g=shade(0,h*(base-amplitude),h*amplitude*2.15,[[0,colors[0]],[1,colors[1]]])
    for(let x=0;x<w;x++) {
      noise=noise*.88+(rand()-.5)*rough
      const wave=Math.abs(Math.sin(x/period+seed))*1.05+.23*Math.sin(x/11+seed)+.13*Math.sin(x/5.5)
      const y=Math.floor(h*(base+amplitude*(wave-.72))+noise)
      box(x,y,1,h-y,g)
      if(treeHeight && rand()<.32) pine(ctx,x,y+2,Math.round((.24+.76*rand())*treeHeight),[g],x)
    }
  }
  ridge(.675,.125,44,['#63559e','#9971b5'],2,0)
  ridge(.743,.108,55,['#514588','#7861ab'],2.7,0)
  ridge(.812,.101,48,['#352f70','#69569b'],2.8,6)
  ridge(.867,.073,74,['#282859','#413a7c'],1.8,13)
  const haze=shade(0,h*.81,h*.2,[[0,'#7664b600'],[.5,'#9571cb50'],[1,'#7664b600']])
  box(0,h*.81,w,h*.2,haze)
  for(let layer=0;layer<3;layer++){
    const color=['#26265d','#171b47','#10152f'][layer]
    for(let x=0;x<w+8;x++){
      const side=Math.pow(Math.abs(x/w-.5)*2,3)
      const y=h*(.94+.064*layer-side*(.30-.03*layer)+.037*Math.sin(x*.04+layer*3))
      box(x,y,1,h+30-y,color)
      if(rand()<.13) pine(ctx,x,y+3,Math.round((.08+.17*side)*h*(.24+rand()*.82)),[color],2*x+layer)
    }
  }
  pine(ctx,6,h*.9,Math.round(h*.428),['#111533'],11)
  pine(ctx,w-8,h*.928,Math.round(h*.38),['#10142f'],82)
  const shadow=shade(0,h*.82,h*.18,[[0,'#0c0e2300'],[1,'#070b21ce']])
  box(0,h*.82,w,h*.18,shadow)
  for(let i=0;i<12;i++){
    const x=rand()*w,y=rand()*h*.5
    if (i%6===0) line(x,y,x+10,y-4,'#c0dcfa36')
  }
}

export function twinkle(c, time) {
  const {width:w,height:h}=c,ctx=c.getContext('2d')
  const {box,pixel}=brush(ctx),rand=random(783)
  ctx.clearRect(0,0,w,h)
  for(let i=0;i<w/8;i++){
    const x=rand()*w,y=rand()*.67*h,glint=Math.cos(time*.002+rand()*56)
    if(glint<.15)continue
    ctx.globalAlpha=glint*.8
    pixel(x,y,'#fff')
    if(glint>.92 && i%3===0) {
      box(x-1,y,3,1,'#f2ebfc89')
      box(x,y-1,1,3,'#f2ebfc89')
    }
  }
  const t=(time%12500)/800
  if (t<1) {
    for(let i=0;i<23;i++) {
      ctx.globalAlpha=(1-i/23)*Math.sin(t*Math.PI)
      pixel(w*(.37-t*.18)+i,h*(.07+t*.22)-i*.55,'#fff5d9')
    }
  }
  ctx.globalAlpha=1
}

const colors={
  start:['#0e595f','#077a75','#08aa94','#33e7b3','#9bffe3'],
  end:['#9a4124','#bd6426','#ed922a','#ffc847','#fff1a5'],
  hub:['#2e3b98','#4952cc','#6271f4','#90a5ff','#c3e2ff'],
  user:['#61348f','#8842c1','#ad63f6','#db95fc','#ffe1ff']
}
export function island(c, id, role, active, isFlag=false, device='router') {
  c.width=108
  c.height=86
  const ctx=c.getContext('2d')
  const {box,oval,line,pixel}=brush(ctx),rand=random(314*id)
  const pal=colors[role]||colors.hub
  const edge='#101634',r=role==='hub'?43:48
  // Underside of the floating island, built out of varied columns of basalt.
  for(let x=-r+2;x<r-2;x+=3){
    const fall=Math.sqrt(1-(x/r)**2)
    const top=41+Math.round(fall*10)
    const length=Math.round((rand()*11+18)*fall**1.7)
    const rock=['#282557','#34306c','#242151','#292655','#3f3971'][Math.floor(rand()*5)]
    box(54+x,top-11,4,length+9,edge)
    box(54+x,top-7,3,length+2,rock)
    box(54+x,top+3,1,length-8,'#4d4078')
    if (rand()<.28) box(55+x,top+6,1,rand()*9+1,'#8070bc')
    if (rand()<.2) pixel(54+x,top+length+1,'#43427c')
  }
  oval(54,43,r,13,edge)
  oval(54,42,r-1,12,'#3a3867')
  oval(54,40,r,12,'#17656a')
  oval(54,39,r,11,'#44b59b')
  oval(54,38,r-1,11,'#208e80')
  oval(54,38,r-5,10,'#328e83')
  for(let i=0;i<79;i++) {
    const a=rand()*Math.PI*2
    const x=Math.round(54+Math.cos(a)*(r-rand()*8)),y=Math.round(39+Math.sin(a)*11)
    const col=['#54b798','#74d996','#3eaa82','#24596a'][i%4]
    box(x,y,2+rand()*4,1+rand()*2,col)
    if(i%5===1&&y>40) {
      const len=5+Math.floor(rand()*9)
      box(x,y,2,len,'#135363')
      box(x,y,1,len-2,'#32b090')
      pixel(x+1,y+len,'#7ee69b')
      box(x-1,y+4,3,2,'#27a376')
    }
  }
  for(let i=0;i<7;i++){
    const sign=i%2===0?1:-1,x=54+sign*(23+Math.round(rand()*(r-27)))
    const y=32+Math.floor(rand()*6)
    const h=Math.round((11+rand()*16)*(sign===(role==='end'?1:-1)&&role!=='hub'?.62:1))
    pine(ctx,x,y,h,['#102a50','#10646c','#3aac8b'],id*12+i)
    box(x-2,y,5,1,'#174059')
  }
  for(let i=0;i<30;i++) {
    const x=54+(i%2?1:-1)*(26+rand()*(r-29)),y=39+rand()*6
    box(x,y,1,1+Math.floor(rand()*2),['#74d886','#fde8a2','#2c7372','#abe671','#7ae6b4'][i%5])
  }
  oval(54,40,28,6,'#133047')
  if(active) {
    oval(54,39,30,7,pal[3])
    oval(54,38,29,7,'#17384c')
  }
  if(role==='start'||role==='end'||isFlag){
    const x=role==='start'?22:86,side=role==='start'?-1:1
    box(x-1,6,3,33,edge)
    box(x,5,1,32,'#f5d19e')
    box(x-1,4,3,3,'#ffe9a6')
    for(let i=1;i<=15;i++){
      const s=Math.round(Math.sin(i*.36)*1.3)
      box(x+i*side,7+s,1,10,edge)
      box(x+i*side,8+s,1,8,pal[3])
      if(i>7)box(x+i*side,14+s,1,2,pal[2])
    }
    if(role==='end'){
      box(x+6,10,2,5,'#fff9d2')
      box(x+5,12,4,2,'#fff9d2')
    }
  }
  if(device!=='router'){
    terminal(ctx,device,pal,edge)
    return
  }
  // Cylindrical router, front bezel, four directional arrows.
  oval(54,35,24,8,edge)
  box(30,21,49,15,edge)
  oval(54,33,22,8,pal[0])
  box(32,21,45,13,pal[0])
  box(34,21,7,14,pal[1])
  box(38,21,3,15,pal[2])
  box(44,24,25,12,pal[1])
  oval(54,31,22,7,edge)
  oval(54,29,22,7,pal[1])
  oval(54,28,22,7,pal[0])
  for(let i=0;i<3;i++)box(42+i*4,36,2,2,i===0?'#fffced':'#5bfcc7')
  for(let i=0;i<3;i++)box(60+i*3,34-i*.45,2,3,edge)
  oval(54,22,24,10,edge)
  oval(54,22,22,9,pal[4])
  oval(54,21,22,8,pal[2])
  oval(54,20,20,7,pal[3])
  oval(54,21,20,6,pal[2])
  for(let sign of [-1,1]){
    const col='#ffffff'
    box(52,sign===1?22:17,5,3,col)
    box(sign===1?60:40,20,9,3,col)
    for(let j=0;j<4;j++){
      box(54-2*j,21+(7-j)*sign,4*j+1,1,col)
      box(sign===1?66:35+2*j,21+j,8-2*j,1,col)
      box(sign===1?66:35+2*j,21-j,8-2*j,1,col)
    }
  }
}

export function pilot(c){
  const ctx=c.getContext('2d')
  const {box,oval}=brush(ctx)
  box(0,0,32,32,'#4f47a2')
  oval(11,6,15,13,'#7069d6')
  box(3,11,26,13,'#142044')
  box(7,8,18,19,'#142044')
  box(15,4,2,6,'#1b2550')
  box(14,3,4,4,'#ffd369')
  box(5,12,22,11,'#c4cfff')
  box(8,10,16,16,'#e1edff')
  box(7,13,18,10,'#0f2341')
  box(9,12,14,12,'#11213e')
  box(2,15,4,6,'#6df8d2')
  box(26,15,4,6,'#6df8d2')
  for(let x of [11,19])box(x,15,3,5,'#69ffd1')
  box(14,21,4,1,'#adffe4')
  box(9,26,14,6,'#202a52')
  box(11,27,10,5,'#ced7ff')
  box(14,29,4,3,'#1ca8a5')
}

// Devices in the protocol labs share the campaign's floating islands.
function terminal(ctx,kind,p,edge){
  const {box,oval,line}=brush(ctx)
  const face=(x,y,w,h,ink)=>{
    box(x-2,y-2,w+4,h+4,edge)
    box(x,y,w,h,ink);box(x,y,w,2,p[4]);box(x,y+2,2,h-2,p[3]);box(x+w-3,y+2,3,h-2,p[0])
  }
  if(kind==='pc'){
    face(44,34,20,6,p[1]);face(34,8,40,25,p[2])
    box(37,11,34,19,edge);box(39,12,30,16,'#113650')
    line(43,15,47,19,p[4],2);line(47,19,43,23,p[4],2);box(51,22,8,2,p[3])
    box(35,40,38,5,edge);box(37,39,34,4,p[4])
    for(let x=39;x<70;x+=4)box(x,40,3,2,p[1])
    return
  }
  if(kind==='switch'){
    for(let j=0;j<9;j++)box(24+j,23-j,52,2,p[j===8?4:2])
    face(24,22,52,15,p[1])
    for(let i=0;i<6;i++){
      box(28+i*7,28,5,6,edge);box(28+i*7,26,4,1,i%2?'#ffdf7d':'#74ffb7')
    }
    box(66,28,7,5,edge);box(67,29,5,2,p[4])
    return
  }
  if(kind==='secure'){
    face(43,7,22,18,p[3]);box(48,11,12,14,edge)
    face(36,19,36,20,p[2]);box(40,23,28,13,p[3])
    oval(54,27,3,3,edge);box(52,29,5,5,edge)
    return
  }
  for(let i=0;i<3;i++){
    const y=10+i*11
    face(35,y,38,9,p[1])
    box(38,y+2,31,6,p[0])
    box(40,y+3,15,3,edge);box(59,y+4,3,2,'#ffd176');box(64,y+3,3,3,'#69ffc9')
  }
  if(kind==='root'){
    for(let j=0;j<12;j++)box(42,1+j,24,1,'#f69325')
    for(const x of [42,52,62])for(let i=0;i<6;i++)box(x+1-i,1+i,2+i*2,2,'#ffe576')
    box(41,8,26,3,'#fff1a7');box(52,6,4,4,'#fd767e')
  }
  if(kind==='resolver'){
    oval(68,20,12,12,edge);oval(68,20,10,10,p[4]);oval(68,20,8,8,'#236496')
    line(74,26,81,33,edge,6);line(75,27,81,33,p[3],3)
    line(63,18,66,15,'#a5fafa',3)
  }
}
