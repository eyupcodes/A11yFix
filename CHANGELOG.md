# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- The `document-title` heuristic fix replaces a multi-line or attributed `<title>` instead of adding a second one, and keeps the attributes of `<head>` when it inserts a title (#47).
- The `html-lang-valid` / `valid-lang` fix no longer turns `lang="constructor"` or `__proto__` into a stringified object, no longer edits `lang=` text inside another attribute value, handles `lang = "en_US"` and unquoted values, and leaves malformed tags such as `en_12` or `en-US_CA` as low-confidence guidance (#43).
- The `button-name`, `link-name` and `label` heuristic fixes no longer overwrite a look-alike `data-aria-label`, and the `aria-hidden-focus` fix no longer truncates `data-aria-hidden="true"` to a dangling `data-` (#39).
- `a11yfix scan` and `a11yfix crawl` read and parse the `--baseline` file before launching the browser, so a missing or non-JSON baseline exits with code 2 (`INVALID_BASELINE`) immediately instead of after the whole scan or crawl (#37).
- The `color-contrast` heuristic fix rewrites the real `color` declaration instead of `background-color`, replaces `rgb()`, `hsl()` and named colors as well as hex values, and ignores `data-style` (#35).
- The `meta-refresh` and `meta-viewport` heuristic fixes rewrite the real `content` attribute instead of a look-alike such as `data-content`, and keep `$&`-style sequences in a redirect URL literal (#33).
- The `tabindex` heuristic fix resets the `tabindex` attribute itself, not a `data-tabindex` attribute that holds the same value (#31).
- The diff HTML report no longer renders a `javascript:` (or other non-http) `helpUrl` from a baseline file as a clickable remediation link (#23).
- `POST /api/scan` validates `timeout` like `/api/crawl` and answers `400 INVALID_REQUEST` for a non-number, zero or negative value instead of passing it to Playwright (where `0` disables the timeout); the crawl endpoint now also rejects `Infinity` for `timeout`, `maxPages` and `maxDepth` (#17).
- The `label` heuristic fix adds its `aria-label` to `<select>` and `<textarea>` controls as well as `<input>`, `select-name` findings use it, and a snippet without a form control gets low-confidence guidance instead of an unchanged patch described as a fix (#15).
- The `target-blank` heuristic fix merges `noopener noreferrer` into an existing `rel` without duplicating or reordering tokens and ignores `data-rel` / `data-target`; the `aria-hidden-focus` fallback emits `tabIndex={-1}` for React instead of an invalid `tabindex` attribute (#9).
- Heuristic fixes no longer mistake look-alike attributes (`data-alt`, `data-title`, `xml:lang`, `data-id`, `data-class`, `data-for`) for `alt`, `title`, `lang`, `id`, `class` and `for` (#13).

### Added

- `a11yfix remediate` and the remediation API fix `input-button-name` findings deterministically: an `<input>` button with an empty or missing `value` gets `Submit`, `Reset` or `Button` depending on its `type`, a look-alike `data-value` is left alone, and snippets that are not an `<input>` keep the low-confidence guidance (#45).
- `a11yfix remediate` and the remediation API fix `html-lang-valid` and `valid-lang` findings deterministically: an invalid `lang` such as `en_US` or `TR-tr` becomes `en-US` / `tr-TR`, and a language name such as `english` or `türkçe` becomes its code; the real `lang` attribute is changed, not `xml:lang` or `data-lang`, and values without a safe fix keep the low-confidence guidance (#41).
- `a11yfix remediate` and the remediation API fix `scrollable-region-focusable` findings deterministically: `tabindex="0"` (`tabIndex={0}` for React) is added to the scrollable element, or a negative `tabindex` is reset to `0`, so keyboard users can scroll it (#31).
- `a11yfix remediate` and the remediation API fix `meta-refresh` findings deterministically: the refresh delay is set to `0` and any `url=` target is kept, so a timed redirect becomes an immediate one; snippets without a numeric delay keep the low-confidence guidance (#29).
- `a11yfix remediate` and the remediation API fix `tabindex` findings deterministically: a positive `tabindex` becomes `0` (`tabIndex={0}` for React) so the element follows the document focus order; snippets without a numeric `tabindex` keep the low-confidence guidance (#27).
- `a11yfix remediate` and the remediation API fix `meta-viewport` / `meta-viewport-large` findings deterministically: `user-scalable` and `maximum-scale` are removed from the viewport `content` so pinch-zoom works again (#25).
- Dependabot proposes monthly, grouped updates for npm dependencies and GitHub Actions (#19).
- Regression coverage for dashboard score color thresholds, severity counts, and direct-scan metadata fallbacks.

## [0.1.0] - 2026-10-17

### Added

- `@a11yfix/scanner`: Playwright and axe-core scanning engine.
- `@a11yfix/core`: finding normalisation, WCAG mapping and severity scoring.
- `@a11yfix/core`: regression tracking, diff reporting and CI gating.
- `@a11yfix/core`: heuristic remediation engine for high-frequency WCAG rules. It generates fixes for HTML, React JSX, Vue and Svelte as unified diffs. LLM providers (OpenAI, Anthropic, custom/Ollama) are optional, with a zero-network fallback.
- `@a11yfix/reporter`: JSON, HTML and OASIS SARIF v2.1.0 reports, plus JSON and HTML remediation reports.
- CLI: `a11yfix scan`, `a11yfix crawl` (multi-page crawling with aggregated reports) and `a11yfix remediate`, with terminal output and export to JSON, HTML or SARIF.
- `@a11yfix/web`: React dashboard and Node API (`/api/scan`, `/api/export`, `/api/remediate`, `/api/health`) with severity and text filters, light/dark themes and one-click export.
- A reusable `accessibility-scan.yml` GitHub Actions workflow.
- Runnable examples, plus architecture and roadmap docs.

### Fixed

- `lint` and `typecheck` build workspace dependencies first, so they pass on a clean checkout (#3).

### Changed

- GitHub Actions upgraded to the Node 24 majors (#1).
