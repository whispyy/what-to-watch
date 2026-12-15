import '@fontsource-variable/geist/wght.css'
import { createGlobalStyle } from 'styled-components'
import { Colors, cssVariables, Media, Typography } from './tokens.ts'

/** Mount once at the app root: defines the token custom properties, a small reset and the dark canvas. */
export const GlobalStyle = createGlobalStyle`
  :root {
    ${cssVariables}
    color-scheme: dark;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  html {
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
    -webkit-tap-highlight-color: transparent;
  }

  body {
    margin: 0;
    min-height: 100dvh;
    background: ${Colors.canvas};
    color: ${Colors.text.primary};
    font-family: ${Typography.family.sans};
    font-size: ${Typography.size.body};
    line-height: ${Typography.lineHeight.normal};
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  img,
  video,
  svg {
    display: block;
    max-width: 100%;
  }

  button,
  input,
  select,
  textarea {
    font: inherit;
    color: inherit;
  }

  h1, h2, h3, h4, p {
    margin: 0;
  }

  :focus-visible {
    outline: 2px solid ${Colors.accent.base};
    outline-offset: 2px;
  }

  ${Media.reducedMotion} {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
`
