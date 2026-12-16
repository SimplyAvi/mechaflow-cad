/* The package ships its Emscripten glue and binary without type declarations. */
declare module 'occt-wasm/dist/occt-wasm.js' {
  const createModule: import('occt-wasm').OcctModuleFactory;
  export default createModule;
}
