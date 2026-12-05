import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.110.1'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

function authorized(req: Request): boolean {
  const value = req.headers.get('authorization') ?? ''
  return value.replace(/^Bearer\s+/i, '').trim() === serviceRoleKey
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST' || !authorized(req)) return json({ error: 'unauthorized' }, 401)

  const now = new Date()
  const [expiredResult, replacedResult] = await Promise.all([
    admin.from('file_slots')
      .select('id, storage_path, status')
      .in('status', ['active', 'expired'])
      .is('deleted_at', null)
      .not('expires_at', 'is', null)
      .lte('expires_at', now.toISOString())
      .limit(100),
    admin.from('file_slots')
      .select('id, storage_path, status')
      .eq('status', 'replaced')
      .is('deleted_at', null)
      .limit(100),
  ])

  if (expiredResult.error || replacedResult.error) {
    return json({ error: '无法读取待清理文件' }, 500)
  }

  const rows = [
    ...(expiredResult.data ?? []),
    ...(replacedResult.data ?? []),
  ]
  let deleted = 0
  let failed = 0
  for (const row of rows) {
    const { error: removeError } = await admin.storage.from('files').remove([row.storage_path])
    if (removeError) { failed++; continue }
    const update: Record<string, string> = { deleted_at: now.toISOString() }
    if (row.status === 'active') update.status = 'expired'
    const { error: updateError } = await admin.from('file_slots').update(update).eq('id', row.id).eq('status', row.status)
    if (updateError) failed++
    else deleted++
  }

  // shortcut: abandoned uploads remain, add coordinated upload registration before deleting them.
  return json({ deleted, failed }, failed ? 500 : 200)
})
