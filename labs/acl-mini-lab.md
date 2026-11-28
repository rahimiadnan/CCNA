# Mini lab — ACLs & wildcard masks deep dive

> Generated from `data/notes/acl.json` by `scripts/build_bundle.py`. Edit the JSON, not this file.

**Objective:** On a 3-router chain, block LAN1 from LAN2 with a standard ACL near the destination, allow LAN1 only web + ping to the server with an extended named ACL near the source, and lock R3's VTY lines to LAN2. Then break and fix it.  
**Time:** 30–40 min

## Addressing

| Device | Interface | IP / prefix | Connects to | Notes |
|---|---|---|---|---|
| R1 | G0/0 | `10.0.12.1/30` | R2 G0/0 | transit |
| R1 | G0/1 | `192.168.1.1/24` | SW1 → PC1 | LAN1 — extended ACL inbound here |
| R2 | G0/0 | `10.0.12.2/30` | R1 G0/0 | transit |
| R2 | G0/1 | `10.0.23.1/30` | R3 G0/0 | transit |
| R2 | G0/2 | `192.168.2.1/24` | SW2 → PC2 | LAN2 — standard ACL outbound here |
| R3 | G0/0 | `10.0.23.2/30` | R2 G0/1 | transit; VTY target |
| R3 | G0/1 | `192.168.3.1/24` | SW3 → SRV | server LAN |
| PC1 | NIC | `192.168.1.10/24` | SW1 | gateway 192.168.1.1 |
| PC2 | NIC | `192.168.2.10/24` | SW2 | gateway 192.168.2.1 |
| SRV | NIC | `192.168.3.100/24` | SW3 | gateway 192.168.3.1 |

## Tasks (no commands — work them out)

1. [ ] Cable the topology, configure every IP address in the table and bring the interfaces up. Set each host's default gateway.
2. [ ] Add static routes so every LAN can reach every other LAN: a default route on R1 (to R2) and on R3 (to R2), and two specific routes on R2 (to LAN1 and to the server LAN). Check that PC1, PC2 and SRV can all ping each other.
3. [ ] Policy 1 (standard ACL 10): hosts on LAN1 must NOT reach LAN2. All other traffic to LAN2 is allowed. Place it where a standard ACL belongs.
4. [ ] Policy 2 (extended NAMED ACL LAN1-TO-SRV): LAN1 may reach the server 192.168.3.100 ONLY with HTTP, HTTPS and ICMP. Any other traffic from LAN1 to the server is denied. All other LAN1 traffic is allowed. Place it where an extended ACL belongs.
5. [ ] Policy 3 (standard ACL 20): only LAN2 hosts may open a Telnet session to R3. Create a local user on R3 and use it for VTY login. [VERIFY in PT] Telnet is used because PT PCs have a Telnet client; use SSH in real life.
6. [ ] Predict, BEFORE testing: should PC2 be able to ping PC1? (Hint: think about the reply packet.)
7. [ ] Test every policy and read the match counters on each router.
8. [ ] Practise editing: insert a new line 35 (between 30 and 40) into LAN1-TO-SRV that denies FTP to the server explicitly, check where it appears, then delete it again and resequence the ACL. [VERIFY in PT]

## Solution

<details><summary>R1</summary>

```text
hostname R1
interface g0/0
 ip address 10.0.12.1 255.255.255.252
 no shutdown
interface g0/1
 ip address 192.168.1.1 255.255.255.0
 ip access-group LAN1-TO-SRV in
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.12.2
ip access-list extended LAN1-TO-SRV
 10 permit tcp 192.168.1.0 0.0.0.255 host 192.168.3.100 eq www
 20 permit tcp 192.168.1.0 0.0.0.255 host 192.168.3.100 eq 443
 30 permit icmp 192.168.1.0 0.0.0.255 host 192.168.3.100
 40 deny ip any host 192.168.3.100
 50 permit ip any any
! editing practice (ACL config mode):
!  35 deny tcp 192.168.1.0 0.0.0.255 host 192.168.3.100 eq ftp
!  no 35
! then in global config: ip access-list resequence LAN1-TO-SRV 10 10
```

</details>

<details><summary>R2</summary>

```text
hostname R2
interface g0/0
 ip address 10.0.12.2 255.255.255.252
 no shutdown
interface g0/1
 ip address 10.0.23.1 255.255.255.252
 no shutdown
interface g0/2
 ip address 192.168.2.1 255.255.255.0
 ip access-group 10 out
 no shutdown
ip route 192.168.1.0 255.255.255.0 10.0.12.1
ip route 192.168.3.0 255.255.255.0 10.0.23.2
access-list 10 deny 192.168.1.0 0.0.0.255
access-list 10 permit any
```

