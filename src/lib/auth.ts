/**
 * 认证逻辑层 — Supabase Auth 驱动
 */
import { COMMUNITY_REQUEST_TIMEOUT_MS } from "./network-policy";
import { clearPrivateClientData } from "./private-client-data";
import { AUTH_STORAGE_PREFIX, supabase } from "./supabase";
import { isAuthSessionMissingError, type AuthError } from "@supabase/supabase-js";
import { SHANGHAI_TIME_ZONE } from "./constants";
import { offlineBridge, isOfflinePresentation, isOfflineConnection } from "./offline";

export const SESSION_KEY = "wiki_session";
/** Poll well inside the five-minute revocation deadline. */
export const SESSION_CHECK_INTERVAL_MS = 60 * 1000;
export const SESSION_REVOCATION_DEADLINE_MS = 5 * 60 * 1000;
const SESSION_REQUEST_TIMEOUT_MS = COMMUNITY_REQUEST_TIMEOUT_MS;
let sessionRevision = 0;
let pendingSignOut: Promise<void> | null = null;
let loginInProgress = false;
export function isAuthTransitionInProgress() { return loginInProgress || pendingSignOut !== null; }
export interface AccountBan { userId: string; username: string; until: string; reason?: string | null; }

let lastVerified: { userId: string; at: number } | null = null;
let pendingCheck: { revision: number; promise: Promise<void> } | null = null;
const RPC_FALLBACK_SESSION_KEY = "wiki_rpc_fallback";
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_STORAGE_KEYS = [
  `${AUTH_STORAGE_PREFIX}-auth-token`,
  `${AUTH_STORAGE_PREFIX}-provider-token`,
  `${AUTH_STORAGE_PREFIX}-auth-token-code-verifier`,
] as const;
const SESSION_CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface UserSession {
  userId: string;
  username: string;
  studentId: string;
  name: string;
  role: string;
  loginTime: string;
  /** Stable across verification/refresh; changes only on a new login. */
  sessionEpoch?: string;
}

export function getSessionIdentity(session: UserSession | null = getSession()): string {
  return session ? JSON.stringify([session.userId,session.sessionEpoch ?? session.loginTime]) : '';
}

export function getSession(): UserSession | null {
  if (typeof window === "undefined" || isOfflinePresentation()) return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Partial<UserSession>;
    if (
      typeof session.userId !== 'string' ||
      typeof session.username !== 'string' ||
      !session.username ||
      typeof session.studentId !== 'string' ||
      !session.studentId ||
      typeof session.role !== 'string' ||
      !session.role ||
      typeof session.loginTime !== 'string'
    ) {
      clearStoredSession();
      return null;
    }
    const age = Date.now() - new Date(session.loginTime).getTime();
    if (!Number.isFinite(age) || age > SESSION_MAX_AGE_MS || age < -SESSION_CLOCK_SKEW_MS) {
      clearStoredSession();
      return null;
    }
    return session as UserSession;
  } catch {
    clearStoredSession();
    return null;
  }
}

export function clearSession(): Promise<void> {
  return clearLocalAuthSession();
}

/**
 * 判断当前用户是否有权限删除指定用户的评论
 */
export function canDeleteComment(
  session: UserSession | null,
  commentUserId?: string,
): boolean {
  if (!session) return false
  if (session.role === 'super_admin') return true
  if (session.role === 'admin' && commentUserId !== session.userId) return true
  if (commentUserId && commentUserId === session.userId) return true
  return false
}

export interface LoginResult {
  success: boolean;
  message: string;
  ban?: AccountBan;
}

type LoginStatus = 'success' | 'banned' | 'ip_required' | 'rate_limited' | 'password_setup_required';

/** login RPC 返回的用户行 */
interface LoginUserRow {
  id?: string | null;
  username?: string | null;
  username_out?: string | null;
  student_id?: string | null;
  name?: string | null;
  role?: string | null;
  has_password?: boolean | null;
  banned_until?: string;
  ban_reason?: string | null;
  login_status?: LoginStatus;
}

interface CurrentUserRow {
  id: string;
  username: string;
  name: string;
  student_id: string;
  role: string;
  banned_until: string | null;
  ban_reason?: string | null;
}

export function clearStoredSession(): void {
  if (typeof window === "undefined") return;
  sessionRevision++;
  lastVerified = null;
  clearPrivateClientData();
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(RPC_FALLBACK_SESSION_KEY);
  for (const key of AUTH_STORAGE_KEYS) localStorage.removeItem(key);
}

function notifySessionChanged(ban?: AccountBan): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('user-session-changed', { detail: { ban, bannedUntil: ban?.until } }));
  }
}

