import React, { useId } from 'react';

/** The app mark (same drawing as public/favicon.svg): rising bars on an indigo-to-sky tile. */
const Logo: React.FC<{ size?: number }> = ({ size = 26 }) => {
    const gradient = useId(); // unique per instance, so two logos on a page don't share one gradient
    return (
        <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flexShrink: 0 }}>
            <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#6366f1" />
                    <stop offset="1" stopColor="#0ea5e9" />
                </linearGradient>
            </defs>
            <rect width="64" height="64" rx="14" fill={`url(#${gradient})`} />
            <rect x="13" y="35" width="10" height="16" rx="3" fill="#fff" fillOpacity="0.7" />
            <rect x="27" y="25" width="10" height="26" rx="3" fill="#fff" fillOpacity="0.85" />
            <rect x="41" y="13" width="10" height="38" rx="3" fill="#fff" />
        </svg>
    );
};

export default Logo;
