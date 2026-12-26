// MVC-extension/core/inventory.js
var check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
var qty = (n) => Number.isSafeInteger(n) && n > 0;
function inventoryTools(items) {
  const item = (id2) => {
    check(typeof id2 === "string", "Invalid item");
    const k = id2.replace(/^item:/, "");
    const r = items.get(k) || items.get(k + "--bag") || items.get(k + "--held");
    check(r, "Unknown item");
    return r;
  };
  const key2 = (r) => r.ownershipId ?? r.id;
  const crystal = (r) => !!r.ownershipId || r.category === "z-crystals";
  const count = (d, k) => Object.hasOwn(d.inventory.items, k) ? d.inventory.items[k] : 0;
  function change(d, r, n) {
    const k = key2(r), v = count(d, k) + n;
    check(Number.isSafeInteger(v) && v >= 0 && v <= 999 && (r.stackable && !crystal(r) || v <= 1), "Invalid item quantity or insufficient stock");
    if (v) d.inventory.items[k] = v;
    else delete d.inventory.items[k];
  }
  function returnHeld(d, p) {
    if (p.heldItemId !== null) {
      const r = item(p.heldItemId);
      if (!crystal(r)) change(d, r, 1);
      p.heldItemId = null;
    }
  }
  function validate(d) {
    check(d.inventory?.items && Object.getPrototypeOf(d.inventory.items) === Object.prototype, "Invalid inventory");
    check(Number.isSafeInteger(d.trainer.bp ?? 0) && (d.trainer.bp ?? 0) >= 0 && (d.trainer.bp ?? 0) <= 9999 && d.trainer.money <= 9999999, "Invalid BP");
    for (const [k, n] of Object.entries(d.inventory.items)) {
      const r = item(k);
      check(key2(r) === k && qty(n) && n <= 999 && (r.stackable && !crystal(r) || n === 1), "Invalid inventory entry");
    }
    for (const p of Object.values(d.pokemon)) {
      if (p.heldItemId) {
        const r = item(p.heldItemId);
        if (crystal(r)) check(count(d, key2(r)) === 1, "Unowned crystal");
      }
    }
  }
  function operation(d, c, { development, shopAccess, economy, authorizedEvents }) {
    const mon = () => {
      check(Object.hasOwn(d.pokemon, c.instanceId), "Unknown Pok\xE9mon");
      check(d.party.includes(c.instanceId), "Pok\xE9mon must be in party");
      return d.pokemon[c.instanceId];
    };
    const amount = () => {
      check(qty(c.quantity), "Invalid quantity");
      return c.quantity;
    };
    switch (c.type) {
      case "dev.grantItem":
        check(development, "Development authorization required");
        change(d, item(c.itemId), amount());
        break;
      case "dev.grantCurrency": {
        check(development, "Development authorization required");
        check(["money", "bp"].includes(c.currency), "Invalid currency");
        const v = (d.trainer[c.currency] ?? 0) + amount();
        check(Number.isSafeInteger(v), "Currency overflow");
        d.trainer[c.currency] = v;
        break;
      }
      case "inventory.equip": {
        const p = mon(), r = item(c.itemId);
        const held = crystal(r) ? items.get(key2(r) + "--held") ?? r : r;
        check(held.holdable && !held.keyItem, "Not holdable");
        check(count(d, key2(r)) > 0, "Item not owned");
        if (p.heldItemId && key2(item(p.heldItemId)) === key2(r)) throw Error("Already equipped");
        returnHeld(d, p);
        if (!crystal(r)) change(d, r, -1);
        p.heldItemId = "item:" + held.id;
        break;
      }
      case "inventory.unequip": {
        const p = mon();
        check(p.heldItemId !== null, "No held item");
        returnHeld(d, p);
        break;
      }
      case "shop.buy": {
        check(shopAccess && shopAccess.shopId === c.shopId, "Shop access required");
        const shop = economy?.shops.find((x) => x.id === c.shopId);
        const offer = shop?.offers.find((x) => x.itemId === c.itemId);
        check(offer, "Unknown offer");
        check((shopAccess.completedTrials ?? 0) >= (offer.minTrials ?? 0), "Trial gate");
        check(!offer.gate || shopAccess.gates?.includes(offer.gate), "Progression gate");
        check(!offer.profileGate || shopAccess.gates?.includes(offer.profileGate), "Profile gate");
        const r = item(offer.itemId), n = amount(), cost = n * offer.price;
        check(Number.isSafeInteger(cost) && cost > 0, "Invalid cost");
        check(!offer.unique || n === 1 && !d.progression.purchases?.[key2(r)] && count(d, key2(r)) === 0 && !Object.values(d.pokemon).some((p) => p.heldItemId && key2(item(p.heldItemId)) === key2(r)), "Unique item already owned");
        check((d.trainer[shop.currency] ?? 0) >= cost, "Insufficient funds");
        change(d, r, n);
        if (offer.unique) (d.progression.purchases ??= {})[key2(r)] = true;
        d.trainer[shop.currency] -= cost;
        break;
      }
      case "shop.sell": {
        check(shopAccess?.shopId === c.shopId && economy?.shops.some((x) => x.id === c.shopId && x.currency === "money"), "Shop access required");
        const r = item(c.itemId), n = amount(), price = economy.resale?.[key2(r)];
        check(!r.keyItem && !crystal(r) && !["mega-stones", "all-machines"].includes(r.category) && qty(price), "Not sellable or unknown resale");
        change(d, r, -n);
        d.trainer.money += price * n;
        break;
      }
      case "inventory.consume": {
        const r = item(c.itemId);
        check(r.consumable && !r.keyItem && !crystal(r), "Not consumable");
        check(typeof c.eventId === "string" && c.eventId.length > 0 && authorizedEvents?.includes("consume:" + c.eventId + ":" + c.itemId + ":" + c.quantity), "Authorization required");
        const claimed = d.progression.claimedConsumptions ??= [];
        check(!claimed.includes(c.eventId), "Consumption already claimed");
        change(d, r, -amount());
        claimed.push(c.eventId);
        break;
      }
      case "inventory.discard": {
        check(development || authorizedEvents?.includes("discard:" + c.itemId + ":" + c.quantity), "Authorization required");
        const r = item(c.itemId);
        check(!r.keyItem && !crystal(r) && !["mega-stones", "all-machines"].includes(r.category), "Protected item");
        change(d, r, -amount());
        break;
      }
      case "trainer.rename":
        check(d.setup || development || authorizedEvents?.includes("rename:" + c.name), "Authorization required");
        check(typeof c.name === "string" && c.name.trim().length > 0 && c.name.length <= 64, "Invalid name");
        d.trainer.name = c.name.trim();
        break;
      case "reward.claim": {
        check(typeof c.eventId === "string" && c.eventId.length > 0 && authorizedEvents?.includes("reward:" + c.eventId + ":" + c.currency + ":" + c.quantity), "Authorization required");
        check(["money", "bp"].includes(c.currency), "Invalid currency");
        const claimed = d.progression.claimedRewards ??= [];
        check(!claimed.includes(c.eventId), "Reward already claimed");
        d.trainer[c.currency] = (d.trainer[c.currency] ?? 0) + amount();
        claimed.push(c.eventId);
        break;
      }
      default:
        return false;
    }
    return true;
  }
  return { validate, operation, returnHeld };
}

// MVC-extension/core/party.js
var check2 = (ok, msg) => {
  if (!ok) throw Error(msg);
};
function partyOperation(d, c, { pcAccess, development, releaseToken, createPokemon, returnHeld }) {
  const mon = (id2) => {
    check2(typeof id2 === "string" && Object.hasOwn(d.pokemon, id2), "Unknown Pok\xE9mon");
    return d.pokemon[id2];
  };
  const box = (id2) => {
    const b = d.pc.boxes.find((b2) => b2.boxId === id2);
    check2(b, "Unknown box");
    return b;
  };
  const slot = (id2, i) => {
    const b = box(id2);
    check2(Number.isInteger(i) && i >= 0 && i < 30, "Invalid slot");
    return b.slots;
  };
  const pos = (id2) => {
    const i = d.party.indexOf(id2);
    check2(i >= 0, "Not in party");
    return i;
  };
  const expand = () => {
    check2(d.pc.boxes.length < 32, "PC full");
    d.pc.boxes.push({ boxId: crypto.randomUUID(), name: `Box ${d.pc.boxes.length + 1}`, capacity: 30, slots: Array(30).fill(null) });
  };
  const room = () => {
    let b = d.pc.boxes.find((b2) => b2.slots.includes(null));
    if (!b) {
      expand();
      b = d.pc.boxes.at(-1);
    }
    return [b.slots, b.slots.indexOf(null)];
  };
  const name = (s, max) => {
    check2(typeof s === "string" && s.trim().length > 0 && s.length <= max, "Invalid name");
    return s.trim();
  };
  if (c.type.startsWith("pc.")) check2(pcAccess || development, "PC access required");
  switch (c.type) {
    case "party.reorder":
      check2(Array.isArray(c.order) && c.order.length === d.party.length && new Set(c.order).size === d.party.length && c.order.every((x) => d.party.includes(x)), "Invalid party order");
      d.party = [...c.order];
      break;
    case "party.setLead":
      d.party.splice(pos(c.instanceId), 1);
      d.party.unshift(c.instanceId);
      break;
    case "pc.deposit": {
      const i = pos(c.instanceId);
      check2(d.setup || d.party.length > 1, "Final party member");
      const [a, j] = c.boxId === void 0 ? room() : [slot(c.boxId, c.slot), c.slot];
      check2(a[j] === null, "Occupied slot");
      a[j] = d.party.splice(i, 1)[0];
      break;
    }
    case "pc.withdraw": {
      const a = slot(c.boxId, c.slot);
      check2(a[c.slot] !== null && d.party.length < 6, "Empty slot or party full");
      d.party.push(a[c.slot]);
      a[c.slot] = null;
      break;
    }
    case "pc.swap": {
      const i = pos(c.instanceId), a = slot(c.boxId, c.slot);
      check2(a[c.slot] !== null, "Empty slot");
      [d.party[i], a[c.slot]] = [a[c.slot], d.party[i]];
      break;
    }
    case "pc.move": {
      const a = slot(c.boxId, c.slot), b = slot(c.targetBoxId, c.targetSlot);
      check2(a[c.slot] !== null, "Empty source");
      [a[c.slot], b[c.targetSlot]] = [b[c.targetSlot], a[c.slot]];
      break;
    }
    case "pc.renameBox":
      box(c.boxId).name = name(c.name, 32);
      break;
    case "pc.expand":
      expand();
      break;
    case "pokemon.rename":
      mon(c.instanceId).nickname = name(c.name, 32);
      break;
    case "pokemon.favorite":
      check2(typeof c.favorite === "boolean", "Invalid favorite");
      mon(c.instanceId).flags.favorite = c.favorite;
      break;
    case "pokemon.release": {
      const p = mon(c.instanceId);
      check2(releaseToken && releaseToken.token === c.token && releaseToken.instanceId === c.instanceId && releaseToken.revision === d.revision, "Release confirmation required");
      check2(!p.flags.favorite, "Favorite protected");
      if (returnHeld) returnHeld(d, p);
      else check2(p.heldItemId === null, "Held item return deferred to D");
      const i = d.party.indexOf(c.instanceId);
      if (i >= 0) {
        check2(d.setup || d.party.length > 1, "Final party member");
        d.party.splice(i, 1);
      } else {
        check2(pcAccess || development, "PC access required");
        const b = d.pc.boxes.find((b2) => b2.slots.includes(c.instanceId));
        b.slots[b.slots.indexOf(c.instanceId)] = null;
      }
      delete d.pokemon[c.instanceId];
      break;
    }
    case "dev.acquirePokemon": {
      check2(development, "Development authorization required");
      const p = createPokemon(c.pokemon);
      if (d.party.length < 6) d.party.push(p.instanceId);
      else {
        const [a, j] = room();
        a[j] = p.instanceId;
      }
      d.pokemon[p.instanceId] = p;
      break;
    }
    default:
      throw Error("Unsupported operation");
  }
}

// MVC-extension/core/form-audit.js
function auditForms(snapshot) {
  const names = /* @__PURE__ */ new Map();
  for (const a of snapshot.abilities) {
    if (/^(unresolved|retired):/.test(a.id)) continue;
    const list2 = names.get(a.name) || [];
    list2.push(a.id);
    names.set(a.name, list2);
  }
  const result = /* @__PURE__ */ new Map();
  for (const raw of snapshot.forms) {
    let f = raw;
    const issues = [];
    const temporary = ["Mega", "Totem", "Venerated"].includes(f.group);
    const restricted = /Archived|Reference|Review/i.test(f.status || "");
    let e = f.effective;
    let passives = f.passives || [];
    if (!e) {
      const main2 = typeof f.main === "string" ? f.main.split(/\s*\/\s*/) : [];
      e = { stats: f.stats, main: main2, hidden: f.hidden };
      passives = f.passive === "None" ? [] : f.passive ? [f.passive] : [];
      if (!f.passive) issues.push("Missing passive declaration");
    }
    if (f.id === "form:reduxpetreon") {
      e = { stats: [130, 65, 110, 60, 95, 65], main: ["Sturdy", "Shell Armor"], hidden: "Sand Force" };
      passives = ["Dry Skin"];
    }
    if (!Array.isArray(e.stats) || e.stats.length !== 6 || !e.stats.every((x) => Number.isInteger(x) && x >= 1 && x <= 255)) issues.push("Invalid stats");
    const main = [...Array.isArray(e.main) ? e.main : [], e.hidden].filter(Boolean);
    if (!main.length) issues.push("Missing main slots");
    const resolve = (n) => {
      const ids = names.get(n) || [];
      if (ids.length !== 1) {
        issues.push("Unresolved or ambiguous ability: " + n);
        return null;
      }
      return ids[0];
    };
    const slots = main.map((n) => ({ name: n, id: resolve(n), slot: n === e.hidden ? "hidden" : f.effective || e.hidden ? "main" : "unspecified" }));
    const passiveSlots = passives.map((n) => ({ name: n, id: resolve(n) }));
    if (f.byMain) {
      for (const n of main) {
        if (!Object.hasOwn(f.byMain, n)) issues.push("Missing conditional passive: " + n);
        else resolve(f.byMain[n]);
      }
    } else if (passives.length > 1) issues.push("Ambiguous passive");
    const eligibility = temporary ? "temporary" : restricted && f.id !== "form:reduxpetreon" ? "restricted" : issues.length ? "unresolved" : "validated";
    result.set(f.id, { id: f.id, eligibility, issues, slots, passiveSlots, effective: e, passives, byMain: f.byMain ?? null });
  }
  return result;
}

// MVC-extension/core/references.js
var slug = (s) => s.normalize("NFKD").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function experienceForLevel(curve, n) {
  if (!Number.isInteger(n) || n < 1 || n > 100) throw Error("Invalid level");
  if (n === 1) return 0;
  const c = n ** 3;
  let x;
  switch (curve) {
    case "Erratic":
      x = n < 50 ? c * (100 - n) / 50 : n < 68 ? c * (150 - n) / 100 : n < 98 ? c * Math.floor((1911 - 10 * n) / 3) / 500 : c * (160 - n) / 100;
      break;
    case "Fast":
      x = 4 * c / 5;
      break;
    case "Medium Fast":
      x = c;
      break;
    case "Medium Slow":
      x = 6 * c / 5 - 15 * n * n + 100 * n - 140;
      break;
    case "Slow":
      x = 5 * c / 4;
      break;
    case "Fluctuating":
      x = n < 15 ? c * (Math.floor((n + 1) / 3) + 24) / 50 : n < 36 ? c * (n + 14) / 50 : c * (Math.floor(n / 2) + 32) / 50;
      break;
    default:
      throw Error("Unknown growth curve");
  }
  return Math.floor(x);
}
function levelFromExperience(curve, x) {
  if (!Number.isInteger(x) || x < 0 || x > experienceForLevel(curve, 100)) throw Error("Invalid EXP");
  let n = 100;
  while (experienceForLevel(curve, n) > x) n--;
  return n;
}
function buildReferences(s, refs) {
  const growth = refs.growth.byFormId;
  const pp = /* @__PURE__ */ new Map();
  for (const line of refs.pp.split(/\r?\n/)) {
    const m = line.match(/^(.+):\s*(\d+)\s*$/);
    if (m) {
      const k = slug(m[1]), v = Number(m[2]);
      if (pp.has(k) && pp.get(k) !== v) throw Error("Conflicting PP " + k);
      pp.set(k, v);
    }
  }
  if (!pp.has("double-iron-bash")) pp.set("double-iron-bash", 5);
  const moves = /* @__PURE__ */ new Map();
  for (const r of s.canonicalClassifications) {
    const v = pp.get(slug(r.name));
    if (v && r.name !== "Struggle" && !r.tags?.includes("z-move")) moves.set("pokemon:" + r.id, { ...r, pp: v });
  }
  for (const r of s.moves) {
    if (r.tags?.includes("z-move") || r.origin === "original_z") continue;
    const v = r.pp ?? pp.get(slug(r.name));
    if (Number.isInteger(v) && v > 0) {
      moves.set(r.id, { ...r, pp: v });
      const canon = s.canonicalClassifications.find((c) => slug(c.name) === slug(r.name));
      if (canon) moves.set("pokemon:" + canon.id, { ...r, pp: v });
    }
  }
  const items = new Map(refs.items.map((r) => [r.id, { ...r }]));
  for (const r of items.values()) {
    if (["mega-stones", "held-items", "choice", "type-enhancement", "memories", "species-specific"].includes(r.category) || r.pocket === "berries") r.holdable = true;
    if (r.category === "mega-stones") r.pocket = "items";
    if (r.pocket === "pokeballs") {
      r.holdable = true;
      r.stackable = true;
      r.consumable = true;
    }
    if (r.pocket === "berries") {
      r.stackable = true;
      r.consumable = true;
    }
    if (r.pocket === "medicine") {
      r.stackable = true;
      r.consumable = true;
    }
    if (r.holdable && !r.keyItem && r.category !== "z-crystals") r.stackable = true;
    if (r.id.endsWith("--held") && r.category === "z-crystals") {
      r.holdable = true;
      r.keyItem = false;
      r.pocket = "z-crystals";
    }
  }
  for (const r of s.forms.filter((r2) => r2.stone)) {
    const k = slug(r.stone);
    if (!items.has(k)) items.set(k, { id: k, name: r.stone, category: "mega-stones", pocket: "items", holdable: true, stackable: true, consumable: false, keyItem: false, origin: "snapshot" });
  }
  const moveIdentity = new Map([...moves].map(([id2, r]) => [id2, slug(r.name)]));
  for (const r of items.values()) {
    if (r.category === "mega-stones") {
      r.holdable = true;
      r.stackable = true;
      r.consumable = false;
      r.keyItem = false;
    }
    if (r.keyItem) {
      r.holdable = false;
      r.stackable = false;
      r.consumable = false;
    }
    if (r.id.endsWith("--bag") && items.get(r.id.replace(/--bag$/, "--held"))?.category === "z-crystals") {
      r.ownershipId = r.id.replace(/--bag$/, "");
      r.holdable = false;
      r.stackable = false;
      r.consumable = false;
    }
    if (r.category === "z-crystals") {
      r.ownershipId = r.id.replace(/--held$/, "");
      r.consumable = false;
      r.stackable = false;
    }
  }
  for (const r of items.values()) {
    r.availability = "unverified";
    if (r.keyItem) continue;
    if (["plates", "jewels", "effort-training", "bad-held-items", "evolution", "scarves", "training", "catching-bonus"].includes(r.category)) r.holdable = true;
    if (r.category === "jewels") r.consumable = true;
    if (["air-balloon", "absorb-bulb", "cell-battery", "weakness-policy", "eject-button", "red-card", "white-herb", "mental-herb", "power-herb", "focus-sash", "snowball", "luminous-moss", "room-service", "adrenaline-orb"].includes(r.id)) r.consumable = true;
    if (r.pocket === "pokeballs") r.holdable = true;
    if (r.category === "all-machines") {
      r.consumable = false;
      r.stackable = false;
      r.holdable = false;
    } else if (r.category !== "z-crystals" && !r.ownershipId) r.stackable = true;
    if (r.category === "mega-stones" || r.category === "z-crystals") r.consumable = false;
  }
  for (const f of s.forms.filter((f2) => f2.stone)) {
    const r = items.get(slug(f.stone));
    (r.formIds ??= []).push(f.id);
  }
  const missingPP = s.canonicalClassifications.filter((r) => r.name !== "Struggle" && !r.tags?.includes("z-move") && !moves.has("pokemon:" + r.id)).map((r) => r.name);
  return { growth, moves, items, moveIdentity, missingPP };
}

