# Washroom use by customers and visitors of non-office uses

Researcher B, scoped pass, 2026-11-06. Trigger: owner "yes please" (top of `docs/04-decisions.md`, commit `c6ece49`), item (2): customers get a per-visit washroom rate from a published source, off until sourced.

Already in the repo, not re-researched: office workers 2.8 visits/day (sd 1.14, S20 Tabak Table 9.5 p. 122); WC use 155 s mean without queue, female × 1.22 (T17 Gwynne et al. 2019, airport, n = 502); Rawls 1988 total restroom time (WK8, brief §2c W2); SHASE-S206 office row (WK6, brief §2c W1).

Conventions as brief §2c: **[v]** read on the fetched page or PDF (some via the public r.jina.ai text proxy, open documents only); **[v-abs]** only the abstract / record; **[s]** search-engine summary only (at most **A** under the 2026-10-22 rule); **D** derived here, derivation stated; **A** assumption. New source ids **WK21–WK27**.

Sim dwell values used in the conversions below (spec §11.8 lines 1128, 1143): café `takeaway_s` 240 s, `dine_in_s` 1500 s; retail `dwell_s` 600 s; open space `dwell_s` 600 s, `takeaway_sit_s` 600 s.

## Sources

| id | Source | What it gives | Kind | Read |
|---|---|---|---|---|
| WK21 | Gleick, P. et al. (2003). *Waste Not, Want Not: The Potential for Urban Water Conservation in California*. Pacific Institute, Nov 2003. Appendix D "Details of Commercial and Industrial Assumptions, by End Use", p. 3 and Table D-2 p. 2 (https://pacinst.org/wp-content/uploads/2013/02/appendix_d3.pdf); Appendix E Table E-18 p. 14 (…/appendix_e3.pdf) | Restaurant: "An MWD case study of a Los Angeles restaurant reported 50 percent of visitors use the restroom (MWD 1992)". Retail: "A case study of Walmart indicates that 20 percent of visitors use the restroom (Eastern Municipal Water District 1995)". Toilet / urinal split 66 / 33 % (Vickers 2001, assumed). Table D-2: 0.34 toilet flushes per restaurant visitor, 0.13 per retail visitor (these are the 50 % and 20 % × 0.66, not independent). Appendix E: restaurant model uses 250 customers/day × 50 %; meal turnover 5 meals/seat/day | Measured case studies (one restaurant, one Walmart store), **third-hand**: originals (Metropolitan Water District of Southern California 1992; Eastern Municipal Water District 1995) not read; method, sample size, visit length and season unknown | [v] on the appendices; the appendix files are attributed to the 2003 report by host, date stamp (11/17/03) and content (A) |
| WK22 | Piha, S. & Räikkönen, J. (2017). When nature calls: The role of customer toilets in retail stores. *Journal of Retailing and Consumer Services* 36, 33–38. doi:10.1016/j.jretconser.2017.01.005 | Survey of 655 customers of a Finnish out-of-town department store; toilet use is associated with longer in-store time and higher spending. Shares: used the toilet once during the trip 44 %, twice or more 22 % (i.e. ≈ 66 % any use) | Self-report survey, one store, long out-of-town trips | Study, n and finding [v-abs] (IDEAS/RePEc record); the 44 % / 22 % only [s] (full text paywalled, not read) |
| WK23 | TRB ACRP Report 130 (2015; year not verified on the source). *Guidebook for Airport Terminal Restroom Planning and Design*. §2.4.1 Steps 3–4, Table 2-3 (https://crp.trb.org/acrp0715/wp-content/themes/acrp-child/documents/010/original/acrp_rpt_130.pdf) | "The general utilization rate planning standard = 50% to 60%" of passengers; dwell 1.5 min male, 2.0 min female per fixture; 50/50 sex split when unknown | **Planning assumption**, no sample reported | [v] (first half of the PDF text) |
| WK24 | SHASE-S206-2009 calculation parameters for 任意利用形態 (free-use buildings), as reproduced in the KOZO KEIKAKU DRA-CAD manual "トイレの適正器具数算定（任意利用型）" (https://www.kozo.co.jp/architecture/manual/dracad/2d/TOILETANY/TOILETANY.html) | 百貨店・量販店 (department store / mass retail): arrival rate in persons / (min × 100 persons present): male WC 0.080, urinal 0.300, washbasin 0.250; female WC 0.300, washbasin 0.350. Occupancy: male WC 240 s, urinal 30 s, female WC 90 s, washbasins 30 s. Users = floor area × design density × sex ratio | **Code / design-standard parameter** (Japanese society standard; underlying surveys reportedly from the 1975–84 period, WK25) | [v] on a vendor manual reproducing the standard, not the standard itself |
| WK25 | Kose, H. (2025-11-06). 空気調和・衛生工学会における「衛生器具の設置個数の決定」の現状と課題. MLIT council on toilet provision standards (https://www.mlit.go.jp/sogoseisaku/barrierfree/content/001967921.pdf) | Background: department stores are classed with offices as "free use"; the society survey data date from 昭和50年代 (1975–84); stations are "passing use" and have no fixture method; restaurants and parks have no row; re-survey listed as future work | Commentary on the standard | [v] via text proxy (text partly garbled) |
| WK26 | Scarcelli, J. & Almanza, B. (2021). Restaurant restrooms as they relate to kitchens. *Int. J. of Gaming Hospitality and Tourism* 1(1) (https://stockton.edu/light/documents/ijght_vol.1-no.1/restaurants_and_public_perception-10.14.21.pdf), citing Klara, R. (2004a) "The comfort zone", *Restaurant Business* 103(15) 14–16 | The often-quoted "three-fourths" of diners: "used by three-fourths of the dining public to assess the condition of the back of the house is the restroom". A **perception** statement from a trade magazine, not a use rate | Trade journal, no method | [v] |
| WK27 | Nippon Foundation (2021). Awareness survey of 18-year-olds (https://en.nippon-foundation.or.jp/news/articles/2021/20210622-59230.html); Public Restroom Company, "Park Restroom Design Considerations" (https://publicrestroomcompany.com/park-restroom-design-considerations/) | Parks: 14 % of 18-year-olds say they use park / footpath toilets (vs 57 % commercial-facility toilets), a general-population habit, not per park visit; vendor guide "about half of park visitors will use the restroom", no source | Self-report (general population) / vendor rule of thumb | [s] only; **not usable** |

Searched without a usable result: restaurant observation studies of per-patron restroom use; fast-food vs sit-down difference; BS 6465-1:2006 Annex B assumptions for shops and public toilets (standard paywalled; UK council guides found give fixture counts and a 50:50 sex split only); per-visit park or plaza toilet use; restaurant metered water studies giving flushes per cover (a 21-restaurant Japanese metering study, CIB, reports litres per customer only).

## Candidate values

Per-visit probability *p* that a customer uses a washroom. Office-rate and SHASE conversions use p = 1 − exp(−λ·t) (constant hazard over the dwell, **D**). Office λ = 2.8 visits / ≈ 8 h present ≈ 0.35 / h (brief §2c W1, **D**). SHASE department store λ: male (0.080 + 0.300) / 100 per min = 0.0038 / min ≈ 0.23 / h; female 0.300 / 100 per min ≈ 0.18 / h; 50:50 mean ≈ 0.20 / h (**D**, washbasin-only users excluded).

| User | Value | Basis | Kind | Context and limits |
|---|---|---|---|---|
| Restaurant patron | **0.50** per visit | WK21 (MWD 1992) | measured, single site, third-hand | One Los Angeles restaurant (type, meal length, n unknown); the water-model authors used it for all California restaurants |
| Restaurant patron | 0.75 | WK26 (Klara 2004a) | **not a use rate** | Perception of the "dining public"; reject |
| Café dine-in, 1500 s | 0.14 | office λ × 25 min | D | Lower bound: no meal or drink trigger |
| Café dine-in, 1500 s | 0.08 | SHASE dept-store λ × 25 min | D | Shopping, not eating; design density may deflate the per-person rate |
| Café takeaway, 240 s | 0.023 | office λ × 4 min | D | No source for takeaway / fast food |
| Café takeaway, 240 s | 0.013 | SHASE λ × 4 min | D | as above |
| Retail shopper (big box) | **0.20** per visit | WK21 (EMWD 1995, Walmart) | measured, single site, third-hand | One Walmart store; visit length unknown (big-box trips are long) |
| Retail shopper (department store) | ≈ 0.66 any use (0.44 once, 0.22 twice+) | WK22 | self-report, n = 655, one store; [s] | Out-of-town department store, long trips; the paper's own point is that toilet users stay longer, so this mixes cause and effect |
| Retail shopper, 600 s | 0.057 | office λ × 10 min | D | Small-shop visit as the sim models it |
| Retail shopper, 600 s | 0.033 | SHASE dept-store λ × 10 min | D | Only per-person-hour retail rate found (code parameter, 1975–84 Japan) |
| Airport passenger | 0.50–0.60 | WK23 | planning assumption | Shown only as an upper-context proxy: dwell 1–2 h and travel |
| Park / plaza visitor | none | — | no source found | WK27 values unusable (general habit; unsourced vendor rule) |
| Park visitor, 600 s | 0.057 | office λ × 10 min | D | Only if the owner wants park use on before a source exists |

Washroom use duration:

| Value | Basis | Kind |
|---|---|---|
| 155 s mean, female × 1.22 (≈ 189 s) | T17 Gwynne et al. 2019, airport, n = 502 (already in spec §2) | measured, public building |
| Women 152.5–180.6 s, men 83.6–112.5 s total time in restroom | WK8 Rawls 1988, US airport, rest area, arena, conference centre; 224 F / 230 M | measured, public buildings [v-abs] |
| Male 90 s, female 120 s per fixture | WK23 ACRP 130 | planning assumption |
| Dept store: male WC 240 s, urinal 30 s, female WC 90 s | WK24 SHASE-S206-2009 | code parameter (Japan) |

No source gives a café-, retail- or park-specific duration.

## Recommended defaults

The measured figures are per visit and much higher than any dwell-proportional rate (restaurant 0.50 against 0.08–0.14 at the office or SHASE rate). Eating or drinking, and the visit itself, seem to trigger use, so a rate × dwell model is a lower bound. Each default below is either a per-visit measured figure (where one exists for a comparable use) or a stated derivation.

| User type | Recommended p per visit | Grade | Uncertainty band | Why |
|---|---|---|---|---|
| Café dine-in customer (`dine_in_s` 1500 s) | **0.50** | measured, WK21 (single site, third-hand) | 0.14 – 0.50 | The only per-visit figure for eating-out customers. WK21 is a full restaurant; a 25-min café sit is shorter, so the true café value may be lower, down to the office rate × dwell, 0.14 (D). An intermediate value (e.g. 0.40) would be a judgement (A), not offered as the default |
| Café takeaway customer (`takeaway_s` 240 s) | **0.02** | D (office λ × 4 min) | 0.01 – 0.05 | No source for takeaway or fast food |
| Retail customer (`dwell_s` 600 s, small shop) | **0.06** | D (office λ × 10 min) | 0.03 – 0.20 | Low end SHASE (WK24, D); high end the measured big-box 0.20 (WK21). For a big-box or department store use 0.20 |
| Open-space visitor (`dwell_s` 600 s) and takeaway sitter (`takeaway_sit_s` 600 s) | **off** (no source); if wanted, 0.06 | A / D | 0 – 0.06+ | No park or plaza source found. 0.06 = office λ × 10 min (D). Also needs an access rule: which washroom a park visitor may use |
| Duration, all customers | **155 s, female × 1.22** (T17, as for offices) | measured | Rawls 1988 men 84–113 s, women 153–181 s | T17 is already public-building data (airport); nothing customer-specific found |

Sex split: 50:50 when unknown (VBBL 3.7.2.2.(1), brief §2c W3; ACRP 130 WK23).

No default is adjusted by judgement: each is a measured per-visit figure (WK21) or the S20 office rate × the sim's dwell (D). All defaults should be tested by calibration on observed washroom-door counts (spec §2, owner 2026-10-18 rule: calibrate only on observables).

## What remains unknown

- **No peer-reviewed observation** of washroom use per restaurant, café or retail visit was found. The two measured figures (WK21) are single-site water-utility case studies, read only as quoted; their method and visit lengths are unknown. Primary reports (MWD 1992, EMWD 1995) not located online.
- **Fast-food vs sit-down**: no source.
- **Dependence on dwell**: no source gives use probability as a function of visit length for customers; the dwell-proportional values are derivations.
- **Parks, plazas, pocket parks**: no per-visit source; nor any rule for which washroom an open-space visitor may use (public café WC with or without purchase).
- **Customer-specific duration**: none; T17 / Rawls are general public-building data.
- **Piha & Räikkönen percentages** are [s]; the full text would confirm 44 % / 22 % and the time-in-store split.
- **BS 6465-1:2006 Annex B** (UK public-toilet provision method) may contain shopper / visitor usage assumptions; paywalled, not read.
- **Japan, 1975–84**: the SHASE retail rates are old, Japanese and defined over a design density, so the per-person rate depends on that density (not given on the page read).
- **Vancouver transfer** of every value is **A**.

## Flag for the owner (not fixed here)

The KOZO reproduction of SHASE-S206-2009 (WK24) gives the **office** row as male WC 0.130, urinal 0.600, female WC 0.600 arrivals per (min × 100) and occupancy 300 / 30 / 90 s. The values recorded in brief §2c W1 / W2 as the SHASE-S206-2019 office row (0.600 / 0.800 / 1.000 and 360 / 45 / 180 s, WK6, "tentative mapping") are identical to KOZO's **hospital ward** row. Probably a row-mapping error in WK6 (an edition change 2009 → 2019 is possible). The spec uses Tabak (S20) for office rates, so no simulated value changes; the brief's derived peak / mean factors (≈ 2.4 men, ≈ 1.7 women) would.
