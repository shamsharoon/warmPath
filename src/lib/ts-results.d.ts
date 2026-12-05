// tsconfig maps "ts-results" to its ESM build so eve can bundle it (the
// CommonJS build breaks inside agent tools). That build ships no types,
// so point the name back at the package's own declarations.
declare module "ts-results" {
  export * from "ts-results/index";
}
