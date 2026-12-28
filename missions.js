const range=(key,label,value,min=1,max=50,unit='')=>({key,label,value,min,max,unit,type:'range'})
const choice=(key,label,value,values)=>({key,label,value,values,type:'select'})
const toggle=(key,label,value)=>({key,label,value,type:'toggle'})
const costs=(a,b,c,d)=>[range('a','R1 ↔ R2',a),range('b','R2 ↔ R4',b),range('c','R1 ↔ R3',c),range('d','R3 ↔ R4',d)]
const bw=(key,label,value)=>choice(key,label,value,[10,100,1000].map(n=>[n,n+' Mbps']))
const delay=(key,label,value)=>range(key,label,value,1,60,'×10 µs')
const level=(key,label,value)=>choice(key,label,value,[[1,'Level 1'],[2,'Level 2'],[3,'Level 1 + 2']])
const castControls=(joined,correct)=>[toggle('west','R3 joined',joined),toggle('east','R4 joined',true),toggle('pim','PIM on R2–R3',true),choice('rpf','R2 path to source',correct?1:4,[[1,'Via R1'],[4,'Via R4']])]
const flags=['R3 is a client','R1 is a client']
export const references={
  OSPF:['OSPF version 2 · RFC 2328','https://www.rfc-editor.org/rfc/rfc2328.html#section-16.1'],
  RIB:['Cisco · Administrative distance and forwarding','https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/15986-admin-distance.html'],
  RIP:['RIP version 2 · RFC 2453','https://www.rfc-editor.org/rfc/rfc2453.html#section-3.4.3'],
  EIGRP:['Cisco EIGRP · RFC 7868','https://www.rfc-editor.org/rfc/rfc7868.html#section-3.3'],
  classic:['Cisco · EIGRP metric calculation','https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/ip-routing/b-ip-routing/m_ire-wid-met.html'],
  ISIS:['Integrated IS-IS · RFC 1195','https://www.rfc-editor.org/rfc/rfc1195.html'],
  BGP:['BGP-4 · RFC 4271','https://www.rfc-editor.org/rfc/rfc4271.html#section-9.1'],
  best:['Cisco · BGP best path selection','https://www.cisco.com/c/en/us/support/docs/ip/border-gateway-protocol-bgp/13753-25.html'],
  RR:['BGP route reflection · RFC 4456','https://www.rfc-editor.org/rfc/rfc4456.html#section-6'],
  SSM:['Source-specific multicast · RFC 4607','https://www.rfc-editor.org/rfc/rfc4607.html'],
  PIM:['PIM sparse mode · RFC 7761','https://www.rfc-editor.org/rfc/rfc7761.html'],
  IGMP:['IGMP version 3 · RFC 9776','https://www.rfc-editor.org/rfc/rfc9776.html']
}

