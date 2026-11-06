/**
 * The file every `no-raw-date` test case pretends to be. See file.ts: the path (not `file.tsx`: TypeScript drops a .tsx whose basename a .ts already claims) must exist and
 * belong to ./tsconfig.json so the parser can hand the rule a type checker. It is a .tsx
 * file because the rule inspects JSX children.
 */
export {};