function clearLocalAuthSession(ban?: AccountBan, revoked = false): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (pendingSignOut) return pendingSignOut;
  // 立即撤销应用身份；SDK 注销完成后再清理其凭据。
  sessionRevision++;
  lastVerified = null;
  clearPrivateClientData();
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(RPC_FALLBACK_SESSION_KEY);
  // Once the server has confirmed revocation, remove the expired credentials
  // immediately. A failed sign-out HTTP request must not keep them on this device.
  if (revoked) clearStoredSession();
  const task = Promise.resolve().then(async () => {
    try { await supabase.auth.signOut({ scope: 'local' }); }
    catch { /* 断网时仍清理本地凭据 */ }
    finally { clearStoredSession(); }
  }).finally(() => { if (pendingSignOut === task) pendingSignOut = null; });
  pendingSignOut = task;
  notifySessionChanged(ban);
  return task;
}

// 只把服务端明确返回的无效凭证视为退登依据；未知错误及网络错误不销毁会话。
function isInvalidAuthError(error: AuthError): boolean {
  return isAuthSessionMissingError(error) || [
    'bad_jwt', 'session_not_found', 'user_not_found',
    'refresh_token_not_found', 'refresh_token_already_used', 'user_banned',
  ].includes(error.code ?? '');
}

function normalizeIp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const ip = value.trim();
  const ipv4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  if (ipv4.test(ip)) return ip;
  try {
    const hostname = new URL(`http://[${ip}]/`).hostname;
    return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : null;
  } catch {
    return null;
  }
}

async function getClientIp(): Promise<string | null> {
  const deadline = Date.now() + 4500;
  const lookups: Array<(signal: AbortSignal) => Promise<unknown>> = [
    async (signal) => {
      const response = await fetch('https://api.ipify.org?format=json', { signal });
      if (!response.ok) throw new Error('IP lookup failed');
      return (await response.json())?.ip;
    },
    async (signal) => {
      const response = await fetch('https://ip.czl.net/api/query', { signal });
      if (!response.ok) throw new Error('IP lookup failed');
      const result = await response.json();
      return result?.code === 200 ? result?.data?.ip : null;
    },
    async (signal) => {
      const response = await fetch('https://api.ip.sb/ip', { signal });
      if (!response.ok) throw new Error('IP lookup failed');
      return response.text();
    },
  ];

  for (const lookup of lookups) {
    const timeout = Math.min(1500, deadline - Date.now());
    if (timeout <= 0) break;
    try {
      const rawIp = await lookup(AbortSignal.timeout(timeout));
      const ip = normalizeIp(rawIp);
      if (ip) return ip;
    } catch {
      // Continue with the next public IP service. If all fail, the existing
      // database behavior receives NULL and skips the IP association check.
    }
  }
  return null;
}

export async function login(
  nameOrUsername: string,
  credential: string,
): Promise<LoginResult> {
  if (loginInProgress) return { success: false, message: '登录正在进行，请稍候' };
  loginInProgress = true;
  sessionRevision++; // 旧账号的检查结果从现在起失效
  try {
    if (pendingSignOut) await pendingSignOut;
    return await performLogin(nameOrUsername, credential);
  } finally { loginInProgress = false; }
}

