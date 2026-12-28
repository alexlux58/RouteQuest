// Protocol labs are deterministic event simulations. Each record owns its
// forwarding state, fields, visible links and annotations at that instant.
// All examples use private or documentation-only names and addresses.
const clientIP='10.10.10.42', gateway='10.10.10.1', dnsIP='192.0.2.53', serverIP='192.0.2.10'
const bootName='boot.example.net',bootIP='198.51.100.80'
const macA='02:00:00:00:00:0a',macB='02:00:00:00:00:0b'
const host=['pc','Client','pc',12,50,'The client starts the transaction. Only messages that reach this device can change its local configuration.']
const zoneNodes=[
  host,['dns','Resolver','resolver',41,50,'Recursive resolver · 192.0.2.53. Checks its cache, follows referrals and returns the final answer.'],
  ['root','Root (.)','root',72,20,'The root serves the top of the DNS hierarchy. Root hints give the resolver an initial address to contact.'],
  ['net','.net servers','server',86,50,'The .net top-level domain knows which name servers handle example.net.'],
  ['auth','Authoritative','server',72,80,'The server for example.net publishes records from the zone. It can also prove absence with a negative response.']
]
const zoneLinks=[['pc','dns'],['dns','root'],['dns','net'],['dns','auth']]
const pair=(a,b)=>[a,b].sort().join('-')
function recorder(nodes,links){
  const state=new Map(),events=[],labels={},wires={}
  const set=(key,owner,value,note)=>state.set(owner+'|'+key,[owner,key,String(value),note])
  const tag=(id,text)=>{labels[id]=text}
  const wire=(a,b,label,style='')=>{wires[pair(a,b)]={label,style}}
  function emit(from,to,title,why,fields={},kind='out',paths){
    const tracks=paths||(from===to?[]:[[from,to]])
    events.push({from,to,title,why,fields,kind,tracks,rows:[...state.values()],labels:{...labels},wires:{...wires}})
  }
  function fail(at,title,why,fields={}){tag(at,'Stopped');emit(at,at,title,why,fields,'bad');return false}
  function done(at,title,why,fields={}){emit(at,at,title,why,fields,'ok');return true}
  return {nodes,links,events,set,tag,wire,emit,fail,done}
}

function dnsRun(s,c){
  const {emit,set,tag,done,fail}=s
  const alias=c.query==='alias',nx=c.query==='missing',empty=c.query==='TXT'
  const name=alias?'start.example.net':nx?'lost.example.net':bootName
  const type=nx||alias?'A':c.query
  const addr=type==='AAAA'?'2001:db8::80':bootIP
  const cache=new Map()
  let now=0,serial=1000
  const nextID=()=>String(++serial)
  const remember=(key,value,ttl)=>{
    cache.set(key,{value,expires:now+ttl})
    set(key,'Cache',value,ttl+' s remaining')
  }
  const hit=key=>cache.get(key)?.expires>now
  const record=nx?name+' · NXDOMAIN':name+' · '+(alias?'CNAME':type)
  set('Root hints','Resolver','192.0.2.1','Simulated root, always available as a starting address')
  tag('pc',type+' query')
  function lookup(){
    const tx=nextID()
    set('Clock','Resolver',`+${now} s`,'Cache lifetime is measured from receipt')
    set('Question','Client',name+' · '+type,'Waiting for the recursive resolver')
    emit('pc','dns',now?'Ask the same question again':'Ask for a complete answer',
      `The stub resolver on the client asks ${dnsIP} for ${name}. Recursion desired (RD) tells this resolver to find a final result.`,
      {'Question':name+'. IN '+type,'Transport':`${clientIP}:53001 → ${dnsIP}:53 · UDP`,'ID':tx,'Flags':'RD = 1'})
    function unavailable(at,text){
      tag(at,'Timeout')
      emit('dns','dns','No usable upstream reply',text,{'Resolver action':'Retries exhausted in this model'},'control')
      set('Question','Client','SERVFAIL','Resolution failed, existence is unknown')
      emit('dns','pc','Return a server failure','The client receives a temporary failure. This response does not establish that the name is missing.',{ID:tx,RCODE:'SERVFAIL',Flags:'QR RD RA'},'in')
      return fail('pc','No answer available','Inspect the last upstream query and transport. No negative answer from the zone was received.')
    }
    const cached=hit(record)&&(!alias||hit(bootName+' · A'))
    if(cached){
      tag('dns','Cache hit')
      emit('dns','dns','Reuse cached data','The name and requested type are covered by a live cache entry. The resolver sends no upstream queries.',{Record:record,'TTL left':(cache.get(record).expires-now)+' s'},'control')
    }else{
      tag('dns','Cache miss')
      const partial=hit('example.net NS')?'Start at the zone’s authoritative server.':hit('net NS')?'Start with the cached .net delegation.':'Start from a root address in the hints file.'
      emit('dns','dns','Find the closest cached delegation',`The resolver has no complete, fresh answer. ${partial}`,{'Question':name,'Time':`+${now} s`,'Recursion':'Resolver acts for the client'},'control')
      function refer(id,zone,child,ns,ip){
        const qid=nextID()
        const question=c.minimize==='yes'?child+'. IN NS':name+'. IN '+type
        emit('dns',id,`Ask ${zone} for direction`,c.minimize==='yes'?'Query name minimization sends only the next part of the name. This iterative query asks for name servers (NS).':'This resolver sends the entire question, with recursion disabled. It follows the referral itself.',{ID:qid,'Question':question,Flags:'RD = 0',Transport:'UDP → 53'})
        if(id==='root'&&c.transport==='root')return unavailable(id,'Every simulated root address timed out. A cached delegation could have skipped this dependency.')
        remember(child+' NS',ns,child==='net'?900:300)
        remember(ns+' A',ip,child==='net'?900:300)
        tag(id,'Referral')
        emit(id,'dns',`Follow the ${child} delegation`,`The reply names ${ns}. Its address is included as glue, so the resolver can contact the child without having to resolve a name inside that child first.`,{ID:qid,'Answer':'Empty','Authority':`${child}. NS ${ns}.`,'Additional':`${ns}. A ${ip}`,'Flags':'QR · NOERROR'},'in')
        return true
      }
      if(!hit('example.net NS')){
        if(!hit('net NS')&&!refer('root','the root','net','a.nic.net','192.0.2.2'))return false
        if(!refer('net','.net','example.net','ns1.example.net','192.0.2.3'))return false
      }
      let qid=nextID()
      const question=name+'. IN '+type
      emit('dns','auth','Query the zone owner','The resolver now knows where to send the complete question. The authoritative server can answer from its own zone.',{ID:qid,'Question':question,Destination:'192.0.2.3:53 · UDP',Flags:'RD = 0'})
      const truncated=['tcp','blocked'].includes(c.transport)
      if(truncated){
        emit('auth','dns','The UDP reply was truncated','The zone response exceeds this simulated UDP budget. The truncated (TC) flag prompts a retry over a stream.',{ID:qid,Flags:'QR AA TC','TC':'1 · retry over TCP'},'in')
        qid=nextID()
        emit('dns','auth','Retry over TCP','The resolver opens a Transmission Control Protocol (TCP) connection to port 53 for the same question. This dependency is separate from UDP.',{Question:question,Destination:'192.0.2.3:53 · TCP','Outcome':c.transport==='blocked'?'No connection':'Connected · ID '+qid})
        if(c.transport==='blocked')return unavailable('auth','The UDP exchange succeeded but TCP port 53 is unavailable. A full response never arrived.')
      }
      if(nx||empty){
        const answer=nx?'NXDOMAIN':'NOERROR / NODATA'
        remember(record,answer,Math.min(90,60))
        tag('auth',nx?'No name':'No type')
        emit('auth','dns',nx?'The name does not exist':'The name has no TXT record',`${nx?'NXDOMAIN covers the name across types.':'NOERROR with an empty answer here means only this type is absent.'} The start of authority (SOA) record sets a negative cache lifetime of min(90, 60) = 60 seconds.`,{ID:qid,Flags:'QR AA',RCODE:nx?'NXDOMAIN':'NOERROR',Answer:'Empty',Authority:'example.net SOA · TTL 90 · MINIMUM 60'},'in')
      }else{
        if(alias)remember(record,bootName,60)
        remember(bootName+' · '+type,addr,120)
        tag('auth','Answer')
        emit('auth','dns',alias?'Follow the canonical name':'Read the authoritative record',alias?'The alias points to a canonical name (CNAME). This server supplies both records because it owns both names. Cache their lifetimes separately.':`Authoritative answer (AA) is set. The ${type} record maps the owner name to an IPv${type==='A'?4:6} address for 120 seconds.`,{ID:qid,Flags:'QR AA',Answer:(alias?name+' CNAME '+bootName+' · 60 s, ':'')+bootName+' '+type+' '+addr+' · 120 s',Transport:truncated?'TCP':'UDP'},'in')
      }
    }
    const value=nx?'NXDOMAIN':empty?'NODATA':addr
    const ttl=cache.get(record).expires-now
    set('Question','Client',value,cached?'Answered from cache':'Answered after iteration')
    tag('pc',nx||empty?'Negative':'Answered')
    emit('dns','pc','Return the result to the client','The resolver matches the client’s original ID. Recursion available (RA) is set. The reply uses the remaining time to live (TTL) and does not claim authority.',{ID:tx,Flags:'QR RD RA · AA = 0',RCODE:nx?'NXDOMAIN':'NOERROR',Result:(alias?`CNAME ${bootName} · ${ttl} s, `:'')+value,'TTL':(alias?cache.get(bootName+' · A').expires-now:ttl)+' s',Transport:'UDP 53 → 53001'},'in')
    return true
  }
  if(!lookup())return false
  if(+c.repeat){
    now=+c.repeat
    for(const [key,item] of cache)set(key,'Cache',item.value,hit(key)?(item.expires-now)+' s remaining':'Expired · ignored')
    set('Clock','Resolver','+'+now+' s','Only simulated time advances')
    tag('pc','Repeat');tag('dns','Check TTL')
    for(const k of ['auth','root','net'])tag(k,'')
    emit('dns','dns',`Advance ${now} seconds`,'Predict which server the resolver needs next. An answer and its parent delegations may expire at different times.',{'Time elapsed':now+' s'},'control')
    if(!lookup())return false
  }
  return done('pc',nx||empty?'Negative answer received':'Lookup complete',nx||empty?'The resolver successfully learned an absence. Compare this result to a timeout.':'The application has an address. Connecting to that address is a separate transaction.',{Name:name,Type:type,Result:nx?'NXDOMAIN':empty?'NODATA':addr,'Upstream requests':s.events.filter(f=>f.from==='dns'&&['root','net','auth'].includes(f.to)).length})
}

