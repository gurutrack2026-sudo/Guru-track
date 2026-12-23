import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiRequest, setCsrfToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [school, setSchool] = useState(null);
  const [loading, setLoading] = useState(true);

  const clearClientSession = useCallback(() => {
    setCsrfToken('');
    setUser(null);
    setSchool(null);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      setCsrfToken(data.csrfToken || '');
      setUser(data.user || null);
      setSchool(data.school || null);
    } catch {
      clearClientSession();
    } finally {
      setLoading(false);
    }
  }, [clearClientSession]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (email, password) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setCsrfToken(data.csrfToken || '');
    setUser(data.user);
    setSchool(data.school || null);
    return data;
  };

  const acceptInviteSession = (data) => {
    setCsrfToken(data.csrfToken || '');
    setUser(data.user);
    setSchool(data.school || null);
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local state even if server session already expired
    } finally {
      clearClientSession();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        school,
        setSchool,
        loading,
        login,
        logout,
        refreshSession,
        acceptInviteSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
