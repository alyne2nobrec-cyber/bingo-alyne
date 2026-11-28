import React from 'react';

interface RetroBrandMarkProps {
  compact?: boolean;
}

export const RetroBrandMark: React.FC<RetroBrandMarkProps> = ({ compact = false }) => {
  if (compact) {
    return (
      <div className="flex items-center gap-2 select-none">
        <svg
          width="32"
          height="32"
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M11 8H29V15C29 20.5 24.97 25 20 25C15.03 25 11 20.5 11 15V8Z"
            fill="#D62828"
            stroke="#4A0D12"
            strokeWidth="2.5"
          />
          <path
            d="M11 10H7C6.45 10 6 10.45 6 11V14C6 16.76 8.24 19 11 19"
            stroke="#4A0D12"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M29 10H33C33.55 10 34 10.45 34 11V14C34 16.76 31.76 19 29 19"
            stroke="#4A0D12"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path d="M20 25V31" stroke="#4A0D12" strokeWidth="3" />
          <rect
            x="13"
            y="31"
            width="14"
            height="4"
            rx="1.5"
            fill="#FF9EB5"
            stroke="#4A0D12"
            strokeWidth="2"
          />
        </svg>
        <span className="font-display text-lg font-extrabold tracking-tight text-[#D62828] whitespace-nowrap">
          GINCANA <span className="text-[#2B1215] font-bold">da Alyne</span>
        </span>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col items-center select-none pt-1 pb-2">
      <div className="relative flex items-center justify-center">
        {/* Left retro starbursts */}
        <svg
          width="52"
          height="52"
          viewBox="0 0 52 52"
          fill="none"
          aria-hidden="true"
          className="hidden sm:block -mr-3 -mt-6 text-[#D62828]"
        >
          <path
            d="M22 4L25 17L38 20L25 23L22 36L19 23L6 20L19 17L22 4Z"
            fill="currentColor"
          />
          <path
            d="M42 32L43.5 38L49.5 39.5L43.5 41L42 47L40.5 41L34.5 39.5L40.5 38L42 32Z"
            fill="#FF9EB5"
          />
        </svg>

        <div className="relative flex flex-col items-center">
          <h1
            className="font-display text-5xl sm:text-6xl md:text-7xl font-extrabold tracking-tight text-[#D62828] leading-none"
            style={{
              textShadow: '3px 4px 0 #4A0D12',
              transform: 'rotate(-2deg)',
            }}
          >
            GINCANA DA ALYNE
          </h1>

          {/* Blush pink oval ribbon inspired by party poster */}
          <div
            className="-mt-1.5 sm:-mt-2 px-6 py-1 bg-[#FF9EB5] border-2 border-[#4A0D12] rounded-[999px] retro-shadow-sm"
            style={{ transform: 'rotate(-1.5deg)' }}
          >
            <span className="font-display text-sm sm:text-base font-bold tracking-wide text-[#2B1215]">
              Alyne Games · Aniversário &amp; Chá de Casa Nova
            </span>
          </div>
        </div>

        {/* Right retro trophy */}
        <svg
          width="56"
          height="56"
          viewBox="0 0 56 56"
          fill="none"
          aria-hidden="true"
          className="hidden sm:block -ml-2 -mt-4"
          style={{ transform: 'rotate(8deg)' }}
        >
          <path
            d="M15 10H41V21C41 28.73 35.18 35 28 35C20.82 35 15 28.73 15 21V10Z"
            fill="#D62828"
            stroke="#4A0D12"
            strokeWidth="3"
          />
          <path
            d="M15 13H9.5C8.67 13 8 13.67 8 14.5V19C8 23.14 11.13 26.5 15 26.5"
            stroke="#4A0D12"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M41 13H46.5C47.33 13 48 13.67 48 14.5V19C48 23.14 44.87 26.5 41 26.5"
            stroke="#4A0D12"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path d="M28 35V43" stroke="#4A0D12" strokeWidth="4" />
          <rect
            x="17"
            y="43"
            width="22"
            height="6"
            rx="2"
            fill="#FF9EB5"
            stroke="#4A0D12"
            strokeWidth="2.5"
          />
          <path
            d="M28 15L29.8 19.2L34.4 19.6L30.9 22.6L32 27L28 24.6L24 27L25.1 22.6L21.6 19.6L26.2 19.2L28 15Z"
            fill="#FDF5EA"
          />
        </svg>
      </div>
    </div>
  );
};
