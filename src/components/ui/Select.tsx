import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string | number;
  label: string;
}

export interface SelectProps {
  options: SelectOption[];
  value: string | number;
  onChange: (value: string | number) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const Select: React.FC<SelectProps> = ({ options, value, onChange, placeholder = 'Select...', className = '', style }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selectedOption = options.find(o => o.value === value);

  return (
    <div 
      ref={containerRef} 
      className={`custom-select ${className}`} 
      style={{ position: 'relative', width: '100%', ...style }}
    >
      <div 
        className="select-trigger" 
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0.5rem 1rem', borderRadius: 'var(--radius-full)', 
          border: '1px solid var(--border)', backgroundColor: 'var(--bg-app)', 
          color: selectedOption ? 'var(--text-primary)' : 'var(--text-secondary)', 
          cursor: 'pointer', outline: 'none', fontSize: '0.875rem'
        }}
      >
        <span>{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown size={16} style={{ color: 'var(--text-secondary)' }} />
      </div>

      {isOpen && (
        <div 
          className="select-dropdown animate-fade-in"
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0,
            marginTop: '0.25rem', padding: '0.25rem', borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-lg)', zIndex: 50, maxHeight: '200px', overflowY: 'auto'
          }}
        >
          {options.map((opt) => (
            <div 
              key={opt.value}
              className="select-option"
              onClick={() => { onChange(opt.value); setIsOpen(false); }}
              style={{
                padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)',
                cursor: 'pointer', fontSize: '0.875rem',
                backgroundColor: value === opt.value ? 'var(--bg-surface-hover)' : 'transparent',
                color: value === opt.value ? 'var(--accent-lime)' : 'var(--text-primary)'
              }}
              onMouseEnter={(e) => {
                if (value !== opt.value) e.currentTarget.style.backgroundColor = 'var(--bg-surface-hover)';
              }}
              onMouseLeave={(e) => {
                if (value !== opt.value) e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              {opt.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
