/**
 * 汾池春移动端 Tailwind / NativeWind 配置
 * 语义颜色、字号层级、最大宽度与 zIndex 均以 fenchichun-design-system 为唯一依据。
 */

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./app/**/*.{js,jsx,ts,tsx}', './src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        background: 'rgb(var(--background) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--surface) / <alpha-value>)',
          secondary: 'rgb(var(--surface-secondary) / <alpha-value>)',
          elevated: 'rgb(var(--surface-elevated) / <alpha-value>)',
        },
        paper: {
          DEFAULT: 'rgb(var(--paper) / <alpha-value>)',
          foreground: 'rgb(var(--paper-foreground) / <alpha-value>)',
          border: 'rgb(var(--paper-border) / <alpha-value>)',
        },
        foreground: {
          DEFAULT: 'rgb(var(--foreground) / <alpha-value>)',
          secondary: 'rgb(var(--foreground-secondary) / <alpha-value>)',
          tertiary: 'rgb(var(--foreground-tertiary) / <alpha-value>)',
        },
        border: {
          DEFAULT: 'rgb(var(--border) / <alpha-value>)',
          strong: 'rgb(var(--border-strong) / <alpha-value>)',
        },
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          pressed: 'rgb(var(--brand-pressed) / <alpha-value>)',
          subtle: 'rgb(var(--brand-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--brand-foreground) / <alpha-value>)',
          text: 'rgb(var(--brand-text) / <alpha-value>)',
        },
        success: {
          DEFAULT: 'rgb(var(--success) / <alpha-value>)',
          subtle: 'rgb(var(--success-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--success-foreground) / <alpha-value>)',
          border: 'rgb(var(--success-border) / <alpha-value>)',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning) / <alpha-value>)',
          subtle: 'rgb(var(--warning-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--warning-foreground) / <alpha-value>)',
          border: 'rgb(var(--warning-border) / <alpha-value>)',
        },
        danger: {
          DEFAULT: 'rgb(var(--danger) / <alpha-value>)',
          pressed: 'rgb(var(--danger-pressed) / <alpha-value>)',
          subtle: 'rgb(var(--danger-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--danger-foreground) / <alpha-value>)',
          border: 'rgb(var(--danger-border) / <alpha-value>)',
        },
        info: {
          DEFAULT: 'rgb(var(--info) / <alpha-value>)',
          subtle: 'rgb(var(--info-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--info-foreground) / <alpha-value>)',
          border: 'rgb(var(--info-border) / <alpha-value>)',
        },
        offline: {
          DEFAULT: 'rgb(var(--offline) / <alpha-value>)',
          subtle: 'rgb(var(--offline-subtle) / <alpha-value>)',
          foreground: 'rgb(var(--offline-foreground) / <alpha-value>)',
          border: 'rgb(var(--offline-border) / <alpha-value>)',
        },
        disabled: {
          DEFAULT: 'rgb(var(--disabled) / <alpha-value>)',
          foreground: 'rgb(var(--disabled-foreground) / <alpha-value>)',
          border: 'rgb(var(--disabled-border) / <alpha-value>)',
        },

        // React Native Reusables (shadcn/ui) 只读别名
        primary: {
          DEFAULT: 'rgb(var(--primary) / <alpha-value>)',
          foreground: 'rgb(var(--primary-foreground) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'rgb(var(--secondary) / <alpha-value>)',
          foreground: 'rgb(var(--secondary-foreground) / <alpha-value>)',
        },
        muted: {
          DEFAULT: 'rgb(var(--muted) / <alpha-value>)',
          foreground: 'rgb(var(--muted-foreground) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent) / <alpha-value>)',
          foreground: 'rgb(var(--accent-foreground) / <alpha-value>)',
        },
        destructive: {
          DEFAULT: 'rgb(var(--destructive) / <alpha-value>)',
          foreground: 'rgb(var(--destructive-foreground) / <alpha-value>)',
        },
        card: {
          DEFAULT: 'rgb(var(--card) / <alpha-value>)',
          foreground: 'rgb(var(--card-foreground) / <alpha-value>)',
        },
        popover: {
          DEFAULT: 'rgb(var(--popover) / <alpha-value>)',
          foreground: 'rgb(var(--popover-foreground) / <alpha-value>)',
        },
        input: 'rgb(var(--input) / <alpha-value>)',
        ring: 'rgb(var(--ring) / <alpha-value>)',
      },
      fontSize: {
        caption: ['12px', { lineHeight: '16px', fontWeight: '400' }],
        'body-sm': ['14px', { lineHeight: '20px', fontWeight: '400' }],
        body: ['16px', { lineHeight: '24px', fontWeight: '400' }],
        'body-strong': ['16px', { lineHeight: '24px', fontWeight: '500' }],
        'title-sm': ['20px', { lineHeight: '28px', fontWeight: '600' }],
        title: ['24px', { lineHeight: '32px', fontWeight: '600' }],
        'title-lg': ['28px', { lineHeight: '36px', fontWeight: '600' }],
        display: ['32px', { lineHeight: '40px', fontWeight: '700' }],
      },
      maxWidth: {
        form: '640px',
        content: '960px',
        workspace: '1200px',
      },
      zIndex: {
        sticky: '10',
        navigation: '20',
        banner: '30',
        overlay: '40',
        dialog: '50',
        toast: '60',
      },
    },
  },
  plugins: [],
};