function serviceMap(topic,c){
  const boot=topic!=='dhcp',edge=topic==='finale',local=c.path==='local'
  const relay=['gw',boot?'Gateway':'Relay','router',edge?48:boot?37:50,50,'The gateway owns 10.10.10.1/24. Its DHCP relay can carry local broadcasts to a remote server. Ordinary unicast uses routing.']
  const server=['srv','DHCP server','server',boot?81:local?80:86,boot?19:50,'The server selects an address pool, offers a lease, and returns client configuration options.']
  const box=[...host]
  if(boot){box[1]='New device';box[2]='switch';box[3]=edge?10:12;box[5]='An unconfigured network device needs addressing, a bootstrap location and valid onboarding data.'}
  const nodes=local?[box,server]:[box,relay,server]
  const links=local?[['pc','srv']]:edge?[['pc','sw'],['sw','gw'],['gw','srv']]:[['pc','gw'],['gw','srv']]
  if(edge)nodes.push(['sw','Access','switch',28,50,'The switch classifies untagged ingress, then checks whether the trunk can carry that VLAN.'])
  if(boot){
    nodes.push(['dns','DNS','resolver',87,50,'The resolver from the DNS lab supplies the bootstrap server address.'],
      ['boot','Bootstrap','secure',81,81,'A trusted HTTPS service offers onboarding data. The legacy example uses a separate TFTP transfer.'])
    links.push(['gw','dns'],['gw','boot'])
  }
  return recorder(nodes,links)
}
const bootOptions={
  secure:{143:'https://boot.example.net:443'},
  legacy:{66:bootName,67:'branch.cfg'},
  address:{150:bootIP,67:'branch.cfg'},
  vendor:{43:'Lab profile · https://boot.example.net/site'}
}
function serviceRun(s,c,topic){
  const {set,tag,wire,emit,fail,done}=s
  const boot=topic!=='dhcp',edge=topic==='finale',local=c.path==='local',has82=c.path==='relay82'
  const here=local?'srv':'gw',ip=local?'10.10.10.5':serverIP
  const broadcast=edge?['pc','sw','gw']:['pc',here]
  const through=id=>local?['pc',id]:[...broadcast,id]
  const lease=+c.lease||3600,t1=lease/2,t2=lease*7/8
  const vendor=c.client==='vendor'?'RQ-Switch':'RQ-Device'
  const options=boot&&!(c.policy==='vendor'&&vendor!=='RQ-Switch')?bootOptions[c.policy]||{}:{}
  const want=[1,3,6,51,58,59,...Object.keys(bootOptions[c.client]||{})]
  const fields={'xid':'0xC001','chaddr':macA}
  const config={1:'255.255.255.0',3:gateway,...(c.dns==='off'?{}:{6:dnsIP}),51:lease+' s',58:t1+' s',59:t2+' s',...options}
  const op82=has82?{'82 · relay info':'Circuit ID access/10 + Remote ID GW1'}:{}
  const requestUDP='0.0.0.0:68 → 255.255.255.255:67'
  const responseUDP=`${ip}:67 → 255.255.255.255:68`
  const relayUDP=`${gateway}:67 → ${ip}:67`
  function exchange(message,code,inbound,extra={}){
    const common={...fields,'53 · type':code+' · '+message,...extra}
    const data={...common,giaddr:local?'0.0.0.0':gateway,...op82}
    if(!inbound){
      const first=message==='DISCOVER'
      const text=first?'The client has no address. It broadcasts to UDP port 67 with a transaction ID, client identity and a parameter request list (55).':'The client broadcasts its choice. Option 50 names the requested address. Option 54 identifies the selected server so other servers can withdraw their offers.'
      const clientFields={...common,UDP:requestUDP,giaddr:'0.0.0.0',ciaddr:'0.0.0.0',Flags:'Broadcast = 1'}
      if(edge){
        const allowed=c.trunk==='yes'
        tag('sw','VLAN 10')
        set('Client MAC','Access',macA,'Access port · VLAN 10')
        emit('pc','sw','DHCP'+message+' on the access port',text,{...clientFields,'Ethernet':'Untagged → classified in VLAN 10'})
        if(!allowed){
          wire('sw','gw','Filtered','down')
          return fail('sw','The broadcast stops at the trunk','VLAN 10 is missing from the allowed list. The relay never sees the discovery. Compare ingress and trunk membership before changing DHCP.',{'Ingress VLAN':10,'Allowed':'20 only'})
        }
        wire('sw','gw','VID 10')
        emit('sw','gw','Carry VLAN 10 over the trunk','The switch adds a VLAN tag to the broadcast. The gateway receives it on the matching logical interface.',{'802.1Q':'VID 10','53 · type':code+' · '+message,'UDP':requestUDP})
      }else emit('pc',here,'DHCP'+message,text,clientFields)
      if(!local){
        if(c.path==='off')return fail('gw','No DHCP relay on this subnet','The broadcast arrived on VLAN 10. It cannot reach a server across a router without a configured relay.',{giaddr:'Unset','Forwarded requests':0})
        tag('gw','Relay active')
        set('giaddr','Relay',gateway,'Identifies the receiving subnet at the server')
        if(has82)set('Option 82','Relay','access/10 · GW1','Added on the server side only')
        emit('gw','srv','Relay the '+message,'The relay sets the gateway address field (giaddr) to identify the client subnet. '+(has82?'Option 82 adds circuit and relay identity for server policy.':'This relay sends no circuit metadata.'),{...data,UDP:relayUDP,hops:1},'control')
      }
    }else{
      const offer=message==='OFFER',nak=message==='NAK'
      const text=offer?'The offer reserves a candidate address. The client cannot use it yet.':nak?'The server rejects this address. The client must stop using it and return to initialization.':'The acknowledgment grants the lease. Options supply the mask, router, resolver and lease timers.'
      if(!local){
        emit('srv','gw','DHCP'+message+' to the relay',text+' The server routes the response to giaddr.',{...data,UDP:`${ip}:67 → ${gateway}:67`},'in')
        if(has82)set('Option 82','Relay','Echo received','Stripped before client delivery')
      }
      emit(here,'pc','DHCP'+message+(local?'':' to the client'),local?text:'The relay broadcasts on the client segment because this client set the broadcast flag. '+(has82?'It removes option 82 first. ':'')+text,{...common,giaddr:local?'0.0.0.0':gateway,UDP:responseUDP},'in',[[...broadcast].reverse()])
    }
    return true
  }
  function client(state,why){
    tag('pc',state)
    set('State','Client',state,why)
  }
  client('SELECTING','Waiting for offers')
  if(!exchange('DISCOVER',1,false,{55:want.join(', '),60:vendor,61:'Ethernet · '+macA}))return false
  if(c.pool==='none')return fail('srv','No matching subnet','The server has no scope for this client network. Check giaddr and the scope network.',{Subnet:'10.10.10.0/24',giaddr:local?'Local segment':gateway})
  if(c.pool==='strict'&&!has82)return fail('srv','Circuit identity required','The address pool requires option 82. The request arrived without the circuit identity required by this lab’s policy.',{'82 · relay info':'Absent'})
  if(c.pool==='empty')return fail('srv','The pool is exhausted','The server identified the right subnet but has no available addresses. No offer is sent.',{Subnet:'10.10.10.0/24',Available:0})
  set('Binding','Server',clientIP,'Offered · waiting for selection')
  tag('srv','Offered')
  const offerData={yiaddr:clientIP,54:ip,...config}
  exchange('OFFER',2,true,offerData)
  client('REQUESTING','Selected the offer')
  if(!exchange('REQUEST',3,false,{50:clientIP,54:ip,55:want.join(', '),60:vendor,61:'Ethernet · '+macA}))return false
  if(c.renew==='nak'){
    set('Binding','Server','Rejected','The offered address is no longer valid')
    exchange('NAK',6,true,{54:ip,yiaddr:'0.0.0.0'})
    client('INIT','Restart discovery')
    return fail('pc','The server rejected the request','No address was installed. Begin discovery again on the correct subnet.',{Response:'DHCPNAK'})
  }
  tag('srv','Bound')
  set('Binding','Server',clientIP,lease+' s · allocated to '+macA)
  exchange('ACK',5,true,offerData)
  client('BOUND','Address conflict check assumed successful')
  set('Address','Client',clientIP+'/24','Lease duration '+lease+' s')
  set('Default route','Client',gateway,'Option 3 · next hop for other networks')
  set('Resolver','Client',config[6]||'Missing','Option 6 · DNS server list')
  set('Lease clock','Client',`T1 ${t1} s · T2 ${t2} s`,'Options 58 and 59 · relative to lease start')
  emit('pc','pc','Install the lease','The client can use its address after the conflict check. A lease alone does not test DNS, a remote path or a bootstrap server.',config,'control')
  if(boot)return provision(s,c,through,options,vendor)
  if(['t1','t2','expire'].includes(c.renew)){
    client('RENEWING','T1 · contact the original server')
    const active={ciaddr:clientIP,'53 · type':'3 · REQUEST','61 · client':'Ethernet · '+macA,'50 and 54':'Absent','Flags':'Broadcast bit clear'}
    emit('pc','srv',`T1 · ${t1} seconds`,'Halfway through the lease the client unicasts a renewal to the original server. It sets ciaddr to its current address. The gateway routes this packet normally.',{...active,xid:'0xC002',UDP:`${clientIP}:68 → ${ip}:67`},'out',[through('srv')])
    if(c.renew!=='t1'){
      client('REBINDING','T2 · any appropriate server may answer')
      tag('srv','No T1 ACK')
      emit('pc',here,`T2 · ${t2} seconds`,'No renewal arrived by 87.5% of the lease. The client broadcasts a rebinding request while its current address is still valid.',{...active,xid:'0xC003',UDP:`${clientIP}:68 → 255.255.255.255:67`},'out',[broadcast])
      if(!local)emit('gw','srv','Relay the rebinding request','The server can identify the subnet from giaddr and the lease from ciaddr and the client identifier.',{...active,xid:'0xC003',giaddr:gateway,...op82,UDP:relayUDP},'control')
    }
    if(c.renew==='expire'){
      client('INIT','Lease expired · restart discovery')
      for(const key of ['Address','Default route','Resolver','Lease clock'])set(key,'Client','Removed','Lease expired')
      set('Binding','Server','Expired','Address eligible for reuse')
      return fail('pc',`Lease expired at ${lease} seconds`,'No valid acknowledgment arrived before expiry. The client must stop using the address.',{Address:'0.0.0.0',Action:'Restart discovery'})
    }
    const rebind=c.renew==='t2'
    if(rebind&&!local)emit('srv','gw','DHCPACK to giaddr','This server can extend the binding. It sends the acknowledgment to the relay.',{xid:'0xC003',yiaddr:clientIP,giaddr:gateway,53:5,54:ip,...op82},'in')
    client('BOUND','Lease clock restarted')
    tag('srv','Renewed')
    emit(rebind?here:'srv','pc','DHCPACK renews the lease','This client already has an address and can accept a unicast acknowledgment. Both renewal timers restart.',{xid:rebind?'0xC003':'0xC002',53:5,54:ip,yiaddr:clientIP,UDP:`${ip}:67 → ${clientIP}:68`,...config},'in',[[...(rebind?broadcast:through('srv'))].reverse()])
  }
  return done('pc','Lease active',config[6]?'The host has an address, default router and recursive resolver. Check option 51 for the lease duration.':'The host has a valid address but lacks DHCP-provided name resolution.',{Address:clientIP,'Lease':lease+' s'})
}

