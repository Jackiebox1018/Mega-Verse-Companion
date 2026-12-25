// AccountStorage is a cached client API, not a server-side atomic CAS.
export function accountAdapter(account,locks,key='mvc.repository.v1'){
 if(!account||!locks?.request)throw Error('AccountStorage and Web Locks required (HTTPS or localhost)');
 return {async read(){return account.getItem(key)??null},async compareAndSet(expected,next){return locks.request(key,async()=>{if((account.getItem(key)??null)!==expected)return false;await account.setItem(key,next);return account.getItem(key)===next})}};
}
