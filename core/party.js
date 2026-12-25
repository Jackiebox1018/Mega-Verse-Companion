// State-only operations. Caller supplies trusted access context, never command flags.
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function partyOperation(d,c,{pcAccess,development,releaseToken,createPokemon,returnHeld}){
 const mon=id=>{check(typeof id==='string'&&Object.hasOwn(d.pokemon,id),'Unknown Pokémon');return d.pokemon[id]};
 const box=id=>{const b=d.pc.boxes.find(b=>b.boxId===id);check(b,'Unknown box');return b};
 const slot=(id,i)=>{const b=box(id);check(Number.isInteger(i)&&i>=0&&i<30,'Invalid slot');return b.slots};
 const pos=id=>{const i=d.party.indexOf(id);check(i>=0,'Not in party');return i};
 const expand=()=>{check(d.pc.boxes.length<32,'PC full');d.pc.boxes.push({boxId:crypto.randomUUID(),name:`Box ${d.pc.boxes.length+1}`,capacity:30,slots:Array(30).fill(null)});};
 const room=()=>{let b=d.pc.boxes.find(b=>b.slots.includes(null));if(!b){expand();b=d.pc.boxes.at(-1)}return [b.slots,b.slots.indexOf(null)]};
 const name=(s,max)=>{check(typeof s==='string'&&s.trim().length>0&&s.length<=max,'Invalid name');return s.trim()};
 if(c.type.startsWith('pc.'))check(pcAccess||development,'PC access required');
 switch(c.type){
 case 'party.reorder':check(Array.isArray(c.order)&&c.order.length===d.party.length&&new Set(c.order).size===d.party.length&&c.order.every(x=>d.party.includes(x)),'Invalid party order');d.party=[...c.order];break;
 case 'party.setLead':d.party.splice(pos(c.instanceId),1);d.party.unshift(c.instanceId);break;
 case 'pc.deposit':{const i=pos(c.instanceId);check(d.setup||d.party.length>1,'Final party member');const [a,j]=c.boxId===undefined?room():[slot(c.boxId,c.slot),c.slot];check(a[j]===null,'Occupied slot');a[j]=d.party.splice(i,1)[0];break;}
 case 'pc.withdraw':{const a=slot(c.boxId,c.slot);check(a[c.slot]!==null&&d.party.length<6,'Empty slot or party full');d.party.push(a[c.slot]);a[c.slot]=null;break;}
 case 'pc.swap':{const i=pos(c.instanceId),a=slot(c.boxId,c.slot);check(a[c.slot]!==null,'Empty slot');[d.party[i],a[c.slot]]=[a[c.slot],d.party[i]];break;}
 case 'pc.move':{const a=slot(c.boxId,c.slot),b=slot(c.targetBoxId,c.targetSlot);check(a[c.slot]!==null,'Empty source');[a[c.slot],b[c.targetSlot]]=[b[c.targetSlot],a[c.slot]];break;}
 case 'pc.renameBox':box(c.boxId).name=name(c.name,32);break;
 case 'pc.expand':expand();break;
 case 'pokemon.rename':mon(c.instanceId).nickname=name(c.name,32);break;
 case 'pokemon.favorite':check(typeof c.favorite==='boolean','Invalid favorite');mon(c.instanceId).flags.favorite=c.favorite;break;
 case 'pokemon.release':{const p=mon(c.instanceId);check(releaseToken&&releaseToken.token===c.token&&releaseToken.instanceId===c.instanceId&&releaseToken.revision===d.revision,'Release confirmation required');check(!p.flags.favorite,'Favorite protected');if(returnHeld)returnHeld(d,p);else check(p.heldItemId===null,'Held item return deferred to D');const i=d.party.indexOf(c.instanceId);if(i>=0){check(d.setup||d.party.length>1,'Final party member');d.party.splice(i,1)}else{check(pcAccess||development,'PC access required');const b=d.pc.boxes.find(b=>b.slots.includes(c.instanceId));b.slots[b.slots.indexOf(c.instanceId)]=null}delete d.pokemon[c.instanceId];break;}
 case 'dev.acquirePokemon':{check(development,'Development authorization required');const p=createPokemon(c.pokemon);if(d.party.length<6)d.party.push(p.instanceId);else{const [a,j]=room();a[j]=p.instanceId}d.pokemon[p.instanceId]=p;break;}
 default:throw Error('Unsupported operation');
 }
}