// MVC-extension/core/state.js
var MVC_VERSION = "0.4.0-rc.1";
var stats = ["hp", "atk", "def", "spa", "spd", "spe"];
var check3 = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
var integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
var clone = structuredClone;
var id = () => globalThis.crypto.randomUUID();
var canonical = (x) => Array.isArray(x) ? x.map(canonical) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, canonical(x[k])])) : x;
async function fingerprint(snapshot) {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(snapshot)));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (x) => x.toString(16).padStart(2, "0")).join("");
}
var natures = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile", "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly", "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm", "Gentle", "Sassy", "Careful", "Quirky"];
var natureStats = ["atk", "def", "spe", "spa", "spd"];
function calculateStats(base, p) {
  const n = natures.indexOf(p.natureId);
  check3(n >= 0, "Invalid nature");
  return Object.fromEntries(stats.map((k, i) => {
    const raw = Math.floor((2 * base[i] + p.ivs[k] + Math.floor(p.evs[k] / 4)) * p.level / 100);
    const mult = n % 5 === Math.floor(n / 5) ? 100 : k === natureStats[Math.floor(n / 5)] ? 110 : k === natureStats[n % 5] ? 90 : 100;
    return [k, k === "hp" ? p.formRef === "alola:shedinja" ? 1 : raw + p.level + 10 : Math.floor((raw + 5) * mult / 100)];
  }));
}
async function createCore(snapshot, refs = null, configuredEconomy = null) {
  const s = clone(snapshot);
  check3(s.schema === "mvc.snapshot/1" && s.baseline === 7 && s.campaign === "UBS/UFM", "Incompatible snapshot");
  const index = (rows2) => {
    const m = /* @__PURE__ */ new Map();
    for (const r of rows2) {
      check3(r.id != null && !m.has(r.id), "Duplicate reference");
      m.set(r.id, r);
    }
    return m;
  };
  const forms = index(s.forms), abilities = index(s.abilities), moves = index(s.moves);
  const reference = refs ? buildReferences(s, clone(refs)) : null;
  const inventory = reference ? inventoryTools(reference.items) : null;
  const formAudit = reference ? auditForms(s) : null;
  const hash2 = await fingerprint(refs ? { snapshot: s, references: refs } : s);
  const boundEconomy = clone(configuredEconomy);
  const economyHash = boundEconomy ? await fingerprint(boundEconomy) : null;
  if (boundEconomy) {
    check3(reference && boundEconomy.schema === "mvc.economy/1" && Array.isArray(boundEconomy.shops), "Invalid economy");
    const shopIds = /* @__PURE__ */ new Set();
    for (const shop of boundEconomy.shops) {
      check3(typeof shop.id === "string" && !shopIds.has(shop.id) && ["money", "bp"].includes(shop.currency) && Array.isArray(shop.offers), "Invalid shop");
      shopIds.add(shop.id);
      const ids = /* @__PURE__ */ new Set();
      for (const o of shop.offers) {
        check3(reference.items.has(o.itemId) && !ids.has(o.itemId) && integer(o.price, 1, 9999999), "Invalid offer");
        ids.add(o.itemId);
      }
    }
    for (const [k, v] of Object.entries(boundEconomy.resale ?? {})) check3(integer(v, 1, 9999999), "Invalid resale");
  }
  const abilityName = (name) => {
    const found = [...abilities.values()].filter((a) => a.name === name && !/^(unresolved|retired):/.test(a.id));
    check3(found.length === 1, "Unresolved ability: " + name);
    return found[0].id;
  };
  function resolve(p) {
    let r = forms.get(p.formRef);
    if (reference) {
      const entry = formAudit.get(p.formRef);
      check3(entry?.eligibility === "validated", "Unsupported form: " + p.formRef + " (" + entry?.eligibility + ")");
      r = { ...r, effective: entry.effective, passives: entry.passives };
    }
    check3(r?.effective && !["Mega", "Totem", "Venerated"].includes(r.group), "Unsupported form: " + p.formRef);
    const e = r.effective;
    check3(e.stats?.length === 6 && e.stats.every((x) => integer(x, 1, 255)), "Invalid base stats");
    check3(p.speciesRef === r.id, "Species reference mismatch");
    const main = [...e.main, e.hidden].filter(Boolean).map(abilityName);
    check3(main.includes(p.mainAbilityId), "Invalid main ability");
    const name = abilities.get(p.mainAbilityId).name;
    const passive = r.byMain ? [r.byMain[name]] : r.passives || [];
    check3(passive.length <= 1 && passive.every(Boolean), "Ambiguous passive");
    check3(p.passiveAbilityId === (passive.length ? abilityName(passive[0]) : null), "Invalid passive");
    return e;
  }
  function maxPP(m) {
    const r = reference ? reference.moves.get(m.moveId) : moves.get(m.moveId);
    check3(r && integer(r.pp, 1, 64) && !r.tags?.includes("z-move"), "Unresolved or non-learnable move PP: " + m.moveId);
    check3(integer(m.ppUps, 0, 3), "Invalid PP Ups");
    check3(m.ppUps === 0 || r.pp > 1, "PP Ups prohibited");
    return Math.floor(r.pp * (5 + m.ppUps) / 5);
  }
  function validatePokemon(p) {
    check3(typeof p.instanceId === "string" && p.instanceId.length > 0, "Invalid instance ID");
    check3(integer(p.level, 1, 100) && integer(p.experience, 0, 164e4), "Invalid level/EXP");
    check3(integer(p.friendship, 0, 255), "Invalid friendship");
    check3(["male", "female", "genderless"].includes(p.gender) && typeof p.shiny === "boolean", "Invalid identity");
    for (const k of stats) {
      check3(integer(p.ivs?.[k], 0, 31), "Invalid IV");
      check3(integer(p.evs?.[k], 0, 252), "Invalid EV");
    }
    check3(stats.reduce((a, k) => a + p.evs[k], 0) <= 510, "EV total exceeds 510");
    const e = resolve(p);
    if (reference) check3(levelFromExperience(reference.growth[p.formRef], p.experience) === p.level, "Level/EXP mismatch");
    check3(p.maxHp === calculateStats(e.stats, p).hp && integer(p.currentHp, 0, p.maxHp), "Invalid HP");
    check3(Array.isArray(p.moves) && p.moves.length <= 4 && new Set(p.moves.map((m) => reference?.moveIdentity.get(m.moveId) ?? m.moveId)).size === p.moves.length, "Invalid moves");
    for (const m of p.moves) check3(integer(m.pp, 0, maxPP(m)), "Invalid PP");
    check3([null, "brn", "par", "slp", "frz", "psn", "tox", "frostbite"].includes(p.status), "Invalid status");
    check3(p.heldItemId === null || reference && reference.items.get(p.heldItemId.replace(/^item:/, ""))?.holdable, "Invalid held item");
    if (reference) {
      check3(reference.items.get(p.ballId?.replace(/^item:/, ""))?.pocket === "pokeballs", "Invalid ball");
      check3(p.status === "slp" ? integer(p.statusCounter, 1, 3) : p.status === "tox" ? integer(p.statusCounter, 0, 15) : p.statusCounter === 0, "Invalid status counter");
      check3(typeof p.acquisition?.method === "string" && p.acquisition.method.trim(), "Invalid acquisition");
    }
    check3(typeof p.nickname === "string" && typeof p.originalTrainer === "string" && typeof p.ballId === "string" && p.acquisition && typeof p.acquisition === "object" && p.flags && typeof p.flags === "object", "Invalid metadata");
    return true;
  }
  function createSave({ trainerName, campaignId = s.campaign } = {}) {
    check3(campaignId === s.campaign, "Unsupported campaign");
    check3(typeof trainerName === "string" && trainerName.trim(), "Trainer required");
    return { schema: "mvc.save/1", mvcVersion: MVC_VERSION, saveId: id(), slotId: id(), campaignId, revision: 0, createdAt: (/* @__PURE__ */ new Date()).toISOString(), updatedAt: (/* @__PURE__ */ new Date()).toISOString(), mechanics: { baseline: 7, snapshotSchema: s.schema, snapshotHash: hash2, ...economyHash ? { economyHash } : {}, versions: clone(s.versions) }, setup: true, trainer: { trainerId: id(), name: trainerName, money: 0, locationId: null, regionId: null }, pokemon: {}, party: [], pc: { boxes: Array.from({ length: 8 }, (_, i) => ({ boxId: id(), name: `Box ${i + 1}`, capacity: 30, slots: Array(30).fill(null) })) }, inventory: { items: {} }, pokedex: { seen: [], obtained: [] }, progression: {} };
  }
  function validateSave(v) {
    const validId = (id2) => typeof id2 === "string" && id2.trim().length > 0 && !["__proto__", "constructor", "prototype"].includes(id2);
    check3(validId(v?.saveId) && validId(v.slotId) && validId(v.trainer?.trainerId), "Invalid save identity");
    check3(v?.schema === "mvc.save/1" && v.campaignId === s.campaign && v.mechanics?.snapshotHash === hash2 && v.mechanics.baseline === 7 && v.mechanics.snapshotSchema === s.schema, "Incompatible save");
    check3((v.mechanics.economyHash ?? null) === economyHash, "Incompatible economy");
    check3(typeof v.saveId === "string" && typeof v.slotId === "string" && integer(v.revision, 0, Number.MAX_SAFE_INTEGER - 1) && typeof v.setup === "boolean", "Invalid save identity");
    check3(typeof v.trainer?.name === "string" && integer(v.trainer.money, 0, Number.MAX_SAFE_INTEGER), "Invalid trainer");
    check3(v.pokemon && typeof v.pokemon === "object" && !Array.isArray(v.pokemon), "Invalid registry");
    check3(Array.isArray(v.party) && v.party.length <= 6 && (v.setup || v.party.length > 0), "Invalid party");
    check3(Array.isArray(v.pc?.boxes) && integer(v.pc.boxes.length, 8, 32), "Invalid boxes");
    const locations = [...v.party];
    const boxes = /* @__PURE__ */ new Set();
    for (const b of v.pc.boxes) {
      check3(typeof b.boxId === "string" && !boxes.has(b.boxId) && typeof b.name === "string" && b.capacity === 30 && b.slots?.length === 30, "Invalid box");
      boxes.add(b.boxId);
      locations.push(...b.slots.filter((x) => x !== null));
    }
    check3(new Set(locations).size === locations.length && locations.length === Object.keys(v.pokemon).length, "Duplicate or orphan Pok\xE9mon");
    for (const k of locations) {
      check3(typeof k === "string" && Object.hasOwn(v.pokemon, k) && v.pokemon[k].instanceId === k, "Invalid ownership");
      validatePokemon(v.pokemon[k]);
    }
    if (inventory) inventory.validate(v);
    else check3(v.inventory?.items && Object.keys(v.inventory.items).length === 0, "Inventory registry deferred");
    check3(v.pokedex && v.progression, "Missing campaign data");
    return true;
  }
  function createPokemon(input) {
    const p = { ...clone(input), instanceId: id(), heldItemId: null };
    const e = resolve(p);
    p.maxHp = calculateStats(e.stats, p).hp;
    p.currentHp = p.maxHp;
    p.status = null;
    if (reference) p.statusCounter = 0;
    validatePokemon(p);
    return p;
  }
  function openSession(initial, { development = false, pcAccess = false, battleActive = false, shopAccess = null, economy = null, inventoryEnabled = false, authorizedEvents = [] } = {}) {
    validateSave(initial);
    shopAccess = clone(shopAccess);
    if (boundEconomy) {
      check3(economy === null, "Economy override prohibited");
      economy = clone(boundEconomy);
    } else economy = clone(economy);
    authorizedEvents = clone(authorizedEvents);
    let state = clone(initial), releaseToken = null;
    return Object.freeze({ read: () => clone(state), inspect(instanceId) {
      check3(Object.hasOwn(state.pokemon, instanceId), "Unknown Pok\xE9mon");
      return clone(state.pokemon[instanceId]);
    }, prepareRelease(instanceId) {
      check3(!battleActive && Object.hasOwn(state.pokemon, instanceId), "Release unavailable");
      releaseToken = { token: id(), instanceId, revision: state.revision };
      return clone(releaseToken);
    }, cancelRelease() {
      releaseToken = null;
    }, execute(command) {
      check3(!battleActive, "Battle active");
      check3(command.saveId === state.saveId && command.expectedRevision === state.revision, "Stale or wrong save");
      const draft = clone(state);
      switch (command.type) {
        case "dev.createPokemon": {
          check3(development, "Development authorization required");
          check3(draft.party.length < 6, "Party full");
          const p = createPokemon(command.pokemon);
          draft.pokemon[p.instanceId] = p;
          draft.party.push(p.instanceId);
          break;
        }
        case "setup.finish":
          check3(draft.setup && draft.party.length > 0, "Cannot finish setup");
          draft.setup = false;
          break;
        default:
          if (!(inventoryEnabled && inventory?.operation(draft, command, { development, shopAccess, economy, authorizedEvents }))) partyOperation(draft, command, { development, pcAccess, releaseToken, createPokemon, returnHeld: inventoryEnabled ? inventory?.returnHeld : null });
      }
      draft.mvcVersion = MVC_VERSION;
      draft.revision++;
      draft.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      validateSave(draft);
      state = draft;
      releaseToken = null;
      return clone(state);
    } });
  }
  return Object.freeze({ createSave, validateSave, validatePokemon, openSession, calculateStats, snapshotHash: hash2, economyHash, experienceForLevel, levelFromExperience, getReferenceAudit: () => clone(reference ? { missingPP: reference.missingPP, abilitySlots: [...formAudit.values()], forms: s.forms.map((f) => ({ id: f.id, group: f.group ?? "ordinary", status: f.status ?? "ordinary", growth: reference.growth[f.id], stone: f.stone ?? null })) } : null), getGrowthCurve: (id2) => reference?.growth[id2], getMove: (id2) => clone(reference?.moves.get(id2)), getItem: (id2) => clone(reference?.items.get(id2)) });
}

// src/projection.mjs
var BUILD = MVC_VERSION;
var STAT_KEYS = ["hp", "atk", "def", "spa", "spd", "spe"];
var clone2 = (v) => structuredClone(v);
var equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var need = (v, m) => {
  if (!v) throw Error(m);
};
var integer2 = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
var own = (o, k) => typeof k === "string" && o && Object.hasOwn(o, k);
var idOK = (id2) => typeof id2 === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id2);
async function verifyManifest(m) {
  const { digest, ...body } = m;
  need(m.schema === "mvc.battle.capabilities/1" && m.baseline === 7 && m.engine === "@pkmn/sim@0.11.3", "Unsupported capability manifest");
  need(await fingerprint(body) === digest, "Capability manifest fingerprint mismatch");
}
async function projectSave(save, manifest, expectedFingerprint) {
  need(save?.schema === "mvc.save/1" && save.campaignId === "UBS/UFM" && save.setup === false && save.mechanics?.baseline === 7 && save.mechanics.snapshotSchema === "mvc.snapshot/1", "Incompatible test save");
  need(save.mechanics.snapshotHash === manifest.snapshotHash && save.mechanics.economyHash === manifest.economyHash, "Incompatible test save mechanical binding");
  need(idOK(save.saveId) && integer2(save.revision, 0, Number.MAX_SAFE_INTEGER), "Invalid source identity");
  const actualFingerprint = await fingerprint(save);
  need(actualFingerprint === expectedFingerprint, "Test save fingerprint mismatch");
  need(Array.isArray(save.party) && save.party.length >= 1 && save.party.length <= manifest.maxParty && new Set(save.party).size === save.party.length, "Invalid party IDs");
  const roster = save.party.map((instanceId) => {
    const p = own(save.pokemon, instanceId) ? save.pokemon[instanceId] : null;
    const fail = (test, msg) => need(test, instanceId + ": " + msg);
    fail(idOK(instanceId) && p?.instanceId === instanceId, "Missing or invalid instance identity");
    const f = own(manifest.forms, p.formRef) ? manifest.forms[p.formRef] : null;
    fail(f && p.speciesRef === p.formRef, "Unsupported form " + p.formRef);
    fail(p.mainAbilityId === f.mainAbilityId, "Unsupported main ability " + p.mainAbilityId);
    fail(p.passiveAbilityId === null && f.passiveAbilityId === null, "Unsupported passive " + p.passiveAbilityId);
    fail(p.heldItemId === null, "Unsupported held item " + p.heldItemId);
    fail(manifest.allowedStatuses.includes(p.status) && p.statusCounter === 0, "Unsupported status/counter " + p.status);
    fail(!(p.status === "brn" && f.types.includes("Fire")), "Unsupported preexisting burn on Fire type");
    fail(integer2(p.level, 1, 100) && integer2(p.friendship, 0, 255) && ["male", "female", "genderless"].includes(p.gender) && typeof p.shiny === "boolean", "Invalid combat metadata");
    fail(STAT_KEYS.every((k) => integer2(p.ivs?.[k], 0, 31) && integer2(p.evs?.[k], 0, 252)) && STAT_KEYS.reduce((n, k) => n + p.evs[k], 0) <= 510, "Invalid IV/EV");
    const stats2 = calculateStats(f.base, p);
    fail(p.maxHp === stats2.hp && integer2(p.currentHp, 1, stats2.hp), "Invalid HP or initially fainted (not yet supported)");
    fail(Array.isArray(p.moves) && p.moves.length >= 1 && p.moves.length <= 4 && new Set(p.moves.map((x) => x.moveId)).size === p.moves.length, "Invalid move slots");
    const slots = p.moves.map((x) => {
      const m = own(manifest.moves, x.moveId) ? manifest.moves[x.moveId] : null;
      fail(m && f.allowedMoves.includes(x.moveId), "Unsupported move " + x.moveId);
      fail(integer2(x.ppUps, 0, 3), "Invalid PP Ups");
      const maxpp = Math.floor(m.pp * (5 + x.ppUps) / 5);
      fail(integer2(x.pp, 0, maxpp), "Invalid PP " + x.moveId);
      return { ref: x.moveId, engineId: m.engineId, name: m.name, basePP: m.pp, pp: x.pp, maxpp, ppUps: x.ppUps };
    });
    fail(slots.some((m) => m.pp > 0), "No usable move; Struggle not supported at start");
    return { instanceId, formRef: f.id, speciesRef: p.speciesRef, species: f.name, engineId: f.engineId, mainAbilityId: f.mainAbilityId, ability: f.abilityName, engineAbility: f.engineAbility, passiveAbilityId: null, heldItemId: null, level: p.level, nature: p.natureId, ivs: clone2(p.ivs), evs: clone2(p.evs), gender: p.gender, shiny: p.shiny, friendship: p.friendship, base: clone2(f.base), types: clone2(f.types), stats: stats2, hp: p.currentHp, status: p.status, slots };
  });
  return { source: { saveId: save.saveId, revision: save.revision, fingerprint: actualFingerprint, snapshotHash: manifest.snapshotHash, economyHash: manifest.economyHash }, roster };
}

// src/capabilities.json
var capabilities_default = {
  schema: "mvc.battle.capabilities/1",
  baseline: 7,
  engine: "@pkmn/sim@0.11.3",
  snapshotHash: "490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc",
  economyHash: "072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d",
  forms: {
    "alola:litten": {
      id: "alola:litten",
      engineId: "litten",
      name: "Litten",
      base: [
        45,
        65,
        40,
        60,
        40,
        70
      ],
      types: [
        "Fire"
      ],
      mainAbilityId: "pokemon:66",
      engineAbility: "blaze",
      abilityName: "Blaze",
      abilityDefinition: "Fire moves deal \xD71.5 damage at or below one-third HP.",
      passiveAbilityId: null,
      allowedMoves: [
        "pokemon:10",
        "pokemon:52",
        "pokemon:182"
      ]
    },
    "alola:popplio": {
      id: "alola:popplio",
      engineId: "popplio",
      name: "Popplio",
      base: [
        50,
        54,
        54,
        66,
        56,
        40
      ],
      types: [
        "Water"
      ],
      mainAbilityId: "pokemon:67",
      engineAbility: "torrent",
      abilityName: "Torrent",
      abilityDefinition: "Water moves deal \xD71.5 damage at or below one-third HP.",
      passiveAbilityId: null,
      allowedMoves: [
        "pokemon:55",
        "pokemon:182"
      ]
    }
  },
  moves: {
    "pokemon:10": {
      id: "pokemon:10",
      engineId: "scratch",
      name: "Scratch",
      pp: 35,
      type: "Normal",
      category: "Physical",
      basePower: 40,
      accuracy: 100,
      priority: 0,
      target: "normal",
      source: "frozen canonical PP + approved baseline classification; pinned Gen VII simulator"
    },
    "pokemon:52": {
      id: "pokemon:52",
      engineId: "ember",
      name: "Ember",
      pp: 25,
      type: "Fire",
      category: "Special",
      basePower: 40,
      accuracy: 100,
      priority: 0,
      target: "normal",
      source: "frozen canonical PP + approved baseline classification; pinned Gen VII simulator"
    },
    "pokemon:55": {
      id: "pokemon:55",
      engineId: "watergun",
      name: "Water Gun",
      pp: 25,
      type: "Water",
      category: "Special",
      basePower: 40,
      accuracy: 100,
      priority: 0,
      target: "normal",
      source: "frozen canonical PP + approved baseline classification; pinned Gen VII simulator"
    },
    "pokemon:182": {
      id: "pokemon:182",
      engineId: "protect",
      name: "Protect",
      pp: 10,
      type: "Normal",
      category: "Status",
      basePower: 0,
      accuracy: true,
      priority: 4,
      target: "self",
      source: "frozen canonical PP + approved baseline classification; pinned Gen VII simulator"
    }
  },
  allowedStatuses: [
    null,
    "brn"
  ],
  heldItems: [],
  maxParty: 6,
  scope: "isolated ordinary Gen VII singles test; no learnset authorization",
  digest: "fa4939039b01edba8a2105f58268f5205b44cf87800f1c8c8951315950e4e2c0"
};

// src/session-fixture.json
var session_fixture_default = {
  schema: "mvc.battle.fixture/1",
  id: "c-guided-singles",
  seed: [
    1,
    2,
    3,
    4
  ],
  player: {
    schema: "mvc.save/1",
    mvcVersion: "0.3.0",
    saveId: "985dc534-7cf2-4a28-9b61-156da6c9dba1",
    slotId: "84820e67-6aa3-41ff-abc9-961cef7b64ac",
    campaignId: "UBS/UFM",
    revision: 0,
    createdAt: "2026-12-26T16:18:36.861Z",
    updatedAt: "2026-12-26T16:18:36.862Z",
    mechanics: {
      baseline: 7,
      snapshotSchema: "mvc.snapshot/1",
      snapshotHash: "490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc",
      economyHash: "072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d",
      versions: {
        alola: "Alola 0.6 RC1",
        abilities: "0.6.1",
        moves: "0.7.8"
      }
    },
    setup: false,
    trainer: {
      trainerId: "9c04e5b7-e25b-4405-ae95-f67478188b5d",
      name: "Isolated player",
      money: 0,
      locationId: null,
      regionId: null
    },
    pokemon: {
      "c-player-1": {
        instanceId: "c-player-1",
        speciesRef: "alola:litten",
        formRef: "alola:litten",
        nickname: "",
        level: 50,
        experience: 117360,
        gender: "male",
        shiny: false,
        natureId: "Hardy",
        ivs: {
          hp: 31,
          atk: 31,
          def: 31,
          spa: 31,
          spd: 31,
          spe: 31
        },
        evs: {
          hp: 0,
          atk: 0,
          def: 0,
          spa: 0,
          spd: 0,
          spe: 0
        },
        friendship: 70,
        mainAbilityId: "pokemon:66",
        passiveAbilityId: null,
        moves: [
          {
            moveId: "pokemon:10",
            pp: 28,
            ppUps: 0
          },
          {
            moveId: "pokemon:182",
            pp: 0,
            ppUps: 0
          }
        ],
        originalTrainer: "Isolated lab",
        ballId: "item:poke-ball",
        acquisition: {
          method: "development"
        },
        flags: {},
        heldItemId: null,
        status: null,
        statusCounter: 0,
        maxHp: 120,
        currentHp: 1
      },
      "c-player-2": {
        instanceId: "c-player-2",
        speciesRef: "alola:litten",
        formRef: "alola:litten",
        nickname: "",
        level: 50,
        experience: 117360,
        gender: "male",
        shiny: false,
        natureId: "Hardy",
        ivs: {
          hp: 31,
          atk: 31,
          def: 31,
          spa: 31,
          spd: 31,
          spe: 31
        },
        evs: {
          hp: 0,
          atk: 0,
          def: 0,
          spa: 0,
          spd: 0,
          spe: 0
        },
        friendship: 70,
        mainAbilityId: "pokemon:66",
        passiveAbilityId: null,
        moves: [
          {
            moveId: "pokemon:10",
            pp: 28,
            ppUps: 0
          },
          {
            moveId: "pokemon:52",
            pp: 25,
            ppUps: 0
          },
          {
            moveId: "pokemon:182",
            pp: 10,
            ppUps: 0
          }
        ],
        originalTrainer: "Isolated lab",
        ballId: "item:poke-ball",
        acquisition: {
          method: "development"
        },
        flags: {},
        heldItemId: null,
        status: null,
        statusCounter: 0,
        maxHp: 120,
        currentHp: 120
      }
    },
    party: [
      "c-player-1",
      "c-player-2"
    ],
    pc: {
      boxes: [
        {
          boxId: "8d10f9f8-9b1d-416c-aa55-9bf85e105cb6",
          name: "Box 1",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "c62fdf0e-3813-44bc-afd8-31835431bc64",
          name: "Box 2",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "801c8775-ee1c-4dc4-8bd4-e26e5f75795b",
          name: "Box 3",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "6ad4e776-d91c-4318-8747-f8d5ca3b1d93",
          name: "Box 4",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "bd7a96d4-5fb1-4376-8434-a01e08cc4387",
          name: "Box 5",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "17075e25-eba5-438e-8961-f5bbb903512a",
          name: "Box 6",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "d7c8f06f-8d5a-48dc-bccc-1e42da023001",
          name: "Box 7",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "1aefe83d-469f-4dee-8f13-7eb1e5014b16",
          name: "Box 8",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        }
      ]
    },
    inventory: {
      items: {}
    },
    pokedex: {
      seen: [],
      obtained: []
    },
    progression: {}
  },
  opponent: {
    schema: "mvc.save/1",
    mvcVersion: "0.3.0",
    saveId: "d7ce9b78-7b22-44ef-9f20-e777308d47eb",
    slotId: "d83d1495-1c11-43a3-b42e-42f6de0fa277",
    campaignId: "UBS/UFM",
    revision: 0,
    createdAt: "2026-12-26T16:18:36.863Z",
    updatedAt: "2026-12-26T16:18:36.863Z",
    mechanics: {
      baseline: 7,
      snapshotSchema: "mvc.snapshot/1",
      snapshotHash: "490c1c1e37f8fc386c48594e719ec68ca1e777b867efa9a29c5a6bc185bdaabc",
      economyHash: "072ac2af179bf534a3adb7d5dabebc9a83289b7e64c1f99827e1556a384a7c0d",
      versions: {
        alola: "Alola 0.6 RC1",
        abilities: "0.6.1",
        moves: "0.7.8"
      }
    },
    setup: false,
    trainer: {
      trainerId: "2e9f65d9-c870-40a8-84b8-350bde21891d",
      name: "Isolated opponent",
      money: 0,
      locationId: null,
      regionId: null
    },
    pokemon: {
      "c-opponent-1": {
        instanceId: "c-opponent-1",
        speciesRef: "alola:popplio",
        formRef: "alola:popplio",
        nickname: "",
        level: 50,
        experience: 117360,
        gender: "male",
        shiny: false,
        natureId: "Hardy",
        ivs: {
          hp: 31,
          atk: 31,
          def: 31,
          spa: 31,
          spd: 31,
          spe: 31
        },
        evs: {
          hp: 0,
          atk: 0,
          def: 0,
          spa: 0,
          spd: 0,
          spe: 0
        },
        friendship: 70,
        mainAbilityId: "pokemon:67",
        passiveAbilityId: null,
        moves: [
          {
            moveId: "pokemon:55",
            pp: 36,
            ppUps: 3
          }
        ],
        originalTrainer: "Isolated lab",
        ballId: "item:poke-ball",
        acquisition: {
          method: "development"
        },
        flags: {},
        heldItemId: null,
        status: "brn",
        statusCounter: 0,
        maxHp: 125,
        currentHp: 65
      }
    },
    party: [
      "c-opponent-1"
    ],
    pc: {
      boxes: [
        {
          boxId: "0bc3a267-a6b3-4e9c-b81f-7bdd08bf67eb",
          name: "Box 1",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "1e88bd93-15ac-4eb3-b2f5-0b1770a6557c",
          name: "Box 2",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "e8975437-a923-426d-a30f-a9d8f95360e8",
          name: "Box 3",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "5015a13d-c503-4528-af12-1a2174bd1c06",
          name: "Box 4",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "2af96e4e-1b52-42fd-95e1-2bc706f55f92",
          name: "Box 5",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "9a28faaa-1619-492c-9465-aa5350737b9f",
          name: "Box 6",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "fac3251a-cacf-4d06-abb9-f706b4bf7405",
          name: "Box 7",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        },
        {
          boxId: "5ee50b09-45dc-4511-a253-0540ae9b9532",
          name: "Box 8",
          capacity: 30,
          slots: [
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null
          ]
        }
      ]
    },
    inventory: {
      items: {}
    },
    pokedex: {
      seen: [],
      obtained: []
    },
    progression: {}
  },
  sourceFingerprint: "f26905da1d122272b22a73d0c24855a97e9d7eb8a4068ee14e328514395b1055",
  opponentFingerprint: "2f6e10aa48e0a9d1587abdfacd401151dd238127efd4213c29027f0f37eb16b7",
  opponentPolicy: {
    type: "fixed-move",
    moveId: "pokemon:55",
    leadId: "c-opponent-1"
  },
  manifestDigest: "fa4939039b01edba8a2105f58268f5205b44cf87800f1c8c8951315950e4e2c0"
};

