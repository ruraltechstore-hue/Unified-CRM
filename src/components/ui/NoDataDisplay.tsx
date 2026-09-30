import React from 'react';
import { Lottie } from 'lottie-react';
import noDataAnimation from '../../../public/nodata.json';

interface NoDataDisplayProps {
  message?: string;
  height?: number;
}

export const NoDataDisplay: React.FC<NoDataDisplayProps> = ({ message = 'No data available', height = 300 }) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', height: `${height}px`, width: '100%' }}>
      <Lottie src={noDataAnimation} autoplay loop style={{ height: '80%', width: '80%', maxWidth: '300px' }} />
      <p style={{ color: 'var(--text-secondary)', marginTop: '1rem', fontWeight: 500 }}>{message}</p>
    </div>
  );
};
