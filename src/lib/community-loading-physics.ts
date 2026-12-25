/** Canvas loader: fixed-step projectile and particle simulation, not a download-progress clock. */
export const loaderWidth = 360
export const loaderHeight = 204

const W = loaderWidth, H = loaderHeight
const GRAVITY = 235
const DT = 1 / 120
const MAX_BUCKETS = 3, MAX_PARTICLES = 540
const X0 = 49, X1 = 311, TOP = 164, BASE = 190
// The trough is a long, open 3-D reservoir: the screen-space water height
// represents volume, not just silhouette area. It has substantial depth
// behind the side profile. A given amount of falling water therefore takes a
// realistic amount of volume to fill it, rather than racing a timer.
const DEPTH = 22, TROUGH_DEPTH = 3.45
const CAPACITY = (X1 - X0 - 8) * DEPTH * TROUGH_DEPTH
const POOL_LEFT=X0+4, POOL_RIGHT=X1-4, POOL_TOP=TOP+1, POOL_FLOOR=BASE-3
const POOL_WIDTH=POOL_RIGHT-POOL_LEFT, SLICES=112, SLICE_WIDTH=POOL_WIDTH/SLICES
// Viewed from the side, the immersed bucket occupies almost the full depth
// of the vessel. Calculating its submerged cross-section is enough to recover
// its excluded volume in this 2.5-D simulation.
const SOLID_DEPTH=TROUGH_DEPTH*.96
type Interval=[number,number]
const N = 43
// Compact implicit liquid surface: a coarse world-space scalar grid, not full-screen
// pixel readback. A single contour covers both free water and captured water.
const FIELD_STEP = 1.25, FX = Math.ceil(W / FIELD_STEP) + 3, FY = Math.ceil(H / FIELD_STEP) + 3
const LEVEL = 1
const coord = (i: number) => (i - 1) * FIELD_STEP

type Bottle = {
  x: number; y: number; vx: number; vy: number; angle: number; angular: number
  size: number; liquid: number; emit: number; age: number; slosh: number; lastDrop: Particle | null; wetArea:number; splashCooldown:number
}
type Particle = {
  x: number; y: number; vx: number; vy: number; r: number; mass: number; age: number
  captured: boolean; contained: boolean; front: boolean; alive: boolean; link: Particle | null; linkRest: number
}
const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val))

type Vec = { x: number; y: number }
type Hull = Vec[]
type Contact = { nx: number; ny: number; depth: number; x: number; y: number }
// Two convex pieces trace the actual SVG in its local viewBox: rounded
// cylindrical body (viewBox x6..94, y6..133), and threaded neck (x38..62,
// y127..152). The neck must not enlarge the side of the entire bucket.
const BODY: Array<[number,number]> = [
  [-44,-55],[-40,-63],[-27,-69],[-13,-72],[0,-72],[13,-72],[27,-69],[40,-63],
  [44,-55],[44,35],[40,44],[27,51],[13,54],[0,55],[-13,54],[-27,51],[-40,44],[-44,35]
]
const NECK: Array<[number,number]> = [
  [-10,49],[10,49],[12,68],[12,72],[9,74],[-9,74],[-12,72],[-12,68]
]
function hulls(b: Bottle): Hull[] {
  const c=Math.cos(b.angle),s=Math.sin(b.angle),k=b.size
  return [BODY,NECK].map(h=>h.map(([x,y])=>({x:b.x+k*(x*c-y*s),y:b.y+k*(x*s+y*c)})))
}
function sliceHull(h:Hull,x:number):Interval|null{
  let lo=Infinity,hi=-Infinity
  for(let i=0;i<h.length;i++){
    const a=h[i],b=h[(i+1)%h.length],dx=b.x-a.x
    if(Math.abs(dx)<1e-8)continue
    const t=(x-a.x)/dx
    if(t>=0&&t<=1){const y=a.y+(b.y-a.y)*t;lo=Math.min(lo,y);hi=Math.max(hi,y)}
  }
  return hi>lo?[lo,hi]:null
}
function mergeIntervals(list:Interval[]):Interval[]{
  if(list.length<2)return list
  list.sort((a,b)=>a[0]-b[0])
  const out:Interval[]=[]
  for(const r of list){const last=out.at(-1);if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else out.push([r[0],r[1]])}
  return out
}
function submergedLength(list:Interval[],y:number):number{
  let sum=0
  for(const [a,b] of list)sum+=Math.max(0,b-Math.max(a,y))
  return sum
}
function diskOverlapsHull(h:Hull,x:number,y:number,r:number):boolean{
  // Separating disk from convex polygon uses actual nearest finite edge or vertex.
  let inside=true,min=Infinity
  for(let i=0;i<h.length;i++){
    const a=h[i],b=h[(i+1)%h.length],dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy
    if(l2<1e-9)continue
    const px=x-a.x,py=y-a.y
    if(px*dy-py*dx>0)inside=false
    const t=clamp((px*dx+py*dy)/l2,0,1),d2=(px-t*dx)**2+(py-t*dy)**2
    min=Math.min(min,d2)
  }
  return inside||min<r*r
}
function rectHull(x0:number,y0:number,x1:number,y1:number): Hull {
  return [{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}]
}
// Nothing spans the opening. Only two end walls and the physical bottom.
const WALL_BOXES=[{x0:X0-2,y0:TOP,x1:X0+3,y1:POOL_FLOOR},{x0:X1-3,y0:TOP,x1:X1+2,y1:POOL_FLOOR},{x0:X0-2,y0:POOL_FLOOR,x1:X1+2,y1:BASE+2}]
const GLASS_WALLS=WALL_BOXES.map(w=>rectHull(w.x0,w.y0,w.x1,w.y1))
type WallBox=(typeof WALL_BOXES)[number]
type SweepHit={t:number;nx:number;ny:number;push:number}
/** Continuous segment vs actual finite glass wall, expanded by drop radius.
 * This prevents a mouth-to-birth offset (or a motion step) tunnelling through
 * the bottom even if BOTH endpoint disks themselves are outside the wall. */
function sweepWall(x0:number,y0:number,x1:number,y1:number,r:number,w:WallBox):SweepHit|null{
  const minX=w.x0-r,maxX=w.x1+r,minY=w.y0-r,maxY=w.y1+r
  const dx=x1-x0,dy=y1-y0
  let enter=0,exit=1,nx=0,ny=0
  for(const [p,d,lo,hi,axis] of [[x0,dx,minX,maxX,0],[y0,dy,minY,maxY,1]]){
    if(Math.abs(d)<1e-9){if(p<lo||p>hi)return null;continue}
    let near=(lo-p)/d,far=(hi-p)/d,normal=-1
    if(near>far){const z=near;near=far;far=z;normal=1}
    if(near>enter){enter=near;nx=axis===0?normal:0;ny=axis===1?normal:0}
    exit=Math.min(exit,far)
    if(enter>exit)return null
  }
  if(enter>1||exit<0)return null
  if(nx===0&&ny===0){
    // The segment began overlapping an expanded wall. Eject at its nearest
    // face, not all the way through the other side.
    const distances=[x0-minX,maxX-x0,y0-minY,maxY-y0]
    let side=0;for(let i=1;i<4;i++)if(distances[i]<distances[side])side=i
    if(distances[side]<0)return null
    return {t:0,nx:side===0?-1:side===1?1:0,ny:side===2?-1:side===3?1:0,push:distances[side]+.04}
  }
  return {t:enter,nx,ny,push:.04}
}
function projection(h:Hull,x:number,y:number):[number,number] {
  let min=Infinity,max=-Infinity
  for(const p of h){const d=p.x*x+p.y*y;min=Math.min(min,d);max=Math.max(max,d)}
  return [min,max]
}
/** Separating Axis Theorem across the actual rotated convex pieces. */
function sat(a:Hull,b:Hull):Contact|null {
  let depth=Infinity,nx=0,ny=0
  for(const h of [a,b])for(let i=0;i<h.length;i++){
    const p=h[i],q=h[(i+1)%h.length],dx=q.x-p.x,dy=q.y-p.y,l=Math.hypot(dx,dy)
    if(l<1e-6)continue
    let x=dy/l,y=-dx/l
    const [amin,amax]=projection(a,x,y),[bmin,bmax]=projection(b,x,y)
    if(amax<=bmin||bmax<=amin)return null
    // Taking the smaller escape distance handles a narrow neck contained in a
    // wider body as well as normal edge contacts.
    const forward=amax-bmin,reverse=bmax-amin,d=Math.min(forward,reverse)
    if(d<depth){depth=d;if(reverse<forward){x=-x;y=-y}nx=x;ny=y}
  }
  if(!Number.isFinite(depth))return null
  const [,amax]=projection(a,nx,ny),[bmin]=projection(b,nx,ny)
  const tx=-ny,ty=nx,[at0,at1]=projection(a,tx,ty),[bt0,bt1]=projection(b,tx,ty)
  const tangent=(Math.max(at0,bt0)+Math.min(at1,bt1))/2,along=(amax+bmin)/2
  return {nx,ny,depth,x:nx*along+tx*tangent,y:ny*along+ty*tangent}
}

