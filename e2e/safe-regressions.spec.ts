import './_env'
import { test, expect } from '@playwright/test'
import { supabase, AUTH_STORAGE_PREFIX } from '../src/lib/supabase'
import { SUPABASE_URL } from '../src/lib/constants'
import { clearAllNotifications, deleteNotifications, getUnreadCount } from '../src/lib/api/notifications'
import { getUnreadDmCount } from '../src/lib/api/dm'
import { getFileLinkStatuses } from '../src/lib/api/files'
import { loadPersonRegistry } from '../src/lib/person-registry-source'

// Supabase RPC builders are awaitable and support attaching an AbortSignal.
function mockAbortableRpc<T>(handler: (name: string) => Promise<T>): typeof supabase.rpc {
  return ((name: string) => {
    const result = handler(name)
    return Object.assign(result, { abortSignal: (signal: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal)
      return result
    } })
  }) as unknown as typeof supabase.rpc
}

test('认证存储键遵循 Supabase 原有格式', () => {
  expect(AUTH_STORAGE_PREFIX).toBe('sb-' + new URL(SUPABASE_URL).hostname.split('.')[0])
})

test('通知与未读接口失败时拒绝，而不是报告成功或零条', async () => {
  const originalRpc = supabase.rpc
  const originalSession = supabase.auth.getSession
  try {
    supabase.rpc = mockAbortableRpc(async () => ({ data: null, error: { message: 'test failure' } }))
    supabase.auth.getSession = (async () => ({ data: { session: {} }, error: null })) as unknown as typeof supabase.auth.getSession
    await expect(clearAllNotifications()).rejects.toThrow('test failure')
    await expect(clearAllNotifications('forum_reply')).rejects.toThrow('test failure')
    await expect(deleteNotifications()).rejects.toThrow('test failure')
    await expect(deleteNotifications('forum_reply')).rejects.toThrow('test failure')
    await expect(getUnreadCount()).rejects.toThrow('test failure')
    await expect(getUnreadDmCount()).rejects.toThrow('test failure')
  } finally {
    supabase.rpc = originalRpc
    supabase.auth.getSession = originalSession
  }
})

test('附件状态查询分批处理所有去重后的标识', async () => {
  const original = supabase.rpc
  const tokens = Array.from({ length: 205 }, (_, i) => 'token-' + i)
  const batchSizes: number[] = []
  try {
    supabase.rpc = (async (name: string, args: { p_share_tokens: string[] }) => {
      expect(name).toBe('get_file_link_statuses')
      batchSizes.push(args.p_share_tokens.length)
      return { data: args.p_share_tokens.map(share_token => ({ share_token, status: 'active', expires_at: null })), error: null }
    }) as unknown as typeof supabase.rpc
    const result = await getFileLinkStatuses([...tokens, tokens[0]])
    expect(batchSizes).toEqual([100, 100, 5])
    expect(result.size).toBe(205)
    expect(result.get(tokens[204])?.status).toBe('active')
  } finally {
    supabase.rpc = original
  }
})

