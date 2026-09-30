import React, { useState, useRef, useEffect } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

interface DatePickerProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}

export const DatePicker: React.FC<DatePickerProps> = ({ value, onChange, placeholder = "Select Date & Time" }) => {
  const [isOpen, setIsOpen] = useState(false);
  
  const parsedValue = value ? new Date(value) : null;
  const [currentMonth, setCurrentMonth] = useState(parsedValue || new Date());
  
  const [hours, setHours] = useState(parsedValue ? parsedValue.getHours().toString().padStart(2, '0') : '12');
  const [minutes, setMinutes] = useState(parsedValue ? parsedValue.getMinutes().toString().padStart(2, '0') : '00');
  
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const daysInMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).getDay();

  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const blanks = Array.from({ length: firstDayOfMonth }, (_, i) => i);

  const handleSelectDate = (d: number) => {
    const newDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), d, parseInt(hours), parseInt(minutes));
    onChange(newDate.toISOString());
    setIsOpen(false);
  };

  const nextMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
  const prevMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  return (
    <div style={{ position: 'relative', width: '100%' }} ref={ref}>
      <div 
        className="input flex items-center gap-2"
        style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)', border: '1px solid var(--border)', cursor: 'pointer', minHeight: '38px', padding: '0.5rem 0.75rem' }}
        onClick={() => setIsOpen(!isOpen)}
      >
        <CalendarIcon size={16} color="var(--text-secondary)" />
        <span style={{ fontSize: '0.875rem', flex: 1, color: parsedValue ? 'inherit' : 'var(--text-secondary)' }}>
          {parsedValue ? parsedValue.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : placeholder}
        </span>
      </div>

      {isOpen && (
        <div style={{ 
          position: 'absolute', 
          top: '100%', 
          marginTop: '0.5rem',
          left: 0, 
          zIndex: 50, 
          backgroundColor: 'var(--bg-card)', 
          border: '1px solid var(--border)', 
          borderRadius: 'var(--radius-md)', 
          padding: '1rem',
          width: '280px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.5)'
        }}>
          <div className="flex justify-between items-center" style={{ marginBottom: '1rem' }}>
            <button onClick={prevMonth} style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}>
              <ChevronLeft size={16} />
            </button>
            <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>
              {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
            </span>
            <button onClick={nextMonth} style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}>
              <ChevronRight size={16} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center', marginBottom: '0.5rem' }}>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => (
              <div key={day} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 500 }}>{day}</div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center' }}>
            {blanks.map(b => <div key={`b-${b}`} />)}
            {days.map(d => {
              const isSelected = parsedValue && parsedValue.getDate() === d && parsedValue.getMonth() === currentMonth.getMonth() && parsedValue.getFullYear() === currentMonth.getFullYear();
              const isToday = new Date().getDate() === d && new Date().getMonth() === currentMonth.getMonth() && new Date().getFullYear() === currentMonth.getFullYear();
              
              return (
                <button
                  key={d}
                  onClick={() => handleSelectDate(d)}
                  style={{
                    background: isSelected ? 'var(--accent-lime)' : isToday ? 'rgba(255,255,255,0.1)' : 'transparent',
                    color: isSelected ? '#000' : 'var(--text-primary)',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '4px 0',
                    fontSize: '0.875rem',
                    cursor: 'pointer',
                    fontWeight: isSelected || isToday ? 600 : 400
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.05)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.backgroundColor = isToday ? 'rgba(255,255,255,0.1)' : 'transparent';
                  }}
                >
                  {d}
                </button>
              );
            })}
          </div>

          <div style={{ borderTop: '1px solid var(--border)', marginTop: '1rem', paddingTop: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Clock size={16} color="var(--text-secondary)" />
            <input 
              type="number" 
              min="0" max="23" 
              value={hours} 
              onChange={e => setHours(e.target.value.padStart(2, '0'))}
              style={{ width: '40px', background: 'var(--bg-app)', border: '1px solid var(--border)', color: 'var(--text-primary)', borderRadius: '4px', textAlign: 'center', padding: '2px' }}
            />
            <span>:</span>
            <input 
              type="number" 
              min="0" max="59" 
              value={minutes} 
              onChange={e => setMinutes(e.target.value.padStart(2, '0'))}
              style={{ width: '40px', background: 'var(--bg-app)', border: '1px solid var(--border)', color: 'var(--text-primary)', borderRadius: '4px', textAlign: 'center', padding: '2px' }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