/** Seeded PRNG makes our preview reproducible; production runs use a random seed. */
export function makeBucketSimulation(canvas: HTMLCanvasElement, sprite: HTMLImageElement, seed = Math.random() * 0xffffffff) {
  const context = canvas.getContext('2d', { alpha: true })
  if (!context) return null
  const ctx = context
  let randomState = seed >>> 0
  const rand = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
    return randomState / 4294967296
  }
  const range = (a: number, b: number) => a + (b - a) * rand()
  let bottles: Bottle[] = [], drops: Particle[] = []
  const waves = new Float64Array(N), speeds = new Float64Array(N)
  let water = 0, overflow = 0, caught = 0, emitted = 0, escaped = 0
  let flatSurface=POOL_FLOOR, activeCapacity=CAPACITY, displacedVolume=0
  let maxDisplacement=0, maxRise=0, maxWetArea=0, wetSplash=0, submergedInjected=0, blockedSpawns=0
  let shapeCache:Array<{b:Bottle;shapes:Hull[]}>=[], hydroColumns:Array<{x:number;wave:number;solid:Interval[];owners:Array<{b:Bottle;solid:Interval[]}>}>=[]
  const displacedAt=new Float64Array(N), previousDisplaced=new Float64Array(N), displacedWeight=new Float64Array(N)
  let hydroWavePeak=0, displacementOverflow=0, lastHydroY=POOL_FLOOR, maxLevelDrop=0, meanSurface=POOL_FLOOR, lastDisplacement=0
  let blockedFloorBirths=0, actualFloorBirths=0, interiorFloorCorrections=0, interiorBelowFloorSteps=0, outsideWallContacts=0, blockedWallBirths=0
  let stepDebt = 0, untilThrow = 0.025, nextSide = rand() < .5 ? -1 : 1, maxBottles = 0
  const field = new Float32Array(FX * FY), smoothField = new Float32Array(FX * FY)
  const rowMin = new Int16Array(FY), rowMax = new Int16Array(FY)

  function launch() {
    if (bottles.length >= MAX_BUCKETS) return
    const side = nextSide
    nextSide = rand() > .18 ? -side : side
    const speed = range(205, 236)
    bottles.push({
      x: side === 1 ? -38 : W + 38, y: range(112, 149),
      vx: speed * side, vy: range(-239, -217),
      // At least one full rotation during the visible flight. Orientation and spin are independent of position.
      angle: range(-Math.PI, Math.PI),
      angular: range(3.6, 5.0) * (rand() < .35 ? -side : side),
      size: range(.37, .45), liquid: range(950, 1200), emit: 0, age: 0, slosh: range(-.8, .8), lastDrop: null, wetArea:0, splashCooldown:0
    })
    maxBottles = Math.max(maxBottles, bottles.length)
  }

  function particle(x: number, y: number, vx: number, vy: number, r: number, mass: number, contained = false, front = false) {
    if (drops.length >= MAX_PARTICLES || mass <= 0) return null
    // Every splash/emitter uses this same admission check. A contained drop
    // can be generated in the opening or above it, never through its floor.
    if(contained&&!front&&y+r>POOL_FLOOR+.005){blockedFloorBirths++;return null}
    if(contained&&!front&&y+r>TOP&&(x-r<X0+3-.02||x+r>X1-3+.02)){blockedWallBirths++;return null}
    const p: Particle = { x, y, vx, vy, r, mass, age: 0, captured: false, contained, front, alive: true, link: null, linkRest: 0 }
    drops.push(p)
    if(p.contained&&!p.front&&p.y+p.r>POOL_FLOOR+.005)actualFloorBirths++
    return p
  }
  function spill(b: Bottle, dt: number) {
    if (b.liquid <= 0) return
    // Mouth at (0,72) in the original art; rotate that vector with the rigid bottle.
    const sin = Math.sin(b.angle), cos = Math.cos(b.angle)
    const dx = -sin, dy = cos
    const neck = 72 * b.size
    const mx = b.x + dx * neck, my = b.y + dy * neck
    // The liquid is carried by spin. Gravity and centrifugal pressure drive it
    // outward only when the sloshing mass reaches the open end of the neck.
    const acceleration = GRAVITY * dy + b.angular * b.angular * neck * .75
    const target = clamp(acceleration / 100, -1, 1)
    b.slosh += (target - b.slosh) * (1 - Math.exp(-dt * 9))
    if (b.slosh < .12) {
      b.emit = 0
      b.lastDrop = null
      return
    }
    const sourceInTrough=hydroColumns.some(c=>c.owners.some(o=>o.b===b))
    const fullness = clamp(b.liquid / 1150, .1, 1)
    const flow = (24 + 49 * fullness) * clamp(b.slosh, 0, 1)
    b.emit += flow * dt
    while (b.emit >= 1 && b.liquid > 0 && drops.length < MAX_PARTICLES) {
      b.emit -= 1
      // Torricelli-style exit speed plus tangential motion of the rotating mouth.
      const exitSpeed = Math.sqrt(Math.max(0, 2 * acceleration * 24 * fullness)) * range(.66, .98)
      const proposedR = range(1.55, 2.85)
      const mass = Math.min(b.liquid, Math.PI * proposedR * proposedR)
      const r = Math.sqrt(mass / Math.PI)
      // A jet leaves as a locally coherent stream. Randomness comes primarily from
      // tumbling the whole spout, rather than spraying unrelated beads.
      const lateral = range(-12, 12)
      const neckSpread = range(-2.25, 2.25)
      const vx = b.vx - dy * b.angular * neck + dx * exitSpeed + cos * lateral
      const vy = b.vy + dx * b.angular * neck + dy * exitSpeed + sin * lateral
      const mouthX=b.x+dx*(74*b.size+.5),mouthY=b.y+dy*(74*b.size+.5)
      // A real open mouth can inject through a narrow water-filled gap even
      // where a rounded airborne droplet of this radius could not be created.
      if(water>0&&mouthX>POOL_LEFT&&mouthX<POOL_RIGHT&&mouthY<POOL_FLOOR&&mouthY>=waterSurfaceAt(mouthX)&&freeDisk(mouthX,mouthY,.18)){
        b.liquid-=mass;emitted+=mass;submergedInjected+=mass;b.lastDrop=null
        depositAt(mouthX,mass,vx,vy)
        ripple(mouthX,-clamp(exitSpeed*r/85,2,9))
        continue
      }
      let x=mx+dx*(r+1.2)+cos*neckSpread, y=my+dy*(r+1.2)+sin*neckSpread
      const birthBlocked=(xx:number,yy:number)=>{
        // If a bucket is partly in the trough, treat its real mouth and
        // emission trajectory as inside unless they exited through the top.
        // A narrow contact tolerance must not change topology.
        const mouthInterior=mouthX>X0+3&&mouthX<X1-3&&mouthY>=TOP-.6&&mouthY<=BASE+2
        const xInWallSpan=xx+r>X0-2&&xx-r<X1+2
        const throughFloor=(mouthInterior||sourceInTrough&&mouthX>X0-2&&mouthX<X1+2&&mouthY>=TOP-.6)
          &&xInWallSpan&&yy+r>POOL_FLOOR
        if(throughFloor||sweepWall(mouthX,mouthY,xx,yy,r,WALL_BOXES[2])){blockedFloorBirths++;return true}
        if(WALL_BOXES.slice(0,2).some(w=>sweepWall(mouthX,mouthY,xx,yy,r,w))){blockedWallBirths++;return true}
        return false
      }
      if(birthBlocked(x,y)){blockedSpawns++;b.lastDrop=null;continue}
      // Never create a water lobe inside the actual rotating solid or the glass.
      // A tip blocked by the adjacent bucket retains its liquid instead of
      // magically releasing a particle on the opposite side of that body.
      if(!freeDisk(x,y,r)){
        x+=dx*.7;y+=dy*.7
        if(birthBlocked(x,y)||!freeDisk(x,y,r)){blockedSpawns++;b.lastDrop=null;continue}
      }
      // A mouth already beneath the free surface injects into the continuous
      // water volume directly. There is no individual particle traveling
      // through the submerged opaque bucket on its way to the trough.
      if(x>POOL_LEFT&&x<POOL_RIGHT&&y<POOL_FLOOR&&y>=waterSurfaceAt(x)&&water>0){
        b.liquid-=mass;emitted+=mass;submergedInjected+=mass;b.lastDrop=null
        depositAt(x,mass,vx,vy)
        ripple(x,-clamp(exitSpeed*r/85,2,9))
        continue
      }
      const contained=x>POOL_LEFT&&x<POOL_RIGHT&&y>POOL_TOP&&y<POOL_FLOOR
      const p = particle(x,y,vx,vy,r,mass,contained)
      if (!p) {b.lastDrop=null;break}
      if(sourceInTrough&&mouthY>=TOP-.6&&mouthX>X0-2&&mouthX<X1+2&&p.x+p.r>X0-2&&p.x-p.r<X1+2&&p.y+p.r>POOL_FLOOR+.005)actualFloorBirths++
      const previous = b.lastDrop
      if (previous?.alive && !previous.captured && previous.age < .09) {
        const rest = p.r + previous.r, d = Math.hypot(previous.x-p.x,previous.y-p.y)
        if (d < rest * 2.5 + 1) { p.link = previous; p.linkRest = rest }
      }
      b.lastDrop = p
      b.liquid -= mass
      emitted += mass
    }
  }

  function fluidNeighbors(dt: number) {
    // A newly emitted jet also has thin tensile liquid ligaments. They carry
    // surface tension until stretch/shear exceeds the thin bridge's stability
    // range, at which point it breaks permanently and both lobes fly freely.
    // Neighbor cohesion below can later reunite droplets on actual contact.
    for (const a of drops) {
      const b = a.link
      if (!b) continue
      const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)
      const maxStretch=a.linkRest * 2.65 + 1.2
      if (!b.alive || b.captured || d>maxStretch || d<1e-5 || (a.contained !== b.contained && Math.abs(a.x-b.x)>4 && Math.min(a.y,b.y)>TOP+1)) {a.link=null;continue}
      const nx=dx/d,ny=dy/d
      const radial=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny
      // Tensile elastic + viscous; compressive pressure comes from pairs below.
      const impulse=clamp((Math.max(0,d-a.linkRest)*115+Math.max(0,radial)*1.8)*dt,0,8)
      const wa=b.mass/(a.mass+b.mass),wb=1-wa
      a.vx+=nx*impulse*wa;a.vy+=ny*impulse*wa;b.vx-=nx*impulse*wb;b.vy-=ny*impulse*wb
    }
    // Near-neighbor symmetric pressure/cohesion and viscosity. Attractive force is
    // short range, so a jet can stretch and break into droplets instead of being
    // held together by artificial fixed connections. The impulse is pairwise and
    // mass weighted; no liquid is created or removed at this stage.
    const cellSize = 11
    const buckets = new Map<number, number[]>()
    const key = (ix: number, iy: number) => ix + iy * 512
    for (let i = 0; i < drops.length; i++) {
      const p = drops[i]
      if (p.captured) continue
      const k = key(Math.floor(p.x / cellSize), Math.floor(p.y / cellSize))
      const list = buckets.get(k)
      if (list) list.push(i)
      else buckets.set(k, [i])
    }
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i]
      if (a.captured) continue
      const ix = Math.floor(a.x / cellSize), iy = Math.floor(a.y / cellSize)
      for (let gy = iy - 1; gy <= iy + 1; gy++) for (let gx = ix - 1; gx <= ix + 1; gx++) {
        const list = buckets.get(key(gx, gy))
        if (!list) continue
        for (const j of list) {
          if (j <= i) continue
          const b = drops[j]
          // The glass is an actual boundary, not a link between water on its two sides.
          if (a.front !== b.front || (a.contained !== b.contained && (a.y > TOP + 2 || b.y > TOP + 2))) continue
          const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy
          const rest = (a.r + b.r) * .86, cutoff = rest + 5.2
          if (d2 > cutoff * cutoff || d2 < 1e-7) continue
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d
          const proximity = 1 - d / cutoff
          // Compression stiffens rapidly; surface attraction fades as the bridge thins.
          const force = d < rest ? (d - rest) * 260 : (d - rest) * 83 * proximity
          const impulse = clamp(force * dt, -8, 5)
          const visc = 5.6 * proximity * dt
          const x = impulse * nx + (b.vx - a.vx) * visc
          const y = impulse * ny + (b.vy - a.vy) * visc
          const wa = b.mass / (a.mass + b.mass), wb = 1 - wa
          a.vx += x * wa; a.vy += y * wa; b.vx -= x * wb; b.vy -= y * wb
        }
      }
    }
  }

  function resolveContact(a: Bottle,b: Bottle|null,c: Contact) {
    const {nx,ny,depth,x,y}=c
    const massA=1.15+a.liquid/1100,massB=b?1.15+b.liquid/1100:Infinity
    const ia=1/massA,ib=b?1/massB:0
    const inertiaA=ia/(a.size*a.size*(88*88+142*142)/12)
    const inertiaB=b?ib/(b.size*b.size*(88*88+142*142)/12):0
    const rax=x-a.x,ray=y-a.y,rbx=b?x-b.x:0,rby=b?y-b.y:0
    // Correct overlap first, weighted by mass, then resolve the contact's
    // velocity including the angular velocity of each contact point.
    const sep=Math.max(0,depth-.12)*.72/(ia+ib)
    a.x-=nx*sep*ia;a.y-=ny*sep*ia
    if(b){b.x+=nx*sep*ib;b.y+=ny*sep*ib}
    const rvx=(b?b.vx-b.angular*rby:0)-(a.vx-a.angular*ray)
    const rvy=(b?b.vy+b.angular*rbx:0)-(a.vy+a.angular*rax)
    const vn=rvx*nx+rvy*ny
    if(vn>=0)return
    const crossA=rax*ny-ray*nx,crossB=rbx*ny-rby*nx
    const j=-(Math.abs(vn)>45?1.42:1.05)*vn/(ia+ib+crossA*crossA*inertiaA+crossB*crossB*inertiaB)
    const tx=-ny,ty=nx,vt=rvx*tx+rvy*ty
    const ta=rax*ty-ray*tx,tb=rbx*ty-rby*tx
    const jt=clamp(-vt/(ia+ib+ta*ta*inertiaA+tb*tb*inertiaB),-j*.21,j*.21)
    const ix=j*nx+jt*tx,iy=j*ny+jt*ty
    a.vx-=ix*ia;a.vy-=iy*ia;a.angular-= (rax*iy-ray*ix)*inertiaA
    if(b){b.vx+=ix*ib;b.vy+=iy*ib;b.angular+=(rbx*iy-rby*ix)*inertiaB}
    a.angular=clamp(a.angular,-9,9);if(b)b.angular=clamp(b.angular,-9,9)
    if(!b&&water>0&&j>35)ripple(x,clamp(j*.06,3,15))
  }
  function bottleCollisions() {
    // Multiple small position/velocity corrections for compound shapes avoid
    // neck/body overlaps and keep wall contacts stable. Broad phase is only a
    // rejection test; all actual contacts come from the polygon silhouettes.
    for(let pass=0;pass<3;pass++){
      let changed=false
      for(let i=0;i<bottles.length;i++){
        const a=bottles[i]
        for(let j=i+1;j<bottles.length;j++){
          const b=bottles[j]
          if(Math.hypot(b.x-a.x,b.y-a.y)>(a.size+b.size)*86)continue
          for(let k=0;k<2;k++)for(let l=0;l<2;l++){
            const c=sat(hulls(a)[k],hulls(b)[l])
            if(c){resolveContact(a,b,c);changed=true}
          }
        }
        // The opening is deliberately NOT a collider. Only side rim, side walls
        // and floor can contact the bucket; the interior air has no solid surface.
        if(a.y+82*a.size<TOP||a.y-82*a.size>BASE+2||a.x+82*a.size<X0-2||a.x-82*a.size>X1+2)continue
        for(let k=0;k<2;k++)for(const wall of GLASS_WALLS){
          const c=sat(hulls(a)[k],wall)
          if(c){resolveContact(a,null,c);changed=true}
        }
      }
      if(!changed)break
    }
  }
  function surface() {return flatSurface}
  function waveAt(x:number){
    const t=clamp((x-POOL_LEFT)/POOL_WIDTH*(N-1),0,N-1),a=Math.floor(t),b=Math.min(N-1,a+1)
    return waves[a]*(1-(t-a))+waves[b]*(t-a)
  }
  function waterSurfaceAt(x:number) {return clamp(flatSurface+waveAt(x),POOL_TOP,POOL_FLOOR)}
  function freeDisk(x:number,y:number,r:number){
    // Broad phase is only an inexpensive rejection; the actual inside test
    // follows the same oriented SVG hulls used by the rigid-body solver.
    for(const {b,shapes} of shapeCache)if(Math.hypot(x-b.x,y-b.y)<b.size*87+r)
      for(const h of shapes)if(diskOverlapsHull(h,x,y,r))return false
    if(y+ r>TOP&&y-r<BASE+2&&x+r>X0-2&&x-r<X1+2)
      for(const h of GLASS_WALLS)if(diskOverlapsHull(h,x,y,r))return false
    return true
  }
  function prepareHydro(){
    shapeCache=bottles.map(b=>({b,shapes:hulls(b)}))
    const wet=shapeCache.filter(({b})=>b.y+86*b.size>=POOL_TOP&&b.y-86*b.size<=POOL_FLOOR&&b.x+86*b.size>=POOL_LEFT&&b.x-86*b.size<=POOL_RIGHT)
    hydroColumns=[]
    for(let i=0;i<SLICES;i++){
      const x=POOL_LEFT+(i+.5)*SLICE_WIDTH, all:Interval[]=[], owners:Array<{b:Bottle;solid:Interval[]}>=[]
      for(const {b,shapes} of wet){
        if(Math.abs(x-b.x)>86*b.size)continue
        const list:Interval[]=[]
        for(const h of shapes){
          const r=sliceHull(h,x)
          if(r){const lo=Math.max(POOL_TOP,r[0]),hi=Math.min(POOL_FLOOR,r[1]);if(hi>lo)list.push([lo,hi])}
        }
        const solid=mergeIntervals(list)
        if(solid.length){owners.push({b,solid});for(const r of solid)all.push([r[0],r[1]])}
      }
      hydroColumns.push({x,wave:waveAt(x),solid:mergeIntervals(all),owners})
    }
  }
  function volumeAt(level:number){
    let liquid=0
    for(const c of hydroColumns){
      const y=clamp(level+c.wave,POOL_TOP,POOL_FLOOR)
      liquid+=(POOL_FLOOR-y)*TROUGH_DEPTH-submergedLength(c.solid,y)*SOLID_DEPTH
    }
    return Math.max(0,liquid*SLICE_WIDTH)
  }
  function emitOverflow(mass:number,x:number,vx:number){
    if(mass<=1e-8)return
    overflow+=mass
    // Entire front opening can overflow locally. Split an appreciable
    // displaced volume into a small sheet of actual, mass-carrying lobes.
    const count=Math.min(7,Math.max(1,Math.ceil(mass/22)))
    for(let j=0;j<count;j++){
      const m=mass/count,r=Math.sqrt(m/Math.PI)
      if(!particle(clamp(x+range(-5,5),POOL_LEFT,POOL_RIGHT),POOL_TOP-.8,vx*.15+range(-34,34),range(10,46),r,m,false,true))escaped+=m
    }
  }
  function depositAt(x:number,mass:number,vx:number,vy:number){
    const accepted=Math.min(mass,Math.max(0,activeCapacity-water))
    water+=accepted;caught+=accepted
    // Immediate approximate height response; the volume equation below
    // resolves the exact level after this step's contacts and incoming water.
    flatSurface-=accepted/(POOL_WIDTH*TROUGH_DEPTH)
    emitOverflow(Math.max(0,mass-accepted),x,vx)
    if(vy>25)ripple(x,clamp(vy/28,1,10))
  }
  function solveWaterLevel(allowOverflow=true){
    // V(h) is monotone: integrate the space under the surface minus the
    // actual union of immersed solid intervals, scaled by physical depth.
    for(const c of hydroColumns)c.wave=waveAt(c.x)
    activeCapacity=volumeAt(POOL_TOP-6)
    if(allowOverflow&&water>activeCapacity+1e-7){
      const excess=water-activeCapacity
      water=activeCapacity;displacementOverflow+=excess
      // Prefer the position with the deepest immersed obstacle or highest crest.
      let bestX=POOL_LEFT+POOL_WIDTH*.5,best=-Infinity
      for(const c of hydroColumns){const score=submergedLength(c.solid,POOL_TOP)*.7-waveAt(c.x)
        if(score>best){best=score;bestX=c.x}}
      emitOverflow(excess,bestX,0)
    }
    if(water<=1e-8){flatSurface=POOL_FLOOR+6;displacedVolume=0;meanSurface=POOL_FLOOR;return}
    let lo=POOL_TOP-6,hi=POOL_FLOOR+6
    // At this fixed scale, 18 bisection steps resolve ~0.00013 world pixels.
    for(let i=0;i<18;i++){const m=(lo+hi)/2;if(volumeAt(m)>water)lo=m;else hi=m}
    flatSurface=(lo+hi)/2
    displacedVolume=0;meanSurface=0
    for(const c of hydroColumns){
      const y=waterSurfaceAt(c.x)
      displacedVolume+=submergedLength(c.solid,y)*SOLID_DEPTH*SLICE_WIDTH
      meanSurface+=y/SLICES
    }
    maxDisplacement=Math.max(maxDisplacement,displacedVolume)
    // Compare the *actual mean free surface*, not the unconstrained bisection
    // parameter (which can pass above the rim when the glass is brim-full).
    maxRise=Math.max(maxRise,POOL_FLOOR-water/(POOL_WIDTH*TROUGH_DEPTH)-meanSurface)
    if(displacedVolume<lastDisplacement)maxLevelDrop=Math.max(maxLevelDrop,meanSurface-lastHydroY)
    lastHydroY=meanSurface;lastDisplacement=displacedVolume
  }
  function coupleHydro(dt:number){
    displacedAt.fill(0);displacedWeight.fill(0)
    const wet=new Map<Bottle,number>()
    for(const c of hydroColumns){
      const y=waterSurfaceAt(c.x),length=submergedLength(c.solid,y)
      const t=(c.x-POOL_LEFT)/POOL_WIDTH*(N-1),a=Math.floor(t),b=Math.min(N-1,a+1),f=t-a
      displacedAt[a]+=length*(1-f);displacedWeight[a]+=1-f;displacedAt[b]+=length*f;displacedWeight[b]+=f
      for(const o of c.owners)wet.set(o.b,(wet.get(o.b)||0)+submergedLength(o.solid,y)*SLICE_WIDTH)
    }
    for(let i=0;i<N;i++){
      const now=water>1e-6?displacedAt[i]/Math.max(1e-7,displacedWeight[i]):0
      // Local derivative of occupied cross-section is a real moving volume
      // source/sink. Entry pushes a crest up, exit draws a wake down, and a
      // moving bucket pushes water on its leading side.
      const d=now-previousDisplaced[i]
      const impulse=clamp(-d*13,-18,18)
      if(water>1e-6)speeds[i]+=impulse
      previousDisplaced[i]=now
      hydroWavePeak=Math.max(hydroWavePeak,Math.abs(impulse))
    }
    for(const b of bottles){
      const area=wet.get(b)||0,change=area-b.wetArea
      b.splashCooldown=Math.max(0,b.splashCooldown-dt)
      b.wetArea=area;maxWetArea=Math.max(maxWetArea,area)
      if(area<=0||water<=0)continue
      // Archimedes-like buoyancy relative to the mass of shell + remaining
      // water, and hydrodynamic drag. The empty barrel is more buoyant than a
      // full one. Off-centre entry receives damping rather than explosive spin.
      const fraction=clamp(area/(10800*b.size*b.size),0,1)
      const shellMass=1.15+b.liquid/1100
      b.vy-=GRAVITY*(4.0/shellMass)*fraction*dt
      b.vx*=Math.exp(-dt*2.15*fraction)
      b.vy*=Math.exp(-dt*3.8*fraction)
      b.angular*=Math.exp(-dt*3.0*fraction)
      // Splash only on measurable displaced area and actual rigid-body motion.
      // It is drawn from the captured liquid, not created by a visual effect.
      const motion=Math.hypot(b.vx,b.vy)
      if(change>1.8&&motion>45&&b.splashCooldown===0){
        const budget=Math.min(water*.014,change*SOLID_DEPTH*.35,62)
        if(budget<3)continue
        let spray=0
        const extent=b.size*(44*Math.abs(Math.cos(b.angle))+74*Math.abs(Math.sin(b.angle)))
        for(const side of [-1,1]){
          const mass=budget/2,r=Math.sqrt(mass/Math.PI)
          const x=clamp(b.x+side*(extent+r+.8),POOL_LEFT+r,POOL_RIGHT-r),y=waterSurfaceAt(x)-r-.2
          if(freeDisk(x,y,r)&&particle(x,y,b.vx*.22+side*range(22,55),-clamp(Math.abs(b.vy)*.45+motion*.12,30,150),r,mass,true))spray+=mass
        }
        water-=spray;wetSplash+=spray
        if(spray>0)b.splashCooldown=.035
      }
    }
  }
  function particleAgainstBottle(p:Particle,b:Bottle,shapes:Hull[]) {
    if(p.front||Math.hypot(p.x-b.x,p.y-b.y)>b.size*86+p.r)return
    for(const h of shapes){
      let maximum=-Infinity,normalX=0,normalY=0,minDist2=Infinity,closestX=0,closestY=0
      for(let i=0;i<h.length;i++){
        const a=h[i],c=h[(i+1)%h.length],dx=c.x-a.x,dy=c.y-a.y,l2=dx*dx+dy*dy
        if(l2<1e-8)continue
        const l=Math.sqrt(l2),nx=dy/l,ny=-dx/l,px=p.x-a.x,py=p.y-a.y
        const distance=px*nx+py*ny
        if(distance>maximum){maximum=distance;normalX=nx;normalY=ny}
        const t=clamp((px*dx+py*dy)/l2,0,1),x=px-t*dx,y=py-t*dy,d2=x*x+y*y
        if(d2<minDist2){minDist2=d2;closestX=x;closestY=y}
      }
      let depth=0
      if(maximum<=0){depth=p.r-maximum}
      else if(minDist2<p.r*p.r&&minDist2>1e-9){
        const d=Math.sqrt(minDist2);normalX=closestX/d;normalY=closestY/d;depth=p.r-d
      }
      if(depth<=0)continue
      p.x+=normalX*(depth+.08);p.y+=normalY*(depth+.08)
      const rx=p.x-b.x,ry=p.y-b.y
      const bx=b.vx-b.angular*ry,by=b.vy+b.angular*rx
      const vn=(p.vx-bx)*normalX+(p.vy-by)*normalY
      if(vn<0){p.vx-=normalX*vn*1.38;p.vy-=normalY*vn*1.38;p.link=null}
    }
  }
  function crossesOpening(p:Particle,oldX:number,oldY:number){
    if(oldY<=POOL_TOP&&p.y>POOL_TOP){
      const x=oldX+(p.x-oldX)*clamp((POOL_TOP-oldY)/(p.y-oldY),0,1)
      return x>=X0+3+p.r&&x<=X1-3-p.r
    }
    return oldX>=X0+3+p.r&&oldX<=X1-3-p.r&&oldY>=POOL_TOP&&oldY<=POOL_FLOOR-p.r
  }
  function bounceOutsideWalls(p:Particle,oldX:number,oldY:number){
    if(p.front)return
    let hit:SweepHit|null=null
    for(const wall of WALL_BOXES){
      const test=sweepWall(oldX,oldY,p.x,p.y,p.r,wall)
      if(test&&(!hit||test.t<hit.t))hit=test
    }
    if(!hit)return
    p.x=oldX+(p.x-oldX)*hit.t+hit.nx*hit.push
    p.y=oldY+(p.y-oldY)*hit.t+hit.ny*hit.push
    const vn=p.vx*hit.nx+p.vy*hit.ny
    if(vn<0){p.vx-=hit.nx*vn*1.47;p.vy-=hit.ny*vn*1.47}
    p.link=null;outsideWallContacts++
  }
  function keepInteriorDrop(p:Particle){
    // The floor is a hard geometric constraint on an entered drop *regardless*
    // of its velocity. Bucket contact can push it down and reverse its velocity
    // in one step; relying on the downward-only pool capture missed that case.
    if(p.y+p.r<TOP-.04&&p.vy<0){p.contained=false;return}
    const left=X0+3+p.r+.035,right=X1-3-p.r-.035,bottom=POOL_FLOOR-p.r-.035
    if(p.y+p.r>TOP){
      if(p.x<left){p.x=left;p.vx=Math.abs(p.vx)*.42;p.link=null}
      if(p.x>right){p.x=right;p.vx=-Math.abs(p.vx)*.42;p.link=null}
    }
    const floorContact=p.y>bottom
    if(floorContact){p.y=bottom;interiorFloorCorrections++;p.link=null}
    const wet=p.y+p.r>=waterSurfaceAt(p.x)-.045
    if(wet&&(p.vy>0||floorContact)){
      if(freeDisk(p.x,p.y,Math.max(.25,p.r*.70)))hitPool(p)
      else if(floorContact){
        // A droplet squeezed into the actual floor/body contact cannot become
        // a particle below the glass. Let its mass flow into the connected
        // continuous liquid around the obstruction instead.
        depositAt(p.x,p.mass,p.vx,p.vy)
        p.captured=true
      }
    }
    if(floorContact&&!p.captured)p.vy=-Math.max(5,Math.abs(p.vy)*.3)
    if(!p.captured&&p.y+p.r>POOL_FLOOR+.005)interiorBelowFloorSteps++
  }
  function ripple(x: number, strength: number) {
    const i = clamp(Math.round((x - X0 - 4) / (X1 - X0 - 8) * (N - 1)), 1, N - 2)
    speeds[i] += strength
    speeds[i - 1] += strength * .44
    speeds[i + 1] += strength * .44
  }

  function hitPool(p: Particle) {
    // A small fraction of an incoming drop is reflected as splash; mass is
    // removed from what is deposited, so later re-entry cannot create water.
    const room = Math.max(0, activeCapacity - water)
    const sprayMass = p.vy > 100 && drops.length < MAX_PARTICLES - 3 && room > p.mass ? p.mass * .22 : 0
    depositAt(p.x,p.mass-sprayMass,p.vx,p.vy)
    ripple(p.x, clamp(p.vy * p.r / 50, 3, 12))
    if (sprayMass > 0) {
      // A crown of small water lobes leaves the impact surface, carrying only
      // the reflected portion of the original droplet's actual mass.
      const count = sprayMass > 5.0 ? 2 : 1
      for (let i = 0; i < count; i++) {
        const mass = sprayMass / count, r = Math.sqrt(mass / Math.PI)
        const lateral = count === 2 ? (i === 0 ? -1 : 1) * range(28,62) : range(-40,40)
        const x=p.x+lateral*.025,y=waterSurfaceAt(x)-r*.3
        if(freeDisk(x,y,r)&&particle(x,y,p.vx*.25+lateral,-clamp(p.vy*range(.26,.40),25,114),r,mass,true))continue
        // If solid blocks the splash, conserve its mass in the reservoir.
        depositAt(p.x,mass,p.vx,p.vy)
      }
    }
    p.captured = true
  }

  function tick(dt: number) {
    untilThrow -= dt
    if (untilThrow <= 0 && bottles.length < MAX_BUCKETS) {
      launch()
      untilThrow = range(.64, .82)
    }
    for (const b of bottles) {
      b.age += dt
      b.vy += GRAVITY * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.angle += b.angular * dt
      b.angular *= Math.exp(-dt * .035)
    }
    bottleCollisions()
    bottles = bottles.filter(b => !(b.age > 7.5 || b.y > H + 90 || (b.age > .7 && (b.x < -100 || b.x > W + 100))))
    prepareHydro()
    solveWaterLevel()
    coupleHydro(dt)
    for(const b of bottles)spill(b,dt)
    const bottleShapes=shapeCache
    fluidNeighbors(dt)
    // Length snapshot: reflected particles begin integration on the next step.
    const len = drops.length
    for (let i = 0; i < len; i++) {
      const p = drops[i]
      p.age += dt
      const oldY = p.y, oldX = p.x
      p.vy += GRAVITY * dt
      const drag = Math.exp(-dt * .23)
      p.vx *= drag; p.vy *= drag
      p.x += p.vx * dt; p.y += p.vy * dt
      // Classify the actual free-flight path through the open top BEFORE
      // bucket contact can push an entered drop far enough to skip the gate.
      if(!p.front&&!p.contained&&crossesOpening(p,oldX,oldY))p.contained=true
      for(const {b,shapes} of bottleShapes)particleAgainstBottle(p,b,shapes)
      if(p.front)continue
      if(!p.contained&&crossesOpening(p,oldX,oldY))p.contained=true
      if(p.contained)keepInteriorDrop(p)
      else bounceOutsideWalls(p,oldX,oldY)
    }
    drops = drops.filter(p => {
      if (p.captured) {p.alive=false;return false}
      if (p.age < 3 && p.y < H + 35 && p.x > -80 && p.x < W + 80) return true
      escaped += p.mass
      p.alive=false
      return false
    })
    // Discrete damped shallow-water wave equation with reflecting end walls.
    for (let i = 0; i < N; i++) {
      const l = waves[Math.max(0, i - 1)], r = waves[Math.min(N - 1, i + 1)]
      speeds[i] += (225 * (l + r - 2 * waves[i]) - 28 * waves[i] - 4.9 * speeds[i]) * dt
    }
    let mean = 0
    for (let i = 0; i < N; i++) { waves[i] += speeds[i] * dt; mean += waves[i] }
    for (let i = 0; i < N; i++) waves[i] = clamp(waves[i] - mean / N, -5.5, 5.5)
    solveWaterLevel()
  }

  const grad = (y0: number, y1: number, stops: Array<[number,string]>) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1)
    for (const [offset,color] of stops) g.addColorStop(offset,color)
    return g
  }


  function buildWaterField() {
    field.fill(0); rowMin.fill(FX); rowMax.fill(-1)
    function mark(y: number, lo: number, hi: number) {
      rowMin[y] = Math.min(rowMin[y], lo); rowMax[y] = Math.max(rowMax[y], hi)
    }
    if (water > .05) {
      // Same scalar field for reservoir and airborne fluid. No separate blue pane:
      // the surface and a falling jet combine into one silhouette as they touch.
      const begin = X0 + 4, end = X1 - 4, bottom = BASE - 2.6
      const lo = Math.max(0, Math.floor((begin - 2) / FIELD_STEP) + 1)
      const hi = Math.min(FX - 1, Math.ceil((end + 2) / FIELD_STEP) + 1)
      const y0 = Math.max(0, Math.floor((surface() - 8) / FIELD_STEP) + 1)
      const y1 = Math.min(FY - 1, Math.ceil((bottom + 2) / FIELD_STEP) + 1)
      for (let gy = y0; gy <= y1; gy++) {
        const y = coord(gy)
        mark(gy, lo, hi)
        for (let gx = lo; gx <= hi; gx++) {
          const x = coord(gx)
          const sy = waterSurfaceAt(x)
          const sd = Math.min(x - begin, end - x, y - sy, bottom - y)
          field[gy * FX + gx] = clamp(LEVEL + sd / 1.35, 0, 2.3)
        }
      }
    }
    for (const p of drops) {
      if (p.captured) continue
      const speed = Math.hypot(p.vx, p.vy)
      const ax = speed > 1 ? p.vx / speed : 1, ay = speed > 1 ? p.vy / speed : 0
      // An oriented compact kernel maintains approximate visible cross-section.
      // Nearby kernels merge naturally into smooth ligaments via their density;
      // well separated kernels resolve to independent round/elongated drops.
      const stretch = 1 + clamp(speed / 380, 0, .69)
      const long = Math.max(1.55, p.r * 1.95 * stretch), short = Math.max(1.22, p.r * 1.95 / stretch)
      const rx = Math.hypot(long * ax, short * ay), ry = Math.hypot(long * ay, short * ax)
      const x0 = Math.max(0, Math.floor((p.x - rx) / FIELD_STEP) + 1), x1 = Math.min(FX - 1, Math.ceil((p.x + rx) / FIELD_STEP) + 1)
      const y0 = Math.max(0, Math.floor((p.y - ry) / FIELD_STEP) + 1), y1 = Math.min(FY - 1, Math.ceil((p.y + ry) / FIELD_STEP) + 1)
      for (let gy = y0; gy <= y1; gy++) {
        const dy = coord(gy) - p.y
        mark(gy, x0, x1)
        for (let gx = x0; gx <= x1; gx++) {
          const x = coord(gx), y = coord(gy)
          if (p.contained && (y>TOP+1&&(x<X0+3.3||x>X1-3.3)||y>POOL_FLOOR-.35)) continue
          const dx = x - p.x
          const u = (dx * ax + dy * ay) / long, v = (-dx * ay + dy * ax) / short
          const q = u*u + v*v
          if (q < 1) {
            const k = 1 - q
            field[gy * FX + gx] += 2.64 * k * k
          }
        }
      }
    }
    // A cohesive liquid ligament between consecutive physically connected
    // lobes is narrower as it stretches. It contributes to the *same* scalar
    // surface, therefore bends into the adjacent lobe and pool without seams.
    for (const p of drops) {
      const q=p.link
      if (!q?.alive || q.captured || p.captured) continue
      const vx=q.x-p.x,vy=q.y-p.y,d2=vx*vx+vy*vy
      const distance=Math.sqrt(d2), maxStretch=p.linkRest*2.65+1.2
      if (distance>maxStretch || d2<1e-7) continue
      const extension=Math.max(1,distance/p.linkRest)
      const taper=1-.45*clamp((distance-p.linkRest)/(maxStretch-p.linkRest),0,1)
      const radius=Math.max(.65,(p.r+q.r)*.34*taper/Math.sqrt(extension))
      const support=radius*2.0
      const x0=Math.max(0,Math.floor((Math.min(p.x,q.x)-support)/FIELD_STEP)+1)
      const x1=Math.min(FX-1,Math.ceil((Math.max(p.x,q.x)+support)/FIELD_STEP)+1)
      const y0=Math.max(0,Math.floor((Math.min(p.y,q.y)-support)/FIELD_STEP)+1)
      const y1=Math.min(FY-1,Math.ceil((Math.max(p.y,q.y)+support)/FIELD_STEP)+1)
      for(let gy=y0;gy<=y1;gy++){
        mark(gy,x0,x1)
        const y=coord(gy)
        for(let gx=x0;gx<=x1;gx++){
          const x=coord(gx)
          if ((p.contained||q.contained)&&y>TOP+2&&(x<X0+3.3||x>X1-3.3||y>POOL_FLOOR-.35)) continue
          const t=clamp(((x-p.x)*vx+(y-p.y)*vy)/d2,0,1)
          const dx=x-(p.x+t*vx),dy=y-(p.y+t*vy)
          const kernel=(dx*dx+dy*dy)/(support*support)
          if(kernel<1) {
            // Wider at the lobes, thinner in the middle; a pulsating filament
            // is caused by the fluctuating stretch between actual particles.
            const endpoint=.86+.33*Math.abs(t-.5)
            const k=1-kernel
            field[gy*FX+gx]+=2.35*k*k*endpoint
          }
        }
      }
    }
  }

  function drawWaterField() {
    buildWaterField()
    // A conservative tent filter smooths the compact density grid (not rendered
    // pixels). It softens stair steps where multiple tiny lobes form a ligament.
    smoothField.fill(0)
    for (let gy=1;gy<FY-1;gy++) {
      const start=Math.max(1,Math.min(rowMin[gy-1],rowMin[gy],rowMin[gy+1])-1)
      const end=Math.min(FX-2,Math.max(rowMax[gy-1],rowMax[gy],rowMax[gy+1])+1)
      for(let gx=start;gx<=end;gx++){
        const i=gy*FX+gx
        smoothField[i]=field[i]*.74+(field[i-1]+field[i+1]+field[i-FX]+field[i+FX])*.065
      }
    }
    // Exclude the exact continuous solid silhouettes from the common water
    // field after smoothing. Its meniscus follows the bucket rather than
    // painting transparent masses or droplets inside the opaque bucket.
    for(const {b,shapes} of shapeCache){
      const lo=Math.max(0,Math.floor((b.x-87*b.size)/FIELD_STEP)+1)
      const hi=Math.min(FX-1,Math.ceil((b.x+87*b.size)/FIELD_STEP)+1)
      for(let gx=lo;gx<=hi;gx++){
        const x=coord(gx)
        for(const h of shapes){
          const interval=sliceHull(h,x);if(!interval)continue
          const y0=Math.max(0,Math.ceil(interval[0]/FIELD_STEP)+1),y1=Math.min(FY-1,Math.floor(interval[1]/FIELD_STEP)+1)
          for(let gy=y0;gy<=y1;gy++)smoothField[gy*FX+gx]=0
        }
      }
    }
    const body = new Path2D(), edge = new Path2D(), sheen = new Path2D()
    const iso = (a: number, b: number) => Math.abs(b-a) < 1e-6 ? .5 : clamp((LEVEL-a)/(b-a),0,1)
    // Each row processes only the touched bands. Solid cells are coalesced into
    // horizontal runs; the outline and its light-facing highlights are partial
    // cells of a marching-squares field. No CPU pixel readback or full-screen blur.
    for (let gy = 0; gy < FY - 1; gy++) {
      const lo = Math.max(0,Math.min(rowMin[Math.max(0,gy-1)],rowMin[gy],rowMin[gy+1],rowMin[Math.min(FY-1,gy+2)])-2)
      const hi = Math.min(FX-2,Math.max(rowMax[Math.max(0,gy-1)],rowMax[gy],rowMax[gy+1],rowMax[Math.min(FY-1,gy+2)])+1)
      if (lo > hi) continue
      let solid = -1
      const y = coord(gy)
      const flush = (gx: number) => {
        if (solid >= 0) { body.rect(coord(solid),y,(gx-solid)*FIELD_STEP,FIELD_STEP); solid=-1 }
      }
      for (let gx = lo; gx <= hi; gx++) {
        const x = coord(gx), x2=x+FIELD_STEP, y2=y+FIELD_STEP
        const i=gy*FX+gx, a=smoothField[i], b=smoothField[i+1], c=smoothField[i+FX+1], d=smoothField[i+FX]
        const mask=(a>=LEVEL?1:0)|(b>=LEVEL?2:0)|(c>=LEVEL?4:0)|(d>=LEVEL?8:0)
        if (mask===15) {if(solid<0)solid=gx;continue}
        flush(gx)
        if (!mask) continue
        // Corner coordinates [A,B,C,D], followed by isovalues on [T,R,B,L].
        const points = [
          [x,y],[x2,y],[x2,y2],[x,y2],
          [x+iso(a,b)*FIELD_STEP,y],
          [x2,y+iso(b,c)*FIELD_STEP],
          [x+iso(d,c)*FIELD_STEP,y2],
          [x,y+iso(a,d)*FIELD_STEP]
        ]
        const poly = (...ids: number[]) => {
          body.moveTo(points[ids[0]][0],points[ids[0]][1])
          for (let ii=1;ii<ids.length;ii++)body.lineTo(points[ids[ii]][0],points[ids[ii]][1])
          body.closePath()
        }
        // Polygons are clockwise; directed contour has liquid on the right.
        // Highlights therefore follow upward/left-facing parts of the same surface.
        const line = (from: number,to: number) => {
          const p=points[from],q=points[to]
          edge.moveTo(p[0],p[1]);edge.lineTo(q[0],q[1])
          if ((q[0]-p[0])*.75+(p[1]-q[1])*.45>0) {
            sheen.moveTo(p[0],p[1]);sheen.lineTo(q[0],q[1])
          }
        }
        switch(mask){
          case 1:poly(0,4,7);line(4,7);break
          case 2:poly(4,1,5);line(5,4);break
          case 3:poly(0,1,5,7);line(5,7);break
          case 4:poly(5,2,6);line(6,5);break
          case 5:
            if(a+b+c+d>=4*LEVEL){poly(0,4,5,2,6,7);line(4,5);line(6,7)}
            else{poly(0,4,7);poly(5,2,6);line(4,7);line(6,5)}
            break
          case 6:poly(4,1,2,6);line(6,4);break
          case 7:poly(0,1,2,6,7);line(6,7);break
          case 8:poly(7,6,3);line(7,6);break
          case 9:poly(0,4,6,3);line(4,6);break
          case 10:
            if(a+b+c+d>=4*LEVEL){poly(4,1,5,6,3,7);line(5,6);line(7,4)}
            else{poly(4,1,5);poly(7,6,3);line(5,4);line(7,6)}
            break
          case 11:poly(0,1,5,6,3);line(5,6);break
          case 12:poly(7,5,2,3);line(7,5);break
          case 13:poly(0,4,5,2,3);line(4,5);break
          case 14:poly(4,1,2,3,7);line(7,4);break
        }
      }
      flush(hi+1)
    }
    // One material, one lighting direction, one continuous liquid surface.
    // Water underneath the front glass tint still remains exactly the same medium.
    ctx.fillStyle=grad(0,H,[[0,'rgba(112,220,239,.88)'],[.48,'rgba(67,196,231,.88)'],[1,'rgba(40,174,220,.88)']])
    ctx.fill(body)
    ctx.lineCap='round';ctx.lineJoin='round'
    ctx.lineWidth=.82;ctx.strokeStyle='rgba(65,154,199,.78)';ctx.stroke(edge)
    ctx.lineWidth=.83;ctx.strokeStyle='rgba(206,253,255,.85)';ctx.stroke(sheen)
  }

  function draw(debug=false) {
    const scaleX = canvas.width / W, scaleY = canvas.height / H
    ctx.setTransform(scaleX,0,0,scaleY,0,0)
    ctx.clearRect(0,0,W,H)
    // Glass tray shadow and rear wall; transparent illustration works in light/dark themes.
    ctx.save()
    ctx.translate((X0 + X1) / 2, BASE + 8)
    ctx.scale((X1 - X0) / 2 + 10, 5)
    const shadow = ctx.createRadialGradient(0,0,0,0,0,1)
    shadow.addColorStop(0,'rgba(35,103,153,.25)');shadow.addColorStop(1,'rgba(36,108,167,0)')
    ctx.fillStyle=shadow;ctx.fillRect(-1,-1,2,2);ctx.restore()
    // Glass side profile: visibly OPEN across the full central span.
    // Fills may close to shade the material, but no line or reflected band spans
    // the top. Only the two thin vertical walls and actual bottom are outlined.
    ctx.beginPath()
    ctx.moveTo(X0-2,TOP);ctx.lineTo(X0-2,BASE-6)
    ctx.quadraticCurveTo(X0-2,BASE+2,X0+6,BASE+2)
    ctx.lineTo(X1-6,BASE+2);ctx.quadraticCurveTo(X1+2,BASE+2,X1+2,BASE-6)
    ctx.lineTo(X1+2,TOP)
    ctx.fillStyle=grad(TOP,BASE+2,[[0,'rgba(180,232,249,0)'],[.36,'rgba(100,190,229,.045)'],[.75,'rgba(62,156,212,.16)'],[1,'rgba(35,100,165,.31)']]);ctx.fill()
    ctx.lineWidth=1.55;ctx.strokeStyle='rgba(56,130,189,.79)';ctx.stroke()
    // Side-wall translucent thickness and polished, rounded ends. The central
    // opening is blank air from x0+3 to x1-3, even when the trough is empty.
    ctx.fillStyle=grad(TOP,BASE,[[0,'rgba(133,221,248,.43)'],[.26,'rgba(182,238,252,.3)'],[1,'rgba(57,154,213,.45)']])
    ctx.fillRect(X0-1,TOP,4,BASE-TOP-3);ctx.fillRect(X1-3,TOP,4,BASE-TOP-3)
    // The continuous fluid silhouette is drawn over the clear glass fill; this
    // also places actual overflow in front of the trough instead of hiding it.
    drawWaterField()
    ctx.beginPath();ctx.moveTo(X0+2,TOP+.5);ctx.lineTo(X0+2,BASE-7)
    ctx.quadraticCurveTo(X0+2,BASE-2,X0+8,BASE-2)
    ctx.lineTo(X1-8,BASE-2);ctx.quadraticCurveTo(X1-2,BASE-2,X1-2,BASE-7)
    ctx.lineTo(X1-2,TOP+.5)
    ctx.strokeStyle='rgba(128,198,235,.8)';ctx.lineWidth=1.15;ctx.stroke()
    // Small cap glints exactly on the wall thickness, and lower glass glints.
    ctx.beginPath();ctx.moveTo(X0-1,TOP);ctx.lineTo(X0+3,TOP)
    ctx.moveTo(X1-3,TOP);ctx.lineTo(X1+1,TOP)
    ctx.moveTo(X0+.6,TOP+3);ctx.lineTo(X0+.6,TOP+10)
    ctx.moveTo(X1-.6,TOP+3);ctx.lineTo(X1-.6,TOP+10)
    ctx.moveTo(X0+11,BASE+.5);ctx.lineTo(X0+64,BASE+.5)
    ctx.moveTo(X1-56,BASE+.5);ctx.lineTo(X1-11,BASE+.5)
    ctx.lineWidth=1.15;ctx.strokeStyle='rgba(219,249,255,.91)';ctx.stroke()

    if (sprite.complete && sprite.naturalWidth > 0) for (const b of bottles) {
      ctx.save();ctx.translate(b.x,b.y);ctx.rotate(b.angle)
      ctx.drawImage(sprite,-50*b.size,-78*b.size,100*b.size,156*b.size)
      ctx.restore()
    }
    if(debug){
      ctx.lineWidth=.85
      for(const b of bottles){ctx.strokeStyle='#fb5aca';for(const h of hulls(b)){ctx.beginPath();ctx.moveTo(h[0].x,h[0].y);for(let i=1;i<h.length;i++)ctx.lineTo(h[i].x,h[i].y);ctx.closePath();ctx.stroke()}}
      ctx.strokeStyle='#f9ad20';for(const h of GLASS_WALLS){ctx.beginPath();ctx.moveTo(h[0].x,h[0].y);for(let i=1;i<h.length;i++)ctx.lineTo(h[i].x,h[i].y);ctx.closePath();ctx.stroke()}
    }
  }

  return {
    advance(sec: number,render=true) {
      // Backgrounded pages never try to catch up deferred physics in a giant frame.
      stepDebt += clamp(sec, 0, .067)
      while(stepDebt >= DT){tick(DT);stepDebt-=DT}
      if(render)draw()
    },
    draw,
    // Inspect physical shapes (used for verification only, never in page UI).
    contactDepth: () => {
      let max=0
      for(let i=0;i<bottles.length;i++){
        const shapes=hulls(bottles[i])
        for(let j=i+1;j<bottles.length;j++)for(const a of shapes)for(const b of hulls(bottles[j]))max=Math.max(max,sat(a,b)?.depth??0)
        for(const a of shapes)for(const wall of GLASS_WALLS)max=Math.max(max,sat(a,wall)?.depth??0)
      }
      return max
    },
    stats: () => {
      const airborne = drops.reduce((sum, p) => sum + p.mass, 0)
      return { activeBuckets:bottles.length,maxBuckets:maxBottles,particles:drops.length,caught,emitted,water,overflow,escaped,airborne,conservationError:emitted-water-escaped-airborne,capacity:CAPACITY,activeCapacity,level:meanSurface,maxDisplacement,displacedVolume,maxRise,maxWetArea,wetSplash,submergedInjected,blockedSpawns,hydroWavePeak,displacementOverflow,maxLevelDrop,volumeResidual:volumeAt(flatSurface)-water,blockedFloorBirths,actualFloorBirths,interiorFloorCorrections,interiorBelowFloorSteps,outsideWallContacts,blockedWallBirths }
    },
  }
}
