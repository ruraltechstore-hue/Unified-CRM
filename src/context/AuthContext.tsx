/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import type { User } from '@supabase/supabase-js';

export type Role = 'admin' | 'manager' | 'lead_executive' | null;

interface AuthContextType {
  role: Role;
  branchId: string | null;
  branchName: string | null;
  organizationName: string | null;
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
  const [branchName, setBranchName] = useState<string | null>(null);
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role, full_name, avatar_url, branch_id, organization_id, organizations(name)')
        .eq('id', userId)
        .single();
        
      if (error) throw error;
      
      if (data) {
        setRole(data.role as Role);
        let bId = data.branch_id;
        let bName = null;

        if (bId) {
          const { data: branchData } = await supabase
            .from('branches')
            .select('name')
            .eq('id', bId)
            .maybeSingle();
          if (branchData) bName = branchData.name;
        } else if (data.role === 'manager') {
          const { data: managedBranch } = await supabase
            .from('branches')
            .select('id, name')
            .eq('manager_id', userId)
            .maybeSingle();
          if (managedBranch) {
            bId = managedBranch.id;
            bName = managedBranch.name;
          }
        }
        setBranchId(bId);
        setBranchName(bName || null);
        // Extract organization name from the joined data
        const orgData = data.organizations as { name: string } | { name: string }[] | null;
        const orgName = Array.isArray(orgData) ? orgData[0]?.name : orgData?.name;
        setOrganizationName(orgName || null);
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
        setBranchName(null);
        setOrganizationName(null);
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
    <AuthContext.Provider value={{ role, branchId, branchName, organizationName, user, loading, signOut }}>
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
