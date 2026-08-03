export type DashboardRole = 'MERCHANT_ADMIN' | 'PLATFORM_ADMIN';

export interface DashboardUser {
  id: string;
  email: string;
  role: DashboardRole;
  merchantId: string | null;
}

export interface AuthState {
  user: DashboardUser | null;
  isLoading: boolean;
  error: string | null;
}

export interface LoginResponse {
  message: string;
  user: DashboardUser;
}

export interface ChangePasswordResponse {
  message: string;
  user: DashboardUser;
}
