/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import type { User } from '@supabase/supabase-js';

export type Role = 'admin' | 'manager' | 'lead_executive' | null;

interface AuthContextType {
  role: Role;
  branchId: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    avatar: string;
  } | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [role, setRole] = useState<Role>(null);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role, full_name, avatar_url, branch_id')
        .eq('id', userId)
        .single();
        
      if (error) throw error;
      
      if (data) {
        setRole(data.role as Role);
        let bId = data.branch_id;
        if (!bId && data.role === 'manager') {
          const { data: managedBranch } = await supabase
            .from('branches')
            .select('id')
            .eq('manager_id', userId)
            .maybeSingle();
          if (managedBranch) {
            bId = managedBranch.id;
          }
        }
        setBranchId(bId);
        setUserProfile(data as Record<string, unknown>);
      }
    } catch (error) {
      console.error('Error fetching profile:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Get initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSessionUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      } else {
        setLoading(false);
      }
    });

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSessionUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      } else {
        setRole(null);
        setBranchId(null);
        setUserProfile(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);


  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const user = sessionUser && userProfile ? {
    id: sessionUser.id,
    name: (userProfile.full_name as string) || 'User',
    email: sessionUser.email || '',
    avatar: (userProfile.avatar_url as string) || `https://ui-avatars.com/api/?name=${(userProfile.full_name as string) || 'User'}&background=B7F34A&color=0a0a0a`
  } : null;

  return (
    <AuthContext.Provider value={{ role, branchId, user, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