function provision(s,c,through,options,vendor){
  const {set,emit,fail,tag,done}=s
  const wanted=Object.keys(bootOptions[c.client]),legacy=['legacy','address'].includes(c.client)
  const instruction=options[143]||options[43]||[options[150]||options[66],options[67]].filter(Boolean).join('/')||'No location'
  set('Boot hints','Client',instruction,'Received in DHCPACK')
  emit('pc','pc','Interpret the boot options',`This client profile understands option ${wanted.join(' + ')}. Option 55 requests parameters. The server decides which ones it supplies. Option 60 can select a vendor policy.`,{55:wanted.join(', '),60:vendor,...options},'control')
  if(wanted.some(k=>!options[k]))return fail('pc','No compatible boot instructions',`The device has an address. Its boot agent needs ${wanted.join(' and ')} and cannot use the supplied policy. Check the request list, vendor class and ACK.`,{Requested:wanted.join(' + '),Received:Object.keys(options).join(' + ')||'No boot options'})
  if(!options[150]&&c.dns==='off')return fail('pc','A hostname needs a resolver','The ACK supplied a hostname but no DNS server in option 6. This unconfigured client has no alternate resolver.',{Name:bootName,'Option 6':'Absent'})
  const outward=through('boot').slice(0,-1)
  emit('pc','gw','Find the gateway hardware address','The off-subnet service needs a next hop. Address Resolution Protocol (ARP) resolves the local gateway’s link-layer address.',{'ARP request':`Who has ${gateway}?`,'Destination':'ff:ff:ff:ff:ff:ff'},'out',[outward])
  set('ARP','Client',gateway+' → '+macB,'Off-subnet traffic uses the gateway MAC')
  emit('gw','pc','Cache the ARP reply','Traffic for a remote service uses the gateway’s Ethernet address and the service’s IP address.',{'ARP reply':gateway+' is at '+macB},'in',[[...outward].reverse()])
  if(!options[150]){
    emit('pc','dns','Resolve the bootstrap name','The client asks the resolver learned through option 6. Open the DNS lab to see the recursive exchange inside this step.',{Question:bootName+'. IN A',Flags:'RD',Destination:dnsIP+':53'},'out',[through('dns')])
    if(c.dns==='bad'){
      emit('dns','pc','Name not found','The resolver supplied a negative answer. No connection to the bootstrap server has started.',{RCODE:'NXDOMAIN'},'in',[[...through('dns')].reverse()])
      return fail('pc','No bootstrap address','Check the supplied hostname and the zone record. The lease is still valid.')
    }
    set('Bootstrap IP','Client',bootIP,'A record for '+bootName)
    tag('dns','Resolved')
    emit('dns','pc','The resolver returns an address','The reply completes name resolution. The device must still verify the bootstrap source and content.',{Answer:bootName+' A '+bootIP,TTL:'120 s'},'in',[[...through('dns')].reverse()])
  }else set('Bootstrap IP','Client',bootIP,'Option 150 already provides an IPv4 address')
  const service=legacy?'TFTP':'HTTPS'
  emit('pc','boot',legacy?'Request the boot file':'Connect to the bootstrap service',legacy?'Trivial File Transfer Protocol (TFTP) uses UDP 69 for the initial read request. It provides no built-in authentication or encryption. This example requires separate signed data.':'A DHCP-supplied location is a hint. This profile uses a trusted HTTPS bootstrap service and requires device authorization and verified content.',legacy?{RRQ:options[67],UDP:bootIP+':69',Mode:'octet'}:{Server:bootName,TCP:bootIP+':443',Protocol:'TLS over TCP'},'out',[through('boot')])
  if(!legacy&&c.trust==='server'){
    emit('boot','pc','Server identity cannot be verified','The presented identity does not meet this device’s installed trust policy.',{'TLS identity':'Unverified'},'in',[[...through('boot')].reverse()])
    return fail('pc','Onboarding stopped safely','The trusted-server profile requires a valid identity. Check the server name, trust anchors and clock before trying again.')
  }
  if(!legacy){
    emit('boot','pc','Verify the server identity','The client checks the server identity against its configured trust anchor. This example assumes the device identity is authorized.',{'TLS':'Authenticated session','Device':'Authorized'},'in',[[...through('boot')].reverse()])
    emit('pc','boot','Request onboarding data','The device requests its assigned bootstrap data over the verified channel. Application details are visible here at the endpoint.',{Service:c.client==='secure'?'SZTP bootstrap RPC':'Example vendor API',Visibility:'Encrypted on the network'},'out',[through('boot')])
  }
  emit('boot','pc','Receive the onboarding data',legacy?'The transfer uses a server-selected UDP port. The simplified transfer shows one final block. The device still needs to verify the file.':'The service supplies onboarding data. This lab requires a signed artifact intended for this device.',{Service:service,Content:'Lab profile · branch-10',Transport:legacy?'UDP 49160 → 49161 · DATA 1':'HTTPS response'},'in',[[...through('boot')].reverse()])
  if(legacy)emit('pc','boot','Acknowledge the final block','Transfer success says nothing about the integrity or authorization of a configuration.',{UDP:'49161 → 49160','ACK':'Block 1'},'out',[through('boot')])
  if(c.trust==='content')return fail('pc','Content validation failed','This profile rejects an unverified artifact. No configuration was applied. Check the signed artifact against the intended device and policy.',{Validation:'Failed'})
  set('Provisioning','Client','Profile applied','Trusted data · simulated device only')
  tag('pc','Provisioned');tag('boot','Delivered')
  return done('pc','Device provisioned','The lease, boot instructions, transport and policy checks succeeded. Inspect the ACK and follow the first packet after the gateway lookup.',{Profile:'branch-10',Source:service,'Trust decision':'Accepted by lab policy'})
}

