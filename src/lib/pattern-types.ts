import type { PatternType } from './pref';

// The pattern modes offered in proxy Include/Exclude rules and the Tester.
// "match" (the old WebExtension match-pattern type) was folded into Wildcard -
// a leading "*." now covers a domain and its subdomains - so it's no longer
// offered here. The engine still understands stored "match" patterns; existing
// ones are migrated to regex (see lib/migrate.ts).
export const PATTERN_TYPES: { value: PatternType; label: string }[] = [
  { value: 'wildcard', label: 'Wildcard' },
  { value: 'regex', label: 'Regex' },
];

// Shown as a tooltip (title attribute) next to the type picker. Plain text;
// the newline separates the two modes.
export const PATTERN_TYPE_HELP =
  'Wildcard - * matches anything. *.example.com/* matches the domain and all its subdomains.\n' +
  'Regex - a full regular expression matched against the URL.';
