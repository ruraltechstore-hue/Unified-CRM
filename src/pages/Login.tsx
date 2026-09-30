import React, { useState } from 'react';
import { Lottie } from 'lottie-react';
import { supabase } from '../lib/supabase';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Eye, EyeOff } from 'lucide-react';

export const Login: React.FC = () => {
  const { user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If already logged in, redirect to dashboard
  if (user) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    
    if (error) {
      setError(error.message);
    }
    
    setLoading(false);
  };

  return (
    <div style={{
      display: 'flex',
      height: '100vh',
      backgroundColor: '#fafafa'
    }}>
      {/* Left side — Lottie Animation (Now Light) */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#fafafa',
        padding: '3rem',
        position: 'relative',
        overflow: 'hidden',
      }}>
        {/* Subtle glow behind animation */}
        <div style={{
          position: 'absolute',
          width: '400px', height: '400px',
          background: 'radial-gradient(circle, rgba(183, 243, 74, 0.15) 0%, transparent 70%)',
          borderRadius: '50%',
          filter: 'blur(60px)',
        }} />
        
        <Lottie 
          src="/loginsplash.json"
          loop 
          autoplay
          style={{ width: '420px', height: '420px', position: 'relative', zIndex: 1 }}
        />
        
        <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', marginTop: '2rem' }}>
          <h2 style={{ 
            fontSize: '2.75rem', fontWeight: 300, color: '#0a0a0a',
            letterSpacing: '-0.02em', marginBottom: '0.5rem'
          }}>
            Build. Track. Convert.
          </h2>
          <p style={{ color: '#71717a', fontSize: '0.95rem', maxWidth: '320px' }}>
            Your intelligent CRM platform for managing leads, teams, and conversions.
          </p>
        </div>
      </div>

      {/* Right side — Login Form (Now Dark) */}
      <div style={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0a0a0a 0%, #111111 50%, #0d1a00 100%)',
        padding: '3rem',
      }}>
        <div style={{ width: '100%', maxWidth: '380px' }}>
          {/* Logo */}
          <div style={{ marginBottom: '2.5rem' }}>
            <img 
              src="/appLogo.png" 
              alt="Etailed CRM" 
              style={{ width: '56px', height: '56px', borderRadius: '14px', marginBottom: '1.5rem' }}
            />
            <h1 style={{ 
              fontSize: '2.5rem', fontWeight: 300, color: '#ffffff',
              letterSpacing: '-0.03em', marginBottom: '0.375rem'
            }}>
              Welcome back
            </h1>
            <p style={{ color: '#a1a1aa', fontSize: '0.9rem' }}>
              Sign in to your Etailed CRM account
            </p>
          </div>
          
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {error && (
              <div style={{ 
                padding: '0.75rem 1rem', 
                backgroundColor: 'rgba(239, 68, 68, 0.1)', 
                color: '#f87171', 
                borderRadius: '10px', 
                fontSize: '0.85rem',
                border: '1px solid rgba(239, 68, 68, 0.2)'
              }}>
                {error}
              </div>
            )}
            
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 500, color: '#a1a1aa', marginBottom: '0.5rem', letterSpacing: '0.02em' }}>
                Email address
              </label>
              <input 
                type="email" 
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
                style={{
                  width: '100%', padding: '0.8rem 1rem', borderRadius: '10px',
                  backgroundColor: '#171717', border: '1.5px solid #27272a',
                  color: '#ffffff', outline: 'none', fontSize: '0.9rem',
                  transition: 'border-color 0.2s',
                }}
                onFocus={e => e.target.style.borderColor = '#B7F34A'}
                onBlur={e => e.target.style.borderColor = '#27272a'}
              />
            </div>
            
            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 500, color: '#a1a1aa', marginBottom: '0.5rem', letterSpacing: '0.02em' }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input 
                  type={showPassword ? 'text' : 'password'} 
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{
                    width: '100%', padding: '0.8rem 1rem', borderRadius: '10px',
                    backgroundColor: '#171717', border: '1.5px solid #27272a',
                    color: '#ffffff', outline: 'none', fontSize: '0.9rem',
                    transition: 'border-color 0.2s', paddingRight: '2.5rem'
                  }}
                  onFocus={e => e.target.style.borderColor = '#B7F34A'}
                  onBlur={e => e.target.style.borderColor = '#27272a'}
                />
                <button 
                  type="button"
                  onClick={() => setShowPassword(!showPassword)} 
                  style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#a1a1aa' }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            
            <button 
              type="submit" 
              style={{ 
                width: '100%', padding: '0.875rem', marginTop: '0.5rem', fontSize: '0.9rem',
                fontWeight: 600, borderRadius: '10px', border: 'none', cursor: 'pointer',
                backgroundColor: '#ffffff', color: '#0a0a0a',
                transition: 'opacity 0.2s',
                opacity: loading ? 0.7 : 1,
              }}
              disabled={loading}
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p style={{ textAlign: 'center', marginTop: '2rem', fontSize: '0.8rem', color: '#52525b' }}>
            Powered by Etailed CRM
          </p>
        </div>
      </div>
    </div>
  );
};