async function performLogin(nameOrUsername: string, credential: string): Promise<LoginResult> {
  const trimmed = nameOrUsername.trim();

  // Try the primary service, then one China-focused and one international fallback.
  const clientIp = await getClientIp();

  const params = {
    p_name_or_username: trimmed,
    p_password: credential,
    p_client_ip: clientIp || null,
  };
  let { data, error } = await supabase.rpc("login_v2", params);
  if (error?.code === "PGRST202") ({ data, error } = await supabase.rpc("login", params));

  if (error) {
    console.warn('[auth] login RPC failed', error.code)
    return { success: false, message: '登录服务暂时不可用，请稍后重试' };
  }

  const user = (data as LoginUserRow[])?.[0];
  if (!user) {
    return { success: false, message: "姓名/用户名或密码错误，请检查后重试" };
  }

  if (user.login_status === 'ip_required') {
    return { success: false, message: "当前网络无法完成安全验证，请稍后重试" };
  }

  if (user.login_status === 'rate_limited') {
    return { success: false, message: "登录尝试过多，请稍后重试" };
  }

  if (user.login_status === 'password_setup_required') {
    return { success: false, message: "此账号需要先重置密码，请联系管理员" };
  }

  // 封禁检查
  if (user.login_status === 'banned' || user.banned_until) {
    const bannedUntil = user.banned_until;
    if (!bannedUntil) {
      return { success: false, message: "账号当前无法登录，请稍后重试" };
    }
    const until = new Date(bannedUntil);
    const fmt = until.toLocaleString('zh-CN', { timeZone: SHANGHAI_TIME_ZONE, hour12: false });
    return {
      success: false,
      message: `账号被封禁至 ${fmt}`,
      ban: user.id ? { userId: user.id, username: user.username || user.username_out || trimmed, until: bannedUntil, reason: user.ban_reason } : undefined,
    };
  }

  if (user.login_status && user.login_status !== 'success') {
    return { success: false, message: "姓名/用户名或密码错误，请检查后重试" };
  }

  if (!user.id || !user.student_id) {
    return { success: false, message: "登录服务返回了无效账号信息，请稍后重试" };
  }

  if (user.has_password !== true) {
    await clearLocalAuthSession();
    return { success: false, message: "账号尚未设置密码，请联系管理员重置密码" };
  }

  const username = user.username || user.username_out;
  if (!username || !user.name) {
    return { success: false, message: "登录服务返回了无效账号信息，请稍后重试" };
  }

  // Try to establish Auth session
  const email = user.student_id + "@wiki.local";
  const signIn = async (password: string) => {
    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (
        authError ||
        !authData.session ||
        !authData.user ||
        authData.user.id !== user.id
      ) {
        return null;
      }
      return authData.session;
    } catch {
      return null;
    }
  };

  let authSession = await signIn(credential);

  // 兼容旧账号：数据库密码已更新，但 Auth 仍保留学号时，用学号建立一次会话并同步。
  if (!authSession && user.has_password) {
    authSession = await signIn(user.student_id);
    if (authSession) {
      const { error: syncError } = await supabase.auth.updateUser({ password: credential });
      if (syncError) {
        await clearLocalAuthSession();
        return { success: false, message: "密码认证未同步完成，请稍后重试" };
      }
    }
  }

  if (!authSession) {
    await clearLocalAuthSession();
    return { success: false, message: "无法建立 Supabase 登录会话，请检查网络后重试" };
  }
  localStorage.removeItem(RPC_FALLBACK_SESSION_KEY);

  const session: UserSession = {
    userId: user.id,
    username,
    studentId: user.student_id || "",
    name: user.name,
    role: user.role || "user",
    loginTime: new Date().toISOString(),
    sessionEpoch: globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36),
  };
  sessionRevision++;
  lastVerified = { userId: session.userId, at: Date.now() };
  clearPrivateClientData();
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return { success: true, message: "登录成功" };
}

/** 所有页面共享同一次检查，并在五分钟内复用最近成功的结果。 */
export function tryRestoreSessionFromAuth(force = false): Promise<void> {
  if (typeof window === 'undefined' || isOfflinePresentation() || isAuthTransitionInProgress()) return Promise.resolve();
  const previous = getSession();
  if (previous && isOfflineConnection() && offlineBridge()) return Promise.resolve();
  const rawSession = localStorage.getItem(SESSION_KEY);
  const revision = sessionRevision;
  const stillCurrent = () => revision === sessionRevision && localStorage.getItem(SESSION_KEY) === rawSession;

  if (pendingCheck?.revision === revision) return pendingCheck.promise;
  if (!force && previous && lastVerified?.userId === previous.userId &&
      Date.now() - lastVerified.at < SESSION_CHECK_INTERVAL_MS) return Promise.resolve();

  const promise = (async () => {
    try {
      const userResult = await new Promise<Awaited<ReturnType<typeof supabase.auth.getUser>>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Session verification timed out')), SESSION_REQUEST_TIMEOUT_MS);
        supabase.auth.getUser().then(resolve, reject).finally(() => clearTimeout(timer));
      });
      const { data: { user }, error: authError } = userResult;
      if (!stillCurrent()) return;
      if (authError) {
        if (isInvalidAuthError(authError)) await clearLocalAuthSession(undefined, true);
        return;
      }
      if (!user) { await clearLocalAuthSession(undefined, true); return; }

      let { data, error } = await supabase.rpc('get_current_session_state_v2').abortSignal(AbortSignal.timeout(SESSION_REQUEST_TIMEOUT_MS));
      if (!stillCurrent()) return;
      if (error?.code === 'PGRST202') ({ data, error } = await supabase.rpc('get_current_session_state').abortSignal(AbortSignal.timeout(SESSION_REQUEST_TIMEOUT_MS)));
      if (!stillCurrent()) return;
      // RPC 失败不能证明账号失效；保留会话，待下次检查。
      if (error) {
        if (error.message === 'community_session_revoked') await clearLocalAuthSession(undefined, true);
        return;
      }
      const current = (data as CurrentUserRow[])?.[0];
      if (!current || current.id !== user.id) { await clearLocalAuthSession(undefined, true); return; }
      if (current.banned_until) { await clearLocalAuthSession({userId: current.id, username: current.username, until: current.banned_until, reason: current.ban_reason}); return; }

      const restored: UserSession = {
        userId: current.id,
        username: current.username,
        studentId: current.student_id,
        name: current.name,
        role: current.role,
        loginTime: new Date().toISOString(),
        sessionEpoch: previous?.userId === current.id ? previous.sessionEpoch ?? previous.loginTime : (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36)),
      };
      localStorage.removeItem(RPC_FALLBACK_SESSION_KEY);
      if(previous && getSessionIdentity(previous)!==getSessionIdentity(restored)) clearPrivateClientData();
      localStorage.setItem(SESSION_KEY, JSON.stringify(restored));
      lastVerified = { userId: restored.userId, at: Date.now() };
      if (!previous || previous.userId !== restored.userId || previous.username !== restored.username ||
          previous.role !== restored.role || previous.name !== restored.name ||
          previous.studentId !== restored.studentId) notifySessionChanged();
    } catch {
      // 断网、超时等异常均保留当前会话。不得在此退登。
    }
  })().finally(() => {
    if (pendingCheck?.promise === promise) pendingCheck = null;
  });
  pendingCheck = { revision, promise };
  return promise;
}