export const missions=[
  {
    id:'ospf',protocol:'OSPF',title:'The scenic route',
    task:'Route the packet from R1 to R4 through R3 by adjusting link costs.',
    heading:'Link costs',blurb:'OSPF picks the path with the lowest total cost.',
    controls:costs(10,10,30,15),
    hint:'Add the two costs on each path. Can you make the bottom sum strictly lower? You can raise the upper path’s cost, too.',
    main:'Open Shortest Path First (OSPF)',
    learn:['Think of each link as a toll. Each router learns the area’s links, adds the outgoing costs along each possible path, and installs the cheapest next hop. The numbers are units of preference, not milliseconds.',
    'Try the two upper links at 10 and 10. Their sum is 20. A direct static route would name a next hop. Here R1 calculates one from the advertised topology.',
    'Both directions of a link move together here. Select a cost on the map to simulate a failed link. Check the table after convergence, then restore it. The destination is R4’s loopback, a host route with zero extra cost.'],
    refs:['OSPF'],quiz:['If both paths cost 20, what can R1 install?',['Only R2','Both next hops','Neither path'],1,'Equal-cost multipath lets R1 install both next hops for the same destination.']
  },
  {
    id:'ecmp',protocol:'OSPF',title:'A perfect balance',
    task:'Give both paths the same total cost so R1 can install two next hops.',
    heading:'Equal-cost paths',blurb:'Equal-cost multipath (ECMP) lets multiple best paths share traffic.',
    controls:costs(5,15,25,10),
    hint:'A 5 + 15 path ties a 10 + 10 path. Match the totals with all four links up.',
    main:'Equal-cost multipath (ECMP)',
    learn:['With two equally good OSPF paths of the same type, R1 can install both next hops. A single flow typically uses one, chosen by a hash of packet fields.',
      'The simulator picks one path for each probe and alternates example flows. A second flow could also hash to the same path on real equipment. The reply is a separate lookup.'],
    refs:['OSPF','RIB'],quiz:['Two paths tie. How many copies of one unicast packet should leave R1?',['One','Two','One per interface'],0,'ECMP divides flows across next hops. It does not replicate a unicast packet.']
  },
  {
    id:'asym',protocol:'OSPF',title:'A different way home',
    task:'Send traffic through R3 and bring the reply back through R2. Avoid ties.',
    heading:'Directional costs',blurb:'Each router charges its own outgoing cost. The middle routers charge 10.',
    controls:[range('a','R1 → R2',5),range('c','R1 → R3',20),range('b','R4 → R2',25),range('d','R4 → R3',10)],
    hint:'Lower R1’s cost toward R3. Then switch to Return and give R4 a cheaper exit toward R2.',
    main:'Asymmetric routing',
    learn:['A router looks up the destination independently. The return packet has a different destination, so there is no rule that forces it to retrace the original path.',
      'An OSPF cost belongs to an outgoing interface. Here R2 and R3 have a fixed cost of 10 toward either endpoint. Change the four endpoint interfaces, then compare Forward and Return.'],
    refs:['OSPF'],quiz:['Which router chooses the reply’s first hop?',['R1','R3','R4'],2,'R4 looks up the source address of the original probe as the reply’s destination.']
  },
  {
    id:'static',protocol:'Static + OSPF',title:'The backup plan',
    task:'Keep both routes to the same /24. Make the static route a backup for OSPF.',
    heading:'Route preference',blurb:'For identical prefixes, lower administrative distance wins on Cisco IOS.',
    controls:[choice('prefix','Static prefix',32,[[16,'10.0.0.0/16'],[24,'10.0.4.0/24'],[32,'10.0.4.4/32']]),range('ad','Static distance',1,1,250),toggle('up','OSPF link up',true),toggle('backup','Static next hop up',true)],
    hint:'Set the static prefix to /24 and its distance higher than 110. After you win, try taking the OSPF link down.',
    main:'Administrative distance and longest prefix match',
    learn:['The routing information base (RIB) holds selected routes. Administrative distance (AD) ranks different sources for the same prefix. In this Cisco IOS-style model, static defaults to 1 and OSPF to 110. A higher-distance backup is called a floating static route.',
      'Next comes forwarding. For 10.0.4.4, an installed /32 beats a /24, and a /24 beats a /16 even if the shorter prefix has lower AD. More matching bits win.',
      'For equal AD in this exercise, the existing OSPF route is retained. Use a strictly greater value for a reliable backup. Both routes point to reachable gateways unless you disable them.'],
    refs:['RIB'],quiz:['A /32 with AD 200 and a /24 with AD 1 are installed. Both match. Which wins?',['The /24','The /32','They tie'],1,'Forwarding uses the most specific installed prefix. Distance compared sources earlier, for each prefix separately.']
  },
  {
    id:'rip',protocol:'RIP',title:'Count to infinity',
    task:'Keep both links up. Make the R2 route unreachable by metric and deliver via R3.',
    heading:'Hop count',blurb:'RIP treats 16 hops as unreachable. An inbound offset adds to the count.',
    controls:[range('upper','R2 offset',0,0,15),range('lower','R3 offset',3,0,15),toggle('u','R1–R2 link up',true),toggle('l','R1–R3 link up',true)],
    hint:'The route through R2 starts at two hops. Add enough to reach 16 and leave the lower route usable.',
    main:'Routing Information Protocol (RIP)',
    learn:['RIPv2 is a distance-vector protocol. Neighbors report distances to prefixes. With ordinary hop counts, a router adjacent to the destination advertises a metric of 1 to its neighbor. R1 sees two hops here.',
      'These inbound offsets simulate a policy that adds a penalty to each received route at R1. RIP caps the metric at 16. A route at 15 can still forward, while 16 means unreachable. The physical topology does not change.'],
    refs:['RIP'],quiz:['What happens to a route with a RIP metric of 16?',['It is a last resort','It is unreachable','It joins ECMP'],1,'RIP uses a small infinity to bound counting during a loop. The largest usable metric is 15.']
  },
  {
    id:'split',protocol:'RIP',title:'Break the loop',
    task:'Keep R2–R4 down. Send an explicit unreachable update back to R2 and deliver via R3.',
    heading:'Split horizon',blurb:'Choose what R1 advertises back to the neighbor that taught it a route.',
    controls:[choice('mode','R1 update to R2','off',[['off','No protection'],['simple','Split horizon'],['poison','Poison reverse']]),toggle('failure','R2–R4 outage',true)],
    hint:'Simple split horizon stays silent. Poison reverse explicitly sends metric 16. Both can stop this two-router loop.',
    main:'Split horizon and poisoned reverse',
    learn:['R1 learned its best route from R2. Now R2 loses the R4 link. Imagine R1’s old update arrives before it hears the withdrawal. With protection off, R2 can believe that R1 has a way out. Each sends the packet back to the other.',
      'Simple split horizon omits the learned route on that interface. Poisoned reverse advertises it back with metric 16. This avoids a two-router loop, but cannot stop every longer loop.',
      'This is a timing example with no hold-downs. A successful withdrawal lets R1 use the R3 route with an offset of 3. The first stale exchange is shown, then the repaired case settles.'],
    refs:['RIP'],quiz:['With simple split horizon, what does R1 tell R2 about this route learned from R2?',['Metric 2','Metric 16','It omits the route'],2,'Simple split horizon suppresses the route on that interface. Poisoned reverse explicitly advertises infinity.']
  },
  {
    id:'eigrp',protocol:'EIGRP',title:'Mind the bottleneck',
    task:'Give the R3 path a lower composite metric than R2 without changing the hop count.',
    heading:'Bandwidth & delay',blurb:'EIGRP uses the bottleneck bandwidth and total delay in its default metric.',
    controls:[bw('u','R2 bottleneck',1000),range('a','R2 delay',20,1,60,'×10 µs'),bw('l','R3 bottleneck',100),range('c','R3 delay',10,1,60,'×10 µs')],
    hint:'The slowest link sets bandwidth. Try matching both bottlenecks, then compare delays.',
    main:'Enhanced Interior Gateway Routing Protocol (EIGRP)',
    learn:['With classic default weights, the metric is 256 × (floor(10,000,000 ÷ minimum bandwidth in kbps) + total delay in tens of microseconds). The lower value wins.',
      'The bandwidth term for 100 Mbps is 100. For 1,000 Mbps it is 10. The slowest link limits the path, while every delay contributes. These controls set whole-path totals for the forward direction.',
      'Interface bandwidth is a routing input. Changing it here does not speed up the physical circuit. Wide metrics and nondefault weights are outside this example.'],
    refs:['EIGRP','classic'],quiz:['A path has 1 Gbps and 100 Mbps links. Which bandwidth enters the formula?',['100 Mbps','550 Mbps','1 Gbps'],0,'The minimum along the path sets the bandwidth term.']
  },
  {
    id:'dual',protocol:'EIGRP',title:'Ready for failover',
    task:'Keep R2 as the only best path and qualify R3 as a feasible successor.',
    heading:'Backup feasibility',blurb:'R3’s reported distance must be below R1’s feasible distance for an instant backup.',
    controls:[delay('near','R1 → R3',25),delay('far','R3 → R4',40)],
    hint:'The R2 path has 30 delay units in total. Make R3’s own delay less than 30, but keep the sum through R3 above 30.',
    main:'Feasible successors and DUAL',
    learn:['The Diffusing Update Algorithm (DUAL) identifies loop-free alternatives. The successor is the current best next hop. Reported distance (RD) is a neighbor’s own metric to the destination.',
      'Feasible distance (FD) is the lowest distance since the route last became passive. Each edit starts a fresh stable example here. R2’s total metric is 256 × (100 + 30) = 33,280. All path bottlenecks are 100 Mbps.',
      'R3 qualifies as a feasible successor if its RD is strictly below FD and its total route is worse than the winner. It can then take over without a query. Otherwise, DUAL may need to ask neighbors for a safe route.'],
    refs:['EIGRP','classic'],quiz:['R3 reports exactly the feasible distance. Does it pass the feasibility condition?',['Yes','No'],1,'The comparison is strictly less than. Equality does not prove a loop-free backup.']
  },
  {
    id:'isis',protocol:'IS-IS',title:'Cross the backbone',
    task:'Connect R3 at Level 2 and make it the cheapest backbone path. Keep R2 available.',
    heading:'IS-IS levels',blurb:'R1 and R4 speak Level 2 only. Neighbors need a common level to exchange paths.',
    controls:[level('u','R2 mode',3),level('l','R3 mode',1),range('a','R1 → R2',10),range('c','R1 → R3',20)],
    hint:'Enable Level 2 on R3 and lower its outgoing cost from R1. Both last links cost 10.',
    main:'Intermediate System to Intermediate System (IS-IS)',
    learn:['IS-IS is a link-state protocol. Level 1 builds paths within an area. Level 2 connects the backbone across areas. A Level 1/2 router can participate in both databases.',
      'Level 1 neighbors must share an area. Level 2 can span different areas. R1 and R4 are Level 2 only in this example, so a Level 1-only router in the middle cannot form those adjacencies.',
      'Once a path exists, find the lowest sum of Level 2 metrics. The last link costs 10 on both paths. Reverse link costs are fixed.'],
    refs:['ISIS'],quiz:['Can two Level 2 routers in different areas become neighbors?',['Yes','Only if both run Level 1','No'],0,'Level 2 adjacencies can cross area boundaries. Other requirements, such as authentication, are assumed to match.']
  },
  {
    id:'weight',protocol:'eBGP',title:'Pick your provider',
    task:'Choose R3 at R1 even though R2 has higher local preference and a shorter AS path.',
    heading:'BGP attributes',blurb:'Cisco checks higher weight first, then higher local preference, then path length here.',
    controls:[range('wu','R2 weight',0,0,500),range('wl','R3 weight',0,0,500),range('pu','R2 local pref',200,50,300),range('pl','R3 local pref',100,50,300)],
    hint:'Keep R2’s local preference higher. Give the path learned from R3 a higher weight on R1.',
    main:'External Border Gateway Protocol (eBGP)',
    learn:['An autonomous system (AS) is a network under one routing policy. R1 in AS 65001 learns the same prefix from two other ASes using eBGP. An AS path lists the networks the advertisement traversed.',
      'Cisco weight is local to R1. Local preference is ordinarily carried inside an AS over internal BGP. Higher wins for both. If they tie, these two nonlocal paths are compared by AS path length. All intervening attributes are equal.',
      'R3’s path repeats the destination AS here. Prepending makes the list longer without adding a physical hop. The other side picks its own return path.'],
    refs:['BGP','best'],quiz:['Which attribute stays on the Cisco router that set it?',['Local preference','Weight','AS path'],1,'Weight never travels in a BGP update. Local preference usually travels between iBGP peers.']
  },
  {
    id:'path',protocol:'eBGP',title:'A familiar number',
    task:'Remove the AS loop and make R3’s AS path strictly shorter than R2’s.',
    heading:'AS path policy',blurb:'R1 rejects a path containing its own AS number, even when it looks short.',
    controls:[toggle('loop','R3 advertises AS 65001',true),range('u','R2 extra copies',0,0,4),range('l','R3 extra copies',1,0,4)],
    hint:'Remove R1’s number from the simulated R3 update. Add more copies of AS 65004 to R2’s path than R3’s.',
    main:'AS path prepending and loop prevention',
    learn:['When a route crosses an AS boundary, the advertising AS normally adds its number. Receiving your own AS number back generally signals a loop. Here a malformed R3 update contains R1’s AS 65001.',
      'R4 can repeat its own AS number in updates toward one provider. Every extra copy counts for length. With higher-priority attributes equal, the shorter valid path wins. The tie-break in this lab favors the older R2 path.',
      'Prepending can influence traffic coming in to R4. Other networks may still prefer a longer path because of their own policy.'],
    refs:['BGP','best'],quiz:['Could higher local preference override a path rejected for containing your AS in this model?',['Yes','No'],1,'Eligibility comes before best path selection. The looped route is excluded.']
  },
  {
    id:'rr',protocol:'iBGP',title:'Pass it on',
    task:'Use R2 as a route reflector to teach R1 the route from R3. Leave direct peering off.',
    heading:'Route reflection',blurb:'An ordinary iBGP peer does not pass an iBGP-learned route to another iBGP peer.',
    controls:[toggle('rr','R2 route reflector',false),toggle('src',flags[0],false),toggle('dst',flags[1],false),toggle('direct','Direct R1–R3 peering',false)],
    hint:'Enable reflection on R2. A route from a non-client can go to a client. A route from a client can also go to a non-client.',
    main:'Internal BGP and the route reflector (RR)',
    learn:['R1, R2 and R3 share AS 65001. R3 learns R4’s prefix over eBGP, sets itself as next hop and tells R2 using internal BGP (iBGP). An ordinary R2 will not relay that iBGP-learned route to R1. This rule is sometimes called iBGP split horizon.',
      'A route reflector sends its selected client route to other clients and non-clients. A non-client route is reflected only to clients. It never needs to advertise a route back to its originator.',
      'Compare Updates and Forward. R2 can teach R1 the route while the actual packet bypasses R2 over the R1–R3 internal link. The internal network already reaches R3. A full mesh of iBGP sessions is the alternative.'],
    refs:['BGP','RR'],quiz:['R2 learns a route from a non-client. To whom may it reflect that route?',['Other non-clients only','Clients only','Everyone'],1,'A non-client route can be reflected to clients. A client route has wider reach.']
  },
  {
    id:'next',protocol:'iBGP',title:'The missing next hop',
    task:'Use next-hop-self on R3 to restore forwarding without importing the external subnet.',
    heading:'Next-hop reachability',blurb:'An iBGP update can arrive and still be unusable if its next hop is unreachable.',
    controls:[toggle('self','R3 next-hop-self',false),toggle('transit','Learn external subnet',false),toggle('igp','Internal path to R3',true)],
    hint:'R1 already knows R3’s address internally. Use that address as the BGP next hop and leave the external subnet out.',
    main:'Recursive next-hop resolution',
    learn:['R3 learns a prefix from R4 and advertises it to R1 through the reflector R2. By default, iBGP generally preserves the external BGP next hop. R1 may have no way to reach that external address.',
      'Next-hop-self on R3 changes the address before sending to R2. R2 reflects it unchanged. The interior gateway protocol (IGP) provides the internal path to R3. BGP needs this separate lookup before it can install a usable route.',
      'Importing the transit subnet is another way to resolve the original next hop in this topology. The objective asks you to avoid that extra route. The internal toggle tests recursion while sessions remain reachable on separate control links.'],
    refs:['BGP','RR'],quiz:['A prefix appears in a BGP update, but its next hop cannot be resolved. Can R1 install it here?',['Yes','No'],1,'An unreachable next hop makes the path ineligible. Check the route to that next hop first.']
  },
  {
    id:'join',protocol:'Multicast',title:'One stream, two islands',
    task:'Deliver one stream from R1 to both receivers. Replicate packets only at R2.',
    heading:'Group membership',blurb:'Receivers join a group. Routers build a tree and copy traffic only onto joined branches.',
    controls:castControls(false,true),
    hint:'Have R3 join the same source and group as R4. Keep the R2–R3 multicast routing link enabled.',
    main:'Source-specific multicast (SSM)',
    learn:['One sender at 10.0.1.1 sends to group 232.1.1.1. A receiver specifies both the source and group using Internet Group Management Protocol version 3 (IGMPv3) on its local network.',
      'The last-hop router uses Protocol Independent Multicast (PIM) to send a Join toward the source. Shared segments only need one copy. At R2 the outgoing interface list determines which branches get a copy.',
      'Switch between Stream and Joins. Joins travel upstream and data travels downstream. The join is a control message, not a reply to a data packet. This source-specific tree uses no rendezvous point.'],
    refs:['SSM','PIM','IGMP'],quiz:['How many copies of this stream cross R1–R2 when both receivers join?',['One','Two','Zero'],0,'R2 replicates the packet where the tree branches.']
  },
  {
    id:'rpf',protocol:'Multicast',title:'Check the entrance',
    task:'Fix the reverse path check at R2 and deliver the stream to R3 only.',
    heading:'Reverse path check',blurb:'R2 expects data on the interface it would use to reach the source.',
    controls:castControls(true,false),
    hint:'Data arrives from R1, so R2 must look back toward R1 for the source. Leave the group at R4.',
    main:'Reverse path forwarding (RPF)',
    learn:['On this source-specific tree, R2 looks up 10.0.1.1, the sender. The corresponding interface must match the incoming data interface. An unexpected packet from R1 fails the reverse path forwarding check and is dropped before replication.',
      'The exercise injects one test packet on R1–R2 even during a mismatch. An incorrect route toward R4 points upstream joins the wrong way as well. Fix the route toward the source before checking downstream membership.',
      'Keep the receiver at R3 interested and remove R4’s membership. This is a one-way stream. Verify the incoming and outgoing interfaces in the multicast table.'],
    refs:['SSM','PIM'],quiz:['Which address drives the RPF lookup on this source-specific tree?',['Receiver address','Group address','Source address'],2,'Source-specific RPF selects the expected incoming interface using reachability toward the sender.']
  }
]
export const defaults=m=>Object.fromEntries(m.controls.map(c=>[c.key,c.value]))

