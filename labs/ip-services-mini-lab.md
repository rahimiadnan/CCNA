# Mini lab — IP services: DHCP, DNS, NTP, SNMP, Syslog deep dive

> Generated from `data/notes/ip-services.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** R1 is the DHCP server, NTP master, SNMP agent and a syslog client; R2 relays DHCP for LAN2 and syncs time from R1. Then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `192.168.1.1/24` | SW1 → SRV | server LAN |
| R1 | G0/1 | `10.0.12.1/30` | R2 G0/1 | DHCP server address for the relay |
| R2 | G0/1 | `10.0.12.2/30` | R1 G0/1 |  |
| R2 | G0/0 | `192.168.2.1/24` | SW2 → PC2, PC3 | relay (helper) here |
| SRV | NIC | `192.168.1.100/24` | SW1 | gateway 192.168.1.1 |
| PC2 | NIC | `DHCP` | SW2 |  |
| PC3 | NIC | `DHCP` | SW2 |  |

## Tasks (no commands — work them out)

1. [ ] Cable the topology and configure the static IP addresses in the table. Give SRV its address and gateway.
2. [ ] Routing: on R1 a static route to 192.168.2.0/24 via R2; on R2 a default route via R1. Check that R2 can ping SRV.
3. [ ] On R1, create a DHCP pool for LAN2: exclude 192.168.2.1 to 192.168.2.10, default gateway 192.168.2.1, DNS server 192.168.1.100, domain ccna.lab.
4. [ ] Make R2 relay DHCP for LAN2. Set PC2 and PC3 to DHCP and check that they get addresses from .11 upwards with the right gateway and DNS server.
5. [ ] NTP: make R1 an authoritative time source at stratum 4 and make R2 an NTP client of R1. Predict R2's stratum, then verify.
6. [ ] Syslog: on SRV turn on the Syslog service. Make R1 and R2 send log messages up to and including severity 5 to SRV, with timestamps. Shut and un-shut an interface and check the messages on SRV. [VERIFY in PT]
7. [ ] SNMP: on R1 create a read-only SNMPv2c community CCNA-RO and set the location and contact.
8. [ ] DNS: on SRV turn on DNS and add an A record srv.ccna.lab → 192.168.1.100. On R2 point to SRV as name server and ping srv.ccna.lab. [VERIFY in PT]

## Solution

<details><summary>R1</summary>

```text
hostname R1
interface g0/0
 ip address 192.168.1.1 255.255.255.0
 no shutdown
interface g0/1
 ip address 10.0.12.1 255.255.255.252
 no shutdown
ip route 192.168.2.0 255.255.255.0 10.0.12.2
ip dhcp excluded-address 192.168.2.1 192.168.2.10
ip dhcp pool LAN2
 network 192.168.2.0 255.255.255.0
 default-router 192.168.2.1
 dns-server 192.168.1.100
 domain-name ccna.lab
ntp master 4
service timestamps log datetime msec
logging host 192.168.1.100
logging trap notifications
snmp-server community CCNA-RO ro
snmp-server location KL-Lab-Rack1
snmp-server contact noc@ccna.lab
```

</details>

<details><summary>R2</summary>

```text
hostname R2
interface g0/1
 ip address 10.0.12.2 255.255.255.252
 no shutdown
interface g0/0
 ip address 192.168.2.1 255.255.255.0
 ip helper-address 10.0.12.1
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.12.1
ntp server 10.0.12.1
service timestamps log datetime msec
logging host 192.168.1.100
logging trap notifications
ip domain-lookup
ip name-server 192.168.1.100
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `PC2> ipconfig /all` | IPv4 Address: 192.168.2.11 Subnet Mask: 255.255.255.0 Default Gateway: 192.168.2.1 DNS Servers: 192.168.1.100 | DORA worked through the relay; the first free address after the exclusions (.11) was leased. [VERIFY in PT] PT shows these in the IP Configuration window. |
| `R1# show ip dhcp binding` | IP address    Client-ID/Hardware address  Lease expiration  Type 192.168.2.11   ....             ...        Automatic 192.168.2.12   ....             ...        Automatic | The server on R1 leased two addresses from pool LAN2 (chosen by the giaddr 192.168.2.1). |
| `R2# show ntp status` | Clock is synchronized, stratum 5, reference is 10.0.12.1 | R2 is an NTP client of R1: R1 stratum 4 + 1 = 5. Sync can take a few minutes. |
| `R2# show ntp associations` |  address     ref clock    st  when  poll reach delay offset  disp *~10.0.12.1    127.127.1.1   4   ... | `~` configured, `*` selected peer; R1 is stratum 4 using its own clock (127.127.1.1). |
| `R1# show logging` | Trap logging: level notifications, ... messages lines logged   Logging to 192.168.1.100 (udp port 514, ...) | Syslog server destination and level 5 (0–5 sent). SRV's Syslog list shows the %LINK-3-UPDOWN and %LINEPROTO-5-UPDOWN messages. |

## Break-Fix challenge

1. **Fault:** On R2 move `ip helper-address 10.0.12.1` from G0/0 to G0/1.  
   **Symptom:** PC2/PC3 cannot renew: after `ipconfig /release` + `/renew` they get 169.254.x.x (APIPA). `show ip dhcp binding` on R1 shows no new leases.
   <details><summary>Fix</summary>The relay must sit where the client broadcasts arrive: `no ip helper-address 10.0.12.1` on G0/1, `ip helper-address 10.0.12.1` on G0/0.</details>

2. **Fault:** On R1 change the pool to `network 192.168.20.0 255.255.255.0`.  
   **Symptom:** Clients get 169.254.x.x. The relay forwards the Discover with giaddr 192.168.2.1, but R1 has no pool for that subnet, so it never sends an Offer.
   <details><summary>Fix</summary>The pool network must match the subnet of the relay's giaddr: `network 192.168.2.0 255.255.255.0`.</details>

3. **Fault:** On R1 replace the exclusion with `ip dhcp excluded-address 192.168.2.1 192.168.2.254`.  
   **Symptom:** New clients get 169.254.x.x; `show ip dhcp pool` shows 0 leased and no free addresses. [VERIFY in PT] exact counters.
   <details><summary>Fix</summary>Exclude only the static range: `no ip dhcp excluded-address 192.168.2.1 192.168.2.254`, then `ip dhcp excluded-address 192.168.2.1 192.168.2.10`.</details>

4. **Fault:** On R2 replace the NTP server with `ntp server 10.0.12.5`.  
   **Symptom:** `show ntp status` on R2: 'Clock is unsynchronized, stratum 16, no reference clock'. Log timestamps drift.
   <details><summary>Fix</summary>Point NTP at a reachable server: `no ntp server 10.0.12.5`, `ntp server 10.0.12.1`.</details>

