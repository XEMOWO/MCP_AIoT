export function learnedAcGroups(groups) {
  return Array.from({length:8},(_,i)=>i+1).filter(n=>typeof groups[n]==='string' && /^[0-9a-f]{4}$/i.test(groups[n]) && groups[n].toUpperCase()!=='FFFF')
}
export function needsAcGroup(operation,group) {
  return ['temp','mode','fan'].includes(operation) && !(Number.isInteger(group) && group>=1 && group<=8)
}