const clientA=['a','Host A','pc',12,50,'Sends Ethernet frames using '+macA+'. Addresses are locally administered examples.']
const clientB=['b','Host B','pc',88,50,'Uses '+macB+'. A frame delivered to this port must also match the host’s address or an accepted group.']
function switchMap(){
  return recorder([clientA,['sw','Switch','switch',45,50,'The forwarding database is indexed by VLAN and destination MAC. Dynamic entries come from source addresses.'],['b','Host B','pc',83,24,'Usually on port 2. Its source frames teach the switch the return port.'],['c','Host C','pc',83,76,'A third host reveals whether a frame is flooded. It discards unicast frames addressed to another host.']],[['a','sw'],['sw','b'],['sw','c']])
}
function switchingRun(s,c){
  const {tag,wire,emit,set,fail,done}=s
  const arp=c.flow==='arp',warm=c.flow==='warm'
  const port=c.port==='move'?'P4':'P2',down=c.port==='down',other=c.observer==='10'
  const age=+c.age,idle=+c.idle
  wire('a','sw','P1');wire('sw','b',down?'Down':port,down?'down':'');wire('sw','c','P3')
  tag('a','VLAN 10');tag('b','VLAN 10');tag('c','VLAN '+c.observer)
  const learned=new Map()
  const teach=(mac,p)=>{
    learned.set(mac,p)
    set(mac,'VLAN 10',p,'Learned from source · age 0 s')
  }
  if(warm){
    teach(macB,'P2')
    emit('b','sw','Prime the forwarding database','An earlier source frame from B taught the switch that B is on port 2 in VLAN 10.',{Source:macB,Ingress:'P2','Age limit':age+' s'},'control')
    const stale=idle>=age||down
    if(stale)learned.delete(macB)
    set(macB,'VLAN 10',stale?'Removed':'P2',down?'Port down':stale?'Aged out':`${idle} s idle · ${age-idle} s remaining`)
    emit('sw','sw','Check the learned entry',down?'When a port goes down, the switch removes its dynamic entries.':idle>=age?'B has been quiet long enough for its dynamic entry to expire.':'The entry is still live. Looking up a destination does not refresh its source-learning timer.',{Elapsed:idle+' s','Aging threshold':age+' s'},'control')
  }
  if(port==='P4'){
    teach(macB,'P4')
    emit('b','sw','Learn a MAC move','A frame sourced by B arrives on port 4. The new observation replaces any old mapping for this address in VLAN 10.',{Source:macB,Ingress:'P4',VLAN:10},'control')
  }
  const dst=arp?'ff:ff:ff:ff:ff:ff':macB
  emit('a','sw',arp?'Broadcast an ARP request':'Send a unicast frame',arp?'A asks who owns B’s IP address. The Ethernet destination is the broadcast address.':'A already knows B’s hardware address. A host’s ARP cache and a switch’s MAC table are independent.',{'Source MAC':macA,'Destination MAC':dst,'Access port':'P1 · untagged'})
  teach(macA,'P1')
  const flood=arp||!learned.has(macB)
  const targets=[...(!down?['b']:[]),...(flood&&other?['c']:[])]
  set('First delivery','Switch',flood?'Flood':'Known unicast',targets.length?'Eligible ports · '+targets.map(t=>t==='b'?port:'P3').join(', '):'No eligible egress')
  tag('sw',flood?'Flood':'Unicast')
  emit('sw','sw','Learn the source, look up the destination',flood?`The switch records A on P1. ${arp?'Broadcast traffic':'An unknown unicast'} is copied to forwarding ports in VLAN 10 except the ingress port.`:'The switch records A on P1. B has a live match in the same VLAN, so only the matching port receives this frame.',{Lookup:'VLAN 10 · '+dst,'Match':arp?'Broadcast':learned.get(macB)||'Miss','Ingress excluded':'P1'},'control')
  if(targets.length)emit('sw',targets[0],flood?'Flood eligible ports':'Forward only to B',targets.includes('c')?`C receives a copy. ${arp?'C does not own the requested IP and stays silent.':'Its network card rejects the other host’s unicast destination.'}`:other?'C is eligible for floods, but this known unicast goes to one port.':'C is in a different broadcast domain.',{Destination:dst,Source:macA,Copies:targets.length},'out',targets.map(t=>['sw',t]))
  if(down)return fail('sw','No delivery to B','The destination’s port is down. Flooding cannot deliver to a disconnected port. Check link state before checking the MAC timer.')
  teach(macB,port)
  emit('b','sw',arp?'ARP reply teaches the return port':'B replies and refreshes its entry','The switch learns B from this reply’s source and can already locate A. The return frame is unicast.',{Source:macB,Destination:macA,Ingress:port},'in')
  tag('sw','2 entries')
  emit('sw','a','Return only to port 1','A receives the reply. The next unicast in either direction has a known destination until a move, a flush or aging changes the table.',{VLAN:10,Egress:'P1',Copies:1},'in')
  return done('a','Two-way delivery',`The first transmission used ${flood?'flooding':'known unicast'}. The reply used one egress.`,{'First frame':flood?'Flood':'Known unicast','Reply':'Known unicast'})
}

