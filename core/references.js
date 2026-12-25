export const slug=s=>s.normalize('NFKD').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export function experienceForLevel(curve,n){if(!Number.isInteger(n)||n<1||n>100)throw Error('Invalid level');if(n===1)return 0;const c=n**3;let x;switch(curve){case 'Erratic':x=n<50?c*(100-n)/50:n<68?c*(150-n)/100:n<98?c*Math.floor((1911-10*n)/3)/500:c*(160-n)/100;break;case 'Fast':x=4*c/5;break;case 'Medium Fast':x=c;break;case 'Medium Slow':x=6*c/5-15*n*n+100*n-140;break;case 'Slow':x=5*c/4;break;case 'Fluctuating':x=n<15?c*(Math.floor((n+1)/3)+24)/50:n<36?c*(n+14)/50:c*(Math.floor(n/2)+32)/50;break;default:throw Error('Unknown growth curve');}return Math.floor(x);}
export function levelFromExperience(curve,x){if(!Number.isInteger(x)||x<0||x>experienceForLevel(curve,100))throw Error('Invalid EXP');let n=100;while(experienceForLevel(curve,n)>x)n--;return n;}
export function buildReferences(s,refs){const growth=refs.growth.byFormId;const pp=new Map();for(const line of refs.pp.split(/\r?\n/)){const m=line.match(/^(.+):\s*(\d+)\s*$/);if(m){const k=slug(m[1]),v=Number(m[2]);if(pp.has(k)&&pp.get(k)!==v)throw Error('Conflicting PP '+k);pp.set(k,v);}}if(!pp.has("double-iron-bash"))pp.set("double-iron-bash",5);const moves=new Map();for(const r of s.canonicalClassifications){const v=pp.get(slug(r.name));if(v&&r.name!=='Struggle'&&!r.tags?.includes('z-move'))moves.set('pokemon:'+r.id,{...r,pp:v});}for(const r of s.moves){if(r.tags?.includes('z-move')||r.origin==='original_z')continue;const v=r.pp??pp.get(slug(r.name));if(Number.isInteger(v)&&v>0){moves.set(r.id,{...r,pp:v});const canon=s.canonicalClassifications.find(c=>slug(c.name)===slug(r.name));if(canon)moves.set('pokemon:'+canon.id,{...r,pp:v});}}const items=new Map(refs.items.map(r=>[r.id,{...r}]));for(const r of items.values()){if(['mega-stones','held-items','choice','type-enhancement','memories','species-specific'].includes(r.category)||r.pocket==='berries')r.holdable=true;if(r.category==='mega-stones')r.pocket='items';if(r.pocket==='pokeballs'){r.holdable=true;r.stackable=true;r.consumable=true;}if(r.pocket==='berries'){r.stackable=true;r.consumable=true;}if(r.pocket==='medicine'){r.stackable=true;r.consumable=true;}if(r.holdable&&!r.keyItem&&r.category!=='z-crystals')r.stackable=true;if(r.id.endsWith('--held')&&r.category==='z-crystals'){r.holdable=true;r.keyItem=false;r.pocket='z-crystals';}}for(const r of s.forms.filter(r=>r.stone)){const k=slug(r.stone);if(!items.has(k))items.set(k,{id:k,name:r.stone,category:'mega-stones',pocket:'items',holdable:true,stackable:true,consumable:false,keyItem:false,origin:'snapshot'});}// Preserve raw IDs, but resolve aliases to one mechanical identity.
const moveIdentity=new Map([...moves].map(([id,r])=>[id,slug(r.name)]));
for(const r of items.values()){
 if(r.category==='mega-stones'){r.holdable=true;r.stackable=true;r.consumable=false;r.keyItem=false;}
 if(r.keyItem){r.holdable=false;r.stackable=false;r.consumable=false;}
 if(r.id.endsWith('--bag')&&items.get(r.id.replace(/--bag$/,'--held'))?.category==='z-crystals'){r.ownershipId=r.id.replace(/--bag$/,'');r.holdable=false;r.stackable=false;r.consumable=false;}
 if(r.category==='z-crystals'){r.ownershipId=r.id.replace(/--held$/,'');r.consumable=false;r.stackable=false;}
}
// Normalize category-level flags; unknown historical availability remains unverified.
for(const r of items.values()){
 r.availability='unverified';
 if(r.keyItem)continue;
 if(['plates','jewels','effort-training','bad-held-items','evolution','scarves','training','catching-bonus'].includes(r.category))r.holdable=true;
 if(r.category==='jewels')r.consumable=true;
 if(['air-balloon','absorb-bulb','cell-battery','weakness-policy','eject-button','red-card','white-herb','mental-herb','power-herb','focus-sash','snowball','luminous-moss','room-service','adrenaline-orb'].includes(r.id))r.consumable=true;
 if(r.pocket==='pokeballs')r.holdable=true;
 if(r.category==='all-machines'){r.consumable=false;r.stackable=false;r.holdable=false;}
 else if(r.category!=='z-crystals'&&!r.ownershipId)r.stackable=true;
 if(r.category==='mega-stones'||r.category==='z-crystals')r.consumable=false;
}
for(const f of s.forms.filter(f=>f.stone)){const r=items.get(slug(f.stone));(r.formIds??=[]).push(f.id);}
const missingPP=s.canonicalClassifications.filter(r=>r.name!=='Struggle'&&!r.tags?.includes('z-move')&&!moves.has('pokemon:'+r.id)).map(r=>r.name);
return {growth,moves,items,moveIdentity,missingPP};}
