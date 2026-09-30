import React from 'react';

export const Skeleton: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className = '', style }) => {
  return (
    <div 
      className={`skeleton-loader ${className}`}
      style={{
        borderRadius: 'var(--radius-md)',
        minHeight: '20px',
        ...style
      }}
    />
  );
};

export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({ rows = 5, columns = 5 }) => (
  <div style={{ padding: '1rem' }}>
    <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
      {Array.from({ length: columns }).map((_, i) => (
        <Skeleton key={`th-${i}`} style={{ height: '24px', width: '100%', flex: 1 }} />
      ))}
    </div>
    {Array.from({ length: rows }).map((_, rowIndex) => (
      <div key={`tr-${rowIndex}`} style={{ display: 'flex', gap: '1rem', marginBottom: '1rem' }}>
        {Array.from({ length: columns }).map((_, colIndex) => (
          <Skeleton key={`td-${rowIndex}-${colIndex}`} style={{ height: '20px', width: '100%', flex: 1 }} />
        ))}
      </div>
    ))}
  </div>
);

export const CardSkeleton: React.FC = () => (
  <div style={{ 
    backgroundColor: 'var(--bg-card)', 
    borderRadius: 'var(--radius-lg)', 
    padding: '1.5rem', 
    boxShadow: 'var(--shadow-sm)'
  }}>
    <Skeleton style={{ height: '28px', width: '60%', marginBottom: '1rem' }} />
    <Skeleton style={{ height: '40px', width: '100%', marginBottom: '1rem' }} />
    <Skeleton style={{ height: '20px', width: '80%' }} />
  </div>
);

export const DashboardSkeleton: React.FC = () => (
  <div>
    <div style={{ marginBottom: '2rem' }}>
      <Skeleton style={{ height: '36px', width: '250px', marginBottom: '0.5rem' }} />
      <Skeleton style={{ height: '20px', width: '400px' }} />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
      <CardSkeleton />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '1.5rem' }}>
      <Skeleton style={{ height: '350px', width: '100%', borderRadius: 'var(--radius-lg)' }} />
      <Skeleton style={{ height: '350px', width: '100%', borderRadius: 'var(--radius-lg)' }} />
    </div>
  </div>
);