function vlanMap(){
  return recorder([clientA,['x','SW1','switch',37,50,'Access port for A, trunk toward SW2 and optional routed switch virtual interfaces (SVIs).'],['y','SW2','switch',63,50,'The receiving switch classifies frames by their tag or, when untagged, the local native VLAN.'],clientB],[['a','x'],['x','y'],['y','b']])
}
function vlanRun(s,c){
  const {emit,fail,done,set,tag,wire}=s
  const a=c.access,b=c.remote,[na,nb]=c.native.split('/'),routed=a!==b&&c.route==='yes'
  const ag='02:00:00:00:'+a+':01',bg='02:00:00:00:'+b+':01'
  const ips=`10.10.${a}.10 → 10.10.${b}.20`
  tag('a','VLAN '+a);tag('b','VLAN '+b)
  for(const [sw,id,native] of [['SW1',a,na],['SW2',b,nb]]){
    set('Access',sw,'VLAN '+id,'Untagged host traffic')
    set('Trunk',sw,c.allowed,'Allowed VLANs · native '+native)
  }
  emit('a','x','Classify the untagged frame',a===b?'A treats B as local and uses B’s MAC address. The ingress access port assigns a VLAN internally.':'The hosts use different /24 networks. A sends to the gateway MAC. ARP mappings are preloaded for this exercise.',{IP:ips,Source:macA,Destination:a===b?macB:ag,'802.1Q':'Absent · access VLAN '+a})
  set(macA,'SW1','Access · '+a,'Source learned in VLAN '+a)
  if(a!==b&&!routed)return fail('x','A router is required','SW1 has no active gateway for this traffic. An allowed VLAN list cannot route between subnets. Enable routing or put both hosts in the same lab subnet.',{Ingress:a,Target:b})
  if(routed){
    set('Routed lookup','SW1','10.10.'+b+'.0/24','Connected through SVI '+b)
    emit('x','x','Route between virtual interfaces','SW1 terminates A’s Ethernet frame on a switch virtual interface (SVI), routes the IP packet and creates a new frame for B’s subnet. The IP time to live decreases.',{'IP addresses':ips,TTL:'64 → 63','New source':bg,'New destination':macB,'Egress VLAN':b},'control')
  }
  function cross(back){
    const [tx,rx,n1,n2]=back?['y','x',nb,na]:['x','y',na,nb]
    const tagged=n1!==b
    const received=tagged?b:n2
    if(!c.allowed.split(',').includes(b)){
      wire('x','y','Filtered','down')
      return fail(tx,'The trunk filters this VLAN','The outgoing VLAN is absent from the configured trunk membership. Check both ends before changing access ports.',{VLAN:b,Allowed:c.allowed})
    }
    wire(tx,rx,tagged?'VID '+b:'Native')
    set(back?'Return trunk':'Forward trunk','Wire',tagged?'Tagged · '+b:'Untagged','Receiver classifies in VLAN '+received)
    emit(tx,rx,tagged?'Carry the VLAN tag':'Use the native VLAN',tagged?'An 802.1Q tag carries the VLAN identifier (VID). This trunk accepts tagged member VLANs.':'The sending trunk omits the tag for its native VLAN. The receiving end must classify this frame using its own native setting.',{Source:back?macB:routed?bg:macA,Destination:back?routed?bg:macA:macB,'Tag protocol':tagged?'0x8100 · 4 bytes':'No tag',VID:tagged?b:'Absent','Receive VLAN':received},back?'in':'out')
    if(received!==b){
      wire('x','y','Mismatch','down')
      return fail(rx,'Native VLAN mismatch',`An untagged frame from VLAN ${b} entered VLAN ${received} at the far end. Stop the experiment here to expose unintended bridging. Match native settings and membership.`,{Sent:b,Classified:received})
    }
    return true
  }
  if(!cross(false))return false
  set(routed?bg:macA,'SW2','Trunk · '+b,'Learned in receiving VLAN')
  emit('y','b','Remove the tag on access egress','The egress access link carries an ordinary untagged Ethernet frame. B sees the original IP source, even when SW1 routed the packet.',{'Port VLAN':b,'802.1Q':'Absent',IP:ips,'TTL':routed?63:64})
  set(macB,'SW2','Access · '+b,'Learned from the reply')
  emit('b','y','Classify B’s reply',routed?'The source lives in another subnet. B replies via its own gateway.':'B addresses its reply directly to A.',{VLAN:b,Source:macB,Destination:routed?bg:macA},'in')
  if(!cross(true))return false
  set(macB,'SW1','Trunk · '+b,'Learned from return traffic')
  emit('x','a','Deliver the reply',routed?'SW1 routes back through A’s SVI and rewrites both Ethernet addresses.':'SW1 looks up A in the same VLAN and delivers the frame untagged.',{Source:routed?ag:macB,Destination:macA,'Access VLAN':a,TTL:routed?63:64},'in')
  return done('a',routed?'Routed round trip':'Bridged round trip',routed?'Two VLANs stayed separate. An IP routing decision connected the subnets.':'The same VLAN crossed both switches without an IP routing decision.')
}

