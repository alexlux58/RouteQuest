# RouteQuest expansion brief

## Optimized prompt

Extend my existing RouteQuest browser game with a **Protocols** section. Preserve the routing campaign, saved progress, topology editor and convergence replay. Keep the new labs playable from the local server and in the standalone HTML file. Use private and documentation addresses and simulated traffic throughout.

Teach DNS, DHCPv4, zero-touch provisioning (ZTP), Ethernet switching, VLANs, classic and rapid spanning tree, MACsec and VXLAN. Include a final challenge that follows one unconfigured switch all the way to a verified configuration.

Build every lab around one observable transaction. Give me a working example and a broken challenge. Let me change one setting, predict a result, move forward or backward one event at a time and inspect what each participant learned. Show the request and the return path. Compare my last two configurations at their first observable difference, including fields and table entries. Explain which state is local, which message crosses the wire and why the next device acts.

- **DNS** should distinguish the stub, recursive resolver, root, top-level domain and zone authority. Include full and minimized questions, referrals, glue, records, time to live, negative caching and TCP fallback.
- **DHCP and ZTP** should trace a local and a relayed lease, display the actual option set for each modeled message, follow renewal and rebinding and test expiry. Explain why client class, requested options, offered options, name resolution and a separate trust decision determine whether provisioning succeeds.
- **Layer 2** should compute source learning, known and flooded forwarding, aging and moves. Show access ports, trunks, native classification, routing between subnets, root election, path selection, port roles and failure recovery.
- **MACsec and VXLAN** should show what the endpoints and transit network can see. Include association state, directional validation counters, inner and outer addressing, tunnel membership, remote MAC discovery, encapsulation size and both directions of underlay reachability.

Give each challenge a hint, a checkable objective, a question with feedback and one-time XP. Provide an in-depth guide with primary references, a useful Wireshark display filter and a capture point. Distinguish illustrative defaults and vendor examples from protocol requirements. Test every repair, phone layouts, the offline file and the original game.

## Design recommendations used in this build

1. **Start with a successful trace.** In the DNS lab, compare a repeat at 30 seconds with one at 180 seconds. Watch the answer expire before the delegation. A short trace can mean the cache is working.
2. **Locate the first changed event.** Change one setting and use Compare. Fix the earliest broken dependency before moving downstream. If two traces are identical, check whether your selected setting applies to that transaction.
3. **Make delivery and correctness separate goals.** A flooded Ethernet frame can arrive even when a single unicast copy was required. A valid DHCP lease can exist with no usable boot instructions.
4. **Use the final challenge as the practical exam.** Restore VLAN membership, relay information, boot discovery, a usable DNS name and trusted data. Check the same exchange on the access and server-facing sides.
5. **Keep platform assumptions visible.** The option 43 example is a fictional vendor format. The secure and legacy clients are separate teaching profiles. The guides identify reference behavior and the decisions compressed into a single step.

## Follow-on ideas

- Add a passive, offline exercise matching a sanitized capture supplied by the learner to the simulated events. Preserve the difference between a capture observation and an inferred device state.
- Add a second overlay lab for route-target import, distributed gateways and routing between virtual networks.

The nine guided labs retain their original diagrams. The new Enterprise workspace supports editable devices, access and trunk settings, a separate saved graph, and step-by-step service traffic. Single tests start with fresh learned state. [Live](http://127.0.0.1:4173/#sandbox-live) runs multiple clients on that map with persistent leases, DNS caches, MAC learning and in-flight changes. The [Busy branch exercise](./README.md#catch-three-dns-queries-in-flight) shows where to cut a link and how to trace a failed return path. All traffic is simulated.