test('注册表只在有效会话中拉取、去重并恢复历史路径，退出不复用', async () => {
  const original = supabase.rpc
  const previous = Object.getOwnPropertyDescriptors(globalThis)
  const local = new Map<string,string>(), session = new Map<string,string>()
  const storage = (map:Map<string,string>)=>({getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)})
  Object.defineProperties(globalThis, {
    window:{value:new EventTarget(),configurable:true},
    navigator:{value:{onLine:true},configurable:true},
    localStorage:{value:storage(local),configurable:true},
    sessionStorage:{value:storage(session),configurable:true},
  })
  let calls=0
  try {
    supabase.rpc = mockAbortableRpc(async () => {
      calls++
      return {data:{v:'a'.repeat(64),d:{version:1,students:[{oldSlug:'people/old',newSlug:'people/new'}],teachers:[]}},error:null}
    })
    expect((await loadPersonRegistry()).students).toEqual([])
    expect(calls).toBe(0)
    local.set('wiki_session', JSON.stringify({userId:'test',username:'test',studentId:'test',name:'test',role:'user',loginTime:new Date().toISOString(),sessionEpoch:'first'}))
    const [a,b]=await Promise.all([loadPersonRegistry(),loadPersonRegistry()])
    expect(a.oldToNewSlug).toEqual({'people/old':'people/new'})
    expect(b).toEqual(a)
    expect(calls).toBe(1)
    expect((await loadPersonRegistry()).students).toEqual(a.students)
    expect(calls).toBe(1)
    local.delete('wiki_session')
    expect((await loadPersonRegistry()).students).toEqual([])
    expect(session.size).toBe(0)
    expect(calls).toBe(1)
  } finally {
    supabase.rpc=original
    local.clear()
    await loadPersonRegistry()
    for(const k of ['window','navigator','localStorage','sessionStorage']) {
      if(previous[k])Object.defineProperty(globalThis,k,previous[k])
      else Reflect.deleteProperty(globalThis,k)
    }
  }
})

test('费用说明使用实际模型配置，不推算缺失的用量', async () => {
  const { estimateTier, serviceFeeToPoints } = await import('../src/app/wishes/new/_parts/constants')
  const sol = { value: 'gpt-6.2-sol', label: '6.2 Sol', emoji: '☀️', desc: '', costNote: '限时 0.1×', billing: 'weekly-quota' as const, quotaMultiplier: 0.1 }
  const free = { ...sol, billing: 'free' as const, quotaMultiplier: null }
  expect(estimateTier([0, 0], sol).serviceFee).toBe(0.5)
  expect(estimateTier([1, 1], sol).apiCostRange).toBe('按实际用量结算')
  expect(estimateTier([1, 1], free).apiCostRange).toBe('免费')
  expect(serviceFeeToPoints(3)).toBe(600)
})

