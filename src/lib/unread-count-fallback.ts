export type PartialUnreadCounts={dm?:number;notice?:number}

/** Compatibility RPCs fail independently: publish each successful count immediately
 * and keep the previous value for the other source until its next successful read. */
export async function readLegacyUnreadCounts(
  dm:()=>Promise<number>,notice:()=>Promise<number>,publish:(counts:PartialUnreadCounts)=>void,
):Promise<void> {
  const result=await Promise.allSettled([
    Promise.resolve().then(dm).then(value=>publish({dm:value})),
    Promise.resolve().then(notice).then(value=>publish({notice:value})),
  ])
  if(result.every(r=>r.status==='rejected'))throw (result[0] as PromiseRejectedResult).reason
}
