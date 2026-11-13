//#region \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
//#endregion
//#region packages/sim-core/src/programmes/views.ts
/** The number of a scalar Val. */
const num = (x) => {
	const v = x?.v;
	if (typeof v !== "number") throw new RangeError("programme library: expected a scalar Val");
	return v;
};
/** The pair of a [lo, hi] Val. */
const pair = (x) => {
	const v = x?.v;
	if (!Array.isArray(v) || v.length !== 2) throw new RangeError("programme library: expected a [lo, hi] Val");
	return [v[0], v[1]];
};
const entryOf = (lib, id) => {
	const e = lib.entries.find((x) => x.id === id);
	if (!e) throw new RangeError(`programme library: no entry ${id}`);
	return e;
};
const activityOf = (lib, entry, id) => {
	const a = entryOf(lib, entry).when.activities.find((x) => x.id === id);
	if (!a) throw new RangeError(`programme library: no activity ${entry}/${id}`);
	return a;
};
/** A param Val of an activity. */
const paramOf = (lib, entry, id, k) => {
	const v = activityOf(lib, entry, id).params?.[k];
	if (!v) throw new RangeError(`programme library: no param ${entry}/${id}.${k}`);
	return v;
};
/** The active space record of each tag (one owner per tag, `library.schema_valid`). */
function spaceRecords(lib) {
	const out = /* @__PURE__ */ new Map();
	for (const e of lib.entries) for (const s of e.what_where.spaces) if (s.tag !== null && !out.has(s.tag)) out.set(s.tag, s);
	return out;
}
/** §1.4 tag defaults from the space records (= today's `TAG_DEFAULTS` for the built-in library). */
function tagDefaults(lib) {
	const out = {};
	for (const [tag, s] of spaceRecords(lib)) out[tag] = {
		access: s.access,
		circ: s.circulation,
		bookable: s.bookable,
		role: s.role === "anchor" ? "anchor" : "transient",
		...s.target_type ? { target: s.target_type } : {},
		density: num(s.density_m2_per_person)
	};
	return out;
}
/** ASHRAE 62.1 ceilings per tag (T5 / A), tags without one absent. */
function ceilings(lib) {
	const out = {};
	for (const [tag, s] of spaceRecords(lib)) if (s.ceiling_m2_per_person) out[tag] = num(s.ceiling_m2_per_person);
	return out;
}
/** NECB schedule letter per tag. */
function scheduleLetters(lib) {
	const out = {};
	for (const [tag, s] of spaceRecords(lib)) out[tag] = s.schedule;
	return out;
}
/** Trip purpose name per tag (`purposeOfTag`). */
function purposeNames(lib) {
	const out = {};
	for (const [tag, s] of spaceRecords(lib)) if (s.purpose) out[tag] = s.purpose;
	return out;
}
/** Dwell per visit of a tag (seconds). */
const dwellOf = (lib, tag) => num(spaceRecords(lib).get(tag)?.dwell_per_visit);
const profileOf = (p) => ({
	role: p.role,
	share: num(p.share),
	mobility: { impaired_share: num(p.mobility.impaired_share) },
	speed_class: p.speed_class,
	presence: {
		own: num(p.presence.own),
		other: num(p.presence.other),
		aux: num(p.presence.aux),
		out: num(p.presence.out)
	},
	access: p.access,
	host_required: p.host_required
});
/** The profiles of an entry's populations that carry one (today's profiles, fresh objects). */
const entryProfiles = (lib, id) => entryOf(lib, id).who.populations.filter((p) => p.profile).map((p) => profileOf(p.profile));
/** §2.3 preset record → profiles: "office+unit-invited" = the office profiles (units take `invited` from their tag). */
function presetProfiles(lib, preset) {
	const from = lib.presets[preset].profiles_from;
	return entryProfiles(lib, from === "office+unit-invited" ? "office" : from);
}
/** Mixed-use entrance shares by kind (§2.3, A). */
function entranceShares(lib) {
	const out = {};
	for (const [k, v] of Object.entries(lib.presets["mixed-use"].entrance_share ?? {})) out[k] = num(v);
	return out;
}
/** Area per auto place of a destination space (§1.2 "Places", A): the space record's `place_m2`, else 4 m². */
function placeM2(lib, tag) {
	const v = spaceRecords(lib).get(tag)?.place_m2;
	return v ? num(v) : 4;
}
/** Tags of `enclosed` programmes (§11.2 add-opening: a door, else an opening). */
function enclosedTags(lib) {
	const out = /* @__PURE__ */ new Set();
	for (const [tag, s] of spaceRecords(lib)) if (s.enclosed) out.add(tag);
	return out;
}
/** Residential activities, visitors and couriers of the §9 table (records with `kind`), in library order. */
const residentialActivities = (lib) => entryOf(lib, "residential").when.activities.filter((a) => a.kind !== void 0);
/**
* §2.3 run-config block `residential` from the library Vals (owner 2026-10-22, D1–D10, step 3): per §9 id `per_unit_day`,
* `dwell_s`, the hour profiles (weekday / weekend, absent when the activity has none) and every other param as a number.
*/
function residentialBlock(lib) {
	const out = {
		start_at_home: true,
		activities: {},
		visitors: {},
		couriers: {}
	};
	for (const a of residentialActivities(lib)) {
		const rec = {
			per_unit_day: num(a.per_unit_day),
			dwell_s: num(a.params?.dwell_s)
		};
		const wd = a.params?.profile_weekday, we = a.params?.profile_weekend;
		if (wd) rec.profile = {
			weekday: [...wd.v],
			weekend: [...(we ?? wd).v]
		};
		for (const [k, v] of Object.entries(a.params ?? {})) if (k !== "dwell_s" && k !== "profile_weekday" && k !== "profile_weekend") rec[k] = Array.isArray(v.v) ? [...v.v] : v.v;
		out[a.kind === "activity" ? "activities" : a.kind === "visitor" ? "visitors" : "couriers"][a.id] = rec;
	}
	return out;
}
//#endregion
//#region packages/sim-core/src/hash.ts
const K = new Uint32Array([
	1116352408,
	1899447441,
	3049323471,
	3921009573,
	961987163,
	1508970993,
	2453635748,
	2870763221,
	3624381080,
	310598401,
	607225278,
	1426881987,
	1925078388,
	2162078206,
	2614888103,
	3248222580,
	3835390401,
	4022224774,
	264347078,
	604807628,
	770255983,
	1249150122,
	1555081692,
	1996064986,
	2554220882,
	2821834349,
	2952996808,
	3210313671,
	3336571891,
	3584528711,
	113926993,
	338241895,
	666307205,
	773529912,
	1294757372,
	1396182291,
	1695183700,
	1986661051,
	2177026350,
	2456956037,
	2730485921,
	2820302411,
	3259730800,
	3345764771,
	3516065817,
	3600352804,
	4094571909,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	1322822218,
	1537002063,
	1747873779,
	1955562222,
	2024104815,
	2227730452,
	2361852424,
	2428436474,
	2756734187,
	3204031479,
	3329325298
]);
function utf8(s) {
	const out = [];
	for (const ch of s) {
		const c = ch.codePointAt(0);
		if (c < 128) out.push(c);
		else if (c < 2048) out.push(192 | c >> 6, 128 | c & 63);
		else if (c < 65536) out.push(224 | c >> 12, 128 | c >> 6 & 63, 128 | c & 63);
		else out.push(240 | c >> 18, 128 | c >> 12 & 63, 128 | c >> 6 & 63, 128 | c & 63);
	}
	return out;
}
const rotr = (x, n) => x >>> n | x << 32 - n;
function sha256Hex(msg) {
	const m = utf8(msg), bitLen = m.length * 8;
	m.push(128);
	while (m.length % 64 !== 56) m.push(0);
	for (let i = 7; i >= 0; i--) m.push(i >= 4 ? 0 : bitLen / 2 ** (8 * i) & 255);
	const H = new Uint32Array([
		1779033703,
		3144134277,
		1013904242,
		2773480762,
		1359893119,
		2600822924,
		528734635,
		1541459225
	]);
	const w = /* @__PURE__ */ new Uint32Array(64);
	for (let off = 0; off < m.length; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = m[off + 4 * i] << 24 | m[off + 4 * i + 1] << 16 | m[off + 4 * i + 2] << 8 | m[off + 4 * i + 3];
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ w[i - 15] >>> 3;
			const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ w[i - 2] >>> 10;
			w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = H;
		for (let i = 0; i < 64; i++) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = e & f ^ ~e & g;
			const t1 = h + S1 + ch + K[i] + w[i] >>> 0;
			const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
			h = g;
			g = f;
			f = e;
			e = d + t1 >>> 0;
			d = c;
			c = b;
			b = a;
			a = t1 + t2 >>> 0;
		}
		H[0] += a;
		H[1] += b;
		H[2] += c;
		H[3] += d;
		H[4] += e;
		H[5] += f;
		H[6] += g;
		H[7] += h;
	}
	return Array.from(H, (x) => x.toString(16).padStart(8, "0")).join("");
}
/** JSON with sorted object keys and no whitespace (spec §2.6 config hash; same rule for the plan hash). */
function canonicalJson(v) {
	if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
	if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== void 0).map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`;
	return JSON.stringify(v);
}
const hashOf = (v) => sha256Hex(canonicalJson(v));
//#endregion
//#region packages/sim-core/src/programmes/val.ts
/** sourced: `ref` names a brief id with page / table (S20 Table 9.5 p. 122, T9) or an RM-n id read on the page. */
const src = (v, unit, ref, extra = {}) => ({
	v,
	unit,
	prov: "sourced",
	ref,
	...extra
});
/** derived: `ref` states the derivation and its inputs. */
const der = (v, unit, ref, extra = {}) => ({
	v,
	unit,
	prov: "derived",
	ref,
	...extra
});
/** assumption (the A of the spec); `ref` optional (an RM id read only in a search summary stays here, read "s"). */
const asm = (v, unit, ref, extra = {}) => ({
	v,
	unit,
	prov: "assumption",
	...ref !== void 0 ? { ref } : {},
	...extra
});
//#endregion
//#region packages/sim-core/src/programmes/kits.ts
const A = "suggest layouts kit, §11.4.2 (A)";
const m = (v) => asm(v, "m", A);
/** Office kits in table order (the §11.4.3 enumeration order). */
const OFFICE_KITS = [
	{
		kit: "bench-double",
		tag: "open-plan",
		read_by: ["ui"],
		label: "double benches",
		options: m([1.6, 1.4]),
		parts: m([
			.7,
			.8,
			.8,
			.7
		]),
		dims: { desk_h: m(.75) },
		note: "desk 1.6 (1.4) × 0.8 m, back-to-back pairs (use none); chair zone 0.7 m; desk target, assigned"
	},
	{
		kit: "bench-single",
		tag: "open-plan",
		read_by: ["ui"],
		label: "single benches",
		options: m([1.6]),
		parts: m([.7, .8]),
		dims: { desk_h: m(.75) },
		note: "desk 1.6 × 0.8 m in single rows (use none)"
	},
	{
		kit: "desk-room",
		tag: "cellular",
		read_by: ["ui"],
		label: "desks on the far wall",
		options: m([1.6]),
		parts: m([.8, .7]),
		dims: { desk_h: m(.75) },
		note: "one desk 1.6 × 0.8 m per place along the wall farthest from the door (use none)"
	},
	{
		kit: "table",
		tag: "meeting",
		read_by: ["ui"],
		label: "meeting table",
		options: m([.7]),
		parts: m([
			.7,
			1,
			.7
		]),
		dims: {
			table_h: m(.75),
			table_end: m(.3)
		},
		note: "table L = ⌈n/2⌉ × 0.7 + 0.3 m × 1.0 m (use gathering); seats both sides, shared"
	},
	{
		kit: "counter-tables",
		tag: "cafe-kitchen",
		read_by: ["ui"],
		label: "counter and two-seat tables",
		options: m([1.6]),
		parts: m([
			.7,
			.8,
			.7
		]),
		dims: {
			counter_len: m(3),
			counter_depth: m(.6),
			counter_h: m(1.05),
			table_w: m(.8),
			table_h: m(.75)
		},
		note: "counter 3.0 × 0.6 m (use counter) with a 1.5 m front clear; the existing counter target is moved; tables 0.8 × 0.8 m at 1.6 m pitch (use seat, capacity 2)"
	},
	{
		kit: "reception-counter",
		tag: "reception",
		read_by: ["ui"],
		label: "reception counter",
		options: m([2]),
		dims: {
			counter_len: m(2),
			counter_depth: m(.8),
			counter_h: m(1.05)
		},
		note: "counter 2.0 × 0.8 m facing the main threshold (use counter), 1.5 m front clear; the existing counter target is moved"
	}
];
/** The lounge kit (§11.4.2): moved from the office entry to the residential entry in step 3; values and order unchanged. */
const SOFA_GROUP = {
	kit: "sofa-group",
	tag: "amenity",
	read_by: ["ui"],
	label: "sofa and armchairs",
	options: m([2]),
	parts: m([.7, .9]),
	dims: {
		sofa_len: m(2),
		armchair: m(.8),
		seat_h: m(.8)
	},
	note: "sofa 2.0 × 0.9 m (use seat, capacity 2) + 2 armchairs 0.8 × 0.8 m (use seat); the low table is not drawn yet"
};
const R = "residential kit, §11.4 S3 (A)";
const r = (v) => asm(v, "m", R);
/**
* Residential kits (§11.4 "Residential kits and zones", stage S3; owner 2026-10-22, D1–D10, step 3). Row kits: `options` =
* the length of one slot along the row, `parts` = [item depth from the wall], `dims.front` = the clear strip in front of a
* row (an aisle), `dims.target` = the place's distance from the item face (inside that strip), `dims.h` = item height. The
* gym kit is not offered to a room labelled "Lounge" (`unless_label`, A: the lounge sense of an amenity room). Elements are
* `use: "none"` (tier 2). All values A.
*/
const RESIDENTIAL_KITS = [
	{
		kit: "parcel-shelves",
		tag: "parcel-room",
		read_by: ["ui"],
		label: "parcel shelves",
		options: r([1.2]),
		parts: r([.45]),
		dims: {
			h: r(1.8),
			front: r(1),
			target: r(.8)
		},
		note: "shelving 0.45 m deep, h 1.8, along the walls away from the door; one equipment place 0.8 m in front of each 1.2 m run"
	},
	{
		kit: "laundry-bank",
		tag: "laundry",
		read_by: ["ui"],
		label: "washer / dryer pairs",
		options: r([.7, 1.4]),
		parts: r([.7]),
		dims: {
			h: r(1.8),
			h_pair: r(.9),
			front: r(1),
			target: r(.8)
		},
		note: "pairs 0.7 × 0.7 m stacked h 1.8 (option 1) or side by side 1.4 × 0.7 h 0.9 (option 2, under the window band); one place per pair 0.8 m in front; the folding table is not drawn yet"
	},
	{
		kit: "bins",
		tag: "garbage-room",
		read_by: ["ui"],
		label: "garbage and recycling carts",
		options: r([.8]),
		parts: r([1]),
		dims: {
			h: r(1.2),
			front: r(1.5),
			target: r(.75)
		},
		note: "carts 0.8 × 1.0 m, one per stream, with a 1.5 m pull-out clear; one place per cart"
	},
	{
		kit: "bike-racks",
		tag: "bike-room",
		read_by: ["ui"],
		label: "vertical bike racks",
		options: r([2.4]),
		parts: r([1.2]),
		dims: {
			pitch: r(.6),
			h: r(1.8),
			front: r(1.5),
			target: r(.75)
		},
		note: "vertical racks at 0.6 m pitch, 1.2 m deep, with a 1.5 m aisle; one place per 4 racks"
	},
	{
		kit: "gym-floor",
		tag: "amenity",
		read_by: ["ui"],
		label: "gym machines",
		options: r([.9]),
		parts: r([2]),
		dims: {
			h: r(1.5),
			front: r(1),
			target: r(.5)
		},
		unless_label: "^lounge$",
		note: "machines 2.0 × 0.9 m in rows, 1.0 m apart; one place per machine"
	},
	SOFA_GROUP
];
//#endregion
//#region packages/sim-core/src/programmes/office.ts
const LOADER$2 = [
	"loader",
	"sim",
	"diagnosis",
	"ui"
];
const CFG = ["config", "sim"];
const spaces = [
	{
		tag: "open-plan",
		name: "open-plan workspace",
		synonyms: [{
			pattern: "^(open ?plan|open office|workstations?|office)$",
			legacy_index: 0
		}],
		role: "anchor",
		access: "occupant",
		circulation: false,
		bookable: false,
		target_type: "desk",
		density_m2_per_person: src(20, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, office"),
		ceiling_m2_per_person: src(18.6, "m²/person", "T5 ASHRAE 62.1 Table 6-1, office"),
		schedule: "A",
		exposure: "sensitive",
		purpose: "desk",
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "cellular",
		name: "private office",
		synonyms: [{
			pattern: "^(private office|cellular|enclosed office)( \\d+)?$",
			legacy_index: 1
		}],
		role: "anchor",
		access: "occupant",
		circulation: false,
		bookable: false,
		target_type: "desk",
		density_m2_per_person: src(20, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, office"),
		ceiling_m2_per_person: src(18.6, "m²/person", "T5 ASHRAE 62.1 Table 6-1, office"),
		schedule: "A",
		exposure: "sensitive",
		purpose: "desk",
		enclosed: true,
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "meeting",
		name: "meeting room",
		synonyms: [{
			pattern: "^(meeting|meeting room|conference|conference room|boardroom)( \\d+)?$",
			legacy_index: 2
		}],
		role: "transient",
		access: "occupant",
		circulation: false,
		bookable: true,
		target_type: "seat",
		density_m2_per_person: src(5, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, meeting"),
		ceiling_m2_per_person: src(1.9, "m²/person", "T5 ASHRAE 62.1 Table 6-1, conference / meeting"),
		schedule: "C",
		dwell_per_visit: src(3600, "s", "T15 meeting 60 min modal"),
		exposure: "neutral",
		purpose: "meeting",
		enclosed: true,
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "cafe-kitchen",
		name: "café / kitchen",
		synonyms: [{
			pattern: "^(caf[eé]|kitchen|kitchenette|break ?room|pantry|lounge)$",
			legacy_index: 3
		}],
		role: "transient",
		access: "occupant",
		circulation: false,
		bookable: false,
		target_type: "seat",
		density_m2_per_person: src(10, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, lounge / dining"),
		ceiling_m2_per_person: src(3.7, "m²/person", "T5 ASHRAE 62.1 Table 6-1, break room"),
		schedule: "B",
		dwell_per_visit: src(166, "s", "S20 Table 9.6 p. 123 (one drink visit 2:46 ± 2:24)"),
		exposure: "neutral",
		purpose: "cafe",
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "print-aux",
		name: "print / copy",
		synonyms: [{
			pattern: "^(print|copy|print ?room|copy ?room|aux)$",
			legacy_index: 4
		}],
		role: "transient",
		access: "occupant",
		circulation: false,
		bookable: false,
		target_type: "equipment",
		density_m2_per_person: src(100, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, print"),
		ceiling_m2_per_person: asm(10, "m²/person", void 0, { note: "no 62.1 row; one station per 5–10 m²" }),
		schedule: "A",
		dwell_per_visit: src(60, "s", "S20 p. 201 (Tabak's configured value)"),
		exposure: "neutral",
		purpose: "other",
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "wc",
		name: "WC",
		synonyms: [{
			pattern: "^(wc|washrooms?|toilets?|restrooms?|bathrooms?)$",
			legacy_index: 5
		}],
		role: "transient",
		access: "occupant",
		circulation: false,
		bookable: false,
		target_type: "equipment",
		density_m2_per_person: src(30, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, washroom"),
		ceiling_m2_per_person: asm(5, "m²/person", void 0, { note: "no 62.1 row; one fixture per 5–10 m²" }),
		schedule: "A",
		dwell_per_visit: src(155, "s", "T17 Gwynne et al. 2019, mean use without queue", { note: "female × 1.22" }),
		exposure: "sensitive",
		purpose: "wc",
		enclosed: true,
		read_by: LOADER$2,
		legacy: true
	},
	{
		tag: "reception",
		name: "reception",
		synonyms: [{
			pattern: "^reception$",
			legacy_index: 10
		}],
		role: "transient",
		access: "public",
		circulation: false,
		bookable: false,
		target_type: "counter",
		density_m2_per_person: asm(10, "m²/person", void 0, { note: "the lobby value" }),
		ceiling_m2_per_person: src(3.1, "m²/person", "T5 ASHRAE 62.1 Table 6-1, reception"),
		schedule: "C",
		dwell_per_visit: asm(90, "s"),
		exposure: "neutral",
		purpose: "other",
		read_by: LOADER$2,
		legacy: true
	}
];
/** Card moves (derive.ts texts verbatim; `{x}` is filled by the card). */
const DIAG$1 = ["diagnosis"];
const mv$1 = (id, problem_kind, text, effect, template, extra = {}) => ({
	id,
	problem_kind,
	text,
	effect,
	template,
	...extra,
	read_by: DIAG$1,
	legacy: true
});
const moves$1 = [
	mv$1("egress-add-stair", "egress", "Add an exit stair near {side}", "brings the {noun} under {limit} m (estimated)", "new-plan"),
	mv$1("egress-move-core", "egress", "Move the core toward {side}", "shortens every route on that side (estimated)", "new-plan"),
	mv$1("core-no-change", "core", "No change needed at this density", "a comfort cost only; revisit if {zone} gains {noun}", "none"),
	mv$1("core-add-stair", "core", "Add a stair nearer {side}", "brings these {noun} to about the floor average (estimated)", "new-plan"),
	mv$1("core-shallower", "core", "Make the plate shallower on that side", "shorter routes to the core (estimated)", "new-plan"),
	mv$1("amenity-meeting-add", "amenity", "Turn part of {zone} into 4–6 seat {label}s", "brings most shaded {noun} back to about {s} s; costs some {noun} (estimated)", "add-room", {
		add_room: {
			tag: "meeting",
			key: "meet",
			label: "Meeting Room"
		},
		params: {
			w: asm(3.6, "m"),
			d: asm(3, "m"),
			capacity: asm(6, "seats")
		}
	}),
	mv$1("amenity-meeting-split", "amenity", "Split the largest {label} and move half toward {side}", "same seats, shorter average walk (estimated)", "split-space"),
	mv$1("amenity-cafe-add", "amenity", "Add a second coffee point near {side}", "the shaded {noun} walk about the floor average (estimated)", "add-room", {
		add_room: {
			tag: "cafe-kitchen",
			key: "coffee",
			label: "Kitchenette"
		},
		params: {
			w: asm(2.4, "m"),
			d: asm(3, "m"),
			capacity: asm(4, "seats")
		}
	}),
	mv$1("amenity-wc-add", "amenity", "Add a {label} near {side}", "the {n} {noun} drop to about the floor average (estimated)", "add-room", {
		add_room: {
			tag: "wc",
			key: "wc",
			label: "WC"
		},
		params: {
			w: asm(1.8, "m"),
			d: asm(2.2, "m"),
			capacity: asm(1, "people")
		}
	}),
	mv$1("amenity-other-add", "amenity", "Add a {label} near {side}", "the {n} {noun} drop to about the floor average (estimated)", "add-amenity"),
	mv$1("cafe-grow", "cafe", "Grow the {name} to about {n} seats", "+{add} seats, ≈ +{m2} m² at the drawn {m2seat} m² per seat; peak ≈ seats (estimated)", "grow-room"),
	mv$1("cafe-second", "cafe", "Add a second coffee point near {side}", "splits the peak across two rooms; the far {noun} walk less (estimated)", "add-room"),
	mv$1("cafe-walkway", "cafe", "Keep a clear 1.5–1.8 m walkway past the counter", "cuts the stop-and-wait time, not the seat shortfall (estimated)", "clear-walkway", { params: { width: asm(1.6, "m") } }),
	mv$1("cafe-path", "cafe", "Keep a clear 1.5–1.8 m path from the door past the counter", "cuts the stop-and-wait time (estimated)", "clear-walkway", { params: { width: asm(1.6, "m") } }),
	mv$1("held-screen", "held", "Screen the seated people from the walkway with 1.5 m screens", "separates through-traffic from the desks; What-if shows who stays in view and, once simulated, the walk (estimated)", "element", { params: { length: asm(3.2, "m", void 0, { note: "preloaded screen length along the room’s long axis" }) } }),
	mv$1("held-walkway", "held", "Keep a clear 1.5–1.8 m walkway through the room", "through-traffic stops clashing with seated people (estimated)", "clear-walkway", { params: { width: asm(1.6, "m") } }),
	mv$1("held-corridor", "held", "Or add a corridor in front of the rooms that open onto it", "removes the crossing; costs floor area (estimated)", "new-plan"),
	mv$1("queue-door", "queue", "Widen the door{to}, or add a second opening", "the queue clears faster (estimated)", "widen-door", { params: { by: asm(.3, "m") } }),
	mv$1("queue-stair", "queue", "Widen the stair or add a second one", "shorter waits at the stair (estimated)", "new-plan"),
	mv$1("queue-service", "queue", "Add a second service point", "halves the queue at the busiest time (estimated)", "add-service-point"),
	mv$1("rooms-touchdown", "rooms", "Add 2–3 touch-down places next to each room", "the peak fits the places (estimated)", "add-places", { params: { N: asm(3, "places") } }),
	mv$1("rooms-merge", "rooms", "Merge two of the small rooms into one", "one larger room absorbs the peak (estimated)", "merge-rooms"),
	mv$1("rooms-enlarge", "rooms", "Enlarge the room", "one larger room absorbs the peak (estimated)", "grow-room")
];
const activities$1 = [
	{
		id: "wc",
		to: "wc",
		label: "intermediate.per_day wc",
		timing: "constant-rate",
		per_day: src(2.8, "visits/person/day", "S20 Table 9.5 p. 122", { note: "sd 1.14; Dutch office workers c. 2006–08, transfer to Vancouver A" }),
		min_gap_s: asm(3600, "s", "S20 pp. 58, 81, 201", { note: "mindistance read as minutes (A)" }),
		params: {
			women_share: src(.5, "share", "WK1 WK2", {
				read: "v",
				note: "VBBL 2019 / NBC 3.7.2.2.(1): equal division when unknown"
			}),
			women_factor: src(1.22, "× dwell_per_visit.wc", "T17", { note: "a women's-use visit = 155 s × 1.22 (the base reading A)" }),
			urinal_share: asm(.57, "share of men's-use visits", "WK6", { note: "D: 0.800 ÷ (0.600 + 0.800), SHASE-S206 office arrival rates; tentative mapping" }),
			urinal_s: asm(45, "s", "WK6", { note: "SHASE-S206 urinal occupancy, tentative mapping" })
		},
		read_by: [
			"sim",
			"config",
			"diagnosis"
		],
		legacy: true
	},
	{
		id: "cafe-kitchen",
		to: "cafe-kitchen",
		label: "intermediate.per_day cafe-kitchen + intermediate.cafe_urge",
		timing: "urge",
		per_day: src(3.8, "visits/person/day", "S20 Table 9.6 p. 123", { note: "drink trips only, sd 1.37" }),
		params: {
			first_mean_s: asm(3600, "s", "S20 pp. 51–57, 135", { note: "shape A (decisions.md)" }),
			gamma_shape: asm(3, "1", "S20 pp. 51–57, 135", { note: "shape A (decisions.md)" })
		},
		read_by: [
			"sim",
			"config",
			"diagnosis"
		],
		legacy: true
	},
	{
		id: "print-aux",
		to: "print-aux",
		label: "intermediate.per_day print-aux",
		timing: "constant-rate",
		per_day: asm(1.5, "visits/person/day", "S20 p. 122", { note: "Tabak's 3.96 judged dated for a 2020s office" }),
		min_gap_s: asm(300, "s", "S20 pp. 58, 81, 201", { note: "mindistance read as minutes (A)" }),
		read_by: [
			"sim",
			"config",
			"diagnosis"
		],
		legacy: true
	},
	{
		id: "lunch",
		to: "cafe-kitchen",
		label: "lunch",
		timing: "lunch",
		params: {
			p: src(.9, "share/day", "S20 Table 9.7 p. 126", { note: "90.5 %" }),
			start_mean_s: asm(44100, "s (clock)", void 0, { note: "12:15" }),
			start_sd_s: asm(1500, "s"),
			start_clip_s: asm([41400, 48600], "s (clock)", void 0, { note: "11:30–13:30" }),
			duration_mean_s: src(1680, "s", "S20 Table 9.6 p. 123", { note: "27:42 ± 10:04" }),
			duration_sd_s: src(600, "s", "S20 Table 9.6 p. 123"),
			duration_clip_s: asm([480, 2880], "s", void 0, { note: "truncation ± 2 sd" }),
			location_desk: asm(.45, "share"),
			location_cafe_kitchen: asm(.3, "share"),
			location_out: asm(.25, "share", void 0, { note: "bounded by Dalhousie 2017 and OfficeTeam 2018 press surveys" })
		},
		read_by: [
			"sim",
			"config",
			"diagnosis",
			"robustness"
		],
		legacy: true
	},
	{
		id: "kitchen",
		to: "cafe-kitchen",
		label: "kitchen (drink and microwave fixtures)",
		timing: "window",
		params: {
			drink_s: asm(30, "s", "WK10", { note: "machine cycle ≥ 16 s per cup plus cup handling; no occupancy source" }),
			heat_share: asm(.5, "share of café lunchers", void 0, { note: "brief §2c K2: no source" }),
			heat_s: asm(150, "s", "WK13", { note: "≈ 2.5 min per person (informal)" })
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "meetings",
		to: "meeting",
		label: "meeting",
		timing: "meeting",
		params: {
			duration_s: src(3600, "s", "S16"),
			size: src([3, 7], "people", "S16"),
			random_window: src([32400, 41400], "s (clock)", "S16", { note: "09:00–11:30" }),
			fixed_s: src(50400, "s (clock)", "S16", { note: "14:00" })
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "visitor-wait",
		to: "lobby",
		label: "visitor.wait_s",
		timing: "visit",
		params: { wait_s: asm([120, 300], "s", void 0, { note: "no source found" }) },
		read_by: CFG,
		legacy: true
	},
	{
		id: "hybrid",
		to: "open-plan",
		label: "hybrid",
		timing: "window",
		params: {
			k_meas_default: der(.34, "share", "Kastle 2025–26 badge data, CBRE 2023, Spacewell 2026 (US vendor data; transfer to Vancouver A)"),
			k_meas_peak: der(.6, "share", "Kastle 2025–26 badge data, CBRE 2023, Spacewell 2026 (US vendor data; transfer to Vancouver A)"),
			day_mon: asm(.95, "× attendance"),
			day_tue: der(1.18, "× attendance", "Kastle 2025 badge first entries, ratio to the weekly mean"),
			day_wed: der(1.15, "× attendance", "Kastle 2025 badge first entries, ratio to the weekly mean"),
			day_thu: asm(1.05, "× attendance"),
			day_fri: der(.63, "× attendance", "Kastle 2025 badge first entries, ratio to the weekly mean")
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "desk",
		to: "open-plan",
		label: "desk.hot_desk_score + occupancy.desk_policy",
		timing: "window",
		setting: "assigned",
		params: {
			w_window: asm(1, "weight"),
			w_quiet: asm(.5, "weight"),
			noise_scale: asm(.25, "Gumbel scale")
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "k_meas",
		to: "open-plan",
		label: "occupancy.k_meas",
		timing: "window",
		params: {
			default: src(.41, "share", "S15 desk occupation, average"),
			peak: src(.68, "share", "S15 desk occupation, peak")
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "office_reshape",
		to: "open-plan",
		label: "occupancy.office_reshape",
		timing: "window",
		params: {
			peak_hours: src([14, 16], "h", "T14 Duarte et al. 2013", { note: "not built in v1" }),
			mon: src(1.05, "× attendance", "T14 Duarte et al. 2013"),
			fri: src(.85, "× attendance", "T14 Duarte et al. 2013")
		},
		read_by: CFG,
		legacy: true
	},
	{
		id: "elevator",
		to: "elevator-lobby",
		label: "elevator.office",
		timing: "window",
		params: {
			interval_s: der(25, "s", "midpoint of the 20–30 s office interval (S10)"),
			wait_fraction: src([.5, .6], "× interval", "S10 S11"),
			up_peak_5min: src(.07, "share of population / 5 min", "S10"),
			lunch_5min: src([.03, .05], "share of population / 5 min each way", "S10 S11")
		},
		read_by: [
			"config",
			"sim",
			"ui"
		],
		legacy: true
	},
	{
		id: "meeting_visits_per_day",
		to: "meeting",
		label: "meeting-room visits a day (ranking)",
		timing: "constant-rate",
		per_day: asm(1, "visits/person/day", void 0, { note: "the generator books meetings per floor (S16); one visit a day per person is the ranking assumption" }),
		read_by: [
			"diagnosis",
			"sim",
			"config"
		],
		legacy: true
	},
	{
		id: "other_visits_per_day",
		to: "other",
		label: "visits a day to an amenity kind without a rate (ranking)",
		timing: "constant-rate",
		per_day: asm(1, "visits/person/day"),
		read_by: DIAG$1,
		legacy: true
	},
	{
		id: "core_walks_base",
		to: "stair",
		label: "walks a day through a stair or lift: arrive and leave (ranking)",
		timing: "window",
		per_day: der(2, "walks/person/day", "arrive + leave: one walk through a stair or lift each way (D)"),
		params: { lunch_out_walks: der(2, "walks/lunch out", "out of the building and back: one walk through a stair or lift each way (D)") },
		read_by: DIAG$1,
		legacy: true
	}
];
const OFFICE = {
	id: "office",
	name: "Office",
	status: "active",
	who: { populations: [
		{
			id: "occupant",
			role: "occupant",
			from: "anchor",
			anchor_tags: ["open-plan", "cellular"],
			read_by: CFG,
			legacy: true,
			profile: {
				role: "occupant",
				share: asm(.9, "share"),
				mobility: { impaired_share: asm(0, "share") },
				speed_class: "mixed",
				presence: {
					own: src(.85, "share", "S16 researcher", { note: "DOE research-office transfer A" }),
					other: src(.01, "share", "S16 researcher"),
					aux: src(.02, "share", "S16 researcher"),
					out: src(.02, "share", "S16 researcher")
				},
				access: "occupant",
				host_required: false
			}
		},
		{
			id: "visitor",
			role: "visitor",
			from: "reception",
			anchor_tags: [],
			read_by: CFG,
			legacy: true,
			profile: {
				role: "visitor",
				share: asm(.08, "share"),
				mobility: { impaired_share: asm(0, "share") },
				speed_class: "mixed",
				presence: {
					own: asm(0, "share"),
					other: asm(0, "share"),
					aux: asm(0, "share"),
					out: asm(1, "share")
				},
				access: "public",
				host_required: true
			}
		},
		{
			id: "staff",
			role: "staff",
			from: "street",
			anchor_tags: [],
			read_by: CFG,
			legacy: true,
			profile: {
				role: "staff",
				share: asm(.02, "share"),
				mobility: { impaired_share: asm(0, "share") },
				speed_class: "mixed",
				presence: {
					own: asm(.5, "share"),
					other: asm(.3, "share"),
					aux: asm(.1, "share"),
					out: asm(.1, "share")
				},
				access: "staff",
				host_required: false
			}
		}
	] },
	what_where: { spaces },
	when: { activities: activities$1 },
	who_may_enter: {
		extra_groups: {},
		population_groups: {
			occupant: [],
			visitor: [],
			staff: []
		}
	},
	kits: OFFICE_KITS,
	judge: {
		nouns: {
			anchor: "desk",
			anchors: "desks",
			place: "place",
			places: "places",
			day: "working day"
		},
		questions: [
			{
				id: "1",
				text: "Core & vertical placement",
				ask: "How far is every desk from a stair or lift, and how long do people wait?",
				lever: "move the core, change plate depth or shape, add a second stair"
			},
			{
				id: "2",
				text: "Circulation sizing",
				ask: "Where do people lose time queueing, and how much?",
				lever: "widen the door, corridor or stair, reroute, add an opening"
			},
			{
				id: "3",
				text: "Amenity & programme placement",
				ask: "How far is each amenity from the desks, and is it crowded?",
				lever: "relocate, resize, duplicate or re-mix programme"
			},
			{
				id: "4",
				text: "Collaboration potential",
				ask: "Where do people meet by chance or work side by side?",
				lever: "shape shared spaces, overlap circulation with amenities"
			}
		],
		benchmarks: [
			{
				key: "utilisation_peak",
				value: src(.68, "desk utilisation, peak hour", "S15"),
				applies_to: "utilisation_peak",
				read_by: [],
				legacy: true,
				note: "read through generic.thresholds.utilisation_peak"
			},
			{
				key: "copresence",
				value: src(.3, "co-presence share", "S37"),
				applies_to: "copresence",
				read_by: [],
				legacy: true,
				note: "withdrawn as a finding (owner 2026-10-20, item 1)"
			},
			{
				key: "lift_wait_interval",
				value: src(.6, "× lift interval", "S10 S11"),
				applies_to: "lift_wait_mean_s",
				read_by: [],
				legacy: true,
				note: "read through generic.thresholds.lift_wait_interval"
			},
			{
				key: "cafe_seats",
				value: asm(1, "peak people ÷ seats", "owner decision 2026-10-20, item 4"),
				applies_to: "cafe_peak_per_seat",
				read_by: [],
				legacy: true,
				note: "read through generic.thresholds.cafe_seats"
			}
		],
		moves: moves$1,
		problems: [
			"overfull",
			"far",
			"pinch",
			"egress"
		],
		egress_origins: ["desk"],
		purpose_label: {
			none: "—",
			desk: "to desk",
			cafe: "to café / kitchen",
			wc: "to WC",
			meeting: "to meeting",
			core: "core: lift / stair (level change)",
			out: "out of building / lunch",
			visitor: "visitor (or host collecting one)",
			other: "other (print, amenity, chat …)"
		},
		assumed: [
			"trips-0.7",
			"trips-1.3",
			"lunch-out-0.15",
			"lunch-out-0.35",
			"radius-1.2",
			"radius-1.8",
			"speed-0.9",
			"speed-1.1",
			"desk-other"
		]
	}
};
//#endregion
//#region packages/sim-core/src/programmes/residential.ts
const LOADER$1 = [
	"loader",
	"sim",
	"diagnosis",
	"ui"
];
const SIM = [
	"sim",
	"config",
	"diagnosis"
];
const DIAG = ["diagnosis"];
/** Numbered-suffix allowance ("Laundry 2", "Bike-1"): active on the step-3 patterns (§1.4 D8; the legacy patterns stay frozen). */
const N$2 = "([ -]?\\d+[A-Z]?)?";
const skeletonSpace = (name, patterns, note) => ({
	tag: null,
	step2_tag: "other",
	name,
	synonyms: patterns.map((pattern) => ({ pattern })),
	role: "transient",
	access: "occupant",
	circulation: false,
	bookable: false,
	target_type: "equipment",
	density_m2_per_person: asm(100, "m²/person", void 0, { note: "as other" }),
	schedule: "A",
	exposure: "neutral",
	read_by: [],
	...note ? { note } : {}
});
/** A step-3 shared room (§1.4 D8): groups [resident, staff] (A), class `staff` for ladder readers (A), equipment places. */
const sharedRoom = (tag, name, patterns, place, note) => ({
	tag,
	name,
	synonyms: patterns.map((pattern) => ({ pattern })),
	role: "transient",
	access: "staff",
	groups: ["resident", "staff"],
	circulation: false,
	bookable: false,
	target_type: "equipment",
	density_m2_per_person: asm(100, "m²/person", void 0, { note: "as other; not an occupancy room" }),
	ceiling_m2_per_person: asm(place, "m²/person", void 0, { note: "one person per place (place_m2), A" }),
	schedule: "A",
	exposure: "neutral",
	purpose: "other",
	place_m2: asm(place, "m²/place", void 0, { note }),
	enclosed: true,
	read_by: LOADER$1
});
/** Hour-band profile (§9 table): `bands` = [from h, to h, share]; each band's share is spread evenly over its hours. */
function bands(...b) {
	const out = new Array(24).fill(0);
	for (const [h0, h1, s] of b) for (let h = h0; h < h1; h++) out[h] += s / (h1 - h0);
	return out.map((x) => Math.round(x * 0xe8d4a51000) / 0xe8d4a51000);
}
const prof = (v, note) => asm(v, "share of the day per hour", void 0, { note });
const PARCEL = bands([
	7,
	9,
	.1
], [
	9,
	17,
	.2
], [
	17,
	20,
	.5
], [
	20,
	23,
	.2
]);
/** §9 activity record: rate per unit per day, dwell, hour profiles (weekday / weekend). */
const act = (id, to, kind, rate, dwell, wd, we, extra = {}) => ({
	id,
	to,
	kind,
	timing: kind === "activity" ? "constant-rate" : "visit",
	per_unit_day: rate,
	params: {
		dwell_s: dwell,
		...wd ? { profile_weekday: prof(wd, "§9 hour bands (A)") } : {},
		...we ? { profile_weekend: prof(we, "§9 hour bands, weekend (A)") } : {},
		...extra.params ?? {}
	},
	...extra.note ? { note: extra.note } : {},
	...extra.chain ? { chain: extra.chain } : {},
	read_by: SIM
});
const activities = [
	{
		id: "elevator",
		to: "elevator-lobby",
		label: "elevator.residential",
		timing: "window",
		params: {
			interval_s: der(60, "s", "S12 residential interval < 50–70 s (D)"),
			awt_s: src([25, 42], "s", "S12"),
			two_way_5min: src([.05, .08], "share of population / 5 min", "S12")
		},
		read_by: [
			"config",
			"sim",
			"ui"
		],
		legacy: true
	},
	act("parcel-pickup", "parcel-room", "activity", der(.2, "pickups/unit/day", "RM-1 [v] 0.18–0.29 parcels/unit/day ÷ 1.2 per pickup (A); RM-3 [v]", { read: "v" }), asm(60, "s", void 0, { note: "parcel-room visit 30–180 s (research Assump); the legacy dwell_per_visit 120 s stays for the office hash" }), PARCEL, PARCEL, {
		chain: "next-return",
		note: "if nobody of the unit is home, chained to the next return (a stop on the way in)"
	}),
	act("mail-check", "parcel-room", "activity", asm(.5, "visits/unit/day", "RM-6", { read: "s" }), asm(30, "s"), PARCEL, PARCEL, { params: { merge_s: asm(3600, "s", void 0, { note: "merged with a parcel pickup by the same resident within 60 min" }) } }),
	act("garbage", "garbage-room", "activity", der(3 / 7, "trips/unit/day", "RM-7 [v] volume per unit + A litres per trip: 3 trips a week ÷ 7"), asm(60, "s"), bands([
		7,
		9,
		.3
	], [
		17,
		21,
		.5
	], [
		21,
		23,
		.2
	]), bands([
		7,
		9,
		.3
	], [
		17,
		21,
		.5
	], [
		21,
		23,
		.2
	])),
	act("laundry", "laundry", "activity", der(1.5 / 7, "sessions/unit/day", "RM-8 [v] loads per week; RM-9 [s] ratio: 1.5 sessions a week ÷ 7"), asm(180, "s", void 0, { note: "per visit; 3 visits a session" }), bands([
		18,
		22,
		1
	]), bands([
		9,
		18,
		1
	]), { params: {
		visits: asm(3, "visits/session"),
		washer_s: asm(1800, "s", "RM-10", { read: "s" }),
		dryer_s: asm(2700, "s", "RM-10", { read: "s" }),
		lead_s: asm(600, "s", void 0, { note: "a resident leaves home this long before each scheduled visit and waits there for its start (coding agent, A)" })
	} }),
	act("gym", "amenity", "activity", der(.12, "visits/unit/day", "RM-5 [v] exercise time use + A share using a building gym", { read: "v" }), der(2700, "s", "RM-5 [v] + A"), bands([
		6,
		9,
		.5
	], [
		17,
		21,
		.5
	]), bands([
		9,
		18,
		1
	])),
	act("amenity-lounge", "amenity", "activity", asm(.05, "visits/unit/day"), asm(3600, "s"), bands([
		18,
		23,
		1
	]), bands([
		12,
		23,
		1
	])),
	act("bike", "bike-room", "activity", asm(.25, "visits/unit/day", "RM-11 RM-12", { read: "s" }), asm(90, "s"), null, null, {
		chain: "departure-or-return",
		note: "always chained to a departure or return of the unit’s residents, chosen uniformly; no hour profile"
	}),
	act("social-visitor", "unit", "visitor", asm(.08, "visitors/unit/day", "RM-13", { read: "s" }), asm(7200, "s"), bands([
		12,
		17,
		.3
	], [
		17,
		22,
		.7
	]), bands([
		11,
		22,
		1
	]), { note: "arrives from street, only while a host is home; invited to the host unit" }),
	act("service-visitor", "unit", "visitor", asm(.05, "visitors/unit/day"), asm(3600, "s"), bands([
		9,
		17,
		1
	]), bands([
		9,
		17,
		1
	])),
	act("food-courier", "unit door", "courier", asm(.08, "visits/unit/day"), asm(180, "s"), bands([
		11,
		14,
		.3
	], [
		17,
		21,
		.7
	]), bands([
		11,
		14,
		.3
	], [
		17,
		21,
		.7
	]), { params: { door_offset_m: asm(.6, "m", void 0, { note: "waits 0.6 m outside the unit door, corridor side; never enters the unit" }) } }),
	act("parcel-courier", "parcel-room", "courier", der(.12, "visits/unit/day", "RM-3 [v] deliveries per unit", { read: "v" }), asm(300, "s"), bands([
		7,
		9,
		.2 / 3
	], [
		9,
		18,
		.6
	], [
		18,
		21,
		.3
	], [
		21,
		22,
		.1 / 3
	]), bands([
		7,
		9,
		.2 / 3
	], [
		9,
		18,
		.6
	], [
		18,
		21,
		.3
	], [
		21,
		22,
		.1 / 3
	]), { note: "time-of-day blend 60 / 30 / 10 (A; RM-1 vs RM-3 conflict, both extremes in assumed); from loading, else street" })
];
const mv = (id, problem_kind, text, effect, template, extra = {}) => ({
	id,
	problem_kind,
	text,
	effect,
	template,
	...extra,
	read_by: DIAG
});
/** Residential move texts (§11.5.1; A): new library records, worded by the residential nouns (never "desk" / "working day"). */
const moves = [
	mv("res-overfull-grow", "overfull", "Grow the {name} to about {n} places", "the peak fits the places (estimated)", "grow-room"),
	mv("res-overfull-places", "overfull", "Add {n} places in the {name}", "the peak fits the places (estimated)", "add-places", { params: { N: asm(3, "places") } }),
	mv("res-overfull-amenity", "overfull", "Add a second {label} near the homes that use it", "splits the peak across two rooms (estimated)", "add-amenity"),
	mv("res-overfull-suggest", "overfull", "Suggest layouts for the {name}", "rule-generated layouts ranked by the simulation", "suggest-layouts"),
	mv("res-far-amenity", "far", "Add {label} nearer the homes", "shortens every trip to it (estimated)", "add-amenity"),
	mv("res-far-new", "far", "Move the {label} next to the lift lobby", "shortens every trip to it (estimated)", "new-plan"),
	mv("res-through-screen", "through-dwell", "Screen the {name} from the walk with 1.5 m screens", "separates passing people from those who stay (estimated)", "element", { params: { length: asm(3.2, "m") } }),
	mv("res-through-opening", "through-dwell", "Add an opening so the walk bypasses the {name}", "passing people no longer cross it (estimated)", "add-opening"),
	mv("res-through-walkway", "through-dwell", "Keep a clear 1.5–1.8 m walkway past the {name}", "passing people stop clashing with those who stay (estimated)", "clear-walkway", { params: { width: asm(1.6, "m") } }),
	mv("res-exposed-screen", "exposed", "Screen the {name} entries from the route with a frosted screen", "fewer passers see into the homes (estimated)", "element", { params: { length: asm(1.5, "m") } }),
	mv("res-exposed-opening", "exposed", "Add an opening that moves the route away from the {name}", "fewer passers walk past the homes (estimated)", "add-opening"),
	mv("res-pinch-widen", "pinch", "Widen the door{to}, or add a second opening", "the queue clears faster (estimated)", "widen-door", { params: { by: asm(.3, "m") } }),
	mv("res-pinch-opening", "pinch", "Add an opening beside the {name}", "splits the flow (estimated)", "add-opening"),
	mv("res-pinch-walkway", "pinch", "Keep a clear 1.5–1.8 m walkway through the {name}", "passing people stop clashing (estimated)", "clear-walkway", { params: { width: asm(1.6, "m") } }),
	mv("res-pinch-service", "pinch", "Add a second service point", "halves the queue at the busiest time (estimated)", "add-service-point"),
	mv("res-pinch-lift", "pinch", "Add a lift car or a second lift bank", "shorter waits at the lift stops (estimated)", "new-plan"),
	mv("res-egress-stair", "egress", "Add an exit stair near {side}", "brings the {noun} under {limit} m (estimated)", "new-plan"),
	mv("res-egress-core", "egress", "Move the core toward {side}", "shortens every route on that side (estimated)", "new-plan"),
	mv("res-vertical-car", "vertical-wait", "Add a lift car or shorten the lift interval", "brings the wait toward the benchmark (estimated)", "new-plan")
];
const RESIDENTIAL = {
	id: "residential",
	name: "Residential",
	status: "active",
	who: { populations: [
		{
			id: "resident",
			role: "resident",
			from: "anchor",
			anchor_tags: ["unit"],
			read_by: ["config", "sim"],
			legacy: true,
			note: "today’s single resident profile (A): access invited, as unit rooms",
			profile: {
				role: "occupant",
				share: asm(1, "share"),
				mobility: { impaired_share: asm(0, "share") },
				speed_class: "mixed",
				presence: {
					own: asm(.9, "share"),
					other: asm(0, "share"),
					aux: asm(.05, "share"),
					out: asm(.05, "share")
				},
				access: "invited",
				host_required: false
			}
		},
		{
			id: "social-visitor",
			role: "visitor",
			from: "street",
			anchor_tags: ["unit"],
			read_by: SIM
		},
		{
			id: "service-visitor",
			role: "visitor",
			from: "street",
			anchor_tags: ["unit"],
			read_by: SIM
		},
		{
			id: "food-courier",
			role: "courier",
			from: "street",
			anchor_tags: ["unit"],
			read_by: SIM
		},
		{
			id: "parcel-courier",
			role: "courier",
			from: "lane",
			anchor_tags: ["parcel-room"],
			read_by: SIM
		}
	] },
	what_where: { spaces: [
		{
			tag: "unit",
			name: "dwelling unit",
			synonyms: [{
				pattern: "^(unit|suite|apartment|studio)( \\w+)?$",
				legacy_index: 13
			}],
			role: "anchor",
			access: "invited",
			circulation: false,
			bookable: false,
			target_type: "seat",
			density_m2_per_person: asm(25, "m²/person", void 0, { note: "capacity by the CoV bedroom rule (T10), not density" }),
			schedule: "G",
			exposure: "sensitive",
			purpose: "desk",
			enclosed: true,
			read_by: LOADER$1,
			legacy: true
		},
		{
			tag: "parcel-room",
			name: "parcel / mail room",
			synonyms: [{
				pattern: "^(parcel|parcel room|mail ?room)$",
				legacy_index: 11
			}],
			role: "transient",
			access: "occupant",
			circulation: false,
			bookable: false,
			target_type: "equipment",
			density_m2_per_person: asm(100, "m²/person"),
			ceiling_m2_per_person: asm(10, "m²/person", void 0, { note: "no 62.1 row; one station per 5–10 m²" }),
			schedule: "A",
			dwell_per_visit: asm(120, "s", void 0, { note: "legacy value kept for the office hash; residential trips read activities.parcel-pickup.dwell_s (§2.3)" }),
			exposure: "neutral",
			purpose: "other",
			place_m2: asm(4, "m²/place"),
			enclosed: true,
			read_by: LOADER$1,
			legacy: true
		},
		{
			tag: "amenity",
			name: "residential amenity",
			synonyms: [{
				pattern: "^(amenity|amenity room|gym|party room)$",
				legacy_index: 12
			}, { pattern: "^lounge$" }],
			role: "transient",
			access: "occupant",
			circulation: false,
			bookable: false,
			target_type: "seat",
			density_m2_per_person: src(10, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, lounge"),
			ceiling_m2_per_person: der(3.7, "m²/person", "T5 ASHRAE 62.1 Table 6-1 break room 3.7 applied to an amenity room (A)"),
			schedule: "C",
			dwell_per_visit: asm(2700, "s"),
			exposure: "neutral",
			purpose: "other",
			read_by: LOADER$1,
			legacy: true
		},
		sharedRoom("laundry", "laundry", [`^(laundry|laundry room)${N$2}$`], 3, "one washer / dryer pair per 3 m² (A)"),
		sharedRoom("garbage-room", "garbage / recycling", [`^(garbage|recycling|garbage room|recycling room|refuse room|garbage and recycling)${N$2}$`], 4, "one cart per 4 m² (A)"),
		sharedRoom("bike-room", "bike room", [`^(bike room|bicycle room|bike storage|bicycle storage)${N$2}$`], 6, "one rack group per 6 m² (A)"),
		sharedRoom("storage", "storage / lockers", [`^(storage|storage room|lockers?|storage lockers?)${N$2}$`], 6, "one locker bank per 6 m² (A)"),
		skeletonSpace("mail room", [], "\"mail room\" resolves to parcel-room (active legacy synonym); a mail zone is a parcel-room programme zone")
	] },
	when: { activities },
	kits: RESIDENTIAL_KITS,
	who_may_enter: {
		extra_groups: { "parcel-room": ["courier"] },
		population_groups: {
			resident: ["resident"],
			"social-visitor": ["visitor"],
			"service-visitor": ["visitor"],
			"food-courier": ["courier"],
			"parcel-courier": ["courier"]
		}
	},
	judge: {
		nouns: {
			anchor: "unit",
			anchors: "units",
			place: "home",
			places: "homes",
			day: "day"
		},
		questions: [],
		benchmarks: [{
			key: "lift_awt",
			value: src(42, "s", "S12"),
			applies_to: "lift_wait_mean_s",
			read_by: [],
			legacy: true,
			note: "read through generic.thresholds.lift_awt_residential"
		}],
		problems: [
			"overfull",
			"far",
			"through-dwell",
			"exposed",
			"pinch",
			"egress",
			"vertical-wait",
			"encounter"
		],
		moves,
		egress_origins: "all",
		purpose_label: { desk: "to home" },
		assumed: [
			"radius-1.2",
			"radius-1.8",
			"speed-0.9",
			"speed-1.1",
			"parcels-0.6",
			"parcels-1.6",
			"courier-day",
			"courier-evening",
			"laundry-1.0",
			"laundry-2.5"
		]
	}
};
const RETAIL_FOOD = {
	id: "retail-food",
	name: "Retail / food",
	status: "active",
	who: { populations: [{
		id: "customer",
		role: "customer",
		from: "street",
		anchor_tags: ["retail"],
		read_by: ["sim"]
	}, {
		id: "shop-staff",
		role: "staff",
		from: "street",
		anchor_tags: ["retail"],
		read_by: ["sim"]
	}] },
	what_where: { spaces: [
		{
			tag: "retail",
			name: "shop / retail unit",
			synonyms: [{
				pattern: "^(retail|shop|store)$",
				legacy_index: 14
			}],
			role: "transient",
			access: "public",
			circulation: false,
			bookable: false,
			target_type: "counter",
			density_m2_per_person: src(30, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, retail"),
			schedule: "C",
			exposure: "wanted",
			purpose: "other",
			read_by: [
				"loader",
				"sim",
				"diagnosis",
				"ui"
			],
			legacy: true
		},
		{
			tag: null,
			step2_tag: "other",
			name: "public café",
			synonyms: [{ pattern: `^(caf[eé]|coffee shop|restaurant)([ -]?\\d+[A-Z]?)?$` }],
			role: "transient",
			access: "public",
			circulation: false,
			bookable: false,
			target_type: "seat",
			density_m2_per_person: asm(10, "m²/person", void 0, { note: "NECB dining value, transfer A" }),
			schedule: "B",
			exposure: "wanted",
			read_by: ["config"]
		},
		{
			tag: null,
			step2_tag: "other",
			name: "outdoor dining",
			synonyms: [],
			role: "transient",
			access: "public",
			circulation: false,
			bookable: false,
			target_type: "seat",
			density_m2_per_person: asm(10, "m²/person", void 0, { note: "as the public café (A); no repo source for outdoor rates" }),
			ceiling_m2_per_person: asm(1.5, "m²/person", void 0, { note: "outdoor-ceiling, WB21" }),
			schedule: "B",
			exposure: "wanted",
			read_by: ["config", "sim"]
		},
		{
			tag: null,
			step2_tag: "other",
			name: "public open space",
			synonyms: [],
			role: "transient",
			access: "public",
			circulation: false,
			bookable: false,
			target_type: null,
			density_m2_per_person: asm(4, "m²/person", void 0, { note: "open-space-place (A)" }),
			ceiling_m2_per_person: asm(1.5, "m²/person", void 0, { note: "outdoor-ceiling, WB21" }),
			place_m2: asm(4, "m²/place"),
			schedule: "C",
			exposure: "wanted",
			read_by: ["config", "sim"]
		}
	] },
	when: { activities: [
		{
			id: "shop-occupancy",
			to: "retail",
			timing: "window",
			params: {
				density_m2_per_person: der(30, "m²/person", "T9 NECB retail 30 m²/p × schedule C × A k"),
				k: asm(.5, "share")
			},
			read_by: ["config", "sim"]
		},
		{
			id: "shop-dwell",
			to: "retail",
			timing: "visit",
			params: { dwell_s: asm(600, "s") },
			read_by: ["config", "sim"]
		},
		{
			id: "grocery-dwell",
			to: "retail",
			timing: "visit",
			params: { dwell_s: asm(1416, "s", "RM-14", {
				read: "s",
				note: "23.6 min per trip"
			}) },
			read_by: []
		},
		{
			id: "cafe-takeaway",
			to: "public café",
			timing: "visit",
			params: {
				takeaway_share: der(.65, "share", "RM-15 [v] visit length split; RM-16 [s]"),
				dwell_takeaway_s: asm(240, "s"),
				dwell_dine_in_s: der(1500, "s", "RM-15 [v] median visit length (A rounding)")
			},
			read_by: ["config", "sim"]
		},
		{
			id: "cafe-arrivals",
			to: "public café",
			timing: "window",
			per_m2_h: der(.3, "arrivals/m²/h at peak", "T9 dining density × A turnover k"),
			read_by: ["config", "sim"]
		},
		{
			id: "cafe-staff",
			to: "public café",
			timing: "window",
			params: { staff: asm(3, "people", "RM-19", { read: "s" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "shop-staff",
			to: "retail",
			timing: "window",
			params: { m2_per_staff: asm(75, "m²/staff") },
			read_by: ["config", "sim"]
		},
		{
			id: "outdoor-seat-share",
			to: "outdoor dining",
			timing: "visit",
			params: { outdoor_seat_share: asm(.5, "share", void 0, { note: "WB15" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "open-space-arrivals",
			to: "public open space",
			timing: "window",
			params: { arrivals_per_m2_h: asm(.1, "arrivals/m²/h at peak", void 0, { note: "WB16, NECB C shape" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "open-space-dwell",
			to: "public open space",
			timing: "visit",
			params: { dwell_s: asm(600, "s", void 0, { note: "WB16" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "open-space-place",
			to: "public open space",
			timing: "visit",
			params: { place_m2: asm(4, "m²/place", void 0, { note: "WB16" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "takeaway-sit",
			to: "public open space",
			timing: "visit",
			params: {
				takeaway_sit_share: asm(.3, "share", void 0, { note: "WB17" }),
				takeaway_sit_s: asm(600, "s", void 0, { note: "WB17" })
			},
			read_by: ["config", "sim"]
		},
		{
			id: "outdoor-ceiling",
			to: "public open space",
			timing: "window",
			params: { ceiling_m2_per_person: asm(1.5, "m²/person", void 0, { note: "WB21, review prefill on outdoor dining and open space" }) },
			read_by: ["config", "sim"]
		},
		{
			id: "group-size",
			to: "public café",
			timing: "visit",
			params: { mean: asm(2.4, "people/group", "RM-18", { read: "s" }) },
			read_by: []
		}
	] },
	who_may_enter: {
		extra_groups: {},
		population_groups: {}
	},
	judge: {
		nouns: {
			anchor: "shop",
			anchors: "shops",
			place: "shop",
			places: "shops",
			day: "trading day"
		},
		questions: [],
		benchmarks: [],
		moves: [],
		egress_origins: "all",
		purpose_label: {},
		assumed: []
	}
};
//#endregion
//#region packages/sim-core/src/programmes/shared.ts
const LOADER = [
	"loader",
	"sim",
	"diagnosis",
	"ui"
];
const SHARED = {
	id: "shared",
	name: "Shared circulation and common spaces",
	status: "skeleton",
	who: { populations: [] },
	what_where: { spaces: [
		{
			tag: "lobby",
			name: "lobby",
			synonyms: [{
				pattern: "^(lobby|entrance|foyer)$",
				legacy_index: 9
			}],
			role: "transient",
			access: "public",
			circulation: true,
			bookable: false,
			target_type: null,
			density_m2_per_person: src(10, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, lobby"),
			ceiling_m2_per_person: src(9.3, "m²/person", "T5 ASHRAE 62.1 Table 6-1, lobby"),
			schedule: "C",
			dwell_per_visit: asm(0, "s"),
			exposure: "neutral",
			purpose: "other",
			read_by: LOADER,
			legacy: true
		},
		{
			tag: "elevator-lobby",
			name: "elevator lobby",
			synonyms: [{
				pattern: "^(elevator|lift) lobby$",
				legacy_index: 8
			}],
			role: "transient",
			access: "public",
			circulation: true,
			bookable: false,
			target_type: null,
			density_m2_per_person: asm(10, "m²/person", void 0, { note: "the NECB lobby value" }),
			ceiling_m2_per_person: asm(9.3, "m²/person", "T5", { note: "the 62.1 lobby value" }),
			schedule: "C",
			exposure: "neutral",
			purpose: "core",
			read_by: LOADER,
			legacy: true
		},
		{
			tag: "corridor",
			name: "corridor",
			synonyms: [{
				pattern: "^(corridor|hall|hallway)$",
				legacy_index: 6
			}],
			role: "transient",
			access: "public",
			circulation: true,
			bookable: false,
			target_type: null,
			density_m2_per_person: src(100, "m²/person", "T9 NECB 2020 Table A-8.4.3.3, corridor"),
			schedule: "H",
			exposure: "neutral",
			purpose: "other",
			read_by: LOADER,
			legacy: true
		},
		{
			tag: "stair",
			name: "stair",
			synonyms: [{
				pattern: "^(stairs?|stairwell|exit stair)( \\d+)?$",
				legacy_index: 7
			}],
			role: "transient",
			access: "public",
			circulation: true,
			bookable: false,
			target_type: null,
			density_m2_per_person: asm(100, "m²/person"),
			schedule: "H",
			exposure: "neutral",
			purpose: "core",
			read_by: LOADER,
			legacy: true
		},
		{
			tag: "parkade-lobby",
			name: "parkade lobby",
			synonyms: [{
				pattern: "^parkade lobby$",
				legacy_index: 15
			}],
			role: "transient",
			access: "public",
			circulation: true,
			bookable: false,
			target_type: null,
			density_m2_per_person: asm(10, "m²/person", void 0, { note: "the NECB lobby value" }),
			schedule: "C",
			exposure: "neutral",
			purpose: "other",
			read_by: LOADER,
			legacy: true
		},
		{
			tag: "other",
			name: "other (unrecognised label)",
			synonyms: [],
			role: "transient",
			access: "occupant",
			circulation: false,
			bookable: false,
			target_type: null,
			density_m2_per_person: asm(100, "m²/person"),
			schedule: "A",
			exposure: "neutral",
			purpose: "other",
			read_by: LOADER,
			legacy: true
		}
	] },
	when: { activities: [{
		id: "lift-peak-cibse",
		to: "elevator-lobby",
		timing: "window",
		params: { two_way_5min: asm([.05, .07], "share of population / 5 min", "RM-23", {
			read: "s",
			note: "CIBSE Guide D flats, as quoted"
		}) },
		read_by: []
	}, {
		id: "lift-daily-residential",
		to: "elevator-lobby",
		timing: "window",
		note: "residential daily lift profile (A, RM-24 [s]): shape to be set in step 3; no value yet",
		read_by: []
	}] },
	who_may_enter: {
		extra_groups: {},
		population_groups: {}
	},
	judge: {
		nouns: {
			anchor: "person",
			anchors: "people",
			place: "space",
			places: "spaces",
			day: "day"
		},
		questions: [],
		benchmarks: [],
		moves: [],
		egress_origins: "all",
		purpose_label: {},
		assumed: [
			"radius-1.2",
			"radius-1.8",
			"speed-0.9",
			"speed-1.1"
		]
	}
};
const SERVICE = {
	id: "service",
	name: "Service",
	status: "skeleton",
	who: { populations: [{
		id: "delivery-driver",
		role: "courier",
		from: "lane",
		anchor_tags: ["loading"],
		read_by: []
	}] },
	what_where: { spaces: [{
		tag: "loading",
		name: "loading bay",
		synonyms: [{
			pattern: "^(loading|loading bay|loading dock)$",
			legacy_index: 16
		}],
		role: "transient",
		access: "staff",
		circulation: false,
		bookable: false,
		target_type: "equipment",
		density_m2_per_person: asm(100, "m²/person"),
		schedule: "C",
		exposure: "neutral",
		purpose: "other",
		read_by: [
			"loader",
			"sim",
			"diagnosis",
			"ui"
		],
		legacy: true
	}, {
		tag: null,
		step2_tag: "other",
		name: "staff / management office",
		synonyms: [{ pattern: `^(office|staff office|management office|building office)([ -]?\\d+[A-Z]?)?$` }],
		role: "transient",
		access: "staff",
		circulation: false,
		bookable: false,
		target_type: "desk",
		density_m2_per_person: asm(20, "m²/person", void 0, { note: "NECB office value, transfer A" }),
		schedule: "A",
		exposure: "neutral",
		read_by: []
	}] },
	when: { activities: [
		{
			id: "deliveries-shop",
			to: "loading",
			timing: "constant-rate",
			per_day: asm(1.5, "deliveries/shop/day", "RM-20", { read: "s" }),
			read_by: []
		},
		{
			id: "deliveries-restaurant",
			to: "loading",
			timing: "constant-rate",
			per_day: asm(1, "deliveries/restaurant/day", "RM-21", { read: "s" }),
			read_by: []
		},
		{
			id: "garbage-collection",
			to: "loading",
			timing: "window",
			params: { per_week: src([.5, 1], "collections/week", "RM-7", {
				read: "v",
				note: "weekly / bi-weekly convention"
			}) },
			read_by: []
		},
		{
			id: "collection-hours",
			to: "loading",
			timing: "window",
			note: "Vancouver private-hauler collection hours (A, RM-22 [s]): window to be set in step 3; no value yet",
			read_by: []
		},
		{
			id: "staging",
			to: "loading",
			timing: "visit",
			params: { dwell_s: asm(900, "s") },
			read_by: []
		},
		{
			id: "move-in-out",
			to: "loading",
			timing: "visit",
			params: { per_unit_year: asm(.5, "moves/unit/year") },
			read_by: []
		}
	] },
	who_may_enter: {
		extra_groups: {},
		population_groups: {}
	},
	judge: {
		nouns: {
			anchor: "bay",
			anchors: "bays",
			place: "bay",
			places: "bays",
			day: "day"
		},
		questions: [],
		benchmarks: [],
		moves: [],
		egress_origins: "all",
		purpose_label: {},
		assumed: []
	}
};
//#endregion
//#region packages/sim-core/src/programmes/library.ts
const TH = ["ui", "diagnosis"];
const th = (value, unit, meaning, source) => ({
	value,
	unit,
	meaning,
	source,
	read_by: TH,
	legacy: true
});
/** `ui/src/app/design/thresholds.ts` THRESHOLDS: every key, value (as a Val), unit, meaning and source verbatim. */
const THRESHOLD_RECORDS = {
	core_far_ratio: th(asm(1.5, "× level mean"), "× level mean", "the anchors above the 90th percentile (p90) of walk time on a level walk, on average, at least this many times the level mean to the nearest core stop → core-placement finding", "A"),
	core_far_min_s: th(asm(20, "s"), "s", "…and that group walks at least this long (no finding on a compact plate)", "A"),
	plate_cross: th(asm(.5, "× longest plate side"), "× longest plate side", "a nearest-core route longer than this \"crosses the plate\"", "A"),
	plate_cross_share: th(asm(.5, "share of anchors"), "share of anchors", "more than this share of a level’s anchors cross the plate → finding", "A"),
	lift_wait_interval: th(src(.6, "× lift interval", "S10 S11"), "× lift interval", "mean lift wait above this × the dispatch interval → finding", "spec §2.1 elevator.office wait target 0.5–0.6 × interval (S10 S11); §12 [0.50, 0.60] × interval"),
	lift_awt_residential: th(src(42, "s", "S12"), "s", "residential mean lift wait above this → finding", "spec §11 Lift AWT benchmark 25–42 s (S12)"),
	delay_min_ps: th(asm(30, "person-seconds per day"), "person-seconds per day", "an element (door, stair, lift stop, service point) whose queueing delay reaches this is a pinch point", "A"),
	door_rate: th(src(2.25, "people a second per metre of door", "S8"), "people a second per metre of door", "door throughput used to size a door in the lever text", "spec §2.1 door.rate_p_per_m_s (S8)"),
	amenity_far_ratio: th(asm(1.5, "× plate mean"), "× plate mean", "the anchors above the 90th percentile (p90) of walk time walk, on average, at least this many times the mean to the nearest room of an amenity tag → placement finding", "A"),
	amenity_far_min_s: th(asm(30, "s"), "s", "…and that group walks at least this long", "A"),
	amenity_other_level: th(asm(.5, "share of anchors"), "share of anchors", "more than this share of anchors must change level to reach the nearest room of an amenity tag, and their mean walk is at least amenity_far_min_s → placement finding", "A"),
	capacity: th(der(1, "peak ÷ capacity", "definition: peak above the room capacity (capacity from the T9 density); restriction to seated rooms A"), "peak ÷ capacity", "peak occupancy above the room capacity → crowding finding; only rooms with seat or desk targets (meeting, café, amenity, workspace)", "spec §1.4 room capacity from the NECB density (brief §2b); restriction to seated rooms A (a WC or print room occupant load is not a use capacity)"),
	utilisation_max: th(der(1, "desk utilisation", "definition: above 100 % a desk is double-booked (decisions.md 2026-10-18 (r))"), "desk utilisation", "utilisation above 100 % means desks are double-booked — a model flag, not a design result", "decisions.md 2026-10-18 (r)"),
	utilisation_peak: th(src(.68, "desk utilisation, peak hour", "S15"), "desk utilisation, peak hour", "benchmark for the peak hour", "spec §2.3 / §11 k_meas.peak 0.68 (S15)"),
	copresence: th(src(.3, "co-presence share", "S37"), "co-presence share", "benchmark share of present people interacting (office presets only: S37 observed offices); NOT applied since 2026-10-20 — the share depends on desk pitch vs the 1.5 m radius, so it carries no finding and no verdict until validated", "spec §11 co-presence headline, B vs 30 % (S37); withdrawn as a finding by owner decision 2026-10-20 (item 1)"),
	same_abs_s: th(asm(1, "s", "owner decision 2026-10-20, item 2"), "s", "a difference in seconds (walk, wait, time lost per person) smaller than this reads \"≈ same\"", "owner decision 2026-10-20 (materiality band, item 2)"),
	same_rel: th(asm(.05, "share of the reference value", "owner decision 2026-10-20, item 2"), "share of the reference value", "a difference smaller than this share of the reference (A, or the threshold for a finding) reads \"≈ same\"", "owner decision 2026-10-20 (materiality band, item 2)"),
	same_pp: th(asm(.02, "share (percentage points ÷ 100)", "review round 3 value"), "share (percentage points ÷ 100)", "a difference of two shares smaller than 2 percentage points reads \"≈ same\"", "A (owner decision 2026-10-20 named 1 s or 5 %; the share rule is the review round 3 value)"),
	egress_travel_m: th(src(40, "m", "VBBL 3.4.2.5", { note: "values given by the owner, 2026-10-20 item 8" }), "m", "travel distance from a desk to the nearest exit-stair door, building not sprinklered", "NBC / VBBL 3.4.2.5, 40 m (owner decision 2026-10-20, item 8)"),
	egress_travel_m_sprinklered: th(src(45, "m", "VBBL 3.4.2.5", { note: "values given by the owner, 2026-10-20 item 8; sprinklered assumed A" }), "m", "travel distance from a desk to the nearest exit-stair door, sprinklered building — the limit the verdict uses (sprinklered assumed, A)", "NBC / VBBL 3.4.2.5, 45 m sprinklered (owner decision 2026-10-20, item 8); sprinklered assumed A"),
	cafe_seats: th(asm(1, "peak people ÷ seats", "owner decision 2026-10-20, item 4"), "peak people ÷ seats", "café / kitchen peak occupancy above its seat targets: more people than seats at the busiest moment", "owner decision 2026-10-20 (item 4, scorecard row \"Coffee Bar peak ÷ seats\")")
};
const RB = ["robustness", "ui"];
const variant = (id, assumption, label, applies_to) => ({
	id,
	assumption,
	label,
	applies_to,
	read_by: RB,
	legacy: true
});
const rvariant = (id, assumption, label) => ({
	id,
	assumption,
	label,
	applies_to: "residential",
	read_by: RB
});
/** The nine robustness variants in today's order (`ui/src/ab/robustness.ts` ROBUSTNESS.variants), selected by `applies_to`. */
const ROBUSTNESS_RECORDS = [
	variant("trips-0.7", "trips", "trip rates × 0.7", "office"),
	variant("trips-1.3", "trips", "trip rates × 1.3", "office"),
	variant("lunch-out-0.15", "lunch_out", "lunch out of the building 0.15", "office"),
	variant("lunch-out-0.35", "lunch_out", "lunch out of the building 0.35", "office"),
	variant("radius-1.2", "radius", "encounter radius 1.2 m", "all"),
	variant("radius-1.8", "radius", "encounter radius 1.8 m", "all"),
	variant("speed-0.9", "speed", "walking speed × 0.9", "all"),
	variant("speed-1.1", "speed", "walking speed × 1.1", "all"),
	variant("desk-other", "desk", "the other desk policy", "office"),
	rvariant("parcels-0.6", "parcels", "parcel pickups and couriers × 0.6"),
	rvariant("parcels-1.6", "parcels", "parcel pickups and couriers × 1.6"),
	rvariant("courier-day", "courier_timing", "courier timing day-heavy (RM-1: 09–18 90 %)"),
	rvariant("courier-evening", "courier_timing", "courier timing evening-heavy (RM-3: 42 / 34 / 24 %)"),
	rvariant("laundry-1.0", "laundry", "laundry 1.0 sessions a week"),
	rvariant("laundry-2.5", "laundry", "laundry 2.5 sessions a week")
];
const LIBRARY = {
	library_version: "1.0",
	sources: [
		{
			id: "S8",
			cite: "Daamen & Hoogendoorn 2010, Procedia Engineering 3 (door capacity)"
		},
		{
			id: "S10",
			cite: "Designing Buildings, Lifts for office buildings"
		},
		{
			id: "S11",
			cite: "CIBSE Guide D, chapter 3"
		},
		{
			id: "S12",
			cite: "Peters Research, An alternate approach to traffic analysis for residential buildings"
		},
		{
			id: "S15",
			cite: "Workspace Consultants, desk occupation"
		},
		{
			id: "S16",
			cite: "Goldstein, Tessier, Khan 2011, Space layout in occupant behavior simulation"
		},
		{
			id: "S20",
			cite: "Tabak 2008, PhD thesis, TU Eindhoven, https://pure.tue.nl/ws/files/3363389/200910371.pdf"
		},
		{
			id: "S37",
			cite: "Sailer et al., Measuring Interaction in Workplaces"
		},
		{
			id: "T5",
			cite: "ASHRAE 62.1-2022 Addendum ab, Table 6-1"
		},
		{
			id: "T9",
			cite: "NREL / NRCan openstudio-standards NECB2020 space_types.json and NECB2015 schedules.json (NECB 2020 Table A-8.4.3.3)"
		},
		{
			id: "T10",
			cite: "City of Vancouver Energy Modelling Guidelines §2.2.1"
		},
		{
			id: "T14",
			cite: "Duarte et al. 2013, INL"
		},
		{
			id: "T15",
			cite: "Hong et al., LBNL Occupancy Simulator"
		},
		{
			id: "T17",
			cite: "Gwynne et al. 2019, bathroom dwell time"
		},
		{
			id: "WK1",
			cite: "City of Vancouver Building By-law 2019, Div. B §3.7 Health Requirements",
			read: "v"
		},
		{
			id: "WK2",
			cite: "NRC 2022 public review, proposed change to NBC 2020 Div. B 3.7.2.2 (quotes the current text and Tables A–C)",
			read: "v"
		},
		{
			id: "WK4",
			cite: "City of Ottawa, Calculating occupant load",
			read: "s"
		},
		{
			id: "WK6",
			cite: "Kose H. 2024, Current status and issues regarding the number of sanitary fixtures installed in Japan, CIB W062 Symposium",
			read: "v"
		},
		{
			id: "WK10",
			cite: "WMF 1500 F brochure 09/2023",
			read: "v"
		},
		{
			id: "WK13",
			cite: "Southampton SU, \"Install more microwaves\" submission",
			read: "s"
		},
		{
			id: "VBBL",
			cite: "NBC / VBBL 3.4.2.5 maximum travel distance to an exit (values given by the owner, decision 2026-10-20 item 8)"
		},
		{
			id: "RM-1",
			cite: "Ranjbari, Diehl, Dalla Chiara, Goodchild 2023, Transportation Research Record 2677(3) (residential parcel lockers)",
			read: "v"
		},
		{
			id: "RM-3",
			cite: "Carson Data Team 2026, Multifamily Delivery Data Report",
			read: "v"
		},
		{
			id: "RM-5",
			cite: "U.S. BLS, American Time Use Survey 2024, Table A-1",
			read: "v"
		},
		{
			id: "RM-6",
			cite: "Canada Post, parcel lockers for apartments and condos",
			read: "s"
		},
		{
			id: "RM-7",
			cite: "Regional District of Okanagan-Similkameen 2016, best practice guide (multi-family waste)",
			read: "v"
		},
		{
			id: "RM-8",
			cite: "U.S. DOE 2022, test procedures for residential clothes washers",
			read: "v"
		},
		{
			id: "RM-9",
			cite: "Multi-Family Laundry Association, water conservation",
			read: "s"
		},
		{
			id: "RM-10",
			cite: "washer / dryer cycle times (search summary)",
			read: "s"
		},
		{
			id: "RM-11",
			cite: "City of Vancouver, 2024 Transportation Survey Report",
			read: "s"
		},
		{
			id: "RM-12",
			cite: "City of Vancouver news release 2023-05-31 (cycling)",
			read: "s"
		},
		{
			id: "RM-13",
			cite: "Statistics Canada, The Daily 2025-06-17, Time Use Survey 2022",
			read: "s"
		},
		{
			id: "RM-14",
			cite: "Placer.ai, The State of Grocery (Q1 2025)",
			read: "s"
		},
		{
			id: "RM-15",
			cite: "Placer.ai 2025-01-21, Coffee Fix: Starbucks and Dunkin’ in 2024",
			read: "v"
		},
		{
			id: "RM-16",
			cite: "JLL, A coffee comeback",
			read: "s"
		},
		{
			id: "RM-18",
			cite: "NPD Group (CREST), solo diners",
			read: "s"
		},
		{
			id: "RM-19",
			cite: "NAICS 722515 establishment / employment counts",
			read: "s"
		},
		{
			id: "RM-20",
			cite: "Freight TAILS (URBACT), Cross River Partnership 2018",
			read: "s"
		},
		{
			id: "RM-21",
			cite: "Chalmers, Modeling urban freight generation",
			read: "s"
		},
		{
			id: "RM-22",
			cite: "City of Vancouver, private waste hauler collection hours",
			read: "s"
		},
		{
			id: "RM-23",
			cite: "CIBSE Guide D, flats 5–7 % / 5 min, as quoted by Peters Research",
			read: "s"
		},
		{
			id: "RM-24",
			cite: "Siikonen 2013, Traffic patterns in hotels and residential buildings",
			read: "s"
		}
	],
	entries: [
		OFFICE,
		RESIDENTIAL,
		RETAIL_FOOD,
		SHARED,
		SERVICE
	],
	presets: {
		office: {
			entries: ["office"],
			profiles_from: "office",
			elevator: "office",
			read_by: ["config", "ui"],
			legacy: true
		},
		residential: {
			entries: ["residential"],
			profiles_from: "residential",
			elevator: "residential",
			read_by: ["config", "ui"],
			legacy: true
		},
		"mixed-use": {
			entries: ["office", "residential"],
			profiles_from: "office+unit-invited",
			elevator: "office",
			entrance_share: {
				street: asm(.6, "share"),
				"parkade-elevator": asm(.3, "share"),
				loading: asm(.1, "share")
			},
			read_by: [
				"config",
				"sim",
				"ui"
			],
			legacy: true
		}
	},
	generic: {
		thresholds: THRESHOLD_RECORDS,
		robustness: ROBUSTNESS_RECORDS
	}
};
/** SHA-256 of the canonical JSON of the built-in library (§2.6 "Library hash"). */
const LIBRARY_HASH = hashOf(LIBRARY);
//#endregion
//#region packages/sim-core/src/plan/schema.ts
const PROGRAMME_TAGS = [
	"lobby",
	"reception",
	"open-plan",
	"cellular",
	"meeting",
	"cafe-kitchen",
	"print-aux",
	"wc",
	"corridor",
	"stair",
	"elevator-lobby",
	"parcel-room",
	"amenity",
	"unit",
	"retail",
	"parkade-lobby",
	"loading",
	"other",
	"laundry",
	"garbage-room",
	"bike-room",
	"storage"
];
/** Ordered by rank: an actor may enter iff room.access ≤ actor.access (spec §1.4). */
const ACCESS_CLASSES = [
	"public",
	"occupant",
	"invited",
	"staff"
];
/** Access groups (spec §1.4, owner 2026-10-22, D1–D10, step 3, D3): the four classes plus the residential groups. */
const ACCESS_GROUPS = [
	"public",
	"occupant",
	"invited",
	"staff",
	"resident",
	"visitor",
	"courier"
];
const ZONE_TAGS = [
	"desk",
	"seat",
	"queue-line",
	"service-point",
	"door",
	"waiting-area"
];
const TAG_DEFAULTS = tagDefaults(LIBRARY);
/** Tags whose rooms get auto-generated targets when they have none (spec §1.2). */
const AUTO_TARGET_TAGS = [
	"open-plan",
	"cellular",
	"meeting",
	"cafe-kitchen",
	"amenity",
	"retail",
	"unit"
];
const WC_USES = [
	"women",
	"men",
	"all"
];
const FIXTURE_KINDS = [
	"wc",
	"urinal",
	"lavatory",
	"drink",
	"microwave"
];
const SEE_THROUGH = [
	"solid",
	"glazed",
	"frosted",
	"perforated"
];
const ELEMENT_WALK = ["blocks", "passable"];
const ELEMENT_USE = [
	"none",
	"seat",
	"counter",
	"gathering"
];
const THRESHOLD_KINDS = [
	"door",
	"opening",
	"glazed",
	"half",
	"steps",
	"ramp"
];
//#endregion
//#region packages/sim-core/src/geom.ts
function signedArea(p) {
	let s = 0;
	for (let i = 0; i < p.length; i++) {
		const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
		s += x1 * y2 - x2 * y1;
	}
	return s / 2;
}
const area = (p) => Math.abs(signedArea(p));
function centroid(p) {
	const a = signedArea(p);
	let cx = 0, cy = 0;
	for (let i = 0; i < p.length; i++) {
		const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
		const k = x1 * y2 - x2 * y1;
		cx += (x1 + x2) * k;
		cy += (y1 + y2) * k;
	}
	return [cx / (6 * a), cy / (6 * a)];
}
function edges(p) {
	return p.map((v, i) => [v, p[(i + 1) % p.length]]);
}
function pointInPolygon([x, y], p) {
	let inside = false;
	for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
		const [xi, yi] = p[i], [xj, yj] = p[j];
		if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
	}
	return inside;
}
function distPointSeg([px, py], [[ax, ay], [bx, by]]) {
	const dx = bx - ax, dy = by - ay;
	const L2 = dx * dx + dy * dy;
	const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segLength = ([a, b]) => dist(a, b);
/** Intersection point of segments p and q (endpoints inclusive), or null. Parallel segments → null. */
function segIntersect([p1, p2], [q1, q2]) {
	const rx = p2[0] - p1[0], ry = p2[1] - p1[1];
	const sx = q2[0] - q1[0], sy = q2[1] - q1[1];
	const den = rx * sy - ry * sx;
	if (Math.abs(den) < 1e-12) return null;
	const qpx = q1[0] - p1[0], qpy = q1[1] - p1[1];
	const t = (qpx * sy - qpy * sx) / den;
	const u = (qpx * ry - qpy * rx) / den;
	if (t < -1e-12 || t > 1 + 1e-12 || u < -1e-12 || u > 1 + 1e-12) return null;
	return [p1[0] + t * rx, p1[1] + t * ry];
}
/** Segment `s` lies on segment `e` within eps (both endpoints within eps of e). */
const segOnSeg = (s, e, eps) => distPointSeg(s[0], e) <= eps && distPointSeg(s[1], e) <= eps;
/** Parts of edge e not covered by any of the collinear cut segments (within eps). */
function subtractSegs(e, cuts, eps) {
	const [a, b] = e;
	const L = segLength(e);
	if (L === 0) return [];
	const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
	const proj = (p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
	const iv = cuts.filter((c) => segOnSeg(c, e, eps)).map((c) => [proj(c[0]), proj(c[1])].sort((m, n) => m - n)).sort((m, n) => m[0] - n[0]);
	const out = [];
	let cur = 0;
	const at = (s) => [a[0] + ux * s, a[1] + uy * s];
	for (const [s0, s1] of iv) {
		if (s0 > cur + eps) out.push([at(cur), at(s0)]);
		cur = Math.max(cur, s1);
	}
	if (cur < L - eps) out.push([at(cur), b]);
	return out;
}
const cross3 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const samePt = (a, b, eps) => dist(a, b) <= eps;
/** Segments p1p2 and q1q2 cross at one interior point of both (touching or collinear overlap is not a crossing). */
function properCrossing(p1, p2, q1, q2) {
	const d1 = cross3(q1, q2, p1), d2 = cross3(q1, q2, p2), d3 = cross3(p1, p2, q1), d4 = cross3(p1, p2, q2);
	const T = 1e-12;
	return (d1 > T && d2 < -1e-12 || d1 < -1e-12 && d2 > T) && (d3 > T && d4 < -1e-12 || d3 < -1e-12 && d4 > T);
}
/** ≥ 3 vertices, non-zero area, no repeated vertex, no two non-adjacent edges crossing. */
function isSimplePolygon(p) {
	if (!Array.isArray(p) || p.length < 3 || Math.abs(signedArea(p)) < 1e-12) return false;
	const n = p.length;
	for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (samePt(p[i], p[j], 1e-12)) return false;
	for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
		if (i === 0 && j === n - 1) continue;
		if (properCrossing(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false;
	}
	return true;
}
/** Split each edge at the points of `pts` lying on it (within eps, not at its ends). */
function splitAt(es, pts, eps) {
	const out = [];
	for (const [a, b] of es) {
		const on = pts.filter((p) => distPointSeg(p, [a, b]) <= eps && !samePt(p, a, eps) && !samePt(p, b, eps)).sort((p, q) => dist(a, p) - dist(a, q));
		let prev = a;
		for (const p of on) if (dist(prev, p) > eps) {
			out.push([prev, p]);
			prev = p;
		}
		out.push([prev, b]);
	}
	return out;
}
/** Drop repeated vertices and vertices lying between collinear neighbours, except those in `keep` (drawn vertices). */
function dropCollinear(p, keep = [], eps = 1e-9) {
	const q = p.slice();
	const kept = (v) => keep.some((k) => samePt(k, v, eps));
	for (let changed = true; changed && q.length > 3;) {
		changed = false;
		for (let i = 0; i < q.length && q.length > 3; i++) {
			const a = q[(i + q.length - 1) % q.length], b = q[i], c = q[(i + 1) % q.length];
			const between = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) >= 0;
			if (samePt(a, b, eps) || Math.abs(cross3(a, b, c)) <= eps * Math.max(1, dist(a, c)) && between && !kept(b)) {
				q.splice(i, 1);
				changed = true;
				break;
			}
		}
	}
	return q;
}
/**
* Chain directed edges into one closed boundary after cancelling coincident opposite pairs (a shared wall). Null when
* the remaining edges do not form exactly one cycle. `start` = the preferred first vertex.
*/
function chainBoundary(es, eps, start) {
	const left = es.filter(([a, b]) => dist(a, b) > eps);
	for (let i = 0; i < left.length; i++) for (let j = i + 1; j < left.length; j++) if (samePt(left[i][0], left[j][1], eps) && samePt(left[i][1], left[j][0], eps)) {
		left.splice(j, 1);
		left.splice(i, 1);
		i--;
		break;
	}
	if (!left.length) return null;
	let k = start ? left.findIndex((e) => samePt(e[0], start, eps)) : 0;
	if (k < 0) k = 0;
	let cur = left.splice(k, 1)[0];
	const poly = [cur[0]];
	while (left.length) {
		const nexts = left.filter((e) => samePt(e[0], cur[1], eps));
		if (nexts.length !== 1) return null;
		cur = nexts[0];
		left.splice(left.indexOf(cur), 1);
		poly.push(cur[0]);
	}
	return samePt(cur[1], poly[0], eps) ? poly : null;
}
/** Length of boundary two polygons share (collinear overlapping edge stretches, either direction). */
function sharedBoundary(a, b, eps) {
	let s = 0;
	for (const [p, q] of edges(a)) {
		const L = dist(p, q);
		if (L === 0) continue;
		const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
		const off = (r) => Math.abs((r[0] - p[0]) * uy - (r[1] - p[1]) * ux), along = (r) => (r[0] - p[0]) * ux + (r[1] - p[1]) * uy;
		for (const [c, d] of edges(b)) {
			if (off(c) > eps || off(d) > eps) continue;
			const lo = Math.max(0, Math.min(along(c), along(d))), hi = Math.min(L, Math.max(along(c), along(d)));
			if (hi > lo) s += hi - lo;
		}
	}
	return s;
}
/**
* `outer − inner` for `inner` inside `outer` and sharing boundary with it (a carve against a wall): one simple
* counter-clockwise polygon, or null (an island needs a hole; a pinch leaves two pieces).
*/
function polygonDifference(outer, inner, eps) {
	const poly = chainBoundary([...splitAt(edges(outer), inner, eps), ...splitAt(edges(inner), outer, eps).map(([p, q]) => [q, p])], eps, outer.find((v) => !inner.some((w) => samePt(v, w, eps)) && !pointInPolygon(v, inner)));
	if (!poly) return null;
	const out = dropCollinear(poly, outer);
	return isSimplePolygon(out) && signedArea(out) > 0 ? out : null;
}
/** `a ∪ b` for two polygons sharing a boundary stretch: one simple counter-clockwise polygon, or null. */
function polygonUnion(a, b, eps) {
	const poly = chainBoundary([...splitAt(edges(a), b, eps), ...splitAt(edges(b), a, eps)], eps, a.find((v) => !b.some((w) => samePt(v, w, eps))));
	if (!poly) return null;
	const out = dropCollinear(poly, a);
	return isSimplePolygon(out) && signedArea(out) > 0 ? out : null;
}
/**
* Split a polygon by the segment `line`. The line must cross the boundary exactly twice; otherwise `crossings` says how
* often it does. `left` = the part left of the line direction.
*/
function splitPolygon(p, [s0, s1]) {
	const hits = [];
	const rx = s1[0] - s0[0], ry = s1[1] - s0[1];
	for (let k = 0; k < p.length; k++) {
		const c = p[k], d = p[(k + 1) % p.length], sx = d[0] - c[0], sy = d[1] - c[1];
		const den = rx * sy - ry * sx;
		if (Math.abs(den) < 1e-15) continue;
		const t = ((c[0] - s0[0]) * sy - (c[1] - s0[1]) * sx) / den, u = ((c[0] - s0[0]) * ry - (c[1] - s0[1]) * rx) / den;
		if (t >= -1e-12 && t <= 1 + 1e-12 && u >= -1e-12 && u < 1 - 1e-12) hits.push({
			k,
			p: [s0[0] + t * rx, s0[1] + t * ry]
		});
	}
	if (hits.length !== 2) return { crossings: hits.length };
	const [h1, h2] = hits[0].k <= hits[1].k ? hits : [hits[1], hits[0]];
	const dedupe = (q) => q.filter((v, i) => !samePt(v, q[(i + q.length - 1) % q.length], 1e-12));
	const A = dedupe([
		h1.p,
		...p.slice(h1.k + 1, h2.k + 1),
		h2.p
	]);
	const B = dedupe([
		h2.p,
		...p.slice(h2.k + 1),
		...p.slice(0, h1.k + 1),
		h1.p
	]);
	if (A.length < 3 || B.length < 3) return { crossings: 1 };
	const c = centroid(A);
	return rx * (c[1] - s0[1]) - ry * (c[0] - s0[0]) > 0 ? {
		left: dropCollinear(A, p),
		right: dropCollinear(B, p)
	} : {
		left: dropCollinear(B, p),
		right: dropCollinear(A, p)
	};
}
/** Triangles of a simple polygon by ear clipping (collinear vertices skipped); counter-clockwise. */
function triangulate(poly) {
	const p = signedArea(poly) < 0 ? [...poly].reverse() : poly.slice();
	const out = [];
	for (let guard = 0; p.length > 3 && guard < 1e5; guard++) {
		let cut = false;
		for (let i = 0; i < p.length; i++) {
			const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
			const cr = cross3(a, b, c);
			if (Math.abs(cr) <= 1e-14) {
				p.splice(i, 1);
				cut = true;
				break;
			}
			if (cr < 0) continue;
			if (p.some((q) => q !== a && q !== b && q !== c && cross3(a, b, q) > 0 && cross3(b, c, q) > 0 && cross3(c, a, q) > 0)) continue;
			out.push([
				a,
				b,
				c
			]);
			p.splice(i, 1);
			cut = true;
			break;
		}
		if (!cut) break;
	}
	if (p.length === 3 && Math.abs(cross3(p[0], p[1], p[2])) > 1e-14) out.push([
		p[0],
		p[1],
		p[2]
	]);
	return out;
}
/** Clip a polygon by a convex counter-clockwise polygon (Sutherland–Hodgman); the signed area of the result is exact. */
function clipConvex(subject, clip) {
	let out = subject;
	for (let i = 0; i < clip.length && out.length; i++) {
		const a = clip[i], b = clip[(i + 1) % clip.length], inp = out;
		out = [];
		for (let k = 0; k < inp.length; k++) {
			const P = inp[k], Q = inp[(k + 1) % inp.length], sp = cross3(a, b, P), sq = cross3(a, b, Q);
			if (sp >= 0) out.push(P);
			if (sp >= 0 !== sq >= 0) {
				const t = sp / (sp - sq);
				out.push([P[0] + t * (Q[0] - P[0]), P[1] + t * (Q[1] - P[1])]);
			}
		}
	}
	return out;
}
/** Area of the intersection of two simple polygons. */
function overlapArea(a, b) {
	const box = (p) => [
		Math.min(...p.map((q) => q[0])),
		Math.max(...p.map((q) => q[0])),
		Math.min(...p.map((q) => q[1])),
		Math.max(...p.map((q) => q[1]))
	];
	const [ax0, ax1, ay0, ay1] = box(a), [bx0, bx1, by0, by1] = box(b);
	if (ax1 <= bx0 || bx1 <= ax0 || ay1 <= by0 || by1 <= ay0) return 0;
	const subj = signedArea(b) < 0 ? [...b].reverse() : b;
	let s = 0;
	for (const t of triangulate(a)) {
		const c = clipConvex(subj, t);
		if (c.length >= 3) s += signedArea(c);
	}
	return Math.max(0, s);
}
//#endregion
//#region packages/sim-core/src/programmes/labels.ts
const cache$2 = /* @__PURE__ */ new WeakMap();
function compile(lib) {
	const hit = cache$2.get(lib);
	if (hit) return hit;
	const pats = [], legacy = [];
	let order = 0;
	for (const e of lib.entries) for (const s of e.what_where.spaces) for (const p of s.synonyms ?? []) {
		const step2 = s.tag ?? s.step2_tag ?? "other";
		pats.push({
			re: new RegExp(p.pattern, "i"),
			entry: e.id,
			tag: s.tag,
			step2,
			li: p.legacy_index ?? Infinity,
			order: order++
		});
		if (p.legacy_index !== void 0 && s.tag !== null) legacy.push([
			p.legacy_index,
			p.pattern,
			s.tag
		]);
	}
	legacy.sort((a, b) => a[0] - b[0]);
	const c = {
		pats,
		legacyTable: legacy.map(([, p, t]) => [p, t]),
		legacy: legacy.map(([, p, t]) => [new RegExp(p, "i"), t])
	};
	cache$2.set(lib, c);
	return c;
}
/** The library's legacy synonym list, [pattern, tag] in `legacy_index` order (= PRESET_SYNONYMS). */
const legacyList = (lib = LIBRARY) => compile(lib).legacyTable.map(([p, t]) => [p, t]);
/** Legacy sense of a label: plan synonyms, then the legacy list, first match (today's `matchLabel`). */
function legacyMatch(label, planSynonyms = {}, lib = LIBRARY) {
	const s = label.trim();
	for (const [pat, tag] of Object.entries(planSynonyms)) if (new RegExp(pat, "i").test(s)) return tag;
	for (const [re, tag] of compile(lib).legacy) if (re.test(s)) return tag;
}
/** The senses of a label: per entry (library order) its best match (lowest legacy_index, then file order). */
function sensesOf(label, lib = LIBRARY) {
	const s = label.trim(), best = /* @__PURE__ */ new Map();
	for (const p of compile(lib).pats) {
		if (!p.re.test(s)) continue;
		const b = best.get(p.entry);
		if (!b || p.li < b.li || p.li === b.li && p.order < b.order) best.set(p.entry, p);
	}
	return lib.entries.filter((e) => best.has(e.id)).map((e) => {
		const p = best.get(e.id);
		return {
			entry: e.id,
			tag: p.tag,
			step2_tag: p.step2
		};
	});
}
/** §11.5 resolver. Zero senses → "other" (rule 9, unknown label); one skeleton-only sense → "other" too (rule 9). */
function resolveLabel(label, ctx, lib = LIBRARY) {
	const s = label.trim(), senses = sensesOf(s, lib);
	for (const [pat, tag] of Object.entries(ctx.planSynonyms ?? {})) if (new RegExp(pat, "i").test(s)) return {
		tag,
		rule: "plan",
		senses
	};
	if (senses.length === 0) return {
		tag: "other",
		rule: "legacy",
		senses
	};
	if (senses.length === 1) return {
		tag: senses[0].tag ?? "other",
		rule: "single",
		senses
	};
	const legacy = {
		tag: legacyMatch(s, {}, lib) ?? "other",
		rule: "legacy",
		senses
	};
	const O = ctx.levelAnchors.office, R = ctx.levelAnchors.residential;
	const office = senses.find((x) => x.entry === "office"), other = senses.find((x) => x.entry !== "office");
	const side = (which) => which === "office" ? office : other;
	if (O > 0 && R === 0) {
		const x = side("office");
		return x ? {
			tag: x.step2_tag,
			rule: "context",
			senses
		} : legacy;
	}
	if (R > 0 && O === 0) {
		const x = side("other");
		return x ? {
			tag: x.step2_tag,
			rule: "context",
			senses
		} : legacy;
	}
	if (O > 0 && R > 0 && O !== R) {
		const x = side(O > R ? "office" : "other");
		return x ? {
			tag: x.step2_tag,
			rule: "majority",
			senses
		} : legacy;
	}
	return legacy;
}
/** Whether a label matches an ACTIVE synonym (a record that owns a tag) or the plan's synonyms (§1.3 rule 9). */
function hasActiveMatch(label, planSynonyms = {}, lib = LIBRARY) {
	const s = label.trim();
	for (const pat of Object.keys(planSynonyms)) if (new RegExp(pat, "i").test(s)) return true;
	return compile(lib).pats.some((p) => p.tag !== null && p.re.test(s));
}
const OFFICE_ANCHORS = /* @__PURE__ */ new Set(["open-plan", "cellular"]);
/** §11.5 rule 3 counts per level from the stated file: stated tags, or tags of non-colliding labels; colliding rooms never count. */
function levelAnchorsOf(stated, lib = LIBRARY) {
	const syn = stated?.synonyms ?? {}, out = /* @__PURE__ */ new Map();
	for (const r of Array.isArray(stated?.rooms) ? stated.rooms : []) {
		if (!r || typeof r !== "object") continue;
		const c = out.get(r.level) ?? {
			office: 0,
			residential: 0
		};
		out.set(r.level, c);
		let tag = r.tag;
		if (tag === void 0 && typeof r.label === "string") {
			const probe = resolveLabel(r.label, {
				planSynonyms: syn,
				levelAnchors: {
					office: 0,
					residential: 0
				}
			}, lib);
			if (probe.rule === "plan" || probe.senses.length <= 1) tag = probe.tag;
		}
		if (tag && OFFICE_ANCHORS.has(tag)) c.office++;
		if (tag === "unit") c.residential++;
	}
	return out;
}
/** Tag of every untagged, labelled room of a stated plan by `resolveLabel` (the loader's rule 9 / §11.5). */
function resolveRooms(stated, lib = LIBRARY) {
	const syn = stated?.synonyms ?? {}, anchors = levelAnchorsOf(stated, lib), out = /* @__PURE__ */ new Map();
	for (const r of Array.isArray(stated?.rooms) ? stated.rooms : []) {
		if (!r || typeof r !== "object" || r.tag !== void 0 || typeof r.label !== "string") continue;
		out.set(r.id, resolveLabel(r.label, {
			planSynonyms: syn,
			level: r.level,
			levelAnchors: anchors.get(r.level) ?? {
				office: 0,
				residential: 0
			}
		}, lib));
	}
	return out;
}
/** `W_SYNONYM_AMBIGUOUS` per colliding room of a stated plan (§11.5; beside the plan, never in `plan.warnings`). */
function labelReport(stated, lib = LIBRARY) {
	const out = [];
	const rooms = Array.isArray(stated?.rooms) ? stated.rooms : [];
	const res = resolveRooms(stated, lib);
	for (const r of rooms) {
		const x = r && res.get(r.id);
		if (!x || x.rule === "plan" || x.senses.length < 2) continue;
		out.push({
			code: "W_SYNONYM_AMBIGUOUS",
			room: r.id,
			level: r.level,
			label: r.label,
			senses: x.senses,
			chosen: x.tag,
			rule: x.rule
		});
	}
	return out;
}
/** Text of a collision for the UI: "‹label› read as ‹space› (‹rule›); other meaning: ‹…›" (§11.5). */
function collisionText(w, lib = LIBRARY) {
	const nameOf = (s) => lib.entries.find((e) => e.id === s.entry)?.what_where.spaces.find((x) => (x.tag ?? x.step2_tag) === s.step2_tag && s.tag === null === (x.tag === null))?.name ?? s.step2_tag;
	const chosen = w.senses.find((s) => s.step2_tag === w.chosen) ?? w.senses[0];
	const others = w.senses.filter((s) => s !== chosen).map((s) => `${nameOf(s)} (${s.entry})`);
	return `${w.label} read as ${nameOf(chosen)} (${w.rule}); other meaning: ${others.join(", ")}`;
}
/** The plan-level synonym entry that stores a one-time collision choice: `"^‹escaped label›$": tag` (§11.5). */
const choiceEntry = (label, tag) => [`^${label.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, tag];
/** §11.8 W5: a public room is a `retail` room, or a `cafe-kitchen` room whose stated access is "public". */
const isPublicRoom = (r) => r.tag === "retail" || r.tag === "cafe-kitchen" && r.access === "public";
/**
* `programmesOf(plan, config)` (§11.5): the entries owning an anchor tag of a room on `levels_in_run` (all levels when
* empty), in library order, ∪ the preset record's entries.
*/
function programmesOf(plan, config = {}, lib = LIBRARY) {
	const lv = config.scenario?.levels_in_run ?? [], on = (l) => !lv.length || lv.includes(l);
	const tags = new Set(plan.rooms.filter((r) => on(r.level)).map((r) => r.tag));
	const preset = lib.presets[config.preset ?? "office"];
	const want = new Set(preset?.entries ?? []);
	for (const e of lib.entries) if (e.what_where.spaces.some((s) => s.tag !== null && s.role === "anchor" && tags.has(s.tag))) want.add(e.id);
	if (lib.entries.some((e) => e.id === "retail-food") && plan.rooms.some((r) => on(r.level) && isPublicRoom(r))) want.add("retail-food");
	return lib.entries.map((e) => e.id).filter((id) => want.has(id));
}
//#endregion
//#region packages/sim-core/src/plan/elements.ts
/** Default `height_m` when a file omits it: `gaze.furniture_top_m` (§2.7, 0.75 m). */
const FURNITURE_TOP_M = .75;
/** Default drawing thickness of a segment element [m] (§1.2). */
const SEGMENT_THICKNESS_M = .1;
/** Head clearance below which a passable element that blocks sight draws `W_PASSABLE_LOW` (§1.2, A). */
const PASSABLE_CLEAR_M = 2;
/** The derived view of one `obstacles[]` entry (§1.3 rule 10): defaults filled, the entry itself untouched. */
function resolveElement(o, furnitureTop = FURNITURE_TOP_M) {
	const r = {
		id: o.id,
		level: o.level,
		thickness_m: o.thickness_m ?? .1,
		height_m: typeof o.height_m === "number" && o.height_m > 0 ? o.height_m : furnitureTop,
		bottom_m: o.bottom_m ?? 0,
		see_through: o.see_through ?? "solid",
		walk: o.walk ?? "blocks",
		use: o.use ?? "none"
	};
	if (o.polygon) r.polygon = o.polygon;
	if (o.segment) r.segment = o.segment;
	if (o.band_m) r.band_m = o.band_m;
	if (o.transmission !== void 0) r.transmission = o.transmission;
	if (o.capacity !== void 0) r.capacity = o.capacity;
	if (o.name !== void 0) r.name = o.name;
	if (o.category !== void 0) r.category = o.category;
	return r;
}
/** Walk = "blocks" (the default): read by the walk grid, the perch lattice and VGA; a passable element is invisible to all three. */
const isBlocking = (o) => (o.walk ?? "blocks") === "blocks";
/**
* Sight transmission τ(z) where a sightline crosses the element at height z (§1.2): 1 outside [bottom_m, height_m];
* inside it solid 0 · glazed 1 · frosted 0 in [z0, z1] (inclusive), 1 elsewhere · perforated `transmission`.
*/
function tauAt(e, z) {
	if (z < e.bottom_m || z > e.height_m) return 1;
	switch (e.see_through) {
		case "solid": return 0;
		case "glazed": return 1;
		case "frosted": return e.band_m && z >= e.band_m[0] && z <= e.band_m[1] ? 0 : 1;
		case "perforated": return e.transmission ?? 1;
	}
}
/** τ ≡ 1 at every height: the element never changes a sightline (glazed, or perforated with t = 1). */
const isTransparent = (e) => e.see_through === "glazed" || e.see_through === "perforated" && (e.transmission ?? 1) >= 1;
/** Smallest τ over the heights [z0, z1] ∩ [bottom_m, height_m] (1 when they do not meet). */
function minTau(e, z0, z1) {
	const lo = Math.max(z0, e.bottom_m), hi = Math.min(z1, e.height_m);
	if (lo > hi) return 1;
	switch (e.see_through) {
		case "solid": return 0;
		case "glazed": return 1;
		case "frosted": return e.band_m && e.band_m[0] <= hi && e.band_m[1] >= lo ? 0 : 1;
		case "perforated": return e.transmission ?? 1;
	}
}
/** Heights where τ changes (bottom, top, band ends): the breakpoints of the gaze pass's elevation split. */
function tauBreaks(e) {
	return e.see_through === "frosted" && e.band_m ? [
		e.bottom_m,
		e.height_m,
		e.band_m[0],
		e.band_m[1]
	] : [e.bottom_m, e.height_m];
}
const num$1 = (x) => typeof x === "number" && Number.isFinite(x);
const isPt$2 = (p) => Array.isArray(p) && p.length === 2 && p.every(num$1);
/**
* §1.3 rule 11 on one `obstacles[]` array: `E_ELEMENT_GEOMETRY` (exactly one of polygon / segment; polygon ≥ 3 points;
* segment of two points, length > ε), `E_ELEMENT_OUTSIDE` (both segment ends inside one room polygon of its level or on
* its boundary within ε), `E_ELEMENT_FIELD` (a field out of range, or `band_m` / `transmission` / `capacity` stated
* without the matching `see_through` / `use`, or missing where required), and the warning `W_PASSABLE_LOW`.
* Rule 1 (level exists, ids unique) is the loader's.
*/
function checkElements(obstacles, rooms, eps) {
	const errors = [], warnings = [];
	for (const o of obstacles) {
		const at = `obstacles/${o.id}`;
		const field = (msg) => errors.push({
			code: "E_ELEMENT_FIELD",
			message: `${at}: ${msg}`
		});
		const hasP = o.polygon !== void 0, hasS = o.segment !== void 0;
		if (hasP === hasS) {
			errors.push({
				code: "E_ELEMENT_GEOMETRY",
				message: `${at}: exactly one of polygon or segment`
			});
			continue;
		}
		if (hasP && !(Array.isArray(o.polygon) && o.polygon.length >= 3 && o.polygon.every(isPt$2))) {
			errors.push({
				code: "E_ELEMENT_GEOMETRY",
				message: `${at}: polygon needs ≥ 3 [x,y]`
			});
			continue;
		}
		if (hasS) {
			const s = o.segment;
			if (!(Array.isArray(s) && s.length === 2 && s.every(isPt$2))) {
				errors.push({
					code: "E_ELEMENT_GEOMETRY",
					message: `${at}: segment needs [[x1,y1],[x2,y2]]`
				});
				continue;
			}
			const [a, b] = o.segment;
			if (!(Math.hypot(b[0] - a[0], b[1] - a[1]) > eps)) {
				errors.push({
					code: "E_ELEMENT_GEOMETRY",
					message: `${at}: segment length ≤ ε`
				});
				continue;
			}
			const inOrOn = (p, poly) => pointInPolygon(p, poly) || edges(poly).some((e) => distPointSeg(p, e) <= eps);
			if (!rooms.some((r) => r.level === o.level && inOrOn(a, r.polygon) && inOrOn(b, r.polygon))) errors.push({
				code: "E_ELEMENT_OUTSIDE",
				message: `${at}: both segment ends must lie in one room of level ${o.level} (or on its boundary)`
			});
		}
		if (o.thickness_m !== void 0 && !(num$1(o.thickness_m) && o.thickness_m > 0)) field("thickness_m must be > 0");
		if (o.height_m !== void 0 && !(num$1(o.height_m) && o.height_m > 0)) field("height_m must be > 0");
		const e = resolveElement(o);
		if (o.bottom_m !== void 0 && !(num$1(o.bottom_m) && o.bottom_m >= 0 && o.bottom_m < e.height_m)) field("bottom_m must be ≥ 0 and < height_m");
		if (o.see_through !== void 0 && !SEE_THROUGH.includes(o.see_through)) field(`unknown see_through "${o.see_through}"`);
		if (o.walk !== void 0 && !ELEMENT_WALK.includes(o.walk)) field(`unknown walk "${o.walk}"`);
		if (o.use !== void 0 && !ELEMENT_USE.includes(o.use)) field(`unknown use "${o.use}"`);
		if (o.name !== void 0 && typeof o.name !== "string") field("name must be text");
		if (o.category !== void 0 && typeof o.category !== "string") field("category must be text");
		if (e.see_through === "frosted") {
			const bm = o.band_m;
			if (bm === void 0) field("frosted needs band_m");
			else if (!(Array.isArray(bm) && bm.length === 2 && bm.every(num$1) && e.bottom_m <= bm[0] && bm[0] < bm[1] && bm[1] <= e.height_m)) field("band_m must be [z0, z1] with bottom_m ≤ z0 < z1 ≤ height_m");
		} else if (o.band_m !== void 0) field("band_m stated without see_through \"frosted\"");
		if (e.see_through === "perforated") {
			if (o.transmission === void 0) field("perforated needs transmission");
			else if (!(num$1(o.transmission) && o.transmission >= 0 && o.transmission <= 1)) field("transmission must be in [0, 1]");
		} else if (o.transmission !== void 0) field("transmission stated without see_through \"perforated\"");
		if (e.use === "seat" || e.use === "gathering") {
			if (o.capacity === void 0) {
				if (e.use === "seat") field("use \"seat\" needs capacity");
			} else if (!(Number.isInteger(o.capacity) && o.capacity >= 1)) field("capacity must be an integer ≥ 1");
		} else if (o.capacity !== void 0) field("capacity stated without use \"seat\" or \"gathering\"");
		const lowTau = e.see_through === "frosted" ? e.band_m && e.band_m[0] < 2 ? 0 : 1 : minTau(e, e.bottom_m, Math.min(e.height_m, 2));
		if (e.walk === "passable" && e.bottom_m < 2 && lowTau < 1) {
			const lo = e.see_through === "frosted" && e.band_m ? Math.max(e.bottom_m, e.band_m[0]) : e.bottom_m;
			const hi = Math.min(2, e.height_m, e.see_through === "frosted" && e.band_m ? e.band_m[1] : Infinity);
			warnings.push(`W_PASSABLE_LOW ${at}: walk-through, but ${e.see_through === "perforated" ? "screens" : "blocks"} sight between ${lo} m and ${hi} m, below the 2 m head clearance`);
		}
	}
	return {
		errors,
		warnings
	};
}
//#endregion
//#region packages/sim-core/src/plan/thresholds.ts
/** Passable kinds (§1.2): a room-graph edge, opens the walk-grid boundary, emits `door_crossing`. */
const PASSABLE_KINDS = /* @__PURE__ */ new Set([
	"door",
	"opening",
	"steps",
	"ramp"
]);
/** Kind-only fields per kind (§1.2 table). `width_m` and `rooms` apply to every kind. */
const KIND_FIELDS = {
	door: [
		"swing",
		"leaf_into_path",
		"access_controlled"
	],
	opening: [],
	glazed: [
		"see_through",
		"band_m",
		"transmission"
	],
	half: ["height_m"],
	steps: ["rise_m", "length_m"],
	ramp: [
		"rise_m",
		"length_m",
		"speed_factor"
	]
};
/** Every field that belongs to one kind only. */
const KIND_ONLY_FIELDS = [...new Set(Object.values(KIND_FIELDS).flat())];
/** Defaults (§1.2, §15.8; all A except the steps length, D as stair links). */
const HALF_HEIGHT_M = 1.1;
const RAMP_SPEED_FACTOR = .9;
const thresholdKind = (d) => d.kind ?? "door";
const isPassable = (d) => PASSABLE_KINDS.has(thresholdKind(d));
/** A door in the §1.2 sense (capacity bucket, door `queue` records). */
const isDoorKind = (d) => thresholdKind(d) === "door";
function resolveThreshold(d) {
	const kind = thresholdKind(d);
	const t = {
		id: d.id,
		level: d.level,
		kind,
		passable: PASSABLE_KINDS.has(kind),
		capped: kind === "door",
		crossing: null,
		sight: null
	};
	if (kind === "steps" || kind === "ramp") {
		const rise = d.rise_m ?? 0;
		t.crossing = {
			mode: kind,
			rise_m: rise,
			length_m: d.length_m ?? (kind === "steps" ? 1.6 : 12) * rise,
			speed_factor: kind === "ramp" ? d.speed_factor ?? .9 : 1
		};
	}
	if (kind === "glazed") {
		t.sight = {
			see_through: d.see_through ?? "glazed",
			bottom_m: 0,
			height_m: "ceiling"
		};
		if (d.band_m) t.sight.band_m = d.band_m;
		if (d.transmission !== void 0) t.sight.transmission = d.transmission;
	}
	if (kind === "half") t.sight = {
		see_through: "solid",
		bottom_m: 0,
		height_m: d.height_m ?? 1.1
	};
	return t;
}
/**
* The segment element a glazed or half threshold is for sight (§1.2 table; §11.1 "treated exactly as a segment element
* with its resolved properties", `walk` blocks); null for the open kinds. A glazed top is `ceiling_m` (top ≥ the ceiling).
*/
function thresholdElement(d, ceiling_m) {
	const s = resolveThreshold(d).sight;
	if (!s) return null;
	const o = {
		id: d.id,
		level: d.level,
		segment: d.segment,
		height_m: s.height_m === "ceiling" ? ceiling_m : s.height_m,
		bottom_m: 0,
		see_through: s.see_through,
		walk: "blocks"
	};
	if (s.band_m) o.band_m = s.band_m;
	if (s.transmission !== void 0) o.transmission = s.transmission;
	return o;
}
/** A grade level has a street at its floor (§1.2): `grade` as stated, else `kind = "ground"`. */
const isGrade = (l) => l.grade ?? l.kind === "ground";
/** An exit entrance (§1.2): `exit` as stated, else true for a street entrance. */
const isExit = (e) => e.exit ?? e.kind === "street";
/**
* Rule checks on one `doors[]` entry as stated (§1.2): the kind (`E_THRESHOLD_KIND`) and its fields (`E_THRESHOLD_FIELD`).
* Returns the first problem as `{code, field, message}`, or null.
*/
function checkThreshold(d) {
	const kind = d.kind ?? "door";
	if (!THRESHOLD_KINDS.includes(kind)) return {
		code: "E_THRESHOLD_KIND",
		field: "kind",
		message: `kind "${String(d.kind)}" is not one of ${THRESHOLD_KINDS.join(", ")}`
	};
	const k = kind, own = KIND_FIELDS[k];
	const bad = (field, message) => ({
		code: "E_THRESHOLD_FIELD",
		field,
		message
	});
	for (const f of KIND_ONLY_FIELDS) if (d[f] !== void 0 && !own.includes(f)) return bad(f, `${f} is not a field of a ${k} threshold`);
	const pos = (f) => d[f] === void 0 || typeof d[f] === "number" && d[f] > 0;
	if (k === "steps" || k === "ramp") {
		if (!(typeof d.rise_m === "number" && d.rise_m > 0)) return bad("rise_m", `${k} needs rise_m > 0`);
		if (!pos("length_m")) return bad("length_m", "length_m must be > 0");
		if (k === "ramp" && d.speed_factor !== void 0 && !(typeof d.speed_factor === "number" && d.speed_factor > 0 && d.speed_factor <= 1)) return bad("speed_factor", "speed_factor must be in (0, 1]");
	}
	if (k === "half" && !pos("height_m")) return bad("height_m", "height_m must be > 0");
	if (k === "glazed") {
		const st = d.see_through ?? "glazed";
		if (!SEE_THROUGH.includes(st) || st === "solid") return bad("see_through", `see_through "${String(d.see_through)}" must be glazed, frosted or perforated`);
		const band = d.band_m;
		if (st === "frosted" && !(Array.isArray(band) && band.length === 2 && band.every(Number.isFinite) && band[0] >= 0 && band[0] < band[1])) return bad("band_m", "frosted needs band_m [z0, z1], 0 ≤ z0 < z1");
		if (st !== "frosted" && band !== void 0) return bad("band_m", "band_m needs see_through \"frosted\"");
		if (st === "perforated" && !(typeof d.transmission === "number" && d.transmission >= 0 && d.transmission <= 1)) return bad("transmission", "perforated needs transmission in [0, 1]");
		if (st !== "perforated" && d.transmission !== void 0) return bad("transmission", "transmission needs see_through \"perforated\"");
	}
	return null;
}
/** The kind and kind-only fields of a stated entry, exactly as stated (rule 13), for the loaded door. */
function statedThresholdFields(d) {
	const out = {};
	if (d.kind !== void 0) out.kind = d.kind;
	for (const f of KIND_FIELDS[d.kind ?? "door"]) if (!KIND_FIELDS.door.includes(f) && d[f] !== void 0) out[f] = d[f];
	return out;
}
/** The kind's noun for cards and charts (§11.3): door, opening, glazed screen, half wall, steps, ramp. */
const THRESHOLD_NOUN = {
	door: "door",
	opening: "opening",
	glazed: "glazed screen",
	half: "half wall",
	steps: "steps",
	ramp: "ramp"
};
//#endregion
//#region packages/sim-core/src/plan/targets.ts
/**
* `n` points on a hexagonal lattice inside `poly` offset inward by `inset` (spec §1.2, offset 0.6 m A).
* Spacing starts at the hex spacing for n points over the area and shrinks until n fit; points are then
* picked evenly from the lattice in row order. Returns fewer than n only if the inset polygon is too small.
*/
function hexLattice(poly, n, inset = .6) {
	if (n <= 0) return [];
	let s = Math.sqrt(2 * area(poly) / (Math.sqrt(3) * n));
	let best = [];
	for (let k = 0; k < 40 && best.length < n; k++, s *= .9) {
		const pts = latticePoints(poly, s, inset);
		if (pts.length > best.length) best = pts;
	}
	if (best.length <= n) return best;
	return Array.from({ length: n }, (_, i) => best[Math.floor(i * best.length / n)]);
}
function latticePoints(poly, s, inset) {
	const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
	const [x0, x1, y0, y1] = [
		Math.min(...xs),
		Math.max(...xs),
		Math.min(...ys),
		Math.max(...ys)
	];
	const es = edges(poly), dy = s * Math.sqrt(3) / 2, out = [];
	for (let r = 0, y = y0 + inset; y <= y1 - inset + 1e-9; r++, y += dy) for (let x = x0 + inset + (r % 2 ? s / 2 : 0); x <= x1 - inset + 1e-9; x += s) {
		const p = [x, y];
		if (pointInPolygon(p, poly) && es.every((e) => distPointSeg(p, e) >= inset - 1e-9)) out.push(p);
	}
	return out;
}
//#endregion
//#region packages/sim-core/src/population/presets.ts
const OFFICE_PROFILES = entryProfiles(LIBRARY, "office");
/** Residential (A): residents only in v1; a resident's access is `invited` (unit rooms are `invited`, §1.4). */
const RESIDENTIAL_PROFILES = entryProfiles(LIBRARY, "residential");
const PRESET_PROFILES = {
	office: presetProfiles(LIBRARY, "office"),
	residential: presetProfiles(LIBRARY, "residential"),
	"mixed-use": presetProfiles(LIBRARY, "mixed-use")
};
/** Mixed-use entrance shares by kind when the plan declares none (spec §2.3, A; the mixed-use preset record). */
const MIXED_USE_ENTRANCE_SHARE = entranceShares(LIBRARY);
/**
* Stair-vs-lift share for a typical-floor plan (spec §1.3 rule 4): the +1-floor stair share of `vertical.stair_share.up`
* (S10, 0.50) is split across exit stairs, the remainder across elevators. A plan with only one kind gives it everything.
*/
const STAIR_SHARE_PLUS_ONE = .5;
function splitPromotedShares(kinds, stairShare = STAIR_SHARE_PLUS_ONE) {
	const nStair = kinds.filter((k) => k === "stair").length, nLift = kinds.length - nStair;
	const stair = nLift === 0 ? 1 : nStair === 0 ? 0 : stairShare;
	return kinds.map((k) => k === "stair" ? stair / nStair : (1 - stair) / nLift);
}
//#endregion
//#region packages/sim-core/src/plan/loader.ts
const ARRAYS = [
	"levels",
	"rooms",
	"zones",
	"targets",
	"obstacles",
	"doors",
	"entrances",
	"service_points",
	"vertical_links"
];
const isPt$1 = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isPoly$1 = (p) => Array.isArray(p) && p.length >= 3 && p.every(isPt$1);
const isLibrary = (x) => !!x && typeof x === "object" && Array.isArray(x.entries);
const defaultsCache = /* @__PURE__ */ new WeakMap();
const defaultsOf = (lib) => {
	let d = defaultsCache.get(lib);
	if (!d) {
		d = tagDefaults(lib);
		defaultsCache.set(lib, d);
	}
	return d;
};
/**
* Load a stated plan (spec §1, §6). The optional last argument is the programme library (owner 2026-10-22, D1–D10,
* step 2; default the built-in `LIBRARY`): tag defaults come from its space records and labels resolve through it
* (§1.3 rules 9 and 14, §11.5). A `LoadOptions` object is still accepted in that place (rule 4 stair share).
*/
function loadPlan(json, libOrOptions = {}) {
	const lib = isLibrary(libOrOptions) ? libOrOptions : LIBRARY;
	const options = isLibrary(libOrOptions) ? {} : libOrOptions;
	const TAG_DEFAULTS = defaultsOf(lib);
	const errs = [];
	const err = (code, message) => errs.push({
		code,
		message
	});
	const j = json;
	if (!j || typeof j !== "object") return [{
		code: "E_SCHEMA",
		message: "plan is not an object"
	}];
	if (j.schema_version !== "1.0") err("E_SCHEMA", `schema_version must be "1.0"`);
	if (typeof j.id !== "string") err("E_SCHEMA", "id required");
	if (j.units !== "m") err("E_SCHEMA", "units must be \"m\"");
	if (j.frame !== "rhino-world-xy-zup") err("E_SCHEMA", "frame must be \"rhino-world-xy-zup\"");
	for (const k of ARRAYS) if (!Array.isArray(j[k])) err("E_SCHEMA", `${k}[] required`);
	if (errs.length) return errs;
	const eps = j.epsilon_m ?? .01;
	const warnings = [];
	const levelIds = new Set(j.levels.map((l) => l.id));
	for (const k of ARRAYS) {
		const seen = /* @__PURE__ */ new Set();
		for (const e of j[k]) {
			if (typeof e?.id !== "string") err("E_SCHEMA", `${k}: entity without id`);
			else if (seen.has(e.id)) err("E_DUPLICATE_ID", `${k}: duplicate id ${e.id}`);
			seen.add(e?.id);
			if (k !== "levels" && !levelIds.has(e?.level)) err("E_LEVEL", `${k}/${e?.id}: level "${e?.level}" not in levels[]`);
		}
	}
	for (const vl of j.vertical_links) {
		if (vl.type === "ramp" && (!Array.isArray(vl.stops) || vl.stops.some((s) => !s || typeof s !== "object"))) {
			err("E_LINK", `vertical_links/${vl.id}: ramp stops must be an array of stop objects`);
			continue;
		}
		for (const s of vl.stops ?? []) if (!levelIds.has(s.level)) err("E_LEVEL", `vertical_links/${vl.id}: stop level "${s.level}" not in levels[]`);
	}
	if (j.levels.filter((l) => l.kind === "ground").length > 1) err("E_SCHEMA", "at most one level may be \"ground\"");
	for (const l of j.levels) if (l.grade !== void 0 && typeof l.grade !== "boolean") err("E_GRADE", `levels/${l.id}.grade: must be true or false`);
	else if (l.kind === "ground" && l.grade === false) err("E_GRADE", `levels/${l.id}.grade: a "ground" level is a grade level; grade false contradicts it`);
	if (j.entrances.length === 0 && j.vertical_links.length === 0) err("E_NO_ENTRANCE", "plan has no entrance and no vertical link");
	if (errs.length) return errs;
	const levels = [...j.levels].sort((a, b) => a.elevation_m - b.elevation_m);
	const gradeIds = new Set(levels.filter((l) => isGrade(l)).map((l) => l.id));
	const anyGrade = gradeIds.size > 0;
	const resolved = resolveRooms(j, lib);
	const rooms = [];
	for (const r of j.rooms) {
		if (!isPoly$1(r.polygon)) {
			err("E_SCHEMA", `rooms/${r.id}: polygon needs ≥ 3 [x,y]`);
			continue;
		}
		let tag = r.tag;
		if (tag === void 0) {
			if (typeof r.label !== "string") {
				err("E_SCHEMA", `rooms/${r.id}: tag or label required`);
				continue;
			}
			if (!hasActiveMatch(r.label, j.synonyms ?? {}, lib)) {
				tag = "other";
				warnings.push(`W_UNKNOWN_LABEL rooms/${r.id}: label "${r.label}" matched no synonym → other`);
			} else tag = resolved.get(r.id).tag;
		}
		if (!PROGRAMME_TAGS.includes(tag)) {
			err("E_SCHEMA", `rooms/${r.id}: unknown tag "${tag}"`);
			continue;
		}
		const d = TAG_DEFAULTS[tag];
		const a = area(r.polygon);
		if (r.area_m2 !== void 0 && Math.abs(r.area_m2 - a) > .02 * a) err("E_AREA", `rooms/${r.id}: area_m2 ${r.area_m2} ≠ polygon ${a.toFixed(2)} (> 2 %)`);
		if (Array.isArray(r.access)) {
			const bad = r.access.filter((g) => !ACCESS_GROUPS.includes(g));
			if (bad.length || !r.access.length) err("E_ACCESS_GROUP", `rooms/${r.id}.access: ${bad.length ? `unknown group ${bad.map(String).join(", ")}` : "empty group array"} (groups: ${ACCESS_GROUPS.join(", ")})`);
		} else if (r.access !== void 0 && !ACCESS_CLASSES.includes(r.access)) err("E_SCHEMA", `rooms/${r.id}: unknown access "${r.access}"`);
		let capacity = r.capacity ?? Math.floor(a / (r.density_m2_per_person ?? d.density));
		if (tag === "unit") {
			const b = r.unit?.bedrooms;
			if (!Number.isInteger(b) || b < 0) {
				err("E_UNIT", `rooms/${r.id}: unit.bedrooms (integer ≥ 0) required`);
				continue;
			}
			capacity = b === 0 ? 1 : 2 + (b - 1);
		}
		if (r.wc_use !== void 0 && (tag !== "wc" || !WC_USES.includes(r.wc_use))) {
			err("E_WC_USE", `rooms/${r.id}.wc_use: ${tag !== "wc" ? `only on a wc room (this room is ${tag})` : `must be one of ${WC_USES.join(", ")}`}`);
			continue;
		}
		rooms.push({
			id: r.id,
			level: r.level,
			polygon: r.polygon,
			label: r.label,
			tag,
			area_m2: a,
			capacity,
			access: Array.isArray(r.access) ? [...r.access] : r.access ?? d.access,
			is_circulation: r.is_circulation ?? d.circ,
			bookable: r.bookable ?? d.bookable,
			unit: r.unit,
			density_m2_per_person: r.density_m2_per_person,
			ceiling_m2_per_person: r.ceiling_m2_per_person,
			...r.wc_use !== void 0 ? { wc_use: r.wc_use } : {}
		});
	}
	const roomAt = (level, p) => rooms.find((r) => r.level === level && pointInPolygon(p, r.polygon))?.id;
	const doors = [];
	for (const d of j.doors) {
		if (!Array.isArray(d.segment) || d.segment.length !== 2 || !d.segment.every(isPt$1)) {
			err("E_SCHEMA", `doors/${d.id}: segment [[x1,y1],[x2,y2]] required`);
			continue;
		}
		const bad = checkThreshold(d);
		if (bad) {
			err(bad.code, `doors/${d.id}.${bad.field}: ${bad.message}`);
			continue;
		}
		const seg = d.segment;
		const L = segLength(seg);
		if (d.width_m !== void 0 && Math.abs(d.width_m - L) > eps) err("E_DOOR_WIDTH", `doors/${d.id}: width_m ${d.width_m} ≠ segment length ${L.toFixed(3)}`);
		let pair = d.rooms;
		if (pair) {
			const known = (id) => id === "outside" || rooms.some((r) => r.id === id && r.level === d.level);
			if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(known)) {
				err("E_REF", `doors/${d.id}: rooms must name two rooms on ${d.level} (or "outside")`);
				continue;
			}
		} else {
			const on = rooms.filter((r) => r.level === d.level && edges(r.polygon).some((e) => segOnSeg(seg, e, eps))).map((r) => r.id);
			if (on.length === 2) pair = [on[0], on[1]];
			else if (on.length === 1 && (gradeIds.has(d.level) || !isPassable(d))) pair = [on[0], "outside"];
			else if (on.length === 1) {
				err("E_DANGLING_DOOR", `doors/${d.id}: touches one room on non-grade level ${d.level}`);
				continue;
			} else {
				err("E_DOOR_OFF_BOUNDARY", `doors/${d.id}: segment lies on ${on.length} room boundaries (need 1 or 2)`);
				continue;
			}
		}
		doors.push({
			id: d.id,
			level: d.level,
			segment: seg,
			rooms: pair,
			width_m: d.width_m ?? L,
			swing: d.swing ?? "none",
			leaf_into_path: d.leaf_into_path ?? false,
			access_controlled: d.access_controlled ?? false,
			...statedThresholdFields(d)
		});
	}
	const elev = new Map(levels.map((l) => [l.id, l.elevation_m]));
	const links = [];
	for (const v of j.vertical_links) {
		if (v.type !== "stair" && v.type !== "elevator" && v.type !== "ramp") {
			err("E_SCHEMA", `vertical_links/${v.id}: type must be stair|elevator|ramp`);
			continue;
		}
		if (v.type === "ramp") {
			const ss = v.stops, r = v.ramp;
			const positive = (x) => typeof x === "number" && Number.isFinite(x) && x > 0;
			const pathOK = r && Array.isArray(r.path) && r.path.length >= 2 && r.path.every((p) => Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && Number.isFinite(x)));
			if (!Array.isArray(ss) || ss.length !== 2 || ss[0].level === ss[1].level || v.level !== ss[0].level || v.exit === true || v.stair !== void 0 || v.elevator !== void 0 || !r || ![
				"rise_m",
				"length_m",
				"width_m",
				"speed_factor"
			].every((k) => positive(r[k])) || r.speed_factor > 1 || !pathOK) {
				err("E_LINK", "vertical_links/" + v.id + ": invalid ramp geometry, stops or payload");
				continue;
			}
			const dz = Math.abs(elev.get(ss[0].level) - elev.get(ss[1].level));
			const lengths = r.path.slice(1).map((p, i) => Math.hypot(...p.map((x, axis) => x - r.path[i][axis])));
			const endpoint = (i, p) => isPt$1(ss[i].point) && Math.hypot(p[0] - ss[i].point[0], p[1] - ss[i].point[1], p[2] - elev.get(ss[i].level)) <= eps;
			if (!(dz > 0) || Math.abs(r.rise_m - dz) > eps || lengths.some((x) => !(x > 0)) || Math.abs(lengths.reduce((a, b) => a + b, 0) - r.length_m) > eps || !endpoint(0, r.path[0]) || !endpoint(1, r.path.at(-1))) {
				err("E_LINK", "vertical_links/" + v.id + ": ramp measurements disagree with native path");
				continue;
			}
			if (ss.some((s) => !isPt$1(s.point) || !roomAt(s.level, s.point))) {
				err("E_LINK_STOP", "vertical_links/" + v.id + ": ramp landing is not inside a room");
				continue;
			}
			if (ss.some((s) => s.room !== void 0 && s.room !== roomAt(s.level, s.point))) {
				err("E_LINK", "vertical_links/" + v.id + ": stated ramp room disagrees with landing");
				continue;
			}
		}
		const stops = (v.stops ?? []).map((s) => ({
			level: s.level,
			point: s.point,
			zone: s.zone,
			room: isPt$1(s.point) ? roomAt(s.level, s.point) : void 0
		}));
		const open = v.type !== "ramp" && stops.length === 1 && !anyGrade;
		if (!open && (v.type !== "elevator" ? stops.length !== 2 : stops.length < 2)) {
			err("E_LINK", `vertical_links/${v.id}: ${v.type} has ${stops.length} stops`);
			continue;
		}
		const bad = stops.filter((s) => !s.room);
		if (bad.length) {
			err("E_LINK_STOP", `vertical_links/${v.id}: stop on ${bad.map((s) => s.level).join(",")} is not inside a room`);
			continue;
		}
		const link = {
			id: v.id,
			level: v.level,
			type: v.type,
			stops,
			exit: v.type === "stair" ? v.exit ?? true : false
		};
		if (v.type === "stair") {
			if (!(v.stair?.width_m > 0)) {
				err("E_LINK", `vertical_links/${v.id}: stair.width_m required`);
				continue;
			}
			const rise = v.stair.rise_m ?? (open ? levels.find((l) => l.id === stops[0].level)?.floor_to_floor_m : Math.abs(elev.get(stops[0].level) - elev.get(stops[1].level)));
			if (!(rise > 0)) {
				err("E_LINK", `vertical_links/${v.id}: one-stop stair needs stair.rise_m or the level's floor_to_floor_m`);
				continue;
			}
			link.stair = {
				rise_m: rise,
				length_m: v.stair.length_m ?? 1.6 * rise,
				width_m: v.stair.width_m
			};
		} else if (v.type === "ramp") link.ramp = structuredClone(v.ramp);
		else {
			if (!Number.isInteger(v.elevator?.car_capacity)) {
				err("E_LINK", `vertical_links/${v.id}: elevator.car_capacity required`);
				continue;
			}
			link.elevator = { ...v.elevator };
		}
		links.push(link);
	}
	const banks = /* @__PURE__ */ new Map();
	for (const l of links) if (l.type === "elevator" && l.elevator.interval_s !== void 0) for (const s of l.stops) {
		const key = `${s.level}|${s.room}|${l.stops.map((x) => x.level).sort().join(",")}`;
		const b = banks.get(key) ?? banks.set(key, {
			links: [],
			values: []
		}).get(key);
		b.links.push(l.id);
		b.values.push(l.elevator.interval_s);
	}
	for (const [key, b] of banks) if (new Set(b.values).size > 1) warnings.push(`W_BANK_INTERVAL: lift bank ${b.links.join(", ")} on ${key.split("|")[0]} states interval_s ${b.values.join(", ")}; using ${Math.min(...b.values)} s`);
	const entrances = [];
	for (const e of j.entrances) {
		if (e.door === void 0 === (e.vertical_link === void 0)) {
			err("E_SCHEMA", `entrances/${e.id}: exactly one of door | vertical_link`);
			continue;
		}
		const door = e.door !== void 0 ? doors.find((d) => d.id === e.door) : void 0;
		if (e.door !== void 0 && !door) err("E_REF", `entrances/${e.id}: door ${e.door} not found`);
		else if (door && !isPassable(door)) err("E_REF", `entrances/${e.id}.door: ${e.door} is a ${door.kind} threshold, not passable`);
		if (e.exit !== void 0 && (typeof e.exit !== "boolean" || !door || !isPassable(door) || door.rooms[1] !== "outside" || !gradeIds.has(door.level))) err("E_EXIT", `entrances/${e.id}.exit: only legal on an entrance whose door is a passable threshold to outside on a grade level`);
		if (e.vertical_link !== void 0 && !links.some((l) => l.id === e.vertical_link && l.stops.some((s) => s.level === e.level))) err("E_REF", `entrances/${e.id}: vertical_link ${e.vertical_link} not found or has no stop on ${e.level}`);
		if (e.vertical_link !== void 0 && links.some((l) => l.id === e.vertical_link && l.type === "ramp")) err("E_ENTRANCE_KIND", "entrances/" + e.id + ": an internal ramp cannot be an entrance");
		if ((e.kind === "elevator" || e.kind === "stair") && anyGrade) err("E_ENTRANCE_KIND", `entrances/${e.id}: kind ${e.kind} only legal on a plan with no grade level`);
		if (typeof e.arrival_share !== "number") err("E_SCHEMA", `entrances/${e.id}: arrival_share required`);
		entrances.push({
			id: e.id,
			level: e.level,
			door: e.door,
			vertical_link: e.vertical_link,
			kind: e.kind,
			arrival_share: e.arrival_share,
			...e.exit !== void 0 ? { exit: e.exit } : {}
		});
	}
	if (entrances.length) {
		const sum = entrances.reduce((s, e) => s + e.arrival_share, 0);
		if (Math.abs(sum - 1) > 1e-6) err("E_SHARE", `entrance arrival_share sums to ${sum}, not 1`);
	} else if (!anyGrade) {
		const promoted = links.filter((l) => l.type === "elevator" || l.exit);
		if (!promoted.length && links.some((l) => l.type === "ramp")) err("E_NO_ENTRANCE", "internal ramps cannot supply an arrival entrance");
		const shares = splitPromotedShares(promoted.map((l) => l.type), options.stair_share ?? .5);
		promoted.forEach((l, i) => entrances.push({
			id: `auto-${l.id}`,
			level: l.level,
			vertical_link: l.id,
			kind: l.type,
			arrival_share: shares[i],
			auto_generated: true
		}));
		warnings.push("W_TYPICAL_FLOOR: no ground level — elevators and exit stairs promoted to entrances; lobby scenes skipped");
	} else err("E_NO_ENTRANCE", `plan has grade level ${[...gradeIds].join(", ")} but no entrance`);
	const targets = [];
	const heading = (p, room) => {
		const c = centroid(room.polygon);
		return p[0] === c[0] && p[1] === c[1] ? 0 : Math.atan2(c[1] - p[1], c[0] - p[0]) * 180 / Math.PI;
	};
	for (const t of j.targets) {
		const room = rooms.find((r) => r.id === (t.room ?? roomAt(t.level, t.point)));
		if (!isPt$1(t.point) || !room) {
			err("E_TARGET_OUTSIDE", `targets/${t.id}: point is in no room`);
			continue;
		}
		if (t.fixture !== void 0) {
			const okKind = FIXTURE_KINDS.includes(t.fixture);
			const okRoom = okKind && ([
				"wc",
				"urinal",
				"lavatory"
			].includes(t.fixture) ? room.tag === "wc" : room.tag === "cafe-kitchen");
			if (!okKind || t.type !== "equipment" || !okRoom) {
				err("E_FIXTURE", `targets/${t.id}.fixture: ${!okKind ? `unknown fixture "${t.fixture}"` : t.type !== "equipment" ? `only on an equipment target (this one is ${t.type})` : `a ${t.fixture} fixture cannot be in a ${room.tag} room`}`);
				continue;
			}
		}
		targets.push({
			id: t.id,
			level: t.level,
			point: t.point,
			room: room.id,
			type: t.type,
			assignment: t.assignment,
			heading_deg: t.heading_deg ?? heading(t.point, room),
			...t.fixture !== void 0 ? { fixture: t.fixture } : {}
		});
	}
	for (const r of rooms) {
		if (!AUTO_TARGET_TAGS.includes(r.tag) || targets.some((t) => t.room === r.id)) continue;
		const pts = hexLattice(r.polygon, r.capacity);
		if (pts.length < r.capacity) warnings.push(`W_TARGETS rooms/${r.id}: only ${pts.length} of ${r.capacity} targets fit`);
		pts.forEach((p, i) => targets.push({
			id: `${r.id}-t${i}`,
			level: r.level,
			point: p,
			room: r.id,
			type: TAG_DEFAULTS[r.tag].target,
			assignment: r.tag === "open-plan" || r.tag === "cellular" || r.tag === "unit" ? "assigned" : "shared",
			heading_deg: heading(p, r),
			auto_generated: true
		}));
	}
	const zones = [];
	for (const z of j.zones) {
		if (!isPoly$1(z.polygon) || !ZONE_TAGS.includes(z.tag)) {
			err("E_SCHEMA", `zones/${z.id}: polygon and tag required`);
			continue;
		}
		const room = z.room ?? roomAt(z.level, centroid(z.polygon));
		if (!room) {
			err("E_ZONE_OUTSIDE", `zones/${z.id}: centroid is in no room`);
			continue;
		}
		if (z.programme !== void 0) {
			const pd = PROGRAMME_TAGS.includes(z.programme) ? TAG_DEFAULTS[z.programme] : void 0;
			if (!pd || pd.role !== "transient" || pd.circ) {
				err("E_ZONE_PROGRAMME", `zones/${z.id}.programme: "${z.programme}" is not a transient programme tag (not unit, open-plan, cellular or circulation)`);
				continue;
			}
			const rp = rooms.find((x) => x.id === room).polygon;
			const near = (p) => pointInPolygon(p, rp) || edges(rp).some((e) => distPointSeg(p, e) <= eps);
			const mids = edges(z.polygon).map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
			if (![...z.polygon, ...mids].every(near)) {
				err("E_ZONE_OUTSIDE", `zones/${z.id}: polygon is not inside room ${room} within epsilon_m`);
				continue;
			}
		}
		zones.push({
			id: z.id,
			level: z.level,
			polygon: z.polygon,
			room,
			tag: z.tag,
			capacity: z.capacity,
			...z.programme !== void 0 ? { programme: z.programme } : {}
		});
	}
	for (const s of j.service_points) {
		const t = targets.find((x) => x.id === s.target);
		if (!t || t.type !== "counter") err("E_REF", `service_points/${s.id}: target ${s.target} must be a counter`);
	}
	if (j.count_lines !== void 0) {
		const eps0 = j.epsilon_m ?? .01;
		if (!Array.isArray(j.count_lines)) err("E_SCHEMA", "count_lines must be an array");
		else {
			const doorIds = new Set(j.doors.map((d) => d?.id));
			const seen = /* @__PURE__ */ new Set();
			for (const c of j.count_lines) {
				if (typeof c?.id !== "string") {
					err("E_SCHEMA", "count_lines: entry without id");
					continue;
				}
				if (seen.has(c.id)) err("E_DUPLICATE_ID", `count_lines/${c.id}: duplicate id`);
				else if (doorIds.has(c.id)) err("E_DUPLICATE_ID", `count_lines/${c.id}: id also names a threshold (every passable threshold is a counting line under its own id)`);
				seen.add(c.id);
				if (!levelIds.has(c.level)) err("E_LEVEL", `count_lines/${c.id}: level "${c.level}" not in levels[]`);
				const sg = c.segment;
				if (!(Array.isArray(sg) && sg.length === 2 && sg.every(isPt$1))) err("E_COUNT_LINE", `count_lines/${c.id}.segment: [[x1,y1],[x2,y2]] required`);
				else if (!(segLength(sg) > eps0)) err("E_COUNT_LINE", `count_lines/${c.id}.segment: length ${segLength(sg).toFixed(4)} m is not longer than epsilon_m ${eps0} m`);
				if (c.name !== void 0 && typeof c.name !== "string") err("E_SCHEMA", `count_lines/${c.id}.name: must be a string`);
			}
		}
	}
	const el = checkElements(j.obstacles, rooms, eps);
	errs.push(...el.errors);
	warnings.push(...el.warnings);
	if (errs.length) return errs;
	return {
		schema_version: "1.0",
		id: j.id,
		name: j.name,
		source: j.source,
		units: "m",
		frame: "rhino-world-xy-zup",
		epsilon_m: eps,
		synonyms: j.synonyms ?? {},
		levels,
		rooms,
		zones,
		targets,
		obstacles: j.obstacles,
		doors,
		entrances,
		service_points: j.service_points,
		vertical_links: links,
		...j.count_lines !== void 0 ? { count_lines: j.count_lines } : {},
		warnings
	};
}
const isLoaderError = (x) => Array.isArray(x);
//#endregion
//#region packages/sim-core/src/plan/synonyms.ts
const PRESET_SYNONYMS = Object.fromEntries(legacyList());
/** Plan-level synonyms are merged over the preset table: plan entries are tried first. The legacy sense of a label. */
function matchLabel(label, planSynonyms = {}) {
	const s = label.trim();
	for (const table of [planSynonyms, PRESET_SYNONYMS]) for (const [pat, tag] of Object.entries(table)) if (new RegExp(pat, "i").test(s)) return tag;
}
//#endregion
//#region packages/sim-core/src/spatial/grid.ts
const DIRS = [
	[1, 0],
	[0, 1],
	[-1, 0],
	[0, -1],
	[1, 1],
	[-1, 1],
	[-1, -1],
	[1, -1]
];
function buildGrid(plan, level, cell, opts = {}) {
	const eps = plan.epsilon_m;
	const rooms = plan.rooms.map((r, i) => [r, i]).filter(([r]) => r.level === level);
	const blocking = plan.obstacles.filter((o) => o.level === level && isBlocking(o));
	const polyEls = blocking.filter((o) => o.polygon), polys = polyEls.map((o) => o.polygon);
	const segs = blocking.flatMap((o) => o.segment ? [o.segment] : []);
	const opens = (d) => isPassable(d) && !(opts.closeSteps && d.kind === "steps");
	const doors = plan.doors.filter((d) => d.level === level && opens(d)).map((d) => d.segment);
	const xs = rooms.flatMap(([r]) => r.polygon.map((p) => p[0])), ys = rooms.flatMap(([r]) => r.polygon.map((p) => p[1]));
	const x0 = xs.length ? Math.min(...xs) : 0, y0 = ys.length ? Math.min(...ys) : 0;
	const nx = xs.length ? Math.ceil((Math.max(...xs) - x0) / cell) : 0, ny = ys.length ? Math.ceil((Math.max(...ys) - y0) / cell) : 0;
	const walkable = new Uint8Array(nx * ny), room = new Int32Array(nx * ny).fill(-1), nbr = new Uint8Array(nx * ny);
	const boundary = rooms.flatMap(([r]) => edges(r.polygon));
	const g = {
		level,
		x0,
		y0,
		cell,
		nx,
		ny,
		walkable,
		room,
		nbr,
		walls: [
			...boundary.flatMap((e) => subtractSegs(e, doors, eps)),
			...polys.flatMap((p) => edges(p)),
			...segs
		],
		doors,
		warnings: []
	};
	const holds = new Uint8Array(polys.length);
	for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
		const c = centre(g, iy * nx + ix);
		const hit = rooms.find(([r]) => pointInPolygon(c, r.polygon));
		let inside = false;
		for (let k = 0; k < polys.length; k++) if (pointInPolygon(c, polys[k])) {
			inside = true;
			holds[k] = 1;
		}
		if (hit && !inside) {
			walkable[iy * nx + ix] = 1;
			room[iy * nx + ix] = hit[1];
		}
	}
	polyEls.forEach((o, k) => {
		if (!holds[k]) g.warnings.push(`W_ELEMENT_NO_CELL obstacles/${o.id}: blocking footprint holds no ${cell} m walk-cell centre on ${level}, so it blocks no walking; draw it as a segment`);
	});
	const tol = eps + cell / 2;
	const levelDoors = plan.doors.filter((d) => d.level === level && opens(d));
	const joining = /* @__PURE__ */ new Map();
	const doorsJoining = (a, b) => {
		const key = a < b ? `${a},${b}` : `${b},${a}`;
		let v = joining.get(key);
		if (!v) {
			const ia = plan.rooms[a].id, ib = plan.rooms[b].id;
			v = levelDoors.filter((d) => d.rooms[0] === ia && d.rooms[1] === ib || d.rooms[0] === ib && d.rooms[1] === ia).map((d) => d.segment);
			joining.set(key, v);
		}
		return v;
	};
	const legalCrossing = (s, ra, rb) => {
		const via = ra === rb ? [] : doorsJoining(ra, rb);
		return boundary.every((e) => {
			const p = segIntersect(s, e);
			return !p || via.some((d) => distPointSeg(p, d) <= tol);
		});
	};
	const ok = (ix, iy) => ix >= 0 && iy >= 0 && ix < nx && iy < ny && walkable[iy * nx + ix] === 1;
	for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
		if (!ok(ix, iy)) continue;
		const i = iy * nx + ix;
		for (let d = 0; d < 8; d++) {
			const [dx, dy] = DIRS[d];
			if (!ok(ix + dx, iy + dy)) continue;
			if (dx && dy && (!ok(ix + dx, iy) || !ok(ix, iy + dy))) continue;
			const j = (iy + dy) * nx + ix + dx;
			const move = [centre(g, i), centre(g, j)];
			if (legalCrossing(move, room[i], room[j]) && !segs.some((s) => meets(move, s))) nbr[i] |= 1 << d;
		}
	}
	const held = levelDoors.map(resolveThreshold).filter((t) => t.crossing);
	if (held.length) {
		const walk = opts.walk_mps ?? 1.34, stair = opts.stair_mps ?? .48;
		const pen = /* @__PURE__ */ new Map();
		for (let i = 0; i < nx * ny; i++) for (let d = 0; d < 8; d++) {
			if (!(nbr[i] & 1 << d)) continue;
			const move = [centre(g, i), centre(g, i + DIRS[d][1] * nx + DIRS[d][0])];
			let extra = 0;
			for (const t of held) {
				const c = t.crossing, seg = plan.doors.find((x) => x.id === t.id).segment;
				if (segIntersect(move, seg)) extra += (c.mode === "steps" ? c.length_m / stair : c.length_m / (walk * c.speed_factor)) * walk;
			}
			if (extra > 0) pen.set(i * 8 + d, extra);
		}
		g.penalty = pen;
	}
	return g;
}
/** Segments meet (endpoints inclusive), collinear overlap included: a move along a blocking segment's line meets it. */
function meets(p, q) {
	if (segIntersect(p, q)) return true;
	const [a, b] = p, [c, d] = q;
	const rx = b[0] - a[0], ry = b[1] - a[1];
	const cross = (x, y) => rx * (y - a[1]) - ry * (x - a[0]);
	const L = Math.hypot(rx, ry);
	if (Math.abs(cross(c[0], c[1])) > 1e-9 * L || Math.abs(cross(d[0], d[1])) > 1e-9 * L) return false;
	const t = (x, y) => ((x - a[0]) * rx + (y - a[1]) * ry) / (L * L);
	const t0 = t(c[0], c[1]), t1 = t(d[0], d[1]);
	return Math.max(t0, t1) >= -1e-12 && Math.min(t0, t1) <= 1 + 1e-12;
}
function centre(g, i) {
	return [g.x0 + (i % g.nx + .5) * g.cell, g.y0 + (Math.floor(i / g.nx) + .5) * g.cell];
}
/** Walkable cell containing p, else the nearest walkable cell within 2 cells, else -1. */
function cellOf(g, p) {
	const ix = Math.floor((p[0] - g.x0) / g.cell), iy = Math.floor((p[1] - g.y0) / g.cell);
	let best = -1, bd = Infinity;
	for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
		const x = ix + dx, y = iy + dy;
		if (x < 0 || y < 0 || x >= g.nx || y >= g.ny || !g.walkable[y * g.nx + x]) continue;
		const d = dist(p, centre(g, y * g.nx + x));
		if (d < bd) {
			bd = d;
			best = y * g.nx + x;
		}
	}
	return best;
}
const lineOfSight = (g, a, b) => g.walls.every((w) => !segIntersect([a, b], w));
/** Cells reachable from cell `start` (BFS over legal moves). */
function reachable(g, start) {
	const seen = new Uint8Array(g.nx * g.ny), q = [start];
	seen[start] = 1;
	while (q.length) {
		const i = q.pop();
		for (let d = 0; d < 8; d++) {
			if (!(g.nbr[i] & 1 << d)) continue;
			const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
			if (!seen[j]) {
				seen[j] = 1;
				q.push(j);
			}
		}
	}
	return seen;
}
/**
* A* (octile) from `from` to `to`, then string pulling to a polyline. null if unreachable.
* `forbidden[roomIndex]` = 1 blocks that room's cells (access classes, spec §1.4); the straight-line shortcut is then
* taken only inside one room (a chord through two aligned doors of a forbidden room is not checked, A).
*/
function findPath(g, from, to, forbidden) {
	const s = cellOf(g, from), t = cellOf(g, to);
	if (s < 0 || t < 0) return null;
	if (forbidden && (forbidden[g.room[s]] || forbidden[g.room[t]])) return null;
	if ((!forbidden || g.room[s] === g.room[t]) && lineOfSight(g, from, to)) return [from, to];
	const n = g.nx * g.ny, gs = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
	const [tx, ty] = [t % g.nx, Math.floor(t / g.nx)];
	const h = (i) => {
		const dx = Math.abs(i % g.nx - tx), dy = Math.abs(Math.floor(i / g.nx) - ty);
		return g.cell * (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy));
	};
	const heap = new Heap();
	gs[s] = 0;
	heap.push(s, h(s));
	while (heap.size) {
		const i = heap.pop();
		if (i === t) break;
		if (closed[i]) continue;
		closed[i] = 1;
		for (let d = 0; d < 8; d++) {
			if (!(g.nbr[i] & 1 << d)) continue;
			const j = i + DIRS[d][1] * g.nx + DIRS[d][0];
			if (forbidden && forbidden[g.room[j]]) continue;
			const c = gs[i] + (d < 4 ? g.cell : g.cell * Math.SQRT2) + (g.penalty?.get(i * 8 + d) ?? 0);
			if (c < gs[j]) {
				gs[j] = c;
				prev[j] = i;
				heap.push(j, c + h(j));
			}
		}
	}
	if (gs[t] === Infinity) return null;
	const cells = [];
	for (let i = t; i !== -1; i = prev[i]) cells.push(centre(g, i));
	const pts = [
		from,
		...cells.reverse(),
		to
	];
	const out = [from];
	let cur = from;
	for (let i = 0; i < pts.length - 1;) {
		let k = pts.length - 1;
		while (k > i + 1 && !lineOfSight(g, cur, pts[k])) k--;
		if (k === i + 1 && !lineOfSight(g, cur, pts[k])) {
			const via = doorVia(g, cur, pts[k]);
			if (via && (via[0] !== cur[0] || via[1] !== cur[1]) && lineOfSight(g, cur, via)) {
				out.push(via);
				cur = via;
				continue;
			}
		}
		out.push(pts[k]);
		cur = pts[k];
		i = k;
	}
	return out;
}
/** Point inside the door opening nearest to where the move a→b crosses the door's line; null if no door is near. */
function doorVia(g, a, b) {
	let best = null, bd = Infinity;
	for (const [d0, d1] of g.doors) {
		const dx = d1[0] - d0[0], dy = d1[1] - d0[1], L = Math.hypot(dx, dy);
		const rx = b[0] - a[0], ry = b[1] - a[1], den = rx * dy - ry * dx;
		if (L === 0 || Math.abs(den) < 1e-12) continue;
		const t = ((d0[0] - a[0]) * dy - (d0[1] - a[1]) * dx) / den;
		if (t < -1e-9 || t > 1 + 1e-9) continue;
		const x = [a[0] + t * rx, a[1] + t * ry];
		const off = distPointSeg(x, [d0, d1]);
		if (off > g.cell / 2 + .05 || off >= bd) continue;
		const m = Math.min(.3, L / 3), s = Math.max(m, Math.min(L - m, ((x[0] - d0[0]) * dx + (x[1] - d0[1]) * dy) / L));
		best = [d0[0] + dx * s / L, d0[1] + dy * s / L];
		bd = off;
	}
	return best;
}
const polylineLength = (p) => p.slice(1).reduce((s, q, i) => s + dist(p[i], q), 0);
var Heap = class {
	ids = [];
	keys = [];
	get size() {
		return this.ids.length;
	}
	push(id, key) {
		const { ids, keys } = this;
		let i = ids.length;
		ids.push(id);
		keys.push(key);
		while (i > 0) {
			const p = i - 1 >> 1;
			if (keys[p] <= key) break;
			ids[i] = ids[p];
			keys[i] = keys[p];
			i = p;
		}
		ids[i] = id;
		keys[i] = key;
	}
	pop() {
		const { ids, keys } = this;
		const top = ids[0], id = ids.pop(), key = keys.pop();
		if (ids.length) {
			let i = 0;
			for (;;) {
				let c = 2 * i + 1;
				if (c >= ids.length) break;
				if (c + 1 < ids.length && keys[c + 1] < keys[c]) c++;
				if (keys[c] >= key) break;
				ids[i] = ids[c];
				keys[i] = keys[c];
				i = c;
			}
			ids[i] = id;
			keys[i] = key;
		}
		return top;
	}
};
//#endregion
//#region packages/sim-core/src/metrics/static.ts
function staticMetrics(plan, spatial) {
	const grid = (level) => spatial.grids.find((g) => g.level === level);
	const pathLen = (level, a, b) => {
		const p = findPath(grid(level), a, b);
		return p ? polylineLength(p) : null;
	};
	const nearest = (level, from, to) => {
		const ds = to.map((p) => pathLen(level, from, p)).filter((d) => d !== null);
		return ds.length ? Math.min(...ds) : null;
	};
	const stops = (level, type) => plan.vertical_links.filter((v) => v.type !== "ramp" && (!type || v.type === type)).flatMap((v) => v.stops.filter((s) => s.level === level));
	const area_schedule = {};
	for (const r of plan.rooms) {
		const lv = area_schedule[r.level] ??= {};
		lv[r.tag] = (lv[r.tag] ?? 0) + r.area_m2;
	}
	const total = plan.rooms.reduce((s, r) => s + r.area_m2, 0);
	const circ = plan.rooms.filter((r) => r.is_circulation).reduce((s, r) => s + r.area_m2, 0);
	const room_to_core_m = {};
	for (const r of plan.rooms) room_to_core_m[r.id] = nearest(r.level, centroid(r.polygon), stops(r.level).map((s) => s.point));
	const dd = [];
	for (const lv of plan.levels) {
		const desks = plan.targets.filter((t) => t.level === lv.id && t.type === "desk");
		for (let i = 0; i < desks.length; i++) for (let k = i + 1; k < desks.length; k++) {
			const d = pathLen(lv.id, desks[i].point, desks[k].point);
			if (d !== null) dd.push(d);
		}
	}
	const share = (m) => dd.length ? dd.filter((d) => d <= m).length / dd.length : 0;
	const residential = [];
	for (const lv of plan.levels) {
		const units = plan.rooms.filter((r) => r.level === lv.id && r.tag === "unit");
		if (!units.length) continue;
		const lifts = stops(lv.id, "elevator");
		const cores = new Set(lifts.map((s) => s.room)).size;
		const corridor = plan.rooms.filter((r) => r.level === lv.id && r.tag === "corridor").reduce((s, r) => {
			const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
			return s + Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
		}, 0);
		const unit_door_to_lift_m = {};
		for (const u of units) {
			const ds = plan.doors.filter((d) => d.rooms.includes(u.id)).map((d) => nearest(lv.id, [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2], lifts.map((s) => s.point))).filter((d) => d !== null);
			unit_door_to_lift_m[u.id] = ds.length ? Math.min(...ds) : null;
		}
		residential.push({
			level: lv.id,
			units: units.length,
			cores,
			units_per_core: cores ? units.length / cores : null,
			corridor_length_per_unit_m: corridor / units.length,
			unit_door_to_lift_m
		});
	}
	return {
		area_schedule,
		circulation_ratio: total ? circ / total : 0,
		room_to_core_m,
		desk_to_desk: {
			pairs: dd.length,
			mean_m: dd.length ? dd.reduce((s, d) => s + d, 0) / dd.length : 0,
			share_le_18: share(18),
			share_le_34: share(34)
		},
		residential
	};
}
//#endregion
//#region packages/sim-core/src/clock.ts
const DT_DEFAULT_S = .1;
/** Seconds → whole steps (nearest), never negative. */
const stepsOf = (seconds, dt) => Math.max(0, Math.round(seconds / dt));
/** Step → sim seconds. Computed as step × dt exactly as the spec states it; frames store this value. */
const timeAt = (step, dt) => step * dt;
//#endregion
//#region packages/sim-core/src/metrics/gazeConfig.ts
function defaultGaze() {
	return {
		enabled: false,
		sample_s: .5,
		eye_m: {
			stand: 1.6,
			seat: 1.2
		},
		max_m: 30,
		ceiling_m: 2.7,
		furniture_top_m: .75,
		az_step_deg: 2,
		elev_window_deg: [-40, 35],
		head_pitch_deg: 0,
		walk: {
			lead_s: 1,
			elev_deg: -10,
			sigma_v_deg: 8,
			sigma_h_deg: 15,
			cut_deg: 60
		},
		stand: {
			phone_down: .3,
			elev_deg: -10,
			sigma_v_deg: 8,
			sigma_h_deg: 30,
			cut_deg: 60
		},
		seat: {
			p_task: .8,
			elev_deg: 0,
			sigma_v_deg: 8,
			sigma_h_deg: 30,
			cut_deg: 60
		},
		seek: {
			duration_s: 1.5,
			p_regular: .1,
			entry_m: 5,
			final_m: 10,
			branch_degree: 3,
			elev_deg: 0,
			sigma_v_deg: 8,
			sigma_h_deg: 30,
			cut_deg: 60
		},
		body: {
			r_m: .25,
			h_stand_m: 1.7,
			h_seat_m: 1.3
		},
		near_m: 4,
		in_view_deg: 100,
		floor_cell_m: .5,
		face_chunk_m: 2,
		z_bin_m: .1,
		u_bin_m: .25,
		zone_cell_m: .5,
		target_z_m: 1.2
	};
}
/** Validation of an enabled block (§2.7): throws RangeError. */
function checkGaze(g, dt_s, record_every_steps) {
	if (!g.enabled) return;
	const frame = dt_s * record_every_steps, k = g.sample_s / frame;
	if (!(g.sample_s > 0) || g.sample_s > .5 + 1e-12 || Math.abs(k - Math.round(k)) > 1e-9 || Math.round(k) < 1) throw new RangeError(`gaze.sample_s ${g.sample_s} must be a multiple of dt × record_every_steps (${frame}) and ≤ 0.5`);
	if (!(g.max_m > 0) || !(g.ceiling_m > 0) || !(g.az_step_deg > 0) || !(g.floor_cell_m > 0) || !(g.face_chunk_m > 0) || !(g.z_bin_m > 0) || !(g.u_bin_m > 0) || !(g.zone_cell_m > 0)) throw new RangeError("gaze: lengths and steps must be > 0");
	if (!(g.elev_window_deg[0] < g.elev_window_deg[1])) throw new RangeError("gaze.elev_window_deg must be [lo, hi] with lo < hi");
}
//#endregion
//#region packages/sim-core/src/config.ts
const DESK_POLICIES = ["assigned", "hot-desk"];
/** The §11.8 W6 / W7 defaults (retail-food library Vals, all A), without the required room lists. */
function publicSpaceDefaults(lib = LIBRARY) {
	const R = (id, k) => num(paramOf(lib, "retail-food", id, k));
	const space = lib.entries.find((e) => e.id === "retail-food")?.what_where.spaces.find((s) => s.name === "public open space");
	return {
		outdoor_dining: { outdoor_seat_share: R("outdoor-seat-share", "outdoor_seat_share") },
		open_space: {
			arrivals_per_m2_h: R("open-space-arrivals", "arrivals_per_m2_h"),
			schedule: space?.schedule ?? "C",
			dwell_s: R("open-space-dwell", "dwell_s"),
			place_m2: R("open-space-place", "place_m2"),
			takeaway_sit_share: R("takeaway-sit", "takeaway_sit_share"),
			takeaway_sit_s: R("takeaway-sit", "takeaway_sit_s")
		}
	};
}
/** The §11.8 W5 defaults of the `public` block, read from the retail-food entry of the library (§11.5). */
function publicDefaults(lib = LIBRARY) {
	const R = (id, k) => num(paramOf(lib, "retail-food", id, k));
	const cafeSpace = lib.entries.find((e) => e.id === "retail-food")?.what_where.spaces.find((s) => s.tag === null && s.step2_tag === "other");
	const shop = lib.entries.find((e) => e.id === "retail-food")?.what_where.spaces.find((s) => s.tag === "retail");
	const arrivals = activityOf(lib, "retail-food", "cafe-arrivals");
	return {
		cafe: {
			arrivals_per_m2_h: num(arrivals.per_m2_h),
			takeaway_share: R("cafe-takeaway", "takeaway_share"),
			takeaway_s: R("cafe-takeaway", "dwell_takeaway_s"),
			dine_in_s: R("cafe-takeaway", "dwell_dine_in_s"),
			staff: R("cafe-staff", "staff"),
			schedule: cafeSpace?.schedule ?? "B"
		},
		retail: {
			m2_per_person: R("shop-occupancy", "density_m2_per_person"),
			k: R("shop-occupancy", "k"),
			dwell_s: R("shop-dwell", "dwell_s"),
			m2_per_staff: R("shop-staff", "m2_per_staff"),
			schedule: shop?.schedule ?? "C"
		}
	};
}
/**
* Defaults per spec §2.1–2.6 (sources cited there). Owner 2026-10-22, D1–D10, step 2: the programme values come from the
* programme library (§11.5; `lib`, default the built-in `LIBRARY`); the physical parameters stay here. The object is
* written in today's key order so every reader (and every `Object.entries` loop of the sim) sees today's order.
*/
function defaultConfig(preset = "office", lib = LIBRARY) {
	const P = (id, k) => num(paramOf(lib, "office", id, k)), PP = (id, k) => pair(paramOf(lib, "office", id, k));
	const E = (k) => paramOf(lib, "office", "elevator", k), ER = (k) => paramOf(lib, "residential", "elevator", k);
	const rate = (id) => num(activityOf(lib, "office", id).per_day), gap = (id) => num(activityOf(lib, "office", id).min_gap_s);
	return {
		config_version: "1.0",
		preset,
		parameters: {
			speed: {
				free_mean_mps: 1.34,
				free_sd_mps: .26,
				clip: [.5, 2.2],
				impaired_stair_mps: .33,
				age_sex_modifier: { mixed: 1 }
			},
			kladek: {
				v0: 1.34,
				gamma: 1.913,
				rho_jam: 5.4
			},
			density: {
				corridor_cap: 5.4,
				stair_cap: 3.4,
				stair_admit: 2
			},
			los: {
				walkway: {
					A: [12, Infinity],
					B: [3.7, 12],
					C: [2.2, 3.7],
					D: [1.4, 2.2],
					E: [.6, 1.4],
					F: [0, .6]
				},
				stair: {
					A: [1.9, Infinity],
					B: [1.6, 1.9],
					C: [1.1, 1.6],
					D: [.7, 1.1],
					E: [.5, .7],
					F: [0, .5]
				}
			},
			stair: {
				free_mps: .48,
				free_sd_mps: .16,
				los_factor: {
					A: 1,
					B: .95,
					C: .91,
					D: .83,
					E: .75,
					F: 0
				}
			},
			door: {
				rate_p_per_m_s: 2.25,
				rate_impaired: 2,
				rate_leaf_into_path: 2.2,
				ceiling: 3.1
			},
			lanes: { widths_m: {
				"1": [.5, .7],
				"2": [.8, 1.1],
				"3": [1.2, 1.4]
			} },
			elevator: {
				office: {
					interval_s: num(E("interval_s")),
					wait_fraction: pair(E("wait_fraction")),
					up_peak_5min: num(E("up_peak_5min")),
					lunch_5min: pair(E("lunch_5min"))
				},
				residential: {
					interval_s: num(ER("interval_s")),
					awt_s: pair(ER("awt_s")),
					two_way_5min: pair(ER("two_way_5min"))
				},
				boarding: {
					board_s: 1.2,
					alight_s: 1,
					door_open_s: 2,
					door_close_s: 3,
					travel_s_per_level: 1.5
				},
				wait_factor: .55
			},
			vertical: { stair_share: {
				up: {
					"1": .5,
					"2": .2,
					"3+": .05
				},
				down: {
					"1": .6,
					"2": .3,
					"3+": .05
				},
				impaired_always_lift: true
			} },
			encounter: {
				r_m: 1.5,
				T_s: 20,
				facing_deg: 60,
				p_recruit: 0
			},
			dwell_per_visit: {
				wc: dwellOf(lib, "wc"),
				meeting: dwellOf(lib, "meeting"),
				"cafe-kitchen": dwellOf(lib, "cafe-kitchen"),
				"print-aux": dwellOf(lib, "print-aux"),
				reception: dwellOf(lib, "reception"),
				"parcel-room": dwellOf(lib, "parcel-room"),
				amenity: dwellOf(lib, "amenity"),
				lobby: dwellOf(lib, "lobby")
			},
			intermediate: {
				per_day: {
					wc: rate("wc"),
					"cafe-kitchen": rate("cafe-kitchen"),
					"print-aux": rate("print-aux")
				},
				min_gap_s: {
					wc: gap("wc"),
					"print-aux": gap("print-aux")
				},
				cafe_urge: {
					first_mean_s: P("cafe-kitchen", "first_mean_s"),
					gamma_shape: P("cafe-kitchen", "gamma_shape")
				}
			},
			lunch: {
				p: P("lunch", "p"),
				start_mean_s: P("lunch", "start_mean_s"),
				start_sd_s: P("lunch", "start_sd_s"),
				start_clip_s: PP("lunch", "start_clip_s"),
				duration_mean_s: P("lunch", "duration_mean_s"),
				duration_sd_s: P("lunch", "duration_sd_s"),
				duration_clip_s: PP("lunch", "duration_clip_s"),
				location: {
					desk: P("lunch", "location_desk"),
					"cafe-kitchen": P("lunch", "location_cafe_kitchen"),
					out: P("lunch", "location_out")
				}
			},
			visitor: { wait_s: PP("visitor-wait", "wait_s") },
			hybrid: {
				k_meas: {
					default: P("hybrid", "k_meas_default"),
					peak: P("hybrid", "k_meas_peak")
				},
				day: {
					mon: P("hybrid", "day_mon"),
					tue: P("hybrid", "day_tue"),
					wed: P("hybrid", "day_wed"),
					thu: P("hybrid", "day_thu"),
					fri: P("hybrid", "day_fri")
				}
			},
			meeting: {
				duration_s: P("meetings", "duration_s"),
				size: PP("meetings", "size"),
				random_window: PP("meetings", "random_window"),
				fixed_s: P("meetings", "fixed_s")
			},
			desk: { hot_desk_score: {
				w_window: P("desk", "w_window"),
				w_quiet: P("desk", "w_quiet"),
				noise_scale: P("desk", "noise_scale")
			} }
		},
		profiles: presetProfiles(lib, preset),
		scenario: {
			day_type: "weekday",
			weekday: "wed",
			window: {
				start_s: 25200,
				end_s: 68400
			},
			occupancy_fraction: 1,
			levels_in_run: [],
			arrival_share: {},
			population_surge: 1,
			hybrid: false
		},
		occupancy: {
			density_source: "necb2020",
			schedules: {},
			office_reshape: {
				peak_hours: PP("office_reshape", "peak_hours"),
				mon: P("office_reshape", "mon"),
				fri: P("office_reshape", "fri")
			},
			k_meas: {
				default: P("k_meas", "default"),
				peak: P("k_meas", "peak")
			},
			k_user: {},
			ceiling_source: "ashrae62.1",
			desk_policy: activityOf(lib, "office", "desk").setting
		},
		population: {
			actors: [],
			events: []
		},
		run: {
			seed: 0,
			dt_s: DT_DEFAULT_S,
			record_every_steps: 5,
			batch_frames: 20,
			keyframe_every_s: 60,
			snapshot_every_s: 3600,
			snapshot_offset_s: 450,
			event_manager: "v1",
			headless: false,
			density_cell_m: 1,
			walk_cell_m: .5,
			vga_cell_m: 1
		},
		gaze: defaultGaze(),
		...lib.presets[preset].entries.includes("residential") ? { residential: residentialBlock(lib) } : {}
	};
}
const isObj$1 = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function merge(base, over) {
	if (!isObj$1(base) || !isObj$1(over)) return over === void 0 ? base : over;
	const out = { ...base };
	for (const k of Object.keys(over)) out[k] = merge(base[k], over[k]);
	return out;
}
/** Partial config over the preset defaults. `run.seed` is required (spec §2.6). Throws RangeError on invalid run control. */
function resolveConfig(partial, lib = LIBRARY) {
	if (isObj$1(partial.residential) && partial.residential.scenarios !== void 0) throw new RangeError("E_CONFIG_RESERVED: residential.scenarios is reserved (behaviour scenarios, not built yet)");
	const base = defaultConfig(partial.preset ?? "office", lib);
	const c = merge(base, base.residential === void 0 && partial.residential !== void 0 ? (({ residential: _r, ...rest }) => rest)(partial) : partial);
	if (partial.public !== void 0) {
		const { outdoor_dining, open_space, ...rest } = partial.public;
		c.public = merge(publicDefaults(lib), rest);
		const d = publicSpaceDefaults(lib);
		if (outdoor_dining !== void 0) c.public.outdoor_dining = merge(d.outdoor_dining, outdoor_dining);
		if (open_space !== void 0) c.public.open_space = merge(d.open_space, open_space);
	}
	if (partial.profiles) c.profiles = partial.profiles;
	const per = partial.parameters?.intermediate?.per_day;
	if (per && isObj$1(per) && !Object.keys(per).length) c.parameters.intermediate.per_day = {};
	if (!Number.isInteger(c.run.seed) || c.run.seed < 0 || c.run.seed > 4294967295) throw new RangeError("run.seed must be a uint32");
	if (!DESK_POLICIES.includes(c.occupancy.desk_policy)) throw new RangeError(`occupancy.desk_policy must be one of ${DESK_POLICIES.join(", ")}`);
	if (!(c.run.dt_s > 0)) throw new RangeError("run.dt_s must be > 0");
	if (c.scenario.headcount !== void 0 && !(Number.isInteger(c.scenario.headcount) && c.scenario.headcount >= 0)) throw new RangeError("scenario.headcount must be an integer ≥ 0");
	if (c.run.walk_cell_m < .25 || c.run.walk_cell_m > .5) throw new RangeError(`run.walk_cell_m ${c.run.walk_cell_m} outside [0.25, 0.5]`);
	if (!Number.isInteger(c.run.record_every_steps) || c.run.record_every_steps < 1) throw new RangeError("run.record_every_steps must be an integer ≥ 1");
	checkGaze(c.gaze, c.run.dt_s, c.run.record_every_steps);
	c.run.duration_s ??= c.scenario.window.end_s - c.scenario.window.start_s;
	return c;
}
/** `parameters.wc` (§2): each key stated, else the library office record `wc` (params). */
function wcParams(c) {
	const st = c.parameters.wc ?? {}, L = (k) => num(paramOf(LIBRARY, "office", "wc", k));
	return {
		women_share: st.women_share ?? L("women_share"),
		women_factor: st.women_factor ?? L("women_factor"),
		urinal_share: st.urinal_share ?? L("urinal_share"),
		urinal_s: st.urinal_s ?? L("urinal_s")
	};
}
/** `parameters.kitchen` (§2): each key stated, else the library office record `kitchen`. */
function kitchenParams(c) {
	const st = c.parameters.kitchen ?? {}, L = (k) => num(paramOf(LIBRARY, "office", "kitchen", k));
	return {
		drink_s: st.drink_s ?? L("drink_s"),
		heat_share: st.heat_share ?? L("heat_share"),
		heat_s: st.heat_s ?? L("heat_s")
	};
}
function meetingRate(c) {
	return c.parameters.meeting.per_person_day ?? num(activityOf(LIBRARY, "office", "meeting_visits_per_day").per_day);
}
/**
* SHA-256 of the canonical JSON (sorted keys, no whitespace) of the resolved config with `run.seed` left out — spec §2.6
* (owner 2026-10-18, question (j) option 1): runs of one config over N seeds share a hash; the run record keeps the seed
* in its own field (§4). The `gaze` block is also left out (§2.6, owner 2026-10-20, gaze).
*/
function configHash(c) {
	const { seed: _seed, ...run } = c.run;
	const { gaze: _gaze, ...rest } = c;
	return hashOf({
		...rest,
		run
	});
}
//#endregion
//#region packages/sim-core/src/spatial/vertical.ts
const STAIR_FREE_MPS = .48;
const D = defaultConfig("office").parameters.elevator;
const ELEVATOR_TIMING_DEFAULT = {
	interval_s: D.office.interval_s,
	wait_factor: D.wait_factor,
	...D.boarding
};
const stopNode = (linkId, level) => `stop:${linkId}:${level}`;
function buildVertical(plan, stairFreeMps = STAIR_FREE_MPS, timing = ELEVATOR_TIMING_DEFAULT, walkMps = 1.34) {
	const order = new Map(plan.levels.map((l, i) => [l.id, i]));
	const links = [], edges = [];
	for (const link of plan.vertical_links) {
		const nodes = link.stops.map((s) => stopNode(link.id, s.level));
		links.push({
			link,
			stop_nodes: nodes
		});
		const e = link.elevator;
		for (let i = 0; i < nodes.length; i++) for (let k = i + 1; k < nodes.length; k++) {
			const wait_s = link.type !== "elevator" ? 0 : timing.wait_factor * (e.interval_s ?? timing.interval_s);
			const cost_s = link.type === "ramp" ? link.ramp.length_m / (walkMps * link.ramp.speed_factor) : link.type === "stair" ? link.stair.length_m / stairFreeMps : wait_s + (e.door_open_s ?? timing.door_open_s) + (e.door_close_s ?? timing.door_close_s) + (e.travel_s_per_level ?? timing.travel_s_per_level) * Math.abs(order.get(link.stops[i].level) - order.get(link.stops[k].level));
			edges.push({
				a: nodes[i],
				b: nodes[k],
				kind: link.type,
				via: link.id,
				cost_s,
				wait_s
			});
		}
	}
	return {
		links,
		edges
	};
}
//#endregion
//#region packages/sim-core/src/spatial/graph.ts
const outsideNode = (entranceId) => `outside:${entranceId}`;
function buildGraph(plan, linkEdges, speeds = {}) {
	const nodes = plan.rooms.map((r) => ({
		id: r.id,
		kind: "room",
		level: r.level
	}));
	const edges = [];
	for (const d of plan.doors) {
		if (!isPassable(d)) continue;
		const [a, b] = d.rooms;
		const c = resolveThreshold(d).crossing;
		const hold = c ? { hold_s: c.mode === "steps" ? c.length_m / (speeds.stair_mps ?? .48) : c.length_m / ((speeds.walk_mps ?? 1.34) * c.speed_factor) } : {};
		if (b !== "outside") {
			edges.push({
				a,
				b,
				kind: "door",
				via: d.id,
				...hold
			});
			continue;
		}
		for (const e of plan.entrances.filter((e) => e.door === d.id)) edges.push({
			a,
			b: outsideNode(e.id),
			kind: "door",
			via: d.id,
			...hold
		});
	}
	for (const v of plan.vertical_links) for (const s of v.stops) {
		nodes.push({
			id: stopNode(v.id, s.level),
			kind: "stop",
			level: s.level
		});
		edges.push({
			a: s.room,
			b: stopNode(v.id, s.level),
			kind: "stop",
			via: v.id
		});
	}
	edges.push(...linkEdges);
	for (const e of plan.entrances) {
		nodes.push({
			id: outsideNode(e.id),
			kind: "outside",
			level: e.level
		});
		if (!e.vertical_link) continue;
		const link = plan.vertical_links.find((v) => v.id === e.vertical_link);
		for (const s of link.stops.filter((s) => e.auto_generated || s.level === e.level)) edges.push({
			a: outsideNode(e.id),
			b: stopNode(link.id, s.level),
			kind: "stop",
			via: link.id
		});
	}
	return {
		nodes,
		edges
	};
}
//#endregion
//#region packages/sim-core/src/spatial/spatial.ts
function buildSpatial(plan, config = {}) {
	const cell = config.walk_cell_m ?? .5;
	if (cell < .25 || cell > .5) throw new RangeError(`walk_cell_m ${cell} outside [0.25, 0.5]`);
	const stair = config.stair_free_mps ?? .48;
	const { links, edges } = buildVertical(plan, stair, config.elevator ?? ELEVATOR_TIMING_DEFAULT, config.walk_mps);
	const opts = {
		walk_mps: config.walk_mps,
		stair_mps: stair
	};
	return {
		grids: plan.levels.map((l) => {
			const g = buildGrid(plan, l.id, cell, opts);
			if (plan.doors.some((d) => d.level === l.id && d.kind === "steps")) g.noSteps = buildGrid(plan, l.id, cell, {
				...opts,
				closeSteps: true
			});
			return g;
		}),
		graph: buildGraph(plan, edges, {
			walk_mps: config.walk_mps,
			stair_mps: stair
		}),
		links
	};
}
//#endregion
//#region packages/sim-core/src/population/schedules.ts
const A_WEEKDAY = [
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	.1,
	.7,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.7,
	.3,
	.1,
	.1,
	.1,
	.1,
	0
];
const A_SATURDAY = [
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	.1,
	.1,
	.1,
	.1,
	.1,
	.1,
	.1,
	.1,
	.1,
	.1,
	0,
	0,
	0,
	0,
	0,
	0
];
const C_DAY = [
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	.1,
	.2,
	.5,
	.5,
	.7,
	.7,
	.7,
	.7,
	.8,
	.7,
	.5,
	.3,
	.3,
	0,
	0,
	0
];
const B_DAY = [
	.3,
	.1,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	.1,
	.2,
	.5,
	.9,
	.8,
	.5,
	.2,
	.2,
	.3,
	.6,
	.9,
	.9,
	.9,
	.6,
	.4
];
const G_WEEKDAY = [
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.7,
	.4,
	.3,
	.3,
	.3,
	.3,
	.3,
	.3,
	.3,
	.3,
	.5,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9
];
const G_WEEKEND = [
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9,
	.7,
	.5,
	.5,
	.5,
	.5,
	.5,
	.5,
	.5,
	.5,
	.5,
	.5,
	.9,
	.9,
	.9,
	.9,
	.9,
	.9
];
const H_DAY = new Array(24).fill(.9);
/** NECB schedule letters per tag (spec §8: A office · C lobby/retail/conference · B dining · G residential · H 24/7). */
const NECB = {
	A: {
		weekday: A_WEEKDAY,
		saturday: A_SATURDAY,
		sunday: new Array(24).fill(0)
	},
	B: {
		weekday: B_DAY,
		saturday: B_DAY,
		sunday: B_DAY
	},
	C: {
		weekday: C_DAY,
		saturday: C_DAY,
		sunday: C_DAY
	},
	G: {
		weekday: G_WEEKDAY,
		saturday: G_WEEKEND,
		sunday: G_WEEKEND
	},
	H: {
		weekday: H_DAY,
		saturday: H_DAY,
		sunday: H_DAY
	}
};
/** Owner 2026-10-22, D1–D10, step 2: read from the built-in library's space records (§8, §11.5); values unchanged. */
const SCHEDULE_OF_TAG = scheduleLetters(LIBRARY);
/** Hourly fraction s_tag,d(h); `occupancy.schedules[tag]` overrides the NECB default. */
function fraction(config, tag, hour) {
	const s = config.occupancy.schedules[tag] ?? NECB[SCHEDULE_OF_TAG[tag]];
	const h = (Math.floor(hour) % 24 + 24) % 24;
	return s[config.scenario.day_type][h] ?? 0;
}
//#endregion
//#region packages/sim-core/src/population/occupancy.ts
/** ASHRAE 62.1 Table 6-1 ceilings [m²/p] (T5); tags without a row fall back to the NECB density (A). */
const CEILING_M2_PER_PERSON = ceilings(LIBRARY);
const isAnchor = (r) => TAG_DEFAULTS[r.tag].role === "anchor";
/** Peak density ρ_tag [p/m²] (room override else NECB tag default). */
const density = (r) => 1 / (r.density_m2_per_person ?? TAG_DEFAULTS[r.tag].density);
const isOfficeAnchor = (r) => r.tag === "open-plan" || r.tag === "cellular";
/**
* Office day multiplier m_d (spec §8, §2.4): `day_type` "weekday" only; pre-hybrid `office_reshape` Mon / Fri (Tue–Thu 1.0,
* T14), with `scenario.hybrid` the §2.1 `hybrid.day` set. 1 on weekends.
*/
function dayMultiplier(c) {
	if (c.scenario.day_type !== "weekday") return 1;
	const d = c.scenario.weekday;
	if (c.scenario.hybrid) return c.parameters.hybrid.day[d] ?? 1;
	return d === "mon" ? c.occupancy.office_reshape.mon : d === "fri" ? c.occupancy.office_reshape.fri : 1;
}
/** k_meas of an anchor room: office anchors take the hybrid k_meas when `scenario.hybrid` is on, × m_d (spec §8 P_d). */
function kMeas(r, c) {
	if (!isOfficeAnchor(r)) return c.occupancy.k_meas.default;
	return (c.scenario.hybrid ? c.parameters.hybrid.k_meas.default : c.occupancy.k_meas.default) * dayMultiplier(c);
}
/** Scenario multiplier applied to every population (occupancy_fraction × population_surge, A). */
const scenarioFactor = (c) => c.scenario.occupancy_fraction * c.scenario.population_surge;
/**
* Anchor population of a room at full presence: ⌊A_r × ρ × k_meas × k_user⌋ for offices; the CoV bedroom rule
* (loader rule 8, `capacity`) for units — units are not density-driven (§8).
*/
function anchorPopulation(r, c) {
	const k_user = c.occupancy.k_user[r.id] ?? 1;
	const base = r.tag === "unit" ? r.capacity * k_user : r.area_m2 * density(r) * kMeas(r, c) * k_user;
	return Math.floor(base * scenarioFactor(c) + 1e-9);
}
/** Expected occupancy N_r(h) by the §8 formula (continuous, un-floored); units use the CoV capacity as A_r × ρ. */
function expectedOccupancy(r, c, hour) {
	const k_user = c.occupancy.k_user[r.id] ?? 1;
	return (r.tag === "unit" ? r.capacity * k_user : r.area_m2 * density(r) * kMeas(r, c) * k_user) * scenarioFactor(c) * fraction(c, r.tag, hour);
}
/** Capacity ceiling at which a transient room refuses entry (§8, T5). */
const ceilingCapacity = (r) => Math.max(1, Math.floor(r.area_m2 / (r.ceiling_m2_per_person ?? CEILING_M2_PER_PERSON[r.tag] ?? TAG_DEFAULTS[r.tag].density)));
/** Little's law N = λ × W (λ trips per second into the room, W dwell seconds per visit). */
const littleOccupancy = (lambda_per_s, dwell_s) => lambda_per_s * dwell_s;
//#endregion
//#region packages/sim-core/src/plan/places.ts
/** WC lattice place area (§1.2, A): the library's WC ceiling, "one fixture per 5–10 m²". */
const WC_PLACE_M2 = ceilings(LIBRARY).wc ?? 5;
/** Room tags that get lattice places when they have no targets (§1.2). */
const LATTICE_TAGS = /* @__PURE__ */ new Set([
	"parcel-room",
	"laundry",
	"garbage-room",
	"bike-room",
	"storage"
]);
const DEFAULTS = tagDefaults(LIBRARY);
const cache$1 = /* @__PURE__ */ new WeakMap();
/** `placesOf(plan, space)` (§1.2). Unknown space → []. Cached per loaded plan (the plan is never mutated). */
function placesOf(plan, space) {
	let m = cache$1.get(plan);
	if (!m) {
		m = /* @__PURE__ */ new Map();
		cache$1.set(plan, m);
	}
	const key = `${space.kind}:${space.id}`;
	let out = m.get(key);
	if (!out) {
		out = compute(plan, space);
		m.set(key, out);
	}
	return out;
}
function compute(plan, space) {
	if (space.kind === "room") {
		const r = plan.rooms.find((x) => x.id === space.id);
		if (!r) return [];
		if (r.tag === "wc" && !plan.targets.some((t) => t.room === r.id && (t.fixture === "wc" || t.fixture === "urinal"))) return lattice(r.polygon, WC_PLACE_M2, "equipment");
		const ts = plan.targets.filter((t) => t.room === r.id).map((t) => ({
			point: t.point,
			target: t.id,
			type: t.type
		}));
		if (ts.length || !LATTICE_TAGS.has(r.tag)) return ts;
		return lattice(r.polygon, placeM2(LIBRARY, r.tag), "equipment");
	}
	const z = plan.zones.find((x) => x.id === space.id);
	if (!z) return [];
	const ts = plan.targets.filter((t) => t.room === z.room && t.level === z.level && pointInPolygon(t.point, z.polygon)).map((t) => ({
		point: t.point,
		target: t.id,
		type: t.type
	}));
	if (ts.length || !z.programme) return ts;
	return lattice(z.polygon, placeM2(LIBRARY, z.programme), DEFAULTS[z.programme]?.target === "seat" ? "seat" : "equipment");
}
function lattice(poly, m2, type) {
	const pts = hexLattice(poly, Math.max(1, Math.floor(area(poly) / m2 + 1e-9)));
	return (pts.length ? pts : [centroid(poly)]).map((p) => ({
		point: [p[0], p[1]],
		type
	}));
}
//#endregion
//#region packages/sim-core/src/plan/fixtures.ts
/** Fixture kinds that form a group (one server per fixture, §9.1 C5), in group order; lavatories are counted, not simulated. */
const GROUP_KINDS = [
	"wc",
	"urinal",
	"drink",
	"microwave"
];
/**
* `wcUse(room)` (§1.2): the stated `wc_use`; else from the label, case-insensitive: women|woman|ladies|female → women,
* else \bmen\b|\bman\b|gents|\bmale\b → men, else all (A).
*/
function wcUse(room) {
	if (room.wc_use !== void 0) return room.wc_use;
	const l = (room.label ?? "").toLowerCase();
	if (/women|woman|ladies|female/.test(l)) return "women";
	if (/\bmen\b|\bman\b|gents|\bmale\b/.test(l)) return "men";
	return "all";
}
const groupCache = /* @__PURE__ */ new WeakMap();
/**
* `fixtureGroups(plan)` (§9.1 C5, §5): per `wc` room its `wc` stalls and its `urinal`s, per café its `drink` and its
* `microwave` fixtures; in level, room and kind order (wc, urinal, drink, microwave). Never written into service_points.
*/
function fixtureGroups(plan) {
	let out = groupCache.get(plan);
	if (out) return out;
	out = [];
	for (const l of plan.levels) plan.rooms.forEach((r, ri) => {
		if (r.level !== l.id || r.tag !== "wc" && r.tag !== "cafe-kitchen") return;
		for (const kind of GROUP_KINDS) {
			const fixtures = plan.targets.map((t, i) => t.room === r.id && t.fixture === kind ? i : -1).filter((i) => i >= 0);
			if (fixtures.length) out.push({
				id: `${r.id}/${kind}`,
				room: ri,
				kind,
				fixtures
			});
		}
	});
	groupCache.set(plan, out);
	return out;
}
/** A `wc` room with a stated `wc` or `urinal` fixture (else its visitors use `placesOf` lattice places, §1.2). */
const hasWcFixtures = (plan, room) => plan.targets.some((t) => t.room === room.id && (t.fixture === "wc" || t.fixture === "urinal"));
/** VBBL Table 3.1.17.1 office occupant load (WK4 [s] → A); this check only, never expected occupancy (§2b). */
const CODE_OFFICE_M2_PER_PERSON = 9.3;
/** WCs per sex, VBBL 2019 / NBC Table 3.7.2.2.-B (WK1 WK2): 1–25 → 1 · 26–50 → 2 · 51–100 → 3 · + 1 per further 50 (A). */
function wcsPerSex(persons) {
	if (!(persons > 0)) return 0;
	if (persons <= 25) return 1;
	if (persons <= 50) return 2;
	if (persons <= 100) return 3;
	return 3 + Math.ceil((persons - 100) / 50);
}
/**
* `codeMinimum(plan)` (§11.7): per level with office-anchor rooms, L = ⌈Σ area ÷ 9.30⌉, persons per sex ⌈L / 2⌉
* (3.7.2.2.(1)), WCs per sex (Table B), urinals may replace up to ⅔ of the men's WCs (3.7.2.2.(5)), lavatories 1 per room
* with 1–2 WCs or urinals + 1 per further 2 (3.7.2.3.(1)); shown beside the drawn fixtures. VBBL 2025 = VBBL 2019 (A).
*/
function codeMinimum(plan) {
	const out = [];
	for (const l of plan.levels) {
		const offices = plan.rooms.filter((r) => r.level === l.id && isOfficeAnchor(r));
		if (!offices.length) continue;
		const office_area_m2 = offices.reduce((s, r) => s + area(r.polygon), 0);
		const L = Math.ceil(office_area_m2 / CODE_OFFICE_M2_PER_PERSON - 1e-9);
		const persons_per_sex = Math.ceil(L / 2);
		const wcs_per_sex = wcsPerSex(persons_per_sex);
		const urinals_max = Math.floor(2 * wcs_per_sex / 3 + 1e-9);
		const lavatories_per_sex = wcs_per_sex > 0 ? 1 + Math.ceil(Math.max(0, wcs_per_sex - 2) / 2) : 0;
		const drawn = {
			women: {
				wc: 0,
				urinal: 0,
				lavatory: 0
			},
			men: {
				wc: 0,
				urinal: 0,
				lavatory: 0
			}
		};
		for (const r of plan.rooms) {
			if (r.level !== l.id || r.tag !== "wc") continue;
			const u = wcUse(r);
			for (const t of plan.targets) {
				if (t.room !== r.id || t.fixture !== "wc" && t.fixture !== "urinal" && t.fixture !== "lavatory") continue;
				if (u !== "men") drawn.women[t.fixture]++;
				if (u !== "women") drawn.men[t.fixture]++;
			}
		}
		out.push({
			level: l.id,
			office_area_m2,
			L,
			persons_per_sex,
			wcs_per_sex,
			urinals_max,
			lavatories_per_sex,
			drawn
		});
	}
	return out;
}
/**
* §9.1 C5 privacy (owner 2026-11-03, A): "located in a wc room" = the float32 position (as recorded in a frame) lies in a
* `wc` room polygon on the actor's level. Null on a plan without wc rooms (nothing is skipped; legacy runs unchanged).
*/
const locCache = /* @__PURE__ */ new WeakMap();
function wcLocator(plan) {
	if (locCache.has(plan)) return locCache.get(plan);
	const f = makeLocator(plan);
	locCache.set(plan, f);
	return f;
}
function makeLocator(plan) {
	const byLevel = plan.levels.map((l) => plan.rooms.filter((r) => r.tag === "wc" && r.level === l.id).map((r) => r.polygon));
	if (!byLevel.some((x) => x.length)) return null;
	return (level, x, y) => {
		if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
		const p = [Math.fround(x), Math.fround(y)];
		return (byLevel[level] ?? []).some((poly) => pointInPolygon(p, poly));
	};
}
//#endregion
//#region packages/sim-core/src/rng.ts
const STREAMS = [
	"generator",
	"arrivals",
	"events",
	"dwell",
	"movement",
	"encounter"
];
/** splitmix32 over a uint32 seed; each call returns the next uint32. */
function splitmix32(seed) {
	let s = seed >>> 0;
	return () => {
		s = s + 2654435769 >>> 0;
		let z = s;
		z = Math.imul(z ^ z >>> 16, 569420461);
		z = Math.imul(z ^ z >>> 15, 1935289751);
		return (z ^ z >>> 15) >>> 0;
	};
}
const rotl = (x, k) => (x << k | x >>> 32 - k) >>> 0;
/** xoshiro128** with 4 × uint32 state and a cached Box–Muller second value. State = 6 numbers. */
var Xoshiro128 = class {
	s0 = 0;
	s1 = 0;
	s2 = 0;
	s3 = 0;
	cached = NaN;
	constructor(s0, s1, s2, s3) {
		this.s0 = s0 >>> 0;
		this.s1 = s1 >>> 0;
		this.s2 = s2 >>> 0;
		this.s3 = s3 >>> 0;
	}
	/** Next uint32. */
	next() {
		const r = Math.imul(rotl(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
		const t = this.s1 << 9 >>> 0;
		this.s2 = (this.s2 ^ this.s0) >>> 0;
		this.s3 = (this.s3 ^ this.s1) >>> 0;
		this.s1 = (this.s1 ^ this.s2) >>> 0;
		this.s0 = (this.s0 ^ this.s3) >>> 0;
		this.s2 = (this.s2 ^ t) >>> 0;
		this.s3 = rotl(this.s3, 11);
		return r;
	}
	/** Float in [0, 1): (x >>> 8) × 2⁻²⁴. */
	float() {
		return (this.next() >>> 8) * 2 ** -24;
	}
	/** Standard normal by Box–Muller; the second value is cached in the stream state. */
	normal(mean = 0, sd = 1) {
		let z;
		if (Number.isNaN(this.cached)) {
			const u1 = this.float(), u2 = this.float();
			const r = Math.sqrt(-2 * Math.log(1 - u1));
			z = r * Math.cos(2 * Math.PI * u2);
			this.cached = r * Math.sin(2 * Math.PI * u2);
		} else {
			z = this.cached;
			this.cached = NaN;
		}
		return mean + sd * z;
	}
	state() {
		return [
			this.s0,
			this.s1,
			this.s2,
			this.s3,
			Number.isNaN(this.cached) ? 0 : 1,
			Number.isNaN(this.cached) ? 0 : this.cached
		];
	}
	setState(v, o = 0) {
		this.s0 = v[o] >>> 0;
		this.s1 = v[o + 1] >>> 0;
		this.s2 = v[o + 2] >>> 0;
		this.s3 = v[o + 3] >>> 0;
		this.cached = v[o + 4] ? v[o + 5] : NaN;
	}
};
/** Stream k takes the next four splitmix32 outputs, in STREAMS order. */
function createStreams(seed) {
	const sm = splitmix32(seed);
	const out = {};
	for (const name of STREAMS) out[name] = new Xoshiro128(sm(), sm(), sm(), sm());
	return out;
}
/** FNV-1a 32-bit of a string (the "hash" of the §5 hashed sub-streams, A). */
function fnv1a(s) {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
/**
* A hashed sub-stream (spec §5 "Model-fix draws", owner 2026-11-03): xoshiro128** seeded by splitmix32 of
* s(seed ⊕ FNV-1a(key)), the residential construction (population/residential.ts). Keys "wc-use" and "headcount".
* Not one of the six keyframed streams: every draw from it is made at construction, in a fixed order.
*/
function hashedStream(seed, key) {
	const sm = splitmix32(splitmix32((seed ^ fnv1a(key)) >>> 0)());
	return new Xoshiro128(sm(), sm(), sm(), sm());
}
//#endregion
//#region packages/sim-core/src/plan/access.ts
const cache = /* @__PURE__ */ new WeakMap();
function tables(lib) {
	let t = cache.get(lib);
	if (t) return t;
	t = {
		extra: /* @__PURE__ */ new Map(),
		tagGroups: /* @__PURE__ */ new Map(),
		pop: /* @__PURE__ */ new Map()
	};
	for (const e of lib.entries) {
		for (const [tag, gs] of Object.entries(e.who_may_enter?.extra_groups ?? {})) t.extra.set(tag, [...t.extra.get(tag) ?? [], ...gs ?? []]);
		for (const [pid, gs] of Object.entries(e.who_may_enter?.population_groups ?? {})) t.pop.set(pid, [...gs]);
	}
	for (const [tag, s] of spaceRecords(lib)) if (s.groups) t.tagGroups.set(tag, {
		access: s.access,
		groups: [...s.groups]
	});
	cache.set(lib, t);
	return t;
}
const rank = (c) => ACCESS_CLASSES.indexOf(c);
/**
* The groups of a room (§1.4 "Room groups"): a stated array as stated; for a tag whose library record names groups (the four
* new residential tags) and whose class is the record's default, those groups (A: a class stated equal to the default reads
* as the default); otherwise the classes ≥ L plus the library `extra_groups[tag]`.
*/
function roomGroups(room, lib = LIBRARY) {
	if (Array.isArray(room.access)) return [...room.access];
	const T = tables(lib), tg = T.tagGroups.get(room.tag);
	if (tg && tg.access === room.access) return [...tg.groups];
	const L = rank(room.access);
	return [...ACCESS_CLASSES.filter((c) => rank(c) >= L), ...T.extra.get(room.tag) ?? []];
}
/** The extra groups of a library population (§1.4 "Actor groups": the class of its profile plus these). */
const populationGroups = (population, lib = LIBRARY) => [...tables(lib).pop.get(population) ?? []];
const isZone = (s) => !!s && typeof s.room === "string";
/**
* Admission (§1.4): the space's groups and the actor's groups intersect, or the actor holds an invitation for the room
* (room ids). A zone uses its room's groups (`plan` names the room).
*/
function admits(space, actor, invitations = [], plan, lib = LIBRARY) {
	const room = isZone(space) ? plan?.rooms.find((r) => r.id === space.room) : space;
	if (!room) return false;
	if (invitations.includes(room.id)) return true;
	const mine = actor.groups ?? [actor.access];
	return roomGroups(room, lib).some((g) => mine.includes(g));
}
/** Bit mask of groups (ACCESS_GROUPS order); the router's forbidden test is `(roomMask & actorMask) === 0`. */
const groupMask = (gs) => gs.reduce((m, g) => {
	const i = ACCESS_GROUPS.indexOf(g);
	return i < 0 ? m : m | 1 << i;
}, 0);
const roomMask = (room, lib = LIBRARY) => groupMask(roomGroups(room, lib));
/**
* The ladder rank a legacy reader may still use for a room (lowest class among its groups; a room with no class group ranks
* above staff). Equal to `rank(room.access)` for every class room.
*/
function roomRank(room, lib = LIBRARY) {
	if (!Array.isArray(room.access)) return rank(room.access);
	const rs = room.access.map(rank).filter((x) => x >= 0);
	return rs.length ? Math.min(...rs) : ACCESS_CLASSES.length;
}
//#endregion
//#region packages/sim-core/src/actor/route.ts
const isCrossLeg = (l) => l.kind === "steps" || l.kind === "ramp";
/** Access rank: public 0 · occupant 1 · invited 2 · staff 3 (ACCESS_CLASSES order). */
const accessRank = (a) => ACCESS_CLASSES.indexOf(a);
const ANY = {
	access: ACCESS_CLASSES.length - 1,
	no_stair: false
};
const NONE$1 = /* @__PURE__ */ new Uint8Array(0);
/**
* Route planner with the §7 cache (key: levels + from/to cells + options). Door edges are costed by centroid distance at
* walking speed (A: a graph-level estimate; the grid path is exact within a level); link edges carry their time cost.
*/
var Router = class {
	adj = /* @__PURE__ */ new Map();
	cache = /* @__PURE__ */ new Map();
	forbidden = /* @__PURE__ */ new Map();
	roomIndex;
	/** Group mask of each room (§1.4; `admits` as a bit test). */
	roomMasks;
	sp;
	walkMps;
	stairMps;
	/** Steps / ramp thresholds per level (segment + crossing), and the steps ids (a no-stair actor never takes them). */
	held;
	stepsIds;
	constructor(sp, walkMps, stairMps) {
		this.sp = sp;
		this.walkMps = walkMps;
		this.stairMps = stairMps;
		this.roomIndex = new Map(sp.plan.rooms.map((r, i) => [r.id, i]));
		this.roomMasks = Int32Array.from(sp.plan.rooms, (r) => roomMask(r));
		const cent = new Map(sp.plan.rooms.map((r) => [r.id, centroid(r.polygon)]));
		const kind = new Map(sp.graph.nodes.map((n) => [n.id, n.kind]));
		this.held = sp.plan.levels.map((l) => sp.plan.doors.filter((d) => d.level === l.id).flatMap((d) => {
			const c = resolveThreshold(d).crossing;
			return c ? [{
				id: d.id,
				seg: d.segment,
				mode: c.mode,
				length_m: c.length_m,
				speed_factor: c.speed_factor
			}] : [];
		}));
		this.stepsIds = new Set(sp.plan.doors.filter((d) => d.kind === "steps").map((d) => d.id));
		for (const e of sp.graph.edges) {
			if (kind.get(e.a) === "outside" || kind.get(e.b) === "outside") continue;
			const cost = (e.cost_s ?? (e.kind === "door" ? dist(cent.get(e.a), cent.get(e.b)) / walkMps : 0)) + (e.hold_s ?? 0);
			(this.adj.get(e.a) ?? this.adj.set(e.a, []).get(e.a)).push({
				to: e.b,
				cost,
				edge: e
			});
			(this.adj.get(e.b) ?? this.adj.set(e.b, []).get(e.b)).push({
				to: e.a,
				cost,
				edge: e
			});
		}
	}
	clearCache() {
		this.cache.clear();
	}
	/** Group mask of a room (§1.4; plan/access.ts `roomMask`). */
	roomMask(i) {
		return this.roomMasks[i];
	}
	/** The walk grid an actor uses on a level: a no-stair (wheelchair) actor never takes steps (§1.2). */
	gridFor(level, opts) {
		const g = this.sp.grids[level];
		return opts.no_stair && g.noSteps ? g.noSteps : g;
	}
	roomOf(level, p) {
		const g = this.sp.grids[level], c = cellOf(g, p);
		return c < 0 ? -1 : g.room[c];
	}
	/**
	* Rooms the actor may not enter (§1.4 `admits`: the room's groups and the actor's groups do not intersect) except the
	* origin and `dest` rooms (an actor may always leave where it is); null = none. A legacy actor holds exactly {its class},
	* so this is the ladder `room.access rank > actor rank` (gate `access.groups_reproduce_legacy_ladder`).
	*/
	forbiddenFor(access, origin = -1, dest = -1, groups = 0) {
		const key = `${access}:${origin}:${dest}:${groups}`;
		let m = this.forbidden.get(key);
		if (m === void 0) {
			const mine = 1 << access | groups;
			const f = new Uint8Array(this.sp.plan.rooms.length);
			let any = false;
			this.sp.plan.rooms.forEach((_, i) => {
				if (i !== dest && i !== origin && (this.roomMasks[i] & mine) === 0) {
					f[i] = 1;
					any = true;
				}
			});
			m = any ? f : NONE$1;
			this.forbidden.set(key, m);
		}
		return m === NONE$1 ? null : m;
	}
	route(from, to, opts = ANY) {
		const gf = this.sp.grids[from.level], gt = this.sp.grids[to.level];
		const key = `${from.level}:${cellOf(gf, from.p)}:${to.level}:${cellOf(gt, to.p)}:${opts.access}:${opts.no_stair ? 1 : 0}:${opts.dest ?? -1}:${opts.vertical ?? "any"}:${opts.groups ?? 0}`;
		const hit = this.cache.get(key);
		if (hit !== void 0) return hit;
		const r = this.compute(from, to, opts);
		this.cache.set(key, r);
		return r;
	}
	/** Room-graph cost [s] between two rooms under the options (the §9 "graph distance"); Infinity if unreachable. */
	graphCost(fromRoom, toRoom, opts = ANY) {
		if (fromRoom === toRoom) return 0;
		const rooms = this.sp.plan.rooms;
		return this.dijkstra(rooms[fromRoom].id, rooms[toRoom].id, opts)?.cost ?? Infinity;
	}
	walk(level, a, b, opts) {
		const polyline = findPath(this.gridFor(level, opts), a, b, this.forbiddenFor(opts.access, this.roomOf(level, a), opts.dest ?? -1, opts.groups ?? 0) ?? void 0);
		if (!polyline) return null;
		return this.held[level].length ? this.splitAtCrossings(level, polyline) : [{
			kind: "walk",
			level,
			polyline,
			length_m: polylineLength(polyline)
		}];
	}
	/**
	* Split a walk at every steps / ramp threshold it crosses (a strict side change through the segment): walk to the
	* crossing point, the crossing leg, walk on from it. A walk that only starts or ends on a threshold (an entrance on
	* steps) crosses nothing there (A). No crossing: the single walk leg, unchanged.
	*/
	splitAtCrossings(level, pts) {
		const cuts = [];
		for (const h of this.held[level]) {
			const [q1, q2] = h.seg, ux = q2[0] - q1[0], uy = q2[1] - q1[1], L = Math.hypot(ux, uy);
			const side = (p) => {
				const c = ux * (p[1] - q1[1]) - uy * (p[0] - q1[0]);
				return Math.abs(c) <= 1e-9 * L ? 0 : Math.sign(c);
			};
			let prev = side(pts[0]);
			for (let k = 0; k + 1 < pts.length; k++) {
				const p = pts[k], q = pts[k + 1], sq = side(q);
				if (sq === 0) {
					let next = 0;
					for (let j = k + 2; j < pts.length && next === 0; j++) next = side(pts[j]);
					if (prev !== 0 && next === -prev && distPointSeg(q, h.seg) <= 1e-9) cuts.push({
						k,
						t: 1,
						at: q,
						h
					});
					continue;
				}
				if (prev !== 0 && sq === -prev && side(p) !== 0 && segIntersect([p, q], h.seg)) {
					const den = (q[0] - p[0]) * uy - (q[1] - p[1]) * ux;
					const t = ((q1[0] - p[0]) * uy - (q1[1] - p[1]) * ux) / den;
					cuts.push({
						k,
						t,
						at: [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])],
						h
					});
				}
				prev = sq;
			}
		}
		if (!cuts.length) return [{
			kind: "walk",
			level,
			polyline: pts,
			length_m: polylineLength(pts)
		}];
		cuts.sort((x, y) => x.k - y.k || x.t - y.t);
		const legs = [];
		let cur = [pts[0]], ci = 0;
		const same = (a, b) => a[0] === b[0] && a[1] === b[1];
		for (let k = 0; k + 1 < pts.length; k++) {
			for (; ci < cuts.length && cuts[ci].k === k; ci++) {
				const c = cuts[ci];
				if (!same(cur[cur.length - 1], c.at) || cur.length < 2) cur.push(c.at);
				legs.push({
					kind: "walk",
					level,
					polyline: cur,
					length_m: polylineLength(cur)
				});
				const v = c.h.mode === "steps" ? this.stairMps : this.walkMps * c.h.speed_factor;
				legs.push({
					kind: c.h.mode,
					threshold: c.h.id,
					level,
					at: c.at,
					length_m: c.h.length_m,
					speed_factor: c.h.speed_factor,
					duration_s: c.h.length_m / v
				});
				cur = [c.at];
			}
			if (!same(cur[cur.length - 1], pts[k + 1])) cur.push(pts[k + 1]);
		}
		if (cur.length < 2) cur.push(cur[0]);
		legs.push({
			kind: "walk",
			level,
			polyline: cur,
			length_m: polylineLength(cur)
		});
		return legs;
	}
	compute(from, to, opts) {
		if (from.level === to.level) {
			const w = this.walk(from.level, from.p, to.p, opts);
			return w && {
				legs: w,
				walk_m: w.reduce((s, l) => s + (l.kind === "walk" ? l.length_m : 0), 0)
			};
		}
		const ri = this.roomOf(from.level, from.p), rj = this.roomOf(to.level, to.p);
		if (ri < 0 || rj < 0) return null;
		const path = this.dijkstra(this.sp.plan.rooms[ri].id, this.sp.plan.rooms[rj].id, opts)?.edges;
		if (!path) return null;
		const legs = [];
		let cur = from;
		for (const e of path) {
			if (e.kind !== "stair" && e.kind !== "elevator" && e.kind !== "ramp") continue;
			const link = this.sp.plan.vertical_links.find((v) => v.id === e.via);
			const stopOf = (node) => link.stops.find((s) => node === `stop:${link.id}:${s.level}`);
			const order = [e.a, e.b].map(stopOf);
			const [sa, sb] = this.levelOf(order[0].level) === cur.level ? order : [order[1], order[0]];
			const w = this.walk(cur.level, cur.p, sa.point, opts);
			if (!w) return null;
			legs.push(...w);
			const to_level = this.levelOf(sb.level);
			const length_m = link.type === "stair" ? link.stair.length_m : 0;
			const duration_s = link.type === "stair" ? length_m / this.stairMps : e.cost_s - (e.wait_s ?? 0);
			if (link.type === "ramp") {
				const r = link.ramp;
				legs.push({
					kind: "ramp-link",
					link: link.id,
					from_level: cur.level,
					to_level,
					from: sa.point,
					to: sb.point,
					duration_s: r.length_m / (this.walkMps * r.speed_factor),
					length_m: r.length_m,
					speed_factor: r.speed_factor
				});
			} else legs.push({
				kind: link.type,
				link: link.id,
				from_level: cur.level,
				to_level,
				from: sa.point,
				to: sb.point,
				duration_s,
				length_m
			});
			cur = {
				level: to_level,
				p: sb.point
			};
		}
		const last = this.walk(cur.level, cur.p, to.p, opts);
		if (!last) return null;
		legs.push(...last);
		return {
			legs,
			walk_m: legs.reduce((s, l) => s + (l.kind === "walk" ? l.length_m : 0), 0)
		};
	}
	levelOf(id) {
		return this.sp.plan.levels.findIndex((l) => l.id === id);
	}
	/** Edge sequence + cost of the cheapest node path, or null. Ties broken by insertion order (deterministic). */
	dijkstra(src, dst, opts) {
		const forbidden = this.forbiddenFor(opts.access, this.roomIndex.get(src) ?? -1, opts.dest ?? -1, opts.groups ?? 0);
		const blocked = (node) => {
			const i = this.roomIndex.get(node);
			return i !== void 0 && !!forbidden && forbidden[i] === 1;
		};
		if (blocked(src) || blocked(dst)) return null;
		const best = /* @__PURE__ */ new Map([[src, 0]]), prev = /* @__PURE__ */ new Map();
		const open = [src], done = /* @__PURE__ */ new Set();
		while (open.length) {
			let bi = 0;
			for (let i = 1; i < open.length; i++) if (best.get(open[i]) < best.get(open[bi])) bi = i;
			const u = open.splice(bi, 1)[0];
			if (u === dst) break;
			if (done.has(u)) continue;
			done.add(u);
			for (const { to, cost, edge } of this.adj.get(u) ?? []) {
				if (opts.vertical && (edge.kind === "stair" || edge.kind === "elevator") && edge.kind !== opts.vertical) continue;
				if (opts.no_stair && (edge.kind === "stair" || edge.kind === "door" && this.stepsIds.has(edge.via))) continue;
				if (blocked(to)) continue;
				const c = best.get(u) + cost;
				if (c < (best.get(to) ?? Infinity)) {
					best.set(to, c);
					prev.set(to, {
						from: u,
						edge
					});
					open.push(to);
				}
			}
		}
		if (!best.has(dst)) return null;
		const out = [];
		for (let n = dst; n !== src; n = prev.get(n).from) out.push(prev.get(n).edge);
		return {
			edges: out.reverse(),
			cost: best.get(dst)
		};
	}
};
//#endregion
//#region packages/sim-core/src/actor/dwell.ts
function dwellSeconds(goal, room, config) {
	return goal.dwell_s ?? (room && config.parameters.dwell_per_visit[room.tag]) ?? 0;
}
/** Seated at desk / seat / bed targets, standing elsewhere (D). */
function postureOf(goal, target) {
	return goal.posture ?? (target && (target.type === "desk" || target.type === "seat" || target.type === "bed") ? "sitting" : "standing");
}
//#endregion
//#region packages/sim-core/src/movement/density.ts
function buildDensity(g, cell) {
	const nx = Math.max(1, Math.ceil(g.nx * g.cell / cell)), ny = Math.max(1, Math.ceil(g.ny * g.cell / cell));
	const area = new Float64Array(nx * ny), a = g.cell * g.cell;
	for (let iy = 0; iy < g.ny; iy++) for (let ix = 0; ix < g.nx; ix++) {
		if (!g.walkable[iy * g.nx + ix]) continue;
		const cx = Math.min(nx - 1, Math.floor((ix + .5) * g.cell / cell)), cy = Math.min(ny - 1, Math.floor((iy + .5) * g.cell / cell));
		area[cy * nx + cx] += a;
	}
	return {
		x0: g.x0,
		y0: g.y0,
		cell,
		nx,
		ny,
		area,
		count: new Int32Array(nx * ny),
		prev: new Int32Array(nx * ny)
	};
}
/**
* Density cell of a point, −1 outside the grid. A point exactly on a cell's low edge (a door midpoint on a north or east
* wall that lies on a 1 m grid line) whose floored cell has no walkable area belongs to the walkable cell below or left of
* that edge (defect fix, housing build 2026-10-27: such a cell had cap 0, so the door could never be entered; A).
*/
function dcell(d, x, y) {
	const fx = (x - d.x0) / d.cell, fy = (y - d.y0) / d.cell;
	const ix = Math.floor(fx), iy = Math.floor(fy);
	const ok = (cx, cy) => cx >= 0 && cy >= 0 && cx < d.nx && cy < d.ny;
	if (!ok(ix, iy)) return -1;
	const i = iy * d.nx + ix;
	if (d.area[i] > 0 || fx !== ix && fy !== iy) return i;
	for (const [cx, cy] of [
		[fx === ix ? ix - 1 : ix, iy],
		[ix, fy === iy ? iy - 1 : iy],
		[fx === ix ? ix - 1 : ix, fy === iy ? iy - 1 : iy]
	]) if ((cx !== ix || cy !== iy) && ok(cx, cy) && d.area[cy * d.nx + cx] > 0) return cy * d.nx + cx;
	return i;
}
/** ρ [P/m²] in the 3 × 3 block around cell i from the previous step's counts; `self` = 1 when the actor is counted in that block. */
function blockRho(d, i, self) {
	if (i < 0) return 0;
	const cx = i % d.nx, cy = Math.floor(i / d.nx);
	let n = 0, A = 0;
	for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
		if (x < 0 || y < 0 || x >= d.nx || y >= d.ny) continue;
		n += d.prev[y * d.nx + x];
		A += d.area[y * d.nx + x];
	}
	return A > 0 ? Math.max(0, n - self) / A : 0;
}
/** Most actors cell i may hold: ⌊cap × walkable area⌋ (≥ 1 on any walkable cell so a narrow cell is never sealed, A). */
const cellCap = (d, i, capPerM2) => d.area[i] > 0 ? Math.max(1, Math.floor(capPerM2 * d.area[i] + 1e-9)) : 0;
/**
* Kladek / Weidmann speed factor v(ρ)/v0 = 1 − exp(−γ (1/ρ − 1/ρ_jam)) (S4 S5); 1 at ρ = 0, 0 at or above ρ_jam.
* At ρ = 2 with v0 1.34, γ 1.913, ρ_jam 5.4: 1.34 × (1 − e^−0.6022) = 0.606 m/s (spec §2.1, D).
*/
function kladekFactor(rho, k) {
	if (rho <= 0) return 1;
	if (rho >= k.rho_jam) return 0;
	return 1 - Math.exp(-k.gamma * (1 / rho - 1 / k.rho_jam));
}
/** Fruin LOS class of an area per person [m²/p] against a band table {A: [lo, hi), …} (spec §2.1, S6). */
function losClass(m2PerPerson, table) {
	for (const [cls, [lo, hi]] of Object.entries(table)) if (m2PerPerson >= lo && m2PerPerson < hi) return cls;
	return m2PerPerson >= 0 ? "F" : "A";
}
/**
* Stair speed factor (spec §2.1 `stair.los_factor`, S6): the band factor of 1/ρ on the stair table; band F falls
* linearly from E's factor at the F/E boundary to 0 at `density.stair_cap`. ρ = 0 → band A.
*/
function stairLosFactor(rho, p) {
	if (rho <= 0) return p.stair.los_factor.A ?? 1;
	const cls = losClass(1 / rho, p.los.stair);
	if (cls !== "F") return p.stair.los_factor[cls] ?? 1;
	const rhoF = 1 / p.los.stair.F[1], cap = p.density.stair_cap;
	return Math.max(0, (p.stair.los_factor.E ?? .75) * (cap - rho) / (cap - rhoF));
}
/**
* LOS class per walk-grid cell from the `density` accumulator (person-seconds per cell): mean ρ = s ÷ (cell² × window),
* class = band of 1/ρ (A: the mean over the window; the time-weighted mode is the Phase 5 metric, spec §11). '' = never occupied.
*/
function losClassGrid(personSeconds, cell_m, window_s, table) {
	return Array.from(personSeconds, (s) => s > 0 ? losClass(cell_m * cell_m * window_s / s, table) : "");
}
//#endregion
//#region packages/sim-core/src/movement/doors.ts
/** Configured rate [P/m/s]: 2.2 if the leaf swings into the path, else 2.0 when any profile has impaired share ≥ 0.05, else 2.25; ceiling 3.1 (S8). */
function doorRate(d, config) {
	const p = config.parameters.door;
	const impaired = config.profiles.some((x) => x.mobility.impaired_share >= .05);
	return Math.min(p.ceiling, d.leaf_into_path ? p.rate_leaf_into_path : impaired ? p.rate_impaired : p.rate_p_per_m_s);
}
/** A move piece ending this close to a door ends on it (route vertices and spawn points lie exactly on door segments). */
const ON_DOOR = 1e-9;
var Doors = class {
	doors;
	byLevel;
	/** Tokens added per step. */
	perStep;
	credit;
	/** 1 for a door (kind "door"): capacity bucket and door `queue` records; an opening, steps or ramp has no cap (§1.2). */
	capped;
	demand;
	constructor(plan, config, dt) {
		this.doors = plan.doors;
		this.byLevel = plan.levels.map((l) => plan.doors.flatMap((d, i) => d.level === l.id ? [i] : []));
		this.perStep = Float64Array.from(plan.doors, (d) => doorRate(d, config) * d.width_m * dt);
		this.credit = new Float64Array(plan.doors.length).fill(1);
		this.demand = new Uint8Array(plan.doors.length);
		this.capped = Uint8Array.from(plan.doors, (d) => isDoorKind(d) ? 1 : 0);
	}
	index(id) {
		return this.doors.findIndex((d) => d.id === id);
	}
	/** [door index, piece index] for every door crossed by the move pieces p[0] → p[1] → … on a level, in order. */
	crossed(level, pts) {
		const out = [];
		for (let k = 0; k + 1 < pts.length; k++) {
			const p0 = pts[k], p1 = pts[k + 1];
			if (p0[0] === p1[0] && p0[1] === p1[1]) continue;
			for (const i of this.byLevel[level]) {
				const s = this.doors[i].segment;
				if (segIntersect([p0, p1], s) && distPointSeg(p1, s) > ON_DOOR) out.push([i, k]);
			}
		}
		return out;
	}
	/** All-or-nothing: spend one token per listed door crossing, or none (and mark the doors as having a waiting actor). */
	tryPass(list0) {
		const list = list0.filter((i) => this.capped[i] === 1);
		for (const i of list) this.demand[i] = 1;
		for (const i of list) if (this.credit[i] < list.filter((j) => j === i).length) return false;
		for (const i of list) this.credit[i] -= 1;
		return true;
	}
	/** World pass: refill; keep the excess over one token only for doors someone used or waited at this step. */
	refill() {
		for (let i = 0; i < this.credit.length; i++) {
			this.credit[i] += this.perStep[i];
			if (!this.demand[i]) this.credit[i] = Math.min(this.credit[i], 1);
			this.demand[i] = 0;
		}
	}
	serialize() {
		return [...this.credit];
	}
	restore(v, o) {
		for (let i = 0; i < this.credit.length; i++) this.credit[i] = v[o++];
		this.demand.fill(0);
		return o;
	}
};
//#endregion
//#region packages/sim-core/src/movement/queue.ts
const Q = {
	none: 0,
	/** Waiting for a door token (Actor.q_ref = door index). */
	door: 1,
	/** Next density cell is full (q_ref = −1). */
	blocked: 2,
	/** Waiting at a stair entry for on-link capacity (q_ref = link index). */
	stair: 3,
	/** Waiting at an elevator stop (q_ref = stop index). */
	elevator: 4,
	/** In a car (state 4, riding). */
	riding: 5,
	/** In a service-point queue (q_ref = service point index). */
	service: 6,
	/** Server assigned: walking to the counter, then served (dwell = Actor.svc_steps). */
	served: 7
};
/** Queued actors in FIFO order: join step, then id. */
const fifo = (xs) => xs.sort((a, b) => a.q_join - b.q_join || a.id - b.id);
//#endregion
//#region packages/sim-core/src/movement/elevator.ts
var Elevators = class {
	stops = [];
	/** Next car arrival [sim s] per stop. */
	next;
	/**
	* Places for people arriving by car at each stop, opened by a car at this world pass and usable by spawns in the next
	* step only: elevator-kind entrances release arrivals in batches ≤ car_capacity at the car headway (spec §1.3 rule 4).
	*/
	released;
	spread;
	rng;
	byLinkLevel = /* @__PURE__ */ new Map();
	plan;
	/** Dispatch groups (spec §7.1, derived): member stops in plan link/stop order. */
	groups = [];
	/** Group index of each stop. */
	group;
	/** Whole-bank interval of each group: the smallest member value (W_BANK_INTERVAL when they differ, A). */
	groupInterval = [];
	constructor(plan, defaultInterval, waitFactor, rng) {
		this.plan = plan;
		this.rng = rng;
		this.spread = Math.min(1, Math.sqrt(3 * Math.max(0, 2 * waitFactor - 1)));
		plan.vertical_links.forEach((v, li) => {
			if (v.type !== "elevator") return;
			for (const s of v.stops) {
				const level = plan.levels.findIndex((l) => l.id === s.level);
				this.byLinkLevel.set(`${li}:${level}`, this.stops.length);
				this.stops.push({
					link: li,
					level,
					key: `${v.id}:${s.level}`,
					interval_s: v.elevator.interval_s ?? defaultInterval,
					capacity: v.elevator.car_capacity
				});
			}
		});
		const byKey = /* @__PURE__ */ new Map();
		this.stops.forEach((st, i) => {
			const key = groupKey(plan, st.link, plan.levels[st.level].id);
			(byKey.get(key) ?? byKey.set(key, []).get(key)).push(i);
		});
		this.group = new Int32Array(this.stops.length);
		for (const members of byKey.values()) {
			const g = this.groups.length;
			this.groups.push(members);
			for (const i of members) this.group[i] = g;
			this.groupInterval.push(Math.min(...members.map((i) => this.stops[i].interval_s)));
		}
		this.next = new Float64Array(this.stops.length).fill(Infinity);
		this.groups.forEach((members, g) => {
			this.next[members[0]] = this.rng.float() * this.groupInterval[g];
		});
		this.released = new Int32Array(this.stops.length);
	}
	stopOf(link, level) {
		return this.byLinkLevel.get(`${link}:${level}`) ?? -1;
	}
	/** A stop of `stop`'s group holding released arrival places this step, or -1: any car of the bank releases arrivals
	*  of every elevator entrance of its group (§7.1 arrival release, D). */
	releasedIn(stop) {
		for (const i of this.groups[this.group[stop]]) if (this.released[i] > 0) return i;
		return -1;
	}
	headway(H) {
		return H * (1 + this.spread * (2 * this.rng.float() - 1));
	}
	/** Same origin lobby and same destination lobby; a car serving another room/floor is not interchangeable. */
	eligible(a, candidate) {
		if (a.q_ref === candidate) return true;
		const representative = this.stops[a.q_ref], car = this.stops[candidate];
		if (!representative || representative.level !== car.level) return false;
		const level = this.plan.levels[car.level].id;
		const original = this.plan.vertical_links[representative.link], other = this.plan.vertical_links[car.link];
		const origin = original.stops.find((s) => s.level === level), candidateOrigin = other.stops.find((s) => s.level === level);
		if (!origin || !candidateOrigin || origin.room !== candidateOrigin.room) return false;
		const destination = a.elevator_to_level ?? -1;
		if (destination < 0) return true;
		const id = this.plan.levels[destination].id;
		const target = original.stops.find((s) => s.level === id), candidateTarget = other.stops.find((s) => s.level === id);
		return !!target && !!candidateTarget && target.room === candidateTarget.room;
	}
	/** World pass at sim time t: cars due at a stop board its queue (FIFO, ≤ capacity); boarded riders ride from the next step. */
	step(t, step, dt, riders, events, onBoard) {
		let waiting = null;
		this.released.fill(0);
		for (;;) {
			let si = -1;
			for (let i = 0; i < this.stops.length; i++) if (this.next[i] <= t + 1e-9 && (si < 0 || this.next[i] < this.next[si])) si = i;
			if (si < 0) break;
			this.released[si] = this.stops[si].capacity;
			waiting ??= riders.filter((a) => a.q_kind === Q.elevator);
			const q = fifo(waiting.filter((a) => a.q_kind === Q.elevator && this.eligible(a, si))).slice(0, this.stops[si].capacity);
			for (const a of q) {
				events.push({
					kind: "queue",
					queue: this.stops[si].key,
					actor: a.id,
					t_join: timeAt(a.q_join, dt),
					t_served: timeAt(step, dt)
				});
				a.q_ref = si;
				a.q_kind = Q.riding;
				a.state = 4;
				a.s = 0;
				onBoard?.(a, si);
			}
			const g = this.group[si], members = this.groups[g];
			if (members.length === 1) this.next[si] += this.headway(this.groupInterval[g]);
			else {
				const due = this.next[si];
				this.next[si] = Infinity;
				this.next[members[(members.indexOf(si) + 1) % members.length]] = due + this.headway(this.groupInterval[g]);
			}
		}
	}
	/** Riders waiting per stop (snapshot queue lengths, spec §10). */
	lengths(riders) {
		const out = {};
		for (const s of this.stops) out[s.key] = 0;
		for (const a of riders) if (a.q_kind === Q.elevator) out[this.stops[a.q_ref].key]++;
		return out;
	}
	serialize() {
		return [...this.next, ...this.released];
	}
	restore(v, o) {
		for (let i = 0; i < this.next.length; i++) this.next[i] = v[o++];
		for (let i = 0; i < this.released.length; i++) this.released[i] = v[o++];
		return o;
	}
};
/** Dispatch-group key of an elevator link's stop on a level (spec §7.1): level, loaded stop room, set of stop levels. */
function groupKey(plan, link, level) {
	const v = plan.vertical_links[link];
	return `${level}|${v.stops.find((x) => x.level === level).room}|${v.stops.map((x) => x.level).sort().join(",")}`;
}
//#endregion
//#region packages/sim-core/src/movement/service.ts
const QUEUE_SPACING_M = .5;
/**
* Fixture groups (owner 2026-11-03, model fixes §9.1 C5, §5) behave as service points with one server per fixture, each at
* its own target: indices points.length + g, serialised after the stated points; the queue is named "<room id>/<kind>". A
* fixture use draws nothing from `dwell` (svc_steps = Infinity: the event layer ends the use).
*/
var Service = class {
	points;
	groups;
	/** Queue name per index (stated points, then groups). */
	ids;
	/** target index → service point index (a counter, or any fixture of a group). */
	byTarget = /* @__PURE__ */ new Map();
	/** Actor id per server slot (−1 free), per service point. */
	servers;
	/** Waiting count per point at the last world pass (join distance). */
	waiting;
	rng;
	constructor(plan, rng) {
		this.rng = rng;
		this.points = plan.service_points;
		this.groups = fixtureGroups(plan);
		this.ids = [...plan.service_points.map((sp) => sp.id), ...this.groups.map((g) => g.id)];
		plan.service_points.forEach((sp, i) => this.byTarget.set(plan.targets.findIndex((t) => t.id === sp.target), i));
		this.groups.forEach((g, k) => {
			for (const t of g.fixtures) this.byTarget.set(t, this.points.length + k);
		});
		this.servers = [...plan.service_points.map((sp) => new Int32Array(sp.servers).fill(-1)), ...this.groups.map((g) => new Int32Array(g.fixtures.length).fill(-1))];
		this.waiting = new Int32Array(this.ids.length);
	}
	/** The fixture group of service index i (undefined for a stated point). */
	groupOf(i) {
		return i >= this.points.length ? this.groups[i - this.points.length] : void 0;
	}
	/** Path distance from the counter at which an approaching customer joins point i's queue. */
	joinDistance(i) {
		return QUEUE_SPACING_M * (this.waiting[i] + 1);
	}
	draw(i) {
		const st = this.points[i].service_time, u = this.rng.float();
		if (st.dist === "const") return st.mean_s;
		if (st.dist === "exp") return -st.mean_s * Math.log(1 - u);
		const cv = (st.sd_s ?? st.mean_s) / st.mean_s, s2 = Math.log(1 + cv * cv);
		const z = Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * this.rng.float());
		return Math.exp(Math.log(st.mean_s) - s2 / 2 + Math.sqrt(s2) * z);
	}
	/** World pass: release servers whose customer finished, give free servers the queue heads (FIFO). */
	step(step, dt, actors, events, release) {
		for (let i = 0; i < this.ids.length; i++) {
			const slots = this.servers[i];
			for (let k = 0; k < slots.length; k++) if (slots[k] >= 0 && actors[slots[k]].q_kind !== Q.served) slots[k] = -1;
			const queue = fifo(actors.filter((a) => a.q_kind === Q.service && a.q_ref === i));
			for (let k = 0; k < slots.length && queue.length; k++) {
				if (slots[k] >= 0) continue;
				const a = queue.shift();
				slots[k] = a.id;
				events.push({
					kind: "queue",
					queue: this.ids[i],
					actor: a.id,
					t_join: timeAt(a.q_join, dt),
					t_served: timeAt(step, dt)
				});
				a.q_kind = Q.served;
				a.svc_steps = i >= this.points.length ? Infinity : Math.max(1, stepsOf(this.draw(i), dt));
				release(a);
			}
			this.waiting[i] = queue.length;
		}
		this.rank(actors);
	}
	/** FIFO place of every waiter (join step, then id); also run after a keyframe restore. */
	rank(actors) {
		const next = new Int32Array(this.ids.length);
		for (const a of fifo(actors.filter((x) => x.q_kind === Q.service))) a.svc_rank = next[a.q_ref]++;
	}
	lengths(actors) {
		const out = {};
		for (const id of this.ids) out[id] = 0;
		for (const a of actors) if (a.q_kind === Q.service) out[this.ids[a.q_ref]]++;
		return out;
	}
	serialize() {
		return [...this.waiting, ...this.servers.flatMap((s) => [...s])];
	}
	restore(v, o) {
		for (let i = 0; i < this.waiting.length; i++) this.waiting[i] = v[o++];
		for (const s of this.servers) for (let k = 0; k < s.length; k++) s[k] = v[o++];
		return o;
	}
};
//#endregion
//#region packages/sim-core/src/movement/stairs.ts
var Stairs = class {
	/** Index into plan.vertical_links; area and capacity are 0 / Infinity for elevators. */
	area;
	cap;
	/** Live on-link count and the world-pass copy (previous step). */
	count;
	prev;
	params;
	constructor(plan, config) {
		this.params = config.parameters;
		const n = plan.vertical_links.length;
		this.area = Float64Array.from(plan.vertical_links, (v) => v.stair ? v.stair.length_m * v.stair.width_m : 0);
		const admit = Math.min(config.parameters.density.stair_admit, config.parameters.density.stair_cap);
		this.cap = Int32Array.from(this.area, (a) => a > 0 ? Math.max(1, Math.floor(admit * a + 1e-9)) : 0);
		this.count = new Int32Array(n);
		this.prev = new Int32Array(n);
	}
	canEnter(link) {
		return this.count[link] < this.cap[link];
	}
	/** ρ of the others on the link at the previous step; `self` = 1 if the actor was already on it. */
	rho(link, self) {
		return this.area[link] > 0 ? Math.max(0, this.prev[link] - self) / this.area[link] : 0;
	}
	/** Along-slope speed = per-actor free stair speed × LOS factor of the others' density (S6 S7). */
	speed(link, self, free) {
		return free * stairLosFactor(this.rho(link, self), this.params);
	}
};
/** Per-actor free stair speed from the actor's normal deviate z (shared with the walking-speed draw, A): impaired climbers 0.33 ± 0.16 (S7), else 0.48 ± sd. */
function stairFreeSpeed(config, z, impaired) {
	const p = config.parameters;
	const v = impaired ? p.speed.impaired_stair_mps + .16 * z : p.stair.free_mps + p.stair.free_sd_mps * z;
	return Math.max(.1, v);
}
//#endregion
//#region packages/sim-core/src/movement/steering.ts
/** Counted in the density grid: present on the floor (not inactive, riding, on a stair, or waiting at an elevator stop — A: lobby waiting area). */
const counted = (a) => a.state !== 0 && a.state !== 4 && a.state !== 5 && a.state !== 8 && a.q_kind !== Q.elevator;
/** Gridlock escape (A): an actor held by a full cell for this long may enter it (warning W_GRIDLOCK). */
const GRIDLOCK_S = 30;
/** Advance distance d along a polyline from (seg_i, s), without side effects. `pts` = vertices passed + end point. */
function walkAlong(poly, seg_i, s, d, x, y, heading) {
	const pts = [];
	let used = 0;
	while (seg_i < poly.length - 1) {
		const q0 = poly[seg_i], q1 = poly[seg_i + 1], L = dist(q0, q1), rem = L - s;
		heading = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]);
		if (d < rem - 1e-12) {
			s += d;
			used += d;
			const f = s / L;
			x = q0[0] + (q1[0] - q0[0]) * f;
			y = q0[1] + (q1[1] - q0[1]) * f;
			pts.push([x, y]);
			return {
				seg_i,
				s,
				x,
				y,
				heading,
				used,
				left: 0,
				end: false,
				pts
			};
		}
		d -= rem;
		used += rem;
		seg_i++;
		s = 0;
		x = q1[0];
		y = q1[1];
		pts.push(q1);
	}
	return {
		seg_i,
		s,
		x,
		y,
		heading,
		used,
		left: d,
		end: true,
		pts
	};
}
/** Distance left on a polyline from (seg_i, s). */
function remaining(poly, seg_i, s) {
	let r = -s;
	for (let k = seg_i; k < poly.length - 1; k++) r += dist(poly[k], poly[k + 1]);
	return Math.max(0, r);
}
var Movement = class {
	dens;
	doors;
	stairs;
	elev;
	svc;
	linkIndex;
	config;
	cap;
	constructor(plan, config, grids, streams, dt, defaultInterval) {
		this.config = config;
		this.cap = config.parameters.density.corridor_cap;
		this.dens = grids.map((g) => buildDensity(g, config.run.density_cell_m));
		this.doors = new Doors(plan, config, dt);
		this.stairs = new Stairs(plan, config);
		this.elev = new Elevators(plan, defaultInterval, config.parameters.elevator.wait_factor, streams.arrivals);
		this.svc = new Service(plan, streams.dwell);
		this.linkIndex = new Map(plan.vertical_links.map((v, i) => [v.id, i]));
	}
	/** Kladek factor for a walking actor at its current cell, from the previous step's grid with itself excluded. */
	walkFactor(a) {
		const d = this.dens[a.level], i = dcell(d, a.x, a.y);
		let self = 0;
		if (a.dc_prev >= 0 && i >= 0) {
			const dx = Math.abs(a.dc_prev % d.nx - i % d.nx), dy = Math.abs(Math.floor(a.dc_prev / d.nx) - Math.floor(i / d.nx));
			if (dx <= 1 && dy <= 1) self = 1;
		}
		return kladekFactor(blockRho(d, i, self), this.config.parameters.kladek);
	}
	/** LOS factor of a steps crossing (§1.2: the P4 stair LOS factor applies) from the previous step's density around the actor (held actors are not counted, so no self). */
	thresholdLos(a) {
		const d = this.dens[a.level];
		return stairLosFactor(blockRho(d, dcell(d, a.x, a.y), 0), this.config.parameters);
	}
	/** May the actor move to (x, y) on its level? Moving inside its own cell always may; a new cell must hold fewer than its cap. */
	admits(a, x, y) {
		const d = this.dens[a.level], i = dcell(d, x, y);
		if (i < 0 || i === a.dc && a.dc_level === a.level) return true;
		return d.count[i] < cellCap(d, i, this.cap);
	}
	/** Re-count one actor after it moved or changed state. */
	relocate(a) {
		const i = counted(a) ? dcell(this.dens[a.level], a.x, a.y) : -1;
		if (i === a.dc && (i < 0 || a.dc_level === a.level)) return;
		this.uncount(a);
		if (i >= 0) {
			this.dens[a.level].count[i]++;
			a.dc = i;
			a.dc_level = a.level;
		}
	}
	/** Remove the actor from the live count (before a level change, departure or stair entry). */
	uncount(a) {
		if (a.dc >= 0) this.dens[a.dc_level].count[a.dc]--;
		a.dc = -1;
	}
	/** World pass: full recount (live + previous-step copies) of the density grids and stair links. */
	recount(actors, stairLink) {
		for (const d of this.dens) d.count.fill(0);
		this.stairs.count.fill(0);
		for (const a of actors) {
			a.dc = -1;
			a.dc_prev = -1;
			a.on_link = -1;
			if (a.state === 5) {
				a.on_link = stairLink(a);
				if (a.on_link >= 0) this.stairs.count[a.on_link]++;
				continue;
			}
			if (!counted(a)) continue;
			const i = dcell(this.dens[a.level], a.x, a.y);
			if (i < 0) continue;
			this.dens[a.level].count[i]++;
			a.dc = i;
			a.dc_prev = i;
			a.dc_level = a.level;
		}
		for (const d of this.dens) d.prev.set(d.count);
		this.stairs.prev.set(this.stairs.count);
	}
	/** Queue lengths at the snapshot tick (spec §10): service points, elevator stops, doors and stairs with anyone waiting. */
	queueLengths(plan, actors) {
		const out = {
			...this.svc.lengths(actors),
			...this.elev.lengths(actors)
		};
		for (const a of actors) {
			if (a.q_kind === Q.door) {
				const id = plan.doors[a.q_ref].id;
				out[id] = (out[id] ?? 0) + 1;
			}
			if (a.q_kind === Q.stair) {
				const id = plan.vertical_links[a.q_ref].id;
				out[id] = (out[id] ?? 0) + 1;
			}
		}
		return out;
	}
	serialize() {
		return [
			...this.doors.serialize(),
			...this.elev.serialize(),
			...this.svc.serialize()
		];
	}
	restore(v, o) {
		return this.svc.restore(v, this.elev.restore(v, this.doors.restore(v, o)));
	}
};
//#endregion
//#region packages/sim-core/src/plan/zones.ts
/** Defaults of a zone: a programme zone's capacity is its places count (§1.2); other zones keep a stated capacity or ∞. */
function resolveZone(plan, zone) {
	const capacity = zone.capacity ?? (zone.programme ? Math.max(1, placesOf(plan, {
		kind: "zone",
		id: zone.id
	}).length) : Infinity);
	return {
		...zone,
		capacity
	};
}
/** The programme zones of a plan (zones that are destination spaces), in file order. */
const programmeZones = (plan, tag) => plan.zones.filter((z) => z.programme !== void 0 && (tag === void 0 || z.programme === tag));
//#endregion
//#region packages/sim-core/src/events/destination.ts
/** Candidate spaces of a tag in cost order (rooms before zones on a tie, then the lower id). */
function candidates(w, tag, from, at, opts, admitted) {
	const out = [];
	const v = w.config.parameters.speed.free_mean_mps;
	w.plan.rooms.forEach((r, i) => {
		if (r.tag !== tag || !admitted(i)) return;
		const cost = from < 0 ? 0 : w.router.graphCost(from, i, opts);
		if (!Number.isFinite(cost)) return;
		out.push({
			room: i,
			zone: -1,
			id: r.id,
			cost,
			places: placesOf(w.plan, {
				kind: "room",
				id: r.id
			}),
			cap: ceilingCapacity(r),
			poly: null
		});
	});
	programmeZones(w.plan, tag).forEach((z) => {
		const ri = w.plan.rooms.findIndex((r) => r.id === z.room);
		if (ri < 0 || !admitted(ri)) return;
		const g = from < 0 ? 0 : w.router.graphCost(from, ri, opts);
		if (!Number.isFinite(g)) return;
		const places = placesOf(w.plan, {
			kind: "zone",
			id: z.id
		});
		const first = places[0]?.point ?? centroid(z.polygon);
		const origin = ri === from && at ? at : centroid(w.plan.rooms[ri].polygon);
		out.push({
			room: ri,
			zone: w.plan.zones.indexOf(z),
			id: z.id,
			cost: g + dist(origin, first) / v,
			places,
			cap: resolveZone(w.plan, z).capacity,
			poly: z.polygon
		});
	});
	out.sort((x, y) => x.cost - y.cost || (x.zone < 0 ? 0 : 1) - (y.zone < 0 ? 0 : 1) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
	return out;
}
/** Where an actor is headed or stays for a destination dwell: its route target point while travelling, else its position. */
function claimPoint(a) {
	if (a.state === 0) return null;
	if (a.state === 6 || a.state === 7) return [a.x, a.y];
	return [a.route_to_x, a.route_to_y];
}
/**
* Load of a space now: actors dwelling in it or travelling to it for an agenda destination (`claims`), plus event claims
* (`eventPoints`, the places of gathering / running events). Rooms: by room index; zones: by point in the zone polygon.
*/
function loadOf(c, claims) {
	let n = 0;
	for (const x of claims) if (x.room === c.room && (c.poly === null || pointInPolygon(x.p, c.poly))) n++;
	return n;
}
/** The current destination claims of every actor (other than `self`) bound for or dwelling at a destination space. */
function destinationClaims(w, actors, self, isDest) {
	const out = [];
	for (const a of actors) {
		if (a.id === self || !isDest(a)) continue;
		const p = claimPoint(a);
		const room = a.state === 6 || a.state === 7 ? a.dwell_room : a.route_dest;
		if (p && room >= 0) out.push({
			room,
			p
		});
	}
	return out;
}
/** First place of a candidate that no claim holds (within 0.05 m), else its first place. */
function freePlace(c, claims) {
	const taken = (q) => claims.some((x) => x.room === c.room && dist(x.p, q) <= .05);
	return c.places.find((pl) => !taken(pl.point)) ?? c.places[0];
}
/** The programme zone of a room holding a point (the dwell's zone, §9 `dwell.zone`), or undefined. */
function zoneAt(zones, roomId, p) {
	return zones.find((z) => z.programme !== void 0 && z.room === roomId && pointInPolygon(p, z.polygon));
}
//#endregion
//#region packages/sim-core/src/actor/fsm.ts
/** Frame state codes (spec §3.1). */
const STATE = {
	inactive: 0,
	routing: 1,
	moving: 2,
	queued: 3,
	riding: 4,
	stair: 5,
	sitting: 6,
	standing: 7,
	ramp: 8
};
const isTransit = (s) => s >= STATE.routing && s <= STATE.stair || s === STATE.ramp;
const isDwelling = (s) => s === STATE.sitting || s === STATE.standing;
const ACTOR_FIELDS = [
	"arrive_step",
	"state",
	"level",
	"x",
	"y",
	"speed",
	"heading",
	"free_speed",
	"goal_i",
	"leg_i",
	"seg_i",
	"s",
	"dwell_left",
	"dwell_t0",
	"dwell_room",
	"dwell_target",
	"route_from_level",
	"route_from_x",
	"route_from_y",
	"travel_steps",
	"distance_m",
	"last_cell",
	"event",
	"goal_key",
	"access",
	"next_trip_step",
	"stair_speed",
	"q_kind",
	"q_ref",
	"q_join",
	"svc_steps",
	"route_to_level",
	"route_to_x",
	"route_to_y",
	"route_dest",
	"route_target",
	"route_mode",
	"elevator_to_level"
];
const levelIndex = (plan, id) => plan.levels.findIndex((l) => l.id === id);
const doorMid = (d) => [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];
const INVITED = accessRank("invited");
/**
* Extra access groups of a scripted actor (§1.4 "Actor groups", step 3): its library population's groups (a residential
* visitor or courier names it; a unit-anchored resident is the `resident` population, A). Legacy actors: none.
*/
function extraGroups(w, script) {
	const pop = script.population ?? (w.config.residential && script.anchor !== void 0 && w.plan.rooms.find((r) => r.id === script.anchor)?.tag === "unit" ? "resident" : void 0);
	return pop ? groupMask(populationGroups(pop)) : 0;
}
/** A residential trip goal whose destination is chosen at run time (§9): `activity` with neither target nor point. */
const isDestGoal = (g) => !!g && g.activity !== void 0 && g.target === void 0 && g.point === void 0;
function makeActor(w, id, script) {
	const entrance = script.entrance ? w.plan.entrances.find((e) => e.id === script.entrance) : w.plan.entrances[0];
	if (!entrance) throw new RangeError(`actor ${id}: entrance ${script.entrance ?? "(none)"} not in plan`);
	const role = script.role ?? "occupant";
	const access = script.access ?? w.config.profiles.find((p) => p.role === role)?.access ?? (role === "visitor" || role === "customer" ? "public" : role);
	return {
		id,
		script,
		entrance,
		arrive_step: stepsOf(script.arrive_s, w.dt),
		state: STATE.inactive,
		level: 0,
		x: NaN,
		y: NaN,
		speed: 0,
		heading: 0,
		free_speed: 0,
		goal_i: 0,
		leg_i: 0,
		seg_i: 0,
		s: 0,
		dwell_left: 0,
		dwell_t0: 0,
		dwell_room: -1,
		dwell_target: -1,
		route_from_level: 0,
		route_from_x: 0,
		route_from_y: 0,
		travel_steps: 0,
		distance_m: 0,
		last_cell: -1,
		event: -1,
		goal_key: -1,
		access: accessRank(access),
		next_trip_step: -1,
		stair_speed: 0,
		q_kind: Q.none,
		q_ref: -1,
		q_join: 0,
		svc_steps: 0,
		route_to_level: 0,
		route_to_x: 0,
		route_to_y: 0,
		route_dest: -1,
		route_target: -1,
		route_mode: 0,
		elevator_to_level: -1,
		route: null,
		dc: -1,
		dc_prev: -1,
		dc_level: 0,
		on_link: -1,
		svc_goal: -1,
		svc_rank: 0,
		groups: extraGroups(w, script),
		wc_use: script.wc_use ?? "men"
	};
}
const routeOpts = (w, a, dest = -1) => ({
	access: a.access,
	no_stair: !!a.script.always_lift || !!a.script.impaired && w.config.parameters.vertical.stair_share.impaired_always_lift,
	dest,
	...a.groups ? { groups: a.groups } : {}
});
const journeyOpts = (w, a, dest) => ({
	...routeOpts(w, a, dest),
	vertical: a.route_mode === 1 ? "stair" : a.route_mode === 2 ? "elevator" : void 0
});
function chooseVertical(w, a, from, to) {
	a.route_mode = 0;
	const origin = w.plan.levels[from].elevation_m, destination = w.plan.levels[to].elevation_m;
	if (origin === destination) return;
	if (routeOpts(w, a).no_stair) {
		a.route_mode = 2;
		return;
	}
	const elevations = [...new Set(w.plan.levels.map((l) => l.elevation_m))].sort((x, y) => x - y);
	const floors = Math.abs(elevations.indexOf(destination) - elevations.indexOf(origin));
	const share = w.config.parameters.vertical.stair_share[destination > origin ? "up" : "down"][floors >= 3 ? "3+" : String(floors)] ?? 0;
	a.route_mode = share >= 1 || share > 0 && w.drawChoice() < share ? 1 : 2;
}
/**
* Entrance of the final departure: the script's `leave_by` (§11.8 W5, a customer leaves by the nearest public street entrance)
* once the agenda is done, else the actor's own entrance. Derived from the script and `goal_i`; nothing is keyframed.
*/
function leavingEntrance(w, a) {
	if (a.script.leave_by === void 0 || a.goal_i < a.script.agenda.length) return a.entrance;
	return w.plan.entrances.find((e) => e.id === a.script.leave_by) ?? a.entrance;
}
/** Arrival / departure point: door midpoint, or the link stop on the entrance level (typical floor). */
function spawnPlace(w, a, e = a.entrance) {
	if (e.door) {
		const d = w.plan.doors.find((x) => x.id === e.door);
		return {
			level: levelIndex(w.plan, d.level),
			p: doorMid(d)
		};
	}
	const link = w.plan.vertical_links.find((v) => v.id === e.vertical_link);
	const stop = link.stops.find((s) => s.level === e.level) ?? link.stops[0];
	return {
		level: levelIndex(w.plan, stop.level),
		p: stop.point
	};
}
/** Goal for a target index or a point in a room (event layer and agenda share it). */
function placeGoal(w, target, room, posture, dwell_steps = Infinity) {
	if (target >= 0) {
		const t = w.plan.targets[target];
		return {
			place: {
				level: levelIndex(w.plan, t.level),
				p: t.point
			},
			room,
			target,
			posture: posture ?? postureOf({}, t),
			dwell_steps,
			depart: false
		};
	}
	const r = w.plan.rooms[room];
	return {
		place: {
			level: levelIndex(w.plan, r.level),
			p: centroid(r.polygon)
		},
		room,
		target: -1,
		posture: posture ?? "standing",
		dwell_steps,
		depart: false
	};
}
/** Current goal: the event layer's, else the agenda goal, else the spawn point (departure). */
function goalOf(w, a) {
	if (a.event >= 0) {
		const g = w.eventGoal(a);
		if (g) return g;
	}
	const g = a.script.agenda[a.goal_i];
	if (!g) return {
		place: spawnPlace(w, a, leavingEntrance(w, a)),
		room: -1,
		target: -1,
		posture: "standing",
		dwell_steps: 0,
		depart: true
	};
	const until_step = g.until_s === void 0 ? void 0 : stepsOf(g.until_s, w.dt);
	if (g.exit) return {
		place: spawnPlace(w, a),
		room: -1,
		target: -1,
		posture: "standing",
		dwell_steps: 0,
		depart: false,
		exit: true,
		until_step
	};
	let place, room, target = -1, t;
	if (isDestGoal(g)) {
		if (a.goal_key === a.goal_i && a.event < 0 && a.route_dest >= 0) {
			place = {
				level: a.route_to_level,
				p: [a.route_to_x, a.route_to_y]
			};
			room = a.route_dest;
			target = a.route_target;
		} else {
			const d = w.destination(a, g.activity);
			if (!d) return {
				place: {
					level: a.level,
					p: [a.x, a.y]
				},
				room: -1,
				target: -1,
				posture: "standing",
				dwell_steps: 0,
				depart: false,
				wait: true
			};
			place = {
				level: levelIndex(w.plan, w.plan.rooms[d.room].level),
				p: d.place.point
			};
			room = d.room;
			target = d.target;
		}
		t = target >= 0 ? w.plan.targets[target] : void 0;
		return {
			place,
			room,
			target,
			posture: postureOf(g, t),
			dwell_steps: stepsOf(dwellSeconds(g, w.plan.rooms[room], w.config), w.dt),
			depart: false,
			until_step,
			...g.at_s !== void 0 ? { at_step: stepsOf(g.at_s, w.dt) } : {}
		};
	}
	if (g.target !== void 0) {
		target = w.plan.targets.findIndex((x) => x.id === g.target);
		if (target < 0) throw new RangeError(`actor ${a.id}: target ${g.target} not in plan`);
		t = w.plan.targets[target];
		place = {
			level: levelIndex(w.plan, t.level),
			p: t.point
		};
		room = w.plan.rooms.findIndex((r) => r.id === t.room);
	} else {
		if (!g.point || g.level === void 0) throw new RangeError(`actor ${a.id}: goal ${a.goal_i} needs target or point + level`);
		place = {
			level: levelIndex(w.plan, g.level),
			p: g.point
		};
		room = w.router.roomOf(place.level, g.point);
	}
	const last = a.goal_i === a.script.agenda.length - 1 && a.script.depart === false;
	const collect = !!g.collect && a.script.host !== void 0;
	return {
		place,
		room,
		target,
		posture: postureOf(g, t),
		dwell_steps: last || collect ? Infinity : stepsOf(dwellSeconds(g, w.plan.rooms[room], w.config), w.dt),
		depart: false,
		until_step,
		...g.at_s !== void 0 ? { at_step: stepsOf(g.at_s, w.dt) } : {}
	};
}
/** Identity of the goal an actor should be heading for (event goals outrank agenda goals). */
const goalKey = (a) => a.event >= 0 ? 1e6 + a.event : a.goal_i;
function stepActor(w, a, step) {
	switch (a.state) {
		case STATE.inactive:
			if (step >= a.arrive_step) spawn(w, a, step);
			break;
		case STATE.routing:
			if (startRoute(w, a, step)) advance(w, a, step);
			break;
		case STATE.moving:
			if (a.goal_key !== goalKey(a)) {
				if (startRoute(w, a, step)) advance(w, a, step);
			} else advance(w, a, step);
			break;
		case STATE.queued:
			if (a.goal_key !== goalKey(a) && a.q_kind !== Q.served) {
				leaveQueue(w, a);
				if (startRoute(w, a, step)) advance(w, a, step);
			} else if (a.q_kind !== Q.elevator) advance(w, a, step);
			break;
		case STATE.stair:
		case STATE.riding:
		case STATE.ramp:
			advance(w, a, step);
			break;
		case STATE.sitting:
		case STATE.standing:
			if (a.dwell_left === Infinity) break;
			a.dwell_left--;
			if (a.dwell_left <= 0) finishDwell(w, a, step);
	}
	if (isTransit(a.state)) a.travel_steps++;
}
/**
* Residents start at home (§8, step 3): with `residential.start_at_home`, a unit-anchored resident whose first presence
* interval begins at the window start appears at t = 0 at its unit target, dwelling: no arrival frame at an entrance, no
* arrival door_crossing, no entrance queue. Its drawn entrance is kept for its first return.
*/
const startsAtHome = (w, a) => !!w.config.residential?.start_at_home && a.script.arrive_s === 0 && a.goal_i === 0 && a.free_speed === 0 && a.script.agenda[0]?.target !== void 0 && !a.script.agenda[0]?.exit && a.script.anchor !== void 0 && w.plan.rooms.find((r) => r.id === a.script.anchor)?.tag === "unit";
function drawSpeeds(w, a) {
	const role = a.script.role ?? "occupant", sp = w.config.parameters.speed;
	const z = a.script.speed_mps === void 0 ? w.drawZ() : 0;
	const mod = sp.age_sex_modifier[w.config.profiles.find((x) => x.role === role)?.speed_class ?? "mixed"] ?? 1;
	a.free_speed = a.script.speed_mps ?? Math.min(sp.clip[1], Math.max(sp.clip[0], (sp.free_mean_mps + sp.free_sd_mps * z) * mod));
	a.stair_speed = stairFreeSpeed(w.config, z, !!a.script.impaired && !w.config.parameters.vertical.stair_share.impaired_always_lift);
}
/** Arrive at the entrance point when its density cell has room (else retry next step); the door token is taken by the first move. */
function spawn(w, a, step) {
	if (startsAtHome(w, a)) {
		const goal = goalOf(w, a);
		a.level = goal.place.level;
		a.x = goal.place.p[0];
		a.y = goal.place.p[1];
		drawSpeeds(w, a);
		a.speed = 0;
		a.arrive_step = Infinity;
		a.q_kind = Q.none;
		w.counts.arrived++;
		arrive(w, a, step, goal);
		w.mv.relocate(a);
		return;
	}
	const { level, p } = spawnPlace(w, a);
	const at = {
		...a,
		level,
		x: p[0],
		y: p[1]
	};
	const car = carStop(w, a);
	if (car >= 0 && a.q_kind !== Q.riding) {
		const pool = w.mv.elev.releasedIn(car);
		if (pool < 0) return;
		w.mv.elev.released[pool]--;
		a.q_kind = Q.riding;
	}
	if (!w.mv.admits({
		...at,
		dc: -1
	}, p[0], p[1])) return;
	a.level = level;
	a.x = p[0];
	a.y = p[1];
	if (!a.free_speed) drawSpeeds(w, a);
	a.speed = 0;
	a.state = STATE.routing;
	a.arrive_step = Infinity;
	a.q_kind = Q.none;
	w.mv.relocate(a);
	w.counts.arrived++;
	const exit = a.script.agenda[a.goal_i - 1];
	if (exit?.exit && exit.lunch) {
		const until = a.script.agenda[a.goal_i - 2]?.until_s;
		w.events.push({
			kind: "event",
			event_id: `lunch-out-${a.id}`,
			event_kind: "lunch",
			participants: [a.id],
			t0: until === void 0 ? timeAt(step, w.dt) : timeAt(stepsOf(until, w.dt), w.dt),
			t1: timeAt(step, w.dt),
			space: "outside"
		});
	}
}
function startRoute(w, a, step) {
	const goal = goalOf(w, a);
	if (goal.wait) {
		a.state = STATE.routing;
		a.speed = 0;
		return false;
	}
	a.svc_goal = serviceGoal(w, a, goal.target);
	const from = {
		level: a.level,
		p: [a.x, a.y]
	};
	a.route_mode = 0;
	const least = w.plan.vertical_links.some((l) => l.type === "ramp") ? w.router.route(from, goal.place, routeOpts(w, a, goal.room)) : null;
	const rampJourney = least?.legs.some((l) => l.kind === "ramp-link");
	if (!rampJourney) chooseVertical(w, a, from.level, goal.place.level);
	let route = rampJourney ? least : w.router.route(from, goal.place, journeyOpts(w, a, goal.room));
	if (!route && a.route_mode && !routeOpts(w, a).no_stair) {
		a.route_mode = 0;
		route = w.router.route(from, goal.place, journeyOpts(w, a, goal.room));
	}
	if (!route) {
		w.warnings.push(`W_NO_ROUTE actor ${a.id} goal ${a.event >= 0 ? `event ${a.event}` : a.goal_i} at t=${timeAt(step, w.dt)}: removed from the run`);
		a.state = STATE.inactive;
		a.route = null;
		a.arrive_step = Infinity;
		a.q_kind = Q.none;
		w.counts.departed++;
		w.mv.relocate(a);
		return false;
	}
	a.route = route;
	a.leg_i = 0;
	a.seg_i = 0;
	a.s = 0;
	a.goal_key = goalKey(a);
	a.route_from_level = from.level;
	a.route_from_x = from.p[0];
	a.route_from_y = from.p[1];
	a.route_to_level = goal.place.level;
	a.route_to_x = goal.place.p[0];
	a.route_to_y = goal.place.p[1];
	a.route_dest = goal.room;
	a.route_target = goal.target;
	return true;
}
/**
* Recompute the route of a restored actor (A* is deterministic, spec §3.2) from the keyframed route start and served
* target, not from the current goal: a goal that changed while the actor was on a link is acted on only at the far
* stop, so the continuous run is still on the old route (audit item 7).
*/
function reroute(w, a) {
	a.svc_goal = serviceGoal(w, a, a.route_target);
	a.route = isTransit(a.state) && a.state !== STATE.routing ? w.router.route({
		level: a.route_from_level,
		p: [a.route_from_x, a.route_from_y]
	}, {
		level: a.route_to_level,
		p: [a.route_to_x, a.route_to_y]
	}, journeyOpts(w, a, a.route_dest)) : null;
	if (a.q_kind === Q.riding && a.route) boardElevator(w, a, a.q_ref);
}
/** Switch only this rider's leg to the boarding car. Never mutate the router's shared cached route. */
function boardElevator(w, a, stop) {
	const leg = a.route?.legs[a.leg_i];
	if (!leg || leg.kind !== "elevator") return;
	const car = w.plan.vertical_links[w.mv.elev.stops[stop].link];
	if (car.id === leg.link) return;
	const from = car.stops.find((s) => s.level === w.plan.levels[leg.from_level].id);
	const to = car.stops.find((s) => s.level === w.plan.levels[leg.to_level].id);
	const timing = w.config.parameters.elevator.boarding, own = car.elevator;
	const duration_s = (own.door_open_s ?? timing.door_open_s) + (own.door_close_s ?? timing.door_close_s) + (own.travel_s_per_level ?? timing.travel_s_per_level) * Math.abs(leg.to_level - leg.from_level);
	const legs = a.route.legs.slice();
	legs[a.leg_i] = {
		...leg,
		link: car.id,
		from: from.point,
		to: to.point,
		duration_s
	};
	a.route = {
		...a.route,
		legs
	};
	a.x = from.point[0];
	a.y = from.point[1];
}
/**
* Service point whose counter is the goal's target index (−1 none). Staff at a stated service point's counter are its servers,
* never its customers (A); a fixture group (§9.1 C5) serves staff as any user (§11.8 W12, 2026-11-06).
*/
function serviceGoal(w, a, target) {
	if (target < 0) return -1;
	const si = w.mv.svc.byTarget.get(target) ?? -1;
	return a.script.role === "staff" && si >= 0 && si < w.mv.svc.points.length ? -1 : si;
}
/** Elevator stop of an elevator-kind entrance on its level (−1 for doors and stairs). */
function carStop(w, a, e = a.entrance) {
	const link = e.vertical_link;
	if (link === void 0) return -1;
	const li = w.mv.linkIndex.get(link);
	return w.plan.vertical_links[li].type === "elevator" ? w.mv.elev.stopOf(li, levelIndex(w.plan, e.level)) : -1;
}
/**
* Hold the actor (state 3) for a reason; the join step is kept while the reason is unchanged.
* A served customer stopped on its walk to the counter (full cell, Kladek speed 0, door token) keeps its server: the
* hold does not overwrite `Q.served` (else the world pass frees the server and the join rule re-queues the customer
* every other step, one spec §10 `queue` record per cycle; movement/service.ts). Its `q_join` is free once the `queue`
* record is written (FIFO order reads it only for Q.service), so it then marks
* the first step of the stop, which the gridlock escape (GRIDLOCK_S) counts from.
*/
function hold(a, kind, ref, step) {
	if (a.q_kind === Q.served && (kind === Q.blocked || kind === Q.door)) {
		if (a.state !== STATE.queued) a.q_join = step;
	} else if (a.q_kind !== kind || a.q_ref !== ref) {
		a.q_kind = kind;
		a.q_ref = ref;
		a.q_join = step;
	}
	a.state = STATE.queued;
	a.speed = 0;
}
/** Leave a door / stair / cell / elevator / service queue without being served. */
function leaveQueue(w, a) {
	if (a.q_kind === Q.riding || a.q_kind === Q.served) return;
	a.q_kind = Q.none;
	a.q_ref = -1;
	w.mv.relocate(a);
}
/** A held actor moves on: record the wait for a door or stair (spec §10 `queue`) and clear the hold. */
function release(w, a, step) {
	if (a.q_kind === Q.door) w.events.push({
		kind: "queue",
		queue: w.plan.doors[a.q_ref].id,
		actor: a.id,
		t_join: timeAt(a.q_join, w.dt),
		t_served: timeAt(step, w.dt)
	});
	if (a.q_kind === Q.stair) w.events.push({
		kind: "queue",
		queue: w.plan.vertical_links[a.q_ref].id,
		actor: a.id,
		t_join: timeAt(a.q_join, w.dt),
		t_served: timeAt(step, w.dt)
	});
	if (a.q_kind === Q.door || a.q_kind === Q.stair || a.q_kind === Q.blocked) {
		a.q_kind = Q.none;
		a.q_ref = -1;
	}
}
/**
* Move for one step with a time budget of dt, carrying leftover time across legs (so leg boundaries do not quantise).
* Walk: speed = free speed × Kladek factor (previous-step density); the move is refused whole (actor waits, state 3) if
* it would cross a door without a token, enter a full density cell, or join a service queue. Stair: entry needs on-link
* capacity; speed = stair speed × LOS factor. Elevator: wait at the stop until a car boards the actor (world pass), ride.
*/
function advance(w, a, step) {
	const mv = w.mv;
	const wasOnStair = a.state === STATE.stair;
	let budget = w.dt;
	for (;;) {
		const legs = a.route.legs, leg = legs[a.leg_i];
		if (!leg) {
			finishRoute(w, a, step);
			return;
		}
		if (leg.kind === "walk") {
			if (a.leg_i > 0 && a.seg_i === 0 && a.s === 0 && a.goal_key !== goalKey(a)) {
				a.state = STATE.routing;
				a.route = null;
				return;
			}
			const poly = leg.polyline;
			let creep = Infinity;
			if (a.svc_goal >= 0 && a.q_kind !== Q.served && a.leg_i === legs.length - 1) {
				const rem = remaining(poly, a.seg_i, a.s);
				const stop = a.q_kind === Q.service ? QUEUE_SPACING_M * (a.svc_rank + 1) : mv.svc.joinDistance(a.svc_goal);
				if (rem <= stop + 1e-9) {
					hold(a, Q.service, a.svc_goal, step);
					return;
				}
				if (a.q_kind === Q.service) creep = rem - stop;
			}
			const waiting = a.q_kind === Q.service;
			const v = a.free_speed * mv.walkFactor(a);
			if (!(v > 0)) {
				if (waiting) a.speed = 0;
				else hold(a, a.q_kind === Q.door ? Q.door : Q.blocked, a.q_kind === Q.door ? a.q_ref : -1, step);
				return;
			}
			const m = walkAlong(poly, a.seg_i, a.s, Math.min(v * budget, creep), a.x, a.y, a.heading);
			const pts = [[a.x, a.y], ...m.pts];
			if (!mv.admits(a, m.x, m.y)) {
				const stuck = (a.q_kind === Q.blocked || a.q_kind === Q.served && a.state === STATE.queued) && step - a.q_join >= stepsOf(30, w.dt);
				if (waiting) {
					a.speed = 0;
					return;
				}
				if (!stuck) {
					hold(a, Q.blocked, -1, step);
					return;
				}
				w.warnings.push(`W_GRIDLOCK actor ${a.id} at t=${timeAt(step, w.dt)}: entered a full cell after 30 s`);
			}
			const crossed = mv.doors.crossed(a.level, pts);
			const capped = crossed.filter((c) => mv.doors.capped[c[0]] === 1);
			if (capped.length && !mv.doors.tryPass(capped.map((c) => c[0]))) {
				if (waiting) a.speed = 0;
				else hold(a, Q.door, capped[0][0], step);
				return;
			}
			release(w, a, step);
			for (const [d, k] of crossed) recordCrossing(w, a, d, pts[k + 1], step);
			a.seg_i = m.seg_i;
			a.s = m.s;
			a.x = m.x;
			a.y = m.y;
			a.heading = m.heading;
			a.distance_m += m.used;
			a.state = waiting ? STATE.queued : STATE.moving;
			a.speed = v;
			mv.relocate(a);
			if (!m.end) return;
			a.leg_i++;
			a.seg_i = 0;
			a.s = 0;
			budget = m.left / v;
		} else if (isCrossLeg(leg)) {
			if (a.state !== STATE.stair) {
				release(w, a, step);
				a.state = STATE.stair;
				a.s = 0;
				a.x = leg.at[0];
				a.y = leg.at[1];
				mv.relocate(a);
			}
			const v = leg.kind === "steps" ? a.stair_speed * mv.thresholdLos(a) : a.free_speed * leg.speed_factor;
			a.speed = v;
			a.s += v * budget;
			if (a.s < leg.length_m - 1e-12) return;
			budget = (a.s - leg.length_m) / v;
			a.leg_i++;
			a.seg_i = 0;
			a.s = 0;
			a.state = STATE.moving;
			mv.relocate(a);
		} else if (leg.kind === "ramp-link") {
			const v = a.free_speed * leg.speed_factor;
			if (a.state !== STATE.ramp) {
				release(w, a, step);
				a.state = STATE.ramp;
				a.s = 0;
				const t0 = timeAt(step, w.dt) - budget;
				w.events.push({
					kind: "ramp_traversal",
					link: leg.link,
					actor: a.id,
					from_level: w.plan.levels[leg.from_level].id,
					to_level: w.plan.levels[leg.to_level].id,
					t0,
					t1: t0 + leg.length_m / v,
					length_m: leg.length_m
				});
				mv.relocate(a);
			}
			const used = Math.min(v * budget, leg.length_m - a.s);
			a.s += used;
			a.distance_m += used;
			a.speed = v;
			const link = w.plan.vertical_links[mv.linkIndex.get(leg.link)];
			const path = link.ramp.path;
			const forward = link.stops[0].level === w.plan.levels[leg.from_level].id;
			const lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1], p[2] - path[i][2]));
			const total = lengths.reduce((sum, x) => sum + x, 0);
			let d = (forward ? a.s / leg.length_m : 1 - a.s / leg.length_m) * total;
			let seg = 0;
			while (seg < lengths.length - 1 && d > lengths[seg]) d -= lengths[seg++];
			const p = path[seg], q = path[seg + 1], f = Math.max(0, Math.min(1, d / lengths[seg]));
			a.x = p[0] + (q[0] - p[0]) * f;
			a.y = p[1] + (q[1] - p[1]) * f;
			a.heading = forward ? Math.atan2(q[1] - p[1], q[0] - p[0]) : Math.atan2(p[1] - q[1], p[0] - q[0]);
			if (a.s < leg.length_m - 1e-12) return;
			budget -= used / v;
			a.level = leg.to_level;
			a.x = leg.to[0];
			a.y = leg.to[1];
			a.leg_i++;
			a.seg_i = 0;
			a.s = 0;
			a.state = STATE.moving;
			mv.relocate(a);
		} else if (leg.kind === "stair") {
			const li = mv.linkIndex.get(leg.link);
			if (a.state !== STATE.stair) {
				if (!mv.stairs.canEnter(li)) {
					hold(a, Q.stair, li, step);
					return;
				}
				release(w, a, step);
				mv.stairs.count[li]++;
				a.state = STATE.stair;
				a.on_link = li;
				a.s = 0;
				mv.relocate(a);
			}
			const v = mv.stairs.speed(li, wasOnStair ? 1 : 0, a.stair_speed);
			a.speed = v;
			a.s += v * budget;
			if (a.s < leg.length_m - 1e-12) return;
			budget = (a.s - leg.length_m) / v;
			mv.stairs.count[li]--;
			a.level = leg.to_level;
			a.x = leg.to[0];
			a.y = leg.to[1];
			a.on_link = -1;
			a.leg_i++;
			a.seg_i = 0;
			a.s = 0;
			a.distance_m += leg.length_m;
			a.state = STATE.moving;
			mv.relocate(a);
		} else {
			if (a.q_kind !== Q.riding) {
				if (a.q_kind !== Q.elevator) {
					a.elevator_to_level = leg.to_level;
					hold(a, Q.elevator, mv.elev.stopOf(mv.linkIndex.get(leg.link), leg.from_level), step);
					mv.relocate(a);
				}
				a.state = STATE.queued;
				a.speed = 0;
				return;
			}
			a.state = STATE.riding;
			a.speed = 0;
			a.s += budget;
			if (a.s < leg.duration_s - 1e-12) return;
			budget = a.s - leg.duration_s;
			a.level = leg.to_level;
			a.x = leg.to[0];
			a.y = leg.to[1];
			a.leg_i++;
			a.seg_i = 0;
			a.s = 0;
			a.distance_m += leg.length_m;
			a.q_kind = Q.none;
			a.q_ref = -1;
			a.state = STATE.moving;
			a.route_from_level = a.level;
			a.route_from_x = a.x;
			a.route_from_y = a.y;
			a.route = w.router.route({
				level: a.level,
				p: [a.x, a.y]
			}, {
				level: a.route_to_level,
				p: [a.route_to_x, a.route_to_y]
			}, journeyOpts(w, a, a.route_dest));
			a.leg_i = 0;
			if (a.goal_key !== goalKey(a)) {
				a.state = STATE.routing;
				a.route = null;
				mv.relocate(a);
				return;
			}
			if (!a.route) {
				w.warnings.push(`W_NO_ROUTE actor ${a.id} after elevator at t=${timeAt(step, w.dt)}: removed from the run`);
				a.state = STATE.inactive;
				a.arrive_step = Infinity;
				w.counts.departed++;
				mv.relocate(a);
				return;
			}
			mv.relocate(a);
		}
	}
}
/** door_crossing record (spec §10) for a move piece ending at p1; a move ending on a door is recorded when it leaves. */
function recordCrossing(w, a, door, p1, step) {
	const d = w.plan.doors[door], ra = w.plan.rooms.find((r) => r.id === d.rooms[0]);
	w.events.push({
		kind: "door_crossing",
		door: d.id,
		actor: a.id,
		t: timeAt(step, w.dt),
		dir: pointInPolygon(p1, ra.polygon) ? "ba" : "ab"
	});
}
/** End of the route: join a service queue, pass the entrance door on the way out (token), else arrive. */
function finishRoute(w, a, step) {
	if (a.svc_goal >= 0 && a.q_kind !== Q.served) {
		hold(a, Q.service, a.svc_goal, step);
		return;
	}
	const goal = goalOf(w, a), out = goal.depart ? leavingEntrance(w, a) : a.entrance;
	if ((goal.depart || goal.exit) && out.door) {
		const di = w.mv.doors.index(out.door);
		if (!w.mv.doors.tryPass([di])) {
			hold(a, Q.door, di, step);
			return;
		}
	}
	const car = goal.depart || goal.exit ? carStop(w, a, out) : -1;
	if (car >= 0 && a.q_kind !== Q.riding) {
		if (a.q_kind !== Q.elevator) {
			a.elevator_to_level = -1;
			hold(a, Q.elevator, car, step);
			w.mv.relocate(a);
		}
		a.state = STATE.queued;
		a.speed = 0;
		return;
	}
	release(w, a, step);
	arrive(w, a, step, goal);
}
function arrive(w, a, step, goal) {
	a.route = null;
	a.speed = 0;
	if (goal.depart || goal.exit) {
		const out = goal.depart ? leavingEntrance(w, a) : a.entrance;
		if (out.door) w.events.push({
			kind: "door_crossing",
			door: out.door,
			actor: a.id,
			t: timeAt(step, w.dt),
			dir: "ab"
		});
		a.state = STATE.inactive;
		a.q_kind = Q.none;
		a.q_ref = -1;
		w.counts.departed++;
		a.arrive_step = goal.exit ? Math.max(step + 1, goal.until_step ?? step + 1) : Infinity;
		if (goal.exit) a.goal_i++;
		w.mv.relocate(a);
		return;
	}
	if (a.script.role === "customer" && a.event < 0 && goal.room >= 0) {
		let n = 0;
		for (const x of w.actors) if (x !== a && isDwelling(x.state) && x.dwell_room === goal.room) n++;
		if (n >= ceilingCapacity(w.plan.rooms[goal.room])) {
			w.warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${w.plan.rooms[goal.room].id} actor ${a.id} t=${timeAt(step, w.dt)}: the room is at its ceiling`);
			a.goal_i = a.script.agenda.length;
			a.state = STATE.routing;
			return;
		}
	}
	a.state = goal.posture === "sitting" ? STATE.sitting : STATE.standing;
	if (goal.target >= 0) a.heading = w.plan.targets[goal.target].heading_deg * Math.PI / 180;
	a.dwell_left = a.q_kind === Q.served ? a.svc_steps : goal.until_step !== void 0 ? Math.max(0, goal.until_step - step) : goal.dwell_steps;
	a.dwell_t0 = step;
	a.dwell_room = goal.room;
	a.dwell_target = goal.target;
	if (goal.at_step !== void 0 && step < goal.at_step && a.q_kind !== Q.served) {
		a.dwell_left += goal.at_step - step;
		a.dwell_t0 = goal.at_step;
	}
	if (a.dwell_left === 0) finishDwell(w, a, step);
}
/** Record the dwell and clear the dwell fields (no agenda advance). */
function endDwell(w, a, step) {
	const room = w.plan.rooms[a.dwell_room]?.id ?? "", target = w.plan.targets[a.dwell_target];
	const zone = w.hasZones && !(target && target.type === "desk") ? zoneAt(w.plan.zones, room, [a.x, a.y])?.id : void 0;
	w.events.push({
		kind: "dwell",
		actor: a.id,
		room,
		target: target?.id,
		...zone !== void 0 ? { zone } : {},
		t0: timeAt(Math.min(a.dwell_t0, step), w.dt),
		t1: timeAt(step, w.dt),
		posture: a.state === STATE.sitting ? "sitting" : "standing"
	});
	a.dwell_room = -1;
	a.dwell_target = -1;
	a.dwell_left = 0;
	a.state = STATE.routing;
	if (a.q_kind === Q.served) a.q_kind = Q.none;
}
function finishDwell(w, a, step) {
	if (a.dwell_room >= 0 && w.plan.rooms[a.dwell_room].tag === "reception" && a.access < INVITED) a.access = INVITED;
	endDwell(w, a, step);
	a.goal_i++;
}
/** A served customer stopped on its walk to the counter (see hold): an event claim or release re-routes it like a walking one. */
const stalledServed = (a) => a.state === STATE.queued && a.q_kind === Q.served;
/** Event layer hooks: hold an actor for an event (re-route now) and release it back to its agenda. */
function claimActor(w, a, eventId, step) {
	a.event = eventId;
	if (isDwelling(a.state)) endDwell(w, a, step);
	else if (a.state === STATE.moving || stalledServed(a)) {
		a.state = STATE.routing;
		if (a.q_kind === Q.served) a.q_kind = Q.none;
	}
	a.next_trip_step = -1;
}
function releaseActor(w, a, step) {
	a.event = -1;
	if (isDwelling(a.state)) endDwell(w, a, step);
	else if (a.state === STATE.moving || stalledServed(a)) {
		a.state = STATE.routing;
		if (a.q_kind === Q.served) a.q_kind = Q.none;
	}
}
//#endregion
//#region packages/sim-core/src/events/planned.ts
/** Participants of active events per room (claims count against a room's capacity). */
function roomClaims(events) {
	const m = /* @__PURE__ */ new Map();
	for (const e of events) if ((e.state === "gathering" || e.state === "running") && e.room >= 0) m.set(e.room, (m.get(e.room) ?? 0) + e.participants.length);
	return m;
}
/** Target indices held by active events. */
function seatClaims(events) {
	const s = /* @__PURE__ */ new Set();
	for (const e of events) if (e.state === "gathering" || e.state === "running") {
		for (const t of e.seats) if (t >= 0) s.add(t);
	}
	return s;
}
/**
* Nearest feasible room by graph distance from `nearest_to` (§9): tag matches, every participant may enter, bookable
* rooms are not held by another event, occupancy claims + n ≤ capacity. Returns the room index and one seat per participant
* (−1 = room centroid when seats run out). null when no room qualifies.
*/
function resolveSpace(w, actors, live, ev, roomOk) {
	const q = ev.space, n = ev.participants.length;
	const parts = ev.participants.map((id) => actors[id]);
	const opts = {
		access: Math.min(...parts.map((a) => a.access)),
		no_stair: parts.some((a) => !!a.script.always_lift || !!a.script.impaired && w.config.parameters.vertical.stair_share.impaired_always_lift)
	};
	const claims = roomClaims(live), held = seatClaims(live);
	const from = ev.nearest_to >= 0 ? ev.nearest_to : roomOfActor(w, parts[0]);
	const masks = parts.map((a) => 1 << a.access | a.groups);
	const admitted = (i) => masks.every((m) => (w.router.roomMask(i) & m) !== 0);
	let best = -1, bestCost = Infinity;
	const grouped = new Set(fixtureGroups(w.plan).map((g) => g.room));
	const drink = ev.kind === "cafe-kitchen";
	const publicCafe = (i) => drink && w.plan.rooms[i].tag === "cafe-kitchen" && w.plan.rooms[i].access === "public";
	w.plan.rooms.forEach((r, i) => {
		if (r.tag !== q.tag || !admitted(i) || publicCafe(i)) return;
		if (roomOk && !roomOk(i)) return;
		const claimed = claims.get(i) ?? 0;
		if (r.bookable && claimed > 0) return;
		const cap = r.bookable ? r.capacity : grouped.has(i) ? Infinity : ceilingCapacity(r);
		if (claimed + n > cap || cap < (q.capacity ?? 0)) return;
		const cost = from < 0 ? 0 : w.router.graphCost(from, i, opts);
		if (cost < bestCost) {
			best = i;
			bestCost = cost;
		}
	});
	if (n === 1 && programmeZones(w.plan, q.tag).length && !(q.capacity > 1)) {
		const a = parts[0], at = Number.isNaN(a.x) ? null : [a.x, a.y];
		const pts = [];
		for (const e of live) if ((e.state === "gathering" || e.state === "running") && e.room >= 0) {
			if (e.point && e.guest < 0) pts.push({
				room: e.room,
				p: e.point.p
			});
			for (const t of e.seats) if (t >= 0) pts.push({
				room: w.plan.rooms.findIndex((r) => r.id === w.plan.targets[t].room),
				p: w.plan.targets[t].point
			});
		}
		for (const c of candidates(w, q.tag, from, at, opts, (i) => admitted(i) && !publicCafe(i))) {
			if (c.zone < 0) {
				if (best >= 0 && c.room === best) break;
				continue;
			}
			if (best >= 0 && c.cost >= bestCost) break;
			if (pts.filter((x) => x.room === c.room && pointInPolygon(x.p, c.poly)).length + w.agendaLoad(c.room, c.poly) + n > c.cap) continue;
			const pl = freePlace(c, pts);
			if (!pl) continue;
			const ti = pl.target !== void 0 ? w.plan.targets.findIndex((t) => t.id === pl.target) : -1;
			return ti >= 0 ? {
				room: c.room,
				seats: [ti]
			} : {
				room: c.room,
				seats: [-1],
				point: pl.point
			};
		}
	}
	if (best < 0) return null;
	const free = w.plan.targets.map((t, i) => t.room === w.plan.rooms[best].id && !held.has(i) && t.fixture === void 0 ? i : -1).filter((i) => i >= 0);
	return {
		room: best,
		seats: ev.participants.map((_, k) => free[k] ?? -1)
	};
}
function roomOfActor(w, a) {
	if (a.dwell_room >= 0) return a.dwell_room;
	return Number.isNaN(a.x) ? -1 : w.router.roomOf(a.level, [a.x, a.y]);
}
//#endregion
//#region packages/sim-core/src/population/residential.ts
const ACTS = residentialActivities(LIBRARY);
/** §9 destination tag of an activity (null for a host unit or a unit door: those goals name their place). */
function destinationTag(id) {
	const a = ACTS.find((x) => x.id === id);
	return a && a.kind !== "visitor" && PROGRAMME_TAGS.includes(a.to) ? a.to : null;
}
const chainOf = (id) => ACTS.find((x) => x.id === id)?.chain;
/** FNV-1a 32-bit of a string (the "hash" of §5 residential sub-streams, A). */
function fnv1a$1(s) {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}
/** The §5 residential sub-stream of an id: xoshiro128** seeded by splitmix32 of s(seed ⊕ hash("res:" + id)). */
function residentialStream(seed, id) {
	const sm = splitmix32(splitmix32((seed ^ fnv1a$1("res:" + id)) >>> 0)());
	return new Xoshiro128(sm(), sm(), sm(), sm());
}
function poisson$1(rng, lambda) {
	if (!(lambda > 0)) return 0;
	const L = Math.exp(-lambda);
	let k = 0, p = 1;
	do {
		k++;
		p *= rng.float();
	} while (p > L && k < 1e4);
	return k - 1;
}
/** Window share of an hour profile and a sampler over it (clock hours h0..h1, uniform within the hour). */
function profileWindow(prof, h0, h1) {
	const parts = [];
	let tot = 0, win = 0;
	if (prof) {
		for (const v of prof) tot += v;
		for (let h = Math.floor(h0); h < Math.ceil(h1); h++) {
			const a = Math.max(h, h0), b = Math.min(h + 1, h1), w = (prof[(h % 24 + 24) % 24] ?? 0) * (b - a);
			if (w > 0) {
				parts.push({
					h,
					a,
					b,
					w
				});
				win += w;
			}
		}
	}
	return {
		W: tot > 0 ? win / tot : 0,
		/** Clock hour (fractional) of one draw. */
		sample(rng) {
			let u = rng.float() * win;
			for (const p of parts) {
				if (u < p.w) return p.a + u / p.w * (p.b - p.a);
				u -= p.w;
			}
			return parts[parts.length - 1].b;
		}
	};
}
/**
* Free home stretches of a resident inside the window (home intervals minus placed trips). The third value is true when the
* stretch ends at a placed trip (a hard end: a trip placed in it must end before it, A).
*/
function freeStretches(r) {
	let out = r.home.map(([s, e]) => [
		s,
		e,
		false
	]);
	for (const [b0, b1] of r.busy) out = out.flatMap(([s, e, h]) => b1 <= s || b0 >= e ? [[
		s,
		e,
		h
	]] : [...b0 > s ? [[
		s,
		b0,
		true
	]] : [], ...b1 < e ? [[
		b1,
		e,
		h
	]] : []]);
	return out.filter(([s, e]) => e > s);
}
/** Home intervals [start, end) of a legacy anchor actor in sim seconds, clipped to the window (activity goals skipped). */
function homeIntervals(a, windowLen) {
	const out = [];
	if (!a.agenda.length || a.arrive_s >= windowLen) return out;
	let start = a.arrive_s, until = Infinity;
	for (const g of a.agenda) {
		if (g.activity !== void 0) continue;
		if (g.exit) {
			out.push([start, until]);
			start = g.until_s ?? Infinity;
			until = Infinity;
			continue;
		}
		until = g.until_s ?? Infinity;
	}
	out.push([start, until]);
	return out.map(([s, e]) => [Math.max(0, s), Math.min(windowLen, e)]).filter(([s, e]) => e > s);
}
/** Split the home goal holding t: home until t, the trip goals, home again until its old end. */
function insertAt(a, t, goals) {
	let start = a.arrive_s;
	for (let i = 0; i < a.agenda.length; i++) {
		const g = a.agenda[i];
		if (g.exit) {
			start = g.until_s ?? Infinity;
			continue;
		}
		if (g.activity !== void 0) continue;
		const end = g.until_s ?? Infinity;
		if (t >= start && t < end) {
			const rest = { ...g };
			a.agenda.splice(i, 1, {
				...g,
				until_s: t
			}, ...goals, rest);
			return true;
		}
		start = end;
	}
	return false;
}
/** Insert trip goals right after the exit goal returning at `ret` (a stop on the way in). */
function insertAfterReturn(a, ret, goals) {
	const i = a.agenda.findIndex((g) => g.exit && g.until_s === ret);
	if (i < 0) return false;
	a.agenda.splice(i + 1, 0, ...goals);
	return true;
}
/**
* Departures and returns of a resident strictly inside the window (0 < t < windowLen), in agenda order, each with the agenda
* index where a stop is inserted (§9 bike: "chained to a departure or return"):
* - a first arrival at arrive_s > 0 is a return (a stop on the way in, before the first goal);
* - an `exit` goal is a departure at the end of the home goal before it (trip goals skipped; the stop goes right before the
*   `exit`) and a return at its `until_s` (the stop goes right after it);
* - the last home goal's `until_s` of an actor with `depart` is its final departure (the stop is appended).
*/
function homeTrips(a, windowLen) {
	const out = [];
	const inside = (t) => t !== void 0 && t > 0 && t < windowLen;
	if (!a.agenda.length || a.arrive_s >= windowLen) return out;
	if (inside(a.arrive_s)) out.push({
		t: a.arrive_s,
		at: 0
	});
	let homeUntil;
	a.agenda.forEach((g, i) => {
		if (g.activity !== void 0) return;
		if (g.exit) {
			if (inside(homeUntil)) out.push({
				t: homeUntil,
				at: i
			});
			if (inside(g.until_s)) out.push({
				t: g.until_s,
				at: i + 1
			});
			homeUntil = void 0;
			return;
		}
		homeUntil = g.until_s;
	});
	if (a.depart && inside(homeUntil)) out.push({
		t: homeUntil,
		at: a.agenda.length
	});
	return out;
}
/** The point 0.6 m outside a unit's entry door, on the non-unit side (§9 food courier), or null. */
function outsideDoor(plan, u, offset) {
	const units = new Set(plan.rooms.filter((r) => r.tag === "unit").map((r) => r.id));
	const d = plan.doors.find((x) => isPassable(x) && x.rooms.includes(u.id) && x.rooms.some((r) => r !== u.id && r !== "outside" && !units.has(r)));
	if (!d) return null;
	const [[x1, y1], [x2, y2]] = d.segment, L = Math.hypot(x2 - x1, y2 - y1), m = [(x1 + x2) / 2, (y1 + y2) / 2];
	const c = centroid(plan.rooms.find((r) => r.id === d.rooms.find((x) => x !== u.id)).polygon);
	const n = [-(y2 - y1) / L, (x2 - x1) / L];
	const s = (c[0] - m[0]) * n[0] + (c[1] - m[1]) * n[1] >= 0 ? 1 : -1;
	return {
		level: d.level,
		point: [m[0] + s * offset * n[0], m[1] + s * offset * n[1]]
	};
}
/**
* Residential trips, visitors and couriers (§9). Mutates the legacy actors' agendas (trip goals) and returns the new
* actors (visitors, couriers) to append after every legacy actor, plus the generation report.
*/
function generateResidential(plan, config, legacy, unitRooms, windowLen, warnings) {
	const rc = config.residential, report = { drawn: {} }, out = [];
	const startClock = config.scenario.window.start_s, h0 = startClock / 3600, h1 = (startClock + windowLen) / 3600;
	const weekend = config.scenario.day_type !== "weekday";
	const residents = /* @__PURE__ */ new Map();
	legacy.forEach((a, id) => {
		if (!a.anchor || !unitRooms.some((u) => u.id === a.anchor)) return;
		(residents.get(a.anchor) ?? residents.set(a.anchor, []).get(a.anchor)).push({
			id,
			a,
			home: homeIntervals(a, windowLen),
			busy: []
		});
	});
	const hasDest = (tag) => plan.rooms.some((r) => r.tag === tag) || programmeZones(plan, tag).length > 0;
	const street = plan.entrances.find((e) => e.kind === "street") ?? plan.entrances[0];
	const lane = plan.entrances.find((e) => e.kind === "loading") ?? street;
	const pickups = /* @__PURE__ */ new Map();
	const drop = (id, unit) => warnings.push(`W_TRIP_DROPPED {activity: ${id}, unit: ${unit}}: no resident home for the trip's span`);
	/**
	* The start in a home stretch [s, e) nearest t for a span: the stretch fits when e - s >= span (the §9 rule); the start
	* also keeps `margin` before the stretch end when the stretch allows it, so the dwell ends inside the interval after the
	* walk there (A: MARGIN_S of walking and lift time). null = the span does not fit.
	*/
	const fitIn = (s, e, t, span, margin, hard = false) => {
		if (e - s < span + (hard ? margin : 0)) return null;
		const hi = e - span - (e - s >= span + margin ? margin : 0);
		return Math.min(Math.max(t, s), hi);
	};
	/** Nearest instant (ties: the earlier) at which a resident of the unit is home with the span free; null = none. */
	const nearest = (rs, t, span, free, margin) => {
		let best = null;
		for (const r of rs) for (const [s, e, hard] of free ? freeStretches(r) : r.home.map(([a, b]) => [
			a,
			b,
			false
		])) {
			const tt = fitIn(s, e, t, span, margin, hard);
			if (tt === null) continue;
			if (!best || Math.abs(tt - t) < Math.abs(best.t - t) || Math.abs(tt - t) === Math.abs(best.t - t) && tt < best.t) best = {
				r,
				t: tt
			};
		}
		return best;
	};
	const homeFor = (rs, t, span, margin) => rs.filter((r) => freeStretches(r).some(([s, e, hard]) => fitIn(s, e, t, span, margin, hard) === t));
	const groups = [
		["activities", rc.activities],
		["visitors", rc.visitors],
		["couriers", rc.couriers]
	];
	for (const [group, recs] of groups) for (const [id, rec] of Object.entries(recs ?? {})) {
		report.drawn[id] = 0;
		const r_a = rec.per_unit_day;
		if (!(r_a > 0)) continue;
		const tag = destinationTag(id);
		if (tag && !hasDest(tag)) {
			warnings.push(`W_NO_DESTINATION {activity: ${id}}: the plan has no ${tag} space`);
			continue;
		}
		const rng = residentialStream(config.run.seed, id);
		const prof = rec.profile ? profileWindow(weekend ? rec.profile.weekend : rec.profile.weekday, h0, h1) : null;
		const W = prof ? prof.W : Math.max(0, Math.min(1, (h1 - h0) / 24));
		const dwell = rec.dwell_s;
		const laundry = id === "laundry";
		const washer = Number(rec.washer_s ?? 0), dryer = Number(rec.dryer_s ?? 0), lead = Number(rec.lead_s ?? 0), visits = Number(rec.visits ?? 1);
		const span = laundry ? visits * dwell + washer + dryer : dwell;
		for (const u of unitRooms) {
			const rs = residents.get(u.id) ?? [];
			const K = poisson$1(rng, r_a * W);
			report.drawn[id] += K;
			for (let k = 0; k < K; k++) {
				if (group === "activities" && chainOf(id) === "departure-or-return") {
					const evs = [];
					for (const r of rs) for (const e of homeTrips(r.a, windowLen)) evs.push({
						r,
						...e
					});
					if (!evs.length) {
						warnings.push(`W_TRIP_DROPPED {activity: ${id}, unit: ${u.id}}: no departure or return of the unit's residents inside the window`);
						continue;
					}
					const e = evs[Math.floor(rng.float() * evs.length)];
					e.r.a.agenda.splice(e.at, 0, {
						activity: id,
						dwell_s: dwell
					});
					e.r.busy.push([e.t, e.t + dwell]);
					continue;
				}
				const t0 = (prof ? prof.sample(rng) : h0) * 3600 - startClock;
				if (group === "couriers") {
					if (id === "food-courier") {
						const at = outsideDoor(plan, u, Number(rec.door_offset_m ?? .6));
						if (!at) {
							drop(id, u.id);
							continue;
						}
						out.push({
							role: "visitor",
							population: id,
							activity: id,
							arrive_s: t0,
							entrance: street.id,
							access: "public",
							depart: true,
							impaired: false,
							agenda: [{
								level: at.level,
								point: at.point,
								dwell_s: dwell,
								posture: "standing",
								activity: id
							}]
						});
					} else out.push({
						role: "visitor",
						population: id,
						activity: id,
						arrive_s: t0,
						entrance: lane.id,
						access: "public",
						depart: true,
						impaired: false,
						agenda: [{
							activity: id,
							dwell_s: dwell,
							posture: "standing"
						}]
					});
					continue;
				}
				if (group === "visitors") {
					const host = rs.some((r) => r.home.some(([s, e]) => fitIn(s, e, t0, span, 300) === t0)) ? { t: t0 } : nearest(rs, t0, span, false, 300);
					if (!host) {
						drop(id, u.id);
						continue;
					}
					const tgt = plan.targets.find((t) => t.room === u.id);
					const place = tgt ? { target: tgt.id } : {
						level: u.level,
						point: centroid(u.polygon)
					};
					out.push({
						role: "visitor",
						population: id,
						activity: id,
						arrive_s: host.t,
						entrance: street.id,
						access: "public",
						depart: true,
						impaired: false,
						invited: [u.id],
						agenda: [{
							...place,
							dwell_s: dwell,
							posture: "sitting",
							activity: id
						}]
					});
					continue;
				}
				const margin = 300 + (laundry ? lead : 0);
				let who = homeFor(rs, t0, span, margin), t = t0, r;
				if (who.length) r = who[Math.floor(rng.float() * who.length)];
				else if (chainOf(id) === "next-return") {
					let best = null;
					for (const x of rs) for (const g of x.a.agenda) if (g.exit && g.until_s !== void 0 && g.until_s > t0 && g.until_s < windowLen && (!best || g.until_s < best.t)) best = {
						r: x,
						t: g.until_s
					};
					if (best && !best.r.busy.some(([b0, b1]) => best.t < b1 && best.t + span > b0) && insertAfterReturn(best.r.a, best.t, [{
						activity: id,
						dwell_s: dwell
					}])) {
						best.r.busy.push([best.t, best.t + span]);
						(pickups.get(best.r.id) ?? pickups.set(best.r.id, []).get(best.r.id)).push(best.t);
						continue;
					}
				}
				if (!r) {
					const n = nearest(rs, t0, span, true, margin);
					if (n) {
						r = n.r;
						t = n.t;
					}
				}
				if (!r) {
					drop(id, u.id);
					continue;
				}
				if (id === "mail-check" && (pickups.get(r.id) ?? []).some((p) => Math.abs(p - t) <= Number(rec.merge_s ?? 3600))) continue;
				const goals = laundry ? laundryGoals(r.a, t, dwell, washer, dryer, lead, visits, id) : [{
					activity: id,
					dwell_s: dwell
				}];
				if (!insertSession(r.a, t, goals)) {
					drop(id, u.id);
					continue;
				}
				r.busy.push([t, t + span + (laundry ? lead : 0)]);
				if (id === "parcel-pickup") (pickups.get(r.id) ?? pickups.set(r.id, []).get(r.id)).push(t);
			}
		}
	}
	return {
		actors: out,
		report
	};
}
/**
* Laundry session (§9 return trip): load at s1 → home → move at s2 = s1 + dwell + washer → home → collect at s3 = s2 + dwell
* + dryer → home. Each visit is scheduled (`at_s`); the resident leaves home `lead_s` before it (A) and an early arrival
* waits at the machines. Returned as the visits with the home goals between them (inserted after the home goal ending at t).
*/
function laundryGoals(a, t, dwell, washer, dryer, lead, visits, id) {
	const home = a.agenda.find((g) => g.target !== void 0 && !g.exit && g.activity === void 0);
	const gaps = [washer, dryer];
	const out = [];
	let at = t + lead;
	for (let v = 0; v < visits; v++) {
		out.push({
			activity: id,
			dwell_s: dwell,
			at_s: at
		});
		if (v + 1 < visits) {
			const next = at + dwell + (gaps[v] ?? 0);
			out.push({
				...home ? { target: home.target } : {},
				until_s: next - lead
			});
			at = next;
		}
	}
	return out;
}
/** Insert a resident trip (one goal or a laundry session) into the home goal holding t. */
function insertSession(a, t, goals) {
	return insertAt(a, t, goals);
}
//#endregion
//#region packages/sim-core/src/events/types.ts
/** Event kinds; the index is the keyframe code. */
const EVENT_KINDS = [
	"meeting",
	"wc",
	"cafe-kitchen",
	"print-aux",
	"chat",
	"amenity",
	"parcel-room",
	"reception",
	"custom",
	"lunch",
	"visit"
];
/**
* Skeleton (planned) events always win over spontaneous ones (§9 conflict rule). Lunch is an intermediate activity (§9), so
* a skeleton event drops or interrupts it; it ranks above a trip so a wc / café trip running at lunch time is cut (A).
* A host's visitor collection (`visit`) is skeleton.
*/
const PRIORITY = {
	spontaneous: 1,
	lunch: 1.5,
	skeleton: 2
};
const CHAT_DURATION_S = 60;
const EVENT_STATES = [
	"pending",
	"gathering",
	"running",
	"done",
	"dropped"
];
var V2NotBuilt = class extends Error {
	code = "E_V2_NOT_BUILT";
	constructor() {
		super("E_V2_NOT_BUILT: event_manager \"v2\" is scheduled after Phase 7 (spec §9, §14)");
	}
};
//#endregion
//#region packages/sim-core/src/events/manager.ts
const TRIP_TAGS = [
	"wc",
	"cafe-kitchen",
	"print-aux",
	"amenity",
	"parcel-room"
];
const PRESENCE_S_PER_DAY = 28800;
const MIN_PARTICIPANTS = {
	meeting: 2,
	chat: 2
};
/** Out of the building for good (departed or removed), as opposed to not yet arrived or temporarily out. */
const hasLeft = (a) => a.state === STATE.inactive && a.arrive_step === Infinity;
const isLive = (e) => e.state === "pending" || e.state === "gathering" || e.state === "running";
/** §9.1 C5 (A): a fixture line forms back from the point this far inside the threshold the route enters by. */
const LINE_HEAD_INSET_M = .6;
var EventManager = class {
	events = /* @__PURE__ */ new Map();
	/** Pending / gathering / running events in creation order: the per-step scan skips finished ones (audit item 6). */
	live = [];
	nextId = 0;
	dropped = 0;
	w;
	actors;
	rng;
	anchorRoom;
	/** §11.8 W12: 1 = W5 public staff (wc timer only). Plan-derived, not keyframed. */
	wcOnly;
	trips;
	/** Per actor × trip tag: step the next trip is due (−1 = not drawn yet) and trips taken so far (keyframed). */
	due;
	taken;
	/** Generated visitors with a host (§9 visitor wait). */
	visitors;
	/** Participants of each planned event as planned (index = event id; §9.1 C3 drop record). */
	plannedParticipants;
	/** §9.1 C5: fixture-group service index per fixture target index, and the group service indices per room (plan-derived). */
	groupOfTarget = /* @__PURE__ */ new Map();
	roomGroups = /* @__PURE__ */ new Map();
	constructor(w, actors, rng, planned) {
		this.w = w;
		this.actors = actors;
		this.rng = rng;
		this.anchorRoom = Int32Array.from(actors, (a) => {
			const i = a.script.anchor ? w.plan.rooms.findIndex((r) => r.id === a.script.anchor) : -1;
			return i >= 0 && w.plan.rooms[i].tag === "unit" ? -1 : i;
		});
		this.wcOnly = Uint8Array.from(actors, (a) => {
			const i = this.anchorRoom[a.id];
			return a.script.role === "staff" && i >= 0 && isPublicRoom(w.plan.rooms[i]) ? 1 : 0;
		});
		const im = w.config.parameters.intermediate, per = im.per_day;
		this.trips = Object.keys(per).filter((tag) => (per[tag] ?? 0) > 0 && TRIP_TAGS.includes(tag) && w.plan.rooms.some((r) => r.tag === tag)).map((tag) => {
			const pd = per[tag], mean_s = PRESENCE_S_PER_DAY / pd, cafe = tag === "cafe-kitchen";
			const first_s = cafe && pd > 1 ? Math.min(im.cafe_urge.first_mean_s, mean_s) : mean_s;
			const next_s = cafe && pd > 1 ? (PRESENCE_S_PER_DAY - first_s) / (pd - 1) : mean_s;
			return {
				tag,
				mean_s,
				gap_s: Math.min(im.min_gap_s[tag] ?? 0, mean_s),
				cafe,
				first_s,
				next_s,
				shape: Math.max(1, Math.round(im.cafe_urge.gamma_shape))
			};
		});
		this.due = new Float64Array(actors.length * this.trips.length).fill(-1);
		this.taken = new Float64Array(actors.length * this.trips.length);
		this.visitors = actors.filter((a) => a.script.host !== void 0 && a.script.agenda.some((g) => g.collect)).map((a) => a.id);
		const svc = w.mv.svc;
		svc.groups.forEach((g, k) => {
			const si = svc.points.length + k;
			for (const t of g.fixtures) this.groupOfTarget.set(t, si);
			(this.roomGroups.get(g.room) ?? this.roomGroups.set(g.room, []).get(g.room)).push(si);
		});
		this.plannedParticipants = planned.map((p) => [...p.participants]);
		for (const p of planned) this.add(p.kind, p.participants, stepsOf(p.t_start_s, w.dt), p.duration_s, p.space ?? null, p.priority ?? PRIORITY.skeleton);
	}
	add(kind, participants, t_start_step, duration_s, space, priority) {
		for (const id of participants) if (!this.actors[id]) throw new RangeError(`event participant ${id} is not an actor`);
		const nearest_to = space?.nearest_to !== void 0 ? this.w.plan.rooms.findIndex((r) => r.id === space.nearest_to) : -1;
		if (space?.nearest_to !== void 0 && nearest_to < 0) throw new RangeError(`event space.nearest_to ${space.nearest_to} not in plan`);
		if (space?.target !== void 0 && !this.w.plan.targets.some((t) => t.id === space.target)) throw new RangeError(`event space.target ${space.target} not in plan`);
		const ev = {
			id: this.nextId++,
			kind,
			priority,
			participants: [...participants],
			seats: participants.map(() => -1),
			space,
			room: -1,
			nearest_to,
			state: "pending",
			t_start_step,
			duration_steps: stepsOf(duration_s, this.w.dt),
			t0_step: -1,
			t_end_step: -1,
			guest: -1,
			point: null
		};
		this.events.set(ev.id, ev);
		this.live.push(ev);
		return ev;
	}
	/** Rule-triggered event queued at step `step`: fires at step + 1, t0 = (n + 1) × dt (§9). */
	spawn(req, step) {
		const dur = req.duration_s ?? (req.kind === "wc" && req.participants.length === 1 ? this.stallS(this.actors[req.participants[0]]) : req.kind === "chat" ? 60 : this.w.config.parameters.dwell_per_visit[req.kind] ?? 60);
		return this.add(req.kind, req.participants, step + 1, dur, req.space ?? null, req.priority ?? PRIORITY.spontaneous).id;
	}
	/** Goal for a held actor: the meeting point of a visit, its seat (or the room centroid) in the claimed room; null for in-place events. */
	goalFor(a) {
		const ev = this.events.get(a.event);
		if (!ev || ev.room < 0) return null;
		const seat = ev.seats[ev.participants.indexOf(a.id)] ?? -1;
		const si = seat >= 0 ? this.groupOfTarget.get(seat) : void 0;
		if (si !== void 0) {
			const svc = this.w.mv.svc, g = svc.groupOf(si);
			if (a.q_kind === Q.served) {
				const k = svc.servers[si].indexOf(a.id);
				if (k >= 0) return placeGoal(this.w, g.fixtures[k], ev.room, g.kind === "wc" ? "sitting" : "standing");
			}
			const t = this.w.plan.targets[seat], head = ev.point ?? {
				level: levelIndex(this.w.plan, t.level),
				p: t.point
			};
			return {
				place: {
					level: head.level,
					p: head.p
				},
				room: ev.room,
				target: seat,
				posture: "standing",
				dwell_steps: Infinity,
				depart: false
			};
		}
		if (ev.point) return {
			place: {
				level: ev.point.level,
				p: ev.point.p
			},
			room: ev.room,
			target: -1,
			posture: ev.guest < 0 && ev.space && TAG_DEFAULTS[ev.space.tag]?.target === "seat" ? "sitting" : "standing",
			dwell_steps: Infinity,
			depart: false
		};
		return placeGoal(this.w, ev.seats[ev.participants.indexOf(a.id)] ?? -1, ev.room);
	}
	/** Phase 1 of step n: intermediate-trip rule, visitor collection, then every event due. */
	step(n) {
		if (this.trips.length) for (const a of this.actors) this.tripRule(a, n);
		for (const v of this.visitors) this.collectRule(this.actors[v], n);
		for (const ev of this.live) {
			if (ev.state === "pending" && ev.t_start_step <= n) this.fire(ev, n);
			if (ev.state === "gathering") {
				this.fixtureRule(ev, n);
				this.gather(ev, n);
			}
			if (ev.state === "running" && n >= ev.t_end_step) this.finish(ev, n, false);
		}
		this.live = this.live.filter(isLive);
	}
	/** Trip gap [s]: wc / print-aux constant rate with the §2.1 minimum gap; cafe-kitchen by the urge (Gamma gaps). */
	gap(t, first) {
		const exp = (mean) => -Math.log(1 - this.rng.float()) * mean;
		if (t.cafe) {
			const mean = first ? t.first_s : t.next_s;
			let s = 0;
			for (let j = 0; j < t.shape; j++) s += exp(mean / t.shape);
			return s;
		}
		return first ? exp(t.mean_s) : t.gap_s + exp(t.mean_s - t.gap_s);
	}
	/**
	* §9 trip rule: an anchored actor dwelling at its desk (its anchor room or another office anchor room — a touchdown), held by
	* no event, takes a trip of each configured tag when that tag's timer is due. Timers run from the first such moment of the
	* day and restart at every trip, so the time since the last visit drives the next one; a trip due while the actor is
	* away, in a meeting or at lunch starts once it is back at the desk (suppression, §2.1 `cafe_urge`).
	*/
	tripRule(a, n) {
		const anchor = this.anchorRoom[a.id];
		if (anchor < 0 || a.script.trips === false || a.event >= 0 || !isDwelling(a.state) || a.dwell_room < 0 || a.next_trip_step >= n) return;
		if (a.dwell_room !== anchor && !isOfficeAnchor(this.w.plan.rooms[a.dwell_room])) return;
		const K = this.trips.length;
		for (let k = 0; k < K; k++) {
			const i = a.id * K + k, t = this.trips[k];
			if (this.wcOnly[a.id] && t.tag !== "wc") continue;
			if (this.due[i] < 0) {
				this.due[i] = n + stepsOf(this.gap(t, this.taken[i] === 0), this.w.dt);
				continue;
			}
			if (n < this.due[i]) continue;
			this.taken[i]++;
			this.due[i] = n + stepsOf(this.gap(t, false), this.w.dt);
			this.spawn({
				kind: t.tag,
				participants: [a.id],
				space: {
					tag: t.tag,
					nearest_to: this.w.plan.rooms[a.dwell_room].id
				}
			}, n);
			a.next_trip_step = n + 1;
			return;
		}
	}
	/**
	* §9 visitor wait: once a visitor dwells at its wait goal, its host's collection (`visit`, skeleton) is queued to leave so
	* that it arrives at the end of the drawn wait (host walk = room-graph cost from where the host is now, §7); a longer walk
	* stretches the wait.
	*/
	collectRule(a, n) {
		const g = a.script.agenda[a.goal_i];
		if (!g?.collect || a.event >= 0 || !isDwelling(a.state) || a.dwell_left !== Infinity) return;
		for (const e of this.live) if (e.kind === "visit" && e.guest === a.id) return;
		const host = this.actors[a.script.host], from = roomOfActor(this.w, host);
		const walk = from < 0 || a.dwell_room < 0 ? 0 : this.w.router.graphCost(from, a.dwell_room, routeOpts(this.w, host));
		const leave = Math.max(n + 1, a.dwell_t0 + stepsOf(g.dwell_s ?? 0, this.w.dt) - stepsOf(Number.isFinite(walk) ? walk : 0, this.w.dt));
		const ev = this.add("visit", [host.id], leave, 0, null, PRIORITY.skeleton);
		ev.guest = a.id;
		ev.room = a.dwell_room;
		ev.point = {
			level: a.level,
			p: [a.x, a.y]
		};
	}
	fire(ev, n) {
		const w = this.w;
		const keep = [];
		for (const id of ev.participants) {
			const a = this.actors[id];
			if (hasLeft(a)) {
				w.warnings.push(`W_EVENT_PARTICIPANT_ABSENT event ${ev.id} (${ev.kind}) actor ${id} at t=${timeAt(n, w.dt)}`);
				continue;
			}
			if (ev.kind === "visit" && a.state === STATE.inactive) continue;
			if (a.event >= 0) {
				const other = this.events.get(a.event);
				if (other.state === "gathering" && ev.priority > other.priority && other.kind === "wc" && other.seats[0] >= 0 && this.groupOfTarget.has(other.seats[0])) this.gather(other, n);
				if (ev.priority > other.priority) {
					if (other.state === "running") this.finish(other, n, true);
					else this.drop(other, n, `pre-empted by event ${ev.id} (${ev.kind}) before it started`);
				} else if (ev.priority < other.priority || ev.priority === PRIORITY.spontaneous) {
					this.drop(ev, n, `actor ${id} busy with event ${other.id} (${other.kind})`);
					return;
				} else continue;
			}
			keep.push(id);
		}
		ev.seats = keep.map((id) => ev.seats[ev.participants.indexOf(id)]);
		ev.participants = keep;
		if (keep.length < (MIN_PARTICIPANTS[ev.kind] ?? 1)) {
			this.drop(ev, n, `${keep.length} participant(s) left`);
			return;
		}
		if (ev.kind === "visit") {
			ev.state = "gathering";
			claimActor(w, this.actors[keep[0]], ev.id, n);
			this.gather(ev, n);
		} else if (ev.space) {
			let s = ev.space.target !== void 0 ? this.fixedSeat(ev.space.target, keep.length) : ev.kind === "wc" && ev.space.tag === "wc" && keep.length === 1 ? this.resolveWc(ev) : resolveSpace(w, this.actors, this.live, ev);
			if (!s && ev.kind === "lunch") {
				const a = this.actors[keep[0]], t = a.script.agenda[a.goal_i]?.target;
				if (t !== void 0) s = this.fixedSeat(t, keep.length);
			}
			if (!s) {
				this.drop(ev, n, `no free ${ev.space.tag} reachable (W_EVENT_NO_SPACE)`);
				return;
			}
			ev.room = s.room;
			ev.seats = s.seats;
			ev.state = "gathering";
			if (s.point) ev.point = {
				level: levelIndex(w.plan, w.plan.rooms[s.room].level),
				p: s.point
			};
			this.fixtureChoice(ev);
			for (const id of keep) claimActor(w, this.actors[id], ev.id, n);
			this.gather(ev, n);
		} else {
			for (const id of keep) {
				const a = this.actors[id];
				a.event = ev.id;
				a.next_trip_step = -1;
			}
			ev.room = roomOfActor(w, this.actors[keep[0]]);
			ev.t0_step = n;
			ev.t_end_step = n + ev.duration_steps;
			ev.state = "running";
		}
	}
	fixedSeat(target, n) {
		const ti = this.w.plan.targets.findIndex((t) => t.id === target);
		return {
			room: this.w.plan.rooms.findIndex((r) => r.id === this.w.plan.targets[ti].room),
			seats: new Array(n).fill(ti)
		};
	}
	/** Use time of a stall for the actor's washroom use (§9.1 C5): dwell_per_visit.wc, × women_factor for women's use. */
	stallS(a) {
		const base = this.w.config.parameters.dwell_per_visit.wc ?? 60;
		return a.wc_use === "women" ? base * wcParams(this.w.config).women_factor : base;
	}
	/**
	* §9.1 C5 WC room choice: the nearest feasible wc room whose wcUse is the actor's use or "all" and that offers it a fixture
	* it may use (women: stalls; men: stalls or urinals); a room without stated stalls / urinals needs a free place (and keeps
	* its 62.1 ceiling). With no such room reachable: the nearest WC of any use, W_WC_USE_FALLBACK once per actor (A: "reachable"
	* = admitted with a finite graph cost; a reachable room that is only full drops the trip as built).
	*/
	resolveWc(ev) {
		const w = this.w, a = this.actors[ev.participants[0]], use = a.wc_use, svc = w.mv.svc;
		const offers = (i) => {
			const k = (this.roomGroups.get(i) ?? []).map((si) => svc.groupOf(si).kind).filter((x) => x === "wc" || x === "urinal");
			return !k.length || k.includes("wc") || use === "men" && k.includes("urinal");
		};
		const placeOk = (i) => hasWcFixtures(w.plan, w.plan.rooms[i]) || this.freeWcPlace(i) !== null;
		const own = (i) => {
			const u = wcUse(w.plan.rooms[i]);
			return u === "all" || u === use;
		};
		let s = resolveSpace(w, this.actors, this.live, ev, (i) => own(i) && offers(i) && placeOk(i));
		if (!s && !this.wcReachable(ev, a, (i) => own(i) && offers(i))) {
			s = resolveSpace(w, this.actors, this.live, ev, (i) => offers(i) && placeOk(i));
			const tag = `W_WC_USE_FALLBACK actor ${a.id}:`;
			if (s && !w.warnings.some((x) => x.startsWith(tag))) w.warnings.push(`${tag} no reachable WC for ${use}'s use; the nearest WC of any use`);
		}
		if (s && !hasWcFixtures(w.plan, w.plan.rooms[s.room])) {
			const p = this.freeWcPlace(s.room);
			s = {
				room: s.room,
				seats: [-1],
				...p ? { point: p } : {}
			};
		}
		return s;
	}
	wcReachable(ev, a, ok) {
		const w = this.w, from = ev.nearest_to >= 0 ? ev.nearest_to : roomOfActor(w, a), mask = 1 << a.access | a.groups, opts = routeOpts(w, a);
		return w.plan.rooms.some((r, i) => r.tag === "wc" && ok(i) && (w.router.roomMask(i) & mask) !== 0 && (from < 0 || Number.isFinite(w.router.graphCost(from, i, opts))));
	}
	/** The first place (placesOf, §1.2) of a WC room without fixtures that no live event holds (§9.1 C5), else null. */
	freeWcPlace(i) {
		const taken = [];
		for (const e of this.live) if ((e.state === "gathering" || e.state === "running") && e.room === i && e.point && e.guest < 0) taken.push(e.point.p);
		const p = placesOf(this.w.plan, {
			kind: "room",
			id: this.w.plan.rooms[i].id
		}).find((q) => !taken.some((t) => t[0] === q.point[0] && t[1] === q.point[1]));
		return p ? [p.point[0], p.point[1]] : null;
	}
	/**
	* §9.1 C5 fixture group of a one-person event in a room with groups, set at fire: a wc visit takes the stall group (a
	* men's-use actor takes the urinal group with p = wc.urinal_share when both exist, one `events` draw); a café trip with a
	* drink fixture queues for it; a café luncher heats with p = kitchen.heat_share when the café has a microwave (one draw).
	* The event's seat becomes the group's first fixture and ev.point the line head.
	*/
	fixtureChoice(ev) {
		if (ev.participants.length !== 1 || ev.room < 0) return;
		const gs = this.roomGroups.get(ev.room);
		if (!gs) return;
		const svc = this.w.mv.svc, a = this.actors[ev.participants[0]], dt = this.w.dt;
		const of = (k) => gs.find((si) => svc.groupOf(si).kind === k) ?? -1;
		let si = -1;
		if (ev.kind === "wc") {
			const stall = of("wc"), urinal = of("urinal"), wc = wcParams(this.w.config);
			if (a.wc_use === "women") si = stall;
			else if (stall >= 0 && urinal >= 0) si = this.rng.float() < wc.urinal_share ? urinal : stall;
			else si = stall >= 0 ? stall : urinal;
			if (si >= 0 && si === urinal && ev.duration_steps === stepsOf(this.stallS(a), dt)) ev.duration_steps = stepsOf(wc.urinal_s, dt);
		} else if (ev.kind === "cafe-kitchen") si = of("drink");
		else if (ev.kind === "lunch" && ev.space?.target === void 0) {
			const mw = of("microwave");
			if (mw >= 0 && this.rng.float() < kitchenParams(this.w.config).heat_share) si = mw;
		}
		if (si < 0) return;
		const g = svc.groupOf(si);
		ev.seats[0] = g.fixtures[0];
		ev.point = this.lineHead(a, ev.room, g.fixtures[0]);
	}
	/** The line head (§9.1 C5, A): LINE_HEAD_INSET_M inside the threshold the actor's route into the room enters by. */
	lineHead(a, ri, ti) {
		const w = this.w, room = w.plan.rooms[ri], level = levelIndex(w.plan, room.level), t = w.plan.targets[ti];
		const doors = w.plan.doors.map((d, i) => [d, i]).filter(([d]) => d.level === room.level && d.rooms.includes(room.id) && isPassable(d));
		let pick = doors[0];
		if (doors.length > 1 && !Number.isNaN(a.x)) {
			const route = w.router.route({
				level: a.level,
				p: [a.x, a.y]
			}, {
				level,
				p: t.point
			}, routeOpts(w, a, ri));
			let last = -1;
			for (const leg of route?.legs ?? []) if (leg.kind === "walk" && leg.level === level) {
				for (const [di] of w.mv.doors.crossed(level, leg.polyline)) if (doors.some(([, i]) => i === di)) last = di;
			}
			if (last >= 0) pick = doors.find(([, i]) => i === last);
		}
		if (!pick) return {
			level,
			p: [t.point[0], t.point[1]]
		};
		const d = pick[0], m = doorMid(d), dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], L = Math.hypot(dx, dy) || 1;
		const at = (s) => [m[0] - s * LINE_HEAD_INSET_M * dy / L, m[1] + s * LINE_HEAD_INSET_M * dx / L];
		return {
			level,
			p: pointInPolygon(at(1), room.polygon) ? at(1) : at(-1)
		};
	}
	/**
	* §9.1 C5: a drink or heating use ends after kitchen.drink_s / heat_s at the fixture (a constant; nothing drawn); the actor
	* then goes to a free café place (as built) for the rest of its visit (a drink trip: its 166 s less the drink time) or its lunch.
	*/
	fixtureRule(ev, n) {
		if (ev.kind === "wc" || ev.participants.length !== 1) return;
		const seat = ev.seats[0], si = seat >= 0 ? this.groupOfTarget.get(seat) : void 0;
		if (si === void 0) return;
		const a = this.actors[ev.participants[0]];
		if (a.event !== ev.id || a.q_kind !== Q.served || !isDwelling(a.state) || this.groupOfTarget.get(a.dwell_target) !== si) return;
		const k = kitchenParams(this.w.config), use = stepsOf(this.w.mv.svc.groupOf(si).kind === "drink" ? k.drink_s : k.heat_s, this.w.dt);
		if (n - a.dwell_t0 < use) return;
		endDwell(this.w, a, n);
		const held = seatClaims(this.live);
		ev.seats[0] = this.w.plan.targets.findIndex((t, i) => t.room === this.w.plan.rooms[ev.room].id && t.fixture === void 0 && !held.has(i));
		ev.point = null;
		if (ev.kind === "cafe-kitchen") ev.duration_steps = Math.max(0, ev.duration_steps - use);
	}
	/** A space event starts when every participant dwells at it; t0 = the last arrival (§13 P3). */
	gather(ev, n) {
		const w = this.w;
		if (ev.kind !== "wc" && ev.seats[0] >= 0 && this.groupOfTarget.has(ev.seats[0])) return;
		const present = ev.participants.filter((id) => !hasLeft(this.actors[id]));
		if (present.length < ev.participants.length) {
			for (const id of ev.participants) if (!present.includes(id)) w.warnings.push(`W_EVENT_PARTICIPANT_LEFT event ${ev.id} (${ev.kind}) actor ${id} at t=${timeAt(n, w.dt)}`);
			ev.seats = present.map((id) => ev.seats[ev.participants.indexOf(id)]);
			ev.participants = present;
			if (present.length < (MIN_PARTICIPANTS[ev.kind] ?? 1)) {
				this.drop(ev, n, "participants left the building");
				return;
			}
		}
		const parts = ev.participants.map((id) => this.actors[id]);
		if (!parts.every((a) => a.event === ev.id && isDwelling(a.state))) return;
		ev.t0_step = Math.max(...parts.map((a) => a.dwell_t0));
		ev.t_end_step = ev.t0_step + ev.duration_steps;
		ev.state = "running";
	}
	finish(ev, n, interrupted) {
		const w = this.w;
		w.events.push({
			kind: "event",
			event_id: `${ev.kind}-${ev.id}`,
			event_kind: ev.kind,
			participants: ev.guest >= 0 ? [...ev.participants, ev.guest] : [...ev.participants],
			t0: timeAt(ev.t0_step, w.dt),
			t1: timeAt(n, w.dt),
			space: w.plan.rooms[ev.room]?.id ?? "",
			...interrupted ? { interrupted: true } : {}
		});
		for (const id of ev.participants) {
			const a = this.actors[id];
			if (a.event !== ev.id) continue;
			if (ev.space || ev.kind === "visit") releaseActor(w, a, n);
			else a.event = -1;
		}
		if (ev.guest >= 0 && !interrupted) {
			const g = this.actors[ev.guest];
			if (this.waiting(g)) {
				endDwell(w, g, n);
				g.goal_i++;
			}
		} else if (ev.guest >= 0) this.unwait(ev, n);
		ev.state = "done";
	}
	drop(ev, n, why) {
		for (const id of ev.participants) {
			const a = this.actors[id];
			if (a.event === ev.id) releaseActor(this.w, a, n);
		}
		ev.state = "dropped";
		this.dropped++;
		this.w.warnings.push(`W_EVENT_DROPPED event ${ev.id} (${ev.kind}) at t=${timeAt(n, this.w.dt)}: ${why}`);
		if (ev.kind === "meeting") {
			const t = timeAt(n, this.w.dt);
			this.w.events.push({
				kind: "event",
				event_id: `${ev.kind}-${ev.id}`,
				event_kind: ev.kind,
				participants: [...this.plannedParticipants[ev.id] ?? ev.participants],
				t0: t,
				t1: t,
				space: "",
				dropped: why.includes("W_EVENT_NO_SPACE") ? "no_space" : "too_few"
			});
		}
		if (ev.guest >= 0) this.unwait(ev, n);
	}
	waiting(g) {
		return isDwelling(g.state) && g.event < 0 && !!g.script.agenda[g.goal_i]?.collect && g.dwell_left === Infinity;
	}
	/** The host cannot come (A): the visitor waits out its drawn wait, then walks to the host's desk alone. */
	unwait(ev, n) {
		const g = this.actors[ev.guest];
		if (!this.waiting(g)) return;
		this.w.warnings.push(`W_HOST_UNAVAILABLE visitor ${g.id} host ${g.script.host} at t=${timeAt(n, this.w.dt)}: the visitor goes alone`);
		g.dwell_left = Math.max(1, g.dwell_t0 + stepsOf(g.script.agenda[g.goal_i].dwell_s ?? 0, this.w.dt) - n);
	}
	/** Keyframe payload: live events (done / dropped ones are already in the event log), then the trip timers. */
	serialize() {
		const out = [this.nextId, this.dropped];
		const live = this.live.filter(isLive);
		out.push(live.length);
		const targetIndex = (id) => id === void 0 ? -1 : this.w.plan.targets.findIndex((t) => t.id === id);
		for (const e of live) out.push(e.id, EVENT_KINDS.indexOf(e.kind), e.priority, EVENT_STATES.indexOf(e.state), e.room, e.nearest_to, e.t_start_step, e.duration_steps, e.t0_step, e.t_end_step, e.space ? PROGRAMME_TAGS.indexOf(e.space.tag) : -1, e.space?.capacity ?? -1, targetIndex(e.space?.target), e.guest, e.point ? e.point.level : -1, e.point ? e.point.p[0] : 0, e.point ? e.point.p[1] : 0, e.participants.length, ...e.participants, ...e.seats);
		out.push(...this.due, ...this.taken);
		return out;
	}
	restore(v, o = 0) {
		this.nextId = v[o++];
		this.dropped = v[o++];
		const count = v[o++];
		this.events.clear();
		for (let k = 0; k < count; k++) {
			const id = v[o++], kind = EVENT_KINDS[v[o++]], priority = v[o++], state = EVENT_STATES[v[o++]], room = v[o++], nearest_to = v[o++];
			const t_start_step = v[o++], duration_steps = v[o++], t0_step = v[o++], t_end_step = v[o++];
			const tagI = v[o++], cap = v[o++], ti = v[o++], guest = v[o++], pl = v[o++], px = v[o++], py = v[o++], n = v[o++];
			const participants = Array.from({ length: n }, () => v[o++]), seats = Array.from({ length: n }, () => v[o++]);
			const space = tagI < 0 ? null : {
				tag: PROGRAMME_TAGS[tagI],
				...cap >= 0 ? { capacity: cap } : {},
				...nearest_to >= 0 ? { nearest_to: this.w.plan.rooms[nearest_to].id } : {},
				...ti >= 0 ? { target: this.w.plan.targets[ti].id } : {}
			};
			const point = pl >= 0 ? {
				level: pl,
				p: [px, py]
			} : null;
			this.events.set(id, {
				id,
				kind,
				priority,
				participants,
				seats,
				space,
				room,
				nearest_to,
				state,
				t_start_step,
				duration_steps,
				t0_step,
				t_end_step,
				guest,
				point
			});
		}
		this.live = [...this.events.values()];
		for (let i = 0; i < this.due.length; i++) this.due[i] = v[o++];
		for (let i = 0; i < this.taken.length; i++) this.taken[i] = v[o++];
	}
};
//#endregion
//#region packages/sim-core/src/events/scheduler.ts
function createScheduler() {
	throw new V2NotBuilt();
}
//#endregion
//#region packages/sim-core/src/population/deskScore.ts
const CELL_M = .5;
const GAP_M = 1;
/**
* Distance from a point to the exterior plate boundary of a level (A). The plate is the union of the level's room polygons
* with gaps of up to 2 × GAP_M closed; "outside" is what is reachable from beyond the plan's bounding box without crossing
* the plate. Room edges facing an enclosed gap (an undrawn corridor, a digitising gap between offices) are not exterior;
* on ARCH540 about 400 m of room edges are not shared with another room but face such gaps. Distances are to the outer
* cells' centres, a constant offset of ≈ GAP_M that the normalisation removes.
*/
function exteriorDistance(rooms) {
	if (!rooms.length) return () => Infinity;
	const pts = rooms.flatMap((r) => r.polygon);
	const pad = 2;
	const x0 = Math.min(...pts.map((p) => p[0])) - pad, y0 = Math.min(...pts.map((p) => p[1])) - pad;
	const nx = Math.ceil((Math.max(...pts.map((p) => p[0])) + pad - x0) / CELL_M) + 1;
	const ny = Math.ceil((Math.max(...pts.map((p) => p[1])) + pad - y0) / CELL_M) + 1;
	const at = (i, j) => [x0 + (i + .5) * CELL_M, y0 + (j + .5) * CELL_M];
	const inside = new Uint8Array(nx * ny);
	for (const r of rooms) {
		const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
		const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / CELL_M)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) - x0) / CELL_M));
		const j0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / CELL_M)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) - y0) / CELL_M));
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!inside[j * nx + i] && pointInPolygon(at(i, j), r.polygon)) inside[j * nx + i] = 1;
	}
	const k = Math.round(GAP_M / CELL_M);
	const solid = new Uint8Array(nx * ny);
	for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
		if (!inside[j * nx + i]) continue;
		for (let dj = -2; dj <= k; dj++) for (let di = -2; di <= k; di++) {
			const a = i + di, b = j + dj;
			if (a >= 0 && b >= 0 && a < nx && b < ny && di * di + dj * dj <= 4) solid[b * nx + a] = 1;
		}
	}
	const out = new Uint8Array(nx * ny), q = [];
	const push = (c) => {
		if (!solid[c] && !out[c]) {
			out[c] = 1;
			q.push(c);
		}
	};
	for (let i = 0; i < nx; i++) {
		push(i);
		push((ny - 1) * nx + i);
	}
	for (let j = 0; j < ny; j++) {
		push(j * nx);
		push(j * nx + nx - 1);
	}
	for (let h = 0; h < q.length; h++) {
		const c = q[h], i = c % nx, j = (c - i) / nx;
		if (i > 0) push(c - 1);
		if (i < nx - 1) push(c + 1);
		if (j > 0) push(c - nx);
		if (j < ny - 1) push(c + nx);
	}
	const rim = [];
	for (const c of q) {
		const i = c % nx, j = (c - i) / nx;
		if (i > 0 && solid[c - 1] || i < nx - 1 && solid[c + 1] || j > 0 && solid[c - nx] || j < ny - 1 && solid[c + nx]) rim.push(at(i, j));
	}
	return (p) => rim.reduce((m, r) => Math.min(m, Math.hypot(p[0] - r[0], p[1] - r[1])), Infinity);
}
/** Distance from a point to the nearest of the given rooms (0 inside one); Infinity when there is none. */
function roomDistance(rooms, p) {
	let m = Infinity;
	for (const r of rooms) {
		if (pointInPolygon(p, r.polygon)) return 0;
		for (const e of edges(r.polygon)) m = Math.min(m, distPointSeg(p, e));
	}
	return m;
}
/** Min–max to [0, 1] over a set; a constant or non-finite set maps to 0 (the term then does not rank). */
function normalise(v) {
	const f = v.filter(Number.isFinite);
	if (!f.length) return v.map(() => 0);
	const lo = Math.min(...f), hi = Math.max(...f);
	return v.map((x) => Number.isFinite(x) && hi > lo ? (x - lo) / (hi - lo) : 0);
}
/** Hot-desk score of every `assigned` desk of the given office anchor rooms, by target id. */
function hotDeskScores(plan, anchorRooms, w) {
	const out = /* @__PURE__ */ new Map();
	const ext = /* @__PURE__ */ new Map();
	for (const r of anchorRooms) {
		const desks = plan.targets.filter((t) => t.room === r.id && t.assignment === "assigned");
		if (!desks.length) continue;
		if (!ext.has(r.level)) ext.set(r.level, exteriorDistance(plan.rooms.filter((x) => x.level === r.level)));
		const dExt = ext.get(r.level), circ = plan.rooms.filter((x) => x.level === r.level && x.is_circulation);
		const win = normalise(desks.map((t) => -dExt(t.point)));
		const quiet = normalise(desks.map((t) => roomDistance(circ, t.point)));
		desks.forEach((t, i) => out.set(t.id, w.w_window * win[i] + w.w_quiet * quiet[i]));
	}
	return out;
}
//#endregion
//#region packages/sim-core/src/population/scenario.ts
const clockToSim = (config, clock_s) => clock_s - config.scenario.window.start_s;
const hourToSim = (config, hour) => hour * 3600 - config.scenario.window.start_s;
/** Arrival shares in priority order: scenario override > run-preset split of promoted entrances > mixed-use kind shares > plan values. */
function arrivalShares(plan, config) {
	const es = plan.entrances;
	if (!es.length) throw new RangeError("plan has no entrances");
	const over = config.scenario.arrival_share;
	let shares;
	if (Object.keys(over).length) {
		for (const id of Object.keys(over)) if (!es.some((e) => e.id === id)) throw new RangeError(`scenario.arrival_share: entrance ${id} not in plan`);
		shares = es.map((e) => over[e.id] ?? 0);
	} else if (es.every((e) => e.auto_generated)) shares = splitPromotedShares(es.map((e) => e.kind), config.parameters.vertical.stair_share.up["1"] ?? .5);
	else if (config.preset === "mixed-use" && es.every((e) => MIXED_USE_ENTRANCE_SHARE[e.kind] !== void 0)) {
		const n = (k) => es.filter((e) => e.kind === k).length;
		shares = es.map((e) => MIXED_USE_ENTRANCE_SHARE[e.kind] / n(e.kind));
		const kinds = shares.reduce((s, x) => s + x, 0);
		if (kinds > 0 && Math.abs(kinds - 1) > 1e-6) shares = shares.map((x) => x / kinds);
	} else shares = es.map((e) => e.arrival_share);
	const sum = shares.reduce((s, x) => s + x, 0);
	if (!(sum > 0) || Math.abs(sum - 1) > 1e-6) throw new RangeError(`arrival shares sum to ${sum}, not 1`);
	return es.map((entrance, i) => ({
		entrance,
		share: shares[i] / sum
	}));
}
function resolveScenario(plan, config) {
	const { window: win, levels_in_run } = config.scenario;
	if (!(win.end_s > win.start_s)) throw new RangeError("scenario.window must have end_s > start_s");
	for (const id of levels_in_run) if (!plan.levels.some((l) => l.id === id)) throw new RangeError(`scenario.levels_in_run: level ${id} not in plan`);
	const rooms = levels_in_run.length ? plan.rooms.filter((r) => levels_in_run.includes(r.level)) : plan.rooms;
	const duration = config.run.duration_s ?? win.end_s - win.start_s;
	return {
		hour0: win.start_s / 3600,
		hour1: (win.start_s + duration) / 3600,
		rooms,
		shares: arrivalShares(plan, config)
	};
}
const BACKROOM_EVERY_S = 1800;
/** Staff hours (§11.8 W5, owner 2026-11-04): arrive 1800 s before the first trading hour, leave 1800 s after the last one ends. */
const STAFF_MARGIN_S = 1800;
const isSource = (t) => !t.auto_generated && t.fixture === void 0;
/** Hourly fraction of an NECB letter on the config's day type (clock hour, wraps at 24). */
function sOf(config, letter, h) {
	const s = NECB[letter];
	if (!s) throw new RangeError(`public: schedule ${letter} is not an NECB schedule`);
	return s[config.scenario.day_type][(Math.floor(h) % 24 + 24) % 24] ?? 0;
}
/** λ_r(h) of a public room (§11.8 W5), per clock hour. */
function publicRate(room, pub, config, h) {
	if (room.tag === "retail") {
		const r = pub.retail;
		return room.area_m2 / r.m2_per_person * sOf(config, r.schedule, h) * r.k / r.dwell_s * 3600;
	}
	const c = pub.cafe;
	let max = 0;
	for (let k = 0; k < 24; k++) max = Math.max(max, sOf(config, c.schedule, k));
	return max > 0 ? c.arrivals_per_m2_h * room.area_m2 * sOf(config, c.schedule, h) / max : 0;
}
/** The clock hours of the window, with the covered part [a, b) of each in clock seconds. */
function windowHours(config) {
	const { start_s, end_s } = config.scenario.window, out = [];
	for (let h = Math.floor(start_s / 3600); h < Math.ceil(end_s / 3600); h++) {
		const a = Math.max(h * 3600, start_s), b = Math.min((h + 1) * 3600, end_s);
		if (b > a) out.push({
			h,
			a,
			b
		});
	}
	return out;
}
/** Poisson(λ) by products of uniforms, in chunks of ≤ 30 so exp(−λ) never underflows (A). */
function poisson(rng, lambda) {
	let n = 0, left = lambda;
	while (left > 0) {
		const l = Math.min(left, 30), L = Math.exp(-l);
		let k = 0, p = 1;
		do {
			k++;
			p *= rng.float();
		} while (p > L && k < 1e4);
		n += k - 1;
		left -= l;
	}
	return n;
}
function portals(plan) {
	const out = [];
	const mid = (s) => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
	for (const d of plan.doors) if (isPassable(d)) out.push({
		id: "door:" + d.id,
		level: d.level,
		p: mid(d.segment),
		rooms: d.rooms.filter((r) => r !== "outside")
	});
	for (const v of plan.vertical_links) for (const s of v.stops) out.push({
		id: `stop:${v.id}:${s.level}`,
		level: s.level,
		p: s.point,
		rooms: [s.room]
	});
	return out;
}
function linkCost(plan, a, b) {
	const [, la, lva] = a.split(":"), [, lb, lvb] = b.split(":");
	if (!a.startsWith("stop:") || !b.startsWith("stop:") || la !== lb || lva === lvb) return void 0;
	const v = plan.vertical_links.find((x) => x.id === la);
	if (!v) return void 0;
	if (v.type === "stair") return v.stair?.length_m ?? 0;
	if (v.type === "ramp") return v.ramp?.length_m ?? 0;
	return 10;
}
/** Shortest walking length from an entrance's door to a point in a room, through admitted rooms; Infinity if unreachable. */
function walkLength(plan, ps, entrance, room, at, admit) {
	if (!entrance.door) return Infinity;
	const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
	const ok = (id) => {
		const r = rooms.get(id);
		return !!r && (r.id === room.id || admit(r));
	};
	const start = "door:" + entrance.door;
	if (!ps.some((p) => p.id === start)) return Infinity;
	const D = /* @__PURE__ */ new Map([[start, 0]]), done = /* @__PURE__ */ new Set();
	let best = Infinity;
	for (;;) {
		let u, du = Infinity;
		for (const [k, v] of D) if (!done.has(k) && v < du) {
			u = k;
			du = v;
		}
		if (u === void 0 || du >= best) break;
		done.add(u);
		const pu = ps.find((p) => p.id === u);
		if (pu.rooms.includes(room.id) && pu.level === room.level) best = Math.min(best, du + dist(pu.p, at));
		for (const q of ps) {
			if (done.has(q.id)) continue;
			const c = pu.level === q.level && pu.rooms.some((r) => q.rooms.includes(r) && ok(r)) ? dist(pu.p, q.p) : linkCost(plan, pu.id, q.id);
			if (c === void 0) continue;
			if (du + c < (D.get(q.id) ?? Infinity)) D.set(q.id, du + c);
		}
	}
	return best;
}
const freeOver = (p, a, b) => p.holds.every(([x, y]) => y <= a || x >= b);
/**
* W7 places of an open space: its source seat targets (sitting), else the §1.2 lattice at `place_m2` (inset 0.6 m, standing),
* computed here for listed rooms only and never written to the plan (`placesOf` is unchanged).
*/
function openSpacePlaces(plan, room, place_m2) {
	const seats = plan.targets.filter((t) => t.room === room.id && t.type === "seat" && isSource(t));
	if (seats.length) return seats.map((t) => ({
		goal: { target: t.id },
		point: t.point,
		posture: "sitting",
		holds: []
	}));
	const n = Math.max(1, Math.floor(area(room.polygon) / place_m2 + 1e-9));
	const pts = hexLattice(room.polygon, n);
	return (pts.length ? pts : [centroid(room.polygon)]).map((q) => {
		const point = [q[0], q[1]];
		return {
			goal: {
				level: room.level,
				point
			},
			point,
			posture: "standing",
			holds: []
		};
	});
}
/** The listed public-space rooms that pass the generation check (§11.8 W6–W8); the rest log W_PUBLIC_ROOM_IGNORED. */
function publicSpaceRooms(plan, pub, warnings) {
	const byId = new Map(plan.rooms.map((r) => [r.id, r]));
	const isPublicSpace = (id) => byId.get(id)?.access === "public";
	const cafeOk = (id) => {
		const r = byId.get(id);
		return !!r && isPublicRoom(r);
	};
	const ignored = (id, reason) => warnings.push(`W_PUBLIC_ROOM_IGNORED rooms/${id}: ${reason}`);
	const why = (id) => !byId.has(id) ? "missing from the plan" : "no stated access \"public\"";
	/** café id → its outdoor dining rooms, in `links` then `rooms` order. */
	const dining = /* @__PURE__ */ new Map();
	for (const link of pub.outdoor_dining?.links ?? []) {
		if (!cafeOk(link.cafe)) {
			for (const id of link.rooms) ignored(id, `café ${link.cafe} is not a public room`);
			continue;
		}
		for (const id of link.rooms) {
			if (!isPublicSpace(id)) {
				ignored(id, why(id));
				continue;
			}
			const list = dining.get(link.cafe) ?? [];
			if (!list.some((r) => r.id === id)) list.push(byId.get(id));
			dining.set(link.cafe, list);
		}
	}
	const open = [];
	for (const x of pub.open_space?.rooms ?? []) {
		if (!isPublicSpace(x.room)) {
			ignored(x.room, why(x.room));
			continue;
		}
		if (x.cafe !== void 0 && !cafeOk(x.cafe)) {
			ignored(x.room, `café ${x.cafe} is not a public room`);
			continue;
		}
		open.push({
			room: byId.get(x.room),
			...x.cafe !== void 0 ? { cafe: x.cafe } : {}
		});
	}
	return {
		dining,
		open
	};
}
/** Generate the public population (§11.8 W5); `warnings` receives the generation warnings. */
function generatePublic(plan, config, ctx, warnings) {
	const pub = config.public;
	if (!pub) return [];
	const rooms = plan.rooms.filter(isPublicRoom), hours = windowHours(config), out = [];
	if (!rooms.length && !pub.open_space?.rooms.length) return out;
	const ps = portals(plan);
	const street = ctx.shares.filter((s) => s.entrance.kind === "street" && s.entrance.door !== void 0);
	const publicOk = (r) => roomGroups(r).includes("public");
	const staffOk = (r) => roomGroups(r).includes("staff");
	const toSim = (clock) => clock - config.scenario.window.start_s;
	const space = publicSpaceRooms(plan, pub, warnings);
	const os = pub.open_space;
	const spacePlaces = new Map(os ? space.open.map((x) => [x.room.id, openSpacePlaces(plan, x.room, os.place_m2)]) : []);
	/** The nearest public street entrance reachable from a room (A, as the W5 departure rule). */
	const leaveMemo = /* @__PURE__ */ new Map();
	const leaveFromRoom = (r) => {
		if (!leaveMemo.has(r.id)) {
			const at = centroid(r.polygon);
			const best = street.map((s) => ({
				id: s.entrance.id,
				len: walkLength(plan, ps, s.entrance, r, at, publicOk)
			})).filter((x) => x.len < Infinity).sort((x, y) => x.len - y.len)[0];
			leaveMemo.set(r.id, best?.id);
		}
		return leaveMemo.get(r.id);
	};
	for (const room of rooms) {
		const rates = hours.map(({ h, a, b }) => publicRate(room, pub, config, h) * (b - a) / 3600);
		if (!rates.some((x) => x > 0)) continue;
		const cafe = room.tag === "cafe-kitchen";
		const own = plan.targets.filter((t) => t.room === room.id && t.fixture === void 0);
		const counters = own.filter((t) => t.type === "counter" && isSource(t));
		const places = placesOf(plan, {
			kind: "room",
			id: room.id
		});
		const placeGoal = (i) => {
			if (!places.length) {
				const c = centroid(room.polygon);
				return {
					level: room.level,
					point: [c[0], c[1]]
				};
			}
			const p = places[i % places.length];
			return p.target !== void 0 ? { target: p.target } : {
				level: room.level,
				point: [p.point[0], p.point[1]]
			};
		};
		const goalPoint = (g) => g.target !== void 0 ? plan.targets.find((t) => t.id === g.target).point : g.point;
		const rng = hashedStream(config.run.seed, "pub:" + room.id);
		const reach = street.map((s) => ({
			...s,
			len: walkLength(plan, ps, s.entrance, room, centroid(room.polygon), publicOk)
		})).filter((s) => s.len < Infinity);
		const total = reach.reduce((s, x) => s + x.share, 0);
		if (!reach.length || !(total > 0)) warnings.push(`W_NO_PUBLIC_ENTRANCE rooms/${room.id}: no street entrance with a public route to the room; its customers are dropped`);
		else {
			const leave = [...reach].sort((x, y) => x.len - y.len)[0].entrance.id;
			const seats = own.filter((t) => t.type === "seat");
			const seatFree = /* @__PURE__ */ new Map();
			const diningRooms = cafe ? space.dining.get(room.id) ?? [] : [];
			const pool = diningRooms.flatMap((d) => plan.targets.filter((t) => t.room === d.id && t.type === "seat" && isSource(t)));
			const outRng = pool.length ? hashedStream(config.run.seed, "pubout:" + room.id) : void 0;
			const sitIn = cafe && os ? space.open.filter((x) => x.cafe === room.id) : [];
			const sitRng = sitIn.length ? hashedStream(config.run.seed, "pubsit:" + room.id) : void 0;
			const drawn = [];
			hours.forEach(({ a, b }, hi) => {
				const K = poisson(rng, rates[hi]);
				for (let k = 0; k < K; k++) {
					const t = toSim(a + rng.float() * (b - a));
					let u = rng.float() * total, entrance = reach[reach.length - 1].entrance.id;
					for (const s of reach) {
						u -= s.share;
						if (u < 0) {
							entrance = s.entrance.id;
							break;
						}
					}
					const pick = rng.float(), kind = rng.float();
					let goal;
					let leave_by = leave;
					const more = [];
					if (!cafe) goal = {
						...placeGoal(Math.floor(pick * Math.max(1, places.length))),
						dwell_s: pub.retail.dwell_s,
						posture: "standing"
					};
					else if (kind < pub.cafe.takeaway_share) {
						goal = counters.length ? { target: counters[Math.floor(pick * counters.length)].id } : placeGoal(Math.floor(pick * Math.max(1, places.length)));
						goal = {
							...goal,
							dwell_s: pub.cafe.takeaway_s,
							posture: "standing"
						};
						for (const x of sitIn) {
							const u = sitRng.float();
							if (!(u < os.takeaway_sit_share)) continue;
							const a0 = t + pub.cafe.takeaway_s, b0 = a0 + os.takeaway_sit_s + 120;
							const free = (spacePlaces.get(x.room.id) ?? []).filter((q) => freeOver(q, a0, b0));
							if (!free.length) {
								warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${x.room.id} t=${a0}: no free place (takeaway customer sitting)`);
								continue;
							}
							const q = free[Math.min(free.length - 1, Math.floor(u / os.takeaway_sit_share * free.length))];
							q.holds.push([a0, b0]);
							more.push({
								...q.goal,
								dwell_s: os.takeaway_sit_s,
								posture: q.posture
							});
							leave_by = leaveFromRoom(x.room) ?? leave_by;
						}
					} else if (pool.length) {
						const sides = outRng.float() < pub.outdoor_dining.outdoor_seat_share ? [pool, seats] : [seats, pool];
						let seat;
						for (const side of sides) {
							const free = side.filter((x) => (seatFree.get(x.id) ?? -Infinity) <= t);
							if (free.length) {
								seat = free[Math.floor(pick * free.length)];
								break;
							}
						}
						if (!seat) {
							warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${room.id} t=${t}: no free seat (dine-in)`);
							continue;
						}
						seatFree.set(seat.id, t + pub.cafe.dine_in_s + 120);
						goal = {
							target: seat.id,
							dwell_s: pub.cafe.dine_in_s,
							posture: "sitting"
						};
						const d = diningRooms.find((r) => r.id === seat.room);
						if (d) leave_by = leaveFromRoom(d) ?? leave_by;
					} else if (seats.length) {
						const free = seats.filter((s) => (seatFree.get(s.id) ?? -Infinity) <= t);
						if (!free.length) {
							warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${room.id} t=${t}: no free seat (dine-in)`);
							continue;
						}
						const seat = free[Math.floor(pick * free.length)];
						seatFree.set(seat.id, t + pub.cafe.dine_in_s + 120);
						goal = {
							target: seat.id,
							dwell_s: pub.cafe.dine_in_s,
							posture: "sitting"
						};
					} else goal = {
						...placeGoal(Math.floor(pick * Math.max(1, places.length))),
						dwell_s: pub.cafe.dine_in_s
					};
					drawn.push({
						t,
						actor: {
							role: "customer",
							arrive_s: t,
							entrance,
							leave_by,
							agenda: [goal, ...more],
							depart: true,
							trips: false,
							access: "public",
							impaired: false
						}
					});
				}
			});
			drawn.sort((x, y) => x.t - y.t);
			out.push(...drawn.map((d) => d.actor));
		}
		const letter = cafe ? pub.cafe.schedule : pub.retail.schedule;
		const open = hours.filter(({ h }) => sOf(config, letter, h) > 0);
		if (!open.length) continue;
		const n = cafe ? pub.cafe.staff : Math.max(1, Math.ceil(room.area_m2 / pub.retail.m2_per_staff));
		if (!(n > 0)) continue;
		const arrive_s = Math.max(0, hourToSim(config, open[0].h) - STAFF_MARGIN_S);
		const leave_s = hourToSim(config, open[open.length - 1].h + 1) + STAFF_MARGIN_S;
		if (!counters.length) warnings.push(`W_PUBLIC_NO_COUNTER rooms/${room.id}: no counter drawn; staff stand at a place of the room`);
		const posts = counters.length ? counters.map((c) => ({ target: c.id })) : [placeGoal(0)];
		const at = goalPoint(posts[0]);
		const backTag = cafe ? "cafe-kitchen" : "storage";
		const back = plan.rooms.filter((r) => r.tag === backTag && r.access === "staff").flatMap((r) => plan.targets.filter((t) => t.room === r.id && isSource(t))).find((t) => reachable$1(plan, ps, room, plan.rooms.find((r) => r.id === t.room), staffOk));
		if (!back) warnings.push(`W_PUBLIC_NO_BACKROOM rooms/${room.id}: no source back-of-house target reachable with staff access; no visit`);
		const entrances = street.map((s) => ({
			e: s.entrance,
			len: walkLength(plan, ps, s.entrance, room, at, staffOk)
		})).filter((x) => x.len < Infinity).sort((x, y) => x.len - y.len);
		if (!entrances.length) {
			warnings.push(`W_NO_PUBLIC_ENTRANCE rooms/${room.id}: no street entrance with a staff route to the counter; staff dropped`);
			continue;
		}
		for (let i = 0; i < n; i++) {
			const post = posts[i % posts.length], agenda = [];
			if (back) for (let T = arrive_s + BACKROOM_EVERY_S + i * BACKROOM_EVERY_S / n; T + 60 <= leave_s - 60; T += BACKROOM_EVERY_S) agenda.push({
				...post,
				until_s: T - 60,
				posture: "standing"
			}, {
				target: back.id,
				at_s: T,
				dwell_s: 60,
				posture: "standing"
			});
			else for (let T = arrive_s + BACKROOM_EVERY_S; T < leave_s; T += BACKROOM_EVERY_S) agenda.push({
				...post,
				until_s: T,
				posture: "standing"
			});
			agenda.push({
				...post,
				until_s: leave_s,
				posture: "standing"
			});
			out.push({
				role: "staff",
				arrive_s,
				entrance: entrances[0].e.id,
				anchor: room.id,
				agenda,
				depart: true,
				access: "staff",
				impaired: false
			});
		}
	}
	if (os) for (const x of space.open) out.push(...peopleStopping(plan, config, os, x.room, spacePlaces.get(x.room.id) ?? [], hours, ps, warnings));
	return out;
}
/** §11.8 W7 people stopping in one open space; holds are made in time order, after the café customers' holds (A). */
function peopleStopping(plan, config, os, room, places, hours, ps, warnings) {
	let max = 0;
	for (let k = 0; k < 24; k++) max = Math.max(max, sOf(config, os.schedule, k));
	const rate = (h) => max > 0 ? os.arrivals_per_m2_h * room.area_m2 * sOf(config, os.schedule, h) / max : 0;
	const joins = (e) => {
		const d = e.door === void 0 ? void 0 : plan.doors.find((y) => y.id === e.door);
		return !!d && d.rooms.includes(room.id) && d.rooms.includes("outside");
	};
	const own = plan.entrances.filter((e) => e.kind === "street" && joins(e)).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
	if (!own.length) {
		warnings.push(`W_NO_PUBLIC_ENTRANCE rooms/${room.id}: no own street entrance; no people stopping`);
		return [];
	}
	const rng = hashedStream(config.run.seed, "pub:" + room.id);
	const toSim = (clock) => clock - config.scenario.window.start_s;
	const drawn = [];
	for (const { h, a, b } of hours) {
		const K = poisson(rng, rate(h) * (b - a) / 3600);
		for (let k = 0; k < K; k++) {
			const t = toSim(a + rng.float() * (b - a));
			const entrance = own[Math.min(own.length - 1, Math.floor(rng.float() * own.length))].id;
			drawn.push({
				t,
				entrance,
				u: rng.float()
			});
		}
	}
	drawn.sort((x, y) => x.t - y.t);
	const out = [];
	const nearest = /* @__PURE__ */ new Map();
	for (const d of drawn) {
		const b0 = d.t + os.dwell_s + 120;
		const free = places.filter((q) => freeOver(q, d.t, b0));
		if (!free.length) {
			warnings.push(`W_PUBLIC_TURNED_AWAY rooms/${room.id} t=${d.t}: no free place (open space)`);
			continue;
		}
		const q = free[Math.min(free.length - 1, Math.floor(d.u * free.length))];
		q.holds.push([d.t, b0]);
		if (!nearest.has(q)) {
			let best = own[0].id, bl = Infinity;
			for (const e of own) {
				const l = walkLength(plan, ps, e, room, q.point, () => false);
				if (l < bl) {
					bl = l;
					best = e.id;
				}
			}
			nearest.set(q, best);
		}
		out.push({
			role: "customer",
			arrive_s: d.t,
			entrance: d.entrance,
			leave_by: nearest.get(q),
			agenda: [{
				...q.goal,
				dwell_s: os.dwell_s,
				posture: q.posture
			}],
			depart: true,
			trips: false,
			access: "public",
			impaired: false
		});
	}
	return out;
}
/** Whether room b is reachable from room a through admitted rooms (doors and link stops). */
function reachable$1(plan, ps, a, b, admit) {
	const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
	const seen = /* @__PURE__ */ new Set([a.id]), queue = [a.id];
	const linked = (id) => ps.filter((p) => p.rooms.includes(id));
	while (queue.length) {
		const id = queue.shift();
		if (id === b.id) return true;
		const next = /* @__PURE__ */ new Set();
		for (const p of linked(id)) {
			for (const r of p.rooms) next.add(r);
			if (p.id.startsWith("stop:")) {
				const link = p.id.split(":")[1];
				for (const q of ps) if (q.id.startsWith(`stop:${link}:`)) for (const r of q.rooms) next.add(r);
			}
		}
		for (const r of [...next].sort()) {
			const room = rooms.get(r);
			if (!room || seen.has(r) || r !== b.id && !admit(room)) continue;
			seen.add(r);
			queue.push(r);
		}
	}
	return false;
}
/** §11.8 W5 occupant entrance reach: ids of the entrances whose door rooms or link stop rooms reach the room (any access). */
function entrancesReaching(plan, room) {
	const ps = portals(plan), rooms = new Map(plan.rooms.map((r) => [r.id, r]));
	const starts = (e) => e.door ? (plan.doors.find((d) => d.id === e.door)?.rooms ?? []).filter((r) => r !== "outside") : (plan.vertical_links.find((v) => v.id === e.vertical_link)?.stops ?? []).map((st) => st.room);
	return new Set(plan.entrances.filter((e) => starts(e).some((id) => rooms.has(id) && reachable$1(plan, ps, rooms.get(id), room, () => true))).map((e) => e.id));
}
//#endregion
//#region packages/sim-core/src/population/generator.ts
const VISIT_DWELL_S = 1800;
const PERCH_CLEAR_M = .6;
function generatePopulation(plan, config, streams) {
	const warnings = [];
	const sc = resolveScenario(plan, config);
	const gen = streams.generator, arr = streams.arrivals;
	const profile = (role) => config.profiles.find((p) => p.role === role);
	const occ = profile("occupant") ?? {
		share: 1,
		access: "occupant",
		mobility: { impaired_share: 0 },
		host_required: false
	};
	const anchors = sc.rooms.filter(isAnchor);
	const hours = hourInstants(sc);
	const windowLen = (sc.hour1 - sc.hour0) * 3600;
	const pop = anchors.map((r) => anchorPopulation(r, config));
	const office = officePopulation(anchors, config, hours);
	for (const [i, n] of office.pop) pop[i] = n;
	const present = hours.map((h) => allocate(anchors.map((r, i) => office.pop.has(i) ? pop[i] * fraction(config, r.tag, h) / office.sMax : Math.min(pop[i], expectedOccupancy(r, config, h))), pop));
	const reachMemo = /* @__PURE__ */ new Map();
	const reachOf = (r) => reachMemo.get(r.id) ?? reachMemo.set(r.id, entrancesReaching(plan, r)).get(r.id);
	const actors = [];
	anchors.forEach((r, ri) => {
		const targets = plan.targets.filter((t) => t.room === r.id && t.assignment === "assigned").concat(plan.targets.filter((t) => t.room === r.id && t.assignment !== "assigned"));
		if (!targets.length) {
			if (pop[ri] > 0) warnings.push(`W_NO_TARGETS rooms/${r.id}: anchor room without targets — population skipped`);
			return;
		}
		const office = isOfficeAnchor(r);
		if (!office && pop[ri] > targets.length) warnings.push(`W_TARGETS_SHARED rooms/${r.id}: ${pop[ri]} actors over ${targets.length} targets`);
		const ranks = permutation(pop[ri], gen);
		for (let i = 0; i < pop[ri]; i++) {
			const sched = presenceIntervals(hours.map((_, hi) => ranks[i] < present[hi][ri]));
			const { arrive_s, agenda, depart } = buildAgenda(office ? "" : targets[i % targets.length].id, sched, hours, config, arr);
			actors.push({
				role: "occupant",
				arrive_s: agenda.length ? arrive_s : windowLen + config.run.dt_s,
				entrance: drawEntrance(sc, arr, reachOf(r)),
				agenda,
				depart,
				anchor: r.id,
				impaired: gen.float() < occ.mobility.impaired_share,
				access: r.tag === "unit" ? "invited" : occ.access
			});
		}
	});
	const P = actors.length;
	deskAssignment(plan, config, actors, warnings, gen, windowLen);
	const vis = profile("visitor");
	const counter = plan.targets.find((t) => t.type === "counter" && plan.rooms.find((r) => r.id === t.room)?.tag === "reception");
	const nVisitors = vis && vis.share > 0 && P > 0 ? Math.round(P * vis.share / occ.share) : 0;
	const hosts = actors.map((_, id) => id).filter((id) => actors[id].agenda.length > 0);
	if (nVisitors && !counter) warnings.push("W_NO_RECEPTION: visitors skipped — no counter target in a reception room");
	else if (nVisitors && !hosts.length) warnings.push("W_NO_HOST: visitors skipped — no occupant present in the window");
	else if (nVisitors) {
		const wait = waitPlace(plan, counter);
		const [w0, w1] = config.parameters.visitor.wait_s;
		for (let i = 0; i < nVisitors; i++) {
			const arrive_s = arr.float() * Math.max(0, windowLen - VISIT_DWELL_S - 600);
			const t0 = arrive_s + 300, t1 = t0 + VISIT_DWELL_S;
			const here = hosts.filter((id) => presentAt(actors[id], t0) && presentAt(actors[id], t1));
			const pool = here.length ? here : hosts;
			const host = pool[Math.floor(gen.float() * pool.length)];
			const wait_s = w0 + gen.float() * (w1 - w0);
			const at = goalAt(actors[host], t0);
			actors.push({
				role: "visitor",
				arrive_s,
				entrance: drawEntrance(sc, arr),
				host,
				agenda: [
					{ target: counter.id },
					{
						...wait,
						dwell_s: wait_s,
						collect: true
					},
					{
						...placeOf(at),
						posture: "standing",
						dwell_s: VISIT_DWELL_S
					}
				],
				depart: true,
				impaired: gen.float() < vis.mobility.impaired_share,
				access: vis.access
			});
		}
	}
	const staff = profile("staff");
	const nStaff = staff && staff.share > 0 && P > 0 ? Math.round(P * staff.share / occ.share) : 0;
	const post = counter ? { target: counter.id } : publicPoint(plan);
	for (let i = 0; i < nStaff && post; i++) actors.push({
		role: "staff",
		arrive_s: 0,
		entrance: drawEntrance(sc, arr),
		agenda: [{
			...post,
			posture: "standing"
		}],
		depart: false,
		impaired: gen.float() < staff.mobility.impaired_share,
		access: staff.access
	});
	const events = [];
	const m = config.parameters.meeting;
	if (plan.rooms.some((r) => r.tag === "meeting")) {
		const N = actors.slice(0, P).filter((a) => a.agenda.length > 0 && anchors.some((r) => r.id === a.anchor && isOfficeAnchor(r))).length;
		const M = Math.floor(meetingRate(config) * N / ((m.size[0] + m.size[1]) / 2) + .5);
		const nRandom = Math.ceil(M / 2);
		for (let k = 0; k < M; k++) {
			const clock = k < nRandom ? m.random_window[0] + gen.float() * (m.random_window[1] - m.random_window[0]) : m.fixed_s;
			const t = clockToSim(config, clock);
			if (t < 0 || t + m.duration_s > windowLen) continue;
			const busy = new Set(events.filter((e) => e.t_start_s < t + m.duration_s && t < e.t_start_s + e.duration_s).flatMap((e) => e.participants));
			const pool = actors.map((_, id) => id).filter((id) => id < P && !busy.has(id) && presentAt(actors[id], t) && presentAt(actors[id], t + m.duration_s));
			const size = Math.min(pool.length, m.size[0] + Math.floor(gen.float() * (m.size[1] - m.size[0] + 1)));
			if (size < m.size[0]) {
				warnings.push(`W_MEETING_SKIPPED at ${clock}s: ${pool.length} occupants present`);
				continue;
			}
			const participants = sample(pool, size, gen);
			events.push({
				kind: "meeting",
				participants,
				t_start_s: t,
				duration_s: m.duration_s,
				space: {
					tag: "meeting",
					capacity: size,
					nearest_to: actors[participants[0]].anchor
				}
			});
		}
	}
	events.push(...lunches(plan, config, actors, P, events, gen));
	let residential;
	if (config.residential) {
		const res = generateResidential(plan, config, actors, anchors.filter((r) => r.tag === "unit"), windowLen, warnings);
		actors.push(...res.actors);
		residential = res.report;
	}
	if (config.public) actors.push(...generatePublic(plan, config, { shares: sc.shares }, warnings));
	return residential ? {
		actors,
		events,
		warnings,
		residential
	} : {
		actors,
		events,
		warnings
	};
}
/**
* Lunch (§2.1 `lunch`, §9): one draw per generated office occupant per day — whether (p), start, duration, location — taken
* only when the actor is present for the whole lunch in one presence interval and no meeting of its own overlaps it (skeleton
* wins, §9; A). Desk and cafe-kitchen lunches are planned events at PRIORITY.lunch; an out-of-building lunch splits the desk
* goal around an exit whose absence is the lunch duration (A: the walk out and back is inside it). Without a cafe-kitchen in
* the plan the café share eats at the desk (A).
*/
function lunches(plan, config, actors, P, meetings, gen) {
	const L = config.parameters.lunch, out = [];
	if (!(L.p > 0)) return out;
	const hasCafe = plan.rooms.some((r) => r.tag === "cafe-kitchen");
	for (let id = 0; id < P; id++) {
		const a = actors[id];
		const room = plan.rooms.find((r) => r.id === a.anchor);
		if (!room || !isOfficeAnchor(room) || !a.agenda.length) continue;
		const takes = gen.float() < L.p;
		const start = clockToSim(config, truncNormal(gen, L.start_mean_s, L.start_sd_s, L.start_clip_s));
		const dur = truncNormal(gen, L.duration_mean_s, L.duration_sd_s, L.duration_clip_s);
		const u = gen.float();
		if (!takes) continue;
		const gi = intervalGoal(a, start, start + dur);
		if (gi < 0) continue;
		if (meetings.some((e) => e.participants.includes(id) && e.t_start_s < start + dur && start < e.t_start_s + e.duration_s)) continue;
		const loc = u < L.location.desk ? "desk" : u < L.location.desk + L.location["cafe-kitchen"] ? hasCafe ? "cafe-kitchen" : "desk" : "out";
		const g = a.agenda[gi];
		if (loc === "out") {
			a.agenda.splice(gi, 1, {
				...g,
				until_s: start
			}, {
				exit: true,
				until_s: start + dur,
				lunch: true
			}, { ...g });
			continue;
		}
		if (loc === "desk" && !g.target) continue;
		const space = loc === "cafe-kitchen" ? {
			tag: "cafe-kitchen",
			nearest_to: room.id
		} : {
			tag: room.tag,
			target: g.target
		};
		out.push({
			kind: "lunch",
			participants: [id],
			t_start_s: start,
			duration_s: dur,
			space,
			priority: PRIORITY.lunch
		});
	}
	return out;
}
/** Normal deviate truncated to [lo, hi] by rejection (bounded; clamps after 64 tries). */
function truncNormal(rng, mean, sd, [lo, hi]) {
	for (let k = 0; k < 64; k++) {
		const x = mean + sd * rng.normal(0, 1);
		if (x >= lo && x <= hi) return x;
	}
	return Math.min(hi, Math.max(lo, mean));
}
/** Index of the non-exit agenda goal whose presence interval holds [t0, t1], −1 if none. */
function intervalGoal(a, t0, t1) {
	let start = a.arrive_s;
	for (let i = 0; i < a.agenda.length; i++) {
		const g = a.agenda[i];
		if (g.exit) {
			start = g.until_s ?? Infinity;
			continue;
		}
		const end = g.until_s ?? Infinity;
		if (t0 >= start && t1 <= end) return i;
		start = end;
	}
	return -1;
}
/** The non-exit goal an actor is at at time t (its desk or perch), else its first goal. */
function goalAt(a, t) {
	const i = intervalGoal(a, t, t);
	return a.agenda[i >= 0 ? i : 0];
}
const placeOf = (g) => g.target !== void 0 ? { target: g.target } : {
	level: g.level,
	point: g.point
};
/**
* Desk assignment (spec §8, owner 2026-10-18 and 2026-10-20). A desk is held only by an actor who is present, never two at
* once. Which desk is `occupancy.desk_policy`:
* - "assigned" (default): before the day, each office-anchor occupant who comes in (non-empty agenda) gets its own desk among
*   the `assigned` targets of its anchor room, drawn at random (`generator` stream), and keeps it for every presence interval
*   of the day, absences included. When a room has more such occupants than desks, the desks go to the occupants present
*   longest (ties: actor id) and the rest are overflow (A).
* - "hot-desk": presence intervals in start order; each takes the free `assigned` desk of its anchor room with the highest
*   §2.1 `desk.hot_desk_score` + Gumbel noise × `noise_scale` (`generator` stream, one draw per free desk in plan order).
* An interval without a desk of its own takes a free `shared` (touchdown) target of its room, else one of any office anchor
* room, else a perch point in its anchor room (A). A desk is held from arrival to departure, including an out-of-building
* lunch (A). Every interval without a desk is logged `W_NO_DESK` (A: a warning, one per interval).
*/
function deskAssignment(plan, config, actors, warnings, gen, windowLen) {
	const ivs = [];
	actors.forEach((a, id) => {
		const room = plan.rooms.find((r) => r.id === a.anchor);
		if (!room || !isOfficeAnchor(room)) return;
		let start = a.arrive_s;
		a.agenda.forEach((g, gi) => {
			if (g.exit) {
				start = g.until_s ?? Infinity;
				return;
			}
			ivs.push({
				id,
				gi,
				start,
				end: g.until_s ?? Infinity,
				room
			});
		});
	});
	if (!ivs.length) return;
	ivs.sort((x, y) => x.start - y.start || x.id - y.id || x.gi - y.gi);
	const officeAnchors = plan.rooms.filter(isOfficeAnchor);
	const officeRooms = new Set(officeAnchors.map((r) => r.id));
	const deskOf = (roomId) => plan.targets.filter((t) => t.room === roomId && t.assignment === "assigned");
	const hot = config.occupancy.desk_policy === "hot-desk";
	const owned = /* @__PURE__ */ new Map();
	if (!hot) {
		const presence = /* @__PURE__ */ new Map();
		for (const iv of ivs) presence.set(iv.id, (presence.get(iv.id) ?? 0) + Math.min(iv.end, windowLen) - iv.start);
		for (const r of officeAnchors) {
			const desks = deskOf(r.id);
			const who = [...presence.keys()].filter((id) => actors[id].anchor === r.id).sort((x, y) => presence.get(y) - presence.get(x) || x - y);
			if (!desks.length || !who.length) continue;
			const perm = permutation(desks.length, gen);
			who.slice(0, desks.length).forEach((id, k) => owned.set(id, desks[perm[k]]));
		}
	}
	const score = hot ? hotDeskScores(plan, officeAnchors, config.parameters.desk.hot_desk_score) : /* @__PURE__ */ new Map();
	const beta = config.parameters.desk.hot_desk_score.noise_scale;
	const busy = /* @__PURE__ */ new Map();
	const free = (k, t) => (busy.get(k) ?? -Infinity) <= t;
	const perches = /* @__PURE__ */ new Map();
	for (const iv of ivs) {
		const g = actors[iv.id].agenda[iv.gi];
		const own = owned.get(iv.id);
		if (own) {
			g.target = own.id;
			continue;
		}
		let desk;
		if (hot) {
			let best = -Infinity;
			for (const t of deskOf(iv.room.id)) {
				if (!free(t.id, iv.start)) continue;
				const v = (score.get(t.id) ?? 0) - beta * Math.log(-Math.log(gen.float() + 2 ** -25));
				if (v > best) {
					best = v;
					desk = t;
				}
			}
		}
		const pick = (ts) => ts.find((t) => free(t.id, iv.start));
		const ownRoom = plan.targets.filter((t) => t.room === iv.room.id);
		const touch = desk ? void 0 : pick(ownRoom.filter((t) => t.assignment === "shared")) ?? pick(plan.targets.filter((t) => t.assignment === "shared" && officeRooms.has(t.room)));
		const t = desk ?? touch;
		if (t) {
			g.target = t.id;
			busy.set(t.id, iv.end);
		} else {
			if (!perches.has(iv.room.id)) perches.set(iv.room.id, perchPoints(plan, iv.room));
			const pts = perches.get(iv.room.id);
			const k = pts.findIndex((_, i) => free(`${iv.room.id}#${i}`, iv.start));
			const p = k >= 0 ? pts[k] : centroid(iv.room.polygon);
			if (k >= 0) busy.set(`${iv.room.id}#${k}`, iv.end);
			delete g.target;
			g.level = iv.room.level;
			g.point = [p[0], p[1]];
			g.posture = "sitting";
		}
		if (!desk) warnings.push(`W_NO_DESK actor ${iv.id} rooms/${iv.room.id} t=${iv.start}: present without a free desk → ${t ? `touchdown ${t.id}` : "perch in the anchor room"}`);
	}
}
/**
* Points in a room clear of its targets and of blocking elements, on a lattice denser than the targets (A). Passable
* elements are ignored (§8; owner 2026-10-20, elements); a blocking segment keeps the same clearance as a polygon edge (A).
*/
function perchPoints(plan, r) {
	const ts = plan.targets.filter((t) => t.room === r.id).map((t) => t.point);
	const obs = plan.obstacles.filter((o) => o.level === r.level && isBlocking(o));
	const clear = (p) => obs.every((o) => o.polygon ? !pointInPolygon(p, o.polygon) && edges(o.polygon).every((e) => distPointSeg(p, e) >= PERCH_CLEAR_M) : distPointSeg(p, o.segment) >= PERCH_CLEAR_M);
	return hexLattice(r.polygon, 4 * (ts.length + 4)).filter((p) => ts.every((q) => dist(p, q) >= PERCH_CLEAR_M) && clear(p));
}
/**
* Where a visitor waits (§2.1 `visitor.wait_s`): a `waiting-area` zone where drawn (its centroid, standing), else a free-standing
* seat target in a lobby, else the centroid of the lobby on the counter's level, else of the reception room (A).
*/
function waitPlace(plan, counter) {
	const zone = plan.zones.find((z) => z.tag === "waiting-area" && z.level === counter.level) ?? plan.zones.find((z) => z.tag === "waiting-area");
	if (zone) {
		const c = centroid(zone.polygon);
		return {
			level: zone.level,
			point: [c[0], c[1]],
			posture: "standing"
		};
	}
	const lobbies = plan.rooms.filter((r) => r.tag === "lobby");
	const seat = plan.targets.find((t) => t.type === "seat" && lobbies.some((r) => r.id === t.room));
	if (seat) return {
		target: seat.id,
		posture: "sitting"
	};
	const room = lobbies.find((r) => r.level === counter.level) ?? lobbies[0] ?? plan.rooms.find((r) => r.id === counter.room);
	const c = centroid(room.polygon);
	return {
		level: room.level,
		point: [c[0], c[1]],
		posture: "standing"
	};
}
/** Integer hour instants h with hour0 ≤ h ≤ hour1 (the window start counts as its floor hour). */
function hourInstants(sc) {
	const out = [];
	for (let h = Math.floor(sc.hour0); h <= sc.hour1 + 1e-9; h++) out.push(h);
	return out;
}
/**
* Office-anchor population (spec §8, owner 2026-11-03, model fixes §9.1 C4, Q3). Without `scenario.headcount`:
* P_o = ⌊Σ_r x_r + 0.5⌋, x_r = A_r × ρ_r × k_meas × m_d × k_user × scenarioFactor; with headcount H: P_o = ⌊H ×
* scenarioFactor + 0.5⌋ over the design population w_r = A_r × ρ_r × k_user (k_meas, hybrid and m_d unused). Rooms get the
* largest-remainder share of P_o; equal remainders (to 1e-3, A) go by the room's draw on the "headcount" sub-stream (§5;
* one draw per office anchor room in plan order), then plan order. Presence at hour h is `allocate` of pop_r × s(h) ÷ s_max,
* s_max = the largest office schedule fraction at the window's hour instants with headcount, 1 without (D).
* Returns anchor index → population, and s_max.
*/
function officePopulation(anchors, config, hours) {
	const idx = anchors.map((r, i) => isOfficeAnchor(r) ? i : -1).filter((i) => i >= 0);
	const pop = /* @__PURE__ */ new Map();
	if (!idx.length) return {
		pop,
		sMax: 1
	};
	const H = config.scenario.headcount;
	const draws = hashedStream(config.run.seed, "headcount");
	const u = idx.map(() => draws.float());
	const w = idx.map((i) => {
		const r = anchors[i];
		const base = r.area_m2 * density(r) * (config.occupancy.k_user[r.id] ?? 1);
		return H === void 0 ? base * kMeas(r, config) * scenarioFactor(config) : base;
	});
	largestRemainder(H === void 0 ? Math.floor(w.reduce((s, v) => s + v, 0) + .5) : Math.floor(H * scenarioFactor(config) + .5), w, u).forEach((n, k) => pop.set(idx[k], n));
	let sMax = 1;
	if (H !== void 0) {
		sMax = Math.max(...idx.flatMap((i) => hours.map((h) => fraction(config, anchors[i].tag, h))));
		if (!(sMax > 0)) sMax = 1;
	}
	return {
		pop,
		sMax
	};
}
/** Largest-remainder split of `total` by weights w; ties (remainders equal to 1e-3, A) by the draw u, then index. */
function largestRemainder(total, w, u) {
	const S = w.reduce((s, v) => s + v, 0);
	if (!(S > 0) || total <= 0) return w.map(() => 0);
	const q = w.map((v) => total * v / S);
	const base = q.map((v) => Math.floor(v + 1e-9));
	let left = total - base.reduce((s, v) => s + v, 0);
	const key = q.map((v, i) => Math.round((v - base[i]) * 1e3));
	const order = q.map((_, i) => i).sort((a, b) => key[b] - key[a] || u[a] - u[b] || a - b);
	for (const i of order) {
		if (left <= 0) break;
		base[i]++;
		left--;
	}
	return base;
}
/** Largest-remainder allocation of round(Σ x) across rooms, capped at each room's population. */
function allocate(x, cap) {
	const total = Math.round(x.reduce((s, v) => s + v, 0) + 1e-9);
	const base = x.map((v, i) => Math.min(cap[i], Math.floor(v + 1e-9)));
	let left = total - base.reduce((s, v) => s + v, 0);
	const order = x.map((v, i) => [v - Math.floor(v + 1e-9), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
	for (const [, i] of order) {
		if (left <= 0) break;
		if (base[i] < cap[i]) {
			base[i]++;
			left--;
		}
	}
	return base;
}
function permutation(n, rng) {
	const p = Array.from({ length: n }, (_, i) => i);
	for (let i = n - 1; i > 0; i--) {
		const j = Math.floor(rng.float() * (i + 1));
		[p[i], p[j]] = [p[j], p[i]];
	}
	return p;
}
function sample(pool, k, rng) {
	const p = [...pool], out = [];
	for (let i = 0; i < k; i++) out.push(p.splice(Math.floor(rng.float() * p.length), 1)[0]);
	return out.sort((a, b) => a - b);
}
/** Maximal runs of hour-instant indices where the actor is present. */
function presenceIntervals(present) {
	const out = [];
	for (let i = 0; i < present.length; i++) {
		if (!present[i]) continue;
		let j = i;
		while (j + 1 < present.length && present[j + 1]) j++;
		out.push([i, j]);
		i = j;
	}
	return out;
}
/**
* Agenda from presence intervals: arrive in the hour before the first present instant (t = 0 when that is the window
* start), dwell at the anchor target until a departure drawn in the hour after the last present instant, exit, re-enter.
* An actor still present at the last instant stays (depart = false).
*/
function buildAgenda(target, intervals, hours, config, arr) {
	const agenda = [];
	const last = hours.length - 1;
	let arrive_s = 0;
	intervals.forEach(([a, b], k) => {
		const arrive = Math.max(0, a === 0 ? 0 : hourToSim(config, hours[a] - 1 + arr.float()));
		if (k === 0) arrive_s = arrive;
		else agenda.push({
			exit: true,
			until_s: arrive
		});
		if (b === last) agenda.push({ target });
		else agenda.push({
			target,
			until_s: hourToSim(config, hours[b] + arr.float())
		});
	});
	return {
		arrive_s,
		agenda,
		depart: agenda.length > 0 && agenda[agenda.length - 1].until_s !== void 0
	};
}
/** Whether a generated actor is inside the building at sim time t (walks the until_s / exit chain). */
function presentAt(a, t) {
	if (t < a.arrive_s) return false;
	for (const g of a.agenda) {
		if (g.activity !== void 0) continue;
		if (g.exit) {
			if (t < (g.until_s ?? Infinity)) return false;
			continue;
		}
		if (g.until_s === void 0 || t < g.until_s) return true;
	}
	return false;
}
function drawEntrance(sc, arr, ok) {
	const narrow = !!ok && sc.shares.some((s) => ok.has(s.entrance.id) && s.share > 0) && sc.shares.some((s) => !ok.has(s.entrance.id));
	const shares = narrow ? sc.shares.filter((s) => ok.has(s.entrance.id)) : sc.shares;
	let u = narrow ? arr.float() * shares.reduce((t, s) => t + s.share, 0) : arr.float();
	for (const { entrance, share } of shares) {
		u -= share;
		if (u < 0) return entrance.id;
	}
	return shares[shares.length - 1].entrance.id;
}
function publicPoint(plan) {
	const r = plan.rooms.find((r) => r.access === "public" && !r.is_circulation) ?? plan.rooms.find((r) => r.access === "public");
	if (!r) return null;
	const c = r.polygon.reduce((s, p) => [s[0] + p[0] / r.polygon.length, s[1] + p[1] / r.polygon.length], [0, 0]);
	return {
		level: r.level,
		point: [c[0], c[1]]
	};
}
//#endregion
//#region packages/sim-core/src/record/keyframe.ts
const KEYFRAME_VERSION = 7;
const HEADER = 9;
function encodeKeyframe(s) {
	const n = HEADER + STREAMS.length * 6 + s.actors.length * ACTOR_FIELDS.length + 1 + s.extra.length + s.buffers.reduce((k, b) => k + b.length, 0);
	const out = new Float64Array(n);
	out.set([
		7,
		s.step,
		s.frames,
		s.events,
		s.snapshots,
		s.actors.length,
		s.counts.arrived,
		s.counts.departed,
		s.warnings
	]);
	let o = HEADER;
	for (const name of STREAMS) {
		out.set(s.streams[name].state(), o);
		o += 6;
	}
	for (const a of s.actors) for (const f of ACTOR_FIELDS) out[o++] = a[f];
	out[o++] = s.extra.length;
	out.set(s.extra, o);
	o += s.extra.length;
	for (const b of s.buffers) {
		out.set(b, o);
		o += b.length;
	}
	return out.buffer;
}
/** Writes into the given actors / streams / buffers (same sim, same plan + config) and returns the cursors + payload. */
function decodeKeyframe(buf, s) {
	const v = new Float64Array(buf);
	if (v[0] !== 7) throw new RangeError(`keyframe version ${v[0]} ≠ 7`);
	if (v[5] !== s.actors.length) throw new RangeError(`keyframe has ${v[5]} actors, sim has ${s.actors.length}`);
	s.counts.arrived = v[6];
	s.counts.departed = v[7];
	let o = HEADER;
	for (const name of STREAMS) {
		s.streams[name].setState(v, o);
		o += 6;
	}
	for (const a of s.actors) for (const f of ACTOR_FIELDS) a[f] = v[o++];
	const len = v[o++];
	const extra = Array.from(v.subarray(o, o + len));
	o += len;
	for (const b of s.buffers) {
		b.set(v.subarray(o, o + b.length));
		o += b.length;
	}
	return {
		step: v[1],
		frames: v[2],
		events: v[3],
		snapshots: v[4],
		warnings: v[8],
		extra
	};
}
//#endregion
//#region packages/sim-core/src/record/log.ts
var FrameLog = class {
	stride;
	count = 0;
	buf;
	constructor(stride, capacityFrames = 1024) {
		this.stride = stride;
		this.buf = new Float32Array(stride * capacityFrames);
	}
	push(frame) {
		if ((this.count + 1) * this.stride > this.buf.length) {
			const next = new Float32Array(this.buf.length * 2);
			next.set(this.buf);
			this.buf = next;
		}
		this.buf.set(frame, this.count * this.stride);
		this.count++;
	}
	/** View over the recorded frames (not a copy). */
	get frames() {
		return this.buf.subarray(0, this.count * this.stride);
	}
	frame(i) {
		return this.buf.subarray(i * this.stride, (i + 1) * this.stride);
	}
	truncate(count) {
		this.count = Math.min(this.count, count);
	}
	/** Byte copy of the frames, for byte-identity comparisons. */
	bytes() {
		return new Uint8Array(this.frames.slice().buffer);
	}
};
//#endregion
//#region packages/sim-core/src/protocol.ts
var protocol_exports = /* @__PURE__ */ __exportAll({
	ACTOR_FLOATS: () => 6,
	batchFrames: () => batchFrames,
	decodeFrame: () => decodeFrame,
	encodeFrame: () => encodeFrame,
	frameStride: () => frameStride
});
const frameStride = (maxActors) => 2 + 6 * maxActors;
function encodeFrame(t_s, actors, maxActors, out = new Float32Array(frameStride(maxActors))) {
	let active = 0;
	for (let i = 0; i < maxActors; i++) {
		const a = actors[i], o = 2 + 6 * i;
		if (!a || a.state === 0) {
			out[o] = NaN;
			out[o + 1] = out[o + 2] = out[o + 3] = out[o + 4] = out[o + 5] = 0;
			continue;
		}
		active++;
		out[o] = a.x;
		out[o + 1] = a.y;
		out[o + 2] = a.level;
		out[o + 3] = a.speed;
		out[o + 4] = a.heading;
		out[o + 5] = a.state;
	}
	out[0] = t_s;
	out[1] = active;
	return out;
}
function decodeFrame(buf, frameIndex, maxActors) {
	const base = frameIndex * frameStride(maxActors);
	const actors = [];
	for (let i = 0; i < maxActors; i++) {
		const o = base + 2 + 6 * i;
		actors.push({
			x: buf[o],
			y: buf[o + 1],
			level: buf[o + 2],
			speed: buf[o + 3],
			heading: buf[o + 4],
			state: buf[o + 5]
		});
	}
	return {
		t_s: buf[base],
		active: buf[base + 1],
		actors
	};
}
/** Concatenate frames into one transferable batch buffer. */
function batchFrames(frames, stride) {
	const out = new Float32Array(frames.length * stride);
	frames.forEach((f, i) => out.set(f, i * stride));
	return out;
}
//#endregion
//#region packages/sim-core/src/encounter/detector.ts
const NONE = 0;
const PLANNED = 1;
const CHANCE = 2;
const COPRESENCE = 3;
const PENDING = 4;
const KIND_NAME = [
	"",
	"planned",
	"chance",
	"copresence",
	"copresence"
];
const KEY = 1 << 20;
const stationary = (s) => s === 6 || s === 7;
const moving = (s) => s === 1 || s === 2;
const excluded = (s) => s === 0 || s === 3 || s === 4 || s === 5 || s === 8;
const posture = (s) => s === 6 ? "sitting" : "standing";
/** |angle between heading h and the direction p → q| ≤ limit [rad]. */
function faces(h, p, q, limit) {
	let d = Math.atan2(q.y - p.y, q.x - p.x) - h;
	d = Math.atan2(Math.sin(d), Math.cos(d));
	return Math.abs(d) <= limit + 1e-9;
}
var EncounterDetector = class {
	pairs = /* @__PURE__ */ new Map();
	/** Per actor id: in a planned / chance / co-presence pair with both stationary at the last step (observer code "interacting"). */
	interacting = /* @__PURE__ */ new Uint8Array(0);
	p;
	dt;
	levels;
	los;
	cellOf;
	/** §9.1 C5 privacy (owner 2026-11-03, A): actors this returns true for (located in a wc room) take part in no encounter. */
	skip;
	constructor(p, dt, levels, los, cellOf, skip) {
		this.p = p;
		this.dt = dt;
		this.levels = levels;
		this.los = los ?? (() => true);
		this.cellOf = cellOf ?? (() => -1);
		this.skip = skip;
	}
	emit(pr, kind, t1, out) {
		if (kind === NONE) return;
		out.push({
			kind: "encounter",
			encounter: KIND_NAME[kind],
			a: pr.a,
			b: pr.b,
			t0: pr.t0 * this.dt,
			t1: t1 * this.dt,
			cell: pr.cell,
			level: this.levels[pr.level] ?? String(pr.level),
			posture_a: posture(pr.pa),
			posture_b: posture(pr.pb)
		});
	}
	emitCand(pr, t1, out) {
		out.push({
			kind: "encounter",
			encounter: "candidate",
			a: pr.a,
			b: pr.b,
			t0: pr.cand * this.dt,
			t1: t1 * this.dt,
			cell: pr.cell,
			level: this.levels[pr.level] ?? String(pr.level),
			posture_a: posture(pr.pa),
			posture_b: posture(pr.pb)
		});
	}
	/** Classify step n. `actors` indexed by id. */
	step(n, actors, out) {
		const r = this.p.r_m, r2 = r * r, lim = this.p.facing_deg * Math.PI / 180, T = Math.round(this.p.T_s / this.dt);
		if (this.interacting.length !== actors.length) this.interacting = new Uint8Array(actors.length);
		this.interacting.fill(0);
		const hash = /* @__PURE__ */ new Map();
		const gone = this.skip ? actors.map((a) => excluded(a.state) || this.skip(a)) : null;
		const isOut = (a) => gone ? gone[a.id] : excluded(a.state);
		for (const a of actors) {
			if (isOut(a)) continue;
			const k = `${a.level}:${Math.floor(a.x / r)}:${Math.floor(a.y / r)}`;
			(hash.get(k) ?? hash.set(k, []).get(k)).push(a.id);
		}
		for (const a of actors) {
			if (isOut(a)) continue;
			const cx = Math.floor(a.x / r), cy = Math.floor(a.y / r);
			for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of hash.get(`${a.level}:${cx + dx}:${cy + dy}`) ?? []) {
				if (j <= a.id) continue;
				const b = actors[j];
				if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 > r2 + 1e-12) continue;
				this.classify(n, a, b, T, lim, out);
			}
		}
		for (const [key, pr] of this.pairs) {
			if (pr.seen === n) continue;
			this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
			if (pr.cand >= 0) this.emitCand(pr, n, out);
			this.pairs.delete(key);
		}
	}
	classify(n, a, b, T, lim, out) {
		const key = a.id * KEY + b.id;
		let pr = this.pairs.get(key);
		if (!pr) {
			pr = {
				a: a.id,
				b: b.id,
				kind: NONE,
				t0: n,
				since: -1,
				miss: 0,
				cand: -1,
				cell: this.cellOf(a.level, (a.x + b.x) / 2, (a.y + b.y) / 2),
				level: a.level,
				pa: a.state,
				pb: b.state,
				seen: n
			};
			this.pairs.set(key, pr);
		}
		pr.seen = n;
		const planned = a.event >= 0 && a.event === b.event;
		if (!planned && stationary(a.state) && stationary(b.state) && faces(a.heading, a, b, lim) && faces(b.heading, b, a, lim)) {
			pr.miss = 0;
			if (pr.since < 0) pr.since = n;
		} else if (++pr.miss > 1) pr.since = -1;
		let kind;
		if (planned) kind = PLANNED;
		else if (pr.since >= 0) kind = pr.kind === CHANCE || n - pr.since >= T ? CHANCE : PENDING;
		else kind = COPRESENCE;
		if (kind !== pr.kind) {
			if (pr.kind === PENDING && kind === COPRESENCE) pr.kind = COPRESENCE;
			else {
				if (!(pr.kind === PENDING && kind === CHANCE)) this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
				pr.kind = kind;
				pr.t0 = n;
				pr.pa = a.state;
				pr.pb = b.state;
				pr.cell = this.cellOf(a.level, (a.x + b.x) / 2, (a.y + b.y) / 2);
			}
		}
		const cand = (moving(a.state) && stationary(b.state) || moving(b.state) && stationary(a.state)) && this.los(a.level, a, b);
		if (cand && pr.cand < 0) pr.cand = n;
		else if (!cand && pr.cand >= 0) {
			this.emitCand(pr, n, out);
			pr.cand = -1;
		}
		if (stationary(a.state) && stationary(b.state)) {
			this.interacting[a.id] = 1;
			this.interacting[b.id] = 1;
		}
	}
	/** Emit every open episode with t1 = n (end of run). */
	flush(n, out) {
		for (const pr of this.pairs.values()) {
			this.emit(pr, pr.kind === PENDING ? COPRESENCE : pr.kind, n, out);
			if (pr.cand >= 0) this.emitCand(pr, n, out);
		}
		this.pairs.clear();
	}
	/** Current kind of a pair ('' if none). */
	kindOf(a, b) {
		const pr = this.pairs.get(Math.min(a, b) * KEY + Math.max(a, b));
		return pr ? KIND_NAME[pr.kind] : "";
	}
	serialize() {
		const out = [this.pairs.size];
		for (const p of this.pairs.values()) out.push(p.a, p.b, p.kind, p.t0, p.since, p.miss, p.cand, p.cell, p.level, p.pa, p.pb, p.seen);
		return out;
	}
	restore(v, o) {
		this.pairs.clear();
		const n = v[o++];
		for (let i = 0; i < n; i++) {
			const p = {
				a: v[o++],
				b: v[o++],
				kind: v[o++],
				t0: v[o++],
				since: v[o++],
				miss: v[o++],
				cand: v[o++],
				cell: v[o++],
				level: v[o++],
				pa: v[o++],
				pb: v[o++],
				seen: v[o++]
			};
			this.pairs.set(p.a * KEY + p.b, p);
		}
		return o;
	}
};
//#endregion
//#region packages/sim-core/src/encounter/codes.ts
const CODE = {
	absent: 0,
	sitting: 1,
	standing: 2,
	walking: 3,
	interacting: 4
};
const near = (a, b, r) => a.level === b.level && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= r * r + 1e-12;
/** `atDesk[id]` = the actor dwells at a desk target; `interacting` from the encounter detector's last step. */
function observerCodes(actors, interacting, atDesk, r = 1.5) {
	const codes = new Uint8Array(actors.length);
	for (const a of actors) {
		if (a.state === 0) continue;
		codes[a.id] = interacting[a.id] ? CODE.interacting : a.state === 6 ? CODE.sitting : a.state === 7 || a.state === 3 ? CODE.standing : CODE.walking;
	}
	const sitting = actors.filter((a) => a.state === 6), standing = actors.filter((a) => a.state === 7);
	const visiting = [];
	for (const s of sitting) {
		if (!atDesk(s.id)) continue;
		const v = standing.filter((t) => near(s, t, r)).map((t) => t.id);
		if (v.length >= 1 && v.length <= 2) visiting.push([s.id, ...v]);
	}
	const chatting = [], seen = /* @__PURE__ */ new Set();
	for (const s of sitting) {
		if (seen.has(s.id)) continue;
		const group = [s], q = [s];
		seen.add(s.id);
		while (q.length) {
			const c = q.pop();
			for (const t of sitting) if (!seen.has(t.id) && near(c, t, r)) {
				seen.add(t.id);
				group.push(t);
				q.push(t);
			}
		}
		if (group.length >= 2) chatting.push(group.map((g) => g.id).sort((x, y) => x - y));
	}
	return {
		codes,
		visiting,
		chatting
	};
}
//#endregion
//#region packages/sim-core/src/metrics/simulated.ts
/**
* Utilisation (§11) = occupied desk-seconds / desk-seconds. A desk is a plan target of type `desk`; it is occupied while
* a `dwell` record names it as `target` (dwells clipped to [t0_s, t1_s]; no target or a non-desk target do not count).
* `peak_hour` = the busiest of the clock-hour bins [t0_s + 3600 b, t0_s + 3600 (b + 1)) that lie wholly inside the
* window; a window shorter than one hour is its own bin (A). No desks or an empty window ⇒ 0 (A).
*/
function utilisation(plan, events, window) {
	const { t0_s, t1_s } = window;
	const desks = new Set(plan.targets.filter((t) => t.type === "desk").map((t) => t.id));
	const span = t1_s - t0_s;
	if (!desks.size || !(span > 0)) return {
		average: 0,
		peak_hour: 0
	};
	const dwells = events.filter((e) => e.kind === "dwell" && e.target !== void 0 && desks.has(e.target));
	const occupied = (a, b) => dwells.reduce((s, d) => s + Math.max(0, Math.min(d.t1, b) - Math.max(d.t0, a)), 0);
	const average = occupied(t0_s, t1_s) / (desks.size * span);
	const hours = Math.floor(span / 3600 + 1e-9);
	if (hours < 1) return {
		average,
		peak_hour: average
	};
	let peak = 0;
	for (let b = 0; b < hours; b++) peak = Math.max(peak, occupied(t0_s + 3600 * b, t0_s + 3600 * (b + 1)));
	return {
		average,
		peak_hour: peak / (desks.size * 3600)
	};
}
/**
* Co-presence rows for one snapshot (§11 headline): per room, people present, people interacting (observer code
* `CODE.interacting`), share = interacting ÷ present (0 for an empty room, A) and interacting per 100 m² of room area.
* `roomOf(id)` = room index into plan.rooms or -1; actors with code `absent` are nowhere. One row per plan room.
*/
function copresenceAt(plan, t_s, codes, roomOf) {
	const present = new Int32Array(plan.rooms.length), interacting = new Int32Array(plan.rooms.length);
	for (let id = 0; id < codes.length; id++) {
		if (codes[id] === CODE.absent) continue;
		const r = roomOf(id);
		if (r < 0) continue;
		present[r]++;
		if (codes[id] === CODE.interacting) interacting[r]++;
	}
	return plan.rooms.map((room, r) => ({
		t_s,
		room: room.id,
		present: present[r],
		interacting: interacting[r],
		share: present[r] ? interacting[r] / present[r] : 0,
		per_100m2: room.area_m2 > 0 ? interacting[r] / room.area_m2 * 100 : 0
	}));
}
/** Room index (into plan.rooms) whose polygon contains (x, y) on level `levelIndex` (into plan.levels), else -1. */
function roomAt(plan, levelIndex, x, y) {
	const level = plan.levels[levelIndex]?.id;
	if (level === void 0 || !Number.isFinite(x) || !Number.isFinite(y)) return -1;
	return plan.rooms.findIndex((r) => r.level === level && pointInPolygon([x, y], r.polygon));
}
/**
* Co-presence per space per snapshot (§11) from a run's Snapshot[] and a contract-3 frame batch that holds a frame at
* each snapshot tick (actor → room by frame position and level index; inactive actors, state 0, are nowhere).
*/
function copresence(plan, snapshots, frames, max_actors) {
	const stride = frameStride(max_actors), count = Math.floor(frames.length / stride);
	const byTime = /* @__PURE__ */ new Map();
	for (let k = 0; k < count; k++) if (!byTime.has(frames[k * stride])) byTime.set(frames[k * stride], k);
	const rows = [];
	for (const s of snapshots) {
		const k = byTime.get(Math.fround(s.t_s));
		if (k === void 0) throw new RangeError(`copresence: no frame at snapshot t ${s.t_s} s`);
		const { actors } = decodeFrame(frames, k, max_actors);
		rows.push(...copresenceAt(plan, s.t_s, s.codes, (id) => {
			const a = actors[id];
			return a && a.state !== 0 && a.state !== 8 ? roomAt(plan, a.level, a.x, a.y) : -1;
		}));
	}
	return rows;
}
/** Mean and p95 (nearest rank, A) of `t_served − t_join` over queue records; undefined when there are none. */
function queueWait(events, select = () => true) {
	const w = [];
	for (const e of events) if (e.kind === "queue" && select(e)) w.push(e.t_served - e.t_join);
	if (!w.length) return void 0;
	const mean = w.reduce((s, x) => s + x, 0) / w.length;
	const sorted = [...w].sort((a, b) => a - b);
	return {
		mean,
		p95: sorted[Math.max(0, Math.ceil(.95 * sorted.length) - 1)]
	};
}
//#endregion
//#region packages/sim-core/src/metrics/residential.ts
/** Queue keys of every elevator stop: `${link id}:${level}` (as the elevator model names them, movement/elevator.ts). */
function liftStopKeys(plan) {
	return new Set(plan.vertical_links.filter((v) => v.type === "elevator").flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
}
/** Lift AWT [s] = mean `t_served − t_join` over elevator-stop queue records, in log order; undefined with no lift waits. */
function liftAwt(plan, events) {
	const keys = liftStopKeys(plan);
	return queueWait(events, (q) => keys.has(q.queue))?.mean;
}
//#endregion
//#region packages/sim-core/src/metrics/purpose.ts
/** Purpose codes (index = code). 0 = not on the floor. */
const PURPOSES = [
	"none",
	"desk",
	"cafe",
	"wc",
	"meeting",
	"core",
	"out",
	"visitor",
	"other"
];
const PURPOSE = Object.fromEntries(PURPOSES.map((p, i) => [p, i]));
/** Legend wording per purpose: the office entry's `purpose_label` (owner 2026-10-22, D1–D10, step 2; §11.5: PURPOSE_LABEL
*  stays the office table). */
const PURPOSE_LABEL = Object.fromEntries(PURPOSES.map((p) => [p, entryOf(LIBRARY, "office").judge.purpose_label[p]]));
/** Purpose per tag from the built-in library's space records (A; today's map). */
const TAG_PURPOSE = purposeNames(LIBRARY);
/** Destination room tag → purpose (A). */
function purposeOfTag(tag) {
	if (tag === void 0) return PURPOSE.out;
	const p = TAG_PURPOSE[tag];
	return p !== void 0 && p in PURPOSE ? PURPOSE[p] : PURPOSE.other;
}
/** Event kind → purpose (A): lunch counts as "out / lunch" wherever it is eaten; a host's `visit` as visitor. */
function purposeOfEvent(kind) {
	switch (kind) {
		case "wc": return PURPOSE.wc;
		case "cafe-kitchen": return PURPOSE.cafe;
		case "meeting": return PURPOSE.meeting;
		case "lunch": return PURPOSE.out;
		case "visit": return PURPOSE.visitor;
		case void 0: return PURPOSE.none;
		default: return PURPOSE.other;
	}
}
/**
* Purpose of one actor now (A):
* - not on the floor → none; a visitor → visitor (all its trips);
* - in a vertical element (riding, on a stair, waiting at a lift stop) → core;
* - held by an event → the event's purpose;
* - else the destination room of the route it follows (`route_dest`, −1 = leaving the building → out);
* - walking on a level other than the destination's (an inter-floor trip inside the building) → core.
*/
function purposeOf(plan, a, eventKind) {
	if (a.state === STATE.inactive) return PURPOSE.none;
	if ((a.script.role ?? "occupant") === "visitor") return PURPOSE.visitor;
	if (a.state === STATE.ramp || a.state === STATE.riding || a.state === STATE.stair || a.state === STATE.queued && (a.q_kind === Q.elevator || a.q_kind === Q.stair)) return PURPOSE.core;
	const ev = a.event >= 0 ? purposeOfEvent(eventKind) : PURPOSE.none;
	if (ev !== PURPOSE.none) return ev;
	if (a.route_dest < 0) return PURPOSE.out;
	const room = plan.rooms[a.route_dest];
	const p = purposeOfTag(room?.tag);
	if (a.route_to_level !== a.level && (a.state === STATE.moving || a.state === STATE.routing || a.state === STATE.queued)) return PURPOSE.core;
	return p;
}
//#endregion
//#region packages/sim-core/src/sim.ts
/**
* §11.8 W10 (b) (2026-11-06), report only: an entrance whose arrival point (`spawnPlace`) lies in a density cell with no walkable
* area can never admit anyone. Each actor whose `entrance` is one is not spawned (inactive, arrive_step ∞, counted as departed,
* as the `W_NO_ROUTE` removal); nothing is drawn or re-assigned. One `W_ENTRANCE_UNUSABLE` per such entrance that ≥ 1 actor names
* (as `entrance` or `leave_by`), in plan entrance order. A point outside the density grid (cell −1) is not unusable. Static
* (plan + walk grid), so a restore into a same-prefix Sim recomputes the same result.
*/
function unusableEntrances(w, actors) {
	const dens = w.mv.dens;
	if (!actors.length) return;
	for (const e of w.plan.entrances) {
		const { level, p } = spawnPlace(w, actors[0], e);
		const D = dens[level], i = D ? dcell(D, p[0], p[1]) : -1;
		if (i < 0 || D.area[i] > 0) continue;
		const roles = /* @__PURE__ */ new Map();
		let n = 0, k = 0;
		for (const a of actors) if (a.entrance === e) {
			n++;
			roles.set(a.script.role ?? "occupant", (roles.get(a.script.role ?? "occupant") ?? 0) + 1);
			a.state = STATE.inactive;
			a.arrive_step = Infinity;
			w.counts.departed++;
		} else if (a.script.leave_by === e.id) k++;
		if (n + k === 0) continue;
		w.warnings.push(`W_ENTRANCE_UNUSABLE entrances/${e.id}: arrival point has no walkable area; ${n} actors not spawned (${[...roles].map(([r, c]) => `${r} ${c}`).join(", ")})${k > 0 ? `; ${k} actors leave by it` : ""}`);
	}
}
function createSim(plan, partial, env = {}) {
	const config = resolveConfig(partial);
	if (config.run.event_manager === "v2") createScheduler();
	const el = config.parameters.elevator;
	const presetInterval = el[config.preset === "residential" ? "residential" : "office"].interval_s;
	const { grids, graph } = buildSpatial(plan, {
		walk_cell_m: config.run.walk_cell_m,
		stair_free_mps: config.parameters.stair.free_mps,
		walk_mps: config.parameters.speed.free_mean_mps,
		elevator: {
			interval_s: presetInterval,
			wait_factor: el.wait_factor,
			...el.boarding
		}
	});
	const dt = config.run.dt_s;
	const streams = createStreams(config.run.seed);
	const router = new Router({
		plan,
		grids,
		graph
	}, config.parameters.speed.free_mean_mps, config.parameters.stair.free_mps);
	const events = [], warnings = grids.flatMap((g) => g.warnings), snapshots = [];
	/** Room index per actor at each snapshot (parallel to `snapshots`, same room rule as `per_space`) for co-presence (§11). */
	const snapRooms = [];
	const world = {
		plan,
		config,
		grids,
		router,
		dt,
		eps: plan.epsilon_m,
		stairMps: config.parameters.stair.free_mps,
		doorsByLevel: plan.levels.map((l) => plan.doors.filter((d) => d.level === l.id)),
		events,
		warnings,
		counts: {
			arrived: 0,
			departed: 0
		},
		mv: void 0,
		actors: [],
		drawZ: () => streams.movement.normal(0, 1),
		drawChoice: () => streams.movement.float(),
		eventGoal: (a) => manager.goalFor(a),
		destination: (a, activity) => destination(a, activity),
		hasZones: plan.zones.some((z) => z.programme !== void 0),
		agendaLoad: () => 0
	};
	/** An actor holding a run-time destination now: dwelling at it, or travelling to it (its route started, §9). */
	const atDestination = (x) => x.event < 0 && isDestGoal(x.script.agenda[x.goal_i]) && x.state !== STATE.inactive && (isDwelling(x.state) ? x.dwell_room >= 0 : x.goal_key === x.goal_i && x.route_dest >= 0);
	/** §9 "Destination at run time": the nearest feasible space of the activity's tag (rooms, then programme zones). */
	function destination(a, activity) {
		const tag = destinationTag(activity);
		if (!tag) return null;
		const mine = 1 << a.access | a.groups, invited = new Set(a.script.invited ?? []);
		const admitted = (i) => (router.roomMask(i) & mine) !== 0 || invited.has(plan.rooms[i].id);
		const from = roomOfActor(world, a), at = Number.isNaN(a.x) ? null : [a.x, a.y];
		const claims = destinationClaims(world, actors, a.id, atDestination);
		for (const c of candidates(world, tag, from, at, routeOpts(world, a), admitted)) {
			if (loadOf(c, claims) + 1 > c.cap) continue;
			const place = freePlace(c, claims);
			if (!place) continue;
			return {
				room: c.room,
				zone: c.zone,
				place,
				target: place.target !== void 0 ? plan.targets.findIndex((t) => t.id === place.target) : -1
			};
		}
		return null;
	}
	/** Agenda destination claims inside a zone of a room (counted against a zone's capacity by `resolveSpace`). */
	world.agendaLoad = (room, poly) => loadOf({
		room,
		zone: 0,
		id: "",
		cost: 0,
		places: [],
		cap: 0,
		poly
	}, destinationClaims(world, actors, -1, atDestination));
	let scripts = config.population.actors, planned = config.population.events;
	if (!scripts.length) {
		const g = generatePopulation(plan, config, streams);
		scripts = g.actors;
		planned = [...planned, ...g.events];
		warnings.push(...g.warnings);
	}
	const mv = new Movement(plan, config, grids, streams, dt, presetInterval);
	world.mv = mv;
	const actors = scripts.map((s, i) => makeActor(world, i, s));
	world.actors = actors;
	{
		const rng = hashedStream(config.run.seed, "wc-use"), share = wcParams(config).women_share;
		for (const a of actors) {
			const u = rng.float();
			a.wc_use = a.script.wc_use ?? (u < share ? "women" : "men");
		}
	}
	unusableEntrances(world, actors);
	const inWc = wcLocator(plan);
	const manager = new EventManager(world, actors, streams.events, planned);
	const enc = new EncounterDetector(config.parameters.encounter, dt, plan.levels.map((l) => l.id), (level, a, b) => lineOfSight(grids[level], [a.x, a.y], [b.x, b.y]), (level, x, y) => cellOf(grids[level], [x, y]), inWc ? (a) => inWc(a.level, a.x, a.y) : void 0);
	const M = config.population.max_actors ?? Math.max(1, Math.ceil(actors.length * 1.1));
	if (actors.length > M) throw new RangeError(`population.max_actors ${M} < ${actors.length} actors`);
	const stride = frameStride(M);
	const log = new FrameLog(stride);
	const accumulators = {
		dwell: grids.map(cells),
		flow: grids.map(cells),
		density: grids.map(cells)
	};
	const nRooms = plan.rooms.length;
	const occ = {
		steps: new Float64Array(nRooms),
		sum: new Float64Array(nRooms),
		peak: new Float64Array(nRooms),
		now: new Int32Array(nRooms)
	};
	const total_steps = stepsOf(config.run.duration_s, dt) + 1;
	const recordEvery = config.run.record_every_steps;
	const snapOffset = stepsOf(config.run.snapshot_offset_s, dt), snapEvery = Math.max(1, stepsOf(config.run.snapshot_every_s, dt));
	const planHash = hashOf(plan), cfgHash = configHash(config);
	const runId = env.run_id ?? `${planHash.slice(0, 8)}-${cfgHash.slice(0, 8)}-${config.run.seed}`;
	let steps = 0;
	const roomOf = (a) => isDwelling(a.state) && a.dwell_room >= 0 ? a.dwell_room : router.roomOf(a.level, [a.x, a.y]);
	const stairLink = (a) => {
		const leg = actors[a.id].route?.legs[actors[a.id].leg_i];
		return leg && leg.kind === "stair" ? mv.linkIndex.get(leg.link) ?? -1 : -1;
	};
	const toRouting = (a) => {
		actors[a.id].state = STATE.routing;
	};
	/** Step 3 (§5): queue bookkeeping, density grid for step n + 1, door tokens, encounters, accumulators. */
	function worldPass(n) {
		mv.elev.step(timeAt(n, dt), n, dt, actors, events, (a, stop) => boardElevator(world, a, stop));
		mv.svc.step(n, dt, actors, events, toRouting);
		mv.recount(actors, stairLink);
		mv.doors.refill();
		enc.step(n, actors, events);
		occ.now.fill(0);
		for (const a of actors) {
			if (a.state === STATE.inactive || a.state === STATE.ramp) continue;
			const r = roomOf(a);
			if (r >= 0) occ.now[r]++;
			const cell = cellOf(grids[a.level], [a.x, a.y]);
			if (cell < 0) continue;
			if (isDwelling(a.state)) accumulators.dwell[a.level][cell] += dt;
			else if (isTransit(a.state) && cell !== a.last_cell) accumulators.flow[a.level][cell]++;
			if (counted(a)) accumulators.density[a.level][cell] += dt;
			a.last_cell = cell;
		}
		for (let r = 0; r < nRooms; r++) {
			const k = occ.now[r];
			if (k > 0) occ.steps[r]++;
			occ.sum[r] += k;
			if (k > occ.peak[r]) occ.peak[r] = k;
		}
	}
	function snapshot() {
		const o = observerCodes(actors, enc.interacting.length === actors.length ? enc.interacting : new Uint8Array(actors.length), (id) => actors[id].dwell_target >= 0 && plan.targets[actors[id].dwell_target].type === "desk", config.parameters.encounter.r_m);
		const per_space = {};
		for (const a of actors) {
			if (a.state === STATE.inactive || a.state === STATE.ramp) continue;
			const r = roomOf(a);
			if (r >= 0) per_space[plan.rooms[r].id] = (per_space[plan.rooms[r].id] ?? 0) + 1;
		}
		return {
			t_s: timeAt(steps - 1, dt),
			codes: o.codes,
			per_space,
			queues: mv.queueLengths(plan, actors),
			visiting: o.visiting,
			chatting: o.chatting
		};
	}
	function one() {
		const n = steps;
		manager.step(n);
		for (const a of actors) stepActor(world, a, n);
		steps++;
		worldPass(n);
		if (steps === total_steps) enc.flush(n, events);
		if (n % recordEvery === 0) log.push(frame());
		if (n >= snapOffset && (n - snapOffset) % snapEvery === 0) {
			const s = snapshot();
			snapshots.push(s);
			snapRooms.push(Int32Array.from(actors, (a) => a.state === STATE.inactive || a.state === STATE.ramp ? -1 : roomOf(a)));
			for (const r of plan.rooms) events.push({
				kind: "occupancy",
				room: r.id,
				t: s.t_s,
				n: s.per_space[r.id] ?? 0
			});
		}
	}
	/** summary.metrics (§4: one value per §11 metric); a metric with no data in this run is omitted (A). */
	function simMetrics(copres) {
		const m = {};
		const tEnd = steps ? timeAt(steps - 1, dt) : 0;
		const qw = queueWait(events);
		if (qw) {
			m.queue_wait_mean_s = qw.mean;
			m.queue_wait_p95_s = qw.p95;
		}
		const awt = liftAwt(plan, events);
		if (awt !== void 0) m.lift_awt_s = awt;
		if (tEnd > 0 && plan.targets.some((t) => t.type === "desk")) {
			const open = actors.filter((a) => isDwelling(a.state) && a.dwell_target >= 0).map((a) => ({
				kind: "dwell",
				actor: a.id,
				room: plan.rooms[a.dwell_room]?.id ?? "",
				target: plan.targets[a.dwell_target].id,
				t0: timeAt(a.dwell_t0, dt),
				t1: tEnd,
				posture: a.state === STATE.sitting ? "sitting" : "standing"
			}));
			const u = utilisation(plan, open.length ? [...events, ...open] : events, {
				t0_s: 0,
				t1_s: tEnd
			});
			m.utilisation_average = u.average;
			m.utilisation_peak_hour = u.peak_hour;
		}
		const rows = copres.flat().filter((r) => r.present > 0);
		if (rows.length) {
			m.copresence_share = rows.reduce((s, r) => s + r.interacting, 0) / rows.reduce((s, r) => s + r.present, 0);
			m.copresence_per_100m2 = rows.reduce((s, r) => s + r.per_100m2, 0) / rows.length;
		}
		let personSteps = 0;
		for (let r = 0; r < nRooms; r++) personSteps += occ.sum[r];
		if (personSteps > 0) m.chance_encounters_per_person_hour = events.filter((e) => e.kind === "encounter" && e.encounter === "chance").length / (personSteps * dt / 3600);
		if (plan.vertical_links.some((l) => l.type === "ramp")) {
			const ramps = events.filter((e) => e.kind === "ramp_traversal" && e.t1 <= config.run.duration_s);
			m.ramp_traversals = ramps.length;
			m.ramp_travel_s = ramps.reduce((sum, e) => sum + (e.kind === "ramp_traversal" ? e.t1 - e.t0 : 0), 0);
			m.ramp_distance_m = ramps.reduce((sum, e) => sum + (e.kind === "ramp_traversal" ? e.length_m : 0), 0);
		}
		return m;
	}
	const frame = () => encodeFrame(timeAt(steps - 1, dt), actors, M);
	const kfState = () => {
		const m = manager.serialize(), v = mv.serialize(), e = enc.serialize();
		return {
			step: steps,
			frames: log.count,
			events: events.length,
			snapshots: snapshots.length,
			warnings: warnings.length,
			counts: world.counts,
			actors,
			streams,
			buffers: [
				...accumulators.dwell,
				...accumulators.flow,
				...accumulators.density,
				occ.steps,
				occ.sum,
				occ.peak
			],
			extra: [
				m.length,
				...m,
				v.length,
				...v,
				e.length,
				...e
			]
		};
	};
	return {
		plan,
		config,
		dt,
		max_actors: M,
		frame_stride: stride,
		levels: grids.map((g) => ({
			id: g.level,
			origin_xy: [g.x0, g.y0],
			cols: g.nx,
			rows: g.ny,
			cell_m: g.cell
		})),
		get steps() {
			return steps;
		},
		get t() {
			return timeAt(Math.max(0, steps - 1), dt);
		},
		total_steps,
		get done() {
			return steps >= total_steps;
		},
		step(n = 1) {
			for (let i = 0; i < n && steps < total_steps; i++) one();
		},
		frame,
		log,
		events,
		snapshots,
		accumulators,
		warnings,
		snapshot,
		keyframe: () => encodeKeyframe(kfState()),
		restore(buf) {
			const k = decodeKeyframe(buf, kfState());
			steps = k.step;
			log.truncate(k.frames);
			events.length = k.events;
			snapshots.length = k.snapshots;
			snapRooms.length = k.snapshots;
			warnings.length = k.warnings;
			let o = 0;
			const mLen = k.extra[o++];
			manager.restore(k.extra.slice(o, o + mLen));
			o += mLen;
			o++;
			o = mv.restore(k.extra, o);
			o++;
			enc.restore(k.extra, o);
			for (const a of actors) reroute(world, a);
			mv.svc.rank(actors);
			mv.recount(actors, stairLink);
		},
		runRecord() {
			const per_space = {};
			const copres = snapshots.map((s, k) => copresenceAt(plan, s.t_s, s.codes, (id) => snapRooms[k][id] ?? -1));
			plan.rooms.forEach((r, i) => {
				const occupied = copres.map((rows) => rows[i]).filter((x) => x.present > 0);
				const copresence_mean = occupied.length ? occupied.reduce((s, x) => s + x.share, 0) / occupied.length : 0;
				per_space[r.id] = {
					time_of_use_s: occ.steps[i] * dt,
					mean_occupancy: steps ? occ.sum[i] / steps : 0,
					peak_occupancy: occ.peak[i],
					copresence_mean
				};
			});
			const metrics = simMetrics(copres);
			const per_role = {};
			for (const role of [
				"occupant",
				"visitor",
				"staff"
			]) {
				const as = actors.filter((a) => (a.script.role ?? "occupant") === role && a.free_speed > 0);
				if (as.length) per_role[role] = {
					travel_time_s_mean: as.reduce((s, a) => s + a.travel_steps * dt, 0) / as.length,
					distance_m_mean: as.reduce((s, a) => s + a.distance_m, 0) / as.length
				};
			}
			return {
				record_version: plan.vertical_links.some((l) => l.type === "ramp") ? "1.1" : "1.0",
				run_id: runId,
				plan: {
					id: plan.id,
					hash: planHash
				},
				config: {
					id: config.id,
					hash: cfgHash
				},
				seed: config.run.seed,
				build_hash: env.build_hash ?? "dev",
				engine: env.engine ?? "unknown",
				duration_s: config.run.duration_s,
				steps,
				headless: config.run.headless,
				event_manager: config.run.event_manager,
				levels_in_run: config.scenario.levels_in_run.length ? config.scenario.levels_in_run : plan.levels.map((l) => l.id),
				population: {
					generated: actors.length,
					arrived: world.counts.arrived,
					departed: world.counts.departed
				},
				summary: {
					metrics,
					per_space,
					per_role
				},
				warnings: [...plan.warnings, ...warnings]
			};
		},
		actors,
		manager,
		spawn: (req) => manager.spawn(req, steps - 1),
		movement: mv,
		encounters: enc,
		graph,
		purposes(out = new Uint8Array(M)) {
			for (const a of actors) out[a.id] = purposeOf(plan, a, a.event >= 0 ? manager.events.get(a.event)?.kind : void 0);
			return out;
		}
	};
}
const cells = (g) => new Float64Array(g.nx * g.ny);
//#endregion
//#region packages/sim-core/src/syntax/vga.ts
/**
* One HH value per grid cell (index iy × nx + ix). Nodes = walkable cells; i sees j iff the segment between the two cell
* centres crosses no wall (room boundaries minus door segments, plus obstacle edges — `grid.walls`). Visual depth = BFS
* steps on that graph; per node, k = nodes in its visual component, MD = Σ depth / (k − 1), RA = 2(MD − 1)/(k − 2),
* D_k = 2(k(log₂((k + 2)/3) − 1) + 1)/((k − 1)(k − 2)), HH = D_k / RA (depthmapX). Non-walkable cells and nodes whose
* HH is undefined (k < 3, or RA = 0: every node in view) are NaN (A).
*/
function vga(grid) {
	const n = grid.nx * grid.ny;
	const out = new Float32Array(n).fill(NaN);
	const ids = [];
	for (let i = 0; i < n; i++) if (grid.walkable[i]) ids.push(i);
	const m = ids.length;
	const pts = ids.map((i) => centre(grid, i));
	const adj = Array.from({ length: m }, () => []);
	for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) if (lineOfSight(grid, pts[a], pts[b])) {
		adj[a].push(b);
		adj[b].push(a);
	}
	const depth = new Int32Array(m), queue = new Int32Array(m);
	for (let s = 0; s < m; s++) {
		depth.fill(-1);
		depth[s] = 0;
		let head = 0, tail = 0, total = 0, k = 1;
		queue[tail++] = s;
		while (head < tail) {
			const u = queue[head++], du = depth[u] + 1;
			for (const v of adj[u]) if (depth[v] < 0) {
				depth[v] = du;
				total += du;
				k++;
				queue[tail++] = v;
			}
		}
		if (k < 3) continue;
		const ra = 2 * (total / (k - 1) - 1) / (k - 2);
		if (!(ra > 0)) continue;
		const dk = 2 * (k * (Math.log2((k + 2) / 3) - 1) + 1) / ((k - 1) * (k - 2));
		out[ids[s]] = dk / ra;
	}
	return out;
}
//#endregion
//#region packages/sim-core/src/syntax/graphDepth.ts
/** `[a][b]` = edges on the shortest path from a to b; `[a][a]` = 0; unreachable = Infinity (A). Edges are undirected. */
function graphDepth(graph) {
	const ids = graph.nodes.map((n) => n.id);
	const nbr = new Map(ids.map((id) => [id, []]));
	for (const e of graph.edges) {
		if (!nbr.has(e.a) || !nbr.has(e.b) || e.a === e.b) continue;
		nbr.get(e.a).push(e.b);
		nbr.get(e.b).push(e.a);
	}
	const out = {};
	for (const root of ids) {
		const row = Object.fromEntries(ids.map((id) => [id, Infinity]));
		row[root] = 0;
		const q = [root];
		for (let h = 0; h < q.length; h++) {
			const u = q[h];
			for (const v of nbr.get(u)) if (row[v] === Infinity) {
				row[v] = row[u] + 1;
				q.push(v);
			}
		}
		out[root] = row;
	}
	return out;
}
//#endregion
//#region packages/sim-core/src/metrics/residentialDesign.ts
/** Destination tags of residential trips (§9), and the walks a day per unit behind each (laundry: 3 visits a session). */
const RES_DEST_TAGS = [
	"parcel-room",
	"laundry",
	"garbage-room",
	"bike-room",
	"amenity",
	"storage"
];
/** Where a person stands for a space: its first place, else its centroid. */
const spacePoint = (plan, kind, id, poly) => placesOf(plan, {
	kind,
	id
})[0]?.point ?? centroid(poly);
function residentialStatic(plan, config, sp) {
	const spaces = [];
	for (const r of plan.rooms) if (RES_DEST_TAGS.includes(r.tag)) spaces.push({
		id: r.id,
		kind: "room",
		tag: r.tag,
		room: r.id,
		level: r.level,
		point: spacePoint(plan, "room", r.id, r.polygon),
		places: placesOf(plan, {
			kind: "room",
			id: r.id
		}).length,
		capacity: ceilingCapacity(r)
	});
	for (const z of programmeZones(plan)) if (RES_DEST_TAGS.includes(z.programme)) spaces.push({
		id: z.id,
		kind: "zone",
		tag: z.programme,
		room: z.room,
		level: z.level,
		point: spacePoint(plan, "zone", z.id, z.polygon),
		places: placesOf(plan, {
			kind: "zone",
			id: z.id
		}).length,
		capacity: resolveZone(plan, z).capacity
	});
	const units = plan.rooms.filter((r) => r.tag === "unit");
	const lvl = (id) => plan.levels.findIndex((l) => l.id === id);
	const v = config.parameters.speed.free_mean_mps, opts = {
		access: accessRank("invited"),
		no_stair: false,
		groups: groupMask(populationGroups("resident"))
	};
	const doorOf = (u) => plan.doors.find((d) => isPassable(d) && d.rooms.includes(u.id) && d.rooms.some((x) => x !== u.id && x !== "outside" && !units.some((w) => w.id === x)));
	const home = (u) => {
		const d = doorOf(u);
		return d ? [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2] : centroid(u.polygon);
	};
	const routeTo = (fromLevel, p, toLevel, q) => sp.router.route({
		level: lvl(fromLevel),
		p
	}, {
		level: lvl(toLevel),
		p: q
	}, opts);
	const tripOfRoute = (r) => {
		let m = 0, s = 0, levels = 0;
		for (const leg of r.legs) {
			if (leg.kind === "walk") {
				m += leg.length_m;
				s += leg.length_m / v;
				continue;
			}
			if (leg.kind === "steps" || leg.kind === "ramp") {
				s += leg.duration_s;
				continue;
			}
			levels++;
			m += leg.length_m;
			s += leg.duration_s;
			if (leg.kind === "elevator") s += sp.graph.edges.find((e) => e.via === leg.link && e.kind === "elevator")?.wait_s ?? 0;
		}
		return {
			m,
			s,
			levels
		};
	};
	const visits = {};
	const acts = residentialActivities(LIBRARY);
	for (const [id, rec] of Object.entries(config.residential?.activities ?? {})) {
		const tag = acts.find((a) => a.id === id)?.to;
		if (!tag || !RES_DEST_TAGS.includes(tag)) continue;
		visits[tag] = (visits[tag] ?? 0) + rec.per_unit_day * (id === "laundry" ? Number(rec.visits ?? 3) : 1);
	}
	const far = [], first = {};
	for (const u of units) {
		const p = home(u), ui = plan.rooms.indexOf(u);
		first[u.id] = {};
		for (const tag of RES_DEST_TAGS) {
			const cands = spaces.filter((s) => s.tag === tag);
			if (!cands.length) continue;
			const cost = (s) => sp.router.graphCost(ui, plan.rooms.findIndex((r) => r.id === s.room), opts) + (s.kind === "zone" ? dist(centroid(plan.rooms.find((r) => r.id === s.room).polygon), s.point) / v : 0);
			const ranked = cands.map((s) => ({
				s,
				c: cost(s)
			})).filter((x) => Number.isFinite(x.c)).sort((a, b) => a.c - b.c || (a.s.kind === "room" ? 0 : 1) - (b.s.kind === "room" ? 0 : 1) || (a.s.id < b.s.id ? -1 : 1));
			if (!ranked.length) continue;
			const best = ranked[0].s;
			first[u.id][tag] = best.id;
			const r = routeTo(u.level, p, best.level, best.point);
			if (!r) continue;
			const t = tripOfRoute(r);
			far.push({
				unit: u.id,
				level: u.level,
				point: p,
				tag,
				space: best.id,
				s: t.s,
				m: t.m,
				levels: t.levels
			});
		}
	}
	const through = [];
	for (const e of plan.entrances) {
		const d = e.door ? plan.doors.find((x) => x.id === e.door) : void 0;
		if (!d) continue;
		const start = [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];
		for (const link of plan.vertical_links) for (const stop of link.stops.filter((s) => s.level === d.level)) {
			const r = routeTo(d.level, start, stop.level, stop.point);
			if (!r) continue;
			const poly = r.legs.flatMap((l) => l.kind === "walk" ? l.polyline : []);
			for (const s of spaces.filter((x) => x.level === d.level)) if (crosses(poly, s.kind === "zone" ? plan.zones.find((z) => z.id === s.id).polygon : plan.rooms.find((x) => x.id === s.id).polygon) && !through.some((t) => t.space === s.id && t.entrance === e.id)) through.push({
				space: s.id,
				kind: s.kind,
				entrance: e.id,
				link: link.id,
				level: d.level,
				point: s.point
			});
		}
	}
	const exposed = [];
	const coreStops = (level) => plan.vertical_links.flatMap((l) => l.stops.filter((s) => s.level === level).map((s) => s.point));
	const walks = /* @__PURE__ */ new Map();
	for (const u of units) {
		const p = home(u);
		let bestPoly = null, bestLen = Infinity;
		for (const q of coreStops(u.level)) {
			const r = routeTo(u.level, p, u.level, q);
			if (!r) continue;
			const len = r.legs.reduce((a, l) => a + (l.kind === "walk" ? l.length_m : 0), 0);
			if (len < bestLen) {
				bestLen = len;
				bestPoly = r.legs.flatMap((l) => l.kind === "walk" ? l.polyline : []);
			}
		}
		if (bestPoly) walks.set(u.id, bestPoly);
	}
	for (const u of units) {
		const d = doorOf(u);
		if (!d) continue;
		const m = [(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2];
		const by = units.filter((w) => w.id !== u.id && w.level === u.level && (walks.get(w.id) ?? []).some((q, i, a) => i > 0 && distPointSeg(m, [a[i - 1], q]) <= 1.5)).map((w) => w.id);
		if (by.length) exposed.push({
			unit: u.id,
			door: d.id,
			level: u.level,
			point: m,
			passed_by: by
		});
	}
	return {
		spaces,
		far,
		through,
		exposed,
		visits,
		first,
		units: units.length
	};
}
/** A polyline crosses a polygon: a vertex strictly inside, or a segment meeting an edge. */
function crosses(line, poly) {
	if (line.some((q) => pointInPolygon(q, poly))) return true;
	for (let i = 1; i < line.length; i++) for (let k = 0; k < poly.length; k++) if (segIntersect([line[i - 1], line[i]], [poly[k], poly[(k + 1) % poly.length]])) {
		if (pointInPolygon([(line[i - 1][0] + line[i][0]) / 2, (line[i - 1][1] + line[i][1]) / 2], poly)) return true;
	}
	return false;
}
/** The population group of each actor: resident · visitor · courier · occupant (regenerated population, §5 deterministic). */
function populationsOf(plan, config, seed) {
	const pop = generatePopulation(plan, {
		...config,
		run: {
			...config.run,
			seed
		}
	}, createStreams(seed));
	const units = new Set(plan.rooms.filter((r) => r.tag === "unit").map((r) => r.id));
	return pop.actors.map((a) => a.population ? /courier/.test(a.population) ? "courier" : "visitor" : a.anchor && units.has(a.anchor) ? "resident" : a.role ?? "occupant");
}
function residentialRun(plan, config, grids, st, record, events) {
	const seed = record.seed, start = config.scenario.window.start_s;
	const pop = generatePopulation(plan, {
		...config,
		run: {
			...config.run,
			seed
		}
	}, createStreams(seed));
	const units = new Set(plan.rooms.filter((r) => r.tag === "unit").map((r) => r.id));
	const group = pop.actors.map((a) => a.population ? /courier/.test(a.population) ? "courier" : "visitor" : a.anchor && units.has(a.anchor) ? "resident" : a.role ?? "occupant");
	const anchorOf = pop.actors.map((a) => a.anchor);
	const people = {
		resident: group.filter((g) => g === "resident").length,
		visitor: group.filter((g) => g === "visitor").length,
		courier: group.filter((g) => g === "courier").length
	};
	const trips = {};
	for (const a of pop.actors) {
		for (const g of a.agenda) if (g.activity !== void 0 && a.activity === void 0) trips[g.activity] = (trips[g.activity] ?? 0) + 1;
		if (a.activity) trips[a.activity] = (trips[a.activity] ?? 0) + 1;
	}
	const dw = events.filter((e) => e.kind === "dwell");
	const tagOfSpace = new Map(st.spaces.map((s) => [s.id, s.tag]));
	const peakOf = (ivs) => {
		const ev = ivs.flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
		let n = 0, best = 0, t = NaN;
		for (const [tt, d] of ev) {
			n += d;
			if (n > best) {
				best = n;
				t = tt;
			}
		}
		return {
			peak: best,
			t
		};
	};
	const spaces = st.spaces.map((s) => {
		const mine = dw.filter((d) => (s.kind === "zone" ? d.zone === s.id : d.room === s.id && d.zone === void 0) && group[d.actor] !== "occupant");
		const pk = peakOf(mine.map((d) => [d.t0, d.t1]));
		const want = dw.filter((d) => {
			const sid = d.zone ?? d.room, tag = tagOfSpace.get(sid);
			if (!tag || tag !== s.tag || group[d.actor] !== "resident") return false;
			const u = anchorOf[d.actor];
			return !!u && st.first[u]?.[tag] === s.id;
		});
		const dm = peakOf(want.map((d) => [d.t0, d.t1]));
		return {
			id: s.id,
			peak: pk.peak,
			peak_t: pk.t,
			demand: dm.peak,
			demand_t: dm.t,
			dwells: mine.length
		};
	});
	const liftKeys = new Set(plan.vertical_links.filter((v) => v.type === "elevator").flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
	const lift = /* @__PURE__ */ new Map();
	for (const e of events) if (e.kind === "queue" && liftKeys.has(e.queue)) {
		const k = `${group[e.actor] ?? "other"}|${Math.floor((start + e.t_join) / 3600)}`;
		(lift.get(k) ?? lift.set(k, []).get(k)).push(e.t_served - e.t_join);
	}
	const liftRows = [...lift].map(([k, ws]) => {
		const [population, h] = k.split("|");
		return {
			population,
			hour: Number(h),
			waits: ws.length,
			mean_s: ws.reduce((a, b) => a + b, 0) / ws.length,
			max_s: Math.max(...ws)
		};
	}).sort((a, b) => a.hour - b.hour || (a.population < b.population ? -1 : 1));
	const flows = /* @__PURE__ */ new Map(), arrivals = {}, unitDoor = {};
	const entranceDoor = new Map(plan.entrances.filter((e) => e.door).map((e) => [e.door, e.id]));
	const unitDoors = /* @__PURE__ */ new Map();
	for (const d of plan.doors) {
		const u = d.rooms.find((r) => units.has(r));
		if (u && isPassable(d)) unitDoors.set(d.id, u);
	}
	for (const e of events) if (e.kind === "door_crossing") {
		const k = `${e.door}|${group[e.actor] ?? "other"}`;
		flows.set(k, (flows.get(k) ?? 0) + 1);
		const ent = entranceDoor.get(e.door);
		if (ent && e.dir === "ba") arrivals[ent] = (arrivals[ent] ?? 0) + 1;
		const u = unitDoors.get(e.door);
		if (u) unitDoor[u] = (unitDoor[u] ?? 0) + 1;
	}
	const enc = /* @__PURE__ */ new Map();
	for (const e of events) if (e.kind === "encounter") {
		const g = grids[plan.levels.findIndex((l) => l.id === e.level)];
		const k = `${g && e.cell >= 0 && e.cell < g.room.length && g.room[e.cell] >= 0 ? plan.rooms[g.room[e.cell]].id : ""}|${e.encounter}`;
		enc.set(k, (enc.get(k) ?? 0) + 1);
	}
	return {
		spaces,
		lift: liftRows,
		flows: [...flows].map(([k, n]) => {
			const [door, population] = k.split("|");
			return {
				door,
				population,
				n
			};
		}).sort((a, b) => a.door < b.door ? -1 : a.door > b.door ? 1 : a.population < b.population ? -1 : 1),
		arrivals,
		unit_door_crossings: unitDoor,
		encounters: [...enc].map(([k, n]) => {
			const [room, kind] = k.split("|");
			return {
				room,
				kind,
				n
			};
		}).sort((a, b) => a.room < b.room ? -1 : a.room > b.room ? 1 : a.kind < b.kind ? -1 : 1),
		people,
		trips
	};
}
//#endregion
//#region packages/sim-core/src/metrics/held.ts
const HELD_BIN_S = 900;
var HeldRecorder = class {
	levels;
	actor;
	bins;
	interval_s;
	bin_s;
	constructor(levels, maxActors, duration_s, interval_s, bin_s = 900) {
		this.interval_s = interval_s;
		this.bin_s = bin_s;
		this.levels = levels.map((l) => ({
			id: l.id,
			x0: l.origin_xy[0],
			y0: l.origin_xy[1],
			cell_m: l.cell_m,
			cols: l.cols,
			rows: l.rows,
			s: new Float32Array(l.cols * l.rows)
		}));
		this.actor = new Float32Array(maxActors);
		this.bins = new Float64Array(Math.max(1, Math.ceil(duration_s / bin_s)));
	}
	/** One observation at sim time t of every actor. */
	observe(t, actors) {
		const bin = Math.min(this.bins.length - 1, Math.max(0, Math.floor(t / this.bin_s)));
		for (const a of actors) {
			if (a.state !== STATE.queued || a.q_kind !== Q.blocked) continue;
			const L = this.levels[a.level];
			if (!L) continue;
			const c = Math.floor((a.x - L.x0) / L.cell_m), r = Math.floor((a.y - L.y0) / L.cell_m);
			if (c >= 0 && r >= 0 && c < L.cols && r < L.rows) L.s[r * L.cols + c] += this.interval_s;
			this.actor[a.id] += this.interval_s;
			this.bins[bin] += this.interval_s;
		}
	}
	result() {
		return {
			version: 1,
			interval_s: this.interval_s,
			bin_s: this.bin_s,
			levels: this.levels,
			actor: this.actor,
			bins: this.bins
		};
	}
};
/** Typed-array buffers of a record (postMessage transfer list). */
const heldBuffers = (h) => [
	...h.levels.map((l) => l.s.buffer),
	h.actor.buffer,
	h.bins.buffer
];
function heldByRoom(plan, grids, h) {
	const by = /* @__PURE__ */ new Map();
	let total = 0;
	for (const L of h.levels) {
		const g = grids.find((x) => x.level === L.id);
		for (let i = 0; i < L.s.length; i++) {
			const s = L.s[i];
			if (!s) continue;
			total += s;
			const ri = g && g.nx === L.cols && g.ny === L.rows ? g.room[i] : -1, room = ri >= 0 ? plan.rooms[ri].id : null, k = `${L.id}:${room ?? ""}`;
			const b = by.get(k) ?? by.set(k, {
				room,
				level: L.id,
				s: 0
			}).get(k);
			b.s += s;
		}
	}
	let people = 0;
	for (const s of h.actor) if (s > 0) people++;
	return {
		total_s: total,
		rooms: [...by.values()].sort((a, b) => b.s - a.s || ((a.room ?? "") < (b.room ?? "") ? -1 : 1)),
		people,
		bins: [...h.bins],
		bin_s: h.bin_s
	};
}
//#endregion
//#region packages/sim-core/src/metrics/design.ts
/** Grids, graph and router exactly as `createSim` builds them for this plan and config (same walk cell, stair speed, lift timing). */
function designSpatial(plan, config) {
	const el = config.parameters.elevator;
	const presetInterval = el[config.preset === "residential" ? "residential" : "office"].interval_s;
	const { grids, graph } = buildSpatial(plan, {
		walk_cell_m: config.run.walk_cell_m,
		stair_free_mps: config.parameters.stair.free_mps,
		walk_mps: config.parameters.speed.free_mean_mps,
		elevator: {
			interval_s: presetInterval,
			wait_factor: el.wait_factor,
			...el.boarding
		}
	});
	return {
		grids,
		graph,
		router: new Router({
			plan,
			grids,
			graph
		}, config.parameters.speed.free_mean_mps, config.parameters.stair.free_mps)
	};
}
/**
* Anchors (A): every `desk` target in a room whose tag is an anchor tag (spec §1.4 role `anchor`: open-plan, cellular,
* unit, …); a `unit` room counts once, at the midpoint of its first door (as spec §11 "unit door → nearest elevator
* stop"); an anchor room with neither desks nor a unit door counts once at its centroid.
*/
function anchorsOf(plan) {
	const out = [];
	for (const r of plan.rooms) {
		if (TAG_DEFAULTS[r.tag]?.role !== "anchor") continue;
		if (r.tag === "unit") {
			const d = plan.doors.find((x) => x.rooms.includes(r.id));
			if (d) {
				out.push({
					id: r.id,
					level: r.level,
					point: mid(d.segment[0], d.segment[1]),
					room: r.id,
					kind: "unit-door"
				});
				continue;
			}
		}
		const desks = plan.targets.filter((t) => t.room === r.id && t.type === "desk");
		if (desks.length) for (const t of desks) out.push({
			id: t.id,
			level: t.level,
			point: t.point,
			room: r.id,
			kind: "desk"
		});
		else out.push({
			id: r.id,
			level: r.level,
			point: centroid(r.polygon),
			room: r.id,
			kind: "room-centroid"
		});
	}
	return out;
}
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
/**
* Time of a planned route at the mean free speed (no crowding): walk legs ÷ `speed.free_mean_mps`, stair legs at
* `stair.free_mps` (their `duration_s`), lift legs = door cycle + travel + the expected wait wait_factor × interval
* (spec §7 elevator edge cost; **A**: the expected, not the simulated, wait). m = walked + climbed length.
*/
function tripOf(route, config, graph) {
	const v = config.parameters.speed.free_mean_mps;
	let m = 0, s = 0, levels = 0;
	const via = [];
	for (const leg of route.legs) {
		if (leg.kind === "walk") {
			m += leg.length_m;
			s += leg.length_m / v;
			continue;
		}
		if (isCrossLeg(leg)) {
			s += leg.duration_s;
			continue;
		}
		levels++;
		via.push(leg.link);
		m += leg.length_m;
		s += leg.duration_s;
		if (leg.kind === "elevator") s += graph.edges.find((e) => e.via === leg.link && e.kind === "elevator")?.wait_s ?? 0;
	}
	return {
		m,
		s,
		levels,
		via
	};
}
const levelIdx = (plan, id) => plan.levels.findIndex((l) => l.id === id);
/** Best trip from p to any of the candidate points, exact routes with a straight-line lower bound to prune (A* + string pulling, §7). */
function nearestTrip(plan, config, sp, from, cands) {
	const v = config.parameters.speed.free_mean_mps, opts = {
		access: accessRank("occupant"),
		no_stair: false
	};
	const fi = levelIdx(plan, from.level);
	const ordered = cands.map((c) => ({
		c,
		lb: dist(from.point, c.point) / v
	})).sort((a, b) => a.lb - b.lb || (a.c.ref < b.c.ref ? -1 : 1));
	let best = null;
	for (const { c, lb } of ordered) {
		if (best && lb >= best.s) break;
		const r = sp.router.route({
			level: fi,
			p: from.point
		}, {
			level: levelIdx(plan, c.level),
			p: c.point
		}, opts);
		if (!r) continue;
		const t = tripOf(r, config, sp.graph);
		if (!best || t.s < best.s - 1e-9) best = {
			...t,
			ref: c.ref
		};
	}
	return best;
}
/** Mean, 90th percentile (nearest rank, A) and max; n = 0 ⇒ NaN. */
function distOf(xs) {
	if (!xs.length) return {
		n: 0,
		mean: NaN,
		p90: NaN,
		max: NaN
	};
	const s = [...xs].sort((a, b) => a - b);
	return {
		n: s.length,
		mean: s.reduce((a, b) => a + b, 0) / s.length,
		p90: s[Math.max(0, Math.ceil(.9 * s.length) - 1)],
		max: s[s.length - 1]
	};
}
function plateLength(plan, level) {
	const pts = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
	if (!pts.length) return 0;
	const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
	return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}
/** Walk distance and time from every anchor to the nearest stair stop, lift stop and core stop on its own level (geometry: no seed). */
function coreAccess(plan, config, sp = designSpatial(plan, config)) {
	const stops = (level, type) => plan.vertical_links.filter((v) => v.type === type).flatMap((v) => v.stops.filter((s) => s.level === level).map((s) => ({
		level,
		point: s.point,
		ref: v.id
	})));
	const exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]));
	const rows = anchorsOf(plan).map((a) => {
		const stair = nearestTrip(plan, config, sp, a, stops(a.level, "stair"));
		const lift = nearestTrip(plan, config, sp, a, stops(a.level, "elevator"));
		const core = !stair && !lift ? null : !lift || stair && stair.s <= lift.s ? {
			...stair,
			type: "stair"
		} : {
			...lift,
			type: "elevator"
		};
		const ex = exits.get(a.level) ?? [];
		const e = ex.length ? nearestTrip(plan, config, sp, a, ex.map((x) => ({
			level: a.level,
			point: x.point,
			ref: `${x.exit}|${x.threshold}`
		}))) : null;
		const exit = e ? {
			...e,
			ref: e.ref.slice(0, e.ref.indexOf("|")),
			door: e.ref.slice(e.ref.indexOf("|") + 1)
		} : null;
		return {
			anchor: a.id,
			level: a.level,
			point: a.point,
			room: a.room,
			stair,
			lift,
			core,
			crosses_plate: !!core && core.m > plateLength(plan, a.level) / 2,
			exit
		};
	});
	return {
		rows,
		levels: plan.levels.map((l) => {
			const rs = rows.filter((r) => r.level === l.id);
			const withCore = rs.filter((r) => r.core);
			return {
				level: l.id,
				anchors: rs.length,
				plate_len_m: plateLength(plan, l.id),
				core_s: distOf(withCore.map((r) => r.core.s)),
				core_m: distOf(withCore.map((r) => r.core.m)),
				stair_s: distOf(rs.filter((r) => r.stair).map((r) => r.stair.s)),
				lift_s: distOf(rs.filter((r) => r.lift).map((r) => r.lift.s)),
				crosses_plate_share: withCore.length ? withCore.filter((r) => r.crosses_plate).length / withCore.length : NaN,
				exit_m: distOf(rs.filter((r) => r.exit).map((r) => r.exit.m))
			};
		}).filter((l) => l.anchors > 0)
	};
}
/**
* Egress exit points of a level (spec §11 "Egress exit points"; owner 2026-10-20, item 8; generalised owner 2026-10-22,
* D1–D10, step 1, D4). An exit is an exit stair (`vertical_links[].exit`) or an entrance with resolved `exit` true
* (`isExit`: a street entrance by default). Points: every passable threshold of the room that holds an exit stair's stop
* on this level (`exit` = the link id), plus the outside threshold of every exit entrance on this level (`exit` = the
* entrance id). Each point is the threshold midpoint, or (A) a point 0.3 m off it on either side when the midpoint's walk
* cell is blocked (a threshold on a wall line can fall in a blocked cell). The route length to it is the travel distance
* to the exit the building code measures (NBC / VBBL 3.4.2.5).
*/
function exitPoints(plan, sp, level) {
	const out = [];
	const li = levelIdx(plan, level), g = sp.grids[li];
	const ok = (p) => {
		const c = g ? cellOfPt(g, p) : -1;
		return c >= 0 && g.walkable[c] === 1;
	};
	/** Midpoint, else 0.3 m off it: first the side away from `inner` (the approach), then the other. */
	const pointOf = (d, inner) => {
		const m = mid(d.segment[0], d.segment[1]), dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], len = Math.hypot(dx, dy) || 1;
		const nx = -dy / len, ny = dx / len;
		const off = [
			m,
			[m[0] + .3 * nx, m[1] + .3 * ny],
			[m[0] - .3 * nx, m[1] - .3 * ny]
		].slice(1).sort((p, q) => Number(roomAtCell(plan, g, p) === inner) - Number(roomAtCell(plan, g, q) === inner));
		return ok(m) ? m : off.find(ok);
	};
	for (const v of plan.vertical_links) {
		if (v.type !== "stair" || !v.exit) continue;
		const stop = v.stops.find((s) => s.level === level);
		if (!stop) continue;
		for (const d of plan.doors.filter((x) => x.level === level && isPassable(x) && x.rooms.includes(stop.room))) {
			const p = pointOf(d, stop.room);
			if (p) out.push({
				exit: v.id,
				threshold: d.id,
				point: p
			});
		}
	}
	for (const e of plan.entrances) {
		if (!e.door || !isExit(e)) continue;
		const d = plan.doors.find((x) => x.id === e.door);
		if (!d || d.level !== level || !isPassable(d) || d.rooms[1] !== "outside") continue;
		const p = pointOf(d, void 0);
		if (p) out.push({
			exit: e.id,
			threshold: d.id,
			point: p
		});
	}
	return out;
}
/** Exit-stair doors of a level (egress, item 8): the exit-stair part of `exitPoints` as `{link, door, point}` (kept for callers). */
function exitDoors(plan, sp, level) {
	const stairs = new Set(plan.vertical_links.map((v) => v.id));
	return exitPoints(plan, sp, level).filter((x) => stairs.has(x.exit)).map((x) => ({
		link: x.exit,
		door: x.threshold,
		point: x.point
	}));
}
function cellOfPt(g, p) {
	const i = Math.floor((p[0] - g.x0) / g.cell), j = Math.floor((p[1] - g.y0) / g.cell);
	return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
}
function roomAtCell(plan, g, p) {
	const c = g ? cellOfPt(g, p) : -1;
	return c >= 0 && g.room[c] >= 0 ? plan.rooms[g.room[c]].id : void 0;
}
/** Programme tags treated as amenities for walk-time catchments (A; whichever of them the plan has). */
const AMENITY_TAGS = [
	"cafe-kitchen",
	"wc",
	"meeting",
	"print-aux",
	"amenity",
	"parcel-room"
];
/**
* Per amenity tag present in the plan: from every anchor, the trip to the nearest room of that tag (any level; the
* destination is the room's nearest target, else its centroid). Geometry only (no seed).
*/
function amenityAccess(plan, config, sp = designSpatial(plan, config), tags = AMENITY_TAGS) {
	const anchors = anchorsOf(plan);
	const out = [];
	for (const tag of tags) {
		const rooms = plan.rooms.filter((r) => r.tag === tag);
		if (!rooms.length) continue;
		const cands = rooms.flatMap((r) => {
			const ts = plan.targets.filter((t) => t.room === r.id);
			return ts.length ? ts.map((t) => ({
				level: r.level,
				point: t.point,
				ref: r.id
			})) : [{
				level: r.level,
				point: centroid(r.polygon),
				ref: r.id
			}];
		});
		const rows = anchors.map((a) => {
			const byRoom = /* @__PURE__ */ new Map();
			for (const c of cands) {
				const k = byRoom.get(c.ref);
				const d = c.level === a.level ? dist(a.point, c.point) : Infinity;
				if (!k || d < (k.level === a.level ? dist(a.point, k.point) : Infinity)) byRoom.set(c.ref, c);
			}
			return {
				anchor: a.id,
				level: a.level,
				point: a.point,
				trip: nearestTrip(plan, config, sp, a, [...byRoom.values()])
			};
		});
		const ok = rows.filter((r) => r.trip);
		out.push({
			tag,
			rooms: rooms.map((r) => r.id),
			rows,
			s: distOf(ok.map((r) => r.trip.s)),
			m: distOf(ok.map((r) => r.trip.m)),
			other_level_share: ok.length ? ok.filter((r) => r.trip.levels > 0).length / ok.length : NaN,
			unreachable: rows.length - ok.length
		});
	}
	return out;
}
/** Per room: peak occupancy (run record) against the plan capacity (spec §1.4 density rule); ratio > 1 = over capacity. */
function crowding(plan, record) {
	return plan.rooms.map((r) => {
		const ps = record.summary.per_space[r.id];
		const peak = ps?.peak_occupancy ?? 0;
		return {
			room: r.id,
			tag: r.tag,
			level: r.level,
			peak,
			capacity: r.capacity,
			ratio: r.capacity > 0 ? peak / r.capacity : NaN,
			time_of_use_s: ps?.time_of_use_s ?? 0
		};
	});
}
/** Locate a queue id in the plan; null when the id is not a door, stair, lift stop or service point of this plan. */
function elementOf(plan, id) {
	const d = plan.doors.find((x) => x.id === id);
	if (d) return {
		kind: "door",
		label: `door ${d.id}`,
		at: [{
			level: d.level,
			point: mid(d.segment[0], d.segment[1])
		}],
		width_m: d.width_m
	};
	const sp = plan.service_points.find((x) => x.id === id);
	if (sp) {
		const t = plan.targets.find((x) => x.id === sp.target);
		return {
			kind: "service",
			label: `service point ${sp.id}`,
			at: t ? [{
				level: t.level,
				point: t.point
			}] : []
		};
	}
	const v = plan.vertical_links.find((x) => x.id === id);
	if (v && v.type !== "ramp") return {
		kind: "stair",
		label: `${v.type} ${v.id}`,
		at: v.stops.map((s) => ({
			level: s.level,
			point: s.point
		})),
		width_m: v.stair?.width_m
	};
	const k = id.lastIndexOf(":");
	if (k > 0) {
		const lv = plan.vertical_links.find((x) => x.id === id.slice(0, k) && x.type === "elevator"), level = id.slice(k + 1);
		const s = lv?.stops.find((x) => x.level === level);
		if (lv && s) return {
			kind: "lift",
			label: `lift ${lv.id} at ${level}`,
			at: [{
				level,
				point: s.point
			}]
		};
	}
	return null;
}
/** Time lost queueing per element from the `queue` records whose join time lies in [t0, t1) (default: whole run), largest first. */
function elementDelays(plan, events, span = {
	t0_s: -Infinity,
	t1_s: Infinity
}) {
	const by = /* @__PURE__ */ new Map();
	for (const e of events) if (e.kind === "queue" && e.t_join >= span.t0_s && e.t_join < span.t1_s) (by.get(e.queue) ?? by.set(e.queue, []).get(e.queue)).push(e);
	const out = [];
	for (const [id, qs] of by) {
		const el = elementOf(plan, id);
		if (!el) continue;
		const w = qs.map((q) => q.t_served - q.t_join).sort((a, b) => a - b);
		const delay = w.reduce((s, x) => s + x, 0);
		const ev = qs.flatMap((q) => q.t_served > q.t_join ? [[q.t_join, 1], [q.t_served, -1]] : []).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
		let n = 0, max = 0, maxT = NaN;
		for (const [t, d] of ev) {
			n += d;
			if (n > max) {
				max = n;
				maxT = t;
			}
		}
		out.push({
			id,
			...el,
			waits: w.length,
			delay_ps: delay,
			mean_s: delay / w.length,
			p95_s: w[Math.max(0, Math.ceil(.95 * w.length) - 1)],
			max_queue: max,
			max_queue_t: maxT
		});
	}
	return out.sort((a, b) => b.delay_ps - a.delay_ps || (a.id < b.id ? -1 : 1));
}
/**
* Vertical trips (**A**, derived from the log): an actor's trip changes level where two of its consecutive
* `door_crossing` records are on different levels; it is a lift trip when that actor has a lift-stop `queue` record
* (every boarding writes one) joined between the two crossings, otherwise a stair trip. Ramp entry/exit records split
* this inference at their real landing levels and explicitly exclude the ramp itself. Lift wait from queue records.
*/
function verticalUse(plan, events) {
	const doorLevel = new Map(plan.doors.map((d) => [d.id, d.level]));
	const liftKeys = new Set(plan.vertical_links.filter((v) => v.type === "elevator").flatMap((v) => v.stops.map((s) => `${v.id}:${s.level}`)));
	const crossings = /* @__PURE__ */ new Map(), boards = /* @__PURE__ */ new Map();
	const rampActors = /* @__PURE__ */ new Set();
	const waits = [];
	for (const [order, e] of events.entries()) {
		if (e.kind === "door_crossing") (crossings.get(e.actor) ?? crossings.set(e.actor, []).get(e.actor)).push({
			t: e.t,
			order,
			level: doorLevel.get(e.door) ?? ""
		});
		if (e.kind === "ramp_traversal") {
			rampActors.add(e.actor);
			(crossings.get(e.actor) ?? crossings.set(e.actor, []).get(e.actor)).push({
				t: e.t0,
				order,
				level: e.from_level
			}, {
				t: e.t1,
				order,
				level: e.to_level,
				ramp_from: e.from_level
			});
		}
		if (e.kind === "queue" && liftKeys.has(e.queue)) {
			(boards.get(e.actor) ?? boards.set(e.actor, []).get(e.actor)).push({
				t: e.t_join,
				order
			});
			waits.push(e.t_served - e.t_join);
		}
	}
	let lift = 0, stair = 0;
	for (const [actor, cs] of crossings) {
		const ramp = rampActors.has(actor);
		if (!ramp) cs.sort((a, b) => a.t - b.t);
		const bs = boards.get(actor) ?? [];
		for (let i = 1; i < cs.length; i++) {
			if (cs[i].level === cs[i - 1].level) continue;
			if (cs[i].ramp_from === cs[i - 1].level) continue;
			if (bs.some((b) => ramp ? b.order >= cs[i - 1].order && b.order <= cs[i].order : b.t >= cs[i - 1].t && b.t <= cs[i].t)) lift++;
			else stair++;
		}
	}
	const d = distOf(waits), s = [...waits].sort((a, b) => a - b);
	return {
		lift_trips: lift,
		stair_trips: stair,
		stair_share: lift + stair ? stair / (lift + stair) : NaN,
		lift_wait: {
			...d,
			p95: s.length ? s[Math.max(0, Math.ceil(.95 * s.length) - 1)] : NaN
		}
	};
}
function roomCategory(tag, isCirculation) {
	if (isCirculation) return "circulation";
	if (tag === "meeting") return "meeting";
	if (TAG_DEFAULTS[tag]?.role === "anchor") return "workspace";
	if (AMENITY_TAGS.includes(tag)) return "amenity";
	return "other";
}
const ENCOUNTER_KINDS = [
	"planned",
	"chance",
	"copresence"
];
/** Encounter episodes (planned, chance, co-presence) counted where they started: per walk-grid cell, per room category. */
function locatedEncounters(plan, grids, events, record) {
	const cells = /* @__PURE__ */ new Map();
	const zero = () => ({
		planned: 0,
		chance: 0,
		copresence: 0
	});
	const totals = zero();
	const by_category = {
		circulation: zero(),
		workspace: zero(),
		amenity: zero(),
		meeting: zero(),
		other: zero()
	};
	for (const e of events) {
		if (e.kind !== "encounter" || !ENCOUNTER_KINDS.includes(e.encounter)) continue;
		const k = e.encounter;
		totals[k]++;
		const g = grids.find((x) => x.level === e.level);
		if (!g || e.cell < 0 || e.cell >= g.nx * g.ny) continue;
		const key = `${e.level}:${e.cell}`;
		let c = cells.get(key);
		if (!c) {
			const ri = g.room[e.cell], room = ri >= 0 ? plan.rooms[ri] : void 0;
			c = {
				level: e.level,
				cell: e.cell,
				x: g.x0 + (e.cell % g.nx + .5) * g.cell,
				y: g.y0 + (Math.floor(e.cell / g.nx) + .5) * g.cell,
				room: room?.id ?? null,
				category: room ? roomCategory(room.tag, room.is_circulation) : null,
				...zero()
			};
			cells.set(key, c);
		}
		c[k]++;
		if (c.category) by_category[c.category][k]++;
	}
	const person_hours = record ? Object.values(record.summary.per_space).reduce((s, r) => s + r.mean_occupancy, 0) * record.duration_s / 3600 : NaN;
	return {
		cells: [...cells.values()].sort((a, b) => a.level < b.level ? -1 : a.level > b.level ? 1 : a.cell - b.cell),
		totals,
		by_category,
		person_hours
	};
}
function egressPlaces(plan, config, sp = designSpatial(plan, config)) {
	const exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]));
	const tripTo = (level, point) => {
		const ex = exits.get(level) ?? [];
		if (!ex.length) return null;
		const e = nearestTrip(plan, config, sp, {
			level,
			point
		}, ex.map((x) => ({
			level,
			point: x.point,
			ref: `${x.exit}|${x.threshold}`
		})));
		return e ? {
			...e,
			ref: e.ref.slice(0, e.ref.indexOf("|")),
			door: e.ref.slice(e.ref.indexOf("|") + 1)
		} : null;
	};
	const progs = programmesOf(plan, config);
	const out = [];
	if (progs.includes("office") || !progs.includes("residential")) {
		const deskLevels = new Set(anchorsOf(plan).filter((a) => a.kind === "desk").map((a) => a.level));
		for (const t of plan.targets) if (!deskLevels.has(t.level) && (exits.get(t.level)?.length ?? 0) > 0) out.push({
			target: t.id,
			level: t.level,
			room: t.room,
			point: t.point,
			type: t.type,
			exit: tripTo(t.level, t.point)
		});
	}
	if (progs.includes("residential")) for (const o of residentialOrigins(plan, config, sp, exits)) out.push({
		target: o.ref,
		level: o.level,
		room: o.room,
		point: o.point,
		type: o.kind,
		exit: tripTo(o.level, o.point)
	});
	return out;
}
/** Tags of the shared rooms whose farthest point is a residential egress origin (§11 "Residential egress origins"). */
const SHARED_EGRESS_TAGS = [
	"parcel-room",
	"laundry",
	"garbage-room",
	"bike-room",
	"storage",
	"amenity"
];
/**
* Residential egress origins (spec §11, owner 2026-10-22, D1–D10, step 3; owner 2026-10-24 answer (3)):
* - unit entry doors: every passable threshold joining a unit to a non-unit room, at its midpoint, else 0.3 m off it toward
*   the unit when the midpoint's walk cell is blocked (the `exitPoints` rule);
* - shared rooms (and programme zones) tagged parcel-room, laundry, garbage-room, bike-room, storage or amenity: the
*   walkable cell centre whose route to the nearest exit point on its level is longest (ties: lower x, then lower y). Routes
*   are the exact walk-grid routes; an octile distance field over the grid orders the cells and bounds the search (a route
*   is never longer than its octile path). On a level with no exit point the origin is the walkable cell nearest the
*   space's centroid (A) and is listed "no exit on this level" (exit null; never 0, never dropped).
*/
function residentialOrigins(plan, config, sp, exits = new Map(plan.levels.map((l) => [l.id, exitPoints(plan, sp, l.id)]))) {
	const out = [];
	const units = new Set(plan.rooms.filter((r) => r.tag === "unit").map((r) => r.id));
	for (const u of plan.rooms.filter((r) => r.tag === "unit")) {
		const g = sp.grids[levelIdx(plan, u.level)];
		for (const d of plan.doors.filter((x) => x.level === u.level && isPassable(x) && x.rooms.includes(u.id) && x.rooms.some((r) => r !== u.id && r !== "outside" && !units.has(r)))) {
			const m = mid(d.segment[0], d.segment[1]);
			let p = m;
			if (!walkableAt(g, m)) {
				const dx = d.segment[1][0] - d.segment[0][0], dy = d.segment[1][1] - d.segment[0][1], len = Math.hypot(dx, dy) || 1;
				const cands = [[m[0] + .3 * (-dy / len), m[1] + .3 * (dx / len)], [m[0] - .3 * (-dy / len), m[1] - .3 * (dx / len)]];
				p = cands.find((q) => walkableAt(g, q) && pointInPolygon(q, u.polygon)) ?? cands.find((q) => walkableAt(g, q));
			}
			if (p) out.push({
				level: u.level,
				point: p,
				room: u.id,
				kind: "unit-door",
				ref: d.id
			});
		}
	}
	const spaces = [];
	plan.rooms.forEach((r, i) => {
		if (SHARED_EGRESS_TAGS.includes(r.tag)) spaces.push({
			id: r.id,
			room: i,
			level: r.level,
			poly: null
		});
	});
	for (const z of plan.zones) if (z.programme && SHARED_EGRESS_TAGS.includes(z.programme)) spaces.push({
		id: z.id,
		room: plan.rooms.findIndex((r) => r.id === z.room),
		level: z.level,
		poly: z.polygon
	});
	const fields = /* @__PURE__ */ new Map();
	config.parameters.speed.free_mean_mps;
	const opts = {
		access: accessRank("occupant"),
		no_stair: false
	};
	for (const s of spaces) {
		if (s.room < 0) continue;
		const li = levelIdx(plan, s.level), g = sp.grids[li];
		if (!g) continue;
		const cells = [];
		for (let c = 0; c < g.walkable.length; c++) if (g.walkable[c] === 1 && g.room[c] === s.room && (!s.poly || pointInPolygon(centre(g, c), s.poly))) cells.push(c);
		if (!cells.length) continue;
		const ex = exits.get(s.level) ?? [];
		const roomId = plan.rooms[s.room].id;
		if (!ex.length) {
			const c0 = centroid(s.poly ?? plan.rooms[s.room].polygon);
			const best = cells.map((c) => ({
				c,
				d: dist(centre(g, c), c0)
			})).sort((a, b) => a.d - b.d || a.c - b.c)[0];
			out.push({
				level: s.level,
				point: centre(g, best.c),
				room: roomId,
				kind: "shared",
				ref: s.id
			});
			continue;
		}
		let field = fields.get(s.level);
		if (!field) {
			field = octileField(g, ex.map((x) => x.point));
			fields.set(s.level, field);
		}
		const order = cells.filter((c) => Number.isFinite(field[c])).sort((a, b) => field[b] - field[a] || a - b);
		let best = null;
		for (const c of order) {
			if (best && field[c] < best.m - 1e-9) break;
			const p = centre(g, c);
			let m = Infinity;
			for (const x of ex) {
				const r = sp.router.route({
					level: li,
					p
				}, {
					level: li,
					p: x.point
				}, opts);
				if (r) m = Math.min(m, tripOf(r, config, sp.graph).m);
			}
			if (!Number.isFinite(m)) continue;
			if (!best || m > best.m + 1e-9 || Math.abs(m - best.m) <= 1e-9 && (p[0] < best.p[0] || p[0] === best.p[0] && p[1] < best.p[1])) best = {
				p,
				m
			};
		}
		if (best) out.push({
			level: s.level,
			point: best.p,
			room: roomId,
			kind: "shared",
			ref: s.id
		});
	}
	return out;
}
const walkableAt = (g, p) => {
	if (!g) return false;
	const c = cellOfPt(g, p);
	return c >= 0 && g.walkable[c] === 1;
};
/** Octile walk distance [m] from the nearest of the source points to every cell (multi-source Dijkstra on the legal moves). */
function octileField(g, sources) {
	const d = new Float64Array(g.nx * g.ny).fill(Infinity);
	const heap = [];
	const push = (k, c) => {
		heap.push([k, c]);
		for (let i = heap.length - 1; i > 0;) {
			const p = i - 1 >> 1;
			if (heap[p][0] <= heap[i][0]) break;
			[heap[p], heap[i]] = [heap[i], heap[p]];
			i = p;
		}
	};
	const pop = () => {
		const top = heap[0], last = heap.pop();
		if (heap.length) {
			heap[0] = last;
			for (let i = 0;;) {
				const l = 2 * i + 1, r = l + 1;
				let m = i;
				if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
				if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
				if (m === i) break;
				[heap[m], heap[i]] = [heap[i], heap[m]];
				i = m;
			}
		}
		return top;
	};
	for (const p of sources) {
		const c = cellOfPt(g, p);
		if (c >= 0) {
			const k = dist(p, centre(g, c));
			if (k < d[c]) {
				d[c] = k;
				push(k, c);
			}
		}
	}
	while (heap.length) {
		const [k, c] = pop();
		if (k > d[c]) continue;
		const x = c % g.nx, y = (c - x) / g.nx;
		for (let i = 0; i < DIRS.length; i++) {
			if (!(g.nbr[c] >> i & 1)) continue;
			const [dx, dy] = DIRS[i], n = (y + dy) * g.nx + (x + dx);
			const nk = k + g.cell * (dx && dy ? Math.SQRT2 : 1);
			if (nk < d[n]) {
				d[n] = nk;
				push(nk, n);
			}
		}
	}
	return d;
}
function designStatic(plan, config, sp = designSpatial(plan, config)) {
	const res = programmesOf(plan, config).includes("residential") ? residentialStatic(plan, config, sp) : void 0;
	return {
		anchors: anchorsOf(plan),
		core: coreAccess(plan, config, sp),
		amenity: amenityAccess(plan, config, sp),
		places: egressPlaces(plan, config, sp),
		...res ? { residential: res } : {}
	};
}
/**
* People who arrived (P6 visual review round 3, R3-FIX3): the number of distinct actor ids with at least one record in
* the seed's event log (door crossings, dwells, queues, encounter pairs, event participants). A lunch re-entry or a
* second visit counts once; a generated no-show (never in the log) not at all, unlike `population.arrived` (entries,
* re-entries included) and `population.generated` (no-shows included). The per-person denominator of the scorecard.
*/
function arrivedDistinct(events) {
	const ids = /* @__PURE__ */ new Set();
	for (const e of events) if (e.kind === "door_crossing" || e.kind === "dwell" || e.kind === "queue") ids.add(e.actor);
	else if (e.kind === "encounter") {
		ids.add(e.a);
		ids.add(e.b);
	} else if (e.kind === "event") for (const p of e.participants) ids.add(p);
	return ids.size;
}
function designRun(plan, grids, record, events, held, config, res) {
	return {
		seed: record.seed,
		delays: elementDelays(plan, events),
		vertical: verticalUse(plan, events),
		encounters: locatedEncounters(plan, grids, events, record),
		crowding: crowding(plan, record),
		metrics: { ...record.summary.metrics },
		arrived_distinct: arrivedDistinct(events),
		...held ? { held: heldByRoom(plan, grids, held) } : {},
		...config && res ? { residential: residentialRun(plan, config, grids, res, record, events) } : {}
	};
}
//#endregion
//#region packages/sim-core/src/metrics/flow.ts
const FLOW_CELL_M = 2;
const FLOW_BIN_S = 300;
const SECTORS = 8;
const TRANSIT$1 = (s) => s >= 1 && s <= 5 || s === 8;
const DWELL$1 = (s) => s === 6 || s === 7;
const WALKS = (s) => s === 1 || s === 2 || s === 3 || s === 5;
const sectorOf = (dx, dy) => (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8 + 8) % 8;
/** Records directional cell entries and trips from successive observations of all actors. */
var MovementRecorder = class {
	cell_m;
	bin_s;
	nbins;
	levels;
	walk;
	lastLv;
	lastX;
	lastY;
	lastS;
	lastCell;
	open;
	oT0;
	oLv;
	oX;
	oY;
	oVX;
	oVY;
	oP;
	oFrom;
	tr = Array.from({ length: 15 }, () => []);
	constructor(levels, maxActors, duration_s, opts = {}) {
		this.cell_m = opts.cell_m ?? 2;
		this.bin_s = opts.bin_s ?? 300;
		this.nbins = Math.max(1, Math.ceil(duration_s / this.bin_s));
		this.levels = levels.map((l) => {
			const cols = Math.max(1, Math.ceil(l.cols * l.cell_m / this.cell_m)), rows = Math.max(1, Math.ceil(l.rows * l.cell_m / this.cell_m));
			return {
				id: l.id,
				x0: l.origin_xy[0],
				y0: l.origin_xy[1],
				cols,
				rows,
				counts: new Uint16Array(this.nbins * cols * rows * 8),
				dir: new Float32Array(cols * rows * 8 * 2),
				pos: new Float32Array(cols * rows * 8 * 2),
				tot: new Float32Array(cols * rows * 8)
			};
		});
		this.walk = new Float64Array(this.nbins);
		const M = maxActors;
		this.lastLv = new Int16Array(M).fill(-1);
		this.lastX = new Float64Array(M);
		this.lastY = new Float64Array(M);
		this.lastS = new Uint8Array(M);
		this.lastCell = new Int32Array(M).fill(-1);
		this.open = new Uint8Array(M);
		this.oT0 = new Float64Array(M);
		this.oLv = new Int16Array(M);
		this.oX = new Float64Array(M);
		this.oY = new Float64Array(M);
		this.oVX = new Float64Array(M);
		this.oVY = new Float64Array(M);
		this.oP = new Uint8Array(M);
		this.oFrom = new Uint8Array(M);
	}
	cellOf(L, x, y) {
		const c = Math.floor((x - L.x0) / this.cell_m), r = Math.floor((y - L.y0) / this.cell_m);
		return c < 0 || r < 0 || c >= L.cols || r >= L.rows ? -1 : r * L.cols + c;
	}
	/** Count the cells entered along p → q (grid traversal), heading of the move. */
	traverse(L, id, x0, y0, x1, y1, bin) {
		const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
		if (len < 1e-6) return;
		const k = sectorOf(dx, dy), ux = dx / len, uy = dy / len, C = this.cell_m;
		let cx = Math.floor((x0 - L.x0) / C), cy = Math.floor((y0 - L.y0) / C);
		const ex = Math.floor((x1 - L.x0) / C), ey = Math.floor((y1 - L.y0) / C);
		const sx = Math.sign(dx), sy = Math.sign(dy);
		const tdx = sx ? C / Math.abs(dx) : Infinity, tdy = sy ? C / Math.abs(dy) : Infinity;
		let tmx = sx > 0 ? ((cx + 1) * C + L.x0 - x0) / dx : sx < 0 ? (cx * C + L.x0 - x0) / dx : Infinity;
		let tmy = sy > 0 ? ((cy + 1) * C + L.y0 - y0) / dy : sy < 0 ? (cy * C + L.y0 - y0) / dy : Infinity;
		const enter = (c, r, tIn) => {
			if (c < 0 || r < 0 || c >= L.cols || r >= L.rows) {
				this.lastCell[id] = -1;
				return;
			}
			const cell = r * L.cols + c;
			if (cell === this.lastCell[id]) return;
			this.lastCell[id] = cell;
			const o = (bin * L.cols * L.rows + cell) * 8 + k;
			if (L.counts[o] < 65535) L.counts[o]++;
			const j = cell * 8 + k, tm = (tIn + Math.min(tmx, tmy, 1)) / 2;
			L.dir[j * 2] += ux;
			L.dir[j * 2 + 1] += uy;
			L.pos[j * 2] += x0 + dx * tm;
			L.pos[j * 2 + 1] += y0 + dy * tm;
			L.tot[j]++;
			this.walk[bin]++;
		};
		enter(cx, cy, 0);
		const steps = Math.abs(ex - cx) + Math.abs(ey - cy);
		for (let i = 0; i < steps; i++) {
			let tIn;
			if (tmx < tmy ? cx !== ex : cy === ey) {
				tIn = tmx;
				cx += sx;
				tmx += tdx;
			} else {
				tIn = tmy;
				cy += sy;
				tmy += tdy;
			}
			enter(cx, cy, Math.min(1, tIn));
		}
	}
	/** One observation at sim time t of every actor (`purposes[id]` from `purposeOf`). */
	observe(t, actors, purposes) {
		const bin = Math.min(this.nbins - 1, Math.max(0, Math.floor(t / this.bin_s)));
		for (const a of actors) {
			const id = a.id, s = a.state, ps = this.lastS[id], lv = a.level;
			if (s === 0) {
				if (this.open[id] && this.lastLv[id] >= 0) this.closeTrip(id, t, this.lastLv[id], this.lastX[id], this.lastY[id], 1);
				this.lastS[id] = 0;
				this.lastLv[id] = -1;
				this.lastCell[id] = -1;
				continue;
			}
			const L = this.levels[lv];
			if (L && this.lastLv[id] === lv && WALKS(s) && ps !== 0 && ps !== 8) this.traverse(L, id, this.lastX[id], this.lastY[id], a.x, a.y, bin);
			else if (L) this.lastCell[id] = this.cellOf(L, a.x, a.y);
			if (TRANSIT$1(s)) {
				if (!this.open[id]) {
					const fromDwell = DWELL$1(ps) && this.lastLv[id] >= 0;
					this.open[id] = 1;
					this.oT0[id] = t;
					this.oFrom[id] = fromDwell ? 0 : 1;
					this.oP[id] = 0;
					this.oLv[id] = fromDwell ? this.lastLv[id] : lv;
					this.oX[id] = fromDwell ? this.lastX[id] : a.x;
					this.oY[id] = fromDwell ? this.lastY[id] : a.y;
					this.oVX[id] = this.oX[id];
					this.oVY[id] = this.oY[id];
				}
				const p = purposes[id];
				if (p !== PURPOSE.none && p !== PURPOSE.core) this.oP[id] = p;
				if (s !== 8 && lv === this.oLv[id]) {
					this.oVX[id] = a.x;
					this.oVY[id] = a.y;
				}
			} else if (DWELL$1(s) && this.open[id]) this.closeTrip(id, t, lv, a.x, a.y, 0);
			this.lastS[id] = s;
			this.lastLv[id] = lv;
			this.lastX[id] = a.x;
			this.lastY[id] = a.y;
		}
	}
	closeTrip(id, t, lv, x, y, end) {
		this.open[id] = 0;
		[
			id,
			end === 1 ? PURPOSE.out : this.oP[id] || PURPOSE.core,
			this.oFrom[id],
			end,
			this.oT0[id],
			t,
			this.oLv[id],
			this.oX[id],
			this.oY[id],
			lv,
			x,
			y,
			this.oVX[id],
			this.oVY[id]
		].forEach((v, i) => this.tr[i].push(v));
	}
	result() {
		const c = this.tr;
		const trips = {
			n: c[0].length,
			actor: Uint16Array.from(c[0]),
			purpose: Uint8Array.from(c[1]),
			from: Uint8Array.from(c[2]),
			end: Uint8Array.from(c[3]),
			t0: Float32Array.from(c[4]),
			t1: Float32Array.from(c[5]),
			lv0: Uint8Array.from(c[6]),
			x0: Float32Array.from(c[7]),
			y0: Float32Array.from(c[8]),
			lv1: Uint8Array.from(c[9]),
			x1: Float32Array.from(c[10]),
			y1: Float32Array.from(c[11]),
			vx: Float32Array.from(c[12]),
			vy: Float32Array.from(c[13])
		};
		return {
			version: 1,
			cell_m: this.cell_m,
			bin_s: this.bin_s,
			nbins: this.nbins,
			levels: this.levels,
			walk: this.walk,
			trips
		};
	}
};
/** Typed-array buffers of a record (postMessage transfer list). */
function movementBuffers(m) {
	const t = m.trips;
	return [
		...m.levels.flatMap((l) => [
			l.counts.buffer,
			l.dir.buffer,
			l.pos.buffer,
			l.tot.buffer
		]),
		m.walk.buffer,
		...[
			t.actor,
			t.purpose,
			t.from,
			t.end,
			t.t0,
			t.t1,
			t.lv0,
			t.x0,
			t.y0,
			t.lv1,
			t.x1,
			t.y1,
			t.vx,
			t.vy
		].map((a) => a.buffer)
	];
}
/** Bins [b0, b1) covering sim time [t0, t1) (whole bins). */
const binsOf = (m, t0, t1) => [Math.max(0, Math.floor(t0 / m.bin_s + 1e-9)), Math.min(m.nbins, Math.ceil(t1 / m.bin_s - 1e-9))];
/**
* Peak hour (A): the `span_s` window (whole bins, sliding by one bin) with the most walking (cell entries summed over
* levels), maximising the MEAN over the given runs, so every run of a set is read over the same clock window.
*/
function peakWindow(walks, bin_s, span_s = 3600) {
	const n = walks[0]?.length ?? 0, w = Math.max(1, Math.round(span_s / bin_s));
	if (n <= w) return {
		b0: 0,
		b1: n,
		t0: 0,
		t1: n * bin_s
	};
	let best = -1, b0 = 0;
	for (let b = 0; b + w <= n; b++) {
		let s = 0;
		for (const x of walks) for (let k = b; k < b + w; k++) s += x[k];
		if (s > best + 1e-9) {
			best = s;
			b0 = b;
		}
	}
	return {
		b0,
		b1: b0 + w,
		t0: b0 * bin_s,
		t1: (b0 + w) * bin_s
	};
}
/** Cell entries per [cell][sector] summed over bins [b0, b1). */
function sectorCounts(L, nbins, b0, b1) {
	const per = L.cols * L.rows * 8, out = new Float64Array(per);
	for (let b = Math.max(0, b0); b < Math.min(nbins, b1); b++) {
		const o = b * per;
		for (let i = 0; i < per; i++) out[i] += L.counts[o + i];
	}
	return out;
}
/** Door crossings in [t0, t1) per door: ab = into room b (rooms[1]), ba = into room a (rooms[0]) (fsm door_crossing rule). */
function doorFlows(events, t0, t1) {
	const out = /* @__PURE__ */ new Map();
	for (const e of events) {
		if (e.kind !== "door_crossing" || e.t < t0 || e.t >= t1) continue;
		const d = out.get(e.door) ?? out.set(e.door, {
			ab: 0,
			ba: 0
		}).get(e.door);
		d[e.dir]++;
	}
	return out;
}
/** Tile size for desk zones (A): a quarter of the longest plate side, clamped to 8–16 m. */
function zoneTile(plan) {
	let side = 0;
	for (const l of plan.levels) {
		const ps = plan.rooms.filter((r) => r.level === l.id).flatMap((r) => r.polygon);
		if (!ps.length) continue;
		const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
		side = Math.max(side, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
	}
	return Math.max(8, Math.min(16, side / 4));
}
const levelOrigin = (plan, level) => {
	const ps = plan.rooms.filter((r) => r.level === level).flatMap((r) => r.polygon);
	return ps.length ? [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1]))] : [0, 0];
};
/**
* Desk zones (A): desks (anchor targets: spec §1.4 anchor rooms) grouped by square tiles of `zoneTile` metres from the
* level's lower-left corner; the zone point is the mean of its desks. Open-plan bays and groups of cellular offices both
* become zones of comparable size; a zone never spans levels.
*/
function deskZones(plan) {
	const tile = zoneTile(plan), byKey = /* @__PURE__ */ new Map();
	const origins = new Map(plan.levels.map((l) => [l.id, levelOrigin(plan, l.id)]));
	const keyOf = (level, p) => {
		const o = origins.get(level) ?? [0, 0], t = [Math.floor((p[0] - o[0]) / tile), Math.floor((p[1] - o[1]) / tile)];
		return [`${level}:${t[0]},${t[1]}`, t];
	};
	for (const a of anchorsOf(plan)) {
		const [k, t] = keyOf(a.level, a.point);
		const z = byKey.get(k) ?? byKey.set(k, {
			level: a.level,
			sx: 0,
			sy: 0,
			n: 0,
			t
		}).get(k);
		z.sx += a.point[0];
		z.sy += a.point[1];
		z.n++;
	}
	const zones = [...byKey.entries()].map(([id, z]) => ({
		id,
		level: z.level,
		point: [z.sx / z.n, z.sy / z.n],
		desks: z.n,
		tile: z.t
	}));
	const map = new Map(zones.map((z) => [z.id, z]));
	return {
		zones,
		tile,
		zoneAt: (level, p) => map.get(keyOf(level, p)[0])
	};
}
/**
* Assign every trip to a ribbon (zone → destination), once per run (A): a trip counts when it starts from a dwell inside
* an anchor room (spec §1.4 role anchor: a desk zone) and ends outside the anchor rooms (café, WC, meeting, core / out
* …); desk → desk trips are not ribbons. Trips that leave the floor or change level are grouped by the room they last
* pass on the start level (the core they use), so each ribbon ends at one place.
*/
function ribbonIndex(plan, m, zones = deskZones(plan)) {
	const T = m.trips, out = /* @__PURE__ */ new Map();
	const tripKey = new Int32Array(T.n).fill(-1);
	const lv = (i) => plan.levels[i]?.id ?? "";
	const roomAt = (level, p) => plan.rooms.find((r) => r.level === level && pointInPolygon(p, r.polygon));
	for (let i = 0; i < T.n; i++) {
		if (T.from[i] !== 0) continue;
		const L0 = lv(T.lv0[i]), p0 = [T.x0[i], T.y0[i]];
		const r0 = roomAt(L0, p0);
		if (!r0 || TAG_DEFAULTS[r0.tag]?.role !== "anchor") continue;
		const z = zones.zoneAt(L0, p0);
		if (!z) continue;
		const L1 = lv(T.lv1[i]), p1 = [T.x1[i], T.y1[i]];
		const r1 = T.end[i] === 1 ? void 0 : roomAt(L1, p1);
		if (r1 && TAG_DEFAULTS[r1.tag]?.role === "anchor") continue;
		const cross = !!r1 && L1 !== L0, onLevel = !cross && !!r1;
		const to = onLevel ? p1 : [T.vx[i], T.vy[i]];
		const via = onLevel ? r1.id : roomAt(L0, to)?.id ?? "";
		const dest = r1?.id ?? "leave", key = `${z.id}>${dest}@${via}`;
		let g = out.get(key);
		if (!g) {
			g = {
				r: {
					key,
					zone: z.id,
					level: L0,
					from: z.point,
					dest,
					destLevel: r1 ? L1 : L0,
					purpose: r1 ? purposeOfTag(r1.tag) : PURPOSE.out,
					via,
					to: [0, 0],
					crossLevel: cross,
					trips: 0
				},
				sx: 0,
				sy: 0,
				i: out.size
			};
			out.set(key, g);
		}
		g.r.trips++;
		g.sx += to[0];
		g.sy += to[1];
		tripKey[i] = g.i;
	}
	return {
		ribbons: [...out.values()].map(({ r, sx, sy }) => ({
			...r,
			to: [sx / r.trips, sy / r.trips]
		})),
		tripKey
	};
}
/** Ribbon trip counts in [t0, t1) (by trip start); ribbons with no trip in the window are dropped. */
function ribbons(plan, m, t0, t1, idx = ribbonIndex(plan, m)) {
	const n = new Float64Array(idx.ribbons.length);
	for (let i = 0; i < m.trips.n; i++) {
		const k = idx.tripKey[i];
		if (k >= 0 && m.trips.t0[i] >= t0 && m.trips.t0[i] < t1) n[k]++;
	}
	return idx.ribbons.map((r, k) => ({
		...r,
		trips: n[k]
	})).filter((r) => r.trips > 0);
}
//#endregion
//#region packages/sim-core/src/record/trajectory.ts
const TRAJ_SAMPLE_S = 1;
const TRANSIT = (s) => s >= 1 && s <= 5 || s === 8;
const DWELL = (s) => s === 6 || s === 7;
var Grow = class {
	a;
	n = 0;
	make;
	constructor(make, cap = 1024) {
		this.make = make;
		this.a = make(cap);
	}
	push(v) {
		if (this.n === this.a.length) {
			const b = this.make(this.a.length * 2);
			b.set(this.a);
			this.a = b;
		}
		this.a[this.n++] = v;
	}
	done() {
		return this.a.slice(0, this.n);
	}
};
var TrajectoryRecorder = class {
	next = -Infinity;
	t = new Grow((n) => new Float32Array(n));
	off = new Grow((n) => new Uint32Array(n));
	id = new Grow((n) => new Uint16Array(n));
	x = new Grow((n) => new Float32Array(n));
	y = new Grow((n) => new Float32Array(n));
	lv = new Grow((n) => new Uint8Array(n));
	st = new Grow((n) => new Uint8Array(n));
	pur = new Grow((n) => new Uint8Array(n));
	openRow;
	d = {
		id: [],
		x: [],
		y: [],
		lv: [],
		st: [],
		pur: [],
		t0: [],
		t1: []
	};
	maxActors;
	sample_s;
	constructor(maxActors, sample_s = 1) {
		this.maxActors = maxActors;
		this.sample_s = sample_s;
		this.openRow = new Int32Array(maxActors).fill(-1);
	}
	observe(t, actors, purposes) {
		if (t < this.next - 1e-6) return;
		this.next = Math.floor(t / this.sample_s + 1e-6) * this.sample_s + this.sample_s;
		this.t.push(t);
		this.off.push(this.id.n);
		const d = this.d;
		for (const a of actors) {
			const s = a.state, i = a.id;
			if (DWELL(s)) {
				const r = this.openRow[i];
				if (r >= 0 && d.lv[r] === a.level && Math.abs(d.x[r] - a.x) < .001 && Math.abs(d.y[r] - a.y) < .001 && d.st[r] === s) {
					d.t1[r] = t;
					continue;
				}
				this.openRow[i] = d.id.length;
				d.id.push(i);
				d.x.push(a.x);
				d.y.push(a.y);
				d.lv.push(a.level);
				d.st.push(s);
				d.pur.push(purposes[i]);
				d.t0.push(t);
				d.t1.push(t);
				continue;
			}
			this.openRow[i] = -1;
			if (!TRANSIT(s)) continue;
			this.id.push(i);
			this.x.push(a.x);
			this.y.push(a.y);
			this.lv.push(a.level);
			this.st.push(s);
			this.pur.push(purposes[i]);
		}
	}
	result() {
		const off = new Uint32Array(this.off.n + 1);
		off.set(this.off.done());
		off[this.off.n] = this.id.n;
		const d = this.d;
		return {
			sample_s: this.sample_s,
			max_actors: this.maxActors,
			t: this.t.done(),
			off,
			id: this.id.done(),
			x: this.x.done(),
			y: this.y.done(),
			lv: this.lv.done(),
			st: this.st.done(),
			pur: this.pur.done(),
			dwell: {
				n: d.id.length,
				id: Uint16Array.from(d.id),
				x: Float32Array.from(d.x),
				y: Float32Array.from(d.y),
				lv: Uint8Array.from(d.lv),
				st: Uint8Array.from(d.st),
				pur: Uint8Array.from(d.pur),
				t0: Float32Array.from(d.t0),
				t1: Float32Array.from(d.t1)
			}
		};
	}
};
function trajectoryBuffers(s) {
	const d = s.dwell;
	return [
		s.t,
		s.off,
		s.id,
		s.x,
		s.y,
		s.lv,
		s.st,
		s.pur,
		d.id,
		d.x,
		d.y,
		d.lv,
		d.st,
		d.pur,
		d.t0,
		d.t1
	].map((a) => a.buffer);
}
/** Index of the last sample at or before t (−1 before the first). */
function sampleAt(s, t) {
	let lo = 0, hi = s.t.length - 1;
	if (hi < 0 || t < s.t[0] - 1e-6) return -1;
	while (lo < hi) {
		const m = lo + hi + 1 >> 1;
		if (s.t[m] <= t + 1e-6) lo = m;
		else hi = m - 1;
	}
	return lo;
}
/** Row of actor `id` in sample k (rows are in ascending id), −1 if not walking then. */
function rowOf(s, k, id) {
	if (k < 0 || k >= s.t.length) return -1;
	let lo = s.off[k], hi = s.off[k + 1] - 1;
	while (lo <= hi) {
		const m = lo + hi >> 1, v = s.id[m];
		if (v === id) return m;
		if (v < id) lo = m + 1;
		else hi = m - 1;
	}
	return -1;
}
/**
* Synthetic frame (spec §3.1 layout) at time t: walkers linearly interpolated between the two samples around t
* (heading and speed from that move), dwellers at their stay point. Same layout as a worker frame, so the 2D actor
* layer and the 3D people draw it unchanged.
*/
function frameAt(s, t, out = new Float32Array(frameStride(s.max_actors))) {
	const M = s.max_actors;
	for (let i = 0; i < M; i++) {
		const o = 2 + 6 * i;
		out[o] = NaN;
		out[o + 1] = out[o + 2] = out[o + 3] = out[o + 4] = out[o + 5] = 0;
	}
	let active = 0;
	const k = sampleAt(s, t);
	if (k >= 0) {
		const k1 = Math.min(k + 1, s.t.length - 1), span = s.t[k1] - s.t[k], f = span > 0 ? Math.max(0, Math.min(1, (t - s.t[k]) / span)) : 0;
		let j = s.off[k1];
		const j1 = s.off[k1 + 1];
		for (let r = s.off[k]; r < s.off[k + 1]; r++) {
			const id = s.id[r];
			while (j < j1 && s.id[j] < id) j++;
			const next = j < j1 && s.id[j] === id && s.lv[j] === s.lv[r] && k1 !== k ? j : -1;
			const nx = next >= 0 ? s.x[next] : s.x[r], ny = next >= 0 ? s.y[next] : s.y[r];
			const o = 2 + 6 * id;
			out[o] = s.x[r] + (nx - s.x[r]) * f;
			out[o + 1] = s.y[r] + (ny - s.y[r]) * f;
			out[o + 2] = s.lv[r];
			const dx = nx - s.x[r], dy = ny - s.y[r];
			out[o + 3] = span > 0 ? Math.hypot(dx, dy) / span : 0;
			out[o + 4] = Math.atan2(dy, dx);
			out[o + 5] = s.st[r];
			active++;
		}
	}
	const D = s.dwell;
	for (let r = 0; r < D.n && D.t0[r] <= t + 1e-6; r++) {
		if (t > D.t1[r] + s.sample_s - 1e-6) continue;
		const o = 2 + 6 * D.id[r];
		if (!Number.isNaN(out[o]) && out[o + 5] !== 0) continue;
		out[o] = D.x[r];
		out[o + 1] = D.y[r];
		out[o + 2] = D.lv[r];
		out[o + 3] = 0;
		out[o + 4] = 0;
		out[o + 5] = D.st[r];
		active++;
	}
	out[0] = t;
	out[1] = active;
	return out;
}
/** Purpose of actor `id` at t: its walking sample at or before t, else its stay, else 0. */
function purposeAt(s, t, id) {
	const r = rowOf(s, sampleAt(s, t), id);
	return r >= 0 ? s.pur[r] : 0;
}
/** Trails of the people walking at t: their samples in [t − span_s, t], plus the interpolated head at t. */
function trailsAt(s, t, span_s = 20) {
	const k1 = sampleAt(s, t);
	if (k1 < 0) return [];
	const k0 = Math.max(0, sampleAt(s, t - span_s));
	const live = /* @__PURE__ */ new Map();
	for (let r = s.off[k1]; r < s.off[k1 + 1]; r++) live.set(s.id[r], {
		id: s.id[r],
		lv: s.lv[r],
		purpose: s.pur[r],
		pts: []
	});
	for (let k = k0; k <= k1; k++) {
		const age = t - s.t[k];
		if (age > span_s + 1e-6) continue;
		for (let r = s.off[k]; r < s.off[k + 1]; r++) {
			const tr = live.get(s.id[r]);
			if (!tr) continue;
			if (s.lv[r] !== tr.lv) {
				tr.pts.length = 0;
				continue;
			}
			tr.pts.push(s.x[r], s.y[r], age);
		}
	}
	if (k1 + 1 < s.t.length) {
		const f = Math.max(0, Math.min(1, (t - s.t[k1]) / (s.t[k1 + 1] - s.t[k1])));
		for (const tr of live.values()) {
			const r = rowOf(s, k1 + 1, tr.id), r0 = rowOf(s, k1, tr.id);
			if (r >= 0 && r0 >= 0 && s.lv[r] === tr.lv) tr.pts.push(s.x[r0] + (s.x[r] - s.x[r0]) * f, s.y[r0] + (s.y[r] - s.y[r0]) * f, 0);
		}
	}
	return [...live.values()];
}
/**
* Presence (person-seconds) per square cell per time bin from the store: each walking sample adds `sample_s` at its
* cell, each stay adds its overlap with every bin at its point. For the time-lapse "heat builds up" layer.
*/
function presenceGrids(s, levels, duration_s, cell_m = 1, bin_s = 300) {
	const nbins = Math.max(1, Math.ceil(duration_s / bin_s));
	const gs = levels.map((l) => {
		const cols = Math.ceil(l.cols * l.cell_m / cell_m), rows = Math.ceil(l.rows * l.cell_m / cell_m);
		return {
			level: l.id,
			x0: l.origin_xy[0],
			y0: l.origin_xy[1],
			cols,
			rows,
			cell_m,
			bin_s,
			nbins,
			ps: new Float32Array(nbins * cols * rows)
		};
	});
	const add = (lv, x, y, b, v) => {
		const g = gs[lv];
		if (!g || b < 0 || b >= nbins) return;
		const c = Math.floor((x - g.x0) / cell_m), r = Math.floor((y - g.y0) / cell_m);
		if (c < 0 || r < 0 || c >= g.cols || r >= g.rows) return;
		g.ps[b * g.cols * g.rows + r * g.cols + c] += v;
	};
	for (let k = 0; k < s.t.length; k++) {
		const b = Math.floor(s.t[k] / bin_s);
		for (let r = s.off[k]; r < s.off[k + 1]; r++) add(s.lv[r], s.x[r], s.y[r], b, s.sample_s);
	}
	const D = s.dwell;
	for (let r = 0; r < D.n; r++) {
		const a = D.t0[r], z = D.t1[r] + s.sample_s;
		for (let b = Math.floor(a / bin_s); b * bin_s < z && b < nbins; b++) add(D.lv[r], D.x[r], D.y[r], b, Math.min(z, (b + 1) * bin_s) - Math.max(a, b * bin_s));
	}
	return gs;
}
//#endregion
//#region packages/sim-core/src/metrics/gazeMath.ts
/** erfc to ~1e-15 relative: positive-term series for 0 ≤ x < 2.5, Lentz continued fraction beyond; erfc(−x) = 2 − erfc(x). */
function erfc(x) {
	if (x < 0) return 2 - erfc(-x);
	if (x < 2.5) {
		let term = x, s = x;
		for (let n = 1; n < 200; n++) {
			term *= 2 * x * x / (2 * n + 1);
			s += term;
			if (term < 1e-17 * s) break;
		}
		return 1 - 2 / Math.sqrt(Math.PI) * Math.exp(-x * x) * s;
	}
	const tiny = 1e-300;
	let f = x, C = x, D = 0;
	for (let n = 1; n < 500; n++) {
		const a = n / 2;
		D = x + a * D;
		if (Math.abs(D) < tiny) D = tiny;
		D = 1 / D;
		C = x + a / C;
		if (Math.abs(C) < tiny) C = tiny;
		const delta = C * D;
		f *= delta;
		if (Math.abs(delta - 1) < 1e-16) break;
	}
	return Math.exp(-x * x) / Math.sqrt(Math.PI) / f;
}
/** Standard normal CDF. */
const Phi = (z) => .5 * erfc(-z / Math.SQRT2);
const STEP_DEG = .02;
function truncCdf(mu, sd, lo, hi) {
	const pLo = Phi((lo - mu) / sd), Z = Phi((hi - mu) / sd) - pLo;
	const n = Math.max(1, Math.ceil((hi - lo) / STEP_DEG));
	const h = (hi - lo) / n;
	const T = new Float64Array(n + 1), D = new Float64Array(n + 1);
	const k = 1 / (sd * Math.sqrt(2 * Math.PI) * Z);
	for (let i = 0; i <= n; i++) {
		const z = (lo + i * h - mu) / sd;
		T[i] = i === 0 ? 0 : i === n ? 1 : (Phi(z) - pLo) / Z;
		D[i] = k * Math.exp(-.5 * z * z) * h;
	}
	const F = (e) => {
		if (!(e > lo)) return 0;
		if (e >= hi) return 1;
		const u = (e - lo) / h;
		let i = Math.floor(u);
		if (i >= n) i = n - 1;
		const t = u - i;
		if (t === 0) return T[i];
		const t2 = t * t, t3 = t2 * t;
		const v = (2 * t3 - 3 * t2 + 1) * T[i] + (t3 - 2 * t2 + t) * D[i] + (-2 * t3 + 3 * t2) * T[i + 1] + (t3 - t2) * D[i + 1];
		return v < 0 ? 0 : v > 1 ? 1 : v;
	};
	return {
		mu,
		sd,
		lo,
		hi,
		F
	};
}
/** Azimuth fan (§2.7): offsets −cut … +cut in `step` degrees, weights ∝ exp(−o² / 2σ_h²) normalised over the fan. */
function fan(stepDeg, cutDeg, sigmaHDeg) {
	const m = Math.round(cutDeg / stepDeg);
	const o = new Float64Array(2 * m + 1), w = new Float64Array(2 * m + 1);
	let W = 0;
	for (let k = -m; k <= m; k++) {
		const a = k * stepDeg;
		o[k + m] = a;
		w[k + m] = Math.exp(-(a * a) / (2 * sigmaHDeg * sigmaHDeg));
		W += w[k + m];
	}
	for (let i = 0; i < w.length; i++) w[i] /= W;
	return {
		o,
		w
	};
}
/** §5 gaze seeking hash: h = s(s(s(seed ⊕ 0x67617A65) ⊕ actor_id) ⊕ n), s = first splitmix32 output; u = (h >>> 8) × 2⁻²⁴. */
function seekU(seed, actor, n) {
	const s = (x) => splitmix32(x >>> 0)();
	return (s(s(s(seed ^ 1734441573) ^ actor) ^ n) >>> 8) * 2 ** -24;
}
//#endregion
//#region packages/sim-core/src/metrics/gazeGeom.ts
const INDEX_CELL_M = 1;
const MARGIN_M = 1;
const P_FACE = 0;
const P_DOOR = 1;
const P_OBST = 2;
const P_SEG = 3;
function csr(n, lists) {
	const start = new Int32Array(n + 1);
	for (let i = 0; i < n; i++) start[i + 1] = start[i] + lists[i].length;
	const items = new Int32Array(start[n]);
	for (let i = 0; i < n; i++) items.set(lists[i], start[i]);
	return {
		start,
		items
	};
}
/** Liang–Barsky: does segment a–b meet the box [x0, x1] × [y0, y1]? */
function segHitsBox(ax, ay, bx, by, x0, y0, x1, y1) {
	let t0 = 0, t1 = 1;
	const dx = bx - ax, dy = by - ay;
	const p = [
		-dx,
		dx,
		-dy,
		dy
	], q = [
		ax - x0,
		x1 - ax,
		ay - y0,
		y1 - ay
	];
	for (let i = 0; i < 4; i++) {
		if (p[i] === 0) {
			if (q[i] < 0) return false;
			continue;
		}
		const r = q[i] / p[i];
		if (p[i] < 0) {
			if (r > t1) return false;
			if (r > t0) t0 = r;
		} else {
			if (r < t0) return false;
			if (r < t1) t1 = r;
		}
	}
	return true;
}
/**
* Exterior plate of a level (the §2.1 `desk.hot_desk_score` plate, `population/deskScore.ts`, same constants): the union
* of the room polygons with gaps up to 2 × 1.0 m closed; "outside" is what floods in from beyond the bounding box.
* Returns a predicate "point is outside the plate".
*/
function plateOutside(polys) {
	const CELL = .5, GAP = 1;
	if (!polys.length) return () => true;
	const pts = polys.flat();
	const pad = 2;
	const x0 = Math.min(...pts.map((p) => p[0])) - pad, y0 = Math.min(...pts.map((p) => p[1])) - pad;
	const nx = Math.ceil((Math.max(...pts.map((p) => p[0])) + pad - x0) / CELL) + 1;
	const ny = Math.ceil((Math.max(...pts.map((p) => p[1])) + pad - y0) / CELL) + 1;
	const at = (i, j) => [x0 + (i + .5) * CELL, y0 + (j + .5) * CELL];
	const inside = new Uint8Array(nx * ny);
	for (const poly of polys) {
		const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
		const i0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / CELL)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) - x0) / CELL));
		const j0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / CELL)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) - y0) / CELL));
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!inside[j * nx + i] && pointInPolygon(at(i, j), poly)) inside[j * nx + i] = 1;
	}
	const k = Math.round(GAP / CELL);
	const solid = new Uint8Array(nx * ny);
	for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
		if (!inside[j * nx + i]) continue;
		for (let dj = -2; dj <= k; dj++) for (let di = -2; di <= k; di++) {
			const a = i + di, b = j + dj;
			if (a >= 0 && b >= 0 && a < nx && b < ny && di * di + dj * dj <= 4) solid[b * nx + a] = 1;
		}
	}
	const out = new Uint8Array(nx * ny), q = [];
	const push = (c) => {
		if (!solid[c] && !out[c]) {
			out[c] = 1;
			q.push(c);
		}
	};
	for (let i = 0; i < nx; i++) {
		push(i);
		push((ny - 1) * nx + i);
	}
	for (let j = 0; j < ny; j++) {
		push(j * nx);
		push(j * nx + nx - 1);
	}
	for (let h = 0; h < q.length; h++) {
		const c = q[h], i = c % nx, j = (c - i) / nx;
		if (i > 0) push(c - 1);
		if (i < nx - 1) push(c + 1);
		if (j > 0) push(c - nx);
		if (j < ny - 1) push(c + nx);
	}
	return ([x, y]) => {
		const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL);
		return i < 0 || j < 0 || i >= nx || j >= ny || out[j * nx + i] === 1;
	};
}
/** Probe distance outward from a face midpoint for the facade test (A): beyond the 1.0 m gap closing of the plate. */
const FACADE_PROBE_M = 1.75;
function buildLevelGeom(plan, levelIndex, faceChunk, furnitureTop, ceiling = 2.7) {
	const level = plan.levels[levelIndex].id;
	const eps = plan.epsilon_m;
	const rooms = [];
	plan.rooms.forEach((r, i) => {
		if (r.level === level) rooms.push(i);
	});
	const roomLocal = new Map(rooms.map((r, i) => [r, i]));
	const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
	const levelDoors = plan.doors.filter((d) => d.level === level);
	const doorSegs = levelDoors.map((d) => d.segment);
	const outside = plateOutside(rooms.map((i) => plan.rooms[i].polygon));
	const faces = [];
	for (const ri of rooms) {
		const r = plan.rooms[ri];
		const ccw = signedArea(r.polygon) > 0;
		edges(r.polygon).forEach((e, ei) => {
			subtractSegs(e, doorSegs, eps).forEach((s, si) => {
				const L = Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]);
				if (!(L > 0)) return;
				const n = Math.ceil(L / faceChunk - 1e-9);
				const ux = (s[1][0] - s[0][0]) / L, uy = (s[1][1] - s[0][1]) / L;
				const nx = ccw ? -uy : uy, ny = ccw ? ux : -ux;
				for (let k = 0; k < n; k++) {
					const a = k === 0 ? s[0] : [s[0][0] + (s[1][0] - s[0][0]) * k / n, s[0][1] + (s[1][1] - s[0][1]) * k / n];
					const b = k === n - 1 ? s[1] : [s[0][0] + (s[1][0] - s[0][0]) * (k + 1) / n, s[0][1] + (s[1][1] - s[0][1]) * (k + 1) / n];
					const len = L / n;
					const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
					faces.push({
						id: `${r.id}:e${ei}.${si}:${k}`,
						room: ri,
						roomId: r.id,
						a,
						b,
						len,
						nx,
						ny,
						facade: outside([mx - nx * FACADE_PROBE_M, my - ny * FACADE_PROBE_M]),
						nU: 0
					});
				}
			});
		});
	}
	const nRoomFaces = faces.length;
	const obstacles = [], segs = [];
	const segElements = [];
	plan.obstacles.forEach((o, i) => {
		if (o.level === level) segElements.push([
			o,
			i,
			"el"
		]);
	});
	for (const d of levelDoors) {
		const o = thresholdElement(d, ceiling);
		if (o) segElements.push([
			o,
			-1,
			"th"
		]);
	}
	segElements.forEach(([o, i, pre]) => {
		const el = resolveElement(o, furnitureTop);
		if (o.polygon) {
			const xs = o.polygon.map((p) => p[0]), ys = o.polygon.map((p) => p[1]);
			obstacles.push({
				plan: i,
				id: o.id,
				poly: o.polygon,
				H: el.height_m,
				x0: Math.min(...xs),
				y0: Math.min(...ys),
				x1: Math.max(...xs),
				y1: Math.max(...ys),
				el,
				blocks: isBlocking(o),
				simple: el.see_through === "solid" && el.bottom_m === 0,
				seen: !isTransparent(el)
			});
			return;
		}
		const [a, b] = o.segment;
		const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const n = Math.max(1, Math.ceil(L / faceChunk - 1e-9));
		const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
		const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
		const ri = rooms.find((r) => pointInPolygon(mid, plan.rooms[r].polygon)) ?? -1;
		const base = faces.length;
		for (const side of ["a", "b"]) for (let k = 0; k < n; k++) {
			const p = k === 0 ? a : [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n];
			const q = k === n - 1 ? b : [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
			faces.push({
				id: `${pre}:${o.id}:${side}:${k}`,
				room: ri,
				roomId: ri >= 0 ? plan.rooms[ri].id : "",
				a: p,
				b: q,
				len: L / n,
				nx: side === "a" ? -uy : uy,
				ny: side === "a" ? ux : -ux,
				facade: false,
				nU: 0
			});
		}
		segs.push({
			plan: i,
			id: o.id,
			el,
			a,
			b,
			len: L,
			n,
			base,
			blocks: isBlocking(o),
			seen: !isTransparent(el)
		});
	});
	const doors = levelDoors.map((d) => ({
		seg: d.segment,
		a: roomIdx.get(d.rooms[0]) ?? -1,
		b: roomIdx.get(d.rooms[1]) ?? -1
	}));
	const xs = rooms.flatMap((i) => plan.rooms[i].polygon.map((p) => p[0])), ys = rooms.flatMap((i) => plan.rooms[i].polygon.map((p) => p[1]));
	const bx0 = xs.length ? Math.min(...xs) : 0, by0 = ys.length ? Math.min(...ys) : 0;
	const bx1 = xs.length ? Math.max(...xs) : 0, by1 = ys.length ? Math.max(...ys) : 0;
	const gc = INDEX_CELL_M, gx0 = bx0 - MARGIN_M, gy0 = by0 - MARGIN_M;
	const gnx = Math.max(1, Math.ceil((bx1 + MARGIN_M - gx0) / gc)), gny = Math.max(1, Math.ceil((by1 + MARGIN_M - gy0) / gc));
	const prims = [];
	for (let i = 0; i < nRoomFaces; i++) prims.push([
		P_FACE,
		i,
		faces[i].a,
		faces[i].b
	]);
	doors.forEach((d, i) => prims.push([
		P_DOOR,
		i,
		d.seg[0],
		d.seg[1]
	]));
	obstacles.forEach((o, i) => {
		if (o.seen) for (const e of edges(o.poly)) prims.push([
			P_OBST,
			i,
			e[0],
			e[1]
		]);
	});
	segs.forEach((s, i) => {
		if (s.seen) prims.push([
			P_SEG,
			i,
			s.a,
			s.b
		]);
	});
	const N = prims.length;
	const ptype = new Uint8Array(N), pref = new Int32Array(N);
	const pax = new Float64Array(N), pay = new Float64Array(N), pbx = new Float64Array(N), pby = new Float64Array(N);
	const cells = Array.from({ length: gnx * gny }, () => []);
	const tol = 1e-6;
	prims.forEach(([t, ref, a, b], k) => {
		ptype[k] = t;
		pref[k] = ref;
		pax[k] = a[0];
		pay[k] = a[1];
		pbx[k] = b[0];
		pby[k] = b[1];
		const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - tol - gx0) / gc)), i1 = Math.min(gnx - 1, Math.floor((Math.max(a[0], b[0]) + tol - gx0) / gc));
		const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - tol - gy0) / gc)), j1 = Math.min(gny - 1, Math.floor((Math.max(a[1], b[1]) + tol - gy0) / gc));
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
			const cx0 = gx0 + i * gc - tol, cy0 = gy0 + j * gc - tol;
			if (segHitsBox(a[0], a[1], b[0], b[1], cx0, cy0, cx0 + gc + 2 * tol, cy0 + gc + 2 * tol)) cells[j * gnx + i].push(k);
		}
	});
	const c = csr(gnx * gny, cells);
	const boxLists = (boxes) => {
		const l = Array.from({ length: gnx * gny }, () => []);
		boxes.forEach((b, k) => {
			const i0 = Math.max(0, Math.floor((b.x0 - tol - gx0) / gc)), i1 = Math.min(gnx - 1, Math.floor((b.x1 + tol - gx0) / gc));
			const j0 = Math.max(0, Math.floor((b.y0 - tol - gy0) / gc)), j1 = Math.min(gny - 1, Math.floor((b.y1 + tol - gy0) / gc));
			for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) l[j * gnx + i].push(k);
		});
		return csr(gnx * gny, l);
	};
	const rb = boxLists(rooms.map((i) => {
		const p = plan.rooms[i].polygon;
		return {
			x0: Math.min(...p.map((q) => q[0])),
			y0: Math.min(...p.map((q) => q[1])),
			x1: Math.max(...p.map((q) => q[0])),
			y1: Math.max(...p.map((q) => q[1]))
		};
	}));
	const ob = boxLists(obstacles);
	return {
		level,
		levelIndex,
		rooms,
		roomLocal,
		faces,
		obstacles,
		doors,
		segs,
		nRoomFaces,
		gx0,
		gy0,
		gnx,
		gny,
		gc,
		ptype,
		pref,
		pax,
		pay,
		pbx,
		pby,
		cStart: c.start,
		cItems: c.items,
		rStart: rb.start,
		rItems: rb.items,
		oStart: ob.start,
		oItems: ob.items,
		bx0,
		by0,
		bx1,
		by1,
		stamp: new Int32Array(N),
		stampN: 0
	};
}
const cellAt = (g, x, y) => {
	const i = Math.floor((x - g.gx0) / g.gc), j = Math.floor((y - g.gy0) / g.gc);
	return i < 0 || j < 0 || i >= g.gnx || j >= g.gny ? -1 : j * g.gnx + i;
};
/** Plan room index containing the point (first by plan order), else the nearest room within 0.5 m, else −1. */
function roomAt$2(g, plan, x, y) {
	const c = cellAt(g, x, y);
	if (c < 0) return -1;
	let best = -1, bd = .5;
	for (let k = g.rStart[c]; k < g.rStart[c + 1]; k++) {
		const ri = g.rooms[g.rItems[k]];
		if (pointInPolygon([x, y], plan.rooms[ri].polygon)) return ri;
	}
	for (let k = g.rStart[c]; k < g.rStart[c + 1]; k++) {
		const ri = g.rooms[g.rItems[k]];
		for (const e of edges(plan.rooms[ri].polygon)) {
			const dx = e[1][0] - e[0][0], dy = e[1][1] - e[0][1], L2 = dx * dx + dy * dy;
			const t = L2 ? Math.max(0, Math.min(1, ((x - e[0][0]) * dx + (y - e[0][1]) * dy) / L2)) : 0;
			const d = Math.hypot(x - e[0][0] - t * dx, y - e[0][1] - t * dy);
			if (d < bd) {
				bd = d;
				best = ri;
			}
		}
	}
	return best;
}
/** Local indices of the seen polygon elements (τ not ≡ 1) whose footprint contains the point. */
function obstaclesAt(g, x, y) {
	const c = cellAt(g, x, y), out = [];
	if (c < 0) return out;
	for (let k = g.oStart[c]; k < g.oStart[c + 1]; k++) {
		const o = g.obstacles[g.oItems[k]];
		if (o.seen && x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1 && pointInPolygon([x, y], o.poly)) out.push(g.oItems[k]);
	}
	return out;
}
/** Ray (unit direction) vs segment: distance t along the ray, or Infinity. Endpoints inclusive (±1e-9). */
function rayHit(ox, oy, dx, dy, ax, ay, bx, by) {
	const sx = bx - ax, sy = by - ay;
	const den = dx * sy - dy * sx;
	if (Math.abs(den) < 1e-12) return Infinity;
	const qx = ax - ox, qy = ay - oy;
	const t = (qx * sy - qy * sx) / den, u = (qx * dy - qy * dx) / den;
	return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}
/**
* First-hit ray cast (§11.1): the nearest wall face within maxR (a face of the room on the viewer's side of a shared
* wall: among faces hit at the same distance, the one whose inward normal faces the ray), the door crossings and
* obstacle footprint intervals before it. `inside` = local obstacles whose footprint contains the origin.
*/
function castRay(g, ox, oy, dx, dy, maxR, inside) {
	const res = {
		R: 0,
		face: -1,
		doorT: [],
		doorI: [],
		obIn: [],
		obOut: [],
		obI: [],
		cxR: [],
		cxR1: [],
		cxK: [],
		cxI: [],
		cxU: []
	};
	let ci = Math.floor((ox - g.gx0) / g.gc), cj = Math.floor((oy - g.gy0) / g.gc);
	if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) return res;
	const stamp = ++g.stampN;
	if (stamp > 2e9) {
		g.stamp.fill(0);
		g.stampN = 1;
	}
	const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
	let tmx = dx !== 0 ? (g.gx0 + (ci + (dx > 0 ? 1 : 0)) * g.gc - ox) / dx : Infinity;
	let tmy = dy !== 0 ? (g.gy0 + (cj + (dy > 0 ? 1 : 0)) * g.gc - oy) / dy : Infinity;
	const tdx = dx !== 0 ? g.gc / Math.abs(dx) : Infinity, tdy = dy !== 0 ? g.gc / Math.abs(dy) : Infinity;
	let best = Infinity;
	const faceCand = [], faceT = [];
	const obT = [], obK = [], sgT = [], sgI = [], sgU = [];
	let end = maxR, exited = false;
	for (;;) {
		const c = cj * g.gnx + ci;
		for (let k = g.cStart[c]; k < g.cStart[c + 1]; k++) {
			const p = g.cItems[k];
			if (g.stamp[p] === stamp) continue;
			g.stamp[p] = stamp;
			const ty = g.ptype[p];
			if (ty === P_SEG) {
				const hit = rayHitU(ox, oy, dx, dy, g.pax[p], g.pay[p], g.pbx[p], g.pby[p]);
				if (hit) {
					sgT.push(hit.t);
					sgI.push(g.pref[p]);
					sgU.push(hit.u);
				}
				continue;
			}
			const t = rayHit(ox, oy, dx, dy, g.pax[p], g.pay[p], g.pbx[p], g.pby[p]);
			if (t === Infinity) continue;
			if (ty === P_FACE) {
				faceCand.push(g.pref[p]);
				faceT.push(t);
				if (t < best) best = t;
			} else if (ty === P_DOOR) {
				res.doorT.push(t);
				res.doorI.push(g.pref[p]);
			} else {
				obT.push(t);
				obK.push(g.pref[p]);
			}
		}
		const tExit = Math.min(tmx, tmy);
		if (best <= tExit || tExit >= maxR) break;
		if (tmx < tmy) {
			ci += sx;
			tmx += tdx;
		} else {
			cj += sy;
			tmy += tdy;
		}
		if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) {
			exited = true;
			end = Math.min(maxR, tExit);
			break;
		}
	}
	if (best <= maxR && (!exited || best <= end)) {
		res.R = best;
		let pick = -1, any = -1;
		for (let i = 0; i < faceCand.length; i++) {
			if (Math.abs(faceT[i] - best) > 1e-9) continue;
			const f = g.faces[faceCand[i]];
			if (any < 0 || faceCand[i] < any) any = faceCand[i];
			if (f.nx * dx + f.ny * dy < 0 && (pick < 0 || faceCand[i] < pick)) pick = faceCand[i];
		}
		res.face = pick >= 0 ? pick : any;
	} else res.R = end;
	const R = res.R;
	if (res.doorT.length) {
		const ord = res.doorT.map((t, i) => i).filter((i) => res.doorT[i] < R).sort((a, b) => res.doorT[a] - res.doorT[b] || res.doorI[a] - res.doorI[b]);
		res.doorI = ord.map((i) => res.doorI[i]);
		res.doorT = ord.map((i) => res.doorT[i]);
	}
	const cx = [];
	for (let i = 0; i < sgT.length; i++) if (sgT[i] < R) cx.push([
		sgT[i],
		sgT[i],
		0,
		sgI[i],
		sgU[i]
	]);
	if (obT.length || inside.length) {
		const ids = [.../* @__PURE__ */ new Set([...obK, ...inside])].sort((a, b) => a - b);
		for (const oi of ids) {
			if (!g.obstacles[oi].simple) {
				for (const [r0, r1] of footprintParts(g, oi, ox, oy, dx, dy, obT.filter((t, i) => obK[i] === oi && t < R), R)) cx.push([
					r0,
					r1,
					1,
					oi,
					0
				]);
				continue;
			}
			const ts = [0];
			const own = obT.filter((t, i) => obK[i] === oi && t < R).sort((a, b) => a - b);
			for (const t of own) if (t - ts[ts.length - 1] > 1e-12) ts.push(t);
			if (R - ts[ts.length - 1] > 1e-12) ts.push(R);
			else ts[ts.length - 1] = R;
			const poly = g.obstacles[oi].poly;
			let open = -1;
			for (let i = 0; i + 1 < ts.length; i++) {
				const m = (ts[i] + ts[i + 1]) / 2;
				const inP = pointInPolygon([ox + dx * m, oy + dy * m], poly);
				if (inP && open < 0) open = ts[i];
				if (!inP && open >= 0) {
					res.obIn.push(open);
					res.obOut.push(ts[i]);
					res.obI.push(oi);
					open = -1;
				}
			}
			if (open >= 0) {
				res.obIn.push(open);
				res.obOut.push(R);
				res.obI.push(oi);
			}
		}
	}
	if (cx.length) {
		cx.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[3] - b[3]);
		for (const c of cx) {
			res.cxR.push(c[0]);
			res.cxR1.push(c[1]);
			res.cxK.push(c[2]);
			res.cxI.push(c[3]);
			res.cxU.push(c[4]);
		}
	}
	return res;
}
/** Footprint parts [r_in, r_out] of polygon `oi` along the ray up to R (its boundary crossings `ts0` + midpoint tests). */
function footprintParts(g, oi, ox, oy, dx, dy, ts0, R) {
	const ts = [0];
	for (const t of [...ts0].sort((a, b) => a - b)) if (t - ts[ts.length - 1] > 1e-12) ts.push(t);
	if (R - ts[ts.length - 1] > 1e-12) ts.push(R);
	else ts[ts.length - 1] = R;
	const poly = g.obstacles[oi].poly, out = [];
	let open = -1;
	for (let i = 0; i + 1 < ts.length; i++) {
		const m = (ts[i] + ts[i + 1]) / 2;
		const inP = pointInPolygon([ox + dx * m, oy + dy * m], poly);
		if (inP && open < 0) open = ts[i];
		if (!inP && open >= 0) {
			out.push([open, ts[i]]);
			open = -1;
		}
	}
	if (open >= 0) out.push([open, R]);
	return out;
}
/** Ray o + t·d (unit d) vs segment a–b: {t, u} (t > 1e-9; u ∈ [0, 1] ± 1e-9, clamped to [0, 1]) or null. */
function rayHitU(ox, oy, dx, dy, ax, ay, bx, by) {
	const sx = bx - ax, sy = by - ay, den = dx * sy - dy * sx;
	if (Math.abs(den) < 1e-12) return null;
	const qx = ax - ox, qy = ay - oy;
	const t = (qx * sy - qy * sx) / den, u = (qx * dy - qy * dx) / den;
	return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? {
		t,
		u: Math.min(1, Math.max(0, u))
	} : null;
}
/**
* E line of sight (§11.1) from eye (ax, ay, za) to target (bx, by, zb), as a transmission in [0, 1]: 0 at any wall
* face crossing (doors are gaps; the §7 `lineOfSight` predicate, endpoints inclusive); each element the 3D line crosses
* multiplies it by τ at the crossing height (owner 2026-10-20, elements) — a segment at the height where the line meets
* its plane; a polygon prism over the heights the line spans inside its footprint (solid: 0 when they meet
* [bottom_m, height_m], the legacy "height_m ≥ the line's height" rule when bottom is 0; frosted: 0 when they meet the
* band; perforated: t per footprint part, A). Bodies do not block (A).
*/
function sightLine(g, ax, ay, za, bx, by, zb) {
	const D = Math.hypot(bx - ax, by - ay);
	if (D === 0) return 1;
	const dx = (bx - ax) / D, dy = (by - ay) / D;
	const zLo = Math.min(za, zb), zHi = Math.max(za, zb);
	let T = 1;
	let ci = Math.floor((ax - g.gx0) / g.gc), cj = Math.floor((ay - g.gy0) / g.gc);
	if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) return 0;
	const stamp = ++g.stampN;
	if (stamp > 2e9) {
		g.stamp.fill(0);
		g.stampN = 1;
	}
	const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
	let tmx = dx !== 0 ? (g.gx0 + (ci + (dx > 0 ? 1 : 0)) * g.gc - ax) / dx : Infinity;
	let tmy = dy !== 0 ? (g.gy0 + (cj + (dy > 0 ? 1 : 0)) * g.gc - ay) / dy : Infinity;
	const tdx = dx !== 0 ? g.gc / Math.abs(dx) : Infinity, tdy = dy !== 0 ? g.gc / Math.abs(dy) : Infinity;
	const A = [ax, ay], B = [bx, by];
	let obs = null;
	for (;;) {
		const c = cj * g.gnx + ci;
		for (let k = g.cStart[c]; k < g.cStart[c + 1]; k++) {
			const p = g.cItems[k];
			if (g.stamp[p] === stamp) continue;
			g.stamp[p] = stamp;
			const ty = g.ptype[p];
			if (ty === P_DOOR) continue;
			if (ty === P_FACE) {
				if (segIntersect([A, B], [[g.pax[p], g.pay[p]], [g.pbx[p], g.pby[p]]])) return 0;
			} else if (ty === P_SEG) {
				const hit = rayHitU(ax, ay, dx, dy, g.pax[p], g.pay[p], g.pbx[p], g.pby[p]);
				if (hit && hit.t <= D) T *= tauAt(g.segs[g.pref[p]].el, za + (zb - za) * hit.t / D);
			} else {
				const el = g.obstacles[g.pref[p]].el;
				if (el.height_m >= zLo && el.bottom_m <= zHi) (obs ??= []).push(g.pref[p]);
			}
		}
		if (Math.min(tmx, tmy) >= D) break;
		if (tmx < tmy) {
			ci += sx;
			tmx += tdx;
		} else {
			cj += sy;
			tmy += tdy;
		}
		if (ci < 0 || cj < 0 || ci >= g.gnx || cj >= g.gny) break;
	}
	if (T === 0) return 0;
	const meets = (o) => g.obstacles[o].el.height_m >= zLo && g.obstacles[o].el.bottom_m <= zHi;
	const extra = [...obstaclesAt(g, ax, ay), ...obstaclesAt(g, bx, by)].filter(meets);
	if (!obs && !extra.length) return T;
	const ids = [.../* @__PURE__ */ new Set([...obs ?? [], ...extra])].sort((a, b) => a - b);
	for (const oi of ids) {
		const o = g.obstacles[oi];
		const ts = [0, D];
		for (const e of edges(o.poly)) {
			const t = rayHit(ax, ay, dx, dy, e[0][0], e[0][1], e[1][0], e[1][1]);
			if (t < D) ts.push(t);
		}
		ts.sort((a, b) => a - b);
		for (let i = 0; i + 1 < ts.length; i++) {
			if (ts[i + 1] - ts[i] <= 1e-12) continue;
			const m = (ts[i] + ts[i + 1]) / 2;
			if (!pointInPolygon([ax + dx * m, ay + dy * m], o.poly)) continue;
			const z0 = za + (zb - za) * ts[i] / D, z1 = za + (zb - za) * ts[i + 1] / D;
			T *= minTau(o.el, Math.min(z0, z1), Math.max(z0, z1));
			if (T === 0) return 0;
		}
	}
	return T;
}
//#endregion
//#region packages/sim-core/src/metrics/gaze.ts
const GAZE_KINDS = [
	"walk",
	"seek",
	"stand",
	"seat",
	"meeting"
];
const GAZE_BUCKETS = [
	"floor",
	"wall",
	"facade",
	"ceiling",
	"furniture",
	"worksurface",
	"people_near",
	"people_far",
	"void",
	"task",
	"phone",
	"meeting"
];
/** One sample per active actor on a level in the run (§11.1), read without writing sim state. */
function gazeSamples(sim) {
	const plan = sim.plan, inRun = new Set(sim.config.scenario.levels_in_run);
	const leadS = sim.config.gaze.walk.lead_s;
	const out = [];
	const inWc = wcLocator(plan);
	for (const a of sim.actors) {
		if (a.state === 0 || a.state === 8) continue;
		if (inWc && inWc(a.level, a.x, a.y)) continue;
		const level = plan.levels[a.level].id;
		if (inRun.size && !inRun.has(level)) continue;
		const s = {
			id: a.id,
			x: Math.fround(a.x),
			y: Math.fround(a.y),
			level,
			heading_rad: Math.fround(a.heading),
			state: a.state,
			speed_mps: Math.fround(a.speed),
			role: a.script.role ?? "occupant"
		};
		if (a.q_kind === Q.elevator) s.lift_wait = true;
		if ((a.state === 1 || a.state === 2) && a.route) {
			const legs = a.route.legs, leg = legs[a.leg_i];
			let rest = 0;
			for (let i = a.leg_i + 1; i < legs.length; i++) {
				const l = legs[i];
				if (l.kind !== "steps" && l.kind !== "ramp") rest += l.length_m;
			}
			if (!leg) {
				s.lead_xy = [a.x, a.y];
				s.remaining_m = 0;
			} else if (leg.kind === "walk") {
				const m = walkAlong(leg.polyline, a.seg_i, a.s, leadS * Math.max(0, a.speed), a.x, a.y, a.heading);
				s.lead_xy = [m.x, m.y];
				s.remaining_m = remaining(leg.polyline, a.seg_i, a.s) + rest;
			} else {
				s.lead_xy = [a.x, a.y];
				s.remaining_m = leg.length_m + rest;
			}
		}
		out.push(s);
	}
	return out;
}
const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const K_WALK = 0;
const K_SEEK = 1;
const K_STAND = 2;
const K_SEAT = 3;
const K_MEET = 4;
const B = {
	floor: 0,
	wall: 1,
	facade: 2,
	ceiling: 3,
	furniture: 4,
	worksurface: 5,
	people_near: 6,
	people_far: 7,
	void: 8,
	task: 9,
	phone: 10,
	meeting: 11
};
const NB = GAZE_BUCKETS.length;
const C_FLOOR = 0;
const C_FACE = 1;
const C_CEIL = 2;
const C_OBST = 3;
const C_NEAR = 4;
const C_FAR = 5;
const C_VOID = 6;
const C_WORK = 7;
/**
* §11.1 "movers" — the viewers behind the mover face bins, along bins, peak band and top-5 signage ranking. Owner decision
* 2026-10-20, verbatim: "Signage ranking: exclude staff; count only walkers and visitors (and standing/queuing people who
* are not staff)." So: walking / seeking viewers (states 1–2) anywhere and standing / queuing viewers (states 3, 7) in a
* room this rule names, role 'staff' never (`staff: false`). Staff still count in every all-viewer G value and in E.
* ONE switch: change a field here to change the rule everywhere.
*/
const GAZE_MOVERS = {
	staff: false,
	circulation: true,
	public: true,
	tags: ["cafe-kitchen", "print-aux"]
};
/** A viewer of this role can be a mover (GAZE_MOVERS.staff). */
const isMoverRole = (role) => GAZE_MOVERS.staff || role !== "staff";
/** Standing viewers in this room count as movers (GAZE_MOVERS). */
const isMoverRoom = (r) => GAZE_MOVERS.circulation && r.is_circulation || GAZE_MOVERS.public && r.access === "public" || GAZE_MOVERS.tags.includes(r.tag);
const CACHE_CAP = 6e6;
/**
* The gaze pass for one run (§11.1). `config` is the resolved run config (§6); `env.build_hash` as `createSim`'s env.
* Feed every event record (unused kinds are ignored) before the tick's `observe`.
*/
function createGaze(plan, config, env = {}) {
	const gc = config.gaze;
	const dt = config.run.dt_s, seed = config.run.seed >>> 0;
	const [lo, hi] = gc.elev_window_deg;
	const eyeStand = gc.eye_m.stand, eyeSeat = gc.eye_m.seat, C = gc.ceiling_m;
	const nZ = Math.max(1, Math.round(gc.ceiling_m / gc.z_bin_m));
	const kernel = (k, pitch, share) => {
		const f = fan(gc.az_step_deg, k.cut_deg, k.sigma_h_deg);
		const mu = k.elev_deg + pitch;
		return {
			fanO: f.o,
			fanW: f.w,
			F: truncCdf(mu, k.sigma_v_deg, lo, hi),
			mu,
			sv: k.sigma_v_deg,
			sh: k.sigma_h_deg,
			cut: k.cut_deg,
			lo,
			hi,
			share
		};
	};
	const KER = [];
	KER[K_WALK] = kernel(gc.walk, gc.head_pitch_deg, 1);
	KER[K_SEEK] = kernel(gc.seek, 0, 1);
	KER[K_STAND] = kernel(gc.stand, gc.head_pitch_deg, 1 - gc.stand.phone_down);
	KER[K_SEAT] = kernel(gc.seat, 0, 1 - gc.seat.p_task);
	KER[K_MEET] = {
		...KER[K_SEAT],
		share: 0
	};
	const inRun = new Set(config.scenario.levels_in_run);
	const levelIds = plan.levels.map((l) => l.id).filter((id) => !inRun.size || inRun.has(id));
	const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
	const moverRoom = plan.rooms.map(isMoverRoom);
	const degree = /* @__PURE__ */ new Map();
	for (const d of plan.doors) if (isPassable(d)) for (const r of new Set(d.rooms)) degree.set(r, (degree.get(r) ?? 0) + 1);
	for (const v of plan.vertical_links) for (const s of v.stops) degree.set(s.room, (degree.get(s.room) ?? 0) + 1);
	const entryPts = /* @__PURE__ */ new Map();
	for (const e of plan.entrances) if (e.door) {
		const d = plan.doors.find((x) => x.id === e.door);
		if (d) (entryPts.get(d.level) ?? entryPts.set(d.level, []).get(d.level)).push([(d.segment[0][0] + d.segment[1][0]) / 2, (d.segment[0][1] + d.segment[1][1]) / 2]);
	} else if (e.vertical_link) {
		const v = plan.vertical_links.find((x) => x.id === e.vertical_link);
		for (const s of v?.stops ?? []) (entryPts.get(s.level) ?? entryPts.set(s.level, []).get(s.level)).push(s.point);
	}
	const entryR = plan.epsilon_m + .5;
	const levels = /* @__PURE__ */ new Map();
	for (const id of levelIds) {
		const geom = buildLevelGeom(plan, plan.levels.findIndex((l) => l.id === id), gc.face_chunk_m, gc.furniture_top_m, gc.ceiling_m);
		const fc = gc.floor_cell_m;
		const cols = Math.max(1, Math.ceil((geom.bx1 - geom.bx0) / fc - 1e-9)), rows = Math.max(1, Math.ceil((geom.by1 - geom.by0) / fc - 1e-9));
		const nF = geom.faces.length;
		const nU = Int32Array.from(geom.faces, (f) => Math.max(1, Math.ceil(f.len / gc.u_bin_m - 1e-9)));
		const uOff = new Int32Array(nF + 1);
		for (let i = 0; i < nF; i++) uOff[i + 1] = uOff[i] + nU[i];
		const targets = [], deskOf = /* @__PURE__ */ new Map();
		plan.targets.forEach((t, ti) => {
			if (t.level !== id) return;
			const ri = roomIdx.get(t.room) ?? -1, tag = ri >= 0 ? plan.rooms[ri].tag : "";
			if (t.type === "desk" || t.type === "seat" && tag === "meeting") {
				deskOf.set(ti, targets.length);
				targets.push({
					x: t.point[0],
					y: t.point[1],
					room: ri,
					outsideOnly: tag === "cellular" || tag === "meeting",
					walkersOnly: false
				});
			}
		});
		for (const ri of geom.rooms) {
			const r = plan.rooms[ri];
			if (r.tag !== "cafe-kitchen" && r.tag !== "amenity") continue;
			const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]), zc = gc.zone_cell_m;
			const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
			for (let y = y0 + zc / 2; y < y1; y += zc) for (let x = x0 + zc / 2; x < x1; x += zc) if (pointInPolygon([x, y], r.polygon)) targets.push({
				x,
				y,
				room: ri,
				outsideOnly: true,
				walkersOnly: true
			});
		}
		const tbC = 5, tbx0 = geom.gx0, tby0 = geom.gy0;
		const tnx = Math.max(1, Math.ceil(geom.gnx * geom.gc / tbC)), tny = Math.max(1, Math.ceil(geom.gny * geom.gc / tbC));
		const tl = Array.from({ length: tnx * tny }, () => []);
		targets.forEach((t, k) => {
			const i = Math.min(tnx - 1, Math.max(0, Math.floor((t.x - tbx0) / tbC))), j = Math.min(tny - 1, Math.max(0, Math.floor((t.y - tby0) / tbC)));
			tl[j * tnx + i].push(k);
		});
		const tStart = new Int32Array(tnx * tny + 1);
		for (let i = 0; i < tnx * tny; i++) tStart[i + 1] = tStart[i] + tl[i].length;
		const tItems = new Int32Array(tStart[tnx * tny]);
		tl.forEach((l, i) => tItems.set(l, tStart[i]));
		const ptb = /* @__PURE__ */ new Map();
		plan.targets.forEach((t, ti) => {
			if (t.level !== id) return;
			const key = Math.floor(t.point[0]) * 100003 + Math.floor(t.point[1]);
			(ptb.get(key) ?? ptb.set(key, []).get(key)).push(ti);
		});
		let density = null;
		try {
			density = buildDensity(buildGrid(plan, id, config.run.walk_cell_m), config.run.density_cell_m);
		} catch {
			density = null;
		}
		levels.set(id, {
			geom,
			fx0: geom.bx0,
			fy0: geom.by0,
			fc,
			cols,
			rows,
			floor: new Float64Array(cols * rows),
			nZ,
			faceZ: new Float64Array(nF * nZ),
			faceZM: new Float64Array(nF * nZ),
			uOff,
			faceU: new Float64Array(uOff[nF] * nZ),
			nU,
			ceil: new Float64Array(geom.rooms.length),
			obst: new Float64Array(geom.obstacles.length),
			totals: new Float64Array(GAZE_KINDS.length * NB),
			personS: new Float64Array(GAZE_KINDS.length),
			targets,
			deskOf,
			eAcc: new Float64Array(targets.length * 4),
			tb: {
				x0: tbx0,
				y0: tby0,
				c: tbC,
				nx: tnx,
				ny: tny,
				start: tStart,
				items: tItems
			},
			ptb,
			bodies: [],
			bodyCells: /* @__PURE__ */ new Map(),
			density,
			dcount: density ? new Int32Array(density.nx * density.ny) : null,
			dtouched: [],
			chk: /* @__PURE__ */ new Float64Array(6),
			cache: /* @__PURE__ */ new Map(),
			last: /* @__PURE__ */ new Map(),
			tick: 0,
			prevBodies: /* @__PURE__ */ new Map(),
			moved: []
		});
	}
	let cacheNumbers = 0;
	const seatDir = /* @__PURE__ */ new Map();
	const defaultHeading = (p, ri) => {
		const c = centroid(plan.rooms[ri].polygon);
		return p[0] === c[0] && p[1] === c[1] ? 0 : Math.atan2(c[1] - p[1], c[0] - p[0]) * 180 / Math.PI;
	};
	function seatHeading(ls, ti) {
		const v = seatDir.get(ti);
		if (v !== void 0) return v;
		const t = plan.targets[ti], ri = roomIdx.get(t.room) ?? -1;
		let h = t.heading_deg * D2R;
		if (!(!t.auto_generated && ri >= 0 && t.heading_deg !== defaultHeading(t.point, ri)) && ri >= 0) {
			const [x, y] = t.point, poly = plan.rooms[ri].polygon;
			let bd = 1, bp = null;
			const consider = ([[ax, ay], [bx, by]]) => {
				const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
				const s = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
				const px = ax + s * dx, py = ay + s * dy, d = Math.hypot(px - x, py - y);
				if (d < bd && d > .05 && pointInPolygon([px - (px - x) * .05 / d, py - (py - y) * .05 / d], poly)) {
					bd = d;
					bp = [px, py];
				}
			};
			for (const o of ls.geom.obstacles) {
				if (!o.blocks || o.x0 > x + 1 || o.x1 < x - 1 || o.y0 > y + 1 || o.y1 < y - 1) continue;
				for (const e of edges(o.poly)) consider(e);
			}
			for (const sg of ls.geom.segs) if (sg.blocks) consider([sg.a, sg.b]);
			if (bp) h = Math.atan2(bp[1] - y, bp[0] - x);
		}
		seatDir.set(ti, h);
		return h;
	}
	function targetNear(ls, x, y) {
		let best = -1, bd = .3;
		const cx = Math.floor(x), cy = Math.floor(y);
		for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const ti of ls.ptb.get(i * 100003 + j) ?? []) {
			const p = plan.targets[ti].point, d = Math.hypot(p[0] - x, p[1] - y);
			if (d <= bd && (best < 0 || d < bd || ti < best)) {
				if (d < bd) bd = d;
				best = ti;
			}
		}
		return best;
	}
	const seekers = /* @__PURE__ */ new Map();
	const seekOf = (id) => {
		let s = seekers.get(id);
		if (!s) {
			s = {
				seen: false,
				prevState: 0,
				prevLift: false,
				px: 0,
				py: 0,
				plevel: "",
				entry: null,
				win: [],
				lobby: [],
				lastRem: 0,
				walkRem: false,
				armed: false
			};
			seekers.set(id, s);
		}
		return s;
	};
	const decide = (role, id, n) => role === "visitor" || gc.seek.p_regular > 0 && seekU(seed, id, n) < gc.seek.p_regular;
	const dur = gc.seek.duration_s;
	function seekStep(s, t) {
		const st = seekOf(s.id), n = Math.round(t / dt);
		if (!st.seen) {
			st.seen = true;
			for (const p of entryPts.get(s.level) ?? []) if (Math.hypot(p[0] - s.x, p[1] - s.y) <= entryR) {
				st.entry = {
					t0: t,
					n,
					walked: 0
				};
				break;
			}
		} else if (st.entry && st.plevel === s.level) st.entry.walked += Math.hypot(s.x - st.px, s.y - st.py);
		const lift = s.state === 3 && s.lift_wait === true;
		if (lift && !(st.seen && st.prevLift)) {
			st.win.push(t, t + dur, n);
			st.lobby.push(t, t + dur, n);
		}
		if (st.prevState === 4 && s.state !== 4) st.win.push(t, t + dur, n);
		const walking = s.state === 1 || s.state === 2;
		if (walking && s.remaining_m !== void 0) {
			if (!st.walkRem || s.remaining_m > st.lastRem + .5) st.armed = true;
			if (st.armed && s.remaining_m <= gc.seek.final_m) {
				st.win.push(t, t + dur, n);
				st.armed = false;
			}
			st.lastRem = s.remaining_m;
			st.walkRem = true;
		}
		let seek = false;
		if (walking) {
			const e = st.entry;
			if (e && (e.walked < gc.seek.entry_m || t < e.t0 + dur - 1e-9) && decide(s.role, s.id, e.n)) seek = true;
			for (let i = 0; !seek && i < st.win.length; i += 3) if (st.win[i] <= t + 1e-9 && t < st.win[i + 1] - 1e-9 && decide(s.role, s.id, st.win[i + 2])) seek = true;
		} else if (lift) {
			for (let i = 0; !seek && i < st.lobby.length; i += 3) if (st.lobby[i] <= t + 1e-9 && t < st.lobby[i + 1] - 1e-9 && decide(s.role, s.id, st.lobby[i + 2])) seek = true;
		}
		if (st.entry && st.entry.walked >= gc.seek.entry_m && t >= st.entry.t0 + dur - 1e-9) st.entry = null;
		if (st.win.length) {
			const keep = [];
			for (let i = 0; i < st.win.length; i += 3) if (st.win[i + 1] - 1e-9 > t) keep.push(st.win[i], st.win[i + 1], st.win[i + 2]);
			st.win = keep;
		}
		if (st.lobby.length) {
			const keep = [];
			for (let i = 0; i < st.lobby.length; i += 3) if (st.lobby[i + 1] - 1e-9 > t) keep.push(st.lobby[i], st.lobby[i + 1], st.lobby[i + 2]);
			st.lobby = keep;
		}
		st.prevState = s.state;
		st.prevLift = lift;
		st.px = s.x;
		st.py = s.y;
		st.plevel = s.level;
		return seek;
	}
	let FL = 0, FH = 1, elo = 0, ehi = 0, done = false, wkS = 0, FS = () => 0, outS = [];
	/** Seated viewer's own desk(s): local polygon elements whose footprint's nearest point is within 1.0 m; mass ending on them goes to `worksurface` only. */
	let ownS = null;
	let gS = null;
	const iR = [], iO = [], iH = [], iC = [], iA = [];
	const evR = [], evT = [], evI = [], ord = [], active = [];
	const push = (code, a, b, dF) => {
		if (dF > 0) outS.push(code, a, b, dF * wkS);
	};
	function low(e, code, a) {
		if (!(e > elo)) return;
		if (e > ehi) e = ehi;
		let v = FS(e);
		if (v > FH) v = FH;
		if (v > FL) {
			push(code, a, 0, v - FL);
			FL = v;
		}
		elo = e;
		if (FL >= FH) done = true;
	}
	function high(e, room) {
		if (!(e < ehi)) return;
		if (e < elo) e = elo;
		let v = FS(e);
		if (v < FL) v = FL;
		if (v < FH) {
			const l = room >= 0 ? gS.roomLocal.get(room) ?? -1 : -1;
			push(l >= 0 ? C_CEIL : C_VOID, l, 0, FH - v);
			FH = v;
		}
		ehi = e;
		if (FL >= FH) done = true;
	}
	function floorPart(ls, ox, oy, dx, dy, h, ra, rb) {
		if (elo >= 0) return;
		const rs = elo <= -90 ? 0 : h / Math.tan(-elo * D2R);
		let r0 = Math.max(ra, rs);
		if (r0 >= rb) return;
		const fc = ls.fc, fx0 = ls.fx0, fy0 = ls.fy0;
		const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
		let ix = 0, iy = 0, rx = Infinity, ry = Infinity;
		if (dx !== 0) {
			const p = ox + dx * r0;
			ix = dx > 0 ? Math.floor((p - fx0) / fc) + 1 : Math.ceil((p - fx0) / fc) - 1;
			rx = (fx0 + ix * fc - ox) / dx;
			while (rx <= r0) {
				ix += sx;
				rx = (fx0 + ix * fc - ox) / dx;
			}
		}
		if (dy !== 0) {
			const p = oy + dy * r0;
			iy = dy > 0 ? Math.floor((p - fy0) / fc) + 1 : Math.ceil((p - fy0) / fc) - 1;
			ry = (fy0 + iy * fc - oy) / dy;
			while (ry <= r0) {
				iy += sy;
				ry = (fy0 + iy * fc - oy) / dy;
			}
		}
		let prev = -2;
		for (;;) {
			let r1 = Math.min(rx, ry, rb);
			if (r1 >= rb - 1e-9) r1 = rb;
			let cell;
			if (r1 - r0 < 1e-9 && prev !== -2) cell = prev;
			else {
				const m = (r0 + r1) / 2, x = ox + dx * m, y = oy + dy * m;
				const c = Math.floor((x - fx0) / fc), r = Math.floor((y - fy0) / fc);
				cell = c < 0 || r < 0 || c >= ls.cols || r >= ls.rows ? -1 : r * ls.cols + c;
			}
			low(Math.atan2(-h, r1) * R2D, cell >= 0 ? C_FLOOR : C_VOID, cell);
			prev = cell;
			if (r1 >= rb || done) return;
			if (rx <= r1 + 1e-12) {
				ix += sx;
				rx = (fx0 + ix * fc - ox) / dx;
			}
			if (ry <= r1 + 1e-12) {
				iy += sy;
				ry = (fy0 + iy * fc - oy) / dy;
			}
			r0 = r1;
		}
	}
	function segment(ls, ox, oy, dx, dy, h, ra, rb, room) {
		if (done || rb <= ra) return;
		let G = -1, gi = -1;
		for (let q = 0; q < active.length; q++) {
			const k = active[q];
			if (iH[k] > G) {
				G = iH[k];
				gi = k;
			}
		}
		if (gi < 0) floorPart(ls, ox, oy, dx, dy, h, ra, rb);
		else if (G < h) low(Math.atan2(G - h, rb) * R2D, iC[gi], iA[gi]);
		if (!done) high(Math.atan2(C - h, rb) * R2D, room);
	}
	/**
	* Element crossing c of the ray at distance r (owner 2026-10-20, elements; §11.1 "First hit"): the still-free mass
	* (FL, FH) meets the element with transmission tau (constant over the elevation piece being swept): (1 − tau) of it
	* ends there — a polygon on its obstacle record (furniture), a segment on the viewer-side face's height bins (and
	* along bin) — and tau of it passes on, keeping its elevation interval.
	*/
	function crossing(ls, ray, c, tau, ox, oy, dx, dy, h) {
		if (FH > FL && tau < 1) {
			const g = ls.geom, dep = 1 - tau, i = ray.cxI[c];
			if (ray.cxK[c] === 1) push(ownS?.has(i) ? C_WORK : C_OBST, i, 0, (FH - FL) * dep);
			else {
				const s = g.segs[i], t = ray.cxR[c], u = ray.cxU[c];
				const side = (s.b[0] - s.a[0]) * (oy - s.a[1]) - (s.b[1] - s.a[1]) * (ox - s.a[0]) >= 0 ? 0 : 1;
				const chunk = Math.min(s.n - 1, Math.max(0, Math.floor(u * s.n))), fi = s.base + side * s.n + chunk, f = g.faces[fi];
				const ub = Math.min(ls.nU[fi] - 1, Math.max(0, Math.floor((u * s.len - chunk * f.len) / gc.u_bin_m)));
				let cum = FL;
				for (let k = 1; k < nZ; k++) {
					let v = FS(Math.atan2(k * gc.z_bin_m - h, t) * R2D);
					if (v < cum) v = cum;
					if (v > FH) v = FH;
					push(C_FACE, fi, k - 1 + nZ * ub, (v - cum) * dep);
					cum = v;
				}
				push(C_FACE, fi, nZ - 1 + nZ * ub, (FH - cum) * dep);
			}
		}
		wkS *= tau;
		if (tau === 0) done = true;
	}
	/**
	* τ of crossing c for the elevation line e (degrees) — constant over a piece between the breakpoints of `sweepRay`.
	* A segment at the height where e meets its plane; a polygon prism at the height where e enters it (side, top or
	* underside); 1 when e passes it by.
	*/
	function crossingTau(ls, ray, c, e, h) {
		const tm = Math.tan(e * D2R), i = ray.cxI[c];
		if (ray.cxK[c] === 0) return tauAt(ls.geom.segs[i].el, h + ray.cxR[c] * tm);
		const el = ls.geom.obstacles[i].el, z0 = h + ray.cxR[c] * tm, z1 = h + ray.cxR1[c] * tm;
		if (z0 >= el.bottom_m && z0 <= el.height_m) return tauAt(el, z0);
		if (z0 > el.height_m && z1 <= el.height_m) return tauAt(el, el.height_m);
		if (z0 < el.bottom_m && z1 >= el.bottom_m) return tauAt(el, el.bottom_m);
		return 1;
	}
	/**
	* One ray's capture list. With no element crossing, the single sweep over the kernel's elevation window (the pass as
	* before elements). With crossings, the window is split where a crossing's τ can change (each of its τ heights —
	* bottom, top, band ends — at its entry and exit distances), so τ is constant on each piece; consecutive pieces with
	* the same τ list are merged and each piece is swept with its crossings as distance-ordered events (D: exact, closed
	* form; mass conserved per piece).
	*/
	function sweepRay(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out) {
		const nC = ray.cxR.length;
		if (!nC) {
			sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, K.lo, K.hi, 0, 1, null);
			return;
		}
		const g = ls.geom, bps = [];
		for (let c = 0; c < nC; c++) {
			const el = ray.cxK[c] === 0 ? g.segs[ray.cxI[c]].el : g.obstacles[ray.cxI[c]].el;
			for (const z of tauBreaks(el)) for (const r of ray.cxK[c] === 0 ? [ray.cxR[c]] : [ray.cxR[c], ray.cxR1[c]]) {
				const e = Math.atan2(z - h, r) * R2D;
				if (e > K.lo && e < K.hi) bps.push(e);
			}
		}
		bps.sort((a, b) => a - b);
		const cuts = [K.lo];
		for (const e of bps) if (e > cuts[cuts.length - 1]) cuts.push(e);
		cuts.push(K.hi);
		let pa = cuts[0], prev = null;
		for (let i = 0; i + 1 < cuts.length; i++) {
			const em = (cuts[i] + cuts[i + 1]) / 2, taus = new Float64Array(nC);
			for (let c = 0; c < nC; c++) taus[c] = crossingTau(ls, ray, c, em, h);
			if (prev && !taus.every((v, c) => v === prev[c])) {
				sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, pa, cuts[i], pa === K.lo ? 0 : K.F.F(pa), K.F.F(cuts[i]), prev);
				pa = cuts[i];
			}
			prev = taus;
		}
		sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, pa, K.hi, pa === K.lo ? 0 : K.F.F(pa), 1, prev);
	}
	function sweep(ls, ox, oy, dx, dy, ray, bod, K, h, seat, wk, room0, out, ea, eb, fa, fb, taus) {
		if (!(fb > fa)) return;
		const g = ls.geom;
		gS = g;
		FS = K.F.F;
		outS = out;
		wkS = wk;
		ownS = seat ? seatOwn : null;
		FL = fa;
		FH = fb;
		elo = ea;
		ehi = eb;
		done = false;
		iR.length = 0;
		iO.length = 0;
		iH.length = 0;
		iC.length = 0;
		iA.length = 0;
		for (let k = 0; k < ray.obI.length; k++) {
			iR.push(ray.obIn[k]);
			iO.push(ray.obOut[k]);
			iH.push(g.obstacles[ray.obI[k]].H);
			iC.push(ownS?.has(ray.obI[k]) ? C_WORK : C_OBST);
			iA.push(ray.obI[k]);
		}
		if (bod) for (let k = 0; k < bod.length; k += 4) {
			iR.push(bod[k]);
			iO.push(bod[k + 1]);
			iH.push(bod[k + 2]);
			iC.push(bod[k + 3]);
			iA.push(0);
		}
		evR.length = 0;
		evT.length = 0;
		evI.length = 0;
		ord.length = 0;
		active.length = 0;
		for (let k = 0; k < iR.length; k++) {
			evR.push(iR[k], iO[k]);
			evT.push(2, 0);
			evI.push(k, k);
		}
		for (let k = 0; k < ray.doorT.length; k++) {
			evR.push(ray.doorT[k]);
			evT.push(1);
			evI.push(ray.doorI[k]);
		}
		if (taus) {
			for (let c = 0; c < taus.length; c++) if (taus[c] < 1) {
				evR.push(ray.cxR[c]);
				evT.push(3);
				evI.push(c);
			}
		}
		for (let i = 0; i < evR.length; i++) {
			if (!(evR[i] < ray.R)) continue;
			let j = ord.length;
			ord.push(i);
			while (j > 0) {
				const a = ord[j - 1];
				if (evR[a] < evR[i] || evR[a] === evR[i] && (evT[a] < evT[i] || evT[a] === evT[i] && evI[a] <= evI[i])) break;
				ord[j] = a;
				j--;
			}
			ord[j] = i;
		}
		let room = room0, rPrev = 0;
		for (let q = 0; q < ord.length; q++) {
			if (done) break;
			const e = ord[q], r = evR[e];
			segment(ls, ox, oy, dx, dy, h, rPrev, r, room);
			if (done) break;
			rPrev = Math.max(rPrev, r);
			const ty = evT[e], k = evI[e];
			if (ty === 0) {
				const p = active.indexOf(k);
				if (p >= 0) active.splice(p, 1);
			} else if (ty === 1) {
				const d = g.doors[k];
				if (room === d.a) room = d.b;
				else if (room === d.b) room = d.a;
				else room = roomAt$2(g, plan, ox + dx * (r + .05), oy + dy * (r + .05));
			} else if (ty === 3) crossing(ls, ray, k, taus[k], ox, oy, dx, dy, h);
			else {
				active.push(k);
				low(Math.atan2(iH[k] - h, r) * R2D, iC[k], iA[k]);
			}
		}
		if (!done) segment(ls, ox, oy, dx, dy, h, rPrev, ray.R, room);
		if (done || !(FH > FL)) return;
		if (ray.face < 0) {
			push(C_VOID, 0, 0, FH - FL);
			return;
		}
		const f = g.faces[ray.face], R = ray.R, F = FS;
		const hx = ox + dx * R - f.a[0], hy = oy + dy * R - f.a[1];
		const nU = ls.nU[ray.face];
		const ub = Math.min(nU - 1, Math.max(0, Math.floor((hx * (f.b[0] - f.a[0]) + hy * (f.b[1] - f.a[1])) / f.len / gc.u_bin_m)));
		let cum = FL;
		for (let k = 1; k < nZ; k++) {
			let v = F(Math.atan2(k * gc.z_bin_m - h, R) * R2D);
			if (v < cum) v = cum;
			if (v > FH) v = FH;
			push(C_FACE, ray.face, k - 1 + nZ * ub, v - cum);
			cum = v;
		}
		push(C_FACE, ray.face, nZ - 1 + nZ * ub, FH - cum);
	}
	function apply(ls, list, scale, kind, mover, acc) {
		const tot = ls.totals, o = kind * NB;
		for (let i = 0; i < list.length; i += 4) {
			const code = list[i], a = list[i + 1], b = list[i + 2], m = list[i + 3] * scale;
			switch (code) {
				case C_FLOOR:
					ls.floor[a] += m;
					tot[o + B.floor] += m;
					acc[0] += m;
					break;
				case C_FACE: {
					const z = b % nZ, u = (b - z) / nZ;
					ls.faceZ[a * nZ + z] += m;
					tot[o + (ls.geom.faces[a].facade ? B.facade : B.wall)] += m;
					if (mover) {
						ls.faceZM[a * nZ + z] += m;
						ls.faceU[(ls.uOff[a] + u) * nZ + z] += m;
					}
					break;
				}
				case C_CEIL:
					ls.ceil[a] += m;
					tot[o + B.ceiling] += m;
					break;
				case C_OBST:
					ls.obst[a] += m;
					tot[o + B.furniture] += m;
					acc[0] += m;
					break;
				case C_NEAR:
					tot[o + B.people_near] += m;
					acc[1] += m;
					break;
				case C_FAR:
					tot[o + B.people_far] += m;
					acc[1] += m;
					break;
				case C_VOID:
					tot[o + B.void] += m;
					break;
				case C_WORK: tot[o + B.worksurface] += m;
			}
		}
	}
	const sampleAcc = /* @__PURE__ */ new Float64Array(2);
	const scratch = [];
	function bodiesOnRays(ls, s, theta, K, rc, rsn, rmax, rays) {
		const n = K.fanO.length, out = new Array(n).fill(null);
		const rb = gc.body.r_m, reach = rmax + rb, step = gc.az_step_deg, reach2 = reach * reach;
		const bodies = ls.bodies;
		const cT = Math.cos(theta), sT = Math.sin(theta);
		const cosLim = Math.cos(Math.min(Math.PI, (K.cut + Math.asin(Math.min(1, rb)) * R2D + .5) * D2R));
		for (let bi = 0; bi < bodies.length; bi++) {
			const b = bodies[bi];
			if (b.id === s.id) continue;
			const vx = b.x - s.x, vy = b.y - s.y, d2 = vx * vx + vy * vy;
			if (d2 >= reach2 || d2 <= rb * rb) continue;
			const dot = vx * cT + vy * sT;
			if (d2 >= 1 && dot < Math.sqrt(d2) * cosLim) continue;
			const half = Math.asin(rb / Math.sqrt(d2)) * R2D;
			const off = Math.atan2(cT * vy - sT * vx, dot) * R2D;
			const k0 = Math.max(0, Math.ceil((off - half - K.fanO[0]) / step - 1e-9)), k1 = Math.min(n - 1, Math.floor((off + half - K.fanO[0]) / step + 1e-9));
			for (let k = k0; k <= k1; k++) {
				const dx = rc[k], dy = rsn[k];
				const proj = vx * dx + vy * dy, perp2 = d2 - proj * proj;
				if (proj <= 0 || perp2 >= rb * rb) continue;
				const q = Math.sqrt(rb * rb - perp2), rin = proj - q;
				if (!(rin > 0) || rin >= rays[k].R) continue;
				(out[k] ??= []).push(rin, proj + q, b.H, rin < gc.near_m ? C_NEAR : C_FAR);
			}
		}
		return out;
	}
	function exposure(ls, s, theta, K, h, room, walker, out) {
		const tb = ls.tb, R = gc.max_m, zt = gc.target_z_m;
		const i0 = Math.max(0, Math.floor((s.x - R - tb.x0) / tb.c)), i1 = Math.min(tb.nx - 1, Math.floor((s.x + R - tb.x0) / tb.c));
		const j0 = Math.max(0, Math.floor((s.y - R - tb.y0) / tb.c)), j1 = Math.min(tb.ny - 1, Math.floor((s.y + R - tb.y0) / tb.c));
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
			const c = j * tb.nx + i;
			for (let q = tb.start[c]; q < tb.start[c + 1]; q++) {
				const k = tb.items[q], t = ls.targets[k];
				if (t.walkersOnly && !walker) continue;
				if (t.outsideOnly && t.room === room) continue;
				const vx = t.x - s.x, vy = t.y - s.y, D = Math.hypot(vx, vy);
				if (D <= .3 || D > R) continue;
				let o = (Math.atan2(vy, vx) - theta) * R2D;
				o = (o % 360 + 540) % 360 - 180;
				if (Math.abs(o) > gc.in_view_deg) continue;
				const T = sightLine(ls.geom, s.x, s.y, h, t.x, t.y, zt);
				if (!(T > 0)) continue;
				let look = 0;
				if (K.share > 0 && Math.abs(o) <= K.cut) {
					const e = Math.atan2(zt - h, D) * R2D;
					if (e >= K.lo && e <= K.hi) look = Math.exp(-(o * o) / (2 * K.sh * K.sh)) * Math.exp(-((e - K.mu) * (e - K.mu)) / (2 * K.sv * K.sv)) * K.share;
				}
				out.push(k, T, look * T);
			}
		}
	}
	const noAcc = /* @__PURE__ */ new Float64Array(2);
	const newEntry = (ls, rays, rmax, kind, mover, nR, v) => ({
		ls,
		kind,
		mover,
		eGroup: 0,
		...v,
		key: "",
		bodLast: null,
		bodTick: -2,
		rays,
		lists: new Array(nR).fill(null),
		rmax,
		cur: new Array(nR).fill(null),
		curBod: new Array(nR).fill(null),
		pend: new Float64Array(nR),
		e: [],
		ePend: 0
	});
	function sameBodies(a, b) {
		if (a === b) return true;
		if (!a || !b || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
		return true;
	}
	function flushEntry(en) {
		const ls = en.ls;
		for (let k = 0; k < en.pend.length; k++) {
			if (en.pend[k] > 0 && en.cur[k]) apply(ls, en.cur[k], en.pend[k], en.kind, en.mover, noAcc);
			en.pend[k] = 0;
		}
		if (en.ePend > 0) {
			const e = en.e, w = en.ePend;
			for (let i = 0; i < e.length; i += 3) {
				const p = e[i] * 4 + en.eGroup;
				ls.eAcc[p] += e[i + 1] * w;
				ls.eAcc[p + 1] += e[i + 2] * w;
			}
			en.ePend = 0;
		}
	}
	/** Apply every pending accumulation (levels in run order, entries in insertion order); optionally drop the cache. */
	function flushAll(clear) {
		for (const id of levelIds) {
			const l = levels.get(id);
			for (const en of l.cache.values()) flushEntry(en);
			if (clear) {
				l.cache.clear();
				l.last.clear();
			}
		}
	}
	/** Seated viewer's own desk elements (§11.1, seated geometric): seen polygon elements whose footprint's nearest point is within 1.0 m. */
	let seatOwn = null;
	function ownDesks(g, x, y) {
		const out = /* @__PURE__ */ new Set();
		g.obstacles.forEach((o, k) => {
			if (!o.seen || o.x0 > x + 1 || o.x1 < x - 1 || o.y0 > y + 1 || o.y1 < y - 1) return;
			if (pointInPolygon([x, y], o.poly)) {
				out.add(k);
				return;
			}
			for (const [[ax, ay], [bx, by]] of edges(o.poly)) {
				const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
				if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= 1) {
					out.add(k);
					return;
				}
			}
		});
		return out;
	}
	function view(ls, s, seek) {
		const g = ls.geom, sample_s = gc.sample_s;
		const prev = s.state === 3 || s.state === 6 || s.state === 7 ? ls.last.get(s.id) : void 0;
		const unmoved = !!prev && prev.x === s.x && prev.y === s.y && s.state === 6 === (prev.kind === K_SEAT || prev.kind === K_MEET);
		const room = unmoved ? prev.room : roomAt$2(g, plan, s.x, s.y);
		let kind, theta = s.heading_rad;
		if (s.state === 1 || s.state === 2) {
			kind = seek ? K_SEEK : K_WALK;
			if (s.lead_xy && Math.hypot(s.lead_xy[0] - s.x, s.lead_xy[1] - s.y) > .15) theta = Math.atan2(s.lead_xy[1] - s.y, s.lead_xy[0] - s.x);
		} else if (s.state === 6) {
			kind = room >= 0 && plan.rooms[room].tag === "meeting" ? K_MEET : K_SEAT;
			if (unmoved) theta = prev.theta;
			else {
				const ti = targetNear(ls, s.x, s.y);
				if (ti >= 0) theta = seatHeading(ls, ti);
			}
		} else kind = s.state === 3 && seek ? K_SEEK : K_STAND;
		const tot = ls.totals, o = kind * NB;
		ls.personS[kind] += sample_s;
		if (s.role === "visitor" && (kind === K_WALK || kind === K_SEEK)) {
			ls.chk[5] += sample_s;
			if (kind === K_SEEK) ls.chk[4] += sample_s;
		}
		const K = KER[kind];
		const seated = s.state === 6, walker = s.state === 1 || s.state === 2;
		const h = seated ? eyeSeat : eyeStand;
		const eGroup = seated ? 2 : 0;
		const stationary = kind === K_STAND || kind === K_SEAT || kind === K_MEET;
		const lastE = stationary ? ls.last.get(s.id) : void 0;
		const mover = isMoverRole(s.role) && (walker || (s.state === 3 || s.state === 7) && room >= 0 && moverRoom[room]);
		const same = !!lastE && lastE.x === s.x && lastE.y === s.y && lastE.theta === theta && lastE.kind === kind && lastE.room === room && lastE.mover === mover && ls.cache.get(lastE.key) === lastE;
		const key = stationary ? same ? lastE.key : `${s.x},${s.y},${theta},${kind},${room},${mover ? 1 : 0}` : "";
		let entry = same ? lastE : stationary ? ls.cache.get(key) : void 0;
		const fresh = stationary && !entry;
		sampleAcc[0] = 0;
		sampleAcc[1] = 0;
		if (kind === K_MEET) tot[o + B.meeting] += sample_s;
		else {
			if (kind === K_STAND) tot[o + B.phone] += sample_s * gc.stand.phone_down;
			if (kind === K_SEAT) tot[o + B.task] += sample_s * gc.seat.p_task;
			const scale = sample_s * K.share;
			seatOwn = kind === K_SEAT ? ownDesks(g, s.x, s.y) : null;
			const nR = K.fanO.length;
			let rc, rsn;
			if (entry && entry.rc.length === nR) {
				rc = entry.rc;
				rsn = entry.rsn;
			} else {
				rc = new Float64Array(nR);
				rsn = new Float64Array(nR);
				for (let k = 0; k < nR; k++) {
					const a = theta + K.fanO[k] * D2R;
					rc[k] = Math.cos(a);
					rsn[k] = Math.sin(a);
				}
			}
			let rays, rmax = 0;
			if (entry) {
				rays = entry.rays;
				rmax = entry.rmax;
			} else {
				const inside = obstaclesAt(g, s.x, s.y);
				rays = new Array(nR);
				for (let k = 0; k < nR; k++) {
					rays[k] = castRay(g, s.x, s.y, rc[k], rsn[k], gc.max_m, inside);
					if (rays[k].R > rmax) rmax = rays[k].R;
				}
				if (fresh) entry = newEntry(ls, rays, rmax, kind, mover, nR, {
					x: s.x,
					y: s.y,
					theta,
					room,
					rc,
					rsn
				});
			}
			let bodies;
			const reach = rmax + gc.body.r_m, reach2 = reach * reach;
			let near = false;
			if (entry && entry.bodTick === ls.tick - 1) for (let i = 0; i < ls.moved.length && !near; i += 2) {
				const dx = ls.moved[i] - s.x, dy = ls.moved[i + 1] - s.y;
				near = dx * dx + dy * dy < reach2;
			}
			if (entry && entry.bodTick === ls.tick - 1 && !near) bodies = entry.bodLast;
			else bodies = ls.bodies.length > 1 ? bodiesOnRays(ls, s, theta, K, rc, rsn, rmax, rays) : null;
			if (entry) {
				entry.bodLast = bodies;
				entry.bodTick = ls.tick;
			}
			for (let k = 0; k < nR; k++) {
				const bod = bodies ? bodies[k] : null;
				if (entry) {
					if (entry.cur[k] && sameBodies(entry.curBod[k], bod)) {
						entry.pend[k] += scale;
						continue;
					}
					if (entry.pend[k] > 0 && entry.cur[k]) apply(ls, entry.cur[k], entry.pend[k], kind, mover, noAcc);
					let list = !bod ? entry.lists[k] : null;
					if (!list) {
						list = [];
						sweepRay(ls, s.x, s.y, rc[k], rsn[k], rays[k], bod, K, h, kind === K_SEAT, K.fanW[k], room, list);
						if (!bod) {
							entry.lists[k] = list;
							cacheNumbers += list.length;
						}
					}
					entry.cur[k] = list;
					entry.curBod[k] = bod;
					entry.pend[k] = scale;
					continue;
				}
				scratch.length = 0;
				sweepRay(ls, s.x, s.y, rc[k], rsn[k], rays[k], bod, K, h, kind === K_SEAT, K.fanW[k], room, scratch);
				apply(ls, scratch, scale, kind, mover, sampleAcc);
			}
		}
		if (stationary) {
			if (fresh) {
				entry ??= newEntry(ls, [], 0, kind, false, 0, {
					x: s.x,
					y: s.y,
					theta,
					room,
					rc: /* @__PURE__ */ new Float64Array(0),
					rsn: /* @__PURE__ */ new Float64Array(0)
				});
				entry.key = key;
				entry.eGroup = eGroup;
				exposure(ls, s, theta, K, h, room, walker, entry.e);
				cacheNumbers += entry.e.length;
				if (cacheNumbers > CACHE_CAP) {
					flushAll(true);
					cacheNumbers = 0;
				}
				ls.cache.set(key, entry);
			}
			entry.ePend += sample_s;
			ls.last.set(s.id, entry);
		} else {
			scratch.length = 0;
			exposure(ls, s, theta, K, h, room, walker, scratch);
			for (let i = 0; i < scratch.length; i += 3) {
				const p = scratch[i] * 4 + eGroup;
				ls.eAcc[p] += scratch[i + 1] * sample_s;
				ls.eAcc[p + 1] += scratch[i + 2] * sample_s;
			}
		}
		if (kind === K_WALK && ls.density && ls.dcount) {
			const d = ls.density, ix = Math.floor((s.x - d.x0) / d.cell), iy = Math.floor((s.y - d.y0) / d.cell);
			let n = 0, A = 0;
			for (let y = iy - 1; y <= iy + 1; y++) for (let x = ix - 1; x <= ix + 1; x++) {
				if (x < 0 || y < 0 || x >= d.nx || y >= d.ny) continue;
				n += ls.dcount[y * d.nx + x];
				A += d.area[y * d.nx + x];
			}
			n = Math.max(0, n - 1);
			const cls = losClass(n > 0 && A > 0 ? A / n : Infinity, config.parameters.los.walkway);
			if (cls === "A" || cls === "B") {
				ls.chk[0] += sample_s;
				ls.chk[1] += sampleAcc[1];
			} else if (cls === "E" || cls === "F") {
				ls.chk[2] += sample_s;
				ls.chk[3] += sampleAcc[1];
			}
		}
	}
	return {
		observe(t_s, samples) {
			const byLevel = /* @__PURE__ */ new Map();
			for (const s of samples) {
				if (!levels.get(s.level)) continue;
				(byLevel.get(s.level) ?? byLevel.set(s.level, []).get(s.level)).push(s);
			}
			for (const [id, list] of byLevel) {
				const ls = levels.get(id);
				ls.bodies = [];
				ls.bodyCells = /* @__PURE__ */ new Map();
				for (const s of list) {
					if (s.state === 1 || s.state === 2 || s.state === 3 || s.state === 7 || s.state === 6) {
						const k = ls.bodies.length, key = Math.floor(s.x / 2) * 100003 + Math.floor(s.y / 2);
						ls.bodies.push({
							x: s.x,
							y: s.y,
							H: s.state === 6 ? gc.body.h_seat_m : gc.body.h_stand_m,
							id: s.id
						});
						(ls.bodyCells.get(key) ?? ls.bodyCells.set(key, []).get(key)).push(k);
					}
					if (ls.density && ls.dcount && s.state !== 4 && s.state !== 5 && s.state !== 8) {
						const d = ls.density, ix = Math.floor((s.x - d.x0) / d.cell), iy = Math.floor((s.y - d.y0) / d.cell);
						if (ix >= 0 && iy >= 0 && ix < d.nx && iy < d.ny) {
							ls.dcount[iy * d.nx + ix]++;
							ls.dtouched.push(iy * d.nx + ix);
						}
					}
				}
				ls.tick++;
				ls.moved.length = 0;
				const now = /* @__PURE__ */ new Map();
				for (const b of ls.bodies) {
					now.set(b.id, b);
					const p = ls.prevBodies.get(b.id);
					if (!p || p.x !== b.x || p.y !== b.y || p.H !== b.H) {
						ls.moved.push(b.x, b.y);
						if (p) ls.moved.push(p.x, p.y);
					}
				}
				for (const [id, p] of ls.prevBodies) if (!now.has(id)) ls.moved.push(p.x, p.y);
				ls.prevBodies = now;
				for (const s of list) {
					const seek = seekStep(s, t_s);
					if (s.state === 1 || s.state === 2 || s.state === 3 || s.state === 6 || s.state === 7) view(ls, s, seek);
				}
				if (ls.dcount) {
					for (const c of ls.dtouched) ls.dcount[c] = 0;
					ls.dtouched.length = 0;
				}
				ls.bodies = [];
				ls.bodyCells = /* @__PURE__ */ new Map();
			}
		},
		event(rec) {
			if (rec.kind === "door_crossing") {
				const d = plan.doors.find((x) => x.id === rec.door);
				if (!d) return;
				const into = rec.dir === "ab" ? d.rooms[1] : d.rooms[0];
				if (into === "outside" || (degree.get(into) ?? 0) < gc.seek.branch_degree) return;
				seekOf(rec.actor).win.push(rec.t, rec.t + dur, Math.round(rec.t / dt));
			}
		},
		result() {
			flushAll(false);
			const out = {
				gaze_version: "1.0",
				run: {
					plan_hash: hashOf(plan),
					config_hash: configHash(config),
					seed: config.run.seed,
					build_hash: env.build_hash ?? "dev"
				},
				gaze_hash: hashOf(gc),
				sample_s: gc.sample_s,
				levels: []
			};
			for (const id of levelIds) out.levels.push(levelResult(levels.get(id), id));
			return out;
		}
	};
	function levelResult(ls, id) {
		const g = ls.geom;
		const person_s = Object.fromEntries(GAZE_KINDS.map((k, i) => [k, ls.personS[i]]));
		const sumP = ls.personS.reduce((a, b) => a + b, 0);
		const totals = Object.fromEntries(GAZE_KINDS.map((k, i) => [k, Object.fromEntries(GAZE_BUCKETS.map((b, j) => [b, ls.totals[i * NB + j]]))]));
		const faces = g.faces.map((f, i) => {
			const zm = ls.faceZM.slice(i * nZ, (i + 1) * nZ);
			return {
				id: f.id,
				room: f.roomId,
				a: f.a,
				b: f.b,
				len: f.len,
				facade: f.facade,
				z_bins: ls.faceZ.slice(i * nZ, (i + 1) * nZ),
				z_bins_movers: zm,
				n_u: ls.nU[i],
				u_bins: ls.faceU.slice(ls.uOff[i] * nZ, ls.uOff[i + 1] * nZ),
				peak_band: gazePeakBand(zm, gc.z_bin_m)
			};
		});
		const signage = gazeSignage(faces, gc.ceiling_m, 5, (f) => gazeFaceArea(plan, f, gc.ceiling_m, gc.furniture_top_m));
		const ceiling = {};
		g.rooms.forEach((ri, k) => {
			ceiling[plan.rooms[ri].id] = ls.ceil[k];
		});
		const obstacles = {};
		g.obstacles.forEach((o, k) => {
			obstacles[o.id] = ls.obst[k];
		});
		const pair = (k, grp) => ({
			in_view: ls.eAcc[k * 4 + grp],
			looked_toward: ls.eAcc[k * 4 + grp + 1]
		});
		const desks = {};
		const roomsE = {};
		for (const [ti, k] of ls.deskOf) {
			const t = plan.targets[ti], e = {
				passers: pair(k, 0),
				seated: pair(k, 2)
			};
			if (t.type === "desk") desks[t.id] = e;
			const ri = roomIdx.get(t.room) ?? -1, tag = ri >= 0 ? plan.rooms[ri].tag : "";
			if (tag === "cellular" && t.type === "desk" || tag === "meeting" && t.type === "seat") {
				const r = roomsE[t.room] ??= {
					tag,
					n: 0,
					passers: {
						in_view: 0,
						looked_toward: 0
					},
					seated: {
						in_view: 0,
						looked_toward: 0
					}
				};
				r.n++;
				r.passers.in_view += e.passers.in_view;
				r.passers.looked_toward += e.passers.looked_toward;
				r.seated.in_view += e.seated.in_view;
				r.seated.looked_toward += e.seated.looked_toward;
			}
		}
		for (const r of Object.values(roomsE)) {
			r.passers.in_view /= r.n;
			r.passers.looked_toward /= r.n;
			r.seated.in_view /= r.n;
			r.seated.looked_toward /= r.n;
		}
		const zones = [];
		ls.targets.forEach((t, k) => {
			if (t.walkersOnly) zones.push({
				room: plan.rooms[t.room].id,
				x: t.x,
				y: t.y,
				in_view: ls.eAcc[k * 4],
				looked_toward: ls.eAcc[k * 4 + 1]
			});
		});
		const walkMass = ls.personS[K_WALK];
		const tw = (b) => ls.totals[K_WALK * NB + b];
		const chk = (num, den, band) => ({
			value: den > 0 ? num / den : null,
			person_s: den,
			band
		});
		return {
			id,
			person_s,
			per_100_person_h: sumP > 0 ? 36e4 / sumP : 0,
			G: {
				floor: {
					x0: ls.fx0,
					y0: ls.fy0,
					cell_m: ls.fc,
					cols: ls.cols,
					rows: ls.rows,
					look_s: ls.floor.slice()
				},
				z_bin_m: gc.z_bin_m,
				n_z: nZ,
				u_bin_m: gc.u_bin_m,
				faces,
				ceiling,
				obstacles,
				totals,
				signage
			},
			E: {
				target_z_m: gc.target_z_m,
				desks,
				rooms: roomsE,
				zones
			},
			checks: {
				people_share_los_ab: chk(ls.chk[1], ls.chk[0], [.15, .25]),
				people_share_los_ef: chk(ls.chk[3], ls.chk[2], [.5, .6]),
				floor_furniture_share: chk(tw(B.floor) + tw(B.furniture), walkMass, [.35, .5]),
				visitor_seek_share: chk(ls.chk[4], ls.chk[5], [.01, .05])
			}
		};
	}
}
/** Shortest run of contiguous bins holding ≥ 50 % of the mass (ties: lowest) as [z0, z1] m; null with no mass (§11.1). */
function gazePeakBand(z, zBin) {
	const total = z.reduce((a, b) => a + b, 0);
	if (!(total > 0)) return null;
	for (let len = 1; len <= z.length; len++) {
		let s = 0;
		for (let i = 0; i < len; i++) s += z[i];
		for (let i = 0;; i++) {
			if (s >= .5 * total) return [i * zBin, (i + len) * zBin];
			if (i + len >= z.length) break;
			s += z[i + len] - z[i];
		}
	}
	return [0, z.length * zBin];
}
/**
* §11.1 signage ranking: non-facade faces ≥ 0.5 m long by mover look-s per m² (ties: face id), the top `n`. A face's
* area is length × ceiling_m, or `areaOf(face)` (a segment element's face spans [bottom_m, min(height_m, ceiling_m)]).
*/
function gazeSignage(faces, ceiling_m, n = 5, areaOf = (f) => f.len * ceiling_m) {
	return faces.filter((f) => !f.facade && f.len >= .5).map((f) => ({
		face: f.id,
		look_s_per_m2: f.z_bins_movers.reduce((a, b) => a + b, 0) / areaOf(f),
		peak_band: f.peak_band
	})).filter((x) => x.look_s_per_m2 > 0).sort((a, b) => b.look_s_per_m2 - a.look_s_per_m2 || (a.face < b.face ? -1 : a.face > b.face ? 1 : 0)).slice(0, n);
}
/** Element id of a segment-element face id `el:{id}:{a|b}:{chunk}` (§11.1 "Faces"); null for a room wall face. */
function gazeFaceElement(faceId) {
	const m = /^el:(.*):[ab]:\d+$/.exec(faceId);
	return m ? m[1] : null;
}
/**
* Height span [z0, z1] of a face: [0, ceiling_m] for a room wall, [bottom_m, min(height_m, ceiling_m)] for an element
* face. Element faces keep the wall's absolute height bins (bin b = [b·z_bin_m, (b + 1)·z_bin_m]); bins outside the
* span hold 0 (A).
*/
function gazeFaceSpan(plan, faceId, ceiling_m, furnitureTop = .75) {
	const th = /^th:(.*):[ab]:\d+$/.exec(faceId), td = th ? plan.doors.find((x) => x.id === th[1]) : void 0;
	const id = gazeFaceElement(faceId), o = td ? thresholdElement(td, ceiling_m) ?? void 0 : id === null ? void 0 : plan.obstacles.find((x) => x.id === id);
	if (!o) return [0, ceiling_m];
	const e = resolveElement(o, furnitureTop);
	return [Math.min(e.bottom_m, ceiling_m), Math.min(e.height_m, ceiling_m)];
}
/** Face area [m²] behind look-s per m²: length × height span (§11.1). */
function gazeFaceArea(plan, f, ceiling_m, furnitureTop = .75) {
	const [z0, z1] = gazeFaceSpan(plan, f.id, ceiling_m, furnitureTop);
	return f.len * Math.max(1e-9, z1 - z0);
}
/** The typed-array buffers of a gaze output, for a transfer list (§3 `gaze` message: buffers transferred). */
function gazeBuffers(out) {
	const bufs = /* @__PURE__ */ new Set();
	const add = (a) => {
		if (a.buffer instanceof ArrayBuffer) bufs.add(a.buffer);
	};
	for (const l of out.levels) {
		add(l.G.floor.look_s);
		for (const f of l.G.faces) {
			add(f.z_bins);
			add(f.z_bins_movers);
			add(f.u_bins);
		}
	}
	return [...bufs];
}
/** Canonical bytes of a gaze output (§6): fixed field order, records by sorted key, numbers as Float64 little-endian. */
function encodeGaze(out) {
	const chunks = [];
	let size = 0;
	const enc = new TextEncoder();
	const num = (x) => {
		const b = /* @__PURE__ */ new Uint8Array(8);
		new DataView(b.buffer).setFloat64(0, x, true);
		chunks.push(b);
		size += 8;
	};
	const str = (s) => {
		const b = enc.encode(s);
		num(b.length);
		chunks.push(b);
		size += b.length;
	};
	const arr = (a) => {
		num(a.length);
		const b = new Uint8Array(a.length * 8), v = new DataView(b.buffer);
		for (let i = 0; i < a.length; i++) v.setFloat64(i * 8, a[i], true);
		chunks.push(b);
		size += b.length;
	};
	const keys = (r) => Object.keys(r).sort();
	const pair = (p) => {
		num(p.in_view);
		num(p.looked_toward);
	};
	const check = (c) => {
		num(c.value ?? NaN);
		num(c.person_s);
		num(c.band[0]);
		num(c.band[1]);
	};
	str(out.gaze_version);
	str(out.run.plan_hash);
	str(out.run.config_hash);
	num(out.run.seed);
	str(out.run.build_hash);
	str(out.gaze_hash);
	num(out.sample_s);
	num(out.levels.length);
	for (const l of out.levels) {
		str(l.id);
		for (const k of GAZE_KINDS) num(l.person_s[k]);
		num(l.per_100_person_h);
		const G = l.G;
		num(G.floor.x0);
		num(G.floor.y0);
		num(G.floor.cell_m);
		num(G.floor.cols);
		num(G.floor.rows);
		arr(G.floor.look_s);
		num(G.z_bin_m);
		num(G.n_z);
		num(G.u_bin_m);
		num(G.faces.length);
		for (const f of G.faces) {
			str(f.id);
			str(f.room);
			num(f.a[0]);
			num(f.a[1]);
			num(f.b[0]);
			num(f.b[1]);
			num(f.len);
			num(f.facade ? 1 : 0);
			arr(f.z_bins);
			arr(f.z_bins_movers);
			num(f.n_u);
			arr(f.u_bins);
			arr(f.peak_band ?? []);
		}
		const ck = keys(G.ceiling);
		num(ck.length);
		for (const k of ck) {
			str(k);
			num(G.ceiling[k]);
		}
		const ok = keys(G.obstacles);
		num(ok.length);
		for (const k of ok) {
			str(k);
			num(G.obstacles[k]);
		}
		for (const k of GAZE_KINDS) for (const b of GAZE_BUCKETS) num(G.totals[k][b]);
		num(G.signage.length);
		for (const s of G.signage) {
			str(s.face);
			num(s.look_s_per_m2);
			arr(s.peak_band ?? []);
		}
		const E = l.E;
		num(E.target_z_m);
		const dk = keys(E.desks);
		num(dk.length);
		for (const k of dk) {
			str(k);
			pair(E.desks[k].passers);
			pair(E.desks[k].seated);
		}
		const rk = keys(E.rooms);
		num(rk.length);
		for (const k of rk) {
			const r = E.rooms[k];
			str(k);
			str(r.tag);
			num(r.n);
			pair(r.passers);
			pair(r.seated);
		}
		num(E.zones.length);
		for (const z of E.zones) {
			str(z.room);
			num(z.x);
			num(z.y);
			num(z.in_view);
			num(z.looked_toward);
		}
		check(l.checks.people_share_los_ab);
		check(l.checks.people_share_los_ef);
		check(l.checks.floor_furniture_share);
		check(l.checks.visitor_seek_share);
	}
	const res = new Uint8Array(size);
	let p = 0;
	for (const c of chunks) {
		res.set(c, p);
		p += c.length;
	}
	return res;
}
//#endregion
//#region packages/sim-core/src/plan/elementEdits.ts
/** Fields a `modify` edit may not set or unset (identity and geometry: use `move`, or remove + add). */
const FIXED = [
	"id",
	"level",
	"polygon",
	"segment"
];
/** Rotate p about c by a (rad), then translate by d. */
function place(p, c, cos, sin, d) {
	if (cos === 1 && sin === 0) return [p[0] + d[0], p[1] + d[1]];
	const x = p[0] - c[0], y = p[1] - c[1];
	return [c[0] + x * cos - y * sin + d[0], c[1] + x * sin + y * cos + d[1]];
}
/** Apply one element op to `obs` in place; returns its error (nothing is changed then) or null. */
function applyElementEdit(obs, levels, e, where) {
	const at = (id) => obs.findIndex((o) => o.id === id);
	switch (e?.op) {
		case "add": {
			const el = e.element;
			if (!el || typeof el.id !== "string") return {
				code: "E_VARIANT_EDIT",
				message: `${where}: add needs an element with an id`
			};
			if (at(el.id) >= 0) return {
				code: "E_VARIANT_ID",
				message: `${where}: id ${el.id} already in obstacles[]`
			};
			if (!levels.has(el.level)) return {
				code: "E_LEVEL",
				message: `${where}: obstacles/${el.id}: level "${el.level}" not in levels[]`
			};
			obs.push(structuredClone(el));
			return null;
		}
		case "remove": {
			const i = at(e.id);
			if (i < 0) return {
				code: "E_VARIANT_ID",
				message: `${where}: no element ${e.id}`
			};
			obs.splice(i, 1);
			return null;
		}
		case "modify": {
			const i = at(e.id);
			if (i < 0) return {
				code: "E_VARIANT_ID",
				message: `${where}: no element ${e.id}`
			};
			const bad = [...Object.keys(e.set ?? {}), ...e.unset ?? []].filter((k) => FIXED.includes(k));
			if (bad.length) return {
				code: "E_VARIANT_EDIT",
				message: `${where}: modify cannot change ${bad.join(", ")} (use move, or remove + add)`
			};
			const o = obs[i];
			for (const [k, val] of Object.entries(e.set ?? {})) o[k] = structuredClone(val);
			for (const k of e.unset ?? []) delete o[k];
			return null;
		}
		case "move": {
			const i = at(e.id);
			if (i < 0) return {
				code: "E_VARIANT_ID",
				message: `${where}: no element ${e.id}`
			};
			const d = e.translate, rot = e.rotate_deg ?? 0;
			if (!Array.isArray(d) || d.length !== 2 || !d.every(Number.isFinite) || !Number.isFinite(rot)) return {
				code: "E_VARIANT_EDIT",
				message: `${where}: move needs translate [dx, dy] (and a finite rotate_deg)`
			};
			const o = obs[i], a = rot * Math.PI / 180, cos = rot === 0 ? 1 : Math.cos(a), sin = rot === 0 ? 0 : Math.sin(a);
			if (o.polygon) {
				const c = e.about ?? centroid(o.polygon);
				o.polygon = o.polygon.map((p) => place(p, c, cos, sin, d));
			} else if (o.segment) {
				const [p, q] = o.segment, c = e.about ?? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
				o.segment = [place(p, c, cos, sin, d), place(q, c, cos, sin, d)];
			}
			return null;
		}
		default: return {
			code: "E_VARIANT_EDIT",
			message: `${where}: unknown op ${e?.op}`
		};
	}
}
//#endregion
//#region packages/sim-core/src/plan/planEdits.ts
/** Room fields a room `modify` may set or unset (§11.2 table); never polygon, level, id. */
const ROOM_SETTABLE = [
	"label",
	"tag",
	"capacity",
	"access",
	"is_circulation",
	"bookable",
	"unit",
	"density_m2_per_person",
	"ceiling_m2_per_person"
];
/** Door fields a door `modify` may set (§11.2): segment (widen / move along its wall), swing, leaf_into_path, access_controlled;
*  (owner 2026-10-22, D1–D10, step 1) also the threshold `kind` and its kind-only fields, with `unset` for fields the new
*  kind forbids (the loader's E_THRESHOLD_FIELD catches the rest). */
const DOOR_SETTABLE = [
	"segment",
	"swing",
	"leaf_into_path",
	"access_controlled",
	"kind",
	"see_through",
	"band_m",
	"transmission",
	"height_m",
	"rise_m",
	"length_m",
	"speed_factor"
];
/** Count-line fields a `count_line` modify may set (§11.2, step 1). */
const COUNT_LINE_SETTABLE = ["segment", "name"];
/** An edit that is a plan edit (carries `kind`), as opposed to an element op. */
const isPlanEdit = (e) => !!e && typeof e === "object" && e.kind !== void 0;
const ARRAY_OF = {
	door: "doors",
	target: "targets",
	zone: "zones",
	service_point: "service_points",
	count_line: "count_lines"
};
const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const isPoly = (p) => Array.isArray(p) && p.length >= 3 && p.every(isPt);
const isSeg = (s) => Array.isArray(s) && s.length === 2 && s.every(isPt);
const samePoly = (a, b) => canonicalJson(a) === canonicalJson(b);
/** The tag a stated room resolves to (stated tag, else its label's synonym, else "other"; §1.3 rule 9). */
function tagOf(r, synonyms) {
	return r.tag ?? (typeof r.label === "string" ? matchLabel(r.label, synonyms) : void 0) ?? "other";
}
const roomAt$1 = (doc, level, p) => doc.rooms.find((r) => r.level === level && isPoly(r.polygon) && pointInPolygon(p, r.polygon));
/**
* `move_edge` (§11.2): edge i = vertices i → i+1 of the stated polygon; both ends move by offset × the outward unit
* normal. A room of the level with an edge collinear with edge i and overlapping it by > ε gets vertices inserted at
* edge i's end points (where it has none) and its overlapping part moves the same way; doors on edge i translate.
* Returns the ids of the rooms whose polygons it changed and of the doors it moved.
*/
function moveEdge(doc, r, i, offset, eps) {
	const P = r.polygon, a = P[i], b = P[(i + 1) % P.length], L = dist(a, b);
	const nrm = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
	const mv = (p) => [p[0] + offset * nrm[0], p[1] + offset * nrm[1]];
	const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
	const onLine = (p) => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) <= eps;
	const along = (p) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
	const onEdge = (p) => onLine(p) && distPointSeg(p, [a, b]) <= eps;
	const rooms = [], doors = [];
	for (const q of doc.rooms) {
		if (q === r || q.level !== r.level || !isPoly(q.polygon)) continue;
		const Q = q.polygon, n = Q.length;
		const shared = /* @__PURE__ */ new Set();
		for (let k = 0; k < n; k++) {
			const c = Q[k], d = Q[(k + 1) % n];
			if (!onLine(c) || !onLine(d)) continue;
			const lo = Math.max(0, Math.min(along(c), along(d)));
			if (Math.min(L, Math.max(along(c), along(d))) - lo > eps) shared.add(k);
		}
		if (!shared.size) continue;
		const out = [];
		for (let k = 0; k < n; k++) {
			const c = Q[k], d = Q[(k + 1) % n];
			let inside = onEdge(c) && (shared.has(k) || shared.has((k + n - 1) % n));
			out.push(inside ? mv(c) : c);
			if (!shared.has(k)) continue;
			const ends = [a, b].filter((p) => distPointSeg(p, [c, d]) <= eps && dist(p, c) > eps && dist(p, d) > eps).sort((p, s) => dist(c, p) - dist(c, s));
			for (const p of ends) {
				if (inside) out.push(mv(p), p);
				else out.push(p, mv(p));
				inside = !inside;
			}
		}
		const poly = out.filter((p, k) => dist(p, out[(k + out.length - 1) % out.length]) > 1e-12);
		if (!samePoly(poly, Q)) {
			q.polygon = poly;
			rooms.push(q.id);
		}
	}
	for (const d of doc.doors) if (d.level === r.level && isSeg(d.segment) && segOnSeg(d.segment, [a, b], eps)) {
		d.segment = [mv(d.segment[0]), mv(d.segment[1])];
		doors.push(d.id);
	}
	P[i] = mv(a);
	P[(i + 1) % P.length] = mv(b);
	rooms.push(r.id);
	return {
		rooms,
		doors
	};
}
/** `inner` lies inside `outer` (every vertex and edge midpoint inside or on its boundary, no proper edge crossing). */
function liesInside(inner, outer, eps) {
	const onB = (p) => edges(outer).some((s) => distPointSeg(p, s) <= eps);
	if (![...inner, ...edges(inner).map(([p, q]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])].every((p) => onB(p) || pointInPolygon(p, outer))) return false;
	return edges(inner).every(([p, q]) => edges(outer).every(([s, t]) => !properCrossing(p, q, s, t)));
}
/** Room ids reachable on the room graph from an entrance door, the outside (ground level) or a vertical-link stop. */
function reachableRooms(doc, eps) {
	const grade = new Set(doc.levels.filter((l) => isGrade(l)).map((l) => l.id));
	const adj = /* @__PURE__ */ new Map();
	const link = (x, y) => {
		if (!adj.has(x)) adj.set(x, /* @__PURE__ */ new Set());
		if (!adj.has(y)) adj.set(y, /* @__PURE__ */ new Set());
		adj.get(x).add(y);
		adj.get(y).add(x);
	};
	const ids = new Set(doc.rooms.map((r) => r.id));
	for (const d of doc.doors) {
		if (!isPassable(d)) continue;
		let on;
		if (Array.isArray(d.rooms) && d.rooms.length === 2) on = d.rooms.filter((x) => x === "outside" || ids.has(x));
		else {
			on = isSeg(d.segment) ? doc.rooms.filter((r) => r.level === d.level && isPoly(r.polygon) && edges(r.polygon).some((e) => segOnSeg(d.segment, e, eps))).map((r) => r.id) : [];
			if (on.length === 1 && grade.has(d.level)) on.push("outside");
		}
		if (on.length === 2) link(on[0], on[1]);
	}
	const seen = /* @__PURE__ */ new Set(["outside"]), queue = ["outside"];
	for (const v of doc.vertical_links) for (const s of v.stops ?? []) {
		const r = isPt(s.point) ? roomAt$1(doc, s.level, s.point) : void 0;
		if (r && !seen.has(r.id)) {
			seen.add(r.id);
			queue.push(r.id);
		}
	}
	while (queue.length) {
		const x = queue.shift();
		for (const y of adj.get(x) ?? []) if (!seen.has(y)) {
			seen.add(y);
			queue.push(y);
		}
	}
	return seen;
}
/**
* Apply plan edits (and element ops) to a stated plan file, in order, then the derived rules and the validation of
* §11.2. Returns the edited stated file (canonical JSON form: an object whose `canonicalJson` is the exported bytes) and
* the dropped target / zone ids, or the error list. Never modifies `stated`.
*/
function applyPlanEdits(stated, edits) {
	if (!stated || typeof stated !== "object" || Array.isArray(stated)) return [{
		code: "E_VARIANT_STATED",
		message: "plan edits need the stated plan file"
	}];
	if (!Array.isArray(edits)) return [{
		code: "E_VARIANT_EDIT",
		message: "edits must be a list"
	}];
	const doc = structuredClone(stated), base = structuredClone(stated);
	for (const k of [
		"levels",
		"rooms",
		"zones",
		"targets",
		"obstacles",
		"doors",
		"entrances",
		"service_points",
		"vertical_links"
	]) if (!Array.isArray(doc[k])) return loadErrors(doc);
	const eps = doc.epsilon_m ?? .01;
	const syn = doc.synonyms;
	const levels = new Set(doc.levels.map((l) => l.id));
	const errs = [];
	const err = (code, message) => {
		errs.push({
			code,
			message
		});
	};
	const room = (id) => doc.rooms.find((r) => r.id === id);
	const newRooms = /* @__PURE__ */ new Set(), touchedDoors = /* @__PURE__ */ new Set();
	edits.forEach((e, n) => {
		const w = `edits[${n}]`;
		if (errs.length) return;
		if (!e || typeof e !== "object") return err("E_VARIANT_EDIT", `${w}: not an edit`);
		if (!isPlanEdit(e)) {
			const x = applyElementEdit(doc.obstacles, levels, e, w);
			if (x) errs.push(x);
			return;
		}
		if (e.kind === "room") switch (e.op) {
			case "modify": {
				const r = room(e.id);
				if (!r) return err("E_VARIANT_ID", `${w}: no room ${e.id}`);
				const bad = [...Object.keys(e.set ?? {}), ...e.unset ?? []].filter((k) => !ROOM_SETTABLE.includes(k));
				if (bad.length) return err("E_VARIANT_EDIT", `${w}: rooms/${e.id}: a room modify cannot change ${bad.join(", ")}`);
				for (const [k, v] of Object.entries(e.set ?? {})) r[k] = structuredClone(v);
				for (const k of e.unset ?? []) delete r[k];
				return;
			}
			case "move_edge": {
				const r = room(e.id);
				if (!r) return err("E_VARIANT_ID", `${w}: no room ${e.id}`);
				if (!isPoly(r.polygon) || !Number.isInteger(e.edge) || e.edge < 0 || e.edge >= r.polygon.length || !Number.isFinite(e.offset_m)) return err("E_VARIANT_EDIT", `${w}: rooms/${e.id}: move_edge needs an edge index 0–${(r.polygon?.length ?? 1) - 1} and a finite offset_m`);
				if (dist(r.polygon[e.edge], r.polygon[(e.edge + 1) % r.polygon.length]) <= 0) return err("E_VARIANT_GEOMETRY", `${w}: rooms/${e.id}: edge ${e.edge} has zero length`);
				moveEdge(doc, r, e.edge, e.offset_m, eps).doors.forEach((id) => touchedDoors.add(id));
				return;
			}
			case "carve": {
				const f = room(e.from);
				if (!f) return err("E_VARIANT_ID", `${w}: no room ${e.from}`);
				const nr = structuredClone(e.room);
				if (!nr || typeof nr.id !== "string" || !isPoly(nr.polygon)) return err("E_VARIANT_EDIT", `${w}: carve needs a room with an id and a polygon`);
				if (room(nr.id)) return err("E_VARIANT_ID", `${w}: room ${nr.id} already in rooms[]`);
				nr.level ??= f.level;
				if (nr.level !== f.level) return err("E_VARIANT_EDIT", `${w}: rooms/${nr.id} must be on the level of ${f.id} (${f.level})`);
				if (!isSimplePolygon(nr.polygon) || signedArea(nr.polygon) <= 0) return err("E_VARIANT_GEOMETRY", `${w}: rooms/${nr.id}: polygon not simple and counter-clockwise`);
				if (!liesInside(nr.polygon, f.polygon, eps)) return err("E_VARIANT_CARVE", `${w}: rooms/${nr.id} does not lie inside rooms/${f.id}`);
				if (sharedBoundary(f.polygon, nr.polygon, eps) <= eps) return err("E_VARIANT_CARVE", `${w}: rooms/${nr.id} shares no wall with rooms/${f.id} (an island needs a hole)`);
				const rest = polygonDifference(f.polygon, nr.polygon, eps);
				if (!rest) return err("E_VARIANT_CARVE", `${w}: rooms/${f.id} − rooms/${nr.id} is not one simple polygon`);
				f.polygon = rest;
				doc.rooms.push(nr);
				newRooms.add(nr.id);
				return;
			}
			case "split": {
				const r = room(e.id);
				if (!r) return err("E_VARIANT_ID", `${w}: no room ${e.id}`);
				if (!isSeg(e.line) || !e.room || typeof e.room.id !== "string") return err("E_VARIANT_EDIT", `${w}: split needs a line [[x1,y1],[x2,y2]] and a room with an id`);
				if (room(e.room.id)) return err("E_VARIANT_ID", `${w}: room ${e.room.id} already in rooms[]`);
				if (e.room.polygon !== void 0 || e.room.level !== void 0 && e.room.level !== r.level) return err("E_VARIANT_EDIT", `${w}: the split room takes its polygon and level from rooms/${r.id}`);
				const s = splitPolygon(r.polygon, e.line);
				if ("crossings" in s) return err("E_VARIANT_SPLIT", `${w}: the line crosses rooms/${r.id} ${s.crossings} time(s), not twice`);
				r.polygon = s.right;
				doc.rooms.push({
					...structuredClone(e.room),
					level: r.level,
					tag: e.room.tag ?? tagOf(r, syn),
					polygon: s.left
				});
				newRooms.add(e.room.id);
				return;
			}
			case "merge": {
				const [ia, ib] = Array.isArray(e.ids) ? e.ids : [];
				const a = room(ia), b = room(ib);
				if (!a || !b) return err("E_VARIANT_ID", `${w}: no room ${!a ? ia : ib}`);
				if (a === b || a.level !== b.level) return err("E_VARIANT_MERGE", `${w}: rooms/${ia} and rooms/${ib} are not two rooms of one level`);
				if (sharedBoundary(a.polygon, b.polygon, eps) <= eps) return err("E_VARIANT_MERGE", `${w}: rooms/${ia} and rooms/${ib} share no wall`);
				const u = polygonUnion(a.polygon, b.polygon, eps);
				if (!u) return err("E_VARIANT_MERGE", `${w}: rooms/${ia} ∪ rooms/${ib} is not one simple polygon`);
				const ea = edges(a.polygon), eb = edges(b.polygon);
				const joins = (d) => d.level === a.level && (Array.isArray(d.rooms) && d.rooms.includes(ia) && d.rooms.includes(ib) || isSeg(d.segment) && ea.some((s) => segOnSeg(d.segment, s, eps)) && eb.some((s) => segOnSeg(d.segment, s, eps)));
				doc.doors = doc.doors.filter((d) => !joins(d));
				a.polygon = u;
				doc.rooms = doc.rooms.filter((r) => r !== b);
				return;
			}
			case "regenerate_targets": {
				const r = room(e.id);
				if (!r) return err("E_VARIANT_ID", `${w}: no room ${e.id}`);
				if (e.capacity !== void 0 && !(Number.isInteger(e.capacity) && e.capacity >= 0)) return err("E_VARIANT_EDIT", `${w}: capacity must be an integer ≥ 0`);
				doc.targets = doc.targets.filter((t) => !(t.level === r.level && (t.room === r.id || t.room === void 0 && isPt(t.point) && pointInPolygon(t.point, r.polygon))));
				if (e.capacity !== void 0) r.capacity = e.capacity;
				return;
			}
			default: return err("E_VARIANT_EDIT", `${w}: unknown room op ${e.op}`);
		}
		const arr = ARRAY_OF[e.kind];
		if (!arr) return err("E_VARIANT_EDIT", `${w}: unknown kind ${e.kind} (vertical links, levels and entrances need a new plan)`);
		if (arr === "count_lines" && doc.count_lines === void 0 && e.op === "add") doc.count_lines = [];
		const list = doc[arr] ?? [];
		switch (e.op) {
			case "add": {
				const x = e.entity;
				if (!x || typeof x !== "object" || typeof x.id !== "string") return err("E_VARIANT_EDIT", `${w}: add needs an entity with an id`);
				if (list.some((y) => y.id === x.id)) return err("E_VARIANT_ID", `${w}: ${arr}/${x.id} already exists`);
				if (!levels.has(x.level)) return err("E_LEVEL", `${w}: ${arr}/${x.id}: level "${x.level}" not in levels[]`);
				list.push(structuredClone(x));
				if (arr === "doors") touchedDoors.add(x.id);
				return;
			}
			case "remove": {
				const k = list.findIndex((y) => y.id === e.id);
				if (k < 0) return err("E_VARIANT_ID", `${w}: no ${arr}/${e.id}`);
				list.splice(k, 1);
				return;
			}
			case "modify": {
				const x = list.find((y) => y.id === e.id);
				if (!x) return err("E_VARIANT_ID", `${w}: no ${arr}/${e.id}`);
				const keys = [...Object.keys(e.set ?? {}), ...e.unset ?? []];
				const only = arr === "doors" ? DOOR_SETTABLE : arr === "count_lines" ? COUNT_LINE_SETTABLE : null;
				const bad = only ? keys.filter((k) => !only.includes(k) || k === "segment" && (e.unset ?? []).includes(k)) : keys.filter((k) => k === "id" || k === "level");
				if (bad.length) return err("E_VARIANT_EDIT", `${w}: ${arr}/${e.id}: modify cannot change ${bad.join(", ")}`);
				if (arr === "doors" && e.set?.segment !== void 0 && !isSeg(e.set.segment)) return err("E_VARIANT_EDIT", `${w}: doors/${e.id}: segment must be [[x1,y1],[x2,y2]]`);
				for (const [k, v] of Object.entries(e.set ?? {})) x[k] = structuredClone(v);
				for (const k of e.unset ?? []) delete x[k];
				if (arr === "doors" && e.set?.segment !== void 0) touchedDoors.add(x.id);
				return;
			}
			default: return err("E_VARIANT_EDIT", `${w}: unknown op ${e.op} for ${arr}`);
		}
	});
	if (errs.length) return errs;
	const baseRoom = new Map(base.rooms.map((r) => [r.id, r]));
	const changed = /* @__PURE__ */ new Set();
	for (const r of doc.rooms) {
		const b = baseRoom.get(r.id);
		if (!b) {
			changed.add(r.id);
			continue;
		}
		if (!samePoly(r.polygon, b.polygon)) {
			changed.add(r.id);
			delete r.area_m2;
		}
	}
	for (const b of base.rooms) if (!room(b.id)) changed.add(b.id);
	const changedEdges = [];
	for (const id of changed) for (const r of [room(id), baseRoom.get(id)]) if (r && isPoly(r.polygon)) for (const s of edges(r.polygon)) changedEdges.push({
		level: r.level,
		s
	});
	const baseDoor = new Map(base.doors.map((d) => [d.id, d]));
	const affectedDoors = new Set(touchedDoors);
	for (const d of doc.doors) {
		if (!isSeg(d.segment)) continue;
		const bd = baseDoor.get(d.id);
		if (changedEdges.some((x) => x.level === d.level && segOnSeg(d.segment, x.s, eps)) || bd && isSeg(bd.segment) && changedEdges.some((x) => x.level === bd.level && segOnSeg(bd.segment, x.s, eps))) {
			delete d.rooms;
			affectedDoors.add(d.id);
		}
		if (bd && !samePoly(bd.segment, d.segment)) {
			delete d.width_m;
			affectedDoors.add(d.id);
		}
	}
	const dropped = {
		targets: [],
		zones: []
	};
	const baseTarget = new Map(base.targets.map((t) => [t.id, t]));
	doc.targets = doc.targets.filter((t) => {
		const bt = baseTarget.get(t.id);
		if (!bt || !isPt(t.point)) return true;
		const was = bt.room !== void 0 ? baseRoom.get(bt.room) : roomAt$1(base, bt.level, bt.point);
		let now;
		if (t.room !== void 0 && room(t.room) && !changed.has(t.room)) now = room(t.room);
		else {
			if (t.room !== void 0) delete t.room;
			now = roomAt$1(doc, t.level, t.point);
		}
		if (!now || !was || tagOf(now, syn) !== tagOf(was, base.synonyms)) {
			dropped.targets.push(t.id);
			return false;
		}
		return true;
	});
	const baseZone = new Map(base.zones.map((z) => [z.id, z]));
	doc.zones = doc.zones.filter((z) => {
		const bz = baseZone.get(z.id);
		if (!bz || !isPoly(z.polygon) || !isPoly(bz.polygon)) return true;
		const was = roomAt$1(base, bz.level, centroid(bz.polygon))?.id;
		if (roomAt$1(doc, z.level, centroid(z.polygon))?.id !== was) {
			dropped.zones.push(z.id);
			return false;
		}
		return true;
	});
	for (const id of changed) {
		const r = room(id);
		if (r && (!isPoly(r.polygon) || !isSimplePolygon(r.polygon) || signedArea(r.polygon) <= 0)) err("E_VARIANT_GEOMETRY", `rooms/${id}: polygon is not simple (or not counter-clockwise, or < 3 vertices)`);
	}
	if (errs.length) return errs;
	const seenPair = /* @__PURE__ */ new Set();
	for (const id of changed) {
		const r = room(id);
		if (!r) continue;
		for (const q of doc.rooms) {
			if (q === r || q.level !== r.level || !isPoly(q.polygon)) continue;
			const key = [r.id, q.id].sort().join("|");
			if (seenPair.has(key)) continue;
			seenPair.add(key);
			const a = overlapArea(r.polygon, q.polygon);
			if (a > eps * eps) err("E_VARIANT_OVERLAP", `rooms/${r.id} overlaps rooms/${q.id} by ${a.toFixed(3)} m²`);
		}
	}
	if (errs.length) return errs;
	const grade = new Set(doc.levels.filter((l) => isGrade(l)).map((l) => l.id));
	for (const d of doc.doors) {
		if (!affectedDoors.has(d.id)) continue;
		if (!isSeg(d.segment)) {
			err("E_VARIANT_DOOR", `doors/${d.id}: no segment`);
			continue;
		}
		const on = doc.rooms.filter((r) => r.level === d.level && isPoly(r.polygon) && edges(r.polygon).some((s) => segOnSeg(d.segment, s, eps)));
		if (!(on.length === 2 || on.length === 1 && (grade.has(d.level) || !isPassable(d)))) err("E_VARIANT_DOOR", `doors/${d.id}: lies on ${on.length} room boundar${on.length === 1 ? "y" : "ies"}${on.length === 1 ? " off a grade level" : ""}, not on a wall joining two rooms`);
	}
	if (errs.length) return errs;
	const has = (arr, id) => doc[arr].some((x) => x.id === id);
	for (const s of doc.service_points) {
		if (s.target !== void 0 && !has("targets", s.target)) err("E_VARIANT_REF", `service_points/${s.id}: its target ${s.target} was ${dropped.targets.includes(s.target) ? "dropped" : "removed"}`);
		if (s.queue_zone !== void 0 && !has("zones", s.queue_zone)) err("E_VARIANT_REF", `service_points/${s.id}: its queue zone ${s.queue_zone} was ${dropped.zones.includes(s.queue_zone) ? "dropped" : "removed"}`);
	}
	for (const z of doc.zones) if (z.room !== void 0 && !room(z.room)) err("E_VARIANT_REF", `zones/${z.id}: its room ${z.room} was removed`);
	for (const v of doc.vertical_links) for (const s of v.stops ?? []) if (s.zone !== void 0 && !has("zones", s.zone)) err("E_VARIANT_REF", `vertical_links/${v.id}: its stop zone ${s.zone} was removed`);
	if (errs.length) return errs;
	const now = reachableRooms(doc, eps), was = reachableRooms(base, eps);
	for (const r of doc.rooms) {
		const tag = tagOf(r, syn);
		const capacity = r.capacity ?? (isPoly(r.polygon) ? Math.floor(Math.abs(signedArea(r.polygon)) / (r.density_m2_per_person ?? TAG_DEFAULTS[tag]?.density ?? 100)) : 0);
		const withTargets = doc.targets.some((t) => t.room === r.id || t.room === void 0 && t.level === r.level && isPt(t.point) && roomAt$1(doc, t.level, t.point) === r) || AUTO_TARGET_TAGS.includes(tag) && (tag === "unit" || capacity > 0);
		if ((changed.has(r.id) && withTargets || was.has(r.id)) && !now.has(r.id)) err("E_VARIANT_UNREACHABLE", `rooms/${r.id} cannot be reached from an entrance or a vertical link`);
	}
	if (errs.length) return errs;
	const loaded = loadPlan(structuredClone(doc));
	if (Array.isArray(loaded)) return loaded;
	return {
		stated: JSON.parse(canonicalJson(doc)),
		dropped
	};
}
/** The loader's verdict on a malformed stated file (schema errors). */
function loadErrors(doc) {
	const r = loadPlan(structuredClone(doc));
	return Array.isArray(r) ? r : [{
		code: "E_VARIANT_STATED",
		message: "the stated file is not a plan"
	}];
}
/**
* The edited stated file (§6): `applyPlanEdits` without the dropped lists. Its `canonicalJson` is the applied plan.json
* the What-if exports; an empty edit list returns the file unchanged (same canonical bytes).
*/
function applyEditsStated(stated, edits) {
	const r = applyPlanEdits(stated, edits);
	return Array.isArray(r) ? r : r.stated;
}
//#endregion
//#region packages/sim-core/src/plan/variant.ts
/** `variant_hash` = SHA-256 of the canonical JSON of { base_plan_hash, edits } (renaming does not rehash, §11.2). */
const variantHash = (v) => sha256Hex(canonicalJson({
	base_plan_hash: v.base.plan_hash,
	edits: v.edits
}));
/**
* The dropped target / zone ids (§11.2 derived rules 3–4) of an applied plan returned by `applyVariant`, kept beside the
* plan (never in `plan.warnings`): `classifyVariant` lists them as W_VARIANT_TARGET_DROPPED / W_VARIANT_ZONE_DROPPED.
*/
const DROPPED = /* @__PURE__ */ new WeakMap();
const droppedOf = (applied) => DROPPED.get(applied) ?? {
	targets: [],
	zones: []
};
/**
* Apply a variant's edits, in order (the base is never modified). Refuses a base whose plan.hash ≠
* `variant.base.plan_hash` (`E_VARIANT_BASE`), an unknown or duplicate id (`E_VARIANT_ID`), a malformed edit
* (`E_VARIANT_EDIT`), and returns the loader's errors on the result.
* - Element-only variant: edits the loaded plan's elements (`stated` ignored). Element warnings are re-derived and, as in
*   the loader, close `plan.warnings`, so the applied plan equals a reload of its exported file.
* - Any plan edit: needs `stated` with hashOf(loadPlan(stated)) = base.plan_hash (`E_VARIANT_STATED`); the applied plan
*   is `loadPlan` of `applyEditsStated(stated, edits)`.
*/
function applyVariant(base, variant, stated) {
	const v = variant;
	if (!v || v.variant_version !== "1.0" || !Array.isArray(v.edits) || !v.base) return [{
		code: "E_VARIANT_EDIT",
		message: "not a variant file (variant_version \"1.0\", base, edits[] required)"
	}];
	if (v.base.plan_hash !== hashOf(base)) return [{
		code: "E_VARIANT_BASE",
		message: `variant ${v.id}: base plan_hash ${v.base.plan_hash} ≠ the open plan's ${hashOf(base)}`
	}];
	if (v.edits.some(isPlanEdit)) {
		const sp = stated === void 0 || stated === null || typeof stated !== "object" ? null : loadPlan(structuredClone(stated));
		if (!sp || Array.isArray(sp) || hashOf(sp) !== v.base.plan_hash) return [{
			code: "E_VARIANT_STATED",
			message: `variant ${v.id}: a plan edit needs the stated file of the base plan (${stated === void 0 ? "none given" : "the given file loads to another plan"})`
		}];
		const r = applyPlanEdits(stated, v.edits);
		if (Array.isArray(r)) return r;
		const p = loadPlan(structuredClone(r.stated));
		if (Array.isArray(p)) return p;
		DROPPED.set(p, r.dropped);
		return p;
	}
	const errs = [];
	const obs = structuredClone(base.obstacles);
	const levels = new Set(base.levels.map((l) => l.id));
	v.edits.forEach((e, n) => {
		const x = applyElementEdit(obs, levels, e, `edits[${n}]`);
		if (x) errs.push(x);
	});
	if (errs.length) return errs;
	const ids = /* @__PURE__ */ new Set();
	for (const o of obs) {
		if (ids.has(o.id)) errs.push({
			code: "E_DUPLICATE_ID",
			message: `obstacles: duplicate id ${o.id}`
		});
		ids.add(o.id);
	}
	const el = checkElements(obs, base.rooms, base.epsilon_m);
	errs.push(...el.errors);
	if (errs.length) return errs;
	return {
		...base,
		obstacles: obs,
		warnings: [...base.warnings.filter((w) => !w.startsWith("W_PASSABLE_LOW")), ...el.warnings]
	};
}
/**
* The walk projection (§11.2): SHA-256 of the canonical JSON of the loaded plan with `obstacles[]` replaced by the
* blocking entries only, in file order, each reduced to {level, polygon | segment}, and `warnings` left out. Everything
* the sim reads from elements (§7 walk grid and VGA, §8 perch lattice) is in it.
*/
function walkHash(plan) {
	const { warnings: _w, obstacles, count_lines: _c, ...rest } = plan;
	const blocking = obstacles.filter(isBlocking).map((o) => o.polygon ? {
		level: o.level,
		polygon: o.polygon
	} : {
		level: o.level,
		segment: o.segment
	});
	return hashOf({
		...rest,
		obstacles: blocking
	});
}
/** What a tier means to the user (§11.2 "UI contract"). */
const TIER_TEXT = {
	0: "same as base",
	1: "sight only — instant re-gaze",
	2: "re-run needed",
	3: "use not simulated yet"
};
const show = (v) => v === void 0 ? "—" : typeof v === "string" ? v : canonicalJson(v);
/**
* The what-if tier of an applied plan against its base (§11.2), computed on the applied plan: sim_tier 0 when plan.hash
* is equal, 1 ("sight only") when walkHash is equal, else 2 ("movement"); tier 3 when an entry's resolved use / capacity
* differs or an entry with use ≠ "none" is added, removed or moved, else sim_tier. `reasons` names each changed element
* id and field.
*/
function classifyVariant(base, applied) {
	const sim_tier = hashOf(base) === hashOf(applied) ? 0 : walkHash(base) === walkHash(applied) ? 1 : 2;
	const reasons = [];
	let t3 = false;
	const A = new Map(base.obstacles.map((o, i) => [o.id, {
		o,
		i
	}])), B = new Map(applied.obstacles.map((o, i) => [o.id, {
		o,
		i
	}]));
	const ids = [...A.keys(), ...[...B.keys()].filter((id) => !A.has(id))];
	const common = ids.filter((id) => A.has(id) && B.has(id));
	const rankA = new Map([...common].sort((x, y) => A.get(x).i - A.get(y).i).map((id, k) => [id, k]));
	const rankB = new Map([...common].sort((x, y) => B.get(x).i - B.get(y).i).map((id, k) => [id, k]));
	for (const id of ids) {
		const a = A.get(id)?.o, b = B.get(id)?.o;
		if (!a) {
			reasons.push(`${id}: added`);
			if (resolveElement(b).use !== "none") t3 = true;
			continue;
		}
		if (!b) {
			reasons.push(`${id}: removed`);
			if (resolveElement(a).use !== "none") t3 = true;
			continue;
		}
		const ra = a, rb = b;
		const fields = [.../* @__PURE__ */ new Set([...Object.keys(ra), ...Object.keys(rb)])].sort().filter((k) => canonicalJson(ra[k] ?? null) !== canonicalJson(rb[k] ?? null));
		for (const f of fields) reasons.push(f === "polygon" || f === "segment" ? `${id}: ${f} moved` : `${id}: ${f} ${show(ra[f])} → ${show(rb[f])}`);
		if (rankA.get(id) !== rankB.get(id)) reasons.push(`${id}: position in obstacles[] changed`);
		const ea = resolveElement(a), eb = resolveElement(b);
		if (ea.use !== eb.use || (ea.capacity ?? null) !== (eb.capacity ?? null)) t3 = true;
		if ((fields.includes("polygon") || fields.includes("segment")) && (ea.use !== "none" || eb.use !== "none")) t3 = true;
	}
	reasons.push(...planReasons(base, applied));
	const dr = DROPPED.get(applied);
	if (dr?.targets.length) reasons.push(`W_VARIANT_TARGET_DROPPED: ${dr.targets.length} stated target${dr.targets.length === 1 ? "" : "s"} dropped (room gone or its tag changed): ${dr.targets.join(", ")}`);
	if (dr?.zones.length) reasons.push(`W_VARIANT_ZONE_DROPPED: ${dr.zones.length} zone${dr.zones.length === 1 ? "" : "s"} dropped (centroid changed room): ${dr.zones.join(", ")}`);
	return {
		tier: t3 ? 3 : sim_tier,
		sim_tier,
		reasons
	};
}
/**
* Plan-edit reasons (§11.2 tier 2): `<array>/<id>.<field>` per changed field of a loaded room, door, zone or service
* point; `<array>/<id>: added` / `removed`; targets as counts (`targets/*: …`).
*/
function planReasons(base, applied) {
	const out = [];
	for (const arr of [
		"rooms",
		"doors",
		"zones",
		"service_points"
	]) {
		const A = new Map(base[arr].map((x) => [x.id, x]));
		const B = new Map(applied[arr].map((x) => [x.id, x]));
		for (const id of [...A.keys(), ...[...B.keys()].filter((k) => !A.has(k))]) {
			const a = A.get(id), b = B.get(id);
			if (!a) {
				out.push(`${arr}/${id}: added`);
				continue;
			}
			if (!b) {
				out.push(`${arr}/${id}: removed`);
				continue;
			}
			for (const f of [.../* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])].sort()) if (canonicalJson(a[f] ?? null) !== canonicalJson(b[f] ?? null)) out.push(f === "polygon" || f === "segment" ? `${arr}/${id}.${f} changed` : `${arr}/${id}.${f}: ${show(a[f])} → ${show(b[f])}`);
		}
	}
	const TA = new Map(base.targets.map((t) => [t.id, t])), TB = new Map(applied.targets.map((t) => [t.id, t]));
	let added = 0, removed = 0, moved = 0;
	for (const [id, t] of TA) {
		const u = TB.get(id);
		if (!u) removed++;
		else if (canonicalJson(t) !== canonicalJson(u)) moved++;
	}
	for (const id of TB.keys()) if (!TA.has(id)) added++;
	if (added || removed || moved) out.push(`targets/*: ${[
		added && `${added} added`,
		removed && `${removed} removed`,
		moved && `${moved} changed`
	].filter(Boolean).join(", ")} (${base.targets.length} → ${applied.targets.length})`);
	return out;
}
//#endregion
//#region packages/sim-core/src/metrics/gazeStore.ts
const STORE_VERSION = "1.0";
/** The records the gaze pass consumes (§11.1): door crossings and queue records (it keeps the lift ones). */
const storedEvent = (e) => e.kind === "door_crossing" || e.kind === "queue";
const F_LEAD = 1;
const F_REM = 2;
const F_SPEED = 4;
const F_LIFT = 8;
const MAGIC = [
	66,
	83,
	71,
	83
];
/** Growable little-endian byte writer. */
var Bytes = class {
	buf = /* @__PURE__ */ new Uint8Array(65536);
	view = new DataView(this.buf.buffer);
	n = 0;
	room(k) {
		if (this.n + k <= this.buf.length) return;
		let size = this.buf.length * 2;
		while (size < this.n + k) size *= 2;
		const b = new Uint8Array(size);
		b.set(this.buf.subarray(0, this.n));
		this.buf = b;
		this.view = new DataView(b.buffer);
	}
	u8(v) {
		this.room(1);
		this.buf[this.n++] = v;
	}
	u16(v) {
		this.room(2);
		this.view.setUint16(this.n, v, true);
		this.n += 2;
	}
	u32(v) {
		this.room(4);
		this.view.setUint32(this.n, v, true);
		this.n += 4;
	}
	f64(v) {
		this.room(8);
		this.view.setFloat64(this.n, v, true);
		this.n += 8;
	}
	bytes(b) {
		this.room(b.length);
		this.buf.set(b, this.n);
		this.n += b.length;
	}
	/** Reserve k zero bytes, returning their offset. */
	reserve(k) {
		this.room(k);
		const at = this.n;
		this.buf.fill(0, at, at + k);
		this.n += k;
		return at;
	}
	done() {
		return this.buf.slice(0, this.n);
	}
};
/** Same record, bitwise (Object.is per number: −0 ≠ 0, NaN = NaN). */
function same(a, b) {
	if (!Object.is(a.x, b.x) || !Object.is(a.y, b.y) || !Object.is(a.heading_rad, b.heading_rad) || a.state !== b.state || a.level !== b.level || a.role !== b.role) return false;
	if ("speed_mps" in a !== "speed_mps" in b || !Object.is(a.speed_mps, b.speed_mps)) return false;
	if ("remaining_m" in a !== "remaining_m" in b || !Object.is(a.remaining_m, b.remaining_m)) return false;
	if ("lift_wait" in a !== "lift_wait" in b || a.lift_wait !== b.lift_wait) return false;
	if ("lead_xy" in a !== "lead_xy" in b) return false;
	if (a.lead_xy || b.lead_xy) {
		if (!a.lead_xy || !b.lead_xy || !Object.is(a.lead_xy[0], b.lead_xy[0]) || !Object.is(a.lead_xy[1], b.lead_xy[1])) return false;
	}
	return true;
}
/**
* A streaming store writer (the sim worker feeds it at every gaze tick, so the run's samples are never held as objects).
* `tick` copies what it needs; `event` keeps only the records the pass consumes.
*/
function createSampleStoreWriter(header) {
	const roles = [...header.roles ?? []], levels = [...header.levels ?? []];
	const roleIx = new Map(roles.map((r, i) => [r, i])), levelIx = new Map(levels.map((l, i) => [l, i]));
	const index = (m, list, v) => {
		let i = m.get(v);
		if (i === void 0) {
			i = list.length;
			list.push(v);
			m.set(v, i);
		}
		return i;
	};
	const body = new Bytes(), events = [];
	const prev = /* @__PURE__ */ new Map();
	let ticks = 0, lastIds = [];
	return {
		tick(t_s, samples) {
			ticks++;
			body.f64(t_s);
			body.u32(samples.length);
			const sameIds = samples.length === lastIds.length && samples.every((s, i) => s.id === lastIds[i]);
			body.u8(sameIds ? 1 : 0);
			if (!sameIds) {
				lastIds = samples.map((s) => s.id);
				for (const id of lastIds) body.u32(id);
			}
			const bm = body.reserve(Math.ceil(samples.length / 8));
			samples.forEach((s, i) => {
				const p = prev.get(s.id);
				if (p && same(p, s)) return;
				body.buf[bm + (i >> 3)] |= 1 << (i & 7);
				const flags = (s.lead_xy ? F_LEAD : 0) | ("remaining_m" in s && s.remaining_m !== void 0 ? F_REM : 0) | ("speed_mps" in s && s.speed_mps !== void 0 ? F_SPEED : 0) | (s.lift_wait === true ? F_LIFT : 0);
				body.u8(s.state);
				body.u16(index(roleIx, roles, s.role));
				body.u16(index(levelIx, levels, s.level));
				body.u8(flags);
				body.f64(s.x);
				body.f64(s.y);
				body.f64(s.heading_rad);
				if (s.lead_xy) {
					body.f64(s.lead_xy[0]);
					body.f64(s.lead_xy[1]);
				}
				if (flags & F_REM) body.f64(s.remaining_m);
				if (flags & F_SPEED) body.f64(s.speed_mps);
				prev.set(s.id, s.lead_xy ? {
					...s,
					lead_xy: [s.lead_xy[0], s.lead_xy[1]]
				} : { ...s });
			});
		},
		event(e) {
			if (storedEvent(e)) events.push(structuredClone(e));
		},
		/** Bytes so far (the store is complete once the run is done). */
		finish() {
			const enc = new TextEncoder();
			const h = {
				...header,
				store_version: header.store_version ?? "1.0",
				roles,
				levels
			};
			const hb = enc.encode(JSON.stringify(h)), eb = enc.encode(JSON.stringify(events));
			const out = new Bytes();
			for (const m of MAGIC) out.u8(m);
			out.u32(hb.length);
			out.bytes(hb);
			out.u32(ticks);
			out.bytes(body.buf.subarray(0, body.n));
			out.u32(eb.length);
			out.bytes(eb);
			return out.done();
		},
		/** Bytes held so far (the UI caps stores at WHATIF_STORE_MB). */
		get size() {
			return body.n;
		}
	};
}
/** Encode a whole store (§6): the tick lists in order, the consumed records (others are dropped), the header. */
function encodeSampleStore(ticks, events, header) {
	const w = createSampleStoreWriter(header);
	for (const e of events) w.event(e);
	for (const t of ticks) w.tick(t.t_s, t.samples);
	return w.finish();
}
/** Decode a store: exactly the per-tick lists and records written (fields absent at encode stay absent). */
function decodeSampleStore(buf) {
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), dec = new TextDecoder();
	let p = 0;
	for (const m of MAGIC) if (buf[p++] !== m) throw new Error("not a gaze sample store");
	const u8 = () => buf[p++];
	const u16 = () => {
		const v = view.getUint16(p, true);
		p += 2;
		return v;
	};
	const u32 = () => {
		const v = view.getUint32(p, true);
		p += 4;
		return v;
	};
	const f64 = () => {
		const v = view.getFloat64(p, true);
		p += 8;
		return v;
	};
	const hl = u32();
	const header = JSON.parse(dec.decode(buf.subarray(p, p + hl)));
	p += hl;
	if (header.store_version !== "1.0") throw new Error(`gaze sample store version ${header.store_version} (expected 1.0)`);
	const nT = u32(), ticks = [], prev = /* @__PURE__ */ new Map();
	let ids = [];
	for (let k = 0; k < nT; k++) {
		const t_s = f64(), n = u32();
		if (!(u8() === 1)) {
			ids = new Array(n);
			for (let i = 0; i < n; i++) ids[i] = u32();
		}
		const bm = p;
		p += Math.ceil(n / 8);
		const samples = new Array(n);
		for (let i = 0; i < n; i++) {
			const id = ids[i];
			if (buf[bm + (i >> 3)] & 1 << (i & 7)) {
				const state = u8(), role = header.roles[u16()], level = header.levels[u16()], flags = u8();
				const s = {
					id,
					x: f64(),
					y: f64(),
					level,
					heading_rad: 0,
					state,
					role
				};
				s.heading_rad = f64();
				if (flags & F_LEAD) s.lead_xy = [f64(), f64()];
				if (flags & F_REM) s.remaining_m = f64();
				if (flags & F_SPEED) s.speed_mps = f64();
				if (flags & F_LIFT) s.lift_wait = true;
				prev.set(id, s);
				samples[i] = s;
			} else {
				const q = prev.get(id);
				if (!q) throw new Error(`gaze sample store: tick ${k} holds actor ${id} with no earlier record`);
				samples[i] = {
					...q,
					...q.lead_xy ? { lead_xy: [q.lead_xy[0], q.lead_xy[1]] } : {}
				};
			}
		}
		ticks.push({
			t_s,
			samples
		});
	}
	const el = u32();
	return {
		header,
		ticks,
		events: JSON.parse(dec.decode(buf.subarray(p, p + el)))
	};
}
//#endregion
//#region packages/sim-core/src/population/populationHash.ts
/**
* `hash` = SHA-256 of the canonical JSON of the generated population for `config.run.seed`: per actor in id order its
* role, anchor, arrive_s, entrance, agenda target ids and dwell, depart and host. `anchors` = the anchor rooms in
* generator order with their §8 population P.
*/
function populationHash(plan, config) {
	const actors = generatePopulation(plan, config, createStreams(config.run.seed)).actors.map((a) => ({
		role: a.role ?? null,
		anchor: a.anchor ?? null,
		arrive_s: a.arrive_s,
		entrance: a.entrance ?? null,
		agenda: a.agenda.map((g) => ({
			target: g.target ?? null,
			dwell_s: g.dwell_s ?? null
		})),
		depart: a.depart ?? null,
		host: a.host ?? null
	}));
	const anchors = resolveScenario(plan, config).rooms.filter(isAnchor).map((r) => ({
		room: r.id,
		P: anchorPopulation(r, config)
	}));
	return {
		hash: sha256Hex(canonicalJson(actors)),
		anchors
	};
}
//#endregion
//#region packages/sim-core/src/metrics/countLines.ts
const COUNT_BIN_S = 60;
const bump = (a, b) => {
	while (a.length <= b) a.push(0);
	a[b]++;
};
function createCountLines(plan) {
	const levelIdx = new Map(plan.levels.map((l, i) => [l.id, i]));
	const lines = [];
	const byThreshold = /* @__PURE__ */ new Map();
	for (const d of plan.doors) {
		if (!isPassable(d)) continue;
		const s = d.segment;
		const a = {
			id: d.id,
			level: d.level,
			li: levelIdx.get(d.level) ?? -1,
			kind: "threshold",
			length_m: d.width_m,
			plus: [],
			minus: [],
			q: [
				s[0][0],
				s[0][1],
				s[1][0],
				s[1][1]
			]
		};
		lines.push(a);
		byThreshold.set(d.id, a);
	}
	const drawn = [];
	for (const c of plan.count_lines ?? []) {
		const s = c.segment;
		const a = {
			id: c.id,
			level: c.level,
			li: levelIdx.get(c.level) ?? -1,
			kind: "drawn",
			length_m: segLength(s),
			plus: [],
			minus: [],
			q: [
				s[0][0],
				s[0][1],
				s[1][0],
				s[1][1]
			]
		};
		lines.push(a);
		drawn.push(a);
	}
	let px = null, py = null, pl = null;
	return {
		observe(t_s, frame) {
			const M = Math.max(0, Math.floor((frame.length - 2) / 6));
			if (!px || px.length !== M) {
				px = new Float64Array(M).fill(NaN);
				py = new Float64Array(M);
				pl = new Float64Array(M);
			}
			const bin = Math.floor(t_s / 60 + 1e-9);
			for (let i = 0; i < M; i++) {
				const o = 2 + 6 * i, x = frame[o + 5] === 8 ? NaN : frame[o], y = frame[o + 1], lv = frame[o + 2];
				const x0 = px[i], y0 = py[i], l0 = pl[i];
				if (!Number.isNaN(x) && !Number.isNaN(x0) && lv === l0 && drawn.length) for (const a of drawn) {
					if (a.li !== lv) continue;
					const s = crossing(a.q, x0, y0, x, y);
					if (s > 0) bump(a.plus, bin);
					else if (s < 0) bump(a.minus, bin);
				}
				px[i] = x;
				py[i] = y;
				pl[i] = lv;
			}
		},
		event(rec) {
			if (rec.kind !== "door_crossing") return;
			const a = byThreshold.get(rec.door);
			if (!a) return;
			const bin = Math.floor(rec.t / 60 + 1e-9);
			bump(rec.dir === "ab" ? a.plus : a.minus, bin);
		},
		result() {
			return { lines: lines.map((a) => {
				const n = Math.max(a.plus.length, a.minus.length);
				const plus = new Uint32Array(n), minus = new Uint32Array(n);
				plus.set(a.plus);
				minus.set(a.minus);
				return {
					id: a.id,
					level: a.level,
					kind: a.kind,
					length_m: a.length_m,
					bin_s: 60,
					plus,
					minus
				};
			}) };
		}
	};
}
/** +1 for an L → R crossing of the closed segment q, −1 for R → L, 0 otherwise (§11 side rule; on the line = R). */
function crossing(q, x0, y0, x1, y1) {
	const [ax, ay, bx, by] = q, dx = bx - ax, dy = by - ay;
	const c0 = dx * (y0 - ay) - dy * (x0 - ax), c1 = dx * (y1 - ay) - dy * (x1 - ax);
	const l0 = c0 > 0;
	if (l0 === c1 > 0) return 0;
	const f = c0 / (c0 - c1);
	const mx = x0 + f * (x1 - x0), my = y0 + f * (y1 - y0);
	const L2 = dx * dx + dy * dy, u = ((mx - ax) * dx + (my - ay) * dy) / L2;
	if (u < -1e-9 || u > 1 + 1e-9) return 0;
	return l0 ? 1 : -1;
}
/** The transferable buffers of a count-line output (§3 `done.count_lines`). */
function countLineBuffers(out) {
	const bufs = [];
	for (const l of out.lines) for (const a of [l.plus, l.minus]) if (a.buffer instanceof ArrayBuffer && !bufs.includes(a.buffer)) bufs.push(a.buffer);
	return bufs;
}
//#endregion
//#region packages/sim-core/src/programmes/types.ts
const ENTRY_IDS = [
	"office",
	"residential",
	"retail-food",
	"shared",
	"service"
];
/** The §11.5.1 generic problem types. */
const PROBLEM_TYPES = [
	"overfull",
	"far",
	"through-dwell",
	"exposed",
	"pinch",
	"egress",
	"vertical-wait",
	"encounter"
];
//#endregion
//#region packages/sim-core/src/programmes/validate.ts
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isStr = (v) => typeof v === "string";
const READERS = [
	"sim",
	"config",
	"loader",
	"diagnosis",
	"ui",
	"robustness"
];
const RUN_READERS = [
	"sim",
	"config",
	"loader"
];
const TIMINGS = [
	"constant-rate",
	"urge",
	"window",
	"meeting",
	"lunch",
	"visit"
];
const ROLES = [
	"anchor",
	"transient",
	"circulation"
];
const SCHEDULES = [
	"A",
	"B",
	"C",
	"G",
	"H"
];
const EXPOSURE = [
	"sensitive",
	"wanted",
	"neutral"
];
const TARGETS = [
	"desk",
	"seat",
	"counter",
	"equipment",
	"bed"
];
/** Keys whose number is an identifier, not a value (A, gate-author reading 3). */
const ID_KEYS = /* @__PURE__ */ new Set(["legacy_index", "id"]);
function validateLibrary(lib) {
	const out = [];
	const e = (code, path, message) => out.push({
		code,
		path,
		message
	});
	if (!isObj(lib)) return [{
		code: "L_SCHEMA",
		path: "",
		message: "library is not an object"
	}];
	const L = lib;
	if (L.library_version !== "1.0") e("L_SCHEMA", "library_version", "must be \"1.0\"");
	const srcIds = [];
	if (!Array.isArray(L.sources)) e("L_SCHEMA", "sources", "sources[] required");
	else L.sources.forEach((s, i) => {
		if (!isObj(s) || !isStr(s.id) || !isStr(s.cite)) {
			e("L_SCHEMA", `sources[${i}]`, "{id, cite} required");
			return;
		}
		if (srcIds.includes(s.id)) e("L_DUP_ID", `sources[${i}]`, `duplicate source id ${s.id}`);
		srcIds.push(s.id);
	});
	const record = (r, path, reqd = true) => {
		if (!isObj(r)) {
			e("L_SCHEMA", path, "record must be an object");
			return false;
		}
		if (!Array.isArray(r.read_by)) {
			if (reqd) e("L_SCHEMA", path, "read_by[] required");
			return false;
		}
		if (r.read_by.some((x) => !READERS.includes(x))) e("L_SCHEMA", `${path}.read_by`, `read_by holds an unknown reader`);
		if (has(r, "legacy") && r.legacy !== true) e("L_SCHEMA", `${path}.legacy`, "legacy is true or absent");
		return true;
	};
	const uniq = (ids, path, what) => {
		const seen = /* @__PURE__ */ new Set();
		for (const id of ids) {
			if (seen.has(id)) e("L_DUP_ID", path, `duplicate ${what} id ${String(id)}`);
			seen.add(id);
		}
	};
	const owners = /* @__PURE__ */ new Map();
	if (!Array.isArray(L.entries)) e("L_SCHEMA", "entries", "entries[] required");
	else {
		uniq(L.entries.map((x) => x?.id), "entries", "entry");
		L.entries.forEach((en, i) => {
			const p = `entries[${i}]`;
			if (!isObj(en)) {
				e("L_SCHEMA", p, "entry must be an object");
				return;
			}
			for (const k of [
				"id",
				"name",
				"status",
				"who",
				"what_where",
				"when",
				"who_may_enter",
				"judge"
			]) if (!has(en, k)) e("L_SCHEMA", `${p}.${k}`, `${k} required`);
			if (has(en, "id") && !ENTRY_IDS.includes(en.id)) e("L_SCHEMA", `${p}.id`, `unknown entry id ${String(en.id)}`);
			if (has(en, "name") && !isStr(en.name)) e("L_SCHEMA", `${p}.name`, "string");
			if (has(en, "status") && en.status !== "active" && en.status !== "skeleton") e("L_SCHEMA", `${p}.status`, "active | skeleton");
			if (has(en, "who_may_enter")) {
				const w = en.who_may_enter;
				const groups = (v) => Array.isArray(v) && v.every((g) => ACCESS_GROUPS.includes(g));
				if (!isObj(w) || !isObj(w.extra_groups) || !isObj(w.population_groups)) e("L_SCHEMA", `${p}.who_may_enter`, "{extra_groups, population_groups} required");
				else {
					for (const [tag, gs] of Object.entries(w.extra_groups)) if (!PROGRAMME_TAGS.includes(tag) || !groups(gs)) e("L_SCHEMA", `${p}.who_may_enter.extra_groups.${tag}`, "a §1.4 tag → AccessGroup[]");
					const pops = new Set((Array.isArray(en.who?.populations) ? en.who.populations : []).map((x) => x?.id));
					for (const [pid, gs] of Object.entries(w.population_groups)) if (!pops.has(pid) || !groups(gs)) e("L_SCHEMA", `${p}.who_may_enter.population_groups.${pid}`, "a population of the entry → AccessGroup[]");
				}
			}
			if (has(en, "decision_points")) e("L_RESERVED", `${p}.decision_points`, "reserved (Layer 1 / Layer 2): absent in step 2");
			const pops = en.who?.populations;
			if (has(en, "who")) {
				if (!Array.isArray(pops)) e("L_SCHEMA", `${p}.who.populations`, "populations[] required");
				else {
					uniq(pops.map((x) => x?.id), `${p}.who.populations`, "population");
					pops.forEach((x, j) => {
						if (record(x, `${p}.who.populations[${j}]`) && (!isStr(x.id) || !Array.isArray(x.anchor_tags))) e("L_SCHEMA", `${p}.who.populations[${j}]`, "id, anchor_tags required");
					});
				}
			}
			const spaces = en.what_where?.spaces;
			if (has(en, "what_where")) {
				if (!Array.isArray(spaces)) e("L_SCHEMA", `${p}.what_where.spaces`, "spaces[] required");
				else spaces.forEach((s, j) => {
					const q = `${p}.what_where.spaces[${j}]`;
					if (!record(s, q)) return;
					if (!has(s, "tag") || s.tag !== null && !PROGRAMME_TAGS.includes(s.tag)) e("L_SCHEMA", `${q}.tag`, "a §1.4 tag or null");
					else if (s.tag !== null) {
						const o = owners.get(s.tag) ?? [];
						if (!o.includes(i)) o.push(i);
						owners.set(s.tag, o);
					}
					if (s.tag === null && !PROGRAMME_TAGS.includes(s.step2_tag)) e("L_SCHEMA", `${q}.step2_tag`, "required when tag is null");
					if (!isStr(s.name)) e("L_SCHEMA", `${q}.name`, "string");
					if (!ROLES.includes(s.role)) e("L_SCHEMA", `${q}.role`, ROLES.join(" | "));
					if (!ACCESS_CLASSES.includes(s.access)) e("L_SCHEMA", `${q}.access`, "an AccessClass");
					if (has(s, "groups") && !(Array.isArray(s.groups) && s.groups.every((g) => ACCESS_GROUPS.includes(g)))) e("L_SCHEMA", `${q}.groups`, "AccessGroup[]");
					if (has(s, "enclosed") && typeof s.enclosed !== "boolean") e("L_SCHEMA", `${q}.enclosed`, "boolean");
					if (typeof s.circulation !== "boolean" || typeof s.bookable !== "boolean") e("L_SCHEMA", q, "circulation, bookable booleans");
					if (!has(s, "target_type") || s.target_type !== null && !TARGETS.includes(s.target_type)) e("L_SCHEMA", `${q}.target_type`, "a TargetType or null");
					if (!has(s, "density_m2_per_person")) e("L_SCHEMA", `${q}.density_m2_per_person`, "required");
					if (!SCHEDULES.includes(s.schedule)) e("L_SCHEMA", `${q}.schedule`, SCHEDULES.join(" | "));
					if (!EXPOSURE.includes(s.exposure)) e("L_SCHEMA", `${q}.exposure`, EXPOSURE.join(" | "));
					if (!Array.isArray(s.synonyms)) {
						e("L_SCHEMA", `${q}.synonyms`, "synonyms[] required");
						return;
					}
					s.synonyms.forEach((y, k) => {
						if (!isObj(y) || !isStr(y.pattern)) {
							e("L_SCHEMA", `${q}.synonyms[${k}]`, "{pattern} required");
							return;
						}
						if (has(y, "legacy_index") && !Number.isInteger(y.legacy_index)) e("L_SCHEMA", `${q}.synonyms[${k}].legacy_index`, "integer");
						try {
							new RegExp(y.pattern, "i");
						} catch {
							e("L_SYNONYM_REGEX", `${q}.synonyms[${k}]`, `invalid pattern ${y.pattern}`);
						}
					});
				});
			}
			const acts = en.when?.activities;
			if (has(en, "when")) {
				if (!Array.isArray(acts)) e("L_SCHEMA", `${p}.when.activities`, "activities[] required");
				else {
					uniq(acts.map((x) => x?.id), `${p}.when.activities`, "activity");
					acts.forEach((a, j) => {
						const q = `${p}.when.activities[${j}]`;
						if (record(a, q) && (!isStr(a.id) || !isStr(a.to) || !TIMINGS.includes(a.timing))) e("L_SCHEMA", q, "id, to, timing required");
					});
				}
			}
			const J = en.judge;
			if (has(en, "judge")) {
				if (!isObj(J)) e("L_SCHEMA", `${p}.judge`, "object");
				else {
					const n = J.nouns;
					if (!isObj(n) || ![
						"anchor",
						"anchors",
						"place",
						"places",
						"day"
					].every((k) => isStr(n[k]))) e("L_SCHEMA", `${p}.judge.nouns`, "{anchor, anchors, place, places, day} required");
					if (!Array.isArray(J.questions) || J.questions.some((x) => !isObj(x) || !isStr(x.text))) e("L_SCHEMA", `${p}.judge.questions`, "{id, text}[] required");
					for (const k of ["benchmarks", "moves"]) {
						if (!Array.isArray(J[k])) {
							e("L_SCHEMA", `${p}.judge.${k}`, `${k}[] required`);
							continue;
						}
						J[k].forEach((x, j) => record(x, `${p}.judge.${k}[${j}]`));
					}
					if (Array.isArray(J.moves)) uniq(J.moves.map((x) => x?.id), `${p}.judge.moves`, "move");
					if (J.egress_origins !== "all" && !Array.isArray(J.egress_origins)) e("L_SCHEMA", `${p}.judge.egress_origins`, "TargetType[] | \"all\"");
					if (!isObj(J.purpose_label)) e("L_SCHEMA", `${p}.judge.purpose_label`, "object");
					if (!Array.isArray(J.assumed)) e("L_SCHEMA", `${p}.judge.assumed`, "VariantRecord ids");
				}
			}
		});
	}
	for (const t of PROGRAMME_TAGS) {
		const n = owners.get(t)?.length ?? 0;
		if (n !== 1) e("L_TAG_OWNER", `tag ${t}`, n ? `owned by ${n} entries` : "owned by no entry");
	}
	if (!isObj(L.presets)) e("L_SCHEMA", "presets", "presets required");
	else for (const k of [
		"office",
		"residential",
		"mixed-use"
	]) {
		const r = L.presets[k];
		if (record(r, `presets.${k}`) && (!Array.isArray(r.entries) || !isStr(r.profiles_from) || r.elevator !== "office" && r.elevator !== "residential")) e("L_SCHEMA", `presets.${k}`, "entries, profiles_from, elevator required");
	}
	if (!isObj(L.generic) || !isObj(L.generic.thresholds) || !Array.isArray(L.generic.robustness)) e("L_SCHEMA", "generic", "{thresholds, robustness[]} required");
	else {
		for (const [k, r] of Object.entries(L.generic.thresholds)) if (record(r, `generic.thresholds.${k}`) && (!has(r, "value") || !isStr(r.unit) || !isStr(r.meaning) || !isStr(r.source))) e("L_SCHEMA", `generic.thresholds.${k}`, "value, unit, meaning, source required");
		uniq(L.generic.robustness.map((x) => x?.id), "generic.robustness", "variant");
		L.generic.robustness.forEach((r, i) => {
			if (record(r, `generic.robustness[${i}]`) && (!isStr(r.id) || !isStr(r.assumption) || !isStr(r.label) || !(r.applies_to === "all" || ENTRY_IDS.includes(r.applies_to)))) e("L_SCHEMA", `generic.robustness[${i}]`, "id, assumption, label, applies_to required");
		});
	}
	const namesSource = (ref) => srcIds.some((id) => new RegExp(`(^|[^A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^0-9])`).test(ref));
	const val = (o, path) => {
		const v = o.v;
		if (!(typeof v === "number" || Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "number"))) e("L_PROVENANCE", `${path}.v`, "v must be a number or number[]");
		if (!isStr(o.unit)) e("L_PROVENANCE", `${path}.unit`, "unit required");
		if (![
			"sourced",
			"derived",
			"assumption"
		].includes(o.prov)) e("L_PROVENANCE", `${path}.prov`, "sourced | derived | assumption");
		if (has(o, "read") && o.read !== "v" && o.read !== "s") e("L_PROVENANCE", `${path}.read`, "\"v\" | \"s\"");
		const ref = isStr(o.ref) ? o.ref.trim() : "";
		if (o.prov === "sourced") {
			if (!ref) e("L_PROVENANCE", path, "sourced needs a ref");
			else if (!namesSource(ref)) e("L_PROVENANCE", path, `sourced ref "${ref}" names no id in sources`);
			if (o.read === "s") e("L_PROVENANCE", path, "a value read only in a search summary is never sourced");
			if (/RM-\d+/.test(ref) && o.read !== "v") e("L_PROVENANCE", path, "a sourced RM ref needs read \"v\"");
		}
		if (o.prov === "derived" && !ref) e("L_PROVENANCE", path, "derived needs its derivation in ref");
		for (const [k, x] of Object.entries(o)) if (k !== "v") walk(x, `${path}.${k}`, k, true);
	};
	const walk = (o, path, key, active) => {
		if (typeof o === "number") {
			if (!ID_KEYS.has(key)) e("L_PROVENANCE", path, "a bare number: every number is a Val");
			return;
		}
		if (Array.isArray(o)) {
			o.forEach((x, i) => walk(x, `${path}[${i}]`, key, active));
			return;
		}
		if (!isObj(o)) return;
		if (has(o, "v")) {
			val(o, path);
			return;
		}
		if (!active && Array.isArray(o.read_by) && o.legacy !== true && o.read_by.some((x) => RUN_READERS.includes(x))) e("L_READ_BY", path, "only a legacy record, or a record of an active entry, may be read by sim, config or loader");
		for (const [k, x] of Object.entries(o)) walk(x, `${path}.${k}`, k, active);
	};
	for (const [k, x] of Object.entries(L)) if (k === "entries" && Array.isArray(x)) x.forEach((en, i) => walk(en, `.entries[${i}]`, "entries", isObj(en) && en.status === "active"));
	else walk(x, `.${k}`, k, false);
	return out;
}
//#endregion
//#region packages/sim-core/src/layout/kits.ts
/** `layout.clear` (§11.4.2), one table. */
const LAYOUT_CLEAR = {
	aisle_secondary_m: 1,
	aisle_primary_m: 1.2,
	turning_m: 1.5,
	egress_clear_m: 1.1,
	door_side_m: .3,
	door_depth_m: 1.5,
	counter_front_m: 1.5,
	window_band_m: 1,
	window_height_m: 1.1,
	/** A place's chair zone (m): its target must lie within this of the connected aisle + keep-clear union. */
	chair_zone_m: .7
};
const KIT_KINDS = [
	"bench-double",
	"bench-single",
	"desk-room",
	"table",
	"counter-tables",
	"sofa-group",
	"reception-counter",
	"parcel-shelves",
	"laundry-bank",
	"bins",
	"bike-racks",
	"gym-floor"
];
/** Row kits (step 3, §11.4 S3): items against the anchor wall, a clear strip in front, one equipment place per slot. */
const ROW_KITS = /* @__PURE__ */ new Set([
	"parcel-shelves",
	"laundry-bank",
	"bins",
	"bike-racks",
	"gym-floor"
]);
const nums = (v) => v === void 0 ? [] : typeof v.v === "number" ? [v.v] : [...v.v];
const one = (v) => nums(v)[0];
/** The kits of one library, in entry order then kit order (the canonical enumeration order of §11.4.3 step 3). */
function kitsOf(lib) {
	const out = [];
	for (const e of lib.entries) for (const k of e.kits ?? []) out.push({
		tag: k.tag,
		kit: k.kit,
		options: nums(k.options),
		parts: nums(k.parts),
		dims: Object.fromEntries(Object.entries(k.dims).map(([n, v]) => [n, one(v)])),
		...k.unless_label ? { unless_label: k.unless_label } : {}
	});
	return out;
}
/** Stage S2: the kits live in the library entries (§11.5 field `kits`) with the S1 values. */
const layoutKits = kitsOf(LIBRARY);
//#endregion
//#region packages/sim-core/src/layout/clearance.ts
const rectPoly = (r) => [
	[r.x0, r.y0],
	[r.x1, r.y0],
	[r.x1, r.y1],
	[r.x0, r.y1]
];
const rArea = (r) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
const rInter = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const bbox = (p) => ({
	x0: Math.min(...p.map((q) => q[0])),
	x1: Math.max(...p.map((q) => q[0])),
	y0: Math.min(...p.map((q) => q[1])),
	y1: Math.max(...p.map((q) => q[1]))
});
const shoelace = (p) => {
	let s = 0;
	for (let i = 0; i < p.length; i++) {
		const a = p[i], b = p[(i + 1) % p.length];
		s += a[0] * b[1] - a[1] * b[0];
	}
	return Math.abs(s) / 2;
};
/** Area of polygon ∩ rect (Sutherland–Hodgman with the rect as clipper). */
function polyRectArea(poly, r) {
	let out = [...poly];
	const planes = [
		[(p) => p[0] >= r.x0, (p, q) => [r.x0, p[1] + (r.x0 - p[0]) * (q[1] - p[1]) / (q[0] - p[0])]],
		[(p) => p[0] <= r.x1, (p, q) => [r.x1, p[1] + (r.x1 - p[0]) * (q[1] - p[1]) / (q[0] - p[0])]],
		[(p) => p[1] >= r.y0, (p, q) => [p[0] + (r.y0 - p[1]) * (q[0] - p[0]) / (q[1] - p[1]), r.y0]],
		[(p) => p[1] <= r.y1, (p, q) => [p[0] + (r.y1 - p[1]) * (q[0] - p[0]) / (q[1] - p[1]), r.y1]]
	];
	for (const [inside, hit] of planes) {
		const inp = out;
		out = [];
		for (let j = 0; j < inp.length; j++) {
			const p = inp[j], q = inp[(j + 1) % inp.length];
			if (inside(q)) {
				if (!inside(p)) out.push(hit(p, q));
				out.push(q);
			} else if (inside(p)) out.push(hit(p, q));
		}
		if (!out.length) return 0;
	}
	return out.length < 3 ? 0 : shoelace(out);
}
const rectInPoly = (poly, r) => polyRectArea(poly, r) >= rArea(r) - 1e-9;
/** Intervals of the line {axis-coordinate v = c} inside the polygon, along the other axis. axis 'x': rows along x, v = y. */
function intervalsAt(poly, axis, c) {
	const U = axis === "x" ? 0 : 1, V = 1 - U, xs = [];
	for (let i = 0; i < poly.length; i++) {
		const p = poly[i], q = poly[(i + 1) % poly.length];
		if (p[V] <= c && c < q[V] || q[V] <= c && c < p[V]) xs.push(p[U] + (c - p[V]) / (q[V] - p[V]) * (q[U] - p[U]));
	}
	xs.sort((a, b) => a - b);
	const out = [];
	for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
	return out;
}
/** u-intervals where the whole strip v ∈ [va, vb] is inside the polygon (rectilinear polygons). */
function stripIntervals(poly, axis, va, vb) {
	const V = axis === "x" ? 1 : 0, eps = 1e-7;
	const cs = [
		va + eps,
		vb - eps,
		...poly.map((p) => p[V]).filter((v) => v > va + eps && v < vb - eps).flatMap((v) => [v - eps, v + eps])
	];
	let cur = intervalsAt(poly, axis, cs[0]);
	for (const c of cs.slice(1)) {
		const nx = intervalsAt(poly, axis, c), out = [];
		for (const a of cur) for (const b of nx) {
			const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
			if (hi - lo > 1e-9) out.push([lo, hi]);
		}
		cur = out;
	}
	return cur;
}
//#endregion
//#region packages/sim-core/src/layout/generate.ts
const DEFAULT_MAX_CANDIDATES = 6;
const LAYOUT_ASSUMED = ["kit sizes and clearances (A)"];
const EPS = 1e-9;
/** Spine (primary through-aisle) positions tried per kit option, in this order. */
const SPINES = [
	"door",
	"lo",
	"hi",
	"none"
];
/** Segment elements (partitions, screens) are avoided with this half-width (m). */
const SEG_PAD = .05;
const toF = (f, p) => f.identity ? [p[0], p[1]] : [p[0] * f.c + p[1] * f.s, -p[0] * f.s + p[1] * f.c];
const fromF = (f, p) => f.identity ? [p[0], p[1]] : [p[0] * f.c - p[1] * f.s, p[0] * f.s + p[1] * f.c];
function frameOf(poly) {
	let best = -1, bestA = Infinity;
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i], b = poly[(i + 1) % poly.length];
		let th = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2);
		if (th < 0) th += Math.PI / 2;
		const c = Math.cos(th), s = Math.sin(th);
		const q = poly.map((p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]);
		const r = bbox(q), A = (r.x1 - r.x0) * (r.y1 - r.y0);
		if (A < bestA - EPS) {
			bestA = A;
			best = i;
		}
	}
	const a = poly[best], b = poly[(best + 1) % poly.length];
	let th = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2);
	if (th < 0) th += Math.PI / 2;
	if (th < 1e-12 || Math.PI / 2 - th < 1e-12) return {
		identity: true,
		c: 1,
		s: 0,
		deg: 0
	};
	return {
		identity: false,
		c: Math.cos(th),
		s: Math.sin(th),
		deg: th * 180 / Math.PI
	};
}
const normDeg = (d) => {
	let x = d % 360;
	if (x > 180) x -= 360;
	if (x <= -180) x += 360;
	return x;
};
const midOf = (s) => [(s[0][0] + s[1][0]) / 2, (s[0][1] + s[1][1]) / 2];
/** An element lies in a room when its footprint centroid (segment midpoint) does, on the room's level. */
function elementInRoom(o, room) {
	if (o.level !== room.level) return false;
	const p = o.polygon ? centroid(o.polygon) : o.segment ? midOf(o.segment) : null;
	return !!p && pointInPolygon(p, room.polygon);
}
/** §11.4.1: ≥ 1 target, every target `auto_generated`, and no element in it with resolved `use ≠ "none"`. */
function layoutNotDrawn(plan, roomId) {
	const room = plan.rooms.find((r) => r.id === roomId);
	if (!room) return false;
	const ts = plan.targets.filter((t) => t.room === roomId);
	if (!ts.length || !ts.every((t) => t.auto_generated === true)) return false;
	return !plan.obstacles.some((o) => elementInRoom(o, room) && resolveElement(o).use !== "none");
}
const touch = (a, b) => {
	const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
	return ox > EPS && oy > -1e-9 || oy > EPS && ox > -1e-9;
};
const distPtR = (p, r) => Math.hypot(Math.max(r.x0 - p[0], 0, p[0] - r.x1), Math.max(r.y0 - p[1], 0, p[1] - r.y1));
/** Door keep-clear (§11.4.2): width + 0.3 m each side × 1.5 m on the room side; a door's leaf sector (radius = width) on
*  the side it swings into, so the depth is max(1.5, width) there. Non-door kinds: the rectangle only. */
function doorKeepClear(poly, roomId, d, seg) {
	const [a, b] = seg, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
	const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], m = midOf(seg);
	let n = [-u[1], u[0]];
	if (!pointInPolygon([m[0] + n[0] * .01, m[1] + n[1] * .01], poly)) n = [-n[0], -n[1]];
	const depth = d.kind === void 0 && (d.swing === "both" || d.swing === "into-a" && d.rooms[0] === roomId || d.swing === "into-b" && d.rooms[1] === roomId) ? Math.max(LAYOUT_CLEAR.door_depth_m, d.width_m) : LAYOUT_CLEAR.door_depth_m;
	const p0 = [a[0] - u[0] * LAYOUT_CLEAR.door_side_m, a[1] - u[1] * LAYOUT_CLEAR.door_side_m], p1 = [b[0] + u[0] * LAYOUT_CLEAR.door_side_m, b[1] + u[1] * LAYOUT_CLEAR.door_side_m];
	return bbox([
		p0,
		p1,
		[p1[0] + n[0] * depth, p1[1] + n[1] * depth],
		[p0[0] + n[0] * depth, p0[1] + n[1] * depth]
	]);
}
function build(ctx, roomId, kit, axis, anchor, option, spinePos) {
	const { poly, bb } = ctx;
	const uv = (u0, u1, v0, v1) => axis === "x" ? {
		x0: u0,
		x1: u1,
		y0: v0,
		y1: v1
	} : {
		x0: v0,
		x1: v1,
		y0: u0,
		y1: u1
	};
	const P = (u, v) => axis === "x" ? [u, v] : [v, u];
	const uOf = (r) => axis === "x" ? [r.x0, r.x1] : [r.y0, r.y1];
	const vOf = (r) => axis === "x" ? [r.y0, r.y1] : [r.x0, r.x1];
	const [umin, umax] = uOf(bb), [vmin, vmax] = vOf(bb);
	const headingV = (s) => axis === "x" ? s > 0 ? 90 : -90 : s > 0 ? 0 : 180;
	const kcs = ctx.doors.map(({ d, seg }) => ({
		r: doorKeepClear(poly, roomId, d, seg),
		reason: "door",
		src: d.id
	}));
	const obstacles = ctx.obstacles;
	const items = [], targets = [], aisles = [];
	let counterMove;
	const dir = anchor === "lo" ? 1 : -1;
	let cur = anchor === "lo" ? vmin : vmax;
	const fits = (d) => dir > 0 ? cur + d <= vmax + EPS : cur - d >= vmin - EPS;
	const take = (d) => {
		const r = dir > 0 ? [cur, cur + d] : [cur - d, cur];
		cur += dir * d;
		return r;
	};
	const aisleW = LAYOUT_CLEAR.aisle_secondary_m;
	const strips = [];
	const bands = [];
	const parts = kit.parts;
	const depth = parts.reduce((s, x) => s + x, 0);
	const D = kit.dims;
	if (kit.kit === "counter-tables" || kit.kit === "reception-counter") {
		if (!fits(D.counter_depth + LAYOUT_CLEAR.counter_front_m)) return null;
		const cv = take(D.counter_depth), uc = (umin + umax) / 2, L = D.counter_len;
		const cr = uv(uc - L / 2, uc + L / 2, cv[0], cv[1]);
		if (kcs.some((k) => rInter(k.r, cr) > EPS) || obstacles.some((o) => rInter(o, cr) > EPS) || !rectInPoly(poly, cr)) return null;
		items.push({
			r: cr,
			height: D.counter_h,
			use: "counter",
			name: "counter",
			tids: []
		});
		const fv = take(LAYOUT_CLEAR.counter_front_m);
		const front = uv(uc - L / 2, uc + L / 2, fv[0], fv[1]);
		if (obstacles.some((o) => rInter(o, front) > EPS)) return null;
		kcs.push({
			r: front,
			reason: "counter",
			src: ctx.counterTarget?.id ?? "counter"
		});
		strips.push({
			v: fv,
			cls: "egress"
		});
		if (ctx.counterTarget) counterMove = {
			id: ctx.counterTarget.id,
			p: P(uc, dir > 0 ? fv[0] + .35 : fv[1] - .35),
			heading: headingV(-dir)
		};
	} else if (ROW_KITS.has(kit.kit)) {
		const fw = D.front, d = parts[0];
		while (fits(d + fw)) {
			const v = take(d);
			bands.push({
				v,
				parts: [v]
			});
			strips.push({
				v: take(fw),
				cls: fw >= LAYOUT_CLEAR.egress_clear_m - EPS ? "egress" : "secondary"
			});
		}
		if (!bands.length) return null;
	} else if (kit.kit !== "desk-room") {
		if (!fits(aisleW)) return null;
		strips.push({
			v: take(aisleW),
			cls: "secondary"
		});
	}
	if (parts.length && !ROW_KITS.has(kit.kit)) {
		while (fits(depth + aisleW)) {
			const v = take(depth), ps = [];
			let c = dir > 0 ? v[0] : v[1];
			for (const d of parts) {
				ps.push(dir > 0 ? [c, c + d] : [c - d, c]);
				c += dir * d;
			}
			bands.push({
				v,
				parts: ps
			});
			strips.push({
				v: take(aisleW),
				cls: "secondary"
			});
			if (kit.kit === "table" || kit.kit === "sofa-group") break;
		}
		if (!bands.length) return null;
	}
	for (const s of strips) for (const [a, b] of stripIntervals(poly, axis, s.v[0], s.v[1])) {
		let pieces = [[a, b]];
		for (const o of obstacles) {
			const [ov0, ov1] = vOf(o);
			if (Math.min(s.v[1], ov1) - Math.max(s.v[0], ov0) <= EPS) continue;
			const [ou0, ou1] = uOf(o);
			pieces = pieces.flatMap(([p, q]) => ou1 <= p || ou0 >= q ? [[p, q]] : [[p, ou0], [ou1, q]].filter(([x, y]) => y - x >= .3));
		}
		for (const [p, q] of pieces) aisles.push({
			r: uv(p, q, s.v[0], s.v[1]),
			cls: s.cls,
			w: s.v[1] - s.v[0]
		});
	}
	const W = LAYOUT_CLEAR.aisle_primary_m;
	if (spinePos !== "none" && strips.length) {
		const du = axis === "x" ? midOf(ctx.main.seg)[0] : midOf(ctx.main.seg)[1];
		let s0 = spinePos === "door" ? du - W / 2 : spinePos === "lo" ? umin : umax - W;
		s0 = Math.max(umin, Math.min(umax - W, s0));
		const vlo = Math.min(...strips.map((s) => s.v[0])), vhi = Math.max(...strips.map((s) => s.v[1]));
		const iv = stripIntervals(poly, axis === "x" ? "y" : "x", s0, s0 + W).map(([a, b]) => [Math.max(a, vlo), Math.min(b, vhi)]).filter(([a, b]) => b - a > .3).sort((p, q) => q[1] - q[0] - (p[1] - p[0]) || p[0] - q[0])[0];
		if (!iv) return null;
		const spine = uv(s0, s0 + W, iv[0], iv[1]);
		if (obstacles.some((o) => rInter(o, spine) > EPS) || items.some((i) => rInter(i.r, spine) > EPS)) return null;
		aisles.push({
			r: spine,
			cls: "primary",
			w: W
		});
	}
	for (const k of kcs.filter((k) => k.reason === "door")) {
		if (aisles.some((a) => touch(a.r, k.r))) continue;
		const dd = ctx.doors.find((x) => x.d.id === k.src), m = midOf(dd.seg);
		const horiz = Math.abs(dd.seg[0][1] - dd.seg[1][1]) < EPS;
		let best = null;
		for (const al of aisles) {
			let c;
			if (horiz) {
				if (al.r.x1 < m[0] + W / 2 || al.r.x0 > m[0] - W / 2) continue;
				c = k.r.y0 > m[1] - EPS ? {
					x0: m[0] - W / 2,
					x1: m[0] + W / 2,
					y0: k.r.y1,
					y1: al.r.y0
				} : {
					x0: m[0] - W / 2,
					x1: m[0] + W / 2,
					y0: al.r.y1,
					y1: k.r.y0
				};
			} else {
				if (al.r.y1 < m[1] + W / 2 || al.r.y0 > m[1] - W / 2) continue;
				c = k.r.x0 > m[0] - EPS ? {
					x0: k.r.x1,
					x1: al.r.x0,
					y0: m[1] - W / 2,
					y1: m[1] + W / 2
				} : {
					x0: al.r.x1,
					x1: k.r.x0,
					y0: m[1] - W / 2,
					y1: m[1] + W / 2
				};
			}
			if (c.x1 - c.x0 <= 0 || c.y1 - c.y0 <= 0) continue;
			if (!best || rArea(c) < rArea(best)) best = c;
		}
		if (!best || !rectInPoly(poly, best) || obstacles.some((o) => rInter(o, best) > EPS) || items.some((i) => rInter(i.r, best) > EPS)) return null;
		aisles.push({
			r: best,
			cls: "primary",
			w: W
		});
	}
	const prim = () => aisles.filter((a) => a.cls === "primary").map((a) => a.r);
	const tn = (p, type, heading) => {
		targets.push({
			p,
			type,
			assignment: type === "desk" ? "assigned" : "shared",
			heading
		});
		return targets.length - 1;
	};
	const tableK = Math.max(1, Math.ceil(ctx.nReq / 2));
	if (ROW_KITS.has(kit.kit)) for (const band of bands) {
		const tv = (dir > 0 ? band.v[1] : band.v[0]) + dir * D.target;
		const h = kit.kit === "laundry-bank" && option > .7000000009999999 ? D.h_pair : D.h;
		for (const [ia, ib] of stripIntervals(poly, axis, band.v[0], band.v[1])) {
			let u = ia;
			for (;;) {
				const L = option;
				if (u + L > ib + EPS) break;
				const slot = uv(u, u + L, band.v[0], band.v[1]);
				const hit = [...prim().filter((r) => rInter(r, slot) > EPS), ...[
					...kcs.map((x) => x.r),
					...obstacles,
					...items.map((i) => i.r)
				].filter((r) => rInter(r, slot) > EPS)];
				if (hit.length || !rectInPoly(poly, slot) || !pointInPolygon(P(u + L / 2, tv), poly)) {
					u = hit.length ? Math.max(u + .05, Math.min(...hit.map((r) => uOf(r)[1]))) : u + .1;
					continue;
				}
				const t1 = tn(P(u + L / 2, tv), "equipment", headingV(-dir));
				if (kit.kit === "bike-racks") {
					const pitch = D.pitch, k = Math.max(1, Math.round(L / pitch));
					for (let j = 0; j < k; j++) items.push({
						r: uv(u + j * pitch, u + (j + 1) * pitch, band.v[0], band.v[1]),
						height: h,
						name: "bike rack",
						tids: [t1]
					});
				} else items.push({
					r: slot,
					height: h,
					name: kit.kit === "parcel-shelves" ? "shelving" : kit.kit === "laundry-bank" ? "washer / dryer" : kit.kit === "bins" ? "cart" : "gym machine",
					tids: [t1]
				});
				u += L;
			}
		}
	}
	if (!ROW_KITS.has(kit.kit)) for (const band of bands) {
		const pc = (k) => (band.parts[k][0] + band.parts[k][1]) / 2;
		const fp = kit.kit === "desk-room" ? [band.parts[0]] : kit.kit === "bench-double" ? [band.parts[1], band.parts[2]] : [band.parts[1]];
		const fv0 = Math.min(...fp.map((x) => x[0])), fv1 = Math.max(...fp.map((x) => x[1]));
		for (const [ia, ib] of stripIntervals(poly, axis, band.v[0], band.v[1])) {
			let u = ia, si = 0, placedTable = false;
			while (!placedTable) {
				let L = kit.kit === "sofa-group" ? si % 3 === 0 ? D.sofa_len : D.armchair : option;
				let k = 0;
				if (kit.kit === "table") {
					for (k = tableK; k >= 1 && u + k * option + D.table_end > ib + EPS; k--);
					if (k < 1) break;
					L = k * option + D.table_end;
				}
				if (u + L > ib + EPS) break;
				const slot = uv(u, u + L, band.v[0], band.v[1]);
				const furn = uv(u, u + L, fv0, fv1);
				const hit = [...prim().filter((r) => rInter(r, slot) > EPS), ...[
					...kcs.map((x) => x.r),
					...obstacles,
					...items.map((i) => i.r)
				].filter((r) => rInter(r, furn) > EPS)];
				if (hit.length || !rectInPoly(poly, slot)) {
					u = hit.length ? Math.max(u + .05, Math.min(...hit.map((r) => uOf(r)[1]))) : u + .1;
					continue;
				}
				if (kit.kit === "bench-double") {
					const t1 = tn(P(u + L / 2, pc(0)), "desk", headingV(dir)), t2 = tn(P(u + L / 2, pc(3)), "desk", headingV(-dir));
					items.push({
						r: uv(u, u + L, ...band.parts[1]),
						height: D.desk_h,
						name: "desk",
						tids: [t1]
					}, {
						r: uv(u, u + L, ...band.parts[2]),
						height: D.desk_h,
						name: "desk",
						tids: [t2]
					});
				} else if (kit.kit === "bench-single") {
					const t1 = tn(P(u + L / 2, pc(0)), "desk", headingV(dir));
					items.push({
						r: uv(u, u + L, ...band.parts[1]),
						height: D.desk_h,
						name: "desk",
						tids: [t1]
					});
				} else if (kit.kit === "desk-room") {
					const t1 = tn(P(u + L / 2, pc(1)), "desk", headingV(-dir));
					items.push({
						r: uv(u, u + L, ...band.parts[0]),
						height: D.desk_h,
						name: "desk",
						tids: [t1]
					});
				} else if (kit.kit === "table") {
					const tids = [];
					for (let i = 0; i < 2 * k; i++) {
						const j = i < k ? i : i - k;
						tids.push(tn(P(u + D.table_end / 2 + option * (j + .5), i < k ? pc(0) : pc(2)), "seat", headingV(i < k ? dir : -dir)));
					}
					items.push({
						r: uv(u, u + L, ...band.parts[1]),
						height: D.table_h,
						use: "gathering",
						capacity: 2 * k,
						name: "table",
						tids
					});
					placedTable = true;
				} else if (kit.kit === "counter-tables") {
					const off = (L - D.table_w) / 2;
					const t1 = tn(P(u + L / 2, pc(0)), "seat", headingV(dir)), t2 = tn(P(u + L / 2, pc(2)), "seat", headingV(-dir));
					items.push({
						r: uv(u + off, u + off + D.table_w, ...band.parts[1]),
						height: D.table_h,
						use: "seat",
						capacity: 2,
						name: "cafe table",
						tids: [t1, t2]
					});
				} else if (kit.kit === "sofa-group") {
					if (si % 3 === 0) {
						const t1 = tn(P(u + L / 4, pc(0)), "seat", headingV(dir)), t2 = tn(P(u + 3 * L / 4, pc(0)), "seat", headingV(dir));
						items.push({
							r: uv(u, u + L, ...band.parts[1]),
							height: D.seat_h,
							use: "seat",
							capacity: 2,
							name: "sofa",
							tids: [t1, t2]
						});
					} else {
						const t1 = tn(P(u + L / 2, pc(0)), "seat", headingV(dir));
						const pv = band.parts[1], a = D.armchair;
						items.push({
							r: uv(u, u + L, ...dir > 0 ? [pv[0], pv[0] + a] : [pv[1] - a, pv[1]]),
							height: D.seat_h,
							use: "seat",
							capacity: 1,
							name: "armchair",
							tids: [t1]
						});
					}
				}
				u += L;
				si++;
			}
		}
	}
	const nodes = [...aisles.map((a) => a.r), ...kcs.map((k) => k.r)];
	const reached = /* @__PURE__ */ new Set(), stack = [];
	nodes.forEach((r, i) => {
		if (ctx.doors.some(({ seg }) => distPtR(midOf(seg), r) <= EPS)) {
			reached.add(i);
			stack.push(i);
		}
	});
	while (stack.length) {
		const i = stack.pop();
		nodes.forEach((r, j) => {
			if (!reached.has(j) && touch(nodes[i], r)) {
				reached.add(j);
				stack.push(j);
			}
		});
	}
	const ok = (t) => [...reached].some((i) => distPtR(t.p, nodes[i]) <= LAYOUT_CLEAR.chair_zone_m + EPS);
	if (counterMove && !ok({
		p: counterMove.p,
		type: "seat",
		assignment: "shared",
		heading: 0
	})) return null;
	const keepT = /* @__PURE__ */ new Set(), kept = [];
	for (const it of items) {
		if (!it.tids.length) {
			kept.push(it);
			continue;
		}
		if (it.tids.every((t) => ok(targets[t]))) {
			kept.push(it);
			it.tids.forEach((t) => keepT.add(t));
		}
	}
	const order = [...keepT].sort((a, b) => a - b), remap = new Map(order.map((i, k) => [i, k]));
	for (const it of kept) it.tids = it.tids.map((t) => remap.get(t));
	return {
		items: kept,
		targets: order.map((i) => targets[i]),
		aisles,
		kcs,
		counterMove
	};
}
/** The first n places in packing order; an item keeps the places it still has (a table with fewer chairs). */
function cut(b, n) {
	const items = b.items.filter((it) => !it.tids.length || it.tids.some((t) => t < n)).map((it) => {
		const tids = it.tids.filter((t) => t < n);
		return it.use === "gathering" && it.capacity !== void 0 ? {
			...it,
			tids,
			capacity: tids.length
		} : {
			...it,
			tids
		};
	});
	return {
		...b,
		items,
		targets: b.targets.slice(0, n)
	};
}
function editsOf(f, level, b, prefix, removeEls, removeTargets, unsetQueue) {
	const out = (p) => fromF(f, p);
	const hd = (h) => f.identity ? h : normDeg(h + f.deg);
	const e = [];
	for (const id of removeEls) e.push({
		op: "remove",
		id
	});
	for (const id of removeTargets) e.push({
		op: "remove",
		kind: "target",
		id
	});
	let k = 0;
	for (const it of b.items) {
		const element = {
			id: `${prefix}-${k++}`,
			level,
			polygon: rectPoly(it.r).map(out),
			height_m: it.height,
			name: it.name,
			category: "furniture"
		};
		if (it.use) element.use = it.use;
		if (it.capacity !== void 0) element.capacity = it.capacity;
		e.push({
			op: "add",
			element
		});
	}
	for (const t of b.targets) e.push({
		op: "add",
		kind: "target",
		entity: {
			id: `${prefix}-${k++}`,
			level,
			point: out(t.p),
			type: t.type,
			assignment: t.assignment,
			heading_deg: hd(t.heading)
		}
	});
	if (b.counterMove) {
		e.push({
			op: "modify",
			kind: "target",
			id: b.counterMove.id,
			set: {
				point: out(b.counterMove.p),
				heading_deg: hd(b.counterMove.heading)
			}
		});
		for (const id of unsetQueue) e.push({
			op: "modify",
			kind: "service_point",
			id,
			unset: ["queue_zone"]
		});
	}
	return e;
}
/** Window band (§11.4.2): no added element taller than 1.1 m within 1.0 m of a glazed threshold to outside. */
function windowBandOk(items, glazed) {
	for (const it of items) {
		if (it.height <= LAYOUT_CLEAR.window_height_m + EPS) continue;
		const poly = rectPoly(it.r);
		for (const [a, b] of glazed) if (Math.min(...poly.map((p) => distPointSeg(p, [a, b])), distPtR(a, it.r), distPtR(b, it.r)) < LAYOUT_CLEAR.window_band_m - EPS) return false;
	}
	return true;
}
const empty = (n_req, note) => ({
	candidates: [],
	places_required: n_req,
	places_fit: 0,
	notes: [note]
});
/**
* §11.4.3: candidates for one space, in the canonical order. Same stated plan + space + opts ⇒ equal canonical-JSON bytes.
* Never modifies `stated`.
*/
function generateLayouts(stated, space, opts = {}) {
	const base = structuredClone(stated);
	const plan = loadPlan(structuredClone(base));
	if (Array.isArray(plan)) return empty(0, "the plan does not load");
	const room = plan.rooms.find((r) => r.id === space.id);
	if (!space || space.kind !== "room" || !room) return empty(0, `no room ${space?.id}`);
	const kits = layoutKits.filter((k) => k.tag === room.tag && !(k.unless_label && room.label !== void 0 && new RegExp(k.unless_label, "i").test(room.label.trim())));
	const n_req = kits.length > 0 && kits.every((k) => k.parts.length === 0) ? 0 : room.capacity;
	if (!kits.length) return empty(n_req, `no layout kit for tag ${room.tag}`);
	const max = Number.isInteger(opts.max_candidates) && opts.max_candidates >= 1 ? opts.max_candidates : 6;
	const roomTargets = plan.targets.filter((t) => t.room === room.id);
	const useEls = plan.obstacles.filter((o) => elementInRoom(o, room) && resolveElement(o).use !== "none");
	if ((roomTargets.some((t) => t.auto_generated !== true) || useEls.length > 0) && opts.replace_drawn !== true) return empty(n_req, "the room has drawn furniture: tick \"replace the drawn furniture\"");
	const counter = roomTargets.find((t) => t.type === "counter" && t.auto_generated !== true);
	const removeTargets = roomTargets.filter((t) => t.auto_generated !== true && t !== counter).map((t) => t.id);
	const removeEls = opts.replace_drawn === true ? useEls.map((o) => o.id) : [];
	const unsetQueue = counter ? (base.service_points ?? []).filter((s) => s.target === counter.id && s.queue_zone !== void 0).map((s) => s.id) : [];
	const f = frameOf(room.polygon);
	const poly = room.polygon.map((p) => toF(f, p));
	const bb = bbox(poly);
	const doors = plan.doors.filter((d) => d.level === room.level && d.rooms.includes(room.id) && isPassable(d)).map((d) => ({
		d,
		seg: [toF(f, d.segment[0]), toF(f, d.segment[1])]
	}));
	if (!doors.length) return empty(n_req, "the room has no passable threshold");
	const main = [...doors].sort((p, q) => q.d.width_m - p.d.width_m || (p.d.id < q.d.id ? -1 : p.d.id > q.d.id ? 1 : 0))[0];
	const removed = new Set(removeEls);
	const obstacles = [];
	for (const o of plan.obstacles) {
		if (o.level !== room.level || !isBlocking(o) || removed.has(o.id)) continue;
		let r = null;
		if (o.polygon) r = bbox(o.polygon.map((p) => toF(f, p)));
		else if (o.segment) {
			const q = bbox(o.segment.map((p) => toF(f, p)));
			r = {
				x0: q.x0 - SEG_PAD,
				x1: q.x1 + SEG_PAD,
				y0: q.y0 - SEG_PAD,
				y1: q.y1 + SEG_PAD
			};
		}
		if (r && rInter(r, bb) > EPS) obstacles.push(r);
	}
	const glazed = plan.doors.filter((d) => d.level === room.level && d.kind === "glazed" && d.rooms.includes(room.id) && d.rooms.includes("outside")).map((d) => [toF(f, d.segment[0]), toF(f, d.segment[1])]);
	const ctx = {
		poly,
		bb,
		doors,
		main,
		obstacles,
		counterTarget: counter ? { id: counter.id } : void 0,
		nReq: n_req
	};
	const wide = bb.x1 - bb.x0 >= bb.y1 - bb.y0;
	const mm = midOf(main.seg);
	const raw = [];
	for (const kit of kits) for (const orientation of ["long", "short"]) {
		const axis = orientation === "long" === wide ? "x" : "y";
		const V = axis === "x" ? 1 : 0;
		const lo = axis === "x" ? bb.y0 : bb.x0, hi = axis === "x" ? bb.y1 : bb.x1;
		[["lo", Math.abs(mm[V] - lo)], ["hi", Math.abs(mm[V] - hi)]].slice().sort((p, q) => q[1] - p[1]).map((x) => x[0]).forEach((anchor, ai) => kit.options.forEach((option, oi) => SPINES.forEach((sp, si) => {
			const b = build(ctx, room.id, kit, axis, anchor, option, sp);
			if (b && windowBandOk(b.items, glazed)) raw.push({
				kit,
				orientation,
				anchor_edge: ai,
				option: oi * SPINES.length + si,
				b
			});
		})));
	}
	const places_fit = raw.reduce((m, r) => Math.max(m, r.b.targets.length), 0);
	const n = Math.min(n_req, places_fit);
	const notes = [];
	if (n < n_req) notes.push(`fits ${n} of ${n_req} places`);
	if (n_req > 0 && n === 0) return {
		candidates: [],
		places_required: n_req,
		places_fit,
		notes
	};
	const candidates = [];
	const seen = /* @__PURE__ */ new Set();
	for (const r of raw) {
		if (candidates.length >= max) break;
		if (r.b.targets.length < n) continue;
		const b = cut(r.b, n);
		const st = applyEditsStated(structuredClone(base), editsOf(f, room.level, b, `lay-${room.id}-probe`, removeEls, removeTargets, unsetQueue));
		if (Array.isArray(st)) continue;
		const lp = loadPlan(st);
		if (Array.isArray(lp)) continue;
		const key = hashOf(lp);
		if (seen.has(key)) continue;
		seen.add(key);
		const k = candidates.length, id = `lay-${room.id}-${k}`;
		const out = (p) => fromF(f, p);
		candidates.push({
			id,
			space: {
				kind: "room",
				id: room.id
			},
			tag: room.tag,
			kit: r.kit.kit,
			variant: {
				orientation: r.orientation,
				anchor_edge: r.anchor_edge,
				option: r.option
			},
			edits: editsOf(f, room.level, b, id, removeEls, removeTargets, unsetQueue),
			places: {
				desk: b.targets.filter((t) => t.type === "desk").length,
				seat: b.targets.filter((t) => t.type === "seat").length,
				counter: b.counterMove ? 1 : 0
			},
			aisles: b.aisles.map((a) => ({
				level: room.level,
				polygon: rectPoly(a.r).map(out),
				class: a.cls,
				width_m: a.w
			})),
			keep_clear: b.kcs.map((x) => ({
				level: room.level,
				polygon: rectPoly(x.r).map(out),
				reason: x.reason,
				source_id: x.src
			})),
			assumed: [...LAYOUT_ASSUMED]
		});
	}
	return {
		candidates,
		places_required: n_req,
		places_fit,
		notes
	};
}
/** §11.4.3 step 5: the baseline furnish = candidate 0's edits (rule-picked; it never reads a run). */
function furnishBaseline(stated, space) {
	const c = generateLayouts(stated, space).candidates;
	return c.length ? c[0].edits : [];
}
//#endregion
//#region packages/sim-core/src/metrics/peak.ts
/**
* `createRoomPeaks(plan)` (§11.7 "Room presence by hour"): in every observed §3.1 frame each actor that is not inactive
* (state 0) and not on a ramp (state 8) counts in the room containing its position on its level (`roomAt`). Hour bin =
* ⌊t_s ÷ 3600⌋ (every window starts on a clock hour, so the bins are clock hours). Person-seconds = count × the frame
* interval `frame_s` (default 0.5 s, the default record interval).
*/
function createRoomPeaks(plan, frame_s = .5) {
	const rows = plan.rooms.map(() => /* @__PURE__ */ new Map());
	const counts = new Int32Array(plan.rooms.length);
	return {
		observe(t_s, frame) {
			counts.fill(0);
			const n = Math.floor((frame.length - 2) / 6);
			for (let i = 0; i < n; i++) {
				const o = 2 + 6 * i, st = frame[o + 5];
				if (st === 0 || st === 8) continue;
				const r = roomAt(plan, frame[o + 2], frame[o], frame[o + 1]);
				if (r >= 0) counts[r]++;
			}
			const hour = Math.floor(t_s / 3600);
			for (let r = 0; r < counts.length; r++) {
				const c = counts[r];
				if (c === 0) continue;
				let row = rows[r].get(hour);
				if (!row) {
					row = {
						hour,
						max: 0,
						first_s: t_s,
						person_s: 0
					};
					rows[r].set(hour, row);
				}
				if (c > row.max) {
					row.max = c;
					row.first_s = t_s;
				}
				row.person_s += c * frame_s;
			}
		},
		result() {
			const out = {};
			plan.rooms.forEach((r, i) => {
				out[r.id] = [...rows[i].values()].sort((a, b) => a.hour - b.hour).map((x) => ({ ...x }));
			});
			return out;
		}
	};
}
const SHASE_LEVEL2 = "SHASE-S206 level 2 (WK6, tentative mapping, A): men WC P(wait > 60 s) < 0.05 · urinal P(wait > 10 s) < 0.01 · women WC P(wait > 60 s) < 0.01";
const H = 3600;
const overlapsHour = (t0, t1, h) => t0 < (h + 1) * H && t1 > h * H;
const inHour = (t, h) => t >= h * H && t < (h + 1) * H;
/** Index of the best entry: higher score, ties → the earlier index (A: an all-zero day picks the first). */
function argBest(scores) {
	let b = 0;
	for (let i = 1; i < scores.length; i++) if (scores[i] > scores[b]) b = i;
	return b;
}
/** Hours touched by intervals [a, b) (and instants), else [0] (the window's first hour, A). */
function hoursOf(iv, pts = []) {
	const s = /* @__PURE__ */ new Set();
	for (const [a, b] of iv) for (let h = Math.floor(a / H); h <= Math.max(Math.floor(a / H), Math.ceil(b / H) - 1); h++) s.add(h);
	for (const t of pts) s.add(Math.floor(t / H));
	return s.size ? [...s].sort((x, y) => x - y) : [0];
}
/** Most half-open intervals [a, b) holding one instant inside hour h. */
function mostAt(iv, h) {
	const pts = [h * H, ...iv.map(([a]) => a).filter((a) => inHour(a, h))];
	let best = 0;
	for (const p of pts) {
		let c = 0;
		for (const [a, b] of iv) if (a <= p && p < b) c++;
		if (c > best) best = c;
	}
	return best;
}
/**
* The owner's three checks and the fixture-group peaks (§11.7), from a run set's days in seed-list order. Busiest hour of
* a room on a day: the highest `max`, ties → more person-seconds, then the earlier hour; busiest day: the highest
* busiest-hour max, ties → the lower index. Meeting demand of an hour = held meetings overlapping it + meetings dropped in
* it (§9.1 C3). Fixture groups: people at once using its fixtures (dwells at them) or waiting in its line ([t_join,
* t_served)); waits are those joined in the busiest hour of the busiest day; spare = fixtures − most in use at once in that
* day's busiest hour, the minimum over days.
*/
function peakChecks(plan, days) {
	const rooms = {};
	for (const r of plan.rooms) {
		const best = days.map((d) => {
			let b;
			for (const x of d.peaks[r.id] ?? []) if (!b || x.max > b.max || x.max === b.max && (x.person_s > b.person_s || x.person_s === b.person_s && x.hour < b.hour)) b = x;
			return b ?? {
				hour: 0,
				max: 0,
				first_s: 0,
				person_s: 0
			};
		});
		rooms[r.id] = {
			hours: best.map((b) => b.hour),
			day: argBest(best.map((b) => b.max))
		};
	}
	const meetingRooms = plan.rooms.filter((r) => r.tag === "meeting");
	const evs = days.map((d) => d.events.filter((e) => e.kind === "event" && e.event_kind === "meeting"));
	const held = evs.map((es) => es.filter((e) => e.dropped === void 0));
	const dropped = evs.map((es) => es.filter((e) => e.dropped !== void 0));
	const mdays = days.map((_, d) => {
		const hours = hoursOf(held[d].map((e) => [e.t0, e.t1]), dropped[d].map((e) => e.t0));
		const demand = hours.map((h) => held[d].filter((e) => overlapsHour(e.t0, e.t1, h)).length + dropped[d].filter((e) => inHour(e.t0, h)).length);
		const hour = hours[argBest(demand)];
		return {
			hour,
			demand: Math.max(0, ...demand),
			dropped_in_hour: dropped[d].filter((e) => inHour(e.t0, hour)).length,
			in_use: new Set(held[d].filter((e) => overlapsHour(e.t0, e.t1, hour)).map((e) => e.space)).size,
			dropped: dropped[d].length
		};
	});
	const mday = days.length ? argBest(mdays.map((x) => x.demand)) : 0;
	const fill = {};
	for (const r of meetingRooms) fill[r.id] = held.flatMap((es) => es.filter((e) => e.space === r.id).sort((a, b) => a.t0 - b.t0).map((e) => e.participants.length / r.capacity));
	const spare = meetingRooms.filter((r) => held.every((es, d) => !es.some((e) => e.space === r.id && overlapsHour(e.t0, e.t1, mdays[d].hour)))).map((r) => r.id);
	const groups = {};
	for (const g of fixtureGroups(plan)) {
		const ids = new Set(g.fixtures.map((i) => plan.targets[i].id));
		const per = days.map((d) => {
			const uses = d.events.filter((e) => e.kind === "dwell" && e.target !== void 0 && ids.has(e.target)).map((e) => [e.t0, e.t1]);
			const qs = d.events.filter((e) => e.kind === "queue" && e.queue === g.id);
			const both = [...uses, ...qs.map((q) => [q.t_join, q.t_served])];
			const hours = hoursOf(both), at = hours.map((h) => mostAt(both, h));
			const k = argBest(at), hour = hours[k];
			return {
				hour,
				most: at[k],
				inUse: mostAt(uses, hour),
				qs
			};
		});
		const day = argBest(per.map((x) => x.most)), p = per[day];
		const waits = (p?.qs ?? []).filter((q) => inHour(q.t_join, p.hour)).map((q) => q.t_served - q.t_join);
		groups[g.id] = {
			day,
			hour: p?.hour ?? 0,
			longest_wait_s: waits.length ? Math.max(...waits) : 0,
			p_wait_over_60: waits.length ? waits.filter((w) => w > 60).length / waits.length : 0,
			spare: per.length ? Math.min(...per.map((x) => g.fixtures.length - x.inUse)) : g.fixtures.length
		};
	}
	const withGroups = new Set(fixtureGroups(plan).map((g) => g.room));
	const fixtures_not_drawn = plan.rooms.filter((r, i) => r.tag === "wc" && !hasWcFixtures(plan, r) || r.tag === "cafe-kitchen" && !withGroups.has(i)).map((r) => r.id);
	return {
		rooms,
		meetings: {
			days: mdays,
			day: mday,
			hour: mdays[mday]?.hour ?? 0,
			rooms: meetingRooms.length
		},
		fill,
		spare,
		groups,
		fixtures_not_drawn,
		shase_level2: SHASE_LEVEL2
	};
}
//#endregion
export { ACCESS_CLASSES, ACCESS_GROUPS, AMENITY_TAGS, AUTO_TARGET_TAGS, CEILING_M2_PER_PERSON, CHAT_DURATION_S, CODE, CODE_OFFICE_M2_PER_PERSON, COUNT_BIN_S, COUNT_LINE_SETTABLE, DEFAULT_MAX_CANDIDATES, DESK_POLICIES, DIRS, DOOR_SETTABLE, DT_DEFAULT_S, Doors, ELEMENT_USE, ELEMENT_WALK, ENCOUNTER_KINDS, ENTRY_IDS, EVENT_KINDS, Elevators, EncounterDetector, EventManager, FIXTURE_KINDS, FLOW_BIN_S, FLOW_CELL_M, FURNITURE_TOP_M, FrameLog, GAZE_BUCKETS, GAZE_KINDS, GAZE_MOVERS, GRIDLOCK_S, GROUP_KINDS, HALF_HEIGHT_M, HELD_BIN_S, HeldRecorder, KEYFRAME_VERSION, KIND_FIELDS, KIND_ONLY_FIELDS, KIT_KINDS, LATTICE_TAGS, LAYOUT_ASSUMED, LAYOUT_CLEAR, LIBRARY, LIBRARY_HASH, Movement, MovementRecorder, NECB, OFFICE_PROFILES, PASSABLE_CLEAR_M, PASSABLE_KINDS, PRESET_PROFILES, PRESET_SYNONYMS, PRIORITY, PROBLEM_TYPES, PROGRAMME_TAGS, PURPOSE, PURPOSES, PURPOSE_LABEL, Q, QUEUE_SPACING_M, RAMP_SPEED_FACTOR, RESIDENTIAL_PROFILES, RES_DEST_TAGS, ROOM_SETTABLE, Router, SCHEDULE_OF_TAG, SECTORS, SEE_THROUGH, SEGMENT_THICKNESS_M, SHARED_EGRESS_TAGS, SHASE_LEVEL2, STAIR_SHARE_PLUS_ONE, STATE, STORE_VERSION, STREAMS, Service, Stairs, TAG_DEFAULTS, THRESHOLD_KINDS, THRESHOLD_NOUN, THRESHOLD_RECORDS, TIER_TEXT, TRAJ_SAMPLE_S, TrajectoryRecorder, V2NotBuilt, VISIT_DWELL_S, WC_PLACE_M2, WC_USES, Xoshiro128, ZONE_TAGS, accessRank, activityOf, admits, amenityAccess, anchorPopulation, anchorsOf, applyEditsStated, applyPlanEdits, applyVariant, arrivalShares, arrivedDistinct, batchFrames, binsOf, blockRho, buildDensity, buildGrid, buildSpatial, canonicalJson, ceilingCapacity, ceilings, cellCap, cellOf, centre, centroid, checkElements, checkThreshold, choiceEntry, classifyVariant, clockToSim, codeMinimum, collisionText, configHash, copresence, copresenceAt, coreAccess, countLineBuffers, crossing as countLineCrossing, counted, createCountLines, createGaze, createRoomPeaks, createSampleStoreWriter, createScheduler, createSim, createStreams, crowding, dayMultiplier, dcell, decodeFrame, decodeSampleStore, defaultConfig, defaultGaze, designRun, designSpatial, designStatic, deskZones, destinationTag, distOf, distPointSeg, doorFlows, doorRate, dropCollinear, droppedOf, egressPlaces, elementDelays, elementInRoom, elementOf, enclosedTags, encodeFrame, encodeGaze, encodeSampleStore, entryOf, exitDoors, exitPoints, expectedOccupancy, findPath, fixtureGroups, fnv1a, fraction, frameAt, frameStride, furnishBaseline, gazeBuffers, gazeFaceArea, gazeFaceElement, gazeFaceSpan, gazePeakBand, gazeSamples, gazeSignage, generateLayouts, generatePopulation, generateResidential, graphDepth, groupMask, hasWcFixtures, hashOf, hashedStream, heldBuffers, heldByRoom, hourToSim, isAnchor, isBlocking, isCrossLeg, isDoorKind, isDwelling, isExit, isGrade, isLoaderError, isMoverRole, isMoverRoom, isOfficeAnchor, isPassable, isPlanEdit, isSimplePolygon, isTransit, isTransparent, kMeas, kitchenParams, kladekFactor, labelReport, layoutKits, layoutNotDrawn, legacyList, legacyMatch, liftAwt, liftStopKeys, lineOfSight, littleOccupancy, loadPlan, locatedEncounters, losClass, losClassGrid, matchLabel, meetingRate, minTau, movementBuffers, observerCodes, overlapArea, paramOf, peakChecks, peakWindow, placeM2, placesOf, plateLength, pointInPolygon, area as polygonArea, polygonDifference, edges as polygonEdges, polygonUnion, polylineLength, populationGroups, populationHash, populationsOf, presenceGrids, presentAt, programmeZones, programmesOf, protocol_exports as protocol, publicSpaceDefaults, purposeAt, purposeOf, purposeOfEvent, purposeOfTag, queueWait, reachable, residentialActivities, residentialBlock, residentialOrigins, residentialRun, residentialStatic, residentialStream, resolveConfig, resolveElement, resolveLabel, resolveScenario, resolveThreshold, resolveZone, ribbonIndex, ribbons, roomAt, roomCategory, roomGroups, roomMask, roomRank, rowOf, sampleAt, scheduleLetters, sectorCounts, sectorOf, sensesOf, sha256Hex, sharedBoundary, signedArea, splitPolygon, splitPromotedShares, splitmix32, stairFreeSpeed, stairLosFactor, staticMetrics, stepsOf, storedEvent, tagDefaults, tauAt, thresholdElement, thresholdKind, timeAt, trailsAt, trajectoryBuffers, tripOf, utilisation, num as valNum, pair as valPair, validateLibrary, variantHash, verticalUse, vga, walkAlong, walkHash, wcLocator, wcParams, wcUse, wcsPerSex, zoneTile };