test('会话检查合并请求、一分钟内复用、临时故障不退登、封禁后清除会话', async () => {
  const { tryRestoreSessionFromAuth, getSession, clearStoredSession, SESSION_KEY, SESSION_CHECK_INTERVAL_MS } = await import('../src/lib/auth')
  const { AuthSessionMissingError } = await import('@supabase/supabase-js')
  const originalRpc = supabase.rpc
  const originalGetUser = supabase.auth.getUser
  const originalSignOut = supabase.auth.signOut
  const originalNow = Date.now
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const storage = new Map<string, string>()
  const events = new EventTarget()
  const bans: string[] = []
  const id = '00000000-0000-0000-0000-000000000001'
  const user = { id }
  const row = { id, username: 'test', name: 'test', student_id: 'test', role: 'user' }
  const until = '2099-01-01T00:00:00Z'
  let authCalls = 0
  let rpcCalls = 0
  let signOutCalls = 0
  let mode: 'normal' | 'offline' | 'rpc-error' | 'banned' | 'invalid' | 'missing' = 'normal'
  const seed = () => storage.set(SESSION_KEY, JSON.stringify({
    userId: id, username: 'test', name: 'test', studentId: 'test', role: 'user', loginTime: new Date().toISOString(),
  }))
  events.addEventListener('user-session-changed', event => {
    const bannedUntil = (event as CustomEvent<{ bannedUntil?: string }>).detail?.bannedUntil
    if (bannedUntil) bans.push(bannedUntil)
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } })
  try {
    clearStoredSession()
    seed()
    supabase.auth.getUser = (async () => {
      authCalls++
      if (mode === 'offline') return { data: { user: null }, error: { message: 'network failure' } }
      if (mode === 'invalid') return { data: { user: null }, error: new AuthSessionMissingError() }
      return { data: { user }, error: null }
    }) as unknown as typeof supabase.auth.getUser
    supabase.rpc = mockAbortableRpc(async (name: string) => {
      rpcCalls++
      expect(name).toBe('get_current_session_state_v2')
      if (mode === 'rpc-error') return { data: null, error: { message: 'temporary database failure' } }
      return { data: mode === 'missing' ? [] : [{ ...row, banned_until: mode === 'banned' ? until : null }], error: null }
    })
    supabase.auth.signOut = (async () => { signOutCalls++; return { error: null } }) as typeof supabase.auth.signOut

    await Promise.all([tryRestoreSessionFromAuth(), tryRestoreSessionFromAuth(), tryRestoreSessionFromAuth()])
    expect([authCalls, rpcCalls]).toEqual([1, 1])
    await tryRestoreSessionFromAuth()
    expect(authCalls).toBe(1)

    Date.now = () => originalNow() + SESSION_CHECK_INTERVAL_MS + 1000
    mode = 'offline'
    await tryRestoreSessionFromAuth()
    expect(authCalls).toBe(2)
    expect(getSession()?.userId).toBe(id)
    mode = 'rpc-error'
    await tryRestoreSessionFromAuth(true)
    expect(getSession()?.userId).toBe(id)
    expect(signOutCalls).toBe(0)

    mode = 'banned'
    await tryRestoreSessionFromAuth()
    expect(getSession()).toBeNull()
    expect(bans).toEqual([until])
    expect(signOutCalls).toBe(1)

    seed()
    mode = 'invalid'
    await tryRestoreSessionFromAuth(true)
    expect(getSession()).toBeNull()
    seed()
    mode = 'missing'
    await tryRestoreSessionFromAuth(true)
    expect(getSession()).toBeNull()
    expect(signOutCalls).toBe(3)

    // 登出后旧请求即使成功，也不能恢复已清除的会话。
    seed()
    mode = 'normal'
    let finish: (() => void) | undefined
    let markStarted!: () => void
    const started = new Promise<void>(resolve => { markStarted = resolve })
    supabase.rpc = mockAbortableRpc(() => new Promise(resolve => {
      finish = () => resolve({ data: [{ ...row, banned_until: null }], error: null })
      markStarted()
    }))
    const pending = tryRestoreSessionFromAuth(true)
    await started
    expect(finish).toBeDefined()
    clearStoredSession()
    finish!()
    await pending
    expect(getSession()).toBeNull()
  } finally {
    Date.now = originalNow
    clearStoredSession()
    supabase.rpc = originalRpc
    supabase.auth.getUser = originalGetUser
    supabase.auth.signOut = originalSignOut
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else Reflect.deleteProperty(globalThis, 'window')
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

test('被封账号的延迟登出不能清除下一账号会话', async () => {
  const { login, tryRestoreSessionFromAuth, getSession, clearStoredSession, SESSION_KEY } = await import('../src/lib/auth')
  const old = {rpc:supabase.rpc,getUser:supabase.auth.getUser,signOut:supabase.auth.signOut,signIn:supabase.auth.signInWithPassword,fetch:globalThis.fetch}
  const wd=Object.getOwnPropertyDescriptor(globalThis,'window'), sd=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const store=new Map<string,string>(), events=new EventTarget()
  Object.defineProperty(globalThis,'window',{configurable:true,value:events})
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>store.get(k)??null,setItem:(k:string,v:string)=>store.set(k,v),removeItem:(k:string)=>store.delete(k)}})
  const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002'
  const expiry=new Date(Date.now()+600000).toISOString()
  let release: (()=>void)|undefined
  let attempted=false
  try {
    clearStoredSession()
    store.set(SESSION_KEY,JSON.stringify({userId:a,username:'a',name:'A',studentId:'001',role:'user',loginTime:new Date().toISOString()}))
    supabase.auth.getUser=(async()=>({data:{user:{id:a}},error:null})) as unknown as typeof supabase.auth.getUser
    supabase.auth.signOut=(()=>new Promise(resolve=>{release=()=>resolve({error:null})})) as typeof supabase.auth.signOut
    supabase.rpc=mockAbortableRpc(async(name:string)=>{
      if(name==='get_current_session_state_v2')return {data:[{id:a,username:'a',name:'A',student_id:'001',role:'user',banned_until:expiry,ban_reason:'**原因**'}],error:null}
      expect(name).toBe('login_v2')
      attempted=true
      return {data:[{id:b,username:'b',name:'B',student_id:'002',role:'user',has_password:true,login_status:'success',banned_until:null}],error:null}
    })
    supabase.auth.signInWithPassword=(async()=>({data:{user:{id:b},session:{access_token:'fixture-b'}},error:null})) as unknown as typeof supabase.auth.signInWithPassword
    globalThis.fetch=(async()=>new Response(JSON.stringify({ip:'192.0.2.2'}),{status:200})) as typeof fetch
    const notice=new Promise<unknown>(resolve=>events.addEventListener('user-session-changed',e=>resolve((e as CustomEvent).detail.ban),{once:true}))
    const checking=tryRestoreSessionFromAuth(true)
    expect(await notice).toEqual({userId:a,username:'a',until:expiry,reason:'**原因**'})
    expect(getSession()).toBeNull()
    const next=login('b','fixture-b')
    await Promise.resolve()
    expect(attempted).toBe(false)
    expect(release).toBeDefined()
    release!()
    await checking
    expect((await next).success).toBe(true)
    expect(getSession()?.userId).toBe(b)
  } finally {
    release?.()
    clearStoredSession()
    supabase.rpc=old.rpc;supabase.auth.getUser=old.getUser;supabase.auth.signOut=old.signOut;supabase.auth.signInWithPassword=old.signIn;globalThis.fetch=old.fetch
    if(wd)Object.defineProperty(globalThis,'window',wd);else Reflect.deleteProperty(globalThis,'window')
    if(sd)Object.defineProperty(globalThis,'localStorage',sd);else Reflect.deleteProperty(globalThis,'localStorage')
  }
})