export async function logout(): Promise<void> {
  await clearSession();
}

/** Global logout must be acknowledged by Auth. A network error is not success. */
export async function logoutAllDevices(): Promise<void> {
  if (isOfflineConnection()) throw new Error('请联网后再从所有设备退出登录');
  if (loginInProgress || pendingSignOut) throw new Error('登录状态正在更新，请稍后重试');
  sessionRevision++;
  lastVerified = null;
  const task = Promise.resolve().then(async () => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !data.session?.access_token) throw new Error('当前会话无法验证，请重新登录后重试');
    // The normal SDK signOut intentionally suppresses 401/403/404 errors.
    // For a global logout we need the Auth endpoint's actual acknowledgement.
    const { error } = await supabase.auth.admin.signOut(data.session.access_token, 'global');
    if (error) throw new Error(error.message || '全设备退出失败，请重试');
    clearStoredSession();
    notifySessionChanged();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }).finally(() => { if (pendingSignOut === task) pendingSignOut = null; });
  pendingSignOut = task;
  return task;
}

export async function setPassword(
  studentId: string,
  oldCredential: string,
  newPassword: string,
): Promise<LoginResult> {
  const currentSession = getSession();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError && !isInvalidAuthError(authError)) {
    return { success: false, message: "暂时无法验证登录状态，请检查网络后重试" };
  }
  if (authError || !user || !currentSession || user.id !== currentSession.userId) {
    await clearLocalAuthSession();
    return { success: false, message: "登录会话已失效，请重新登录" };
  }

  const { data: valid, error: verifyError } = await supabase.rpc("verify_password", {
    p_student_id: studentId,
    p_password: oldCredential,
  });
  if (verifyError) return { success: false, message: "当前密码验证失败，请稍后重试" };
  if (!valid) return { success: false, message: "当前密码错误" };

  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
  if (updateError) {
    return { success: false, message: "认证密码更新失败，应用密码未修改" };
  }

  const { data, error } = await supabase.rpc("set_password", {
    p_student_id: studentId,
    p_old_password: oldCredential,
    p_new_password: newPassword,
  });
  if (error || !data) {
    return {
      success: false,
      message: "认证密码已更新，但应用密码同步失败，请保持当前登录状态并重试",
    };
  }
  return { success: true, message: "密码设置成功" };
}

export async function changeUsername(
  studentId: string,
  password: string,
  newUsername: string,
): Promise<LoginResult> {
  const session = getSession();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError && !isInvalidAuthError(authError)) {
    return { success: false, message: "暂时无法验证登录状态，请检查网络后重试" };
  }
  if (authError || !user || !session || user.id !== session.userId) {
    await clearLocalAuthSession();
    return { success: false, message: "登录会话已失效，请重新登录" };
  }

  const { data, error } = await supabase.rpc("change_username", {
    p_student_id: studentId,
    p_password: password,
    p_new_username: newUsername.trim(),
  });
  if (error) return { success: false, message: error.message };
  if (!data) return { success: false, message: "修改用户名失败" };

  const storedSession = getSession();
  if (storedSession) {
    storedSession.username = newUsername.trim();
    localStorage.setItem(SESSION_KEY, JSON.stringify(storedSession));
    notifySessionChanged();
  }
  return { success: true, message: "用户名修改成功" };
}