const bridges=['a','b','c'],segments=['ab','ac','bc']
const sw=id=>'SW'+id.toUpperCase()
function treeMap(){
  return recorder(bridges.map((id,i)=>[id,sw(id),'switch',[50,17,83][i],[22,76,76][i],'Bridge '+sw(id)+' · MAC ends in 0'+(i+1)+'. Lower bridge ID wins priority ties. A test host is attached on an edge port.']),segments.map(id=>id.split('')))
}
// One tree, equal system-ID extension, distinct bridge MACs and one
// point-to-point segment per pair. The sender port ID can never tie here.
export function spanningTree(c,cut=''){
  const priority={a:+c.priority,b:24576,c:32768}
  const compare=(x,y)=>priority[x]-priority[y]||x.localeCompare(y)
  const root=[...bridges].sort(compare)[0]
  const costs={ab:4,ac:+c.cost,bc:4}
  const live=segments.filter(e=>e!==cut)
  const dist={a:Infinity,b:Infinity,c:Infinity},parent={}
  dist[root]=0
  for(let round=0;round<bridges.length;round++){
    for(const key of live){
      for(const from of key){
        const to=key.replace(from,'')
        const candidate=dist[from]+costs[key]
        if(!Number.isFinite(candidate))continue
        if(candidate<dist[to]||candidate===dist[to]&&compare(from,parent[to])<0){
          dist[to]=candidate;parent[to]=from
        }
      }
    }
  }
  const roles={},blocked=[],tree=[]
  for(const key of live){
    const [best,far]=key.split('').sort((x,y)=>dist[x]-dist[y]||compare(x,y))
    roles[best+far]='Designated'
    roles[far+best]=parent[far]===best?'Root':c.mode==='rapid'?'Alternate':'Non-designated'
    if(parent[far]===best)tree.push(key)
    else blocked.push(far+best)
  }
  const path=tree.includes('bc')?['b','c']:['b','a','c']
  return {root,priority,costs,dist,parent,roles,blocked,tree,path}
}
function treeRun(s,c){
  const {set,wire,tag,emit,done}=s
  const base=spanningTree(c),root=sw(base.root)
  const bid=id=>`${base.priority[id]} · 02:00:00:00:00:0${bridges.indexOf(id)+1}`
  for(const id of bridges){
    set('Bridge ID',sw(id),bid(id),'Initially claims to be root')
    tag(id,'Candidate')
  }
  for(const key of segments)wire(...key,String(base.costs[key]))
  emit('a','b','Compare bridge advertisements','Each bridge initially names itself as root in a bridge protocol data unit (BPDU). Compare the lowest priority first, then the system ID extension and bridge MAC. This lab uses one common instance.',{'BPDU destination':'01:80:c2:00:00:00',...Object.fromEntries(bridges.map(id=>[sw(id),bid(id)]))},'control',segments.flatMap(([a,b])=>[[a,b],[b,a]]))
  for(const id of bridges){
    tag(id,id===base.root?'Root':'Non-root')
    set('Bridge ID',sw(id),bid(id),'Root ID · '+bid(base.root))
  }
  emit(base.root,base.root,`${root} wins the election`,'Every bridge agrees on the lowest bridge ID. Path cost does not participate in choosing the root itself. Each non-root now chooses a path toward it.',{'Root ID':bid(base.root),'Advertised cost':0},'control')
  for(const id of bridges.filter(k=>k!==base.root).sort((a,b)=>base.dist[a]-base.dist[b])){
    const from=base.parent[id],key=[id,from].sort().join('')
    tag(id,'Cost '+base.dist[id])
    set('Root path',sw(id),'via '+sw(from),'Total cost '+base.dist[id])
    emit(from,id,`${sw(id)} chooses a root port`,`Add the local port cost ${base.costs[key]} to ${sw(from)}’s advertised ${base.dist[from]}. Compare lowest total cost, then sender bridge ID and port ID.`,{Root:root,Sender:sw(from),'Advertised cost':base.dist[from],'Local port cost':base.costs[key],Total:base.dist[id]},'control')
  }
  function roles(tree,transition=''){
    for(const key of segments){
      const [x,y]=key
      const block=tree.blocked.find(r=>key.includes(r[0])&&key.includes(r[1]))
      const failed=!tree.roles[key]
      const changing=transition&&!base.tree.includes(key)&&!failed
      wire(x,y,failed?'Down':changing?transition:block?sw(block[0])+' blocks':String(tree.costs[key]),failed?'down':block||changing?'blocked':'')
      for(const p of [key,y+x]){
        const role=tree.roles[p]
        const state=!role?'Down':tree.blocked.includes(p)?(c.mode==='rapid'?'Discarding':'Blocking'):changing&&base.blocked.includes(p)?transition:'Forwarding'
        set('Port to '+sw(p[1]),sw(p[0]),role||'Disabled',state+' · port cost '+tree.costs[key])
      }
    }
    for(const id of bridges)if(id!==tree.root){
      tag(id,'Cost '+tree.dist[id]);set('Root path',sw(id),'via '+sw(tree.parent[id]),'Cost '+tree.dist[id])
    }
  }
  roles(base)
  const [loser,winner]=base.blocked[0]
  emit(winner,loser,'Select one designated port per segment',`${sw(winner)} advertises the better path on the redundant segment. ${sw(loser)} already has a root port, so its port here blocks user frames while still processing BPDUs.`,{'Designated':sw(winner),'Non-forwarding':sw(loser),'Tie-break':'Root path cost, then bridge ID, then port ID'},'control')
  emit('b','c','Test the active tree','Known unicast traffic uses only forwarding ports. The blocked branch prevents a Layer 2 cycle.',{Path:base.path.map(sw).join(' → ')},'out',[base.path])
  let tree=base
  if(c.cut!=='none'){
    const [a,b]=c.cut
    wire(a,b,'Down','down')
    for(const id of c.cut)set('Port to '+sw(c.cut.replace(id,'')),sw(id),'Disabled','Physical failure detected')
    tree=spanningTree(c,c.cut)
    const change=base.tree.includes(c.cut)
    emit(a,b,'Lose the '+sw(a)+'–'+sw(b)+' link',change?'A forwarding path failed. Frames that depended on it must wait for a replacement. Control traffic can still cross the surviving segments.':'The failed link was already outside the forwarding tree. The existing data path remains available.',{Link:c.cut.toUpperCase(),'Carried user data':change?'Yes':'No'},'control',[])
    if(change){
      const rapid=c.mode==='rapid'
      roles(tree,rapid?'Discarding':'Listening')
      emit(winner,loser,rapid?'Re-evaluate the alternate':'Enter listening',rapid?'With point-to-point links, a valid alternate can rapidly become a root port. A new designated link may synchronize its neighbors by proposal and agreement. This example groups those control actions.':'The old blocked port can join the tree. During listening it processes BPDUs without learning user addresses or forwarding data.',{'Mode':rapid?'Rapid STP':'Classic STP','Port':sw(loser)+' → '+sw(winner),'Wait':rapid?'Event-driven':'15 s assumed forward delay'},'control')
      roles(tree,'Learning')
      emit(loser,loser,'Learn before forwarding',rapid?'Learning can be brief on a synchronized rapid transition. This logical step exposes the difference between learning and forwarding.':'The port can learn source addresses but still cannot forward user data for another forward delay.',{Learning:'Enabled',Forwarding:'Pending',Duration:rapid?'No fixed delay modeled':'15 s assumed'},'control')
    }
    roles(tree)
    emit(tree.root,tree.root,'Install the surviving tree','The affected ports now have their new roles. The lab assumes the switch has relearned any flushed forwarding entries.',{'New path':tree.path.map(sw).join(' → ')},'control')
    emit('b','c','Retry the frame','Follow the new path from the host behind SWB to the host behind SWC.',{Path:tree.path.map(sw).join(' → ')},'out',[tree.path])
  }
  emit('c','b','Verify the reverse path','The reply follows the same loop-free tree in reverse. No alternate or disabled port forwards user traffic.',{Path:[...tree.path].reverse().map(sw).join(' → ')},'in',[[...tree.path].reverse()])
  return done('b','Tree stable',`The root is ${root}. The active traffic path is ${tree.path.map(sw).join(' → ')}.`,{Root:root,'Active links':tree.tree.join(', ').toUpperCase()})
}

