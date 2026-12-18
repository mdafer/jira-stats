import { api } from './http';
import type { Role } from '../constants/permissions';

export interface AuthUser {
    id: number;
    username: string;
    displayName: string;
    role: Role;
    memberId: number | null;
    memberName: string | null;
    mustChangePassword: boolean;
}

export interface ManagedUser extends AuthUser {
    disabled: boolean;
    createdAt: number;
}

export interface UserInput {
    username?: string;
    displayName: string;
    role: Role;
    memberId: number | null;
    disabled?: boolean;
}

export const authApi = {
    me: (): Promise<{ user: AuthUser }> => api('GET', '/auth/me'),
    login: (username: string, password: string): Promise<{ user: AuthUser }> => api('POST', '/auth/login', { username, password }),
    logout: () => api('POST', '/auth/logout'),
    changePassword: (currentPassword: string, newPassword: string): Promise<{ user: AuthUser }> =>
        api('POST', '/auth/password', { currentPassword, newPassword }),

    listUsers: (): Promise<{ users: ManagedUser[] }> => api('GET', '/users'),
    createUser: (input: UserInput): Promise<{ user: AuthUser; tempPassword: string }> => api('POST', '/users', input),
    updateUser: (id: number, input: UserInput): Promise<{ user: ManagedUser }> => api('PUT', `/users/${id}`, input),
    resetPassword: (id: number): Promise<{ tempPassword: string }> => api('POST', `/users/${id}/reset-password`),
};
