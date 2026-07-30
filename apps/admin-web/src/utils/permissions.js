export const isSuperAdmin = (admin) => admin?.role === 'super_admin';

export const hasPermission = (admin, permission) => {
  if (!admin || !permission) return false;
  if (isSuperAdmin(admin)) return true;

  const permissions = Array.isArray(admin.permissions) ? admin.permissions : [];
  return permissions.includes('all') || permissions.includes(permission);
};

export const hasAnyPermission = (admin, permissions = []) => (
  isSuperAdmin(admin) || permissions.some((permission) => hasPermission(admin, permission))
);
