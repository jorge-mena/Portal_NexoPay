import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { DashboardUser, LoginResponse, ChangePasswordResponse } from '../types/auth.types';
import { api, registerSessionRevokedHandler } from '../services/api';

interface AuthContextType {
  user: DashboardUser | null;
  isLoading: boolean;
  error: string | null;
  login: (email: string, password?: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<ChangePasswordResponse>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<DashboardUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Hidratación inicial de sesión desde el backend mediante cookies httpOnly
  useEffect(() => {
    const hydrateSession = async () => {
      try {
        setIsLoading(true);
        const response = await api.get<{ user: DashboardUser }>('/auth/me');
        if (response.data?.user) {
          setUser(response.data.user);
        } else {
          setUser(null);
        }
      } catch {
        // Ninguna cookie o sesión expirada/revocada: estado deslogueado limpio
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };

    // Registrar manejador para cuando el interceptor de Axios agote el reintento de refresh (ej. Token Versioning)
    registerSessionRevokedHandler(() => {
      setUser(null);
      setError('Su sesión ha expirado o fue revocada por motivos de seguridad en otro dispositivo.');
    });

    hydrateSession();
  }, []);

  const login = async (email: string, password?: string): Promise<void> => {
    try {
      setError(null);
      setIsLoading(true);
      const response = await api.post<LoginResponse>('/auth/login', { email, password });
      if (response.data?.user) {
        setUser(response.data.user);
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || 'Error al iniciar sesión. Verifique sus credenciales.';
      setError(Array.isArray(msg) ? msg.join(', ') : msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async (): Promise<void> => {
    try {
      setIsLoading(true);
      await api.post('/auth/logout');
    } catch {
      // Incluso si falla en el servidor, limpiamos el estado en cliente
    } finally {
      setUser(null);
      setIsLoading(false);
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string): Promise<ChangePasswordResponse> => {
    try {
      setError(null);
      const response = await api.post<ChangePasswordResponse>('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      if (response.data?.user) {
        setUser(response.data.user);
      }
      return response.data;
    } catch (err: any) {
      const msg = err.response?.data?.message || 'No se pudo cambiar la contraseña. Verifique su contraseña actual.';
      const formattedMsg = Array.isArray(msg) ? msg.join(', ') : msg;
      setError(formattedMsg);
      throw new Error(formattedMsg);
    }
  };

  const clearError = () => setError(null);

  return (
    <AuthContext.Provider value={{ user, isLoading, error, login, logout, changePassword, clearError }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser utilizado dentro de un AuthProvider');
  }
  return context;
};
