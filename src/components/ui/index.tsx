/* eslint-disable react-refresh/only-export-components */
import React, { type ReactNode } from 'react';
import './ui.css';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
}

export const Card: React.FC<CardProps> = ({ children, className = '', ...props }) => (
  <div className={`card ${className}`} {...props}>{children}</div>
);

interface KPIProps {
  title: string;
  value: string | number;
  trend?: string;
  trendValue?: string;
}

export const KPICard: React.FC<KPIProps> = ({ title, value, trend, trendValue }) => (
  <Card>
    <div className="card-header">
      <span className="kpi-label">{title}</span>
    </div>
    <div className="kpi-value">{value}</div>
    {trend && (
      <div className={`kpi-trend ${trend === 'up' ? 'positive' : 'negative'}`}>
        {trend === 'up' ? '↑' : '↓'} {trendValue} vs last month
      </div>
    )}
  </Card>
);

export const Badge: React.FC<{ status: string }> = ({ status }) => (
  <span className={`badge badge-${status.toLowerCase()}`}>
    {status.replace('_', ' ')}
  </span>
);

export * from './Select';
export * from './DatePicker';
export * from './Pagination';

export * from './Skeleton';
