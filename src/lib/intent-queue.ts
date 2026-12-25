/**
 * Serialize writes per target, coalesce intermediate intent, and never let an old
 * response overwrite a newer click. The display is independent of network latency.
 */
type Options<T> = {
  commit: (confirmed: T, desired: T) => Promise<T>
  read?: () => Promise<T>
  publish: (desired: T, confirmed: T, pending: boolean) => void
  onError: (error: unknown) => void
  canContinue?: () => boolean
  equivalent?: (a: T, b: T) => boolean
  details?: () => unknown
}
type Observer<T> = (desired:T, confirmed:T, pending:boolean, details?:unknown)=>void
type Entry<T> = { confirmed: T; desired: T; revision: number; options: Options<T>; done:Promise<void>; finish:()=>void }

export class IntentQueue<T> {
  private entries = new Map<string, Entry<T>>()
  private versions = new Map<string,number>()
  private bump(key:string) { this.versions.set(key,(this.versions.get(key)??0)+1) }

  /** Independent reads may not overwrite a newer mutation. Wait for in-flight
   * writes and retry if a mutation started while the snapshot was loading. */
  async readConsistent<R>(key:string, read:()=>Promise<R>, active=()=>true):Promise<R> {
    for(;;) {
      if(!active())throw new Error("读取已失效")
      const pending=this.entries.get(key)
      if(pending){await pending.done;continue}
      const version=this.versions.get(key)??0
      const result=await read()
      if(!active())throw new Error("读取已失效")
      if(version===(this.versions.get(key)??0)&&!this.entries.has(key))return result
    }
  }
  private observers = new Map<string, Set<Observer<T>>>()
  private allObservers = new Set<(key:string,desired:T,confirmed:T,pending:boolean,details?:unknown)=>void>()

  observe(key: string, listener: Observer<T>): () => void {
    let set = this.observers.get(key)
    if (!set) this.observers.set(key, set = new Set())
    set.add(listener)
    const entry = this.entries.get(key)
    if (entry) listener(entry.desired, entry.confirmed, true)
    return () => { set.delete(listener); if (!set.size) this.observers.delete(key) }
  }

  observeAll(listener:(key:string,desired:T,confirmed:T,pending:boolean,details?:unknown)=>void) {
    this.allObservers.add(listener)
    for (const [key,entry] of this.entries) listener(key,entry.desired,entry.confirmed,true,entry.options.details?.())
    return () => {this.allObservers.delete(listener)}
  }

  private publish(key: string, entry: Entry<T>, pending: boolean) {
    entry.options.publish(entry.desired, entry.confirmed, pending)
    const details=entry.options.details?.()
    this.observers.get(key)?.forEach(fn => {
      if(details===undefined)fn(entry.desired,entry.confirmed,pending)
      else fn(entry.desired,entry.confirmed,pending,details)
    })
    this.allObservers.forEach(fn=>fn(key,entry.desired,entry.confirmed,pending,details))
  }

  pending(key: string): boolean { return this.entries.has(key) }
  desired(key: string, fallback: T): T { const entry = this.entries.get(key); return entry ? entry.desired : fallback }

  change(key: string, initial: T, next: (current: T) => T, options: Options<T>): void {
    const existing = this.entries.get(key)
    if (existing) {
      existing.desired = next(existing.desired)
      existing.revision++
      existing.options = options
      this.publish(key, existing, true)
      return
    }
    const desired = next(initial)
    if ((options.equivalent ?? Object.is)(initial, desired)) return
    let finish!:()=>void
    const done=new Promise<void>(resolve=>{finish=resolve})
    const entry = { confirmed: initial, desired, revision: 0, options, done, finish }
    this.bump(key)
    this.entries.set(key, entry)
    this.publish(key, entry, true)
    void this.run(key, entry)
  }

  private async run(key: string, entry: Entry<T>): Promise<void> {
    const allowed = () => entry.options.canContinue?.() !== false
    try {
      for (;;) {
        if (!allowed()) return
        const options = entry.options
        if (!(options.equivalent ?? Object.is)(entry.confirmed, entry.desired)) {
          const revision = entry.revision
          const target = entry.desired
          try {
            entry.confirmed = await options.commit(entry.confirmed, target)
          } catch (error) {
            if (!allowed()) return
            // A transport error can be ambiguous: read back the server state if possible.
            if (options.read) {
              try { entry.confirmed = await options.read() } catch { /* last acknowledged state */ }
            }
            if (!allowed()) return
            if (!(options.equivalent ?? Object.is)(entry.confirmed, target)) options.onError(error)
          }
          if (!allowed()) return
          if (entry.revision === revision) entry.desired = entry.confirmed
          this.publish(key, entry, true)
          continue
        }
        // Refresh once per settled batch, not once per click. A click during the
        // read starts another write against the newly confirmed state.
        if (options.read) {
          const revision = entry.revision
          try { entry.confirmed = await options.read() } catch { /* acknowledged state remains usable */ }
          if (!allowed()) return
          if (entry.revision !== revision) {
            this.publish(key, entry, true)
            continue
          }
          entry.desired = entry.confirmed
        }
        break
      }
    } finally {
      if(this.entries.get(key)===entry){this.entries.delete(key);this.bump(key)}
      try {if (allowed()) this.publish(key, entry, false)} finally {entry.finish()}
    }
  }
}

/** Replace only this viewer's vote contribution; other users' counts remain intact. */
export function voteCounts(base: {up: number; down: number}, before: 'up' | 'down' | null, after: 'up' | 'down' | null) {
  return {
    up: Math.max(0, base.up - Number(before === 'up') + Number(after === 'up')),
    down: Math.max(0, base.down - Number(before === 'down') + Number(after === 'down')),
  }
}

// One serialization domain per account and operation type, independent of routes.
const queues = new Map<string, IntentQueue<unknown>>()
if(typeof window!=="undefined")window.addEventListener("community-private-data-cleared",()=>queues.clear())
export function sharedIntentQueue<T>(scope: string, owner: string | null | undefined, sessionIdentity = ""): IntentQueue<T> {
  const key = JSON.stringify([scope, owner ?? '',sessionIdentity])
  let queue = queues.get(key)
  if (!queue) { queue = new IntentQueue<unknown>(); queues.set(key, queue) }
  return queue as IntentQueue<T>
}
