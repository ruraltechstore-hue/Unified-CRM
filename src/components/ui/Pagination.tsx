import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems: number;
  itemsPerPage: number;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  onPageChange,
  totalItems,
  itemsPerPage
}) => {
  const startItem = (currentPage - 1) * itemsPerPage + 1;
  const endItem = Math.min(currentPage * itemsPerPage, totalItems);

  if (totalItems === 0) return null;

  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0.75rem 1rem',
      borderTop: '1px solid var(--border)',
      backgroundColor: 'var(--bg-card)'
    }}>
      <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
        Showing <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{startItem}</span> to <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{endItem}</span> of <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{totalItems}</span> results
      </div>
      <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
        <button
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          style={{
            padding: '0.25rem',
            borderRadius: '0.25rem',
            background: 'none',
            border: 'none',
            color: currentPage === 1 ? 'var(--text-tertiary)' : 'var(--text-primary)',
            cursor: currentPage === 1 ? 'not-allowed' : 'pointer'
          }}
        >
          <ChevronLeft size={20} />
        </button>
        <span style={{ padding: '0 0.5rem', fontSize: '0.875rem', color: 'var(--text-primary)' }}>
          Page {currentPage} of {totalPages}
        </span>
        <button
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          style={{
            padding: '0.25rem',
            borderRadius: '0.25rem',
            background: 'none',
            border: 'none',
            color: currentPage === totalPages ? 'var(--text-tertiary)' : 'var(--text-primary)',
            cursor: currentPage === totalPages ? 'not-allowed' : 'pointer'
          }}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </div>
  );
};
