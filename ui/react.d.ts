// Only the React 19 surface used by this bridge. No ambient "any" modules.
// Replace these declarations when the full React type packages are approved.
declare module 'react' {
  export function useLayoutEffect(setup: () => void | (() => void), dependencies: readonly unknown[]): void;
}

declare module 'react/jsx-runtime' {
  export namespace JSX {
    interface Element {
      readonly type: unknown;
      readonly props: unknown;
      readonly key: string | null;
    }
  }
}

declare module 'react-dom/client' {
  import type { JSX } from 'react/jsx-runtime';
  export function createRoot(container: Element): { render(element: JSX.Element): void };
}
