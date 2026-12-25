/** Shared document for isolated article blocks and editor preview.
 * The parent never executes author HTML, and the iframe has an opaque origin.
 */
type StoragePair = [string, string]
export const SANDBOX_STORAGE_LIMIT = 128 * 1024
export const SANDBOX_MIN_HEIGHT = 100
export const SANDBOX_MAX_HEIGHT = 2400

function safeJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

export function buildSandboxDocument(content: string, token = '', initial: StoragePair[] = [], localImageOrigin = '') {
  const localImages = /^https?:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(localImageOrigin)
    ? ' ' + localImageOrigin + '/__offline_asset/' : ''
  const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https:; img-src data: blob: https:" + localImages +
    "; font-src data: https:; media-src data: blob: https:; connect-src 'none'; worker-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
  const boot = `(() => {
    const token = ${safeJson(token)};
    const send = (type, data) => { if(token) parent.postMessage({channel:'community-sandbox',token,type,data}, '*') };
    let serial=0;
    const pending=new Map();
    function call(method,args){
      if(!token)return Promise.reject(Object.assign(new Error('编辑预览不连接社区 API'),{code:'PREVIEW'}));
      if(pending.size>=32)return Promise.reject(Object.assign(new Error('请求过多'),{code:'BUSY'}));
      return new Promise((resolve,reject)=>{
        const id=++serial;
        const timer=setTimeout(()=>{pending.delete(id);reject(Object.assign(new Error('请求超时，写入结果可能未知'),{code:'TIMEOUT'}))},30000);
        pending.set(id,{resolve,reject,timer});
        send('api',{id,method,args});
      });
    }
    addEventListener('message',e=>{
      const m=e.data;
      if(e.source!==parent||m?.channel!=='community-sandbox'||m.token!==token||m.type!=='api-result')return;
      const request=pending.get(m.id);if(!request)return;
      pending.delete(m.id);clearTimeout(request.timer);
      if(m.ok)request.resolve(m.data);
      else request.reject(Object.assign(new Error(m.message||'接口调用失败'),{code:m.code||'RPC_ERROR'}));
    });
    const makeStorage = (initial, persist) => {
      const map = new Map(initial);
      const notify = () => {if(persist)send('storage', Array.from(map.entries()))};
      const api = {
        get length(){return map.size},
        key(i){return Array.from(map.keys())[Number(i)]??null},
        getItem(k){return map.get(String(k))??null},
        setItem(k,v){
          k=String(k);v=String(v);
          const next=new Map(map);next.set(k,v);
          if(JSON.stringify(Array.from(next)).length>${SANDBOX_STORAGE_LIMIT}) throw new DOMException('Storage quota exceeded','QuotaExceededError');
          map.set(k,v);notify();
        },
        removeItem(k){map.delete(String(k));notify()},
        clear(){map.clear();notify()}
      };
      return new Proxy(api,{
        get(t,p){return typeof p==='string'&&!(p in t)?map.get(p):Reflect.get(t,p)},
        set(t,p,v){if(typeof p!=='string'||p in t)return false;api.setItem(p,v);return true},
        deleteProperty(t,p){if(typeof p!=='string'||p in t)return false;api.removeItem(p);return true}
      });
    };
    Object.defineProperty(window,'localStorage',{value:makeStorage(${safeJson(initial)},true)});
    Object.defineProperty(window,'sessionStorage',{value:makeStorage([],false)});
    let fixed=false, scheduled=false;
    const api=Object.freeze({
      setHeight(h){fixed=true;send('height',h)},autoHeight(){fixed=false;schedule()},
      getUserInfo(){return call('getUserInfo',[])},
      sendPoints(...args){return call('sendPoints',args)},
      getArticleTips(){return call('getArticleTips',[])},
      storage:Object.freeze({getItem(k){return call('storage.getItem',[k])},setItem(k,v){return call('storage.setItem',[k,v])}})
    });
    window.sandboxAPI=api;
    window.plazaAPI=Object.freeze({...api,setWindowHeight:api.setHeight});
    function measure(){
      scheduled=false;if(fixed||!document.body)return;
      const body=document.body, css=getComputedStyle(body);
      const h=Math.ceil(body.getBoundingClientRect().height+(parseFloat(css.marginTop)||0)+(parseFloat(css.marginBottom)||0));
      send('height',h);
    }
    function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(measure)}}
    addEventListener('DOMContentLoaded',()=>{
      new ResizeObserver(schedule).observe(document.body);
      new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
      schedule();
    });
    addEventListener('load',schedule);
  })();`
  // Remove author's leading doctype only; meta CSP and initialization must run first.
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><script>'+boot+'</script>'+content.replace(/^\s*<!doctype[^>]*>/i,'')
}
