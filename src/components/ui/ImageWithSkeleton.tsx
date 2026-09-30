import React, { useState } from 'react';

interface ImageWithSkeletonProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  containerStyle?: React.CSSProperties;
}

export const ImageWithSkeleton: React.FC<ImageWithSkeletonProps> = ({ containerStyle, style, src, alt, ...props }) => {
  const [loaded, setLoaded] = useState(false);

  return (
    <div style={{ position: 'relative', overflow: 'hidden', ...containerStyle }}>
      {!loaded && (
        <div 
          className="skeleton-loader"
          style={{ position: 'absolute', inset: 0, backgroundColor: 'var(--border-light)' }} 
        />
      )}
      <img
        src={src}
        alt={alt}
        onLoad={() => setLoaded(true)}
        style={{ ...style, opacity: loaded ? 1 : 0, transition: 'opacity 0.3s ease' }}
        {...props}
      />
    </div>
  );
};
