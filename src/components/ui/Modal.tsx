import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, title, children, width = '500px' }) => {
  const [shouldRender, setRender] = useState(isOpen);

  useEffect(() => {
    if (isOpen) setRender(true);
  }, [isOpen]);

  const onAnimationEnd = () => {
    if (!isOpen) setRender(false);
  };

  if (!shouldRender) return null;

  return (
    <div 
      className={`modal-overlay ${isOpen ? 'animate-fade-in' : 'animate-fade-out'}`}
      onClick={onClose}
      onAnimationEnd={onAnimationEnd}
    >
      <div 
        className={`modal-content ${isOpen ? 'animate-slide-up' : 'animate-slide-down'}`}
        style={{ width, maxWidth: '90vw' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          <button className="modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">
          {children}
        </div>
      </div>
    </div>
  );
};

export const ConfirmModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
}> = ({ isOpen, onClose, onConfirm, title, message, confirmText = 'Confirm', cancelText = 'Cancel', isDestructive = false }) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} width="400px">
      <div style={{ color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>{message}</div>
      <div className="flex justify-end gap-2">
        <button className="btn btn-secondary" onClick={onClose}>{cancelText}</button>
        <button 
          className="btn btn-primary" 
          onClick={() => { onConfirm(); onClose(); }}
          style={isDestructive ? { backgroundColor: 'var(--status-lost)', color: '#fff', borderColor: 'var(--status-lost)' } : {}}
        >
          {confirmText}
        </button>
      </div>
    </Modal>
  );
};
