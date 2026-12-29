import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { AuthService } from '../../../core/auth/auth.service';
import { Role } from '../../../types/models';

export const ROLES_QUERY_KEY = ['roles'];

// Last list from the server, shown while offline
let localRoles: Role[] = [];

export const useRoles = () => {
  return useQuery<Role[]>({
    queryKey: ROLES_QUERY_KEY,
    queryFn: async () => {
      try {
        const res = await apiClient.get(API_ENDPOINTS.ROLES.BASE);
        const data = res.data?.data || res.data;
        if (Array.isArray(data) && data.length > 0) {
          localRoles = data.map((r: any) => {
            const rawPerms = r.permissions || [];
            const actionStrings = Array.isArray(rawPerms)
              ? rawPerms.map((p: any) => (typeof p === 'string' ? p : p.action || p.permission?.action)).filter(Boolean)
              : [];
            return {
              id: r.id,
              name: r.name,
              description: r.description || '',
              status: r.status || 'ACTIVE',
              permissions: actionStrings,
              permissionCount: actionStrings.length,
              userCount: r._count?.users || r.usersCount || r.userCount || 0,
              createdAt: r.createdAt || new Date().toISOString(),
              updatedAt: r.updatedAt || new Date().toISOString(),
            };
          });
          return localRoles;
        }
      } catch {
        // Offline: show the last list
      }
      return localRoles;
    },
  });
};

export const useRole = (roleId?: number) => {
  return useQuery<Role | null>({
    queryKey: [...ROLES_QUERY_KEY, roleId],
    queryFn: async () => {
      if (!roleId) return null;
      try {
        const res = await apiClient.get(API_ENDPOINTS.ROLES.BY_ID(roleId));
        const r = res.data?.data || res.data;
        if (r) {
          const rawPerms = r.permissions || [];
          const actionStrings = Array.isArray(rawPerms)
            ? rawPerms.map((p: any) => (typeof p === 'string' ? p : p.action || p.permission?.action)).filter(Boolean)
            : [];
          return {
            ...r,
            permissions: actionStrings,
            permissionCount: actionStrings.length,
          };
        }
      } catch {
        return localRoles.find((r) => r.id === roleId) || null;
      }
      return localRoles.find((r) => r.id === roleId) || null;
    },
    enabled: !!roleId,
  });
};

export interface CreateRoleInput {
  name: string;
  description?: string;
  permissions: string[];
}

export const useCreateRole = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateRoleInput) => {
      const newRole: Role = {
        id: Date.now(),
        name: input.name,
        description: input.description || '',
        status: 'ACTIVE',
        permissions: input.permissions,
        permissionCount: input.permissions.length,
        userCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const res = await apiClient.post(API_ENDPOINTS.ROLES.BASE, {
        name: input.name,
        description: input.description,
        permissions: input.permissions,
      });
      const saved = res.data?.data || res.data;
      if (saved?.id) {
        newRole.id = saved.id;
        if (saved.permissions) {
          newRole.permissions = Array.isArray(saved.permissions)
            ? saved.permissions.map((p: any) => (typeof p === 'string' ? p : p.action || p.permission?.action)).filter(Boolean)
            : input.permissions;
          newRole.permissionCount = newRole.permissions?.length ?? 0;
        }
      }

      localRoles = [newRole, ...localRoles];
      return newRole;
    },
    onSuccess: (newRole) => {
      queryClient.setQueryData<Role[]>(ROLES_QUERY_KEY, (old = []) => [newRole, ...old]);
      queryClient.invalidateQueries({ queryKey: ROLES_QUERY_KEY });
      AuthService.loadPermissions();
    },
  });
};

export interface UpdateRoleInput {
  id: number;
  name?: string;
  description?: string;
  status?: string;
  permissions?: string[];
}

export const useUpdateRole = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...input }: UpdateRoleInput) => {
      const existing = localRoles.find((r) => r.id === id);
      const updated: Role = {
        ...(existing || ({} as Role)),
        ...input,
        id,
        permissions: input.permissions || existing?.permissions || [],
        permissionCount: input.permissions ? input.permissions.length : existing?.permissionCount || 0,
        updatedAt: new Date().toISOString(),
      };

      const res = await apiClient.put(API_ENDPOINTS.ROLES.BY_ID(id), {
        name: input.name,
        description: input.description,
        status: input.status,
        permissions: input.permissions,
      });
      const saved = res.data?.data || res.data;
      if (saved) {
        if (saved.permissions) {
          updated.permissions = Array.isArray(saved.permissions)
            ? saved.permissions.map((p: any) => (typeof p === 'string' ? p : p.action || p.permission?.action)).filter(Boolean)
            : input.permissions || [];
          updated.permissionCount = updated.permissions?.length ?? 0;
        }
        if (saved.name) updated.name = saved.name;
        if (saved.description !== undefined) updated.description = saved.description;
      }

      localRoles = localRoles.map((r) => (r.id === id ? updated : r));
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<Role[]>(ROLES_QUERY_KEY, (old = []) =>
        old.map((r) => (r.id === updated.id ? updated : r))
      );
      queryClient.invalidateQueries({ queryKey: ROLES_QUERY_KEY });
      AuthService.loadPermissions();
    },
  });
};

export const useDeleteRole = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      await apiClient.delete(API_ENDPOINTS.ROLES.BY_ID(id));

      localRoles = localRoles.filter((r) => r.id !== id);
      return id;
    },
    onSuccess: (deletedId) => {
      queryClient.setQueryData<Role[]>(ROLES_QUERY_KEY, (old = []) =>
        old.filter((r) => r.id !== deletedId)
      );
      queryClient.invalidateQueries({ queryKey: ROLES_QUERY_KEY });
      AuthService.loadPermissions();
    },
  });
};