test('公共角色判断保留原有权限边界', async () => {
  const { isAdminRole } = await import('../src/lib/permissions')
  for (const role of ['admin', 'super_admin', 'user', 'agent', '', null, undefined]) {
    expect(isAdminRole(role)).toBe(role === 'admin' || role === 'super_admin')
  }
})

test('个人主页可见性和切换顺序保持原样', async () => {
  const { PRIVACY_LEVELS, canViewPrivacy, nextPrivacyLevel } = await import('../src/app/user/mypage/_components/types')
  for (const visibility of PRIVACY_LEVELS) {
    for (const isSelf of [true, false]) {
      for (const isMutual of [true, false]) {
        expect(canViewPrivacy(visibility, isSelf, isMutual)).toBe(isSelf || visibility === 'public' || (visibility === 'friends' && isMutual))
      }
    }
  }
  expect(PRIVACY_LEVELS.map(nextPrivacyLevel)).toEqual(['friends', 'private', 'public'])
})

test('沙箱占位解析独立运行且保持原始内容', async () => {
  const { createSandboxPlaceholderPattern } = await import('../src/lib/md-plugins/sandbox-block')
  const payload = '<p>预览 & 正文</p>'
  const placeholder = '<div class="js-sandbox" data-payload="' + encodeURIComponent(payload) + '"></div>'
  const input = 'before' + placeholder + 'between' + placeholder + 'after'
  const first = createSandboxPlaceholderPattern()
  expect(decodeURIComponent(first.exec(input)![1])).toBe(payload)
  const fresh = createSandboxPlaceholderPattern()
  expect(fresh.exec(input)?.index).toBe(6)
  expect(Array.from(input.matchAll(createSandboxPlaceholderPattern()))).toHaveLength(2)
})

