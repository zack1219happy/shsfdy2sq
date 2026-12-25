/** 客户端角色判断；实际授权仍由数据库执行。 */
export function isAdminRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'super_admin'
}
