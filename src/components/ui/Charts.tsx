/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { 
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  BarChart, Bar, PieChart, Pie, Cell, Legend
} from 'recharts';


export const PipelineChart: React.FC<{ data: any[] }> = ({ data }) => {
  const chartData = data && data.length > 0 ? data : [{ name: 'No Data', new: 0, converted: 0 }];
  
  return (
    <div style={{ position: 'relative', width: '100%', height: 300 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
          data={chartData}
          margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
          <XAxis dataKey="name" stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} />
          <YAxis stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} />
          <Tooltip 
            contentStyle={{ backgroundColor: '#171717', border: '1px solid #27272a', borderRadius: '8px' }}
            itemStyle={{ color: '#fff' }}
          />
          <Area type="monotone" dataKey="new" stackId="1" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} />
          <Area type="monotone" dataKey="converted" stackId="1" stroke="#B7F34A" fill="#B7F34A" fillOpacity={0.4} />
        </AreaChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
};

export const ConversionFunnelChart: React.FC<{ data: any[] }> = ({ data }) => {
  const chartData = data && data.length > 0 ? data : [{ name: 'No Data', value: 0 }];

  return (
    <div style={{ position: 'relative', width: '100%', height: 300 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          layout="vertical"
          margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
          <XAxis type="number" stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} />
          <YAxis dataKey="name" type="category" stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} width={100} />
          <Tooltip 
            contentStyle={{ backgroundColor: '#171717', border: '1px solid #27272a', borderRadius: '8px' }}
            itemStyle={{ color: '#fff' }}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} animationDuration={1500}>
            {chartData.map((_entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>

      </ResponsiveContainer>
      </div>
    </div>
  );
};

const COLORS = ['#B7F34A', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981'];

export const UserRolesChart: React.FC<{ data: any[] }> = ({ data }) => {
  const chartData = data && data.length > 0 ? data : [{ name: 'No Data', value: 1 }]; // Pie needs >0 to draw a circle, we'll make it grey in the cell map

  return (
    <div style={{ position: 'relative', width: '100%', height: 300 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            innerRadius={60}
            outerRadius={100}
            paddingAngle={5}
            dataKey="value"
            animationDuration={1500}
          >
            {chartData.map((_entry, index) => (
              <Cell key={`cell-${index}`} fill={data && data.length > 0 ? COLORS[index % COLORS.length] : '#3f3f46'} />
            ))}
          </Pie>
          <Tooltip 
            contentStyle={{ backgroundColor: '#171717', border: '1px solid #27272a', borderRadius: '8px' }}
            itemStyle={{ color: '#fff' }}
          />
          <Legend verticalAlign="bottom" height={36} wrapperStyle={{ color: '#a1a1aa' }} />
        </PieChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
};

export const BranchesChart: React.FC<{ data: any[] }> = ({ data }) => {
  const chartData = data && data.length > 0 ? data : [{ name: 'No Data', value: 0 }];

  return (
    <div style={{ position: 'relative', width: '100%', height: 300 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
          <XAxis dataKey="name" stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} />
          <YAxis stroke="#a1a1aa" tick={{ fill: '#a1a1aa' }} axisLine={false} tickLine={false} />
          <Tooltip 
            contentStyle={{ backgroundColor: '#171717', border: '1px solid #27272a', borderRadius: '8px' }}
            itemStyle={{ color: '#fff' }}
          />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} animationDuration={1500}>
            {chartData.map((_entry, index) => (
              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>

      </ResponsiveContainer>
      </div>
    </div>
  );
};

export const ExecutivePerformanceChart: React.FC<{ data: any[] }> = ({ data }) => {
  const chartData = data && data.length > 0 ? data : [{ name: 'No Data', active_leads: 0, conversion_rate: 0 }];

  return (
    <div style={{ position: 'relative', width: '100%', height: 300 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          margin={{ top: 20, right: 30, left: 0, bottom: 5 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="name" stroke="var(--text-secondary)" tick={{ fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="left" stroke="var(--text-secondary)" tick={{ fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
          <YAxis yAxisId="right" orientation="right" stroke="var(--text-secondary)" tick={{ fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
          <Tooltip 
            contentStyle={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)' }}
            itemStyle={{ color: 'var(--text-primary)' }}
          />
          <Legend wrapperStyle={{ color: 'var(--text-secondary)' }} />
          <Bar yAxisId="left" dataKey="active_leads" name="Active Leads" fill="var(--accent-lime)" radius={[4, 4, 0, 0]} animationDuration={1500} />
          <Bar yAxisId="right" dataKey="conversion_rate" name="Conversion Rate (%)" fill="#3b82f6" radius={[4, 4, 0, 0]} animationDuration={1500} />
        </BarChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
};
