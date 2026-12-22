/// <reference types="vite/client" />
// Vite bundles these; TypeScript need only know they can be imported.
declare module '*.css';
declare module '*.webp' {
  const url: string;
  export default url;
}