test('上传 ID、附件大小和过期规则保持兼容', async () => {
  const { UUID_RE } = await import('../src/lib/constants')
  const { createUploadId } = await import('../src/lib/upload-id')
  const { MAX_FILE_SIZE, EXPIRING_FILE_THRESHOLD, FILE_EXPIRY_MINUTES } = await import('../src/lib/api/files')
  const ids = Array.from({ length: 50 }, createUploadId)
  expect(new Set(ids).size).toBe(50)
  expect(ids.every(id => UUID_RE.test(id))).toBe(true)
  expect(UUID_RE.test('ABCDEF01-0000-0000-0000-ABCDEF012345')).toBe(true)
  expect(UUID_RE.test('not-uuid')).toBe(false)
  expect([MAX_FILE_SIZE, EXPIRING_FILE_THRESHOLD, FILE_EXPIRY_MINUTES]).toEqual([200 * 1024 * 1024, 100 * 1024 * 1024, 30])
})

test('通知新旧路由统一解析，保留编码与特殊路径行为', async () => {
  const { getNotificationTarget } = await import('../src/lib/notification-text')
  const cases = [
    ['forum/post?id=abc', 'forum', 'abc', 'forum/abc'],
    ['forum/abc', 'forum', 'abc', 'forum/abc'],
    ['plaza/post?slug=a%20b', 'plaza', 'a b', 'plaza/a b'],
    ['plaza/a%20b', 'plaza', 'a b', 'plaza/a b'],
    ['wishes/123', 'wish', '123', 'wishes/123'],
    ['user/abc', 'user', 'abc', 'user/abc'],
    ['wiki/people/abc', 'wiki', 'people/abc', 'wiki/people/abc'],
    ['agreement/abc', 'agreement', 'abc', 'agreement/abc'],
    ['dm/abc', 'dm', 'abc', 'dm?conv=abc'],
    ['emoji', 'emoji', '', 'user/emoji'],
    ['forum/%ZZ', 'forum', '%ZZ', 'forum/%ZZ'],
  ]
  for (const [page, kind, key, canonicalPage] of cases) {
    expect(getNotificationTarget(page)).toEqual({ kind, key, canonicalPage })
  }
  for (const page of ['', 'forum/', 'plaza/post?slug=', 'unknown/abc']) expect(getNotificationTarget(page)).toBeNull()
})

