import React from 'react';
import { Inbox } from 'lucide-react';

interface NoDataDisplayProps {
  message?: string;
  height?: number;
}

export const NoDataDisplay: React.FC<NoDataDisplayProps> = ({ message = 'No data available', height = 300 }) => {
  return (
    <div style={{ 
      display: 'flex', 
      flexDirection: 'column', 
      alignItems: 'center', 
      justifyContent: 'center', 
      padding: '2rem', 
      height: `${height}px`, 
      width: '100%',
      overflow: 'hidden',
      minWidth: 0,
      flexShrink: 0
    }}>
      <div style={{ 
        width: '80px', 
        height: '80px', 
        borderRadius: '50%', 
        backgroundColor: 'rgba(255,255,255,0.03)', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center',
        marginBottom: '1rem'
      }}>
        <Inbox size={40} color="var(--text-secondary)" style={{ opacity: 0.5 }} />
      </div>
      <p style={{ color: 'var(--text-secondary)', fontWeight: 500, margin: 0 }}>{message}</p>
    </div>
  );
};