function securityMap(){
  return recorder([clientA,['x','Peer A','secure',37,50,'Protects frames on its uplink to Peer B. Each direction has separate secure-channel state.'],['y','Peer B','secure',63,50,'Validates each protected frame before passing it to the LAN. Its outbound channel has a separate packet number.'],clientB],[['a','x'],['x','y'],['y','b']])
}
function securityRun(s,c){
  const {set,tag,wire,emit,fail,done}=s
  const encrypt=c.mode==='encrypt',rekey=c.event==='rekey',an=rekey?1:0
  const mode=encrypt?'Encrypted':'Integrity'
  wire('x','y','MKA')
  set('Controlled port','Peer A','Closed','User traffic requires a secure session')
  set('Controlled port','Peer B','Closed','Control exchange allowed')
  emit('x','y','Identify the link peers','Media Access Control Security (MACsec) protects one Ethernet link here. MACsec Key Agreement (MKA) messages travel on the uncontrolled port while user traffic waits.',{'EtherType':'0x888E · EAP over LAN','MKA':'Connectivity association name and peer information','Link':'Peer A ↔ Peer B'},'control')
  if(c.peer!=='match'){
    wire('x','y','Closed','down')
    return fail('x','The secure session cannot start',c.peer==='absent'?'No live peer is available. The required-security policy keeps the controlled port closed.':'The preconfigured connectivity association profiles do not match. Check both ends of the intended association. No user traffic is sent.',{'MKA state':'No authenticated live peer','Controlled port':'Closed'})
  }
  emit('y','x','Confirm peer liveness','The peers demonstrate membership in the same connectivity association. The connectivity association key (CAK) is already provisioned. MKA elects a key server. The CAK is never sent as data.',{'Live peers':2,'Key server':'Peer A · configured preference','Mode':'Pre-shared CAK'},'control')
  set('Key server','MKA','Peer A','Distributes a secure association key (SAK)')
  emit('x','y','Install the traffic association','The elected key server distributes a protected secure association key (SAK). The association number (AN) lets receivers select the active secure association (SA) within a channel.',{AN:0,'Protection':mode,'Cipher suite':'GCM-AES-128 · conceptual only'},'control')
  for(const p of ['A','B']){
    set('Controlled port','Peer '+p,'Open',mode+' · strict validation')
    set('Transmit channel','Peer '+p,'AN 0 · PN 1','Next packet number on this secure association')
  }
  tag('x','Secure');tag('y','Secure')
  wire('x','y',mode)
  emit('y','x','Enable the controlled ports','Both peers have installed compatible associations. A secure channel identifier (SCI) and association number identify the receive context.',{'A → B':'SCI A · AN 0','B → A':'SCI B · AN 0'},'in')
  if(rekey){
    emit('x','y','Prepare the next association','The new receive association is installed before transmit traffic switches. The previous one can coexist briefly so in-flight frames can still be checked.',{'Existing AN':0,'Next AN':1,'New SAK':'Installed for rollover'},'control')
    for(const p of ['A','B'])set('Transmit channel','Peer '+p,'AN 1 · PN 1','Fresh association · old AN retires after overlap')
    emit('y','x','Confirm the rollover','This example switches both transmitters to the new association. The packet number space belongs to that association.',{AN:1,PN:1},'in')
  }
  const delayed=c.event==='late'
  const pn=delayed?98:1
  if(delayed){
    set('Receive channel','Peer B','Highest seen 100','PN 98 is a delayed, previously unseen frame')
    emit('y','y','Inspect the receive window','The trace jumps ahead. Packet 100 arrived before packet 98. The next expected packet is 101. A configured receive window allows bounded reordering.',{'Highest accepted':100,'Next PN':101,Window:c.window},'control')
  }
  emit('a','x',delayed?'Inspect the original access frame':'Receive plain Ethernet','The host sends an ordinary frame. The secure boundary begins at Peer A’s uplink. Endpoint policy determines protection on every other link.',{Source:macA,Destination:macB,'Inner EtherType':'0x0800 · IPv4'})
  set('Transmit channel','Peer A',`AN ${an} · PN ${delayed?101:2}`,'Next transmit packet number')
  const secured={EtherType:'0x88E5 · MACsec','Security tag':`SCI A · AN ${an} · PN ${pn}`,'Addresses':'Ethernet source and destination visible',Payload:encrypt?'Ciphertext':'Clear, integrity protected','Integrity check value':'16 bytes in this profile'}
  emit('x','y','Inspect the protected frame',encrypt?'The MACsec tag identifies the association and packet number (PN). The protected content is encrypted. The integrity check value (ICV) supports validation.':'Integrity-only mode leaves the payload visible on this link while still requiring validation. The outer Ethernet addresses stay visible in both modes.',secured)
  const late=delayed&&pn<101-Number(c.window),invalid=c.event==='invalid'
  if(late||invalid){
    set('Validation','Peer B',late?'InPktsLate +1':'InPktsNotValid +1','Frame withheld from the controlled port')
    return fail('y',late?'Outside the receive window':'Integrity check failed',late?'The late packet number is below the lowest acceptable value. Inspect link reordering and policy at both peers.':'Strict validation discards this damaged frame. Compare the receiver validation counter with the absence of an egress frame.',late?{Received:pn,'Lowest acceptable':101-Number(c.window)}:{ICV:'Invalid',Delivered:0})
  }
  set('Validation','Peer B','InPktsOK +1','Integrity and receive-window checks passed')
  emit('y','b','Deliver the validated frame','Peer B validates the frame, recovers the original Ethernet contents and forwards them on the access side. MACsec protection ends at this peer.',{Source:macA,Destination:macB,'EtherType':'0x0800 · IPv4'})
  emit('b','y','Receive the reply','B returns a plain frame to the local security peer.',{Source:macB,Destination:macA},'in')
  set('Transmit channel','Peer B',`AN ${an} · PN 2`,'Independent outbound channel')
  emit('y','x','Protect the return direction','The reply uses a different unidirectional secure channel. Its packet number is independent of A’s number.',{...secured,'Security tag':`SCI B · AN ${an} · PN 1`},'in')
  set('Validation','Peer A','InPktsOK +1','Reverse direction verified')
  emit('x','a','Deliver the reverse frame','Peer A verifies and removes the link protection before local delivery.',{Delivered:1},'in')
  return done('a','Protected hop complete',`Both directions passed validation. Only the Peer A to Peer B segment used ${encrypt?'confidentiality and integrity':'integrity protection'}.`)
}