test('首页信息流按时间合并、筛选关注且不展示私密文章', async () => {
  const { mergeHomeFeed } = await import('../src/lib/home-feed')
  const forum = [{ id: 'post-1', title: '讨论', author_id: 'a', author_username: 'a', author_color: null, content: '', created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z', upvotes: 1, downvotes: 0, comment_count: 2 }]
  const article = { result_type: 'article' as const, id: 'article-1', title: '文章', slug: 'article-1', category_id: 'c', author_id: 'b', author_username: 'b', author_color: null, is_public: true, comment_count: 1, like_count: 2, downvote_count: 0, created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z' }
  const plaza = [article, { ...article, id: 'private', is_public: false, created_at: '2026-12-05T00:00:00Z' }]
  const benben = [{ id: 'benben-1', author_id: 'a', author_username: 'a', content: '动态', created_at: '2026-12-04T00:00:00Z', like_count: 0, liked_by_me: false, is_mine: false, can_delete: false }]
  const following = new Set(['a'])
  expect(mergeHomeFeed(forum, plaza, benben, 'all', following).map(e => e.id)).toEqual(['benben-1', 'article-1', 'post-1'])
  expect(mergeHomeFeed(forum, plaza, benben, 'following', following).map(e => e.id)).toEqual(['benben-1', 'post-1'])
  expect(mergeHomeFeed(forum, plaza, benben, 'plaza', following).map(e => e.id)).toEqual(['article-1'])
  expect(mergeHomeFeed(forum, plaza, benben, 'benben', following).map(e => e.id)).toEqual(['benben-1'])
})

test('首页轻量 Markdown 与完整渲染器对普通正文输出完全一致', async () => {
  const { needsFullMarkdownRenderer } = await import('../src/lib/markdown-loading')
  const { renderMarkdownWithRegistry: lite } = await import('../src/lib/markdown-lite')
  const { renderMarkdownWithRegistry: full } = await import('../src/lib/markdown')
  const registry = { version: 1, students: [], teachers: [], oldToNewSlug: {} }
  const samples = [
    '普通正文，**加粗**与 *斜体*',
    '## 标题\n\n- 第一项\n- 第二项\n\n[站内链接](/wiki/)',
    '> [!info] 说明\n> 折叠框正文',
    ':::info[普通标题]{open}\n正文\n:::',
    '图片 ![示例](example.png) 与 [[Wiki]] 链接',
    '    indented code\n    second line',
    '<details><summary>测试</summary>内容</details>',
    '@someone 和 {表情} 和 [per:测试]',
    '| A | B |\n|---|---|\n| 1 | 2 |',
  ]
  for (const content of samples) {
    expect(needsFullMarkdownRenderer(content)).toBe(false)
    expect(lite(content, registry, { anchor: true, emojiContextUserId: 'test' }, false)).toBe(full(content, registry, { anchor: true, emojiContextUserId: 'test' }, false))
  }
  for (const content of ['公式 $x^2$', '$$x+y$$', ':::info[$$x$$]\n内容\n:::', '```cpp\nint x;\n```', '~~~python\nx=1\n~~~']) {
    expect(needsFullMarkdownRenderer(content)).toBe(true)
  }
  expect(full('$x^2$', registry)).toContain('katex')
  expect(full('```cpp\nint x;\n```', registry)).toContain('code-block-wrapper')
  expect(full(':::info[$$x$$]\n内容\n:::', registry)).toContain('katex')
})

test('纯文字快路径仅匹配不会发生 Markdown 语义变化的内容', async () => {
  const { isLiteralMarkdownParagraph } = await import('../src/lib/markdown-loading')
  const { renderMarkdown } = await import('../src/lib/markdown')
  for (const text of ['你好，世界！', 'NOIP 2026', '😀 开心', '数学（练习）']) {
    expect(isLiteralMarkdownParagraph(text)).toBe(true)
    expect(renderMarkdown(text)).toBe('<p>' + text + '</p>\n')
  }
  for (const text of ['', '---', 'https://example.com', 'www.example.com', 'a@b', '@someone', '  indented', '多行\n正文', 'a---b', '`code`', '$x$', '[stu:tqy]', '{表情}', 'a & b', '<img>', '1. list', '(c)', '...']) {
    expect(isLiteralMarkdownParagraph(text)).toBe(false)
  }
})

test('数学与代码引擎分别按实际语法加载，普通波浪号不触发重包', async () => {
  const { getMarkdownFeatures, MARKDOWN_MATH, MARKDOWN_CODE } = await import('../src/lib/markdown-loading')
  const { createMarkdownRenderer } = await import('../src/lib/markdown-core')
  const { mathExtensions } = await import('../src/lib/markdown-math')
  const { highlightExtensions } = await import('../src/lib/markdown-highlight')
  const { renderMarkdown } = await import('../src/lib/markdown')
  const math = createMarkdownRenderer(mathExtensions).renderMarkdown
  const code = createMarkdownRenderer(highlightExtensions).renderMarkdown
  const plain = createMarkdownRenderer().renderMarkdown
  for (const content of ['欢迎灌水~', '~~删除线~~', '`inline code`', '普通公告']) {
    expect(getMarkdownFeatures(content)).toBe(0)
    expect(plain(content)).toBe(renderMarkdown(content))
  }
  for (const content of ['$x^2$', ':::info[$$x$$]\n公式\n:::', '公式及 **加粗** $a+b$']) {
    expect(getMarkdownFeatures(content)).toBe(MARKDOWN_MATH)
    expect(math(content)).toBe(renderMarkdown(content))
  }
  for (const content of ['```cpp\nint main() {}\n```', '> ~~~python\n> print(1)\n> ~~~']) {
    expect(getMarkdownFeatures(content)).toBe(MARKDOWN_CODE)
    expect(code(content)).toBe(renderMarkdown(content))
  }
  expect(getMarkdownFeatures('$x$\n\n```cpp\nint x;\n```')).toBe(MARKDOWN_MATH | MARKDOWN_CODE)
})
