# Hardware Compatibility List

Tracks real-hardware test status for every keyboard revision in Gauss (**72** models across **127** hardware revisions).

> [!IMPORTANT]
> Currently, only the **Akko MOD007S V3 HE / MOD007 Year of the Dragon V2 (`dev_id 2704`)** is 100% tested and proven on real hardware. All other boards are **Untested** and staged strictly as config-only profiles.

## Status Legend

| Status | Meaning |
| --- | --- |
| ✅ **Proven** | 100% tested on real hardware; all core features (actuation, RT, DKS/MT/TGL/SOCD, keymap, macros, RGB, calibration, live travel) verified working. |
| 🟡 **Partial** | Connects and reads/writes basic settings, but some features or key bindings need fixes (details in **Notes**). |
| ⬜ **Untested** | Protocol/layout metadata is staged from the Rongyuan catalog, but has **not** been tested on physical hardware yet. |
| ❌ **Incompatible** | Known not to work or uses an unsupported transport/protocol. |

Want to test your board? Follow the step-by-step checklist in **[TESTING.md](TESTING.md)** and submit a **[Keyboard Test Report on GitHub](https://github.com/ItzBrooksFTW/gauss/issues/new/choose)** (or click the **Report Issue** button inside Gauss to auto-fill your `dev_id`, firmware version, and `VID:PID`).

**Summary:** `1` Proven · `0` Partial · `126` Untested · `0` Incompatible (`72` Models / `127` Hardware Revisions)

---

## Proven & Tested (1)

| dev_id | Model | Variant | Form Factor | Layout | VID:PID | Hybrid MX | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `2704` | Akko MOD007S V3 HE / MOD007 Year of the Dragon V2 | V509 | 75% | ISO | `0x3151:0x5029` | — | ✅ Proven | 100% tested and proven on real hardware (`AT32F405`, stock V509 firmware). |

---

## Staged — Enabled by Default, Untested (1)

Matched automatically in Gauss without enabling the **Experimental HE Boards** toggle, but not yet verified on physical hardware.

| dev_id | Model | Variant | Form Factor | Layout | VID:PID | Hybrid MX | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `3900` | 5087 V5 HE | — | TKL | ANSI | `0x38EE:0x0001` | — | ⬜ Untested | First staged `ry5088` template; config-only. |

---

## Experimental HE Boards — Untested (125)

Opt-in via the **Experimental HE Boards** toggle (Connect screen or **App Settings**). Strictly matched by firmware `dev_id`, config-only (no flashing).

### Akko (75)

| dev_id | Model | Variant | Form Factor | Layout | VID:PID | Hybrid MX | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `847` | MOD007B V3 HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1304` | MOD007PC-CX | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1367` | MOD007B-HE | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1477` | 5087S JP | — | TKL | JIS | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1491` | 5087B HE | — | TKL | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1498` | MOD007B ISO HE | — | 75% | ISO | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1500` | MOD007B ISO HE | — | 75% | ISO | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1540` | 3061S HE US | — | 60% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1570` | MOD007S HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested | MOD007 V3 HE Year of the Dragon V1 (Cream Yellow switches, legacy `yc3121`). |
| `1574` | 5075S HE JP | — | 75% | JIS | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1579` | MOD007 ISO HE | — | 75% | ISO | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1583` | MOD007PC-CX | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1584` | MOD007B-HE | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1637` | MOD007B HE PC | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1696` | MOD007B HE | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1697` | MOD007B ISO HE | — | 75% | ISO | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1778` | MOD007B ISO HE | — | 75% | ISO | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1783` | 3061S HE | — | 60% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1791` | 3061S HE | — | 60% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1878` | 3061S BR HE | — | 60% | ISO | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1890` | 5075B HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `2043` | 3061S ISO HE | — | 60% | ISO | `0x3151:0x4035` | — | ⬜ Untested |  |
| `2453` | MOD007 V5 HE | SoC | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2683` | MOD007S V3-HE | — | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2743` | RAY68 | — | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2782` | TAC75 HE | — | 75% | ANSI | `0x3151:0x502D` | — | ⬜ Untested |  |
| `2807` | 5075 V3 HE | Tri-Mode · RY1049 | 75% | ANSI | `0x3151:0x502F` | — | ⬜ Untested |  |
| `2829` | 5087 V3 HE | Tri-Mode · #2829 | TKL | ANSI | `0x3151:0x502F` | — | ⬜ Untested |  |
| `2839` | MOD007 V5 HE | Tri-Mode | 75% | ANSI | `0x3151:0x502F` | — | ⬜ Untested |  |
| `2871` | MOD007B V3-HE(US) | — | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2872` | MOD007B V3-HE ISO | — | 75% | ISO | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2924` | RAY68 | Wired | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3052` | FUN60 KizunaAI SE | — | 60% | JIS | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3113` | MOD007 V5 HE | Wired | 75% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3129` | 5075 V3 HE | Wired | 75% | ANSI | `0x3151:0x502D` | — | ⬜ Untested |  |
| `3131` | 5087 V3 HE | Wired | TKL | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3160` | MOD007B HE | Rev B · Tri-Mode | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `3161` | MOD007B HE | Rev C · Tri-Mode | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `3162` | MOD68 | Tri-Mode | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3163` | MOD68 | Wired | 65% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3187` | FUN87 KizunaAI PE | — | TKL | JIS | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3300` | M1 V5 HE | — | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3321` | MOD007S V3-HE US | — | 75% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3322` | MOD007S V3-HE UK | — | 75% | ISO | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3341` | MOD68 ISO | Tri-Mode | 65% | ISO | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3357` | 5075 V3 HE | Tri-Mode | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3359` | 5087 V3 HE | Tri-Mode · #3359 | TKL | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3378` | MOD68 ISO | Wired · V500 | 65% | ISO | `0x38EE:0x0009` | — | ⬜ Untested |  |
| `3397` | MOD68 | Tri-Mode · V400 | 65% | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3401` | MOD007 V5 HE | Rev B · Tri-Mode · V500 | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3402` | MOD007 V5 HE | Rev B · Wired · V500 | 75% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3424` | 5087 V3 TMR | — | TKL | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3640` | 5087 V5 HE | Tri-Mode | TKL | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3643` | 5075 V5 HE | Tri-Mode · RY1049 | 75% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3773` | 5108 V5 HE | Tri-Mode | 100% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3779` | 5075 V5 HE | Tri-Mode | 75% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3782` | 5087 V5 HE | Tri-Mode · RY1049 | TKL | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3785` | 5075 V5 TMR | Tri-Mode | 75% | ISO | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `3791` | 5087 V5 TMR | Tri-Mode | TKL | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3800` | 5075 V5 TMR | Tri-Mode · RY1049 | 75% | ANSI | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `3813` | 5087 V5 TMR | Rev B · Tri-Mode | TKL | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3815` | MOD68 HE | Tri-Mode | 65% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3820` | MOD68 HE | Wired | 65% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3827` | 5087 V5 TMR ISO | — | TKL | ISO | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3842` | MOD007 V5 TMR | — | 75% | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3869` | 5108 V5 HE | Rev B · Tri-Mode | 100% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3951` | 5075 V5 HE-B | — | 75% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3956` | 5098 V5 HE | — | 98% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3964` | 5075 V5 HE ISO | Tri-Mode | 75% | ISO | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `4060` | 5075 V5 HE ISO | Rev B · Wired | 75% | ISO | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `4134` | 5075 V5 HE | ARGB · Wired · V400 | 75% | ISO | `0x39AB:0x9016` | — | ⬜ Untested |  |
| `4208` | 5098 V5 TMR | — | 98% | ANSI | `0x38EE:0x0040` | Yes | ⬜ Untested |  |
| `4341` | MOD007 PC HE | — | 75% | ANSI | `0x38EE:0x0040` | — | ⬜ Untested |  |
| `4466` | 5075 V5 HE ISO | Rev D · Tri-Mode | 75% | ISO | `0x38EE:0x0040` | — | ⬜ Untested |  |
| `4467` | 5075 V5 HE ISO | Rev C · Tri-Mode | 75% | ISO | `0x38EE:0x0040` | — | ⬜ Untested |  |

### MonsGeek (48)

| dev_id | Model | Variant | Form Factor | Layout | VID:PID | Hybrid MX | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `1325` | M1 HES | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1400` | M3W HES | — | TKL | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1433` | MG75S | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1453` | M1W HE | — | 75% | ANSI | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1499` | M1W ISO HE | — | 75% | ISO | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1501` | M1 ISO HE | — | 75% | ISO | `0x3151:0x4015` | — | ⬜ Untested |  |
| `1604` | M1W HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1674` | MG75S HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1777` | M1W ISO HE | — | 75% | ISO | `0x3151:0x4035` | — | ⬜ Untested |  |
| `1937` | MG75B HE | — | 75% | ANSI | `0x3151:0x4035` | — | ⬜ Untested |  |
| `2247` | M1 V5 TMR | SoC · #2247 | 75% | ANSI | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `2299` | FUN60 | — | 60% | ANSI | `0x3151:0x502E` | — | ⬜ Untested |  |
| `2304` | FUN60 PRO | Wired · #2304 | 60% | ANSI | `0x3151:0x502D` | — | ⬜ Untested |  |
| `2305` | FUN60 PRO | — | 60% | ANSI | `0x3151:0x502F` | — | ⬜ Untested |  |
| `2306` | FUN60 MAX | — | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2307` | FUN60 Ultra | TMR | 60% | ANSI | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `2352` | FUN60 Ultra | Wired · TMR | 60% | ANSI | `0x3151:0x5029` | Yes | ⬜ Untested |  |
| `2381` | FUN60 Ultra | Wired | 60% | ANSI | `0x3151:0x502D` | — | ⬜ Untested |  |
| `2387` | FUN60 Ultra | — | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2464` | FUN60 PRO | Wired · #2464 | 60% | ANSI | `0x3151:0x502D` | — | ⬜ Untested |  |
| `2536` | M1 V5 TMR | Tri-Mode | 75% | ISO | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `2600` | FUN60 PRO | Wired · #2600 | 60% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `2679` | M1 V5 TMR | SoC · #2679 | 75% | ANSI | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `2721` | Verve68 | — | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2785` | FUN60 PRO | Tri-Mode | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2811` | FUN68 | Tri-Mode | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2819` | M1 V5 HE | — | 75% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2845` | M2 V5 HE | — | 98% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2874` | M3 V5 HE | — | TKL | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2949` | M1 V5 TMR | Tri-Mode | 75% | ANSI | `0x3151:0x5030` | Yes | ⬜ Untested |  |
| `3091` | FUN68 | Wired | 65% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3099` | Verve68 | Wired · #3099 | 65% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3269` | Shine68 | Tri-Mode | 65% | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `3270` | Shine68 | Wired | 65% | ANSI | `0x38EE:0x0009` | — | ⬜ Untested |  |
| `3299` | FUN60 MAX | Tri-Mode · #3299 | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3429` | FUN68 ISO | — | 65% | ISO | `0x38EE:0x0009` | — | ⬜ Untested |  |
| `3460` | Verve68T | — | 65% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3463` | Verve68 | Wired · #3463 | 65% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
| `3722` | FUN60 PRO ISO | Rev B · Tri-Mode | 60% | ISO | `0x3151:0x5030` | — | ⬜ Untested |  |
| `3853` | FUN60 Ultra TMR | — | 60% | ANSI | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `3906` | FUN60 MAX | Tri-Mode · #3906 | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `4088` | FUN87 HE | — | TKL | ANSI | `0x38EE:0x0001` | — | ⬜ Untested |  |
| `4158` | M1 V5 TMR ISO | Tri-Mode | 75% | ISO | `0x38EE:0x0001` | Yes | ⬜ Untested |  |
| `4180` | FUN60 Pro JP | — | 60% | JIS | `0x39AB:0x9016` | — | ⬜ Untested |  |
| `4211` | M1 V5 TMR ISO | Rev B · Tri-Mode · V400 | 75% | ISO | `0x38EE:0x0040` | Yes | ⬜ Untested |  |
| `4212` | M1 V5 TMR | Rev C · Tri-Mode · V400 | 75% | ANSI | `0x38EE:0x0040` | Yes | ⬜ Untested |  |
| `4294` | FUN60 PRO | Rev D · Wired | 60% | ANSI | `0x39AB:0x9016` | — | ⬜ Untested |  |
| `4372` | FUN60 PRO ISO | Wired | 60% | ISO | `0x38EE:0x0040` | — | ⬜ Untested |  |

### Veekos (2)

| dev_id | Model | Variant | Form Factor | Layout | VID:PID | Hybrid MX | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `2832` | Shine60 | — | 60% | ANSI | `0x3151:0x5030` | — | ⬜ Untested |  |
| `2836` | Shine60 | Wired | 60% | ANSI | `0x3151:0x5029` | — | ⬜ Untested |  |