function overlayMap(){
  return recorder([clientA,['x','VTEP A','switch',31,70,'The first VXLAN tunnel endpoint maps local VLAN 10 into the overlay and sources outer IP packets from 192.0.2.11.'],['r','Spine','router',50,24,'The underlay routes outer IP addresses. It does not need to learn tenant MAC addresses.'],['y','VTEP B','switch',69,70,'The remote endpoint maps its overlay segment to local VLAN 20. Its tunnel address is 192.0.2.22.'],clientB],[['a','x'],['x','r'],['r','y'],['y','b']])
}
function overlayRun(s,c){
  const {set,wire,tag,emit,fail,done}=s
  const remote=+c.vni,size=+c.payload,outer=size+50,evpn=c.learning==='evpn'
  const ipA='192.0.2.11',ipB='192.0.2.22'
  tag('a','VLAN 10');tag('b','VLAN 20');tag('r','IP fabric')
  tag('x','VNI 10100');tag('y','VNI '+remote)
  set('Mapping','VTEP A','VLAN 10 → 10100','Local VLAN to virtual network identifier (VNI)')
  set('Mapping','VTEP B',remote+' → VLAN 20','Independent local numbering')
  set(ipB+'/32','Spine',c.route==='out'?'No route':'via VTEP B','Underlay lookup toward B')
  set(ipA+'/32','Spine',c.route==='back'?'No route':'via VTEP A','Underlay lookup toward A')
  emit('x','x','Build the overlay context','A Virtual Extensible LAN (VXLAN) tunnel endpoint (VTEP) maps its local Ethernet segment into a 24-bit virtual network identifier (VNI). Both ends must agree on the overlay segment.',{'VTEP A':ipA,'VTEP B':ipB,'Underlay MTU':c.mtu+' bytes'},'control')
  if(evpn){
    set(macB,'VTEP A',ipB,'Ethernet VPN (EVPN) type 2 · matching import assumed')
    emit('y','x','Learn the remote MAC by BGP','A Border Gateway Protocol (BGP) Ethernet VPN (EVPN) type 2 route advertises a MAC and optionally an IP. This example starts with a previously imported record. Forwarding still needs a working tunnel.',{'Route type':'2 · MAC/IP',MAC:macB,'Next hop':ipB,'Import policy':'Preinstalled for VNI 10100'},'control',[['y','r','x']])
  }else if(c.learning==='imet'){
    set('Replication','VTEP A',ipB,'EVPN type 3 · inclusive multicast membership')
    emit('y','x','Discover the replication list','An EVPN type 3 inclusive multicast Ethernet tag (IMET) route signals segment membership. The lab uses ingress replication for unknown destinations.',{'Type':3,Member:ipB,'Remote MAC':'Unknown'},'control',[['y','r','x']])
  }else set('Replication','VTEP A',c.learning==='none'?'Empty':ipB,'Static flood list · data-plane learning')
  set(macA,'VTEP A','Local · VLAN 10','Source learned on access ingress')
  emit('a','x','Classify the inner frame','Host A already knows the destination hardware address. VTEP A learns the source and looks up B in the tenant forwarding database.',{'Source MAC':macA,'Destination MAC':macB,'Inner IP size':size+' B','Inner TTL':64})
  if(c.learning==='none')return fail('x','No destination or flood list','An unknown unicast needs an eligible replication target. Neither a remote MAC route nor a flood-list entry exists.',{VNI:10100,Replicas:0})
  function tunnel(back){
    const from=back?'y':'x',to=back?'x':'y',src=back?ipB:ipA,dst=back?ipA:ipB,kind=back?'in':'out'
    const packet={'Outer IPv4':src+' → '+dst,'UDP':'55000 → 4789','VXLAN':'I = 1 · VNI 10100','Inner Ethernet':(back?macB:macA)+' → '+(back?macA:macB),'Inner IP':size+' B · TTL 64','Outer IP length':`${size} + 14 + 8 + 8 + 20 = ${outer} B`,'Outer TTL':64}
    emit(from,from,!evpn&&!back?'Replicate an unknown unicast':'Encapsulate a known unicast','Add the inner Ethernet header, VXLAN header, UDP header and outer IPv4 header to the inner IP length. The access tag and frame check sequence are absent from the inner frame in this model.',packet,kind)
    if(outer>+c.mtu){
      wire(from,'r','MTU','down')
      return fail(from,'The tunnel exceeds the IP MTU','The outer IP datagram is too large for the transmitting link. This lab disallows fragmentation. Increase the underlay maximum transmission unit (MTU) or reduce the inner IP size.',{Required:outer+' B',Available:c.mtu+' B','Excess':outer-Number(c.mtu)+' B'})
    }
    emit(from,'r','Send the outer datagram','The packet is now an IP datagram between tunnel endpoints. A different UDP source port can supply entropy for equal-cost forwarding.',packet,kind)
    if(c.route===(back?'back':'out')){
      wire('r',to,'No route','down')
      return fail('r','Underlay route missing','The spine cannot forward to the destination tunnel endpoint. A valid overlay MAC mapping alone cannot provide IP reachability.',{Lookup:dst+'/32','Direction':back?'Return':'Forward'})
    }
    emit('r',to,'Route by the outer destination','Only the outer IP time to live decreases at this router. The inner Ethernet addresses and tenant IP packet remain intact.',{...packet,'Outer TTL':63},kind)
    if(remote!==10100)return fail('y','Unknown VNI at the remote endpoint','The outer packet arrived. The receiving endpoint has no local bridge domain for VNI 10100. The stored remote reachability is stale or inconsistent.',{'Received VNI':10100,'Local VNI':remote})
    if(!evpn){
      set(back?macB:macA,back?'VTEP A':'VTEP B',src,'Remote source learned by data plane')
    }else if(!back){
      set(macA,'VTEP B',ipA,'EVPN type 2 · reverse MAC route assumed installed')
    }
    emit(to,back?'a':'b','Decapsulate and deliver locally','Validate the VNI, remove the outer headers, then bridge the original frame into the matching local VLAN. Local VLAN numbers may differ across the tunnel.',{'Egress VLAN':back?10:20,'Tenant TTL':64,'Source MAC':back?macB:macA,'Destination MAC':back?macA:macB},kind)
    return true
  }
  if(!tunnel(false))return false
  set(macB,'VTEP B','Local · VLAN 20','Reply refreshed the local source')
  emit('b','y','Try the return direction','The reverse flow needs a mapping for A and a separate underlay route to VTEP A. Both are checked independently.',{Source:macB,Destination:macA},'in')
  if(!tunnel(true))return false
  return done('a','Overlay round trip',`Both directions carried VNI 10100 across a routed core. Each outer IP datagram was ${outer} bytes.`,{'Inner IP':size,'Outer IP':outer,Overhead:'50 B'})
}

const work={
  dns:[()=>recorder(zoneNodes,zoneLinks),dnsRun],
  dhcp:[serviceMap,serviceRun],ztp:[serviceMap,serviceRun],finale:[serviceMap,serviceRun],
  switching:[switchMap,switchingRun],vlan:[vlanMap,vlanRun],stp:[treeMap,treeRun],
  macsec:[securityMap,securityRun],vxlan:[overlayMap,overlayRun]
}
export function simulateProtocol(id,settings){
  const [make,run]=work[id]
  const s=make(id,settings)
  const ok=run(s,settings,id)
  return {nodes:s.nodes,links:s.links,events:s.events,ok}
}
