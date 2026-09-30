import React from 'react';
import { Card } from '../components/ui';
import { NavLink } from 'react-router-dom';

export const NotFoundPage: React.FC = () => {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '60vh' }}>
      <Card style={{ textAlign: 'center', padding: '3rem', maxWidth: '400px', width: '100%' }}>
        <h1 style={{ fontSize: '4rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>404</h1>
        <h2 style={{ marginBottom: '1rem' }}>Page Not Found</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '2rem' }}>
          The page you are looking for doesn't exist or you don't have permission to access it.
        </p>
        <NavLink to="/" className="btn btn-primary" style={{ display: 'inline-block' }}>
          Return to Dashboard
        </NavLink>
      </Card>
    </div>
  );
};