</details>

<details><summary>R3</summary>

```text
hostname R3
interface g0/0
 ip address 10.0.23.2 255.255.255.252
 no shutdown
interface g0/1
 ip address 192.168.3.1 255.255.255.0
 no shutdown
ip route 0.0.0.0 0.0.0.0 10.0.23.1
username admin secret LabPass1
access-list 20 permit 192.168.2.0 0.0.0.255
line vty 0 4
 login local
 transport input telnet
 access-class 20 in
```

</details>

## Verification

| Command | Expected output | What proves success |
|---|---|---|
| `PC1 browser http://192.168.3.100 and PC1> ping 192.168.3.100, then R1# show access-lists` | Web page loads, ping replies. Extended IP access list LAN1-TO-SRV   10 permit tcp 192.168.1.0 0.0.0.255 host 192.168.3.100 eq www (N matches)   30 permit icmp 192.168.1.0 0.0.0.255 host 192.168.3.100 (4 matches) | Policy 2 permits web and ICMP; counters rise on lines 10 and 30. |
| `PC1> ftp 192.168.3.100, then R1# show access-lists` | FTP times out.   40 deny ip any host 192.168.3.100 (N matches) | Everything else from LAN1 to the server hits line 40 and is dropped near the source. |
| `PC1> ping 192.168.2.10, then R2# show access-lists 10` | Request timed out. Standard IP access list 10   10 deny  192.168.1.0, wildcard bits 0.0.0.255 (4 matches)   20 permit any (N matches) | Policy 1 drops LAN1 traffic as it leaves R2 G0/2. PC2 → PC1 ping also fails: the REPLY has source 192.168.1.10 and is dropped on the way out of G0/2. |
| `PC2> telnet 10.0.23.2 and PC1> telnet 10.0.23.2, then R3# show access-lists 20` | PC2: 'Username:' prompt. PC1: connection refused/closed. Standard IP access list 20   10 permit 192.168.2.0, wildcard bits 0.0.0.255 (N matches) | `access-class 20 in` lets only LAN2 into the VTY lines. (PC1's Telnet passed R1 line 50 — the destination is not the server.) |
| `R1# show ip interface g0/1 \| include access list` |  Outgoing access list is not set  Inbound access list is LAN1-TO-SRV | The ACL is on the right interface in the right direction. |

## Break-Fix challenge

1. **Fault:** On R1 G0/1 replace `ip access-group LAN1-TO-SRV in` with `ip access-group LAN1-TO-SRV out`.  
   **Symptom:** PC1 can now FTP to the server. Counters on lines 10–40 stay at 0; only line 50 grows. `show ip interface g0/1` shows 'Outgoing access list is LAN1-TO-SRV'.
   <details><summary>Fix</summary>Outbound on G0/1 checks packets going TO LAN1 (source = server), so no line with source 192.168.1.0 ever matches. Use `no ip access-group LAN1-TO-SRV out` and `ip access-group LAN1-TO-SRV in`.</details>

2. **Fault:** On R2 run `no access-list 10`, then enter only `access-list 10 deny 192.168.1.0 0.0.0.255` (forget the permit).  
   **Symptom:** PC2 can ping its gateway 192.168.2.1 but NOTHING beyond R2 — not even the server. `show access-lists 10` shows only the deny line.
   <details><summary>Fix</summary>The implicit deny drops every reply entering LAN2. Add `access-list 10 permit any`. (Router-generated replies from 192.168.2.1 are not filtered by an outbound ACL.)</details>

3. **Fault:** On R3 replace ACL 20 with `access-list 20 permit 192.168.2.0 255.255.255.0` (a subnet mask instead of a wildcard).  
   **Symptom:** PC2 can no longer Telnet to R3. `show access-lists 20` shows something like 'permit 0.0.0.0, wildcard bits 255.255.255.0'. [VERIFY in PT]
   <details><summary>Fix</summary>255.255.255.0 as a wildcard means 'ignore the first 3 octets, last octet must be 0' — PC2 (.10) does not match. Use `access-list 20 permit 192.168.2.0 0.0.0.255`.</details>

4. **Fault:** In ACL LAN1-TO-SRV add `5 permit ip 192.168.1.0 0.0.0.255 any`.  
   **Symptom:** PC1 can FTP (and use anything) to the server again. Line 5 counter grows; lines 10–40 stop growing.
   <details><summary>Fix</summary>A broad permit ABOVE the specific deny wins first. Remove it with `no 5` (inside `ip access-list extended LAN1-TO-SRV`). Order rule: specific lines first, general lines last.</details>