// src/battle-policy.mjs
var same = async (a, b) => await fingerprint(a) === await fingerprint(b);
var integer3 = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
var isId = (x) => typeof x === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(x);
function battlePolicy(workerSha) {
  need(typeof workerSha === "string" && /^[a-f0-9]{64}$/.test(workerSha), "Pinned Worker digest required");
  return Object.freeze({
    async prepare(save, bound, battleId) {
      await verifyManifest(capabilities_default);
      bound.validateSave(save);
      need(bound.snapshotHash === capabilities_default.snapshotHash && bound.economyHash === capabilities_default.economyHash && await same(save.mechanics.versions, session_fixture_default.player.mechanics.versions), "Unsupported battle mechanical pack versions/binding");
      need(isId(battleId), "Invalid battle ID");
      const player = await projectSave(save, capabilities_default, await fingerprint(save));
      const opponent = await projectSave(session_fixture_default.opponent, capabilities_default, session_fixture_default.opponentFingerprint);
      need(new Set([...player.roster, ...opponent.roster].map((p) => p.instanceId)).size === player.roster.length + opponent.roster.length, "Cross-side duplicate instance");
      const binding = { ...player.source, opponentFingerprint: opponent.source.fingerprint, capabilityDigest: capabilities_default.digest, engine: capabilities_default.engine, build: BUILD, baseline: 7 };
      const lease = { schema: "mvc.battle.lease/1", battleId, saveId: save.saveId, binding, rosterHash: await fingerprint(player), startedAt: (/* @__PURE__ */ new Date()).toISOString(), sequence: 0, journal: [], phase: "acquired", terminal: null };
      lease.runtime = { workerSha, seed: clone2(session_fixture_default.seed), fixtureHash: await fingerprint({ id: session_fixture_default.id, seed: session_fixture_default.seed, opponentFingerprint: session_fixture_default.opponentFingerprint, opponentPolicy: session_fixture_default.opponentPolicy, manifestDigest: capabilities_default.digest }) };
      return { lease, player, opponent };
    },
    async checkView(local, view, command) {
      const { lease, player, opponent, view: previous } = local;
      need(view?.schema === "mvc.battle.view/1" && view.build === BUILD && view.battleId === lease.battleId && await same(view.binding, lease.binding), "View binding mismatch");
      need(typeof view.engineStateHash === "string" && /^[a-f0-9]{64}$/.test(view.engineStateHash), "Missing serialized simulator state digest");
      need(view.sequence === lease.sequence + 1 && integer3(view.sequence, 1, 101) && ["awaiting-choice", "terminal"].includes(view.phase) && integer3(view.state?.turn, 0, 100), "Invalid view progression");
      need(Array.isArray(view.actions) && view.actions.length === view.sequence - 1 && Array.isArray(view.events) && view.events.length === view.sequence - 1, "Invalid action/event count");
      if (!previous) {
        need(command == null && view.sequence === 1 && view.request?.kind === "lead" && view.state.turn === 0 && view.phase === "awaiting-choice", "Invalid initial request");
      } else {
        need(previous.phase === "awaiting-choice" && command?.battleId === lease.battleId && command.sequence === previous.sequence && command.requestId === previous.request?.id && isId(command.actionId), "Invalid submitted action");
        const choice = previous.request.choices.find((c) => c.id === command.choiceId), a = view.actions.at(-1);
        need(choice && a?.actionId === command.actionId && a.sequence === command.sequence && a.requestId === command.requestId && a.choiceId === command.choiceId && a.kind === choice.kind && a.instanceId === choice.instanceId && a.moveId === (choice.moveId ?? null), "Acknowledgement differs from authorized choice");
        need(!previous.actions.some((x) => x.actionId === a.actionId) && await same(view.actions.slice(0, -1), previous.actions) && await same(view.events.slice(0, -1), previous.events), "Rewritten battle history");
        need(view.events.at(-1)?.sequence === view.sequence && view.events.at(-1)?.turn === view.state.turn && view.state.turn >= previous.state.turn && view.state.turn <= previous.state.turn + 1, "Invalid turn progression");
      }
      for (const [side, roster] of [["player", player.roster], ["opponent", opponent.roster]]) {
        const rows2 = view.state[side];
        need(Array.isArray(rows2) && rows2.length === roster.length, "Missing roster entries");
        for (const [i, p] of rows2.entries()) {
          const r = roster[i], old = previous?.state[side][i];
          need(p.instanceId === r.instanceId && p.species === r.species && p.formRef === r.formRef && p.mainAbilityId === r.mainAbilityId && p.passiveAbilityId === null && p.heldItemId === null && await same(p.stats, r.stats) && p.maxHp === r.stats.hp, "Changed combat identity or mechanics");
          need(typeof p.active === "boolean" && typeof p.fainted === "boolean" && integer3(p.hp, 0, p.maxHp) && p.fainted === (p.hp === 0) && [null, "brn", "fnt"].includes(p.status) && (p.status !== "fnt" || p.fainted), "Invalid HP/status");
          need(!old || p.hp <= old.hp, "HP increased in no-healing fixture");
          need(Array.isArray(p.moves) && p.moves.length === r.slots.length, "Changed move count");
          for (const [j, m] of p.moves.entries()) {
            const src = r.slots[j];
            need(m.moveId === src.ref && m.name === src.name && m.ppUps === src.ppUps && m.maxpp === src.maxpp && integer3(m.pp, 0, old ? old.moves[j].pp : src.pp), "Invalid move/PP state");
          }
          if (!previous) need(!p.active && !p.fainted && p.hp === r.hp && p.status === r.status && p.moves.every((m, j) => m.pp === r.slots[j].pp), "Initial engine state differs from committed roster");
        }
      }
      if (view.phase === "terminal") {
        const r = view.result;
        need(view.request === null && r?.schema === "mvc.battle.result/1" && r.battleId === lease.battleId && r.resultId === lease.battleId + "-result-" + view.sequence && r.terminalSequence === view.sequence && r.committed === false && r.turn === view.state.turn && ["player", "opponent", "tie"].includes(r.outcome) && await same(r.binding, lease.binding) && await same(r.player, view.state.player) && await same(r.opponent, view.state.opponent), "Invalid terminal result");
        const pAlive = r.player.some((x) => !x.fainted), oAlive = r.opponent.some((x) => !x.fainted);
        need(r.outcome === (pAlive && !oAlive ? "player" : oAlive && !pAlive ? "opponent" : !pAlive && !oAlive ? "tie" : null), "Outcome inconsistent with fainted roster");
      } else {
        need(view.result === null && view.request?.seq === view.sequence && view.request.id === lease.battleId + "-request-" + view.sequence && ["lead", "turn", "forced-switch"].includes(view.request.kind) && Array.isArray(view.request.choices) && view.request.choices.length > 0, "Invalid choice request");
      }
      const next = clone2(lease);
      next.sequence = view.sequence;
      next.phase = view.phase;
      next.viewHash = await fingerprint(view);
      if (!command) next.initialViewHash = next.viewHash;
      delete next.pending;
      if (command) next.journal.push({ sequence: command.sequence, actionId: command.actionId, requestId: command.requestId, choiceId: command.choiceId, viewHash: next.viewHash });
      if (view.phase === "terminal") next.terminal = { resultId: view.result.resultId, resultHash: await fingerprint(view.result), outcome: view.result.outcome, turn: view.result.turn };
      return next;
    },
    async authorize(local, command) {
      const { lease, view } = local;
      need(!lease.pending && view?.phase === "awaiting-choice" && await fingerprint(view) === lease.viewHash, "No current acknowledged request");
      need(command && Object.keys(command).sort().join(",") === "actionId,battleId,choiceId,requestId,sequence" && command.battleId === lease.battleId && command.sequence === lease.sequence && command.requestId === view.request.id && isId(command.actionId) && !view.actions.some((x) => x.actionId === command.actionId) && view.request.choices.some((c) => c.id === command.choiceId), "Unauthorized, stale or unavailable choice");
      return { ...clone2(lease), pending: clone2(command) };
    },
    async seed(core) {
      const s = clone2(session_fixture_default.player);
      const base = core.createSave({ trainerName: "E disposable trainer" });
      s.saveId = base.saveId;
      s.slotId = base.slotId;
      s.mvcVersion = BUILD;
      s.trainer.trainerId = base.trainer.trainerId;
      s.trainer.name = base.trainer.name;
      s.pc = base.pc;
      s.createdAt = s.updatedAt = base.createdAt;
      const party = s.party.map((id2) => ({ ...s.pokemon[id2], instanceId: crypto.randomUUID(), originalTrainer: s.trainer.name }));
      const pc = { ...clone2(party[1]), instanceId: crypto.randomUUID(), nickname: "Reserve sentinel" };
      s.party = party.map((p) => p.instanceId);
      s.pokemon = Object.fromEntries([...party, pc].map((p) => [p.instanceId, p]));
      s.pc.boxes[0].slots[0] = pc.instanceId;
      s.trainer.money = 4321;
      s.inventory.items.potion = 5;
      s.progression = { disposableBattleTest: true };
      core.validateSave(s);
      return s;
    },
    async apply(source, bound, local, receipt) {
      const { lease, view } = local;
      need(lease.phase === "terminal" && view?.phase === "terminal" && await fingerprint(view) === lease.viewHash && await fingerprint(view.result) === lease.terminal.resultHash, "No verified live terminal result");
      need(source.saveId === lease.saveId && source.revision === lease.binding.revision && await fingerprint(source) === lease.binding.fingerprint, "Source save changed under battle lease");
      bound.validateSave(source);
      const next = clone2(source);
      for (const row of view.result.player) {
        const p = next.pokemon[row.instanceId];
        need(p && next.party.includes(row.instanceId), "Wrong result instance");
        need(!row.fainted || row.status === null || row.status === "fnt", "Unsupported fainted major status; no commit");
        need(row.fainted || [null, "brn"].includes(row.status), "Unsupported living status");
        p.currentHp = row.hp;
        p.status = row.fainted ? null : row.status;
        p.statusCounter = 0;
        for (let i = 0; i < row.moves.length; i++) p.moves[i].pp = row.moves[i].pp;
      }
      next.revision++;
      next.updatedAt = receipt.committedAt;
      next.mvcVersion = BUILD;
      bound.validateSave(next);
      return next;
    }
  });
}

// src/transport.mjs
var errorText = (e) => String(e?.message ?? e);
async function openTransport(report, signal) {
  const d = report.loader;
  let url;
  try {
    url = new URL("./battle-worker.js", import.meta.url);
  } catch (e) {
    throw Error("Cannot resolve local worker URL: " + errorText(e));
  }
  d.assetPath = url.pathname;
  d.assetScheme = url.protocol;
  if (typeof Worker !== "function") throw Error("Browser Worker API unavailable");
  const res = await fetch(url, { signal, cache: "no-cache" });
  d.httpStatus = res.status;
  d.contentType = res.headers.get("content-type");
  if (!res.ok) throw Error("Local battle-worker.js unavailable (HTTP " + res.status + ")");
  const bytes = await res.arrayBuffer();
  d.bytes = bytes.byteLength;
  d.expectedBytes = 6612114;
  if (bytes.byteLength !== 6612114) throw Error("Worker size mismatch; reinstall all RC1 files");
  if (globalThis.crypto?.subtle) {
    const hash2 = await crypto.subtle.digest("SHA-256", bytes);
    d.sha256 = Array.from(new Uint8Array(hash2), (b) => b.toString(16).padStart(2, "0")).join("");
    d.integrity = d.sha256 === "86d2c31091208b46fa0837e940c212f3aee3cc3d5541f4fe6833996666ab0366" ? "verified" : "mismatch";
    if (d.integrity !== "verified") throw Error("Worker SHA-256 mismatch; reinstall all RC1 files");
  } else d.integrity = "SHA-256 unavailable; direct local worker only";
  let w = null, blobURL = null, stopped = false, pending = null, rpcId = 0;
  function dispose() {
    if (stopped) return;
    stopped = true;
    if (w) w.terminate();
    if (blobURL) URL.revokeObjectURL(blobURL);
    if (pending) {
      const p = pending;
      pending = null;
      clearTimeout(p.timer);
      p.reject(Error("Worker closed; no result committed"));
    }
    signal.removeEventListener("abort", dispose);
  }
  const startup = (u) => new Promise((resolve, reject) => {
    let timer, done = false;
    const finish2 = (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      if (e) {
        w?.terminate();
        w = null;
        reject(e);
      } else resolve();
    };
    const abort = () => finish2(Error("Worker startup cancelled"));
    try {
      if (signal.aborted) throw Error("Cancelled");
      w = new Worker(u, { name: "mvc-battle-session" });
      timer = setTimeout(() => finish2(Error("Worker startup timed out")), 15e3);
      signal.addEventListener("abort", abort, { once: true });
      w.onerror = (e) => {
        e.preventDefault?.();
        finish2(Error("Worker startup error: " + (e.message || "host could not start script")));
      };
      w.onmessage = ({ data }) => data?.schema === "mvc.battle.ready/1" && data.build === BUILD ? finish2() : finish2(Error("Worker build/handshake mismatch"));
      w.onmessageerror = () => finish2(Error("Worker handshake decode failed"));
    } catch (e) {
      finish2(e);
    }
  });
  try {
    try {
      d.transport = "direct";
      await startup(url.href);
    } catch (e) {
      d.directStartupError = errorText(e);
      if (signal.aborted || d.integrity !== "verified") throw e;
      blobURL = URL.createObjectURL(new Blob([bytes], { type: "text/javascript" }));
      d.transport = "blob";
      await startup(blobURL);
    }
    if (signal.aborted) throw Error("Cancelled");
    signal.addEventListener("abort", dispose, { once: true });
    w.onmessage = ({ data }) => {
      const p = pending;
      if (!p || data?.schema !== "mvc.battle.response/1" || data.rpcId !== p.id || typeof data.ok !== "boolean") {
        dispose();
        return;
      }
      pending = null;
      clearTimeout(p.timer);
      p.resolve(data);
    };
    w.onerror = (e) => {
      e.preventDefault?.();
      dispose();
    };
    w.onmessageerror = dispose;
    return Object.freeze({ dispose, call(op, fields = {}) {
      if (stopped || signal.aborted || pending) return Promise.reject(Error("Worker unavailable or busy"));
      return new Promise((resolve, reject) => {
        const id2 = ++rpcId;
        pending = { id: id2, resolve, reject, timer: setTimeout(() => dispose(), 45e3) };
        try {
          w.postMessage({ schema: "mvc.battle.command/1", rpcId: id2, op, ...fields });
        } catch (e) {
          dispose();
        }
      });
    } });
  } catch (e) {
    dispose();
    throw e;
  }
}

// src/campaign-lab.mjs
var gameplay = (save) => {
  const { revision, updatedAt, mvcVersion, saveId, slotId, createdAt, ...rest } = save;
  return rest;
};
var sameGameplay = async (a, b) => await fingerprint(gameplay(a)) === await fingerprint(gameplay(b));
function campaignLab(repo, storage) {
  async function inspect() {
    const status = await repo.battleStatus(), b = status.sandbox;
    if (!b) return { status, main: null, branch: null };
    const main = status.slots.find((s) => s.id === b.primaryId), branch = status.slots.find((s) => s.id === b.branchId);
    const save = await repo.read(b.primaryId), other = await repo.read(b.branchId);
    const receipt = status.receipts.find((r) => r.saveId === main.id) ?? null;
    const backup = main.backups ? await repo.readBackup(main.id, 0) : null;
    return { status, main, branch, save, other, receipt, backup, chat: await repo.selected(b.chat) };
  }
  async function probeLock(info) {
    const { save, status } = info, id2 = save.saveId;
    need(status.lease?.saveId === id2, "No test lease to probe");
    const before = await storage.read(), checks = [];
    const blocked = async (name, fn) => {
      let error2;
      try {
        await fn();
      } catch (e) {
        error2 = e;
      }
      need(error2?.message === "Save locked by active battle", name + " was not rejected by repository lease");
      checks.push(name);
    };
    await blocked("gameplay write", () => repo.execute(id2, { type: "party.reorder", saveId: id2, expectedRevision: save.revision, order: [...save.party].reverse() }));
    await blocked("branch", () => repo.branch(id2, "Blocked branch"));
    await blocked("recovery", () => repo.recover(id2, 0, save.revision));
    await blocked("deletion", () => repo.remove(id2, save.revision, id2));
    await blocked("migration preview", () => repo.previewMigration(id2, null));
    need(await storage.read() === before, "Rejected operation altered repository");
    return checks;
  }
  async function verifyCommit(info) {
    const { save, other, receipt, backup, status, chat } = info, b = status.sandbox;
    need(receipt && backup && !status.lease && receipt.committedRevision === save.revision && await fingerprint(save) === receipt.committedHash, "Commit receipt not confirmed");
    need(await fingerprint(backup) === receipt.sourceHash && receipt.sourceHash === b.sourceHash && backup.revision === 0 && save.revision === 1, "Original backup not preserved");
    need(chat === save.saveId && await fingerprint(other) === b.branchHash, "Test timeline or synthetic chat association changed");
    const expected = clone2(backup);
    for (const id2 of expected.party) {
      const p = expected.pokemon[id2], n = save.pokemon[id2];
      p.currentHp = n.currentHp;
      p.status = n.status;
      p.statusCounter = n.statusCounter;
      for (let i = 0; i < p.moves.length; i++) p.moves[i].pp = n.moves[i].pp;
    }
    need(save.saveId === backup.saveId && save.slotId === backup.slotId && save.createdAt === backup.createdAt && await sameGameplay(expected, save), "Unrelated gameplay changed");
    return { sourceRevision: 0, committedRevision: 1, sourceHash: b.sourceHash, committedHash: receipt.committedHash, backupPreserved: true, independentTimelinePreserved: true, chatAssociationPreserved: true, unrelatedGameplayPreserved: true, otherCampaignSlotsAndChatsUnchanged: status.unrelatedUnchanged, party: save.party.map((id2) => ({ instanceId: id2, hp: save.pokemon[id2].currentHp, status: save.pokemon[id2].status, pp: save.pokemon[id2].moves.map((m) => m.pp) })) };
  }
  async function verifyRecovered(info) {
    const { save, other, receipt, status, chat } = info, b = status.sandbox;
    need(receipt && !status.lease && save.revision === 2 && await sameGameplay(save, other) && await fingerprint(other) === b.branchHash && chat === save.saveId && await fingerprint(info.backup) === receipt.committedHash, "Recovery did not restore original gameplay and keep committed backup");
    return { revision: 2, originalGameplayRestored: true, committedBackupPreserved: true, otherCampaignSlotsAndChatsUnchanged: status.unrelatedUnchanged, party: save.party.map((id2) => ({ instanceId: id2, hp: save.pokemon[id2].currentHp, pp: save.pokemon[id2].moves.map((m) => m.pp) })) };
  }
  return { repo, inspect, probeLock, verifyCommit, verifyRecovered };
}

