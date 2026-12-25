// Slot eligibility is separate from executable ability effects and acquisition.
export function auditForms(snapshot){
 const names=new Map();for(const a of snapshot.abilities){if(/^(unresolved|retired):/.test(a.id))continue;const list=names.get(a.name)||[];list.push(a.id);names.set(a.name,list);}
 const result=new Map();for(const raw of snapshot.forms){let f=raw;const issues=[];const temporary=['Mega','Totem','Venerated'].includes(f.group);const restricted=/Archived|Reference|Review/i.test(f.status||'');let e=f.effective;let passives=f.passives||[];
 if(!e){const main=typeof f.main==='string'?f.main.split(/\s*\/\s*/):[];e={stats:f.stats,main,hidden:f.hidden};passives=f.passive==='None'?[]:f.passive?[f.passive]:[];if(!f.passive)issues.push('Missing passive declaration');}
 if(f.id==='form:reduxpetreon'){e={stats:[130,65,110,60,95,65],main:['Sturdy','Shell Armor'],hidden:'Sand Force'};passives=['Dry Skin'];}
 if(!Array.isArray(e.stats)||e.stats.length!==6||!e.stats.every(x=>Number.isInteger(x)&&x>=1&&x<=255))issues.push('Invalid stats');
 const main=[...(Array.isArray(e.main)?e.main:[]),e.hidden].filter(Boolean);if(!main.length)issues.push('Missing main slots');
 const resolve=n=>{const ids=names.get(n)||[];if(ids.length!==1){issues.push('Unresolved or ambiguous ability: '+n);return null;}return ids[0];};
 const slots=main.map(n=>({name:n,id:resolve(n),slot:n===e.hidden?'hidden':f.effective||e.hidden?'main':'unspecified'}));
 const passiveSlots=passives.map(n=>({name:n,id:resolve(n)}));
 if(f.byMain){for(const n of main){if(!Object.hasOwn(f.byMain,n))issues.push('Missing conditional passive: '+n);else resolve(f.byMain[n]);}}else if(passives.length>1)issues.push('Ambiguous passive');
 const eligibility=temporary?'temporary':restricted&&f.id!=='form:reduxpetreon'?'restricted':issues.length?'unresolved':'validated';
 result.set(f.id,{id:f.id,eligibility,issues,slots,passiveSlots,effective:e,passives,byMain:f.byMain??null});
 }return result;
}
