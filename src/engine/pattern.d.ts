// Type surface for the copied legacy matcher (pattern.js stays plain JS - the
// engine is copied, not rewritten). Only declares what callers use.
export class Pattern {
  static validate(str: string, type: string, showError?: boolean): boolean | undefined;
  static get(str: string, type: string): string;
  static convertWildcard(str: string): string;
  static convertMatchPattern(str: string): string;
  static checkMatchPattern(str: string): string | undefined;
  static validMatchPattern(p: string): boolean;
  static getPassthrough(str: string): [string[], string[], string[][]];
  static getNetmask(mask: number): string;
  static getRange(ip: string, mask: string): [string, string];
}
