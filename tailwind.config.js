/** @type {import('tailwindcss').Config} */

/**
 * Map design tokens to Tailwind colors.
 * IMPORTANT: do NOT wrap hex CSS variables with opacityValue→Number() —
 * Tailwind often passes `var(--tw-*-opacity)` which becomes NaN and
 * produces invalid `color-mix(... NaN% ...)` that browsers discard entirely.
 */
function token(cssVar) {
  return ({ opacityValue }) => {
    if (opacityValue === undefined || opacityValue === null || opacityValue === '') {
      return `var(${cssVar})`
    }
    const numeric = typeof opacityValue === 'number' ? opacityValue : Number(opacityValue)
    if (Number.isFinite(numeric)) {
      return `color-mix(in srgb, var(${cssVar}) ${numeric * 100}%, transparent)`
    }
    // Tailwind opacity-variable mode — keep solid token (opacity modifiers still work via /N)
    return `var(${cssVar})`
  }
}

module.exports = {
  content: ['./src/renderer/**/*.{html,js,ts,jsx,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace']
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1.35' }],
        ui: ['0.8125rem', { lineHeight: '1.45' }]
      },
      colors: {
        app: token('--bg-app'),
        panel: token('--bg-panel'),
        subtle: token('--bg-subtle'),
        activity: token('--bg-activity'),
        chat: token('--bg-chat'),
        hover: token('--bg-hover'),
        active: token('--bg-active'),
        elevated: token('--bg-elevated'),
        fg: {
          DEFAULT: token('--fg-primary'),
          secondary: token('--fg-secondary'),
          muted: token('--fg-muted'),
          inverse: token('--fg-inverse'),
          activity: token('--fg-activity')
        },
        border: {
          DEFAULT: token('--border-default'),
          subtle: token('--border-subtle'),
          strong: token('--border-strong')
        },
        accent: {
          DEFAULT: token('--accent-default'),
          hover: token('--accent-hover'),
          muted: token('--accent-muted'),
          fg: token('--accent-fg')
        },
        danger: token('--danger'),
        warning: token('--warning'),
        success: token('--success')
      },
      borderRadius: {
        panel: '12px',
        control: '8px'
      },
      boxShadow: {
        panel: 'var(--shadow-panel)',
        float: 'var(--shadow-float)',
        focus: '0 0 0 3px var(--focus-ring)'
      }
    }
  },
  plugins: []
}