// src/campaign-panel.mjs
function mountCampaignBattle({ host, repo, storage, selected, refreshSelection, runExclusive }) {
  const lab = campaignLab(repo, storage), panel = document.createElement("section");
  panel.id = "mvc-campaign-battle-e";
  panel.style.cssText = "border:1px solid currentColor;border-radius:8px;padding:12px;margin:10px 0;overflow-wrap:anywhere";
  host.append(panel);
  const add = (tag, text = "", parent = panel) => {
    const n = document.createElement(tag);
    n.textContent = text;
    parent.append(n);
    return n;
  };
  const button = (label, parent, fn) => {
    const b = add("button", label, parent);
    b.type = "button";
    b.className = "menu_button";
    b.addEventListener("click", (e) => {
      if (e.isTrusted) void runExclusive(() => act(fn));
    });
    return b;
  };
  add("h3", "MVC 0.4.0-RC1 \u2014 Campaign integration test");
  add("p", "Uses the actual MVC save repository. Only the two newly created [E TEST] timelines are eligible for this test workflow; only the primary can battle. Existing campaigns cannot enter battle. Export campaign backups before testing; use one device/tab and this version only.");
  const status = add("p", "Reading repository\u2026");
  status.id = "mvc-e-status";
  status.setAttribute("role", "status");
  const summary = add("p"), controls = add("div");
  controls.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
  let info = null, busy = false, view = null, transport = null, abort = null, lastCommand = null, currentBattle = null, committedHere = false, reloadVerified = false;
  let report = { schema: "mvc.battle.campaign-report/1", build: BUILD, host: navigator.userAgent, storageKey: "mvc.repository.v1", loader: {}, checks: [], view: null };
  const check6 = (name, value = true) => report.checks.push({ name, value });
  const dispose = () => {
    abort?.abort();
    transport?.dispose();
    transport = null;
  };
  const incompatibleLease = () => !!info?.status.lease && info.status.lease.binding?.build !== BUILD;
  const leaseMessage = () => incompatibleLease() ? "Interrupted battle belongs to another build. RC1 cannot resume it; finish or discard in the originating build, or explicitly discard only this disposable battle here." : "Interrupted battle lease found. Select the test save and resume.";
  const selectedTest = () => !!info?.main && selected()?.saveId === info.main.id;
  const requireSelected = () => need(selectedTest(), "Select the registered [E TEST] Battle campaign first");
  const ask = (message) => confirm(message);
  const seed = button("Prepare disposable campaign", controls, async () => {
    if (!ask("Create two NEW disposable timelines in the real MVC repository? No existing save or chat will be replaced.")) return;
    report = { ...report, checks: [], view: null, loader: {}, receipt: null, cleanup: null };
    const s = await repo.prepareBattleSandbox("PREPARE DISPOSABLE CAMPAIGN");
    await refreshSelection(s.primary.saveId);
    await sync(false);
    check6("two registered disposable timelines created");
    status.textContent = "Test saves prepared. Start disposable campaign battle.";
  });
  const selectTest = button("Select disposable battle save", controls, async () => {
    await refreshSelection(info.main.id);
    status.textContent = info.status.lease ? incompatibleLease() ? leaseMessage() : "Test battle selected. Resume if the Worker was closed." : "Disposable battle save selected.";
  });
  async function connect() {
    status.textContent = "Loading verified local simulator\u2026";
    abort = new AbortController();
    report.loader = {};
    transport = await openTransport(report, abort.signal);
    need(report.loader.integrity === "verified", "Worker integrity verification required");
  }
  const start = button("Start disposable campaign battle", controls, async () => {
    await sync(false);
    requireSelected();
    need(info.main.revision === 0 && !info.status.lease, "Fresh disposable save required");
    if (!ask("Lock the selected disposable test campaign and start the scripted singles battle?")) return;
    committedHere = false;
    reloadVerified = false;
    lastCommand = null;
    report = { ...report, checks: [], view: null, loader: {} };
    const a = await repo.acquireBattle(info.save.saveId, info.save.revision, await fingerprint(info.save), "START DISPOSABLE BATTLE");
    currentBattle = a.lease.battleId;
    check6("lease acquired", a.lease);
    await sync(false);
    check6("authoritative lock probes", await lab.probeLock(info));
    await connect();
    const r = await transport.call("start", { battleId: currentBattle, player: a.player });
    need(r.ok, r.error);
    await accept(r.view, null);
  });
  const resume = button("Resume interrupted battle", controls, async () => {
    await sync(false);
    requireSelected();
    const l = info.status.lease;
    need(l && !transport && !view, "No interrupted test lease");
    need(!incompatibleLease(), "Pinned battle build mismatch; no resume");
    if (!ask("Reconstruct the same battle from its durable journal? Previously authorized pending actions will be replayed, not replaced.")) return;
    currentBattle = l.battleId;
    await connect();
    const r = await repo.resumeBattle(l.battleId, "RESUME DISPOSABLE BATTLE", (op, fields) => transport.call(op, fields));
    view = r.view;
    report.view = view;
    lastCommand = null;
    check6("verified deterministic reconstruction", { acknowledgedActions: r.replayed, pendingReplayed: r.pendingReplayed, sequence: view.sequence, viewHash: r.lease.viewHash });
    await sync(false);
    if (view.phase === "terminal") dispose();
    status.textContent = "PASS \u2014 reconstructed sequence " + view.sequence + "; all acknowledged state/view hashes match. " + (view.phase === "terminal" ? "Terminal result awaits confirmation." : "Choose your next action.");
  });
  const discard = button("Discard disposable battle", controls, async () => {
    await sync(false);
    const l = info.status.lease;
    need(l, "No disposable lease");
    if (!ask("Discard only this uncommitted disposable test battle? The original test save will be retained.")) return;
    dispose();
    await repo.discardBattle(l.battleId, "DISCARD DISPOSABLE BATTLE");
    view = null;
    report.view = null;
    currentBattle = null;
    check6("explicit disposable discard");
    await sync(false);
    status.textContent = "Battle discarded. Original test state retained.";
  });
  const stale = button("Verify stale choice rejection", controls, async () => {
    requireSelected();
    need(transport && lastCommand && view?.phase === "awaiting-choice", "No previous choice");
    const before = view, raw = await storage.read();
    let rejected = false;
    try {
      await repo.authorizeBattleChoice(currentBattle, lastCommand, "AUTHORIZE PLAYER CHOICE");
    } catch {
      rejected = true;
    }
    need(rejected && raw === await storage.read(), "Repository accepted stale intent");
    const r = await transport.call("choose", lastCommand);
    need(!r.ok && !r.fatal, "Worker accepted stale choice");
    const q = await transport.call("query");
    need(q.ok && equal(q.view, before), "Stale choice changed state");
    check6("repository and Worker rejected stale choice", r.error);
    status.textContent = "PASS \u2014 stale choice rejected; unchanged battle state.";
  });
  const commit = button("Confirm disposable battle result", controls, async () => {
    requireSelected();
    need(view?.phase === "terminal" && currentBattle, "No verified terminal result");
    if (!ask("Commit this terminal result to the disposable save only? HP/PP/status will be updated and the original revision backed up.")) return;
    const r = await repo.commitBattle(currentBattle, "COMMIT DISPOSABLE RESULT");
    committedHere = true;
    view = null;
    currentBattle = null;
    await refreshSelection(r.save.saveId);
    await sync(false);
    check6("validated atomic commit", await lab.verifyCommit(info));
    await duplicateProbe();
    report.receipt = r.receipt;
    status.textContent = "PASS \u2014 battle committed once. Fully close/reopen host, then verify saved result.";
  });
  async function duplicateProbe() {
    const receipt = info.receipt, before = await storage.read();
    let rejected = false;
    try {
      await repo.commitBattle(receipt.battleId, "COMMIT DISPOSABLE RESULT");
    } catch {
      rejected = true;
    }
    need(rejected && await storage.read() === before, "Duplicate commit changed repository");
    check6("duplicate commit rejected; unchanged repository");
  }
  const verify = button("Verify committed result after reload", controls, async () => {
    await sync(false);
    need(!committedHere, "Fully close/reopen host first");
    check6("commit readback", await lab.verifyCommit(info));
    await duplicateProbe();
    reloadVerified = true;
    status.textContent = "PASS \u2014 committed HP/PP, backup, timeline and test chat verified after reload.";
  });
  const recover = button("Recover original disposable backup", controls, async () => {
    await sync(false);
    requireSelected();
    need(reloadVerified, "Verify committed result after reload first");
    await lab.verifyCommit(info);
    if (!ask("Restore the original disposable backup at a new revision?")) return;
    await repo.recover(info.save.saveId, 0, info.save.revision);
    await refreshSelection(info.save.saveId);
    await sync(false);
    check6("recovery", await lab.verifyRecovered(info));
    status.textContent = "PASS \u2014 original gameplay restored at a new revision. Export report before cleanup.";
  });
  const clean = button("Clean disposable campaign", controls, async () => {
    if (!ask("Delete the two registered disposable test saves, their backups, receipts and associated chat mappings? Actual campaign saves are not removed.")) return;
    const selectedId = selected()?.saveId;
    const cleanup = await repo.cleanBattleSandbox("CLEAN DISPOSABLE CAMPAIGN");
    view = null;
    report.view = null;
    currentBattle = null;
    reloadVerified = false;
    committedHere = false;
    await refreshSelection(cleanup.removedIds.includes(selectedId) ? "" : selectedId);
    await sync(false);
    report.cleanup = cleanup;
    check6("only registered disposable data removed", cleanup);
    status.textContent = "PASS \u2014 disposable campaign cleaned. Existing campaign records retained.";
  });
  const exp = button("Export campaign test report (JSON)", controls, async () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url;
    a.download = "MVC-0.4.0-RC1-campaign-report.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  });
  const board = add("div"), requestLabel = add("h4", "", board), roster = add("div", "", board), choices = add("div", "", board);
  choices.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
  const details = add("details");
  add("summary", "Campaign test details (debug)", details);
  const dump = add("pre", "", details);
  dump.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:40vh;overflow:auto";
  async function sync(renderNow = true) {
    info = await lab.inspect();
    report.repository = info.status;
    if (info.main) {
      report.save = { saveId: info.save.saveId, revision: info.save.revision, hash: await fingerprint(info.save), party: info.save.party.map((id2) => ({ instanceId: id2, hp: info.save.pokemon[id2].currentHp, maxHp: info.save.pokemon[id2].maxHp, status: info.save.pokemon[id2].status, pp: info.save.pokemon[id2].moves.map((m) => m.pp) })), backups: info.main.backups, independentRevision: info.branch.revision, independentHash: await fingerprint(info.other), testChatAssociation: info.chat };
      report.receipt = info.receipt;
    } else report.save = null;
    report.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (renderNow) render();
  }
  async function accept(v, cmd) {
    need(v?.battleId === currentBattle && v.build === BUILD, "Unexpected Worker response");
    await repo.recordBattleView(currentBattle, v, cmd);
    view = v;
    report.view = v;
    await sync(false);
    if (v.phase === "terminal") {
      dispose();
      status.textContent = "Terminal \u2014 " + (v.result.outcome === "tie" ? "Tie" : v.result.outcome === "player" ? "Player wins" : "Opponent wins") + ". Result pending confirmation; save unchanged.";
    } else status.textContent = "Awaiting your choice \u2014 turn " + v.state.turn + "; committed save locked.";
  }
  function render() {
    const l = info?.status.lease, rev = info?.main?.revision, r = info?.receipt, chosen = selectedTest();
    seed.disabled = busy || !info || !!info.main || !!l;
    selectTest.disabled = busy || !info?.main || chosen;
    start.disabled = busy || !chosen || rev !== 0 || !!l;
    resume.disabled = busy || !chosen || !l || incompatibleLease() || !!transport || !!view;
    stale.disabled = busy || !chosen || !transport || !lastCommand || view?.phase !== "awaiting-choice";
    discard.disabled = busy || !l;
    commit.disabled = busy || !chosen || view?.phase !== "terminal" || !l || l.battleId !== currentBattle;
    verify.disabled = busy || !!l || !r || rev !== r.committedRevision || committedHere || reloadVerified;
    recover.disabled = busy || !chosen || !reloadVerified || !!l || rev !== r?.committedRevision;
    clean.disabled = busy || !info?.main || !!l;
    exp.disabled = busy || !info;
    summary.textContent = info?.main ? "Selected: " + (chosen ? "disposable battle save" : "not the disposable battle save") + " \xB7 Test revision " + rev + " \xB7 Backups " + info.main.backups + " \xB7 Independent revision " + info.branch.revision + " \xB7 Lease " + (l ? l.phase + " / seq " + l.sequence + (l.pending ? " / pending intent" : "") : "none") + " \xB7 Other campaign slots and chats " + (info.status.unrelatedUnchanged ? "unchanged since setup" : "changed since setup; inspect") : "No disposable campaign prepared.";
    requestLabel.textContent = "";
    roster.replaceChildren();
    choices.replaceChildren();
    if (view) {
      for (const [i, p] of view.state.player.entries()) {
        const card = add("div", "", roster);
        card.style.cssText = "padding:8px;border:1px solid #777;border-radius:6px;margin:5px 0";
        add("strong", "Slot " + (i + 1) + " \xB7 " + p.species + (p.active ? " (active)" : "") + (p.fainted ? " \u2014 fainted" : ""), card);
        add("p", p.hp + "/" + p.maxHp + " HP \xB7 " + (p.status ?? "No status"), card);
        const bar = add("progress", "", card);
        bar.max = p.maxHp;
        bar.value = p.hp;
        bar.style.width = "100%";
        add("p", p.moves.map((m) => m.name + " " + m.pp + "/" + m.maxpp + " PP").join(" \xB7 "), card);
      }
      for (const p of view.state.opponent) add("p", "Test opponent: " + p.species + " \xB7 " + p.hp + "/" + p.maxHp + " HP", roster);
      if (view.phase === "awaiting-choice" && transport) {
        requestLabel.textContent = view.request.kind === "lead" ? "Choose your lead" : view.request.kind === "forced-switch" ? "Forced switch \u2014 select a healthy Pok\xE9mon" : "Choose a move or switch";
        for (const c of view.request.choices) {
          const b = button(c.label, choices, async () => {
            requireSelected();
            need(view.phase === "awaiting-choice" && view.request.choices.some((x) => x.id === c.id), "Stale choice");
            const command = { battleId: view.battleId, sequence: view.sequence, requestId: view.request.id, choiceId: c.id, actionId: crypto.randomUUID() };
            await repo.authorizeBattleChoice(currentBattle, command, "AUTHORIZE PLAYER CHOICE");
            const r2 = await transport.call("choose", command);
            need(r2.ok, r2.error);
            await accept(r2.view, command);
            lastCommand = command;
          });
          b.disabled = busy || !chosen;
        }
        for (const x of view.request.disabled) {
          const b = button(x.name + " \u2014 " + x.reason, choices, () => {
          });
          b.disabled = true;
        }
      }
    } else if (report.save) {
      for (const [i, p] of report.save.party.entries()) add("p", "Committed slot " + (i + 1) + " \xB7 " + p.hp + "/" + p.maxHp + " HP \xB7 PP " + p.pp.join("/"), roster);
      if (l) add("p", incompatibleLease() ? leaseMessage() : "Interrupted lease retained. Select the test save, then resume to verify the journal. No new choice or commit until reconstruction succeeds.", roster);
    }
    dump.textContent = JSON.stringify(report, null, 2);
  }
  async function act(fn) {
    if (busy) return;
    busy = true;
    render();
    try {
      await fn();
      delete report.error;
    } catch (e) {
      report.error = String(e?.message ?? e);
      status.textContent = "Stopped \u2014 " + report.error;
      dispose();
      view = null;
      currentBattle = null;
      try {
        await sync(false);
      } catch (err) {
        info = null;
        report.readbackError = String(err?.message ?? err);
      }
    } finally {
      busy = false;
      render();
    }
    return "See campaign test status below.";
  }
  globalThis.addEventListener("pagehide", () => {
    dispose();
    view = null;
    currentBattle = null;
    lastCommand = null;
  });
  globalThis.addEventListener("pageshow", () => {
    void sync().then(() => {
      if (info?.status.lease && !view) status.textContent = leaseMessage();
    }).catch(() => {
    });
  });
  async function initialize() {
    try {
      await sync(false);
      status.textContent = info.status.lease ? leaseMessage() : info.receipt && info.main.revision === info.receipt.committedRevision ? "Committed result found. Verify after reload." : info.main?.revision === 2 ? "Recovered disposable save found. Export or clean." : info.main ? "Test saves ready. Select the disposable battle save." : "Ready. Prepare disposable campaign.";
    } catch (e) {
      status.textContent = "Unavailable \u2014 " + String(e?.message ?? e);
      report.error = String(e?.message ?? e);
    }
    render();
  }
  return { sync, initialize };
}

// MVC-extension/core/persistence.js
var check4 = (v, m) => {
  if (!v) throw Error(m);
};
var clone3 = structuredClone;
function createRepository(core, storage, mechanics = null, battle = null) {
  check4(core.economyHash, "Bound economy required");
  const empty = () => ({ schema: "mvc.repository/1", slots: {}, chats: {} });
  const bundles = (data) => data.mechanicalBundles ?? {};
  const coreFor = async (data, save) => mechanics ? mechanics.forSave(save, bundles(data)) : core;
  let pendingMigration = null, migrationEpoch = 0;
  let localBattle = null, battleBusy = false;
  const guard = (data, id2) => check4(data.battleLease?.saveId !== id2, "Save locked by active battle");
  const needBattle = () => check4(battle, "Battle transactions unavailable");
  const same2 = async (a, b) => await fingerprint(a) === await fingerprint(b);
  const sandboxIds = (data) => data.battleSandbox ? [data.battleSandbox.primaryId, data.battleSandbox.branchId] : [];
  function sandbox(data) {
    const b = data.battleSandbox;
    if (!b) return null;
    check4(b.schema === "mvc.battle.sandbox/1" && b.primaryId !== b.branchId && Object.hasOwn(data.slots, b.primaryId) && Object.hasOwn(data.slots, b.branchId) && data.slots[b.primaryId].current.slotId === b.primarySlot && data.slots[b.branchId].current.slotId === b.branchSlot, "Invalid disposable registration; no battle operation");
    return b;
  }
  const testOnly = (data, id2) => {
    const b = sandbox(data);
    check4(b && b.primaryId === id2, "Campaign battles unavailable: only the registered disposable primary save is eligible");
    return b;
  };
  const unrelated = async (data, ids) => fingerprint({
    slots: Object.fromEntries(Object.entries(data.slots).filter(([id2]) => !ids.includes(id2))),
    chats: Object.fromEntries(Object.entries(data.chats).filter(([, id2]) => !ids.includes(id2)))
  });
  const locked = async (fn) => {
    needBattle();
    check4(!battleBusy, "Battle transaction busy");
    battleBusy = true;
    try {
      return await fn();
    } finally {
      battleBusy = false;
    }
  };
  async function validateLease(data, id2) {
    const l = data.battleLease;
    check4(l?.battleId === id2, "No matching active battle lease");
    testOnly(data, l.saveId);
    const s = slot(data, l.saveId);
    check4(s.current.revision === l.binding.revision && await fingerprint(s.current) === l.binding.fingerprint, "Battle source changed; no commit");
    return { l, s };
  }
  async function owned(data, id2) {
    const state = await validateLease(data, id2);
    check4(localBattle?.lease.battleId === id2 && await fingerprint(localBattle.lease) === await fingerprint(state.l), "Live battle ownership lost; verified resume required");
    return state;
  }
  const needed = (data) => new Set(Object.values(data.slots).flatMap((s) => [s.current, ...s.backups].map((v) => v.mechanics?.snapshotHash)));
  function prune(data) {
    if (!mechanics || !data.mechanicalBundles) return;
    const ids = needed(data);
    for (const id2 of Object.keys(data.mechanicalBundles)) if (!ids.has(id2)) delete data.mechanicalBundles[id2];
    if (!Object.keys(data.mechanicalBundles).length) delete data.mechanicalBundles;
  }
  async function installImport(data, e) {
    if (e.mechanicalBundle !== void 0) {
      check4(mechanics, "Historical export unsupported");
      const b = await mechanics.validateImported(e.mechanicalBundle, e.save);
      if (b.binding !== mechanics.pinnedBinding) (data.mechanicalBundles ??= {})[b.binding] = b;
    }
    (await coreFor(data, e.save)).validateSave(e.save);
  }
  async function readExport(text) {
    const e = JSON.parse(text);
    check4(e.schema === "mvc.export/1" && await fingerprint(e.save) === e.hash, "Invalid export");
    return e;
  }
  async function load2() {
    const raw = await storage.read();
    if (raw === null) return { raw, data: empty() };
    const envelope = JSON.parse(raw);
    check4(envelope.schema === "mvc.storage/1" && await fingerprint(envelope.data) === envelope.hash, "Corrupt repository");
    check4(envelope.data.schema === "mvc.repository/1", "Unsupported repository");
    return { raw, data: envelope.data };
  }
  async function commit(raw, data) {
    prune(data);
    const next = JSON.stringify({ schema: "mvc.storage/1", data, hash: await fingerprint(data) });
    check4(await storage.compareAndSet(raw, next), "Concurrent write or storage failure");
  }
  const slot = (data, id2) => {
    check4(Object.hasOwn(data.slots, id2), "Unknown save");
    return data.slots[id2];
  };
  const label = (name) => {
    check4(typeof name === "string" && name.trim() && name.length <= 100, "Invalid name");
    return name.trim();
  };
  const entry = (save, name) => ({ name: label(name), current: clone3(save), backups: [] });
  const rotate = (s, next) => {
    s.backups = [clone3(s.current), ...s.backups].slice(0, 3);
    s.current = clone3(next);
  };
  return Object.freeze({
    async battleStatus() {
      needBattle();
      const { raw, data } = await load2();
      const b = sandbox(data);
      return clone3({ lease: data.battleLease ?? null, sandbox: b, receipts: (data.battleReceipts ?? []).filter((r) => b && r.saveId === b.primaryId), bytes: raw ? new TextEncoder().encode(raw).length : 0, unrelatedUnchanged: b ? await unrelated(data, sandboxIds(data)) === b.unrelatedHash : null, slots: b ? sandboxIds(data).map((id2) => ({ id: id2, name: data.slots[id2].name, revision: data.slots[id2].current.revision, backups: data.slots[id2].backups.length })) : [] });
    },
    async prepareBattleSandbox(confirmation) {
      return locked(async () => {
        check4(confirmation === "PREPARE DISPOSABLE CAMPAIGN", "Explicit disposable setup authorization required");
        const { raw, data } = await load2();
        check4(!data.battleLease && !data.battleSandbox, "Disposable campaign already exists or battle active");
        const s = await battle.seed(core);
        core.validateSave(s);
        const branch = clone3(s);
        branch.saveId = crypto.randomUUID();
        branch.slotId = crypto.randomUUID();
        branch.createdAt = branch.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        core.validateSave(branch);
        check4(!Object.hasOwn(data.slots, s.saveId) && !Object.hasOwn(data.slots, branch.saveId) && s.saveId !== branch.saveId, "Disposable ID collision");
        const chat = "mvc-e-test-" + crypto.randomUUID();
        check4(!Object.hasOwn(data.chats, chat), "Disposable chat ID collision");
        const unrelatedHash = await unrelated(data, []);
        data.slots[s.saveId] = entry(s, "[E TEST] Battle campaign");
        data.slots[branch.saveId] = entry(branch, "[E TEST] Independent timeline");
        data.chats[chat] = s.saveId;
        data.battleSandbox = { schema: "mvc.battle.sandbox/1", primaryId: s.saveId, primarySlot: s.slotId, branchId: branch.saveId, branchSlot: branch.slotId, chat, sourceHash: await fingerprint(s), branchHash: await fingerprint(branch), unrelatedHash };
        await commit(raw, data);
        return clone3({ primary: s, branch });
      });
    },
    async cleanBattleSandbox(confirmation) {
      return locked(async () => {
        check4(confirmation === "CLEAN DISPOSABLE CAMPAIGN", "Explicit disposable cleanup authorization required");
        const { raw, data } = await load2(), b = sandbox(data);
        check4(b && !data.battleLease, "No disposable campaign or active lease retained");
        const ids = sandboxIds(data), unrelatedBefore = await unrelated(data, ids);
        for (const id2 of ids) delete data.slots[id2];
        for (const [chat, id2] of Object.entries(data.chats)) if (ids.includes(id2)) delete data.chats[chat];
        if (data.battleReceipts) {
          data.battleReceipts = data.battleReceipts.filter((r) => !ids.includes(r.saveId));
          if (!data.battleReceipts.length) delete data.battleReceipts;
        }
        delete data.battleSandbox;
        await commit(raw, data);
        const observed = await load2();
        const unrelatedAfter = await unrelated(observed.data, []);
        check4(await same2(observed.data, data) && unrelatedBefore === unrelatedAfter, "Cleanup readback not confirmed; inspect repository before retrying");
        return clone3({ removedIds: ids, otherCampaignSlotsAndChatsUnchanged: true, originalUnrelatedUnchanged: unrelatedAfter === b.unrelatedHash, unrelatedBefore, unrelatedAfter, repositoryReadbackVerified: true });
      });
    },
    async acquireBattle(id2, expectedRevision, expectedHash, confirmation) {
      return locked(async () => {
        check4(confirmation === "START DISPOSABLE BATTLE", "Explicit battle authorization required");
        const { raw, data } = await load2();
        check4(!data.battleLease, "Another battle lease is active");
        const b = testOnly(data, id2), s = slot(data, id2);
        check4(s.current.revision === expectedRevision && await fingerprint(s.current) === expectedHash, "Save changed before battle start");
        check4(s.current.revision === 0 && expectedHash === b.sourceHash, "Disposable source changed; clean and prepare a fresh test");
        const prepared = await battle.prepare(s.current, await coreFor(data, s.current), crypto.randomUUID());
        data.battleLease = clone3(prepared.lease);
        await commit(raw, data);
        localBattle = { ...prepared, view: null };
        return clone3({ lease: prepared.lease, player: prepared.player });
      });
    },
    async authorizeBattleChoice(id2, command, confirmation) {
      return locked(async () => {
        check4(confirmation === "AUTHORIZE PLAYER CHOICE", "Explicit player choice required");
        const { raw, data } = await load2();
        await owned(data, id2);
        const next = await battle.authorize(localBattle, clone3(command));
        data.battleLease = clone3(next);
        await commit(raw, data);
        localBattle = { ...localBattle, lease: next };
        return clone3(next);
      });
    },
    async recordBattleView(id2, view, command = null) {
      return locked(async () => {
        const { raw, data } = await load2();
        await owned(data, id2);
        check4(command ? localBattle.lease.pending && await same2(localBattle.lease.pending, command) : !localBattle.lease.pending && localBattle.lease.sequence === 0, "No matching durable player intent");
        const candidate = clone3(view), next = await battle.checkView(localBattle, candidate, clone3(command));
        data.battleLease = clone3(next);
        await commit(raw, data);
        localBattle = { ...localBattle, lease: next, view: candidate };
        return clone3(next);
      });
    },
    // Replay through the private, integrity-checked Worker transport. Never accept
    // imported terminal JSON. The saved initial + every acknowledged view digest
    // must match before a pending previously-authorized choice can be sent.
    async resumeBattle(id2, confirmation, call) {
      return locked(async () => {
        check4(confirmation === "RESUME DISPOSABLE BATTLE" && typeof call === "function", "Explicit resume authorization required");
        localBattle = null;
        const { raw, data } = await load2(), { l, s } = await validateLease(data, id2);
        check4(l.binding.build === MVC_VERSION, "Pinned battle runtime/source mismatch: lease belongs to another build");
        const prepared = await battle.prepare(s.current, await coreFor(data, s.current), id2);
        check4(await same2(prepared.lease.binding, l.binding) && prepared.lease.rosterHash === l.rosterHash && await same2(prepared.lease.runtime, l.runtime), "Pinned battle runtime/source mismatch");
        check4(Number.isInteger(l.sequence) && l.sequence >= 0 && l.sequence <= 101 && Array.isArray(l.journal) && l.journal.length === Math.max(0, l.sequence - 1), "Invalid replay journal");
        let local = { ...prepared, lease: { ...prepared.lease, startedAt: l.startedAt }, view: null };
        const invoke = async (op, fields) => {
          const packet = await call(op, fields);
          check4(packet?.ok && packet.view, packet?.error ?? "Replay Worker unavailable");
          return clone3(packet.view);
        };
        async function accept(v, cmd) {
          const next = await battle.checkView(local, v, cmd);
          local = { ...local, lease: next, view: v };
        }
        await accept(await invoke("start", { battleId: id2, player: prepared.player }), null);
        if (l.sequence > 0) {
          check4(local.lease.viewHash === l.initialViewHash, "Replay initial view mismatch");
          for (const item of l.journal) {
            const cmd = { battleId: id2, sequence: item.sequence, requestId: item.requestId, choiceId: item.choiceId, actionId: item.actionId };
            local = { ...local, lease: await battle.authorize(local, cmd) };
            await accept(await invoke("choose", cmd), cmd);
            check4(local.lease.viewHash === item.viewHash, "Replay acknowledged view mismatch at sequence " + item.sequence);
          }
          const expected = clone3(l);
          delete expected.pending;
          check4(await same2(expected, local.lease), "Replay lease digest mismatch");
        } else check4(await same2(l, { ...prepared.lease, startedAt: l.startedAt }), "Invalid uninitialized lease");
        if (l.pending) {
          check4(l.sequence > 0, "Pending action without initial view");
          local = { ...local, lease: await battle.authorize(local, l.pending) };
          await accept(await invoke("choose", l.pending), l.pending);
        }
        if (l.sequence === 0 || l.pending) {
          data.battleLease = clone3(local.lease);
          await commit(raw, data);
        } else {
          const observed = await load2();
          await validateLease(observed.data, id2);
          check4(await same2(observed.data.battleLease, l), "Battle lease changed during replay");
        }
        localBattle = local;
        return clone3({ lease: local.lease, view: local.view, replayed: l.journal.length, pendingReplayed: !!l.pending });
      });
    },
    async commitBattle(id2, confirmation) {
      return locked(async () => {
        check4(confirmation === "COMMIT DISPOSABLE RESULT", "Explicit battle result authorization required");
        const { raw, data } = await load2();
        const { l, s } = await owned(data, id2);
        check4(l.phase === "terminal" && l.terminal && !l.pending, "Battle not terminal");
        check4(!(data.battleReceipts ?? []).some((r) => r.resultId === l.terminal.resultId || r.battleId === id2), "Battle result already consumed");
        const receipt = { schema: "mvc.battle.receipt/1", battleId: id2, saveId: l.saveId, resultId: l.terminal.resultId, resultHash: l.terminal.resultHash, sourceHash: l.binding.fingerprint, sourceRevision: l.binding.revision, committedAt: (/* @__PURE__ */ new Date()).toISOString(), outcome: l.terminal.outcome, turn: l.terminal.turn, binding: clone3(l.binding), runtime: clone3(l.runtime), initialViewHash: l.initialViewHash, finalViewHash: l.viewHash, engineStateHash: localBattle.view.engineStateHash, journal: clone3(l.journal) };
        const next = await battle.apply(s.current, await coreFor(data, s.current), localBattle, receipt);
        receipt.committedRevision = next.revision;
        receipt.committedHash = await fingerprint(next);
        rotate(s, next);
        data.battleReceipts = [receipt, ...data.battleReceipts ?? []].slice(0, 20);
        delete data.battleLease;
        try {
          await commit(raw, data);
        } catch (e) {
          const observed = await load2();
          check4(await fingerprint(observed.data) === await fingerprint(data), "Battle commit not confirmed; inspect durable lease/receipt. " + e.message);
        }
        localBattle = null;
        return clone3({ save: next, receipt });
      });
    },
    async discardBattle(id2, confirmation) {
      return locked(async () => {
        check4(confirmation === "DISCARD DISPOSABLE BATTLE", "Explicit discard required");
        const { raw, data } = await load2();
        const { l } = await validateLease(data, id2);
        delete data.battleLease;
        await commit(raw, data);
        localBattle = null;
        return clone3(l);
      });
    },
    async list() {
      const { data } = await load2();
      return Object.entries(data.slots).map(([id2, s]) => ({ id: id2, name: s.name, revision: s.current.revision, backups: s.backups.length }));
    },
    async create(trainerName, name = trainerName) {
      const { raw, data } = await load2();
      const save = core.createSave({ trainerName });
      core.validateSave(save);
      data.slots[save.saveId] = entry(save, name);
      await commit(raw, data);
      return clone3(save);
    },
    async readBackup(id2, index) {
      const { data } = await load2();
      const s = slot(data, id2);
      check4(Number.isInteger(index) && index >= 0 && index < s.backups.length, "Unknown backup");
      const v = s.backups[index];
      (await coreFor(data, v)).validateSave(v);
      return clone3(v);
    },
    async read(id2) {
      const { data } = await load2();
      const s = slot(data, id2);
      (await coreFor(data, s.current)).validateSave(s.current);
      return clone3(s.current);
    },
    async execute(id2, command, options = {}) {
      const { raw, data } = await load2();
      guard(data, id2);
      const s = slot(data, id2);
      const session = (await coreFor(data, s.current)).openSession(s.current, options);
      const next = session.execute(command);
      rotate(s, next);
      await commit(raw, data);
      return clone3(next);
    },
    async rename(id2, name) {
      const { raw, data } = await load2();
      slot(data, id2).name = label(name);
      await commit(raw, data);
    },
    async associate(chatId2, id2) {
      check4(typeof chatId2 === "string" && chatId2.length > 0 && !["__proto__", "constructor", "prototype"].includes(chatId2), "Invalid chat");
      const { raw, data } = await load2();
      slot(data, id2);
      const b = sandbox(data);
      if (b) {
        check4(!sandboxIds(data).includes(id2) || chatId2 === b.chat && id2 === b.primaryId, "Disposable saves cannot be associated with real chats");
        check4(chatId2 !== b.chat || id2 === b.primaryId, "Reserved disposable test chat association");
      }
      data.chats[chatId2] = id2;
      await commit(raw, data);
    },
    async selected(chatId2) {
      const { data } = await load2();
      return Object.hasOwn(data.chats, chatId2) ? data.chats[chatId2] : null;
    },
    async branch(id2, name) {
      const { raw, data } = await load2();
      guard(data, id2);
      const source = slot(data, id2).current;
      const bound = await coreFor(data, source);
      bound.validateSave(source);
      const next = clone3(source);
      next.saveId = crypto.randomUUID();
      next.slotId = crypto.randomUUID();
      next.revision = 0;
      next.createdAt = next.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      next.mvcVersion = MVC_VERSION;
      bound.validateSave(next);
      data.slots[next.saveId] = entry(next, name);
      await commit(raw, data);
      return clone3(next);
    },
    async export(id2) {
      const { data } = await load2();
      const s = slot(data, id2);
      (await coreFor(data, s.current)).validateSave(s.current);
      const b = bundles(data)[s.current.mechanics.snapshotHash];
      return JSON.stringify({ schema: "mvc.export/1", save: s.current, hash: await fingerprint(s.current), ...b ? { mechanicalBundle: clone3(b) } : {} });
    },
    async import(text, name) {
      const e = await readExport(text);
      const { raw, data } = await load2();
      check4(!Object.hasOwn(data.slots, e.save.saveId), "Save already exists");
      await installImport(data, e);
      data.slots[e.save.saveId] = entry(e.save, name);
      await commit(raw, data);
      return clone3(e.save);
    },
    async importCopy(text, name) {
      const e = await readExport(text);
      const { raw, data } = await load2();
      await installImport(data, e);
      const bound = await coreFor(data, e.save);
      const next = clone3(e.save);
      next.saveId = crypto.randomUUID();
      next.slotId = crypto.randomUUID();
      next.revision = 0;
      next.createdAt = next.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      next.mvcVersion = MVC_VERSION;
      bound.validateSave(next);
      data.slots[next.saveId] = entry(next, name);
      await commit(raw, data);
      return clone3(next);
    },
    async boundSnapshot(id2) {
      check4(mechanics, "Mechanical bundle inspection unavailable");
      const { data } = await load2();
      const s = slot(data, id2);
      (await coreFor(data, s.current)).validateSave(s.current);
      return mechanics.snapshotForSave(s.current, bundles(data));
    },
    async previewMigration(id2, target, choices = {}, options = {}) {
      check4(mechanics, "Migration unavailable");
      const epoch = ++migrationEpoch;
      pendingMigration = null;
      check4(!options.battleActive, "Battle active");
      const { data } = await load2();
      guard(data, id2);
      const s = slot(data, id2);
      const plan = await mechanics.plan(s.current, bundles(data), target, clone3(choices));
      if (plan.report.status === "ready") {
        const token = crypto.randomUUID(), sourceHash = await fingerprint(s.current);
        check4(epoch === migrationEpoch, "Migration preview superseded");
        pendingMigration = { token, id: id2, sourceHash, revision: s.current.revision, plan: clone3(plan) };
        return { ...clone3(plan.report), token, sourceHash };
      }
      return clone3(plan.report);
    },
    cancelMigration() {
      pendingMigration = null;
      migrationEpoch++;
    },
    async migrate(id2, token, confirmation, options = {}) {
      check4(mechanics, "Migration unavailable");
      check4(confirmation === "MIGRATE", "Explicit migration confirmation required");
      check4(!options.battleActive, "Battle active");
      const pending = pendingMigration;
      check4(pending && pending.id === id2 && pending.token === token, "Stale or unauthorized migration preview");
      pendingMigration = null;
      const epoch = ++migrationEpoch;
      const { raw, data } = await load2();
      guard(data, id2);
      const s = slot(data, id2);
      check4(s.current.revision === pending.revision && await fingerprint(s.current) === pending.sourceHash, "Save changed since migration preview");
      const { draft, bundle, report } = pending.plan;
      check4(report.status === "ready" && bundle.binding === draft.mechanics.snapshotHash, "Invalid migration preview");
      if (bundle.binding !== mechanics.pinnedBinding) (data.mechanicalBundles ??= {})[bundle.binding] = clone3(bundle);
      const next = clone3(draft);
      next.mvcVersion = MVC_VERSION;
      next.revision = s.current.revision + 1;
      next.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      (await coreFor(data, next)).validateSave(next);
      check4(epoch === migrationEpoch, "Migration canceled or superseded");
      if (options.isCurrent) check4(options.isCurrent(report.targetBinding), "Live candidate changed; preview again");
      rotate(s, next);
      await commit(raw, data);
      return clone3(next);
    },
    async recover(id2, index, expectedRevision) {
      const { raw, data } = await load2();
      guard(data, id2);
      const s = slot(data, id2);
      check4(s.current.revision === expectedRevision, "Stale recovery");
      check4(Number.isInteger(index) && index >= 0 && index < s.backups.length, "Unknown backup");
      const next = clone3(s.backups[index]);
      next.mvcVersion = MVC_VERSION;
      next.revision = s.current.revision + 1;
      next.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      (await coreFor(data, next)).validateSave(next);
      rotate(s, next);
      await commit(raw, data);
      return clone3(next);
    },
    async remove(id2, expectedRevision, confirmation) {
      const { raw, data } = await load2();
      guard(data, id2);
      check4(!sandboxIds(data).includes(id2), "Use dedicated disposable campaign cleanup");
      const s = slot(data, id2);
      check4(confirmation === id2 && s.current.revision === expectedRevision, "Deletion confirmation required");
      delete data.slots[id2];
      for (const k of Object.keys(data.chats)) if (data.chats[k] === id2) delete data.chats[k];
      await commit(raw, data);
    }
  });
}

// MVC-extension/core/mve-connection.js
var clone4 = structuredClone;
var plain = (value) => value !== null && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
var nonempty = (value) => typeof value === "string" && value.trim().length > 0;
var ConnectionError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var error = (code, message) => new ConnectionError(code, message);
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function checkJson(value, ancestors = /* @__PURE__ */ new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value)) return;
  if (!Array.isArray(value) && !plain(value)) throw error("invalid_snapshot", "Snapshot contains a non-JSON value.");
  if (ancestors.has(value)) throw error("invalid_snapshot", "Snapshot contains a circular reference.");
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) throw error("invalid_snapshot", "Snapshot contains a sparse array.");
      checkJson(value[i], ancestors);
    }
  } else {
    for (const child of Object.values(value)) checkJson(child, ancestors);
  }
  ancestors.delete(value);
}
function copySnapshotEnvelope(input) {
  let snapshot;
  try {
    snapshot = clone4(input);
  } catch {
    throw error("invalid_snapshot", "Snapshot could not be isolated.");
  }
  if (!plain(snapshot)) throw error("invalid_snapshot", "Expected a snapshot object.");
  if (snapshot.schema !== "mvc.snapshot/1" || snapshot.campaign !== "UBS/UFM" || snapshot.baseline !== 7)
    throw error("incompatible_snapshot", "Unsupported snapshot schema, campaign or mechanical baseline.");
  checkJson(snapshot);
  if (!plain(snapshot.versions) || !["alola", "abilities", "moves"].every((key2) => nonempty(snapshot.versions[key2])))
    throw error("invalid_snapshot", "Missing required pack version metadata.");
  for (const key2 of ["forms", "abilities", "moves"]) {
    const rows2 = snapshot[key2];
    if (!Array.isArray(rows2) || !rows2.length) throw error("invalid_snapshot", "Missing " + key2 + " records.");
    const ids = /* @__PURE__ */ new Set();
    for (const row of rows2) {
      if (!plain(row) || !nonempty(row.id) || ids.has(row.id))
        throw error("invalid_snapshot", "Missing, invalid or duplicate " + key2 + " identifier.");
      ids.add(row.id);
    }
  }
  if (!Array.isArray(snapshot.canonicalClassifications) || !snapshot.canonicalClassifications.length || !Array.isArray(snapshot.learnsets) || !Array.isArray(snapshot.warnings) || !snapshot.warnings.every((x) => typeof x === "string") || !plain(snapshot.aliases) || !plain(snapshot.rules) || !Object.hasOwn(snapshot, "rawMoveRegistry") || !(snapshot.rawMoveRegistry === null || plain(snapshot.rawMoveRegistry)))
    throw error("invalid_snapshot", "Incomplete snapshot envelope.");
  return snapshot;
}
function providerError(cause) {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (message === "MVC: import Alola, ability and move packs first")
    return error("missing_packs", "One or more required packs are missing. Check Alola, Ability and Move imports in MVE.");
  if (/Check the Alola pack\.|Choose a valid MVE (Ability|Move) Registry JSON\.|Duplicate or invalid (ability|move):|Invalid (ability|move) entry in registry\./i.test(message))
    return error("invalid_packs", "MVE rejected a loaded pack: " + message);
  return error("provider_error", "MVE snapshot request failed: " + message);
}
async function request(provider, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => provider.exportSnapshot()).catch((cause) => {
        throw providerError(cause);
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(error("timeout", "MVE snapshot request timed out.")), timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function createMveConnection({
  getProvider = () => globalThis.MVEDataProvider,
  references,
  pinnedBinding,
  pinnedEconomyHash,
  waitAttempts = 8,
  waitMs = 150,
  timeoutMs = 5e3,
  diagnoseCandidate = null,
  diagnoseFailure = null
} = {}) {
  if (!plain(references) || !/^[a-f0-9]{64}$/.test(pinnedBinding ?? "") || !/^[a-f0-9]{64}$/.test(pinnedEconomyHash ?? ""))
    throw Error("Verified frozen reference binding required.");
  if (!Number.isSafeInteger(waitAttempts) || waitAttempts < 0 || waitAttempts > 100 || !Number.isFinite(waitMs) || waitMs < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0)
    throw Error("Invalid MVE connection timing.");
  const refs = clone4(references);
  const pinned = { binding: pinnedBinding, economyHash: pinnedEconomyHash };
  let state = { state: "idle", message: "Not checked yet.", pinned: clone4(pinned) };
  let pending = null, candidate = null, observedProvider = null, everConnected = false, diagnostic = null;
  function observe() {
    try {
      return getProvider();
    } catch {
      throw error("provider_error", "Could not inspect MVE provider availability.");
    }
  }
  function current(provider) {
    if (observe() !== provider)
      throw error("provider_changed", "MVE provider changed during discovery. Reconnect to inspect the new provider.");
  }
  async function run(waitForProvider) {
    candidate = null;
    diagnostic = null;
    observedProvider = null;
    const context2 = { providerVersion: null, capabilities: null };
    state = { state: "waiting", message: "Checking MVE provider\u2026", pinned: clone4(pinned) };
    try {
      let provider = observe();
      for (let i = 0; provider == null && waitForProvider && i < waitAttempts; i++) {
        await sleep(waitMs);
        provider = observe();
      }
      if (provider == null)
        throw error(everConnected ? "disconnected" : "not_detected", "MVE provider not detected. Installation state is unknown.");
      context2.providerVersion = typeof provider.version === "number" || typeof provider.version === "string" ? provider.version : null;
      context2.capabilities = {
        exportSnapshot: typeof provider.exportSnapshot === "function",
        abilityLookup: typeof provider.getAbility === "function"
      };
      if (provider.version !== 1 || !context2.capabilities.exportSnapshot)
        throw error("incompatible_provider", "Unsupported MVE provider contract; expected version 1 with exportSnapshot().");
      const input = await request(provider, timeoutMs);
      current(provider);
      let isolated;
      try {
        isolated = diagnoseCandidate ? clone4(input) : input;
      } catch {
        throw error("invalid_snapshot", "Snapshot could not be isolated.");
      }
      if (diagnoseCandidate) {
        diagnostic = await diagnoseCandidate(isolated);
        current(provider);
        if (diagnostic.admission !== "inspectable")
          throw error(diagnostic.connectionState ?? "invalid_snapshot", "Candidate rejected by mechanical diagnostics. Inspect the diagnostic report.");
      }
      const snapshot = copySnapshotEnvelope(isolated);
      const snapshotHash = await fingerprint(snapshot);
      const binding = await fingerprint({ snapshot, references: refs });
      current(provider);
      if (diagnostic && (diagnostic.fingerprints?.binding !== binding || diagnostic.fingerprints?.snapshotHash !== snapshotHash))
        throw error("invalid_snapshot", "Candidate diagnostic fingerprint mismatch.");
      const identical = binding === pinned.binding;
      candidate = snapshot;
      observedProvider = provider;
      everConnected = true;
      state = {
        state: "connected",
        message: identical ? "Live data matches the frozen gameplay binding." : "Different live data detected. Candidate only; each save retains its committed binding.",
        ...context2,
        pinned: clone4(pinned),
        versions: clone4(snapshot.versions),
        counts: { forms: snapshot.forms.length, abilities: snapshot.abilities.length, moves: snapshot.moves.length },
        snapshotHash,
        binding,
        compatibility: identical ? "identical" : "different",
        warnings: [...snapshot.warnings],
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    } catch (cause) {
      candidate = null;
      observedProvider = null;
      const code = cause instanceof ConnectionError ? cause.code : "provider_error";
      if (diagnoseFailure && (!diagnostic || diagnostic.admission === "inspectable" || code === "provider_changed"))
        diagnostic = diagnoseFailure(code, cause instanceof Error ? cause.message : String(cause));
      state = {
        state: code,
        message: cause instanceof Error ? cause.message : String(cause),
        ...context2,
        pinned: clone4(pinned),
        checkedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
    return clone4(state);
  }
  function refresh({ waitForProvider = true } = {}) {
    if (!pending) {
      pending = run(waitForProvider).finally(() => {
        pending = null;
      });
    }
    return pending.then(clone4);
  }
  return Object.freeze({
    refresh,
    getDiagnostics: () => diagnostic ? clone4(diagnostic) : null,
    getStatus: () => clone4(state),
    // last observation, not a continuous health claim
    isCandidateCurrent() {
      if (!candidate) return false;
      try {
        return observe() === observedProvider;
      } catch {
        return false;
      }
    },
    getCandidate() {
      if (!candidate) return null;
      try {
        if (observe() !== observedProvider) return null;
      } catch {
        return null;
      }
      return clone4(candidate);
    }
  });
}
function formatMveStatus(status) {
  const lines = ["MVE \u2014 " + status.state.replaceAll("_", " "), status.message];
  if (status.providerVersion != null) lines.push("Provider contract: " + status.providerVersion + " (MVE extension version not reported by v1)");
  if (status.capabilities) lines.push("Snapshot export: " + (status.capabilities.exportSnapshot ? "yes" : "no") + "; ability lookup: " + (status.capabilities.abilityLookup ? "yes" : "no"));
  if (status.versions) lines.push("Packs: " + status.versions.alola + " | Abilities " + status.versions.abilities + " | Moves " + status.versions.moves);
  if (status.counts) lines.push("Records: " + status.counts.forms + " forms, " + status.counts.abilities + " abilities, " + status.counts.moves + " moves");
  if (status.binding) lines.push("Live candidate binding: " + status.binding);
  lines.push(
    "Default frozen binding: " + status.pinned.binding,
    "Default frozen economy: " + status.pinned.economyHash,
    "0.3.0: refresh is read-only. No live data is applied to saves by refreshing; migration requires explicit approval."
  );
  if (status.checkedAt) lines.push("Last check: " + status.checkedAt);
  return lines.join("\n");
}

// MVC-extension/core/mechanical-resolver.js
var copy = structuredClone;
var str = (x) => typeof x === "string" && x.trim().length > 0;
var object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
var list = (x) => Array.isArray(x) && x.every(str);
var group = (rows2, key2) => {
  const map = /* @__PURE__ */ new Map();
  for (const row of rows2) {
    const k = key2(row);
    if (k == null) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  return map;
};
var one = (map, key2) => map.get(key2)?.length === 1 ? map.get(key2)[0] : null;
var types = new Set("Normal Fire Water Electric Grass Ice Fighting Poison Ground Flying Psychic Bug Rock Ghost Dragon Dark Steel Fairy".split(" "));
var curves = /* @__PURE__ */ new Set(["Erratic", "Fast", "Medium Fast", "Medium Slow", "Slow", "Fluctuating"]);
var blockedAbility = (id2) => /^(unresolved|retired):/.test(id2);
var zMove = (row) => row?.origin === "original_z" || row?.tags?.includes("z-move");
var nameslug = (row) => str(row?.name) ? slug(row.name) : null;
var equalArray = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
function createMechanicalResolver({ snapshot, references, pinnedSnapshot = null, source = "live-candidate" }) {
  if (!["live-candidate", "frozen"].includes(source)) throw Error("Unknown mechanical resolution source.");
  const s = copySnapshotEnvelope(snapshot);
  if (source === "frozen" && pinnedSnapshot == null) pinnedSnapshot = s;
  if (pinnedSnapshot?.schema !== s.schema || pinnedSnapshot?.campaign !== s.campaign || pinnedSnapshot?.baseline !== s.baseline || !Array.isArray(pinnedSnapshot.moves) || !Array.isArray(pinnedSnapshot.forms))
    throw Error("Verified pinned snapshot required.");
  const refs = copy(references);
  const forms = new Map(s.forms.map((r) => [r.id, r])), abilities = new Map(s.abilities.map((r) => [r.id, r]));
  const registry = new Map(s.moves.map((r) => [r.id, r]));
  const abilityNames = group(s.abilities.filter((a) => !blockedAbility(a.id)), (a) => str(a.name) ? a.name : null);
  const formNames = group(s.forms, (r) => str(r.form) ? r.form : null);
  const registryNames = group(s.moves, nameslug);
  const canonical3 = group(s.canonicalClassifications, (r) => Number.isSafeInteger(r?.id) && r.id > 0 ? "pokemon:" + r.id : null);
  const canonicalNames = group(s.canonicalClassifications, nameslug);
  const learnsets = group(s.learnsets, (r) => str(r?.formId) ? r.formId : null);
  const pinnedMoves = new Map(pinnedSnapshot.moves.map((r) => [r.id, copy(r)]));
  const pinnedZCanon = new Set((pinnedSnapshot.canonicalClassifications ?? []).filter(zMove).map((r) => "pokemon:" + r.id));
  const pinnedNames = group([...pinnedMoves.values()], nameslug);
  const pinnedGrowth = new Map(pinnedSnapshot.forms.map((r) => [r.id, { explicit: r.effective?.growth ?? r.growth ?? null, origin: r.origin ?? null }]));
  const priorStoneLinks = group(pinnedSnapshot.forms.filter((r) => str(r.stone)).map((r) => ({ id: r.id, stone: r.stone })), (r) => slug(r.stone));
  const growthSources = group(refs.growth.entries ?? [], (r) => str(r.id) ? r.id : null);
  const rawItems = group(refs.items, (r) => str(r.id) ? r.id : null);
  const validTags = (r) => list(r.tags) || Array.isArray(r.tags) && r.tags.length === 0;
  const validCanonical = (r) => r && Number.isSafeInteger(r.id) && r.id > 0 && str(r.name) && validTags(r) && str(nameslug(r)) && canonical3.get("pokemon:" + r.id)?.length === 1 && canonicalNames.get(nameslug(r))?.length === 1;
  const validRegistry = (r) => str(r.name) && str(nameslug(r)) && validTags(r) && r.mechanicsStatus === "approved" && registryNames.get(nameslug(r))?.length === 1;
  const rawRestricted = (Array.isArray(s.rawMoveRegistry?.moves) ? s.rawMoveRegistry.moves : []).filter((r) => r?.mechanicsStatus && r.mechanicsStatus !== "approved");
  const unapprovedRaw = group(rawRestricted, nameslug);
  const unapprovedRawIds = group(rawRestricted, (r) => str(r.id) ? r.id : null);
  const normalized = buildReferences({
    forms: s.forms.filter((r) => str(r.stone)),
    canonicalClassifications: s.canonicalClassifications.filter(validCanonical),
    moves: s.moves.filter(validRegistry)
  }, refs);
  const ownership = group([...normalized.items.values()], (r) => str(r.ownershipId) ? r.ownershipId : null);
  const metadata = { source, versions: copy(s.versions), schema: s.schema, campaign: s.campaign, baseline: s.baseline, readOnly: true };
  const result = (kind, id2, status, fields = {}) => ({ kind, id: id2, status, source, executionReady: false, ...fields });
  const missing = (kind, id2, fields = {}) => result(kind, id2, "missing", fields);
  function getAbility(id2) {
    const r = abilities.get(id2);
    if (!r) return missing("ability", id2);
    const status = blockedAbility(id2) ? "restricted" : !str(r.name) || !str(r.definition) ? "partial" : "resolved";
    return result("ability", id2, status, {
      record: r,
      provenance: "MVE ability registry",
      assignmentEligible: !blockedAbility(id2) && str(r.name) && abilityNames.get(r.name)?.length === 1,
      executionReady: false
    });
  }
  function resolveAbilityName(name) {
    if (!str(name)) return missing("ability-name", name);
    const matches = abilityNames.get(name) ?? [];
    if (matches.length > 1) return result("ability-name", name, "conflict", { matches: matches.map((r) => r.id) });
    if (Object.hasOwn(s.aliases, name)) {
      const target = s.aliases[name], row = one(abilityNames, target);
      return result("ability-name", name, "alias-review", {
        targetName: target,
        targetId: row?.id ?? null,
        exactId: matches[0]?.id ?? null,
        requiresApproval: true
      });
    }
    if (matches.length === 1) return result("ability-name", name, "resolved", { abilityId: matches[0].id });
    const retired = s.abilities.filter((a) => a.name === name && blockedAbility(a.id));
    return retired.length ? result("ability-name", name, "restricted", { matches: retired.map((r) => r.id) }) : missing("ability-name", name);
  }
  function getGrowth(id2) {
    const f = forms.get(id2);
    if (!f) return missing("growth", id2);
    const explicit = f.effective?.growth ?? f.growth;
    const baseline = Object.hasOwn(normalized.growth, id2) ? normalized.growth[id2] : null;
    const evidence = one(growthSources, id2);
    const prior = pinnedGrowth.get(id2);
    const provenance = {
      candidate: explicit == null ? null : "MVE form data",
      frozen: baseline == null ? null : "MVC approved bundled growth mapping",
      frozenEvidence: evidence?.source ?? null
    };
    if (explicit == null && prior && (prior.explicit != null || prior.origin !== (f.origin ?? null)))
      return result("growth", id2, "conflict", {
        value: null,
        candidate: null,
        pinned: baseline,
        provenance,
        requiresApproval: true,
        reason: "Prior MVE growth field or inherited origin changed; no automatic fallback"
      });
    if (explicit != null && !curves.has(explicit)) return result("growth", id2, "conflict", { value: null, candidate: explicit, pinned: baseline, provenance });
    if (baseline != null && !curves.has(baseline)) return result("growth", id2, "conflict", { value: null, candidate: explicit ?? null, pinned: baseline, provenance });
    if (explicit != null && baseline != null && explicit !== baseline)
      return result("growth", id2, "conflict", { value: null, candidate: explicit, pinned: baseline, provenance, requiresApproval: true });
    const value = explicit ?? baseline;
    return value == null ? missing("growth", id2, { value: null, provenance }) : result("growth", id2, "resolved", { value, candidate: explicit ?? null, pinned: baseline, provenance });
  }
  function getEvolutions(id2) {
    const f = forms.get(id2);
    if (!f) return missing("evolutions", id2);
    const rows2 = f.effective?.evo ?? f.evo;
    if (rows2 == null) return result("evolutions", id2, "unavailable", {
      links: [],
      referenceText: f.mechanic ?? null,
      provenance: "MVE; no structured evolution record",
      executionReady: false
    });
    if (!Array.isArray(rows2)) return result("evolutions", id2, "conflict", { links: [], executionReady: false });
    const links = rows2.map((row) => {
      if (!Array.isArray(row) || row.length !== 2 || !row.every(str)) return { status: "invalid", raw: row };
      const [name, method] = row, target = one(formNames, name);
      return { name, method, targetId: target?.id ?? null, status: target && target.id !== id2 ? "resolved" : "unresolved" };
    });
    return result(
      "evolutions",
      id2,
      links.some((l) => l.status !== "resolved") ? "partial" : "resolved",
      { links, provenance: "MVE structured evolution reference; method is text", executionReady: false }
    );
  }
  function getLearnset(id2) {
    if (!forms.has(id2)) return missing("learnset", id2);
    const rows2 = learnsets.get(id2) ?? [];
    if (rows2.length > 1) return result("learnset", id2, "conflict", { reason: "Duplicate learnset IDs", executionReady: false });
    const row = rows2[0];
    if (!row || row.data == null) return result("learnset", id2, "unavailable", { reason: row ? "Provider reports no embedded learnset" : "No exported learnset record", fallbackApplied: false, executionReady: false });
    if (!object(row.data) || !Array.isArray(row.data.rows)) return result("learnset", id2, "conflict", { reason: "Malformed embedded learnset", executionReady: false });
    return result("learnset", id2, "reference-only", {
      record: row.data,
      provenance: "MVE embedded Redux learnsets; reconciliation outstanding",
      fallbackApplied: false,
      executionReady: false
    });
  }
  const formCache = /* @__PURE__ */ new Map();
  function getForm(id2) {
    if (formCache.has(id2)) return formCache.get(id2);
    const f = forms.get(id2);
    if (!f) return missing("form", id2);
    const issues = [];
    let audited;
    try {
      audited = auditForms({ forms: [f], abilities: s.abilities }).get(id2);
    } catch {
      return result("form", id2, "conflict", { record: f, issues: ["Malformed form/slot structure"], executionReady: false });
    }
    const special = !f.effective, overlay = id2 === "form:reduxpetreon";
    const e = audited.effective;
    const rawTypes = f.effective?.types ?? f.types;
    const typing = typeof rawTypes === "string" ? rawTypes.split("/").map((t) => t.trim()) : rawTypes;
    const typed = Array.isArray(typing) && typing.length >= 1 && typing.length <= 2 && new Set(typing).size === typing.length && typing.every((t) => types.has(t));
    if (!typed) issues.push("Unresolved typing.");
    const slotIssues = audited.issues.filter((x) => /ability|passive|main slots/i.test(x));
    if (!special && !overlay && (!Array.isArray(f.passives) || !list(f.passives)))
      slotIssues.push("Missing or malformed fixed passive declaration.");
    if (!special && !overlay && (!list(f.effective.main) || !f.effective.main.length || !(f.effective.hidden === "" || str(f.effective.hidden))))
      slotIssues.push("Missing or malformed effective main / hidden slots.");
    issues.push(.../* @__PURE__ */ new Set([...audited.issues, ...slotIssues]));
    const stats2 = Array.isArray(e?.stats) && e.stats.length === 6 && e.stats.every((n) => Number.isInteger(n) && n > 0 && n <= 255) ? e.stats : null;
    const overlayDifferences = [];
    if (overlay) {
      const rawStats = f.effective?.stats ?? f.stats;
      if (!equalArray(rawStats, e.stats)) overlayDifferences.push("Base stats differ from the existing approved overlay.");
      const rawMain = f.effective?.main ?? (str(f.main) ? f.main.split(/\s*\/\s*/) : null);
      if (!equalArray(rawMain, e.main) || (f.effective?.hidden ?? f.hidden ?? null) !== e.hidden)
        overlayDifferences.push("Main/hidden slots differ from the existing approved overlay.");
      const rawPassive = f.passives ?? (f.passive === "None" ? [] : str(f.passive) ? [f.passive] : null);
      if (!equalArray(rawPassive, audited.passives)) overlayDifferences.push("Fixed passive differs from the existing approved overlay.");
    }
    const conditional = audited.byMain ? audited.slots.map((slot) => {
      const name = Object.hasOwn(audited.byMain, slot.name) ? audited.byMain[slot.name] : null;
      return { mainAbilityId: slot.id, mainName: slot.name, passiveName: name, passiveAbilityId: one(abilityNames, name)?.id ?? null };
    }) : null;
    const growth = getGrowth(id2);
    const status = audited.eligibility === "temporary" || audited.eligibility === "restricted" ? "restricted" : issues.length || !stats2 || growth.status !== "resolved" ? "partial" : "resolved";
    const out = result("form", id2, status, {
      name: f.form,
      speciesRef: id2,
      formRef: id2,
      origin: f.origin ?? null,
      group: f.group ?? null,
      record: f,
      stats: stats2,
      types: typed ? typing : null,
      mainSlots: audited.slots,
      passiveSlots: audited.passiveSlots,
      passiveMode: conditional ? "conditional" : audited.passives.length === 0 ? "none" : "fixed",
      conditionalPassives: conditional,
      legacyEligibility: audited.eligibility,
      slotIntegrity: slotIssues.length === 0,
      growth,
      issues,
      overlayDifferences,
      provenance: {
        record: "MVE snapshot",
        stats: overlay ? "MVC approved Petreon compatibility overlay" : "MVE snapshot",
        typing: "MVE snapshot",
        abilitySlots: overlay ? "MVC approved Petreon compatibility overlay" : special ? "MVE special form slot strings" : "MVE effective slots"
      },
      executionReady: false
    });
    formCache.set(id2, out);
    return out;
  }
  function getPassive(id2, mainAbilityId) {
    const f = getForm(id2);
    if (!f.mainSlots) return missing("passive", id2, { reason: "No resolved form slots" });
    if (!str(mainAbilityId) || !f.mainSlots.some((slot) => slot.id === mainAbilityId))
      return result("passive", id2, "conflict", { reason: "Select an exact eligible main ability ID", mainAbilityId: mainAbilityId ?? null });
    if (!f.slotIntegrity) return result("passive", id2, "conflict", { reason: "Unresolved form slots" });
    const eligibility = f.legacyEligibility;
    if (f.passiveMode === "conditional") {
      const match = f.conditionalPassives.find((x) => x.mainAbilityId === mainAbilityId);
      return match?.passiveAbilityId ? result("passive", id2, "resolved", { mode: "conditional", mainAbilityId, passiveAbilityId: match.passiveAbilityId, legacyEligibility: eligibility }) : result("passive", id2, "conflict", { mode: "conditional", mainAbilityId, reason: "Missing conditional assignment" });
    }
    if (f.passiveMode === "none") return result("passive", id2, "resolved", { mode: "none", mainAbilityId, passiveAbilityId: null, legacyEligibility: eligibility });
    if (f.passiveSlots.length !== 1 || !f.passiveSlots[0].id) return result("passive", id2, "conflict", { reason: "Unresolved fixed passive" });
    return result("passive", id2, "resolved", { mode: "fixed", mainAbilityId, passiveAbilityId: f.passiveSlots[0].id, legacyEligibility: eligibility });
  }
  function getMove(id2) {
    const canonRows = canonical3.get(id2) ?? [], direct = registry.get(id2);
    const canon = canonRows.length === 1 ? canonRows[0] : direct ? one(canonicalNames, nameslug(direct)) : null;
    if (canonRows.length > 1 || direct && canonicalNames.get(nameslug(direct))?.length > 1 || direct && canon && nameslug(direct) !== nameslug(canon))
      return result("move", id2, "conflict", { reason: "Ambiguous canonical identity", executionReady: false });
    if (!direct && !canon) {
      if (unapprovedRawIds.has(id2)) return result("move", id2, "restricted", { reason: "Unapproved raw registry record", records: unapprovedRawIds.get(id2), executionReady: false });
      return missing("move", id2, { priorRecord: pinnedMoves.get(id2) ?? null, executionReady: false });
    }
    const nameKey = nameslug(direct ?? canon);
    const registered = registryNames.get(nameKey) ?? [];
    const reg = direct ?? (registered.length === 1 ? registered[0] : null);
    const prior = pinnedNames.get(nameKey) ?? [];
    const missingPrior = prior.filter((r) => !registry.has(r.id) || nameslug(registry.get(r.id)) !== nameKey);
    const fields = {
      canonicalId: canon ? "pokemon:" + canon.id : null,
      registryId: reg?.id ?? null,
      canonicalRecord: canon,
      registryRecord: reg,
      executionReady: false
    };
    if (!direct && missingPrior.length)
      return result("move", id2, "conflict", { ...fields, reason: "Previously approved move override missing or remapped; no fallback", priorIds: missingPrior.map((r) => r.id) });
    if (registered.length > 1 || canon && !validCanonical(canon) || reg && !validRegistry(reg) || canon && reg && String(reg.origin).startsWith("original_"))
      return result("move", id2, "conflict", { ...fields, reason: "Ambiguous, malformed or unapproved move record; no fallback" });
    if (reg && unapprovedRawIds.has(reg.id))
      return result("move", id2, "conflict", { ...fields, reason: "Approved and unapproved records disagree for the same ID; no fallback" });
    if (!reg && (unapprovedRaw.get(nameKey)?.length ?? 0) > 0)
      return result("move", id2, "restricted", { ...fields, reason: "Unapproved registry entry; no automatic fallback" });
    const record = reg ?? canon;
    const priorZ = canon && pinnedZCanon.has("pokemon:" + canon.id) || prior.some(zMove);
    if (priorZ && !zMove(record) && !zMove(canon))
      return result("move", id2, "conflict", { ...fields, reason: "Previously identified Z-Move classification missing; no persistent PP fallback" });
    const persistent = !zMove(record) && !zMove(canon) && record.name !== "Struggle";
    const normalizedMove = normalized.moves.get(reg?.id ?? id2);
    const originalMissingPP = reg?.pp == null && String(reg?.origin).startsWith("original_");
    const pp = persistent && !originalMissingPP && Number.isInteger(normalizedMove?.pp) && normalizedMove.pp >= 1 && normalizedMove.pp <= 64 ? normalizedMove.pp : null;
    const status = reg && !reg.catalogOnly ? persistent && pp == null ? "partial" : "resolved" : "reference-only";
    return result("move", id2, status, {
      ...fields,
      record,
      tags: record.tags,
      pp,
      persistentSlotReference: pp != null,
      reason: !persistent ? "Z-Move or Struggle is excluded from ordinary persistent move slots" : pp == null ? "No validated PP reference" : null,
      identity: nameKey,
      provenance: {
        definition: reg ? "MVE approved move registry" : null,
        classification: record.classificationSource ?? null,
        pp: pp == null ? null : reg?.pp != null ? "MVE approved move registry" : "MVC bundled PP reference"
      },
      requiresRemapReview: missingPrior.length > 0
    });
  }
  function getItem(id2) {
    if (!str(id2)) return missing("item", id2);
    const key2 = id2.replace(/^item:/, "");
    const record = normalized.items.get(key2);
    if (!record) {
      const variants = ownership.get(key2);
      return variants?.length ? result("item", id2, "ownership-reference", {
        ownershipId: key2,
        variants: variants.map((r) => r.id),
        provenance: "MVC bundled Z-Crystal ownership normalization",
        executionReady: false
      }) : missing("item", id2);
    }
    const raw = one(rawItems, key2);
    const prior = (priorStoneLinks.get(key2) ?? []).map((f) => f.id);
    const changed = prior.filter((id3) => !record.formIds?.includes(id3));
    return result("item", id2, "reference-only", {
      itemId: key2,
      record,
      rawRecord: raw,
      provenance: {
        reference: raw ? "MVC bundled item reference" : "MVE snapshot-derived Mega Stone",
        formLinks: "MVE candidate stone associations",
        availability: "unverified"
      },
      removedPriorFormLinks: changed,
      executionReady: false
    });
  }
  const handlers = {
    form: getForm,
    ability: getAbility,
    "ability-name": resolveAbilityName,
    move: getMove,
    item: getItem,
    growth: getGrowth,
    evolutions: getEvolutions,
    learnset: getLearnset
  };
  return Object.freeze({
    getMetadata: () => copy(metadata),
    lookup: (kind, id2) => {
      if (!Object.hasOwn(handlers, kind)) throw Error("Unknown lookup type");
      return copy(handlers[kind](id2));
    },
    getForm: (id2) => copy(getForm(id2)),
    getAbility: (id2) => copy(getAbility(id2)),
    resolveAbilityName: (name) => copy(resolveAbilityName(name)),
    getPassive: (id2, main) => copy(getPassive(id2, main)),
    getMove: (id2) => copy(getMove(id2)),
    getItem: (id2) => copy(getItem(id2)),
    getGrowth: (id2) => copy(getGrowth(id2)),
    getEvolutions: (id2) => copy(getEvolutions(id2)),
    getLearnset: (id2) => copy(getLearnset(id2))
  });
}

// MVC-extension/core/mechanical-diagnostics.js
var REPORT_SCHEMA = "mvc.diagnostics/1";
var COMPARISON_SCHEMA = "mvc.comparison/1";
var copy2 = structuredClone;
var object2 = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
var str2 = (x) => typeof x === "string" && x.trim().length > 0;
var stable = (x) => str2(x) && /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9_-]*$/.test(x);
var sort = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var key = (x) => JSON.stringify(x, null, 0);
function canonical2(x) {
  if (Array.isArray(x)) return x.map(canonical2);
  if (object2(x)) return Object.fromEntries(Object.keys(x).sort(sort).map((k) => [k, canonical2(x[k])]));
  return x;
}
var equal2 = (a, b) => key(canonical2(a)) === key(canonical2(b));
var formId = (x) => stable(x) && /^(alola|form):/.test(x);
var abilityId = (x) => stable(x) && (/^(mve|retired|unresolved):/.test(x) || /^pokemon:[1-9]\d*$/.test(x));
var moveId = (x) => stable(x) && (/^(mve|pokeapi):/.test(x) || /^pokemon:[1-9]\d*$/.test(x));
var tables = [
  ["forms", (r) => r.id, formId, (r) => r.form],
  ["abilities", (r) => r.id, abilityId, (r) => r.name],
  ["moves", (r) => r.id, moveId, (r) => r.name],
  ["canonicalClassifications", (r) => String(r.id), (r) => /^[1-9]\d*$/.test(r) && Number(r) <= 742, (r) => r.name],
  ["learnsets", (r) => r.formId, formId, () => null],
  ["rawMoveRegistry.moves", (r) => r.id, moveId, (r) => r.name]
];
function rows(s, name) {
  return name === "rawMoveRegistry.moves" ? s.rawMoveRegistry?.moves : s[name];
}
function collector() {
  const entries = [];
  return {
    entries,
    add(severity, code, scope, message, ids = [], detail = null) {
      entries.push({ severity, code, scope, message, recordIds: [...new Set(ids)].sort(sort), ...detail == null ? {} : { detail } });
    },
    counts() {
      return Object.fromEntries(["info", "warning", "restriction", "fatal"].map((s) => [s, entries.filter((e) => e.severity === s).length]));
    }
  };
}
function baseReport(d) {
  return {
    schema: REPORT_SCHEMA,
    comparisonSchema: COMPARISON_SCHEMA,
    readOnly: true,
    executionReady: false,
    admission: "unavailable",
    comparison: null,
    fingerprints: null,
    diagnostics: d.entries
  };
}
function finish(report, d) {
  report.counts = d.counts();
  return report;
}
function connectionDiagnostic(state, message) {
  const d = collector(), out = baseReport(d);
  const fatal = ["incompatible_provider", "invalid_snapshot", "incompatible_snapshot", "invalid_packs"].includes(state);
  d.add(fatal ? "fatal" : "restriction", "connection." + state, "provider", message);
  out.admission = fatal ? "rejected" : "unavailable";
  out.connectionState = state;
  return finish(out, d);
}
function validateTables(s, d) {
  for (const [name, getId, valid] of tables) {
    const list2 = rows(s, name);
    if (name === "rawMoveRegistry.moves" && s.rawMoveRegistry === null) {
      d.add("restriction", "raw_registry_missing", name, "No raw registry evidence; move reconciliation unavailable.");
      continue;
    }
    if (!Array.isArray(list2)) {
      d.add("fatal", "table_missing", name, "Required record array is absent or malformed.");
      continue;
    }
    if (["forms", "abilities", "moves", "canonicalClassifications"].includes(name) && !list2.length)
      d.add("fatal", "table_empty", name, "Required record array is empty.");
    const seen = /* @__PURE__ */ new Set(), duplicates = [], invalid = [];
    for (const [i, r] of list2.entries()) {
      const id2 = object2(r) ? getId(r) : null;
      if (!valid(id2) || name === "canonicalClassifications" && !Number.isSafeInteger(r?.id)) {
        invalid.push(String(i));
        continue;
      }
      if (seen.has(id2)) duplicates.push(id2);
      seen.add(id2);
    }
    if (invalid.length) d.add("fatal", "invalid_identifier", name, "Invalid stable identifiers at row indices.", invalid);
    if (duplicates.length) d.add("fatal", "duplicate_identifier", name, "Duplicate stable identifiers make resolution ambiguous.", duplicates);
  }
}
function validateEnvelope(s, d) {
  if (!object2(s)) {
    d.add("fatal", "snapshot_invalid", "snapshot", "Expected a snapshot object.");
    return;
  }
  for (const [k, expected] of [["schema", "mvc.snapshot/1"], ["campaign", "UBS/UFM"], ["baseline", 7]]) {
    if (s[k] !== expected) d.add("fatal", "incompatible_" + k, "snapshot", "Unsupported " + k + ".", [], { expected, actual: s[k] ?? null });
  }
  if (!object2(s.versions) || !["alola", "abilities", "moves"].every((k) => str2(s.versions[k])))
    d.add("fatal", "pack_versions_missing", "versions", "Missing required pack versions.");
  else for (const k of ["alola", "abilities", "moves"]) {
    if (!/^(?:Alola )?\d+\.\d+(?:\.\d+)*(?:[ ._-][A-Za-z0-9][A-Za-z0-9 ._-]*)?$/.test(s.versions[k]))
      d.add("fatal", "pack_version_invalid", "versions", "Malformed pack version.", [k], s.versions[k]);
  }
  if (s.rules?.offense?.id !== "offense-rule" || s.rules?.offense?.mode !== "additive-independent")
    d.add("fatal", "offense_rule_incompatible", "rules", "Required additive Offense Rule contract missing or changed.");
  if (!Array.isArray(s.rules?.ability) || !s.rules.ability.every(str2) || !object2(s.rules?.move))
    d.add("fatal", "rule_structure", "rules", "Required ability or move rules missing or malformed.");
  if (s.rawMoveRegistry != null && (!object2(s.rawMoveRegistry) || s.rawMoveRegistry.version !== s.versions?.moves))
    d.add("fatal", "raw_registry_version_mismatch", "rawMoveRegistry", "Raw move registry version does not match the snapshot declaration.");
  if (s.rawMoveRegistry != null && s.rawMoveRegistry.max_canonical_move_id !== 742)
    d.add("fatal", "canonical_baseline_mismatch", "rawMoveRegistry", "Raw registry canonical baseline is not USUM (742).");
  validateTables(s, d);
  if (!object2(s.aliases) || Object.values(s.aliases).some((x) => !str2(x)) || !Array.isArray(s.warnings) || !s.warnings.every(str2))
    d.add("fatal", "snapshot_structure", "snapshot", "Invalid aliases or warnings structure.");
}
function comparisonProjection(s) {
  const p = copy2(s);
  delete p.versions;
  if (p.rawMoveRegistry) delete p.rawMoveRegistry.version;
  for (const [name, getId] of tables) {
    const list2 = rows(p, name);
    if (Array.isArray(list2)) list2.sort((a, b) => sort(getId(a), getId(b)));
  }
  return p;
}
function changes(old, newer) {
  return [.../* @__PURE__ */ new Set([...Object.keys(old), ...Object.keys(newer)])].sort(sort).filter((k) => !equal2(old[k], newer[k])).map((k) => ({
    field: k,
    before: old[k] ?? null,
    after: newer[k] ?? null,
    beforePresent: Object.hasOwn(old, k),
    afterPresent: Object.hasOwn(newer, k)
  }));
}
function compareSnapshots(pinned, candidate, identical) {
  const records = {}, remapReview = [];
  for (const [name, getId, , getName] of tables) {
    const a = new Map((rows(pinned, name) ?? []).map((r) => [getId(r), r]));
    const b = new Map((rows(candidate, name) ?? []).map((r) => [getId(r), r]));
    const added = [...b.keys()].filter((id2) => !a.has(id2)).sort(sort);
    const removed = [...a.keys()].filter((id2) => !b.has(id2)).sort(sort);
    const modified = [...a.keys()].filter((id2) => b.has(id2) && !equal2(a.get(id2), b.get(id2))).sort(sort).map((id2) => ({ id: id2, changes: changes(a.get(id2), b.get(id2)) }));
    records[name] = { added, removed, modified };
    if (name === "rawMoveRegistry.moves") continue;
    for (const id2 of removed) {
      const oldName = getName(a.get(id2));
      if (!str2(oldName)) continue;
      const alias = name === "abilities" && Object.hasOwn(candidate.aliases, oldName) ? candidate.aliases[oldName] : null;
      const matches = [...b.keys()].filter((x) => getName(b.get(x)) === oldName || alias != null && alias === getName(b.get(x))).sort(sort);
      if (matches.length) remapReview.push({ table: name, from: id2, candidates: matches, evidence: alias ? "exact-name or explicit alias" : "exact-name", requiresApproval: true });
    }
  }
  const extras = (s) => {
    const p = comparisonProjection(s);
    for (const [n] of tables) if (n !== "rawMoveRegistry.moves") delete p[n];
    if (p.rawMoveRegistry) delete p.rawMoveRegistry.moves;
    return p;
  };
  const otherChanges = changes(extras(pinned), extras(candidate));
  const versionChanges = changes(pinned.versions, candidate.versions);
  const totals = Object.values(records).reduce((t, r) => ({ added: t.added + r.added.length, removed: t.removed + r.removed.length, modified: t.modified + r.modified.length }), { added: 0, removed: 0, modified: 0 });
  const flags = {
    ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v > 0])),
    otherChanges: otherChanges.length > 0,
    versionChanges: versionChanges.length > 0,
    remapReview: remapReview.length > 0
  };
  const classification = identical ? "identical" : flags.remapReview ? "remap-review" : flags.removed ? "removed" : flags.modified || flags.otherChanges ? "modified" : flags.added ? "additive" : flags.versionChanges ? "metadata-only" : "equivalent-record-order";
  return {
    classification,
    requiresReview: !identical,
    totals,
    flags,
    records,
    versionChanges,
    otherChanges,
    remapReview,
    note: "Comparison describes data, not migration authorization. Raw-registry rows are counted separately from normalized rows."
  };
}
function referenceDiagnostics(s, pinned, refs, d) {
  const r = createMechanicalResolver({ snapshot: s, references: refs, pinnedSnapshot: pinned, source: "live-candidate" });
  const buckets = /* @__PURE__ */ new Map();
  function mark(severity, code, scope, message, id2) {
    const k = key([severity, code, scope, message]);
    if (!buckets.has(k)) buckets.set(k, { severity, code, scope, message, ids: [] });
    buckets.get(k).ids.push(id2);
  }
  const formIds = new Set(s.forms.map((x) => x.id));
  for (const f of s.forms) {
    const x = r.getForm(f.id);
    if (!str2(f.form)) mark("restriction", "form_name_invalid", "forms", "Form name is absent or malformed.", f.id);
    if (f.stone != null && !str2(f.stone)) mark("restriction", "stone_invalid", "items", "Malformed stone association.", f.id);
    const main = (x.mainSlots ?? []).filter((slot) => slot.id);
    if (new Set(main.map((slot) => slot.id)).size !== main.length)
      mark("restriction", "duplicate_ability_slot", "forms", "Main/hidden ability slots contain duplicate identities.", f.id);
    if (f.byMain != null && (!object2(f.byMain) || Object.keys(f.byMain).some((n) => !main.some((slot) => slot.name === n))))
      mark("restriction", "conditional_passive_invalid", "forms", "Conditional passive mapping has a malformed or ineligible main ability key.", f.id);
    if (x.status !== "resolved") mark("restriction", "form_" + x.status, "forms", "Form is not fully resolved or is restricted by existing eligibility rules.", f.id);
    for (const issue of x.issues ?? []) mark("restriction", "form_reference", "forms", issue, f.id);
    if (x.overlayDifferences?.length) mark("warning", "approved_overlay_difference", "forms", "MVE raw record differs from approved MVC compatibility overlay; no replacement applied.", f.id);
    if (!x.slotIntegrity) mark("restriction", "slot_integrity", "forms", "Main, hidden or passive assignments require review.", f.id);
    if (x.growth?.status !== "resolved") mark("restriction", "growth_unresolved", "growth", "Growth curve unresolved or conflicting with pinned mapping.", f.id);
    const evo = r.getEvolutions(f.id);
    if (["partial", "conflict"].includes(evo.status)) mark("restriction", "evolution_reference", "evolutions", "Unresolved or invalid evolution target.", f.id);
    if (evo.status === "unavailable") mark("info", "evolution_unavailable", "evolutions", "No structured evolution data; no inference applied.", f.id);
  }
  for (const a of s.abilities) {
    const x = r.getAbility(a.id);
    if (x.status !== "resolved" || !x.assignmentEligible) mark("restriction", "ability_" + x.status, "abilities", "Ability is retired, incomplete, or not uniquely assignable.", a.id);
  }
  for (const name of Object.keys(s.aliases)) {
    const x = r.resolveAbilityName(name);
    mark(x.targetId ? "warning" : "restriction", "alias_review", "aliases", x.targetId ? "Alias mapping requires explicit approval." : "Alias target missing, retired or ambiguous.", name);
  }
  for (const id2 of [...s.moves.map((x) => x.id), ...s.canonicalClassifications.map((x) => "pokemon:" + x.id)]) {
    const x = r.getMove(id2);
    if (["partial", "conflict", "restricted", "missing"].includes(x.status) || !x.persistentSlotReference && x.reason === "No validated PP reference")
      mark("restriction", "move_reference", "moves", x.reason ?? "Move reference unresolved.", id2);
  }
  const present = new Set(s.canonicalClassifications.map((x) => x.id));
  for (let i = 1; i <= 742; i++) if (!present.has(i)) mark("restriction", "canonical_move_missing", "moves", "Canonical classification record missing; no substitution.", "pokemon:" + i);
  const raw = new Map((s.rawMoveRegistry?.moves ?? []).map((x) => [x.id, x]));
  if (s.rawMoveRegistry && !equal2(s.rules.move, s.rawMoveRegistry.rules))
    d.add("restriction", "registry_rules_conflict", "rules", "Snapshot move rules disagree with the raw move registry; review before activation.");
  const moveNames = /* @__PURE__ */ new Map();
  for (const m of [...s.canonicalClassifications, ...s.moves]) {
    if (!str2(m.name)) continue;
    const name = slug(m.name), id2 = typeof m.id === "number" ? "pokemon:" + m.id : m.id;
    if (!moveNames.has(name)) moveNames.set(name, []);
    moveNames.get(name).push(id2);
  }
  if (s.rawMoveRegistry) {
    const mechanics = ["name", "origin", "type", "category", "power", "accuracy", "pp", "priority", "description", "mechanicsStatus", "classification", "effect", "flags", "hitCount"];
    for (const m of s.moves) {
      const prior = raw.get(m.id);
      if (!prior || mechanics.some((k) => !equal2(m[k], prior[k])) || !Array.isArray(prior.tags) || !Array.isArray(m.tags) || prior.tags.some((t) => !m.tags.includes(t)))
        mark("restriction", "registry_conflict", "moves", "Normalized registry and raw mechanics disagree or raw record missing.", m.id);
    }
    const ids = new Set(s.moves.map((m) => m.id));
    for (const m of raw.values()) if (m.mechanicsStatus === "approved" && !ids.has(m.id))
      mark("restriction", "approved_move_missing", "moves", "Approved raw move absent from normalized registry.", m.id);
  }
  for (const row of s.learnsets) {
    const id2 = row.formId;
    if (!formIds.has(id2)) {
      mark("restriction", "orphan_learnset", "learnsets", "Learnset references a missing form.", id2);
      continue;
    }
    const x = r.getLearnset(id2);
    if (x.status === "unavailable") mark("info", "learnset_missing", "learnsets", "No embedded learnset; no canonical fallback.", id2);
    else if (x.status === "conflict") mark("restriction", "learnset_invalid", "learnsets", "Malformed embedded learnset.", id2);
    else {
      mark("restriction", "redux_reconciliation", "learnsets", "Embedded Redux learnset is reference-only; reconciliation against V1.5.2 outstanding.", id2);
      if (x.record.rows.some((m) => !object2(m) || !str2(m.name) || !str2(m.method) || !(m.level === null || Number.isInteger(m.level) && m.level >= 1 && m.level <= 100)))
        mark("restriction", "learnset_row_invalid", "learnsets", "Malformed learnset row.", id2);
      const unresolved = x.record.rows.filter((m) => str2(m?.name) && !(moveNames.get(slug(m.name)) ?? []).some((mid) => {
        const move = r.getMove(mid);
        return ["resolved", "reference-only"].includes(move.status);
      })).map((m) => m.name);
      if (unresolved.length) d.add("restriction", "learnset_move_unresolved", "learnsets", "Learnset includes unresolved move names; no fallback.", [id2], [...new Set(unresolved)].sort(sort));
    }
  }
  for (const f of s.forms) if (str2(f.stone)) {
    const id2 = slug(f.stone);
    const x = r.getItem(id2);
    if (x.status === "missing") mark("restriction", "stone_reference", "items", "Form stone association does not resolve.", f.id);
  }
  for (const x of buckets.values()) d.add(x.severity, x.code, x.scope, x.message, x.ids);
  d.add("info", "provider_warnings", "snapshot", "Provider advisories are retained verbatim.", [], s.warnings);
  d.add("info", "execution_deferred", "snapshot", "All live records are read-only. Existing references, economy and committed saves are pinned.");
}
function createCandidateDiagnostics({ pinnedSnapshot, references, economy, pinnedBinding, pinnedEconomyHash }) {
  const frozen = copySnapshotEnvelope(pinnedSnapshot), refs = copy2(references), econ = copy2(economy);
  const proof = Promise.all([
    fingerprint(frozen),
    fingerprint({ snapshot: frozen, references: refs }),
    fingerprint(econ),
    fingerprint({ schema: COMPARISON_SCHEMA, snapshot: comparisonProjection(frozen), references: refs, economy: econ })
  ]);
  return async function diagnose(input) {
    const d = collector(), report = baseReport(d);
    let s;
    try {
      s = copy2(input);
    } catch {
      d.add("fatal", "snapshot_isolation", "snapshot", "Snapshot cannot be isolated.");
      report.admission = "rejected";
      return finish(report, d);
    }
    validateEnvelope(s, d);
    if (d.counts().fatal === 0) try {
      s = copySnapshotEnvelope(s);
    } catch (e) {
      d.add("fatal", "snapshot_structure", "snapshot", e.message);
    }
    if (d.counts().fatal) {
      report.admission = "rejected";
      report.connectionState = d.entries.some((x) => x.code.startsWith("incompatible_") || x.code === "offense_rule_incompatible" || x.code === "canonical_baseline_mismatch") ? "incompatible_snapshot" : "invalid_snapshot";
      return finish(report, d);
    }
    report.versions = copy2(s.versions);
    report.recordCounts = Object.fromEntries(tables.map(([name]) => [name, rows(s, name)?.length ?? 0]));
    try {
      const [pinnedSnapshotHash, actualBinding, actualEconomy, pinnedComparisonHash] = await proof;
      const [snapshotHash, binding, comparisonHash] = await Promise.all([
        fingerprint(s),
        fingerprint({ snapshot: s, references: refs }),
        fingerprint({ schema: COMPARISON_SCHEMA, snapshot: comparisonProjection(s), references: refs, economy: econ })
      ]);
      report.fingerprints = {
        snapshotHash,
        binding,
        economyHash: actualEconomy,
        comparisonHash,
        pinnedSnapshotHash,
        pinnedBinding: actualBinding,
        pinnedEconomyHash: actualEconomy,
        pinnedComparisonHash
      };
      if (actualBinding !== pinnedBinding || actualEconomy !== pinnedEconomyHash) {
        d.add("fatal", "pinned_fingerprint_mismatch", "binding", "Frozen source/reference/economy proof does not match active gameplay binding.");
        report.admission = "rejected";
        report.connectionState = "invalid_snapshot";
        return finish(report, d);
      }
      report.comparison = compareSnapshots(frozen, s, binding === actualBinding);
      if (report.comparison.requiresReview) d.add("restriction", "binding_changed", "binding", "Candidate differs from the active binding; migration review required before activation.");
      if (report.comparison.versionChanges.length) d.add("warning", "pack_version_changed", "versions", "New version is not ratified by the v1 provider contract; review dependencies.");
      referenceDiagnostics(s, frozen, refs, d);
    } catch (e) {
      d.add("fatal", "diagnostic_failure", "snapshot", "Unable to validate candidate without guessing: " + e.message);
      report.admission = "rejected";
      report.connectionState = "invalid_snapshot";
      return finish(report, d);
    }
    report.admission = "inspectable";
    return finish(report, d);
  };
}
function inspectSaveBinding(save, report, active = null) {
  if (!save) return { status: "no-save" };
  const m = save.mechanics, p = report?.fingerprints;
  if (save.schema !== "mvc.save/1" || save.campaignId !== "UBS/UFM" || m?.baseline !== 7 || m?.snapshotSchema !== "mvc.snapshot/1")
    return { status: "incompatible-envelope" };
  if (!p) {
    if (active && m.economyHash !== active.economyHash) return { status: "economy-mismatch" };
    if (active && m.snapshotHash !== active.binding) return { status: "unrecognized-binding" };
    return { status: active ? "frozen-compatible-candidate-unavailable" : "candidate-unavailable", revision: save.revision };
  }
  if (m.economyHash !== p.pinnedEconomyHash) return { status: "economy-mismatch" };
  if (m.snapshotHash === p.pinnedBinding && report.admission === "inspectable")
    return { status: p.binding === m.snapshotHash ? "identical-binding" : "frozen-compatible-candidate-review", revision: save.revision };
  if (m.snapshotHash === p.pinnedBinding) return { status: "frozen-compatible-candidate-rejected", revision: save.revision };
  return { status: "unrecognized-binding", revision: save.revision };
}
function formatDiagnosticSummary(report) {
  if (!report) return "Not checked yet.";
  const c = report.counts, diff = report.comparison;
  return [
    "Candidate: " + report.admission,
    "Comparison: " + (diff?.classification ?? "unavailable"),
    "Diagnostic groups: " + c.fatal + " fatal | " + c.restriction + " restrictions | " + c.warning + " warnings | " + c.info + " notices",
    ...diff ? ["Record changes (including raw registry): " + diff.totals.added + " added, " + diff.totals.modified + " modified, " + diff.totals.removed + " removed"] : [],
    "Read-only. Each save retains its committed mechanical binding unless explicitly migrated."
  ].join("\n");
}

// MVC-extension/core/migration.js
var copy3 = structuredClone;
var check5 = (v, m) => {
  if (!v) throw Error(m);
};
var obj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
var equal3 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var hash = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
var sorted = (x) => Object.keys(x).sort();
var BUNDLE_SCHEMA = "mvc.bundle/1";
var PREVIEW_SCHEMA = "mvc.migration/1";
function createMechanicalBundles({ snapshot, references, economy, core, allowIntegrationFixture = false }) {
  const frozen = copySnapshotEnvelope(snapshot), refs = copy3(references), econ = copy3(economy);
  const pinnedBinding = core.snapshotHash, pinnedEconomyHash = core.economyHash;
  const baseline = Object.freeze({ snapshot: frozen, core });
  const diagnose = createCandidateDiagnostics({ pinnedSnapshot: frozen, references: refs, economy: econ, pinnedBinding, pinnedEconomyHash });
  const cache = /* @__PURE__ */ new Map();
  function bundleShape(b) {
    check5(obj(b) && b.schema === BUNDLE_SCHEMA && hash(b.binding) && b.economyHash === pinnedEconomyHash && obj(b.snapshot), "Invalid mechanical bundle");
  }
  function referenceGate(resolver, report, save) {
    const conflicts = new Set(report.diagnostics.filter((d) => d.code === "registry_conflict" || d.code === "approved_move_missing").flatMap((d) => d.recordIds));
    check5(!report.diagnostics.some((d) => d.code === "registry_rules_conflict"), "Conflicting move rule definitions");
    for (const p of Object.values(save.pokemon)) {
      const f = resolver.getForm(p.formRef);
      check5(f.status === "resolved" && f.legacyEligibility === "validated" && f.slotIntegrity && f.growth?.status === "resolved", "Unresolved migrated form: " + p.formRef);
      for (const id2 of [p.mainAbilityId, p.passiveAbilityId].filter(Boolean)) {
        const a = resolver.getAbility(id2);
        check5(a.status === "resolved" && a.assignmentEligible, "Unresolved migrated ability: " + id2);
      }
      for (const m of p.moves) {
        const r = resolver.getMove(m.moveId);
        check5(["resolved", "reference-only"].includes(r.status) && r.persistentSlotReference && !conflicts.has(r.registryId) && !conflicts.has(m.moveId), "Unresolved migrated move: " + m.moveId);
      }
    }
  }
  async function materialize(snapshotInput, expected = null) {
    const s = copySnapshotEnvelope(snapshotInput);
    if (Object.hasOwn(s, "integrationTest")) check5(allowIntegrationFixture === true && s.integrationTest?.schema === "mvc.integration-fixture/1" && s.integrationTest?.scenario === "hp-pp-f", "Integration fixture cannot enter a campaign save");
    const binding = await fingerprint({ snapshot: s, references: refs });
    check5(expected === null || expected === binding, "Mechanical bundle fingerprint mismatch");
    if (binding === pinnedBinding) return baseline;
    if (cache.has(binding)) return cache.get(binding);
    const report = await diagnose(s);
    check5(report.admission === "inspectable" && report.fingerprints.binding === binding, "Candidate failed mechanical validation");
    const raw = await createCore(s, refs, econ);
    check5(raw.snapshotHash === binding && raw.economyHash === pinnedEconomyHash, "Mechanical core fingerprint mismatch");
    const resolver = createMechanicalResolver({ snapshot: s, references: refs, pinnedSnapshot: frozen, source: "live-candidate" });
    const validateSave = (save) => {
      raw.validateSave(save);
      referenceGate(resolver, report, save);
      return true;
    };
    const guarded = Object.freeze({ ...raw, validateSave, openSession(initial, options) {
      validateSave(initial);
      const session = raw.openSession(initial, options);
      return Object.freeze({ ...session, execute(command) {
        const next = session.execute(command);
        validateSave(next);
        return next;
      } });
    } });
    const entry = Object.freeze({ snapshot: s, core: guarded });
    if (cache.size >= 2) cache.delete(cache.keys().next().value);
    cache.set(binding, entry);
    return entry;
  }
  async function getEntry(save, bundles = {}) {
    const binding = save?.mechanics?.snapshotHash;
    check5(hash(binding) && save.mechanics.economyHash === pinnedEconomyHash, "Incompatible mechanical binding");
    if (binding === pinnedBinding) return baseline;
    check5(Object.hasOwn(bundles, binding), "Historical mechanical bundle unavailable");
    const b = bundles[binding];
    bundleShape(b);
    check5(b.binding === binding, "Mechanical bundle key mismatch");
    const entry = await materialize(b.snapshot, binding);
    check5(equal3(save.mechanics.versions, entry.snapshot.versions) || Object.keys(entry.snapshot.versions).every((k) => save.mechanics.versions?.[k] === entry.snapshot.versions[k]) && Object.keys(save.mechanics.versions ?? {}).length === Object.keys(entry.snapshot.versions).length, "Mechanical pack version mismatch");
    return entry;
  }
  async function forSave(save, bundles) {
    return (await getEntry(save, bundles)).core;
  }
  async function validateImported(bundle, save) {
    bundleShape(bundle);
    check5(bundle.binding === save.mechanics?.snapshotHash, "Export mechanical binding mismatch");
    const entry = await materialize(bundle.snapshot, bundle.binding);
    entry.core.validateSave(save);
    return copy3(bundle);
  }
  function archive(entry) {
    return { schema: BUNDLE_SCHEMA, binding: entry.core.snapshotHash, economyHash: pinnedEconomyHash, snapshot: copy3(entry.snapshot) };
  }
  function mechanics(entry) {
    return { baseline: 7, snapshotSchema: entry.snapshot.schema, snapshotHash: entry.core.snapshotHash, economyHash: pinnedEconomyHash, versions: copy3(entry.snapshot.versions) };
  }
  async function plan(save, bundles, targetInput, decisions = {}) {
    check5(obj(decisions), "Migration choices must be a JSON object");
    const source = await getEntry(save, bundles);
    source.core.validateSave(save);
    const targetSnapshot = copySnapshotEnvelope(targetInput);
    const diff = await createCandidateDiagnostics({
      pinnedSnapshot: source.snapshot,
      references: refs,
      economy: econ,
      pinnedBinding: source.core.snapshotHash,
      pinnedEconomyHash
    })(targetSnapshot);
    const report = {
      schema: PREVIEW_SCHEMA,
      readOnly: true,
      saveId: save.saveId,
      revision: save.revision,
      sourceBinding: source.core.snapshotHash,
      targetBinding: diff.fingerprints?.binding ?? null,
      comparison: diff.comparison,
      diagnostics: diff.diagnostics,
      impacts: [],
      requirements: [],
      blockers: [],
      choices: copy3(decisions)
    };
    const blocked = (code, detail) => report.blockers.push({ code, detail });
    let target;
    if (diff.admission !== "inspectable") blocked("candidate_rejected", "Candidate did not pass D validation.");
    else if (diff.fingerprints.binding === source.core.snapshotHash) {
      report.status = "identical";
      check5(!Object.keys(decisions).length, "No choices allowed for identical mechanics");
      return { report };
    } else try {
      target = await materialize(targetSnapshot, diff.fingerprints.binding);
    } catch (e) {
      blocked("target_core", e.message);
    }
    if (!target) {
      report.status = "blocked";
      return { report };
    }
    const oldRes = createMechanicalResolver({ snapshot: source.snapshot, references: refs, pinnedSnapshot: frozen, source: "live-candidate" });
    const newRes = createMechanicalResolver({ snapshot: target.snapshot, references: refs, pinnedSnapshot: source.snapshot, source: "live-candidate" });
    const draft = copy3(save), used = /* @__PURE__ */ new Set();
    const changed = (id2, field, before, after) => {
      if (!equal3(before, after)) report.impacts.push({ instanceId: id2, field, before, after });
    };
    function decide(key2, before, reason, validator, rule) {
      const supplied = Object.hasOwn(decisions, key2);
      const requirement = { key: key2, before, reason, ...rule, resolved: false };
      if (supplied) {
        used.add(key2);
        if (validator(decisions[key2])) {
          requirement.resolved = true;
          requirement.choice = copy3(decisions[key2]);
        } else requirement.error = "Choice is not valid for this requirement.";
      }
      report.requirements.push(requirement);
      return requirement.resolved ? decisions[key2] : void 0;
    }
    const lookup = (table, id2) => diff.comparison.records[table].modified.find((x) => x.id === id2)?.changes ?? null;
    const remaps = (table, id2) => diff.comparison.remapReview.filter((x) => x.table === table && x.from === id2).flatMap((x) => x.candidates);
    const maxPP = (core2, m) => {
      const r = core2.getMove(m.moveId);
      return r && Number.isInteger(r.pp) && r.pp >= 1 && r.pp <= 64 && (!m.ppUps || r.pp > 1) ? Math.floor(r.pp * (5 + m.ppUps) / 5) : null;
    };
    const integer4 = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
    const recordImpact = (id2, field, table, key2) => {
      const c = lookup(table, key2);
      if (c) report.impacts.push({ instanceId: id2, field, recordId: key2, changes: c });
    };
    for (const removed of diff.comparison.records.moves.removed) {
      if (frozen.moves.some((m) => m.id === removed)) continue;
      const prior = oldRes.getMove(removed);
      if (prior.canonicalId && newRes.getMove(prior.canonicalId).status === "conflict")
        blocked("prior_override_removed", { moveId: removed, canonicalId: prior.canonicalId });
    }
    const conflictingMoves = new Set(diff.diagnostics.filter((d) => ["registry_conflict", "approved_move_missing"].includes(d.code)).flatMap((d) => d.recordIds));
    for (const id2 of sorted(draft.pokemon)) {
      const p = draft.pokemon[id2], old = save.pokemon[id2], key2 = id2 + ".";
      let form = newRes.getForm(p.formRef);
      recordImpact(id2, "form", "forms", p.formRef);
      if (form.status === "missing") {
        const allowed = remaps("forms", p.formRef).filter((x) => newRes.getForm(x).status === "resolved" && newRes.getForm(x).legacyEligibility === "validated");
        if (!allowed.length) {
          blocked("form_removed", { id: id2, formRef: p.formRef });
          continue;
        }
        const choice = decide(key2 + "formRef", p.formRef, "Explicit stable-ID remap required.", (v) => allowed.includes(v), { allowed });
        if (choice === void 0) continue;
        p.speciesRef = p.formRef = choice;
        form = newRes.getForm(choice);
        changed(id2, "formRef", old.formRef, p.formRef);
      }
      if (form.status !== "resolved" || form.legacyEligibility !== "validated" || !form.slotIntegrity) {
        blocked("form_unresolved", { id: id2, formRef: p.formRef, issues: form.issues ?? [], growth: form.growth });
        continue;
      }
      const mains = form.mainSlots.map((x) => x.id).filter(Boolean);
      recordImpact(id2, "mainAbility", "abilities", p.mainAbilityId);
      if (p.passiveAbilityId) recordImpact(id2, "passiveAbility", "abilities", p.passiveAbilityId);
      if (!mains.includes(p.mainAbilityId)) {
        const choice = decide(key2 + "mainAbilityId", old.mainAbilityId, "Current main ability is no longer eligible.", (v) => mains.includes(v), { allowed: mains });
        if (choice === void 0) continue;
        p.mainAbilityId = choice;
        changed(id2, "mainAbilityId", old.mainAbilityId, choice);
      }
      const passive = newRes.getPassive(p.formRef, p.mainAbilityId);
      if (passive.status !== "resolved") {
        blocked("passive_unresolved", { id: id2, formRef: p.formRef });
        continue;
      }
      const allowedPassive = passive.passiveAbilityId ?? null;
      if (p.passiveAbilityId !== allowedPassive) {
        const choice = decide(key2 + "passiveAbilityId", old.passiveAbilityId, "Explicit approval of required passive assignment.", (v) => v === allowedPassive, { allowed: [allowedPassive] });
        if (choice === void 0) continue;
        p.passiveAbilityId = choice;
        changed(id2, "passiveAbilityId", old.passiveAbilityId, choice);
      }
      const oldGrowth = source.core.getGrowthCurve(old.formRef), newGrowth = target.core.getGrowthCurve(p.formRef);
      if (newGrowth !== oldGrowth) {
        try {
          const min = experienceForLevel(newGrowth, p.level), max = p.level === 100 ? min : experienceForLevel(newGrowth, p.level + 1) - 1;
          const choice = decide(key2 + "experience", old.experience, "Growth curve changed; preserve level and explicitly choose EXP.", (v) => integer4(v, min, max), { min, max, oldGrowth, newGrowth });
          if (choice !== void 0) {
            p.experience = choice;
            changed(id2, "experience", old.experience, choice);
          }
        } catch (e) {
          blocked("growth_unresolved", { id: id2, message: e.message });
        }
      }
      const hp = calculateStats(form.stats, p).hp;
      if (hp !== old.maxHp) {
        changed(id2, "maxHp", old.maxHp, hp);
        p.maxHp = hp;
        const min = old.currentHp === 0 ? 0 : 1, max = old.currentHp === 0 ? 0 : hp;
        const choice = decide(key2 + "currentHp", old.currentHp, "Maximum HP changed; explicitly choose current HP (fainting status preserved).", (v) => integer4(v, min, max), { min, max, oldMax: old.maxHp, newMax: hp });
        if (choice !== void 0) {
          p.currentHp = choice;
          changed(id2, "currentHp", old.currentHp, choice);
        }
      }
      for (let i = 0; i < p.moves.length; i++) {
        const m = p.moves[i], om = old.moves[i], mk = key2 + "moves." + i + ".";
        const prior = oldRes.getMove(om.moveId);
        let next = newRes.getMove(m.moveId);
        const usable = (x) => ["resolved", "reference-only"].includes(x.status) && x.persistentSlotReference && !conflictingMoves.has(x.registryId) && !conflictingMoves.has(x.id);
        if (!usable(next)) {
          const allowed = remaps("moves", prior.registryId ?? om.moveId).filter((x) => usable(newRes.getMove(x)));
          if (!allowed.length) {
            blocked("move_unresolved", { id: id2, index: i, moveId: m.moveId, reason: next.reason ?? next.status });
            continue;
          }
          const choice = decide(mk + "moveId", om.moveId, "Explicit evidence-backed move identity remap.", (v) => allowed.includes(v), { allowed });
          if (choice === void 0) continue;
          m.moveId = choice;
          next = newRes.getMove(choice);
          changed(id2, "moves." + i + ".moveId", om.moveId, choice);
        }
        if (prior.registryId) recordImpact(id2, "moves." + i, "moves", prior.registryId);
        if (prior.canonicalId) recordImpact(id2, "moves." + i, "canonicalClassifications", prior.canonicalId.slice(8));
        let cap = maxPP(target.core, m), oldCap = maxPP(source.core, om);
        if (cap === null && m.ppUps > 0 && next.pp === 1) {
          const choice = decide(mk + "ppUps", om.ppUps, "PP Ups no longer permitted for this move.", (v) => v === 0, { allowed: [0] });
          if (choice === void 0) continue;
          m.ppUps = choice;
          cap = maxPP(target.core, m);
          changed(id2, "moves." + i + ".ppUps", om.ppUps, choice);
        }
        if (cap === null) {
          blocked("pp_unresolved", { id: id2, index: i, moveId: m.moveId });
          continue;
        }
        if (cap !== oldCap || m.moveId !== om.moveId) {
          changed(id2, "moves." + i + ".maxPP", oldCap, cap);
          const choice = decide(mk + "pp", om.pp, "Move PP capacity or reference changed; explicitly choose remaining PP.", (v) => integer4(v, 0, cap), { min: 0, max: cap, oldMax: oldCap, newMax: cap });
          if (choice !== void 0) {
            m.pp = choice;
            changed(id2, "moves." + i + ".pp", om.pp, choice);
          }
        }
      }
      for (const field of ["heldItemId", "ballId"]) if (p[field] != null) {
        const a = oldRes.getItem(p[field]), b = newRes.getItem(p[field]);
        if (!equal3(a.record, b.record)) changed(id2, field + ".reference", a.record ?? null, b.record ?? null);
        if (!b.record) blocked("item_unresolved", { id: id2, field, itemId: p[field] });
      }
    }
    for (const itemId of sorted(save.inventory.items)) {
      const a = oldRes.getItem(itemId), b = newRes.getItem(itemId);
      if (!equal3(a.record, b.record)) changed(null, "inventory." + itemId, a.record ?? null, b.record ?? null);
      if (!b.record && !b.variants?.length) blocked("inventory_unresolved", { itemId, quantity: save.inventory.items[itemId] });
    }
    for (const k of sorted(decisions)) if (!used.has(k)) blocked("unexpected_choice", k);
    draft.mechanics = mechanics(target);
    if (!report.blockers.length && report.requirements.every((x) => x.resolved)) {
      try {
        target.core.validateSave(draft);
      } catch (e) {
        blocked("target_validation", e.message);
      }
    }
    report.status = report.blockers.length ? "blocked" : report.requirements.some((x) => !x.resolved) ? "choices-required" : "ready";
    if (report.status !== "ready") return { report };
    return { report, draft, bundle: archive(target) };
  }
  return Object.freeze({ forSave, validateImported, plan, pinnedBinding, pinnedEconomyHash, async snapshotForSave(save, bundles) {
    return copy3((await getEntry(save, bundles)).snapshot);
  } });
}

// MVC-extension/core/account.js
function accountAdapter(account, locks, key2 = "mvc.repository.v1") {
  if (!account || !locks?.request) throw Error("AccountStorage and Web Locks required (HTTPS or localhost)");
  return { async read() {
    return account.getItem(key2) ?? null;
  }, async compareAndSet(expected, next) {
    return locks.request(key2, async () => {
      if ((account.getItem(key2) ?? null) !== expected) return false;
      await account.setItem(key2, next);
      return account.getItem(key2) === next;
    });
  } };
}

// MVC-extension/index-source.js
var context = () => globalThis.SillyTavern.getContext();
async function load(name, json = true) {
  const response = await fetch(new URL("./data/" + name, import.meta.url));
  if (!response.ok) throw Error("Missing " + name);
  return json ? response.json() : response.text();
}
function chatId() {
  const ctx = context();
  const id2 = ctx.chatId ?? ctx.getCurrentChatId?.();
  if (!id2) throw Error("Open a chat first.");
  return String(id2);
}
function testPokemon(snapshot, originalTrainer) {
  const ability = (name) => {
    const match = snapshot.abilities.find((a) => a.name === name && !/^(retired|unresolved):/.test(a.id));
    if (!match) throw Error("Unresolved ability " + name);
    return match.id;
  };
  const values = (n) => Object.fromEntries(["hp", "atk", "def", "spa", "spd", "spe"].map((k) => [k, n]));
  return {
    speciesRef: "form:reduxpetreon",
    formRef: "form:reduxpetreon",
    nickname: "Petreon",
    level: 50,
    experience: 125e3,
    gender: "male",
    shiny: false,
    natureId: "Hardy",
    ivs: values(31),
    evs: values(0),
    friendship: 70,
    mainAbilityId: ability("Sturdy"),
    passiveAbilityId: ability("Dry Skin"),
    moves: [{ moveId: "pokemon:71", pp: 24, ppUps: 3 }],
    originalTrainer,
    ballId: "item:poke-ball",
    acquisition: { method: "development" },
    flags: {}
  };
}
async function mount() {
  const host = document.querySelector("#extensions_settings2") || document.querySelector("#extensions_settings");
  if (!host || document.getElementById("mvc-live")) return;
  const panel = document.createElement("section");
  panel.id = "mvc-live";
  host.append(panel);
  const add = (tag, text = "", parent = panel) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  add("h4", "Mega-Verse Companion " + MVC_VERSION + " \u2014 Release Candidate");
  const status = add("p", "Loading frozen references\u2026");
  status.setAttribute("role", "status");
  try {
    let selected = function() {
      if (!select.value || select.value !== displayed?.saveId) throw Error("Select a save first.");
      return displayed;
    }, setDevelopment = function(id2 = null) {
      developmentId = id2;
      toggle.textContent = id2 ? "Disable development mode" : "Enable development mode";
      grants.hidden = !id2;
    }, button = function(label, fn, parent = panel) {
      const b = add("button", label, parent);
      b.type = "button";
      b.className = "menu_button";
      b.onclick = () => action(fn);
      return b;
    }, pick = function(copy4) {
      copyMode = copy4;
      file.value = "";
      file.click();
      return "Choose an MVC save export.";
    }, diagnosticView = function() {
      const report = connection.getDiagnostics();
      if (!report) throw Error("Run an MVE connection check first.");
      if (report.admission === "inspectable" && !connection.isCandidateCurrent())
        throw Error("Provider changed. Refresh before inspecting or exporting diagnostics.");
      return {
        ...report,
        checkedAt: connection.getStatus().checkedAt,
        selectedSaveBinding: displayed && displayed.mechanics.snapshotHash !== core.snapshotHash ? { status: report.fingerprints?.binding === displayed.mechanics.snapshotHash && report.admission === "inspectable" ? "identical-binding" : report.admission === "inspectable" ? "historical-binding-candidate-review" : "historical-compatible-candidate-unavailable", revision: displayed.revision } : inspectSaveBinding(displayed, report, { binding: core.snapshotHash, economyHash: core.economyHash })
      };
    };
    const [snapshot, growth, items, pp, economy] = await Promise.all([
      load("mobile-snapshot.json"),
      load("ubs-ufm-growth-curves.json"),
      load("ubs_ufm_items.json"),
      load("all_moves_pp.txt", false),
      load("economy.json")
    ]);
    const references = { growth, items, pp };
    const core = await createCore(snapshot, references, economy);
    const bundleManager = createMechanicalBundles({ snapshot, references, economy, core });
    const storage = accountAdapter(context().accountStorage, navigator.locks);
    const repo = createRepository(core, storage, bundleManager, battlePolicy("86d2c31091208b46fa0837e940c212f3aee3cc3d5541f4fe6833996666ab0366"));
    let battleUI = null;
    const select = add("select");
    select.setAttribute("aria-label", "MVC save");
    select.style.maxWidth = "100%";
    const readout = document.createElement("pre");
    Object.assign(readout.style, { whiteSpace: "pre-wrap", maxHeight: "300px", overflow: "auto" });
    let busy = false;
    let developmentId = null;
    let displayed = null;
    let migrationPreview = null, refreshEpoch = 0;
    let clearMigration = () => {
      migrationPreview = null;
      repo.cancelMigration();
    };
    let selectedBindingStatus = null;
    async function refresh(id2 = select.value) {
      clearMigration();
      displayed = null;
      readout.textContent = "No save selected";
      if (selectedBindingStatus) selectedBindingStatus.textContent = "No save selected.";
      const list2 = await repo.list();
      select.replaceChildren(new Option("Select a save", ""));
      for (const s of list2) select.add(new Option(s.name + " \u2014 rev " + s.revision, s.id));
      select.value = list2.some((s) => s.id === id2) ? id2 : "";
      if (select.value !== developmentId) setDevelopment();
      if (select.value) {
        displayed = await repo.read(select.value);
        readout.textContent = JSON.stringify(displayed, null, 2);
        if (selectedBindingStatus) selectedBindingStatus.textContent = "Selected save binding: " + (displayed.mechanics.snapshotHash === core.snapshotHash ? "default frozen" : "historical") + "\n" + displayed.mechanics.snapshotHash;
      }
      await battleUI?.sync();
    }
    async function action(fn) {
      if (busy) return;
      busy = select.disabled = true;
      try {
        status.textContent = await fn() || "Ready.";
      } catch (error2) {
        status.textContent = error2.message;
      } finally {
        busy = select.disabled = false;
      }
    }
    const saved = "Updated in local AccountStorage. Export a JSON backup for transfer.";
    async function run(type, extra = {}) {
      const { saveId, revision } = selected();
      const development = type.startsWith("dev.") && developmentId === saveId;
      await repo.execute(
        saveId,
        { type, saveId, expectedRevision: revision, ...extra },
        { development, inventoryEnabled: true }
      );
      await refresh(saveId);
      return saved;
    }
    select.onchange = () => action(async () => {
      setDevelopment();
      await refresh();
    });
    button("Refresh", () => refresh());
    button("Create save", async () => {
      const name = prompt("Trainer name", "Victor");
      if (!name) return "Creation canceled.";
      const s = await repo.create(name);
      await refresh(s.saveId);
      return "Setup started. A party member is required to finish setup.";
    });
    button("Rename save", async () => {
      const id2 = selected().saveId;
      const name = prompt("Save name");
      if (!name) return "Rename canceled.";
      await repo.rename(id2, name);
      await refresh(id2);
      return saved;
    });
    button("Branch save", async () => {
      const id2 = selected().saveId;
      const name = prompt("Branch name");
      if (!name) return "Branch canceled.";
      const branch = await repo.branch(id2, name);
      await refresh(branch.saveId);
      return "New timeline created. Chat associations remain unchanged.";
    });
    button("Finish setup", () => run("setup.finish"));
    button("Associate current chat", async () => {
      await repo.associate(chatId(), selected().saveId);
      return "Current chat associated with the selected save.";
    });
    button("Load current chat save", async () => {
      const id2 = await repo.selected(chatId());
      await refresh(id2 ?? "");
      return id2 ? "Associated save loaded." : "No save associated with this chat.";
    });
    button("Export save", async () => {
      const id2 = selected().saveId;
      const locked = (await repo.battleStatus()).lease?.saveId === id2;
      const data = await repo.export(id2);
      const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = locked ? "mvc-prebattle-save.json" : "mvc-save.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      return locked ? "Pre-battle committed save exported (uncommitted battle not included)." : "Export requested. Check your downloads.";
    });
    const file = add("input");
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    let copyMode = false;
    button("Import save (JSON)", () => pick(false));
    button("Import as new timeline", () => pick(true));
    file.onchange = () => action(async () => {
      const chosen = file.files?.[0];
      if (!chosen) return "Import canceled.";
      const name = prompt("Imported save label", copyMode ? "Imported Alternate" : "Imported");
      if (!name) return "Import canceled.";
      const content = await chosen.text();
      const s = copyMode ? await repo.importCopy(content, name) : await repo.import(content, name);
      await refresh(s.saveId);
      return "Save imported into local AccountStorage.";
    });
    button("Recover latest backup", async () => {
      const s = selected();
      if (!confirm("Restore the previous gameplay revision and its mechanical binding?")) return "Recovery canceled.";
      await repo.recover(s.saveId, 0, s.revision);
      await refresh(s.saveId);
      return saved;
    });
    button("Delete selected save", async () => {
      const s = selected();
      const label = select.selectedOptions[0].textContent;
      if (prompt("Permanently delete " + label + " and its backups? Type DELETE to confirm.") !== "DELETE")
        return "Deletion canceled.";
      await repo.remove(s.saveId, s.revision, s.saveId);
      await refresh("");
      return "Selected save deleted.";
    });
    const toggle = button("Enable development mode", () => {
      if (developmentId) {
        setDevelopment();
        return "Development mode disabled.";
      }
      const id2 = selected().saveId;
      if (!confirm("Enable test grants for this save? Grants change the save. Use a disposable timeline."))
        return "Development mode remains off.";
      setDevelopment(id2);
      return "Development mode enabled for this save until you switch saves or reload.";
    });
    const grants = add("div");
    grants.hidden = true;
    button("Grant test Pok\xE9mon (Petreon)", () => run(
      "dev.acquirePokemon",
      { pokemon: testPokemon(snapshot, selected().trainer.name) }
    ), grants);
    button("Grant \u20BD1000 (test)", () => run("dev.grantCurrency", { currency: "money", quantity: 1e3 }), grants);
    button("Grant 5 Potions (test)", () => run("dev.grantItem", { itemId: "potion", quantity: 5 }), grants);
    panel.append(readout);
    const connection = createMveConnection({
      references,
      pinnedBinding: core.snapshotHash,
      pinnedEconomyHash: core.economyHash,
      diagnoseCandidate: createCandidateDiagnostics({
        pinnedSnapshot: snapshot,
        references,
        economy,
        pinnedBinding: core.snapshotHash,
        pinnedEconomyHash: core.economyHash
      }),
      diagnoseFailure: connectionDiagnostic
    });
    add("h4", "MVE connection (read-only)");
    const connectionStatus = add("p", formatMveStatus(connection.getStatus()));
    connectionStatus.setAttribute("role", "status");
    connectionStatus.setAttribute("id", "mvc-mve-connection-status");
    Object.assign(connectionStatus.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
    const reconnect = add("button", "Refresh MVE connection");
    reconnect.type = "button";
    reconnect.className = "menu_button";
    add("h4", "Mechanical database diagnostics");
    const diagnosticSummary = add("p", "Not checked yet.");
    diagnosticSummary.setAttribute("id", "mvc-diagnostic-summary");
    diagnosticSummary.setAttribute("role", "status");
    Object.assign(diagnosticSummary.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
    const diagnosticDetails = add("button", "Inspect database diagnostics");
    diagnosticDetails.type = "button";
    diagnosticDetails.className = "menu_button";
    const diagnosticExport = add("button", "Export diagnostic report (JSON)");
    diagnosticExport.type = "button";
    diagnosticExport.className = "menu_button";
    const diagnosticOutput = add("pre", "");
    diagnosticOutput.hidden = true;
    diagnosticOutput.setAttribute("id", "mvc-diagnostic-output");
    Object.assign(diagnosticOutput.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "480px", overflow: "auto" });
    diagnosticDetails.onclick = () => {
      diagnosticOutput.hidden = false;
      try {
        diagnosticOutput.textContent = JSON.stringify(diagnosticView(), null, 2);
      } catch (error2) {
        diagnosticOutput.textContent = error2.message;
      }
    };
    diagnosticExport.onclick = () => {
      try {
        const data = JSON.stringify(diagnosticView(), null, 2);
        const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "mvc-diagnostics.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1e3);
        status.textContent = "Diagnostic export requested. Check your downloads.";
      } catch (error2) {
        status.textContent = error2.message;
      }
    };
    add("h4", "Selected save migration");
    selectedBindingStatus = add("p", "No save selected.");
    selectedBindingStatus.setAttribute("id", "mvc-selected-binding");
    Object.assign(selectedBindingStatus.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
    const migrationStatus = add("p", "Choose a save and preview the current MVE candidate. No automatic changes.");
    migrationStatus.setAttribute("id", "mvc-migration-status");
    const choiceInput = add("textarea");
    choiceInput.setAttribute("id", "mvc-migration-choices");
    choiceInput.setAttribute("aria-label", "Explicit migration choices (JSON)");
    choiceInput.placeholder = "Optional explicit choices: JSON object";
    choiceInput.value = "{}";
    choiceInput.rows = 3;
    const migrationOutput = document.createElement("pre");
    migrationOutput.setAttribute("id", "mvc-migration-output");
    migrationOutput.hidden = true;
    Object.assign(migrationOutput.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "480px", overflow: "auto" });
    let migrationConfirm;
    clearMigration = () => {
      migrationPreview = null;
      repo.cancelMigration();
      migrationOutput.hidden = true;
      migrationOutput.textContent = "";
      migrationStatus.textContent = "Preview required for the selected save and current candidate.";
      if (migrationConfirm) migrationConfirm.disabled = true;
    };
    choiceInput.oninput = clearMigration;
    const previewButton = button("Preview save migration", async () => {
      clearMigration();
      const s = selected(), epoch = refreshEpoch;
      if (!connection.isCandidateCurrent()) throw Error("No validated current MVE candidate. Refresh the MVE connection.");
      const candidate = connection.getCandidate();
      if (!candidate) throw Error("Candidate changed.");
      const choiceText = choiceInput.value, choices = JSON.parse(choiceText || "{}");
      const preview = await repo.previewMigration(s.saveId, candidate, choices);
      if (epoch !== refreshEpoch || choiceInput.value !== choiceText || !connection.isCandidateCurrent()) {
        clearMigration();
        throw Error("Candidate changed during preview.");
      }
      migrationOutput.hidden = false;
      migrationOutput.textContent = JSON.stringify(preview, null, 2);
      migrationStatus.textContent = preview.status === "identical" ? "Identical binding. No migration or backup necessary." : preview.status === "ready" ? "Preview ready. Review every change before confirming." : preview.status === "choices-required" ? "Explicit choices required. Enter JSON using the exact keys and allowed values/ranges from the preview, then preview again." : "Migration blocked. Review unresolved conflicts; no changes made.";
      if (preview.status !== "identical") migrationStatus.textContent += " (" + preview.requirements.length + " choice requirements; " + preview.blockers.length + " blockers.)";
      if (preview.status === "ready") {
        migrationPreview = { preview, epoch };
        migrationConfirm.disabled = false;
      }
      return migrationStatus.textContent;
    });
    migrationConfirm = button("Confirm authorized migration", async () => {
      const s = selected(), pending = migrationPreview;
      if (!pending || pending.preview.saveId !== s.saveId || pending.epoch !== refreshEpoch || !connection.isCandidateCurrent()) throw Error("Create a current ready migration preview first.");
      if (prompt("Migrate only this selected save? Review the preview and export a save backup first. Type MIGRATE to authorize.") !== "MIGRATE") return "Migration canceled.";
      migrationConfirm.disabled = true;
      migrationPreview = null;
      try {
        await repo.migrate(s.saveId, pending.preview.token, "MIGRATE", { isCurrent: (binding) => pending.epoch === refreshEpoch && connection.isCandidateCurrent() && connection.getStatus().binding === binding });
        await refresh(s.saveId);
        migrationStatus.textContent = "Authorized migration committed. Previous revision retained in rotating backups.";
        return migrationStatus.textContent;
      } catch (error2) {
        clearMigration();
        migrationStatus.textContent = "Migration failed; refresh and inspect before retrying. " + error2.message;
        throw error2;
      }
    });
    migrationConfirm.disabled = true;
    const migrationDetails = add("button", "Show / hide migration details");
    migrationDetails.type = "button";
    migrationDetails.className = "menu_button";
    migrationDetails.onclick = () => {
      if (migrationOutput.textContent) migrationOutput.hidden = !migrationOutput.hidden;
    };
    panel.append(migrationOutput);
    add("h4", "Mechanical reference inspector");
    const referenceSource = add("select");
    referenceSource.setAttribute("aria-label", "Reference source");
    referenceSource.setAttribute("id", "mvc-reference-source");
    for (const [label, value] of [["Live MVE candidate (last refresh)", "live-candidate"], ["Default frozen references", "frozen"], ["Selected save binding", "selected"]])
      referenceSource.add(new Option(label, value));
    referenceSource.value = "live-candidate";
    const referenceKind = add("select");
    referenceKind.setAttribute("aria-label", "Mechanical reference type");
    referenceKind.setAttribute("id", "mvc-reference-kind");
    for (const [label, value] of [
      ["Species / form", "form"],
      ["Ability ID", "ability"],
      ["Ability name / alias", "ability-name"],
      ["Move ID", "move"],
      ["Item ID", "item"],
      ["Growth curve (form ID)", "growth"],
      ["Evolution (form ID)", "evolutions"],
      ["Learnset (form ID)", "learnset"]
    ])
      referenceKind.add(new Option(label, value));
    referenceKind.value = "form";
    const query = add("input");
    query.type = "text";
    query.setAttribute("aria-label", "Stable identifier or ability name");
    query.setAttribute("id", "mvc-reference-query");
    query.placeholder = "alola:decidueye";
    query.autocomplete = "off";
    const inspectButton = add("button", "Inspect mechanical reference");
    inspectButton.type = "button";
    inspectButton.className = "menu_button";
    const inspectOutput = add("pre", "Choose a reference source, type and ID.");
    inspectOutput.setAttribute("id", "mvc-reference-output");
    inspectOutput.setAttribute("role", "status");
    Object.assign(inspectOutput.style, { whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: "480px", overflow: "auto" });
    let candidateResolver = null, frozenResolver = null;
    const clearInspection = () => {
      inspectOutput.textContent = "Choose a reference source, type and ID.";
    };
    referenceSource.onchange = clearInspection;
    referenceKind.onchange = clearInspection;
    query.oninput = clearInspection;
    inspectButton.onclick = async () => {
      try {
        const id2 = query.value.trim();
        if (!id2) throw Error("Enter a stable identifier (or exact ability name for the alias lookup).");
        let resolver;
        if (referenceSource.value === "frozen") {
          frozenResolver ??= createMechanicalResolver({ snapshot, references, source: "frozen" });
          resolver = frozenResolver;
        } else if (referenceSource.value === "selected") {
          const s = selected(), bound = await repo.boundSnapshot(s.saveId);
          if (displayed?.saveId !== s.saveId || displayed?.revision !== s.revision || referenceSource.value !== "selected") throw Error("Selection changed.");
          resolver = createMechanicalResolver({ snapshot: bound, references, pinnedSnapshot: snapshot, source: s.mechanics.snapshotHash === core.snapshotHash ? "frozen" : "live-candidate" });
        } else if (referenceSource.value === "live-candidate") {
          if (!connection.isCandidateCurrent()) throw Error("No current live candidate. Refresh the MVE connection or explicitly select frozen references.");
          if (!candidateResolver) {
            const candidate = connection.getCandidate();
            if (!candidate) throw Error("Live candidate changed. Refresh the MVE connection.");
            candidateResolver = createMechanicalResolver({ snapshot: candidate, references, pinnedSnapshot: snapshot, source: "live-candidate" });
          }
          resolver = candidateResolver;
        } else throw Error("Unknown reference source.");
        const result = resolver.lookup(referenceKind.value, id2);
        if (referenceSource.value === "selected") result.source = "selected-save-binding";
        inspectOutput.textContent = JSON.stringify(result, null, 2);
      } catch (error2) {
        inspectOutput.textContent = "Reference lookup unavailable: " + error2.message;
      }
    };
    async function probe() {
      refreshEpoch++;
      clearMigration();
      reconnect.disabled = true;
      candidateResolver = null;
      clearInspection();
      inspectButton.disabled = true;
      diagnosticDetails.disabled = diagnosticExport.disabled = true;
      diagnosticOutput.hidden = true;
      diagnosticOutput.textContent = "";
      diagnosticSummary.textContent = "Checking candidate\u2026";
      try {
        const result = connection.refresh();
        connectionStatus.textContent = formatMveStatus(connection.getStatus());
        connectionStatus.textContent = formatMveStatus(await result);
        diagnosticSummary.textContent = formatDiagnosticSummary(connection.getDiagnostics());
      } catch (error2) {
        connectionStatus.textContent = "MVE connection check failed: " + error2.message + ". Gameplay remains pinned.";
        diagnosticSummary.textContent = "Diagnostics unavailable.";
      } finally {
        reconnect.disabled = false;
        inspectButton.disabled = false;
        diagnosticDetails.disabled = diagnosticExport.disabled = false;
      }
    }
    reconnect.onclick = () => {
      if (!busy && !reconnect.disabled) return probe();
    };
    await action(async () => {
      await refresh();
      return "Use one device and tab at a time. Export backups before switching devices.";
    });
    battleUI = mountCampaignBattle({ host: panel, repo, storage, selected: () => displayed, refreshSelection: refresh, runExclusive: action });
    await battleUI.initialize();
    await probe();
  } catch (error2) {
    status.textContent = "MVC unavailable. " + error2.message;
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
else mount();
