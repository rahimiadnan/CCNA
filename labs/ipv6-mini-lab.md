# Mini lab — IPv6 deep dive

> Generated from `data/notes/ipv6.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** Build a two-router IPv6 network: static and EUI-64 addresses, SLAAC hosts, static routes including a link-local next hop and a default route. Then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `2001:db8:1:1::1/64` | SW1 → PC1 | LAN1, static address |
| R1 | G0/1 | `2001:db8:12::1/64` | R2 G0/1 | link-local fe80::1 |
| R2 | G0/1 | `2001:db8:12::2/64` | R1 G0/1 | link-local fe80::2 |
| R2 | G0/0 | `2001:db8:2:2::/64 eui-64` | SW2 → PC2 | LAN2, EUI-64 |
| R2 | Lo0 | `2001:db8:ffff::1/128` | — | 'Internet' test address |
| PC1 | NIC | `SLAAC (2001:db8:1:1::/64)` | SW1 | IPv6 auto config |
| PC2 | NIC | `SLAAC (2001:db8:2:2::/64)` | SW2 | IPv6 auto config |

## Tasks (no commands — work them out)

1. [ ] Cable the topology and bring the interfaces up.
2. [ ] Enable IPv6 routing on both routers.
3. [ ] Configure R1's addresses as in the table, and set the link-local address of the R1–R2 link to fe80::1 on R1 and fe80::2 on R2.
4. [ ] On R2, configure the LAN2 address using EUI-64 and the loopback as a /128. Predict R2's LAN2 address from its G0/0 MAC address before you look.
5. [ ] Set PC1 and PC2 to automatic (SLAAC). Check that each PC got an address in its LAN prefix and that its gateway is the router's LINK-LOCAL address.
6. [ ] On R1, add a default route to R2 using R2's link-local address as the next hop.
7. [ ] On R2, add a network route to LAN1 using R1's global address as the next hop.
8. [ ] Test: PC1 → PC2 and PC1 → 2001:db8:ffff::1 must work.
9. [ ] Read the routing tables and NDP tables on both routers and explain every C, L and S entry.

## Solution

<details><summary>R1</summary>

```text
hostname R1
ipv6 unicast-routing
interface g0/0
 ipv6 address 2001:db8:1:1::1/64
 no shutdown
interface g0/1
 ipv6 address 2001:db8:12::1/64
 ipv6 address fe80::1 link-local
 no shutdown
ipv6 route ::/0 g0/1 fe80::2
```

</details>

<details><summary>R2</summary>

```text
hostname R2
ipv6 unicast-routing
interface g0/1
 ipv6 address 2001:db8:12::2/64
 ipv6 address fe80::2 link-local
 no shutdown
interface g0/0
 ipv6 address 2001:db8:2:2::/64 eui-64
 no shutdown
interface loopback0
 ipv6 address 2001:db8:ffff::1/128
ipv6 route 2001:db8:1:1::/64 2001:db8:12::1
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `R2# show ipv6 interface brief` | GigabitEthernet0/0 [up/up]   FE80::<EUI-64 of the G0/0 MAC>   2001:DB8:2:2:<EUI-64 of the G0/0 MAC> GigabitEthernet0/1 [up/up]   FE80::2   2001:DB8:12::2 | EUI-64 built the LAN2 interface ID from the MAC (FFFE in the middle, 7th bit flipped); manual link-local fe80::2 is in use. |
| `PC1> ipconfig /all` | IPv6 Address: 2001:DB8:1:1:<interface ID> Link-local IPv6 Address: FE80::<interface ID> Default Gateway: FE80::<R1 G0/0 link-local> | SLAAC worked: prefix from R1's RA; the default gateway is R1's link-local address. [VERIFY in PT] layout of the PC output. |
| `R1# show ipv6 route` | S  ::/0 [1/0]   via FE80::2, GigabitEthernet0/1 C  2001:DB8:1:1::/64 [0/0] L  2001:DB8:1:1::1/128 [0/0] C  2001:DB8:12::/64 [0/0] L  2001:DB8:12::1/128 [0/0] | Default route via a link-local next hop with exit interface; connected /64s and local /128s. |
| `R2# show ipv6 neighbors` | FE80::1    ... REACH Gi0/1 2001:DB8:12::1 ... REACH Gi0/1 | NDP (not ARP) resolved R1's MAC addresses. |
| `PC1> ping 2001:db8:ffff::1` | Reply from 2001:DB8:FFFF::1 ... | End-to-end routing through the default route and R2's return route to LAN1. |

## Break-Fix challenge

1. **Fault:** On R1 enter `no ipv6 unicast-routing`.  
   **Symptom:** R1 stops forwarding IPv6 and stops sending RAs. PC1 cannot reach PC2; after the RA lifetime PC1 loses its global address/gateway. Static routes stay in the config. [VERIFY in PT]
   <details><summary>Fix</summary>`ipv6 unicast-routing` on R1. It is OFF by default on Cisco routers.</details>

2. **Fault:** On R1 replace the default route with `ipv6 route ::/0 fe80::2` (no interface).  
   **Symptom:** IOS rejects the command: '% Interface has to be specified for a link-local nexthop'. No default route → PC1 cannot reach LAN2 or the loopback.
   <details><summary>Fix</summary>A link-local next hop is not unique to one link: `ipv6 route ::/0 g0/1 fe80::2`.</details>

3. **Fault:** On R2 replace the LAN1 route with `ipv6 route 2001:db8:1::/64 2001:db8:12::1` (subnet ID typo).  
   **Symptom:** PC1 → PC2 fails: the request arrives at PC2, but R2 has no route back to 2001:db8:1:1::/64. `show ipv6 route` on R2 shows 2001:DB8:1::/64 instead.
   <details><summary>Fix</summary>`no ipv6 route 2001:db8:1::/64 2001:db8:12::1`, then `ipv6 route 2001:db8:1:1::/64 2001:db8:12::1`. Read every hextet of a prefix carefully.</details>

4. **Fault:** Give PC2 the static address 2001:db8:2:2::1/64, then add `ipv6 address 2001:db8:2:2::1/64` on R2 G0/0.  
   **Symptom:** DAD on R2 detects the duplicate: a %IPV6_ND-4-DUPLICATE message and the address shown as [DUP] in `show ipv6 interface g0/0`. R2 does not use that address. [VERIFY in PT]
   <details><summary>Fix</summary>Remove the duplicate (`no ipv6 address 2001:db8:2:2::1/64` on R2) or give PC2 a different address.</details>